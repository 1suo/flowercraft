import { config } from '../config.js';
import { clamp } from './determinism.js';

// Growth solves a reproducible reference pose. Idle Verlet integration continues
// on the live coordinates with the same edge, hinge and planter constraints.
export class PhysicsXPBD {
  constructor({
    baseEdgeLength = config.hypergraph.baseEdgeLength,
    ledgeRadius = 0.52,
    maxCascadeDrop = 1.45,
  } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.ledgeRadius = ledgeRadius;
    this.maxCascadeDrop = maxCascadeDrop;
    this.groundFloorY = -maxCascadeDrop;
    this.envBoxes = new Float32Array(0);
    this.envBoxCount = 0;
    this.envSafeRadiusSq = 0;

    this.capacity = 0;
    this.count = 0;
    this.idToIndex = new Map();
    this._idToIdx = new Int32Array(64).fill(-1);
    this.indexToId = [];

    this.px = new Float32Array(0);
    this.py = new Float32Array(0);
    this.pz = new Float32Array(0);

    // Previous settled coordinates for smooth time-lapse growth interpolation
    this.prevPx = new Float32Array(0);
    this.prevPy = new Float32Array(0);
    this.prevPz = new Float32Array(0);

    // Botanical growth target directions (tropism & phyllotaxis)
    this.invMass = new Float32Array(0);
    this.tropism = new Float32Array(0);
    this.turgor = new Float32Array(0);

    this.edgeA = new Uint16Array(0);
    this.edgeB = new Uint16Array(0);
    this.edgeRest = new Float32Array(0);
    this.edgeCount = 0;

    this.hingeC = new Uint16Array(0);
    this.hingeD = new Uint16Array(0);
    this.hingeRest = new Float32Array(0);
    this.hingeCount = 0;

    this.faceIndices = new Uint16Array(0);
    this.faceCount = 0;
    this.adjOffsets = new Uint32Array(0);
    this.adjTargets = new Uint16Array(0);
    this.adjEdges = new Uint32Array(0);
    this._adjacentEdgeCount = 0;
    this._cellsByIndex = [];
    this._poseRevision = 0;
    const self = this;
    this.adjacent = {
      get size() {
        return self._adjacentEdgeCount;
      },
      has(key) {
        const n = self.count;
        if (!(key >= 0) || n <= 0) return false;
        const u = Math.trunc(key / n);
        const v = key - u * n;
        if (u < 0 || u >= n || v < 0 || v >= n) return false;
        return self.isAdjacent(u, v);
      },
    };

    this._syncedRevision = -1;
    this._ensureCapacity(64);
    this._seedBootstrapPositions();
  }

  isAdjacent(u, v) {
    const start = this.adjOffsets[u];
    const end = this.adjOffsets[u + 1];
    const targets = this.adjTargets;
    for (let k = start; k < end; k++) {
      if (targets[k] === v) return true;
    }
    return false;
  }

  _ensureCapacity(needed) {
    if (needed <= this.capacity) return;
    let nextCap = Math.max(64, this.capacity || 64);
    while (nextCap < needed) nextCap *= 2;

    const grow = (old) => {
      const arr = new Float32Array(nextCap);
      arr.set(old);
      return arr;
    };

    this.px = grow(this.px);
    this.py = grow(this.py);
    this.pz = grow(this.pz);
    this.prevPx = grow(this.prevPx);
    this.prevPy = grow(this.prevPy);
    this.prevPz = grow(this.prevPz);
    this.invMass = grow(this.invMass);
    this.tropism = grow(this.tropism);
    this.turgor = grow(this.turgor);
    this.bins = new Int32Array(nextCap*3);
    this.capacity = nextCap;
  }

  _setIdIndex(id, idx) {
    this.idToIndex.set(id, idx);
    if (id >= this._idToIdx.length) {
      let nextLen = Math.max(64, this._idToIdx.length);
      while (nextLen <= id) nextLen *= 2;
      const grown = new Int32Array(nextLen).fill(-1);
      grown.set(this._idToIdx);
      this._idToIdx = grown;
    }
    this._idToIdx[id] = idx;
  }

  _seedBootstrapPositions() {
    const L = this.baseEdgeLength;
    const r = L * 0.56;
    const h = L * 0.72;
    const init = [
      [0, 0.02, 0],
      [r, h, 0],
      [-r * 0.5, h, r * 0.8660254],
      [-r * 0.5, h, -r * 0.8660254],
    ];
    this.idToIndex.clear();
    this._idToIdx.fill(-1);
    this.indexToId = [0, 1, 2, 3];
    this.count = 4;
    for (let i = 0; i < 4; i++) {
      this._setIdIndex(i, i);
      this.px[i] = init[i][0];
      this.py[i] = init[i][1];
      this.pz[i] = init[i][2];
      this.prevPx[i] = init[i][0];
      this.prevPy[i] = init[i][1];
      this.prevPz[i] = init[i][2];
      this.invMass[i] = i === 0 ? 0 : 1;
      this.tropism[i] = 0.25;
      this.turgor[i] = 0.75;
    }
  }

  snapshotPreviousPositions() {
    // Animate from the currently displayed pose, but grow from the reference
    // pose so elapsed wall time cannot affect development or seed replay.
    this.prevPx.set(this.px);
    this.prevPy.set(this.py);
    this.prevPz.set(this.pz);
    this.previousReference = this.reference;
    if (this.reference) {
      this.px.set(this.reference.x);
      this.py.set(this.reference.y);
      this.pz.set(this.reference.z);
      this.reference = null;
      this._poseRevision++;
    }
  }

  setEnvironmentColliders({
    groundFloorY = -this.maxCascadeDrop,
    boxes = null,
    count = 0,
    safeRadius = 0,
  } = {}) {
    this.groundFloorY = Number.isFinite(groundFloorY) ? groundFloorY : -this.maxCascadeDrop;
    this.envBoxes = boxes instanceof Float32Array ? boxes : new Float32Array(0);
    this.envBoxCount = Math.min(Math.max(0, count | 0), Math.floor(this.envBoxes.length / 7));
    this.envSafeRadiusSq = safeRadius > 0 ? safeRadius * safeRadius : 0;
    this.solveVersion = (this.solveVersion ?? 0) + 1;
  }

  relax(dt, accelerator) {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    const h = 1 / 60;
    let initializedPose = false;
    if (!this.reference) {
      const x = this.px.slice(), y = this.py.slice(), z = this.pz.slice();
      const old = this.previousReference;
      if (old) {
        // Vertex slots are append-only. Preserve existing tissue displacement
        // through a growth step and propagate local tip displacement to newly
        // divided daughter vertices so budding never snaps back or tears.
        const n = this.count;
        const dx = new Float32Array(n);
        const dy = new Float32Array(n);
        const dz = new Float32Array(n);
        const existing = Math.min(old.count, n);
        for (let i = 1; i < existing; i++) {
          const ox = this.prevPx[i] - old.x[i];
          const oy = this.prevPy[i] - old.y[i];
          const oz = this.prevPz[i] - old.z[i];
          dx[i] = ox;
          dy[i] = oy;
          dz[i] = oz;
          this.px[i] += ox;
          this.py[i] += oy;
          this.pz[i] += oz;
        }
        for (let i = existing; i < n; i++) {
          const start = this.adjOffsets[i];
          const end = this.adjOffsets[i + 1];
          let sx = 0, sy = 0, sz = 0, cnt = 0;
          for (let k = start; k < end; k++) {
            const nb = this.adjTargets[k];
            if (nb < i) {
              sx += dx[nb];
              sy += dy[nb];
              sz += dz[nb];
              cnt++;
            }
          }
          if (cnt > 0) {
            const inv = 1 / cnt;
            const ox = sx * inv;
            const oy = sy * inv;
            const oz = sz * inv;
            dx[i] = ox;
            dy[i] = oy;
            dz[i] = oz;
            this.px[i] += ox;
            this.py[i] += oy;
            this.pz[i] += oz;
            this.prevPx[i] += ox;
            this.prevPy[i] += oy;
            this.prevPz[i] += oz;
          }
        }
        this.previousReference = null;
        this._poseRevision++;
        initializedPose = true;
      }
      this.reference = {
        x, y, z, count: this.count,
        lastX: this.px.slice(), lastY: this.py.slice(), lastZ: this.pz.slice(),
      };
    }
    this.accumulator = (this.accumulator ?? 0) + Math.min(dt, .08);
    if (this.accumulator < h) return initializedPose;
    const pose = this.reference;
    if (accelerator?.advance(this)) return true;
    while (this.accumulator >= h) {
      this.accumulator -= h;
      // Dissipate stored strain without injecting periodic forces. Turgid
      // tissue resists displacement more strongly than dehydrated tissue.
      for (let i=1; i<this.count; i++) {
        const x = this.px[i], y = this.py[i], z = this.pz[i];
        // Strain stiffening limits deflection without a hard position clamp.
        const strainSq = ((x-pose.x[i])**2 + (y-pose.y[i])**2 + (z-pose.z[i])**2)
          / (this.baseEdgeLength*this.baseEdgeLength);
        const spring = (.3 + .6*this.turgor[i] + 2*strainSq) * h*h;
        this.px[i] += .25*(x-pose.lastX[i]) + spring*(pose.x[i]-x);
        this.py[i] += .25*(y-pose.lastY[i]) + spring*(pose.y[i]-y);
        this.pz[i] += .25*(z-pose.lastZ[i]) + spring*(pose.z[i]-z);
        pose.lastX[i] = x;
        pose.lastY[i] = y;
        pose.lastZ[i] = z;
      }
      // Growth loads persist between divisions. Let the tissue creep toward
      // equilibrium under the same local light, turgor and tropism signals.
      this.applyTropism(this.baseEdgeLength * h*h * 18);
      this.projectConstraints(.12, true, .075, 1);
    }
    this._poseRevision++;
    return true;
  }

  hasVertex(id) {
    return id >= 0 && id < this._idToIdx.length && this._idToIdx[id] >= 0;
  }

  getVertexPosition(id) {
    const idx = id >= 0 && id < this._idToIdx.length ? this._idToIdx[id] : -1;
    if (idx < 0) return { x: 0, y: 0.2, z: 0 };
    return { x: this.px[idx], y: this.py[idx], z: this.pz[idx] };
  }

  // Seed the daughter from the actual parent centroid and surface normal.
  seedNewVertex(newId, parents = [], extrudeOutward = 0.42, tropismBias = 0.2) {
    if (this.hasVertex(newId)) return;
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this._setIdIndex(newId, idx);
    this.indexToId[idx] = newId;

    let cx = 0;
    let cy = 0;
    let cz = 0;
    let validParents = 0;

    const idToIdx = this._idToIdx;
    for (const pid of parents) {
      const pIdx = pid >= 0 && pid < idToIdx.length ? idToIdx[pid] : -1;
      if (pIdx >= 0) {
        cx += this.px[pIdx];
        cy += this.py[pIdx];
        cz += this.pz[pIdx];
        validParents++;
      }
    }

    if (validParents > 0) {
      cx /= validParents;
      cy /= validParents;
      cz /= validParents;
    }

    // Start interpolation at the parent tissue centroid so budding looks smooth and organic
    this.prevPx[idx] = cx;
    this.prevPy[idx] = cy;
    this.prevPz[idx] = cz;

    // Outward triangle normal + golden-angle phyllotaxis spiral + tropism bias
    let outX = cx;
    let outY = 0.4 + tropismBias * 0.5;
    let outZ = cz;
    if (parents.length >= 3) {
      const i0 = parents[0] >= 0 && parents[0] < idToIdx.length ? idToIdx[parents[0]] : -1;
      const i1 = parents[1] >= 0 && parents[1] < idToIdx.length ? idToIdx[parents[1]] : -1;
      const i2 = parents[2] >= 0 && parents[2] < idToIdx.length ? idToIdx[parents[2]] : -1;
      if (i0 >= 0 && i1 >= 0 && i2 >= 0) {
        const ax = this.px[i1] - this.px[i0];
        const ay = this.py[i1] - this.py[i0];
        const az = this.pz[i1] - this.pz[i0];
        const bx = this.px[i2] - this.px[i0];
        const by = this.py[i2] - this.py[i0];
        const bz = this.pz[i2] - this.pz[i0];
        outX = ay * bz - az * by;
        outY = az * bx - ax * bz;
        outZ = ax * by - ay * bx;
      }
    }

    // Keep the oriented local face normal as the emergence direction.
    const normalLength = Math.sqrt(outX * outX + outY * outY + outZ * outZ) || 1;
    outY += tropismBias * normalLength * 0.65;

    const norm = Math.sqrt(outX * outX + outY * outY + outZ * outZ) || 1;
    const step = this.baseEdgeLength * extrudeOutward;
    this.px[idx] = cx + (outX / norm) * step;
    this.py[idx] = cy + (outY / norm) * step;
    this.pz[idx] = cz + (outZ / norm) * step;
    this.invMass[idx] = newId === 0 ? 0 : 1;
    this.tropism[idx] = tropismBias;
    this.turgor[idx] = 0.75;
  }

  seedPatchVertex(id, face, corner, morph) {
    this.seedNewVertex(id, face, morph.edgeScale * morph.anisotropy, morph.tropism);
    const i = this._idToIdx[id];
    const parent = this._idToIdx[face[corner]];
    this.px[i] += (this.px[parent] - this.prevPx[i]) / morph.anisotropy;
    this.prevPx[i] = this.px[parent];
    this.py[i] += (this.py[parent] - this.prevPy[i]) / morph.anisotropy;
    this.prevPy[i] = this.py[parent];
    this.pz[i] += (this.pz[parent] - this.prevPz[i]) / morph.anisotropy;
    this.prevPz[i] = this.pz[parent];
  }

  /**
   * Synchronizes SoA constraint arrays with hypergraph topology & cell morphogenesis.
   */
  syncFromFlower(hypergraph, cellsById) {
    this.solveVersion = (this.solveVersion ?? 0) + 1;
    for (const v of hypergraph.vertexSet) {
      if (!this.hasVertex(v)) {
        const nbrs = hypergraph.getNeighbors(v).filter((n) => this.hasVertex(n));
        this.seedNewVertex(v, nbrs, 0.35);
      }
    }

    const n = this.count;
    this._cellsByIndex.length = n;
    for (let i = 0; i < n; i++) {
      const id = this.indexToId[i];
      const cell = cellsById.get(id);
      this._cellsByIndex[i] = cell;
      // Anchor root vertex 0 firmly; give basal frame 1..3 heavier mass for a sturdy stem base
      this.invMass[i] = id === 0 ? 0 : id <= 3 ? 0.45 : 1 / (0.85 + (cell?.structuralMass || 0.3) * 0.5);
      this.tropism[i] = cell ? cell.morphogenesis.tropism : 0.2;
      this.turgor[i] = cell ? clamp(cell.turgor * 0.55 + cell.energy * 0.45, 0.2, 1.0) : 0.7;
    }

    const L = this.baseEdgeLength;

    const topologyChanged = this._syncedRevision !== hypergraph.topologyRevision;
    if (topologyChanged) {
      const faces = hypergraph.faces;
      const fCount = faces.length;
      const halfEdges = hypergraph.halfEdgeToFace;
      const maxEdges = fCount * 3;
      const tmpEA = new Uint16Array(maxEdges);
      const tmpEB = new Uint16Array(maxEdges);
      const tmpHA = new Uint16Array(maxEdges);
      const tmpHB = new Uint16Array(maxEdges);
      const tmpHC = new Uint16Array(maxEdges);
      const tmpHD = new Uint16Array(maxEdges);
      let eCount = 0;
      let hCount = 0;

      this.faceCount = fCount;
      if (this.faceIndices.length !== fCount * 3) {
        this.faceIndices = new Uint16Array(fCount * 3);
      }

      const idToIdx = this._idToIdx;
      const faceIndices = this.faceIndices;
      for (let f1Idx = 0; f1Idx < fCount; f1Idx++) {
        const f1 = faces[f1Idx];
        const v0 = f1[0];
        const v1 = f1[1];
        const v2 = f1[2];
        const i0 = idToIdx[v0];
        const i1 = idToIdx[v1];
        const i2 = idToIdx[v2];
        faceIndices[f1Idx * 3] = i0;
        faceIndices[f1Idx * 3 + 1] = i1;
        faceIndices[f1Idx * 3 + 2] = i2;

        for (let k = 0; k < 3; k++) {
          const a = k === 0 ? v0 : k === 1 ? v1 : v2;
          const b = k === 0 ? v1 : k === 1 ? v2 : v0;
          const oppIdx = halfEdges.get(b * 65536 + a);
          if (a > b && oppIdx !== undefined) continue;
          const ia = k === 0 ? i0 : k === 1 ? i1 : i2;
          const ib = k === 0 ? i1 : k === 1 ? i2 : i0;
          tmpEA[eCount] = ia;
          tmpEB[eCount] = ib;
          eCount++;
          if (oppIdx !== undefined && oppIdx !== f1Idx) {
            const ic = k === 0 ? i2 : k === 1 ? i0 : i1;
            const c = k === 0 ? v2 : k === 1 ? v0 : v1;
            const f2 = faces[oppIdx];
            const d = f2[0] !== a && f2[0] !== b ? f2[0] : f2[1] !== a && f2[1] !== b ? f2[1] : f2[2];
            if (c !== d) {
              tmpHA[hCount] = ia;
              tmpHB[hCount] = ib;
              tmpHC[hCount] = ic;
              tmpHD[hCount] = idToIdx[d];
              hCount++;
            }
          }
        }
      }

      this.edgeCount = eCount;
      this.edgeA = tmpEA.slice(0, eCount);
      this.edgeB = tmpEB.slice(0, eCount);
      if (this.edgeRest.length !== eCount) {
        this.edgeRest = new Float32Array(eCount);
      }

      this.hingeCount = hCount;
      this.hingeA = tmpHA.slice(0, hCount);
      this.hingeB = tmpHB.slice(0, hCount);
      this.hingeC = tmpHC.slice(0, hCount);
      this.hingeD = tmpHD.slice(0, hCount);
      if (this.hingeRest.length !== hCount) {
        this.hingeRest = new Float32Array(hCount);
      }

      // Build compact CSR vertex adjacency for O(degree) contact exclusion and edge length lookup
      this._adjacentEdgeCount = eCount;
      if (this.adjOffsets.length < n + 1) {
        this.adjOffsets = new Uint32Array(n + 1);
      } else {
        this.adjOffsets.fill(0, 0, n + 1);
      }
      for (let e = 0; e < eCount; e++) {
        this.adjOffsets[this.edgeA[e] + 1]++;
        this.adjOffsets[this.edgeB[e] + 1]++;
      }
      for (let i = 0; i < n; i++) {
        this.adjOffsets[i + 1] += this.adjOffsets[i];
      }
      const totalLinks = eCount * 2;
      if (this.adjTargets.length < totalLinks) {
        this.adjTargets = new Uint16Array(totalLinks);
        this.adjEdges = new Uint32Array(totalLinks);
      }
      const cursor = this.adjOffsets.slice(0, n);
      for (let e = 0; e < eCount; e++) {
        const ia = this.edgeA[e];
        const ib = this.edgeB[e];
        const ca = cursor[ia]++;
        this.adjTargets[ca] = ib;
        this.adjEdges[ca] = e;
        const cb = cursor[ib]++;
        this.adjTargets[cb] = ia;
        this.adjEdges[cb] = e;
      }

      const desiredHeads = 2 ** Math.ceil(Math.log2(Math.max(4, 4 * n)));
      if (!this.heads || this.heads.length !== desiredHeads) {
        this.heads = new Int32Array(desiredHeads);
      }
      if (!this.next || this.next.length < n) {
        this.next = new Int32Array(this.capacity);
      }

      this._syncedRevision = hypergraph.topologyRevision;
    }

    // Root-distance gradients define a local growth axis. Anisotropy
    // lengthens longitudinal bonds at the expense of transverse bonds.
    hypergraph.computeRootDistances();
    const hopArr = hypergraph._cachedRootDistArray;
    const cellsByIdx = this._cellsByIndex;
    const turgor = this.turgor;
    const edgeA = this.edgeA;
    const edgeB = this.edgeB;
    const edgeRest = this.edgeRest;
    for (let e = 0; e < this.edgeCount; e++) {
      const ia = edgeA[e];
      const ib = edgeB[e];
      const cA = cellsByIdx[ia];
      const cB = cellsByIdx[ib];
      const scaleA = cA ? cA.morphogenesis.edgeScale : 1.0;
      const scaleB = cB ? cB.morphogenesis.edgeScale : 1.0;
      const axial = hopArr[cA.id] !== hopArr[cB.id];
      const ratio = (cA.morphogenesis.anisotropy + cB.morphogenesis.anisotropy) * 0.5;
      const swelling = 0.65 + 0.175 * (turgor[ia] + turgor[ib]);
      edgeRest[e] = L * swelling * (scaleA + scaleB) * 0.5 * (axial ? ratio : 1 / ratio);
    }

    // 2. Compute frustration-free cross-hinge rest spans from actual triangle edge lengths!
    const adjOffsets = this.adjOffsets;
    const adjTargets = this.adjTargets;
    const adjEdges = this.adjEdges;
    const getRest = (u, v) => {
      const start = adjOffsets[u];
      const end = adjOffsets[u + 1];
      for (let k = start; k < end; k++) {
        if (adjTargets[k] === v) return edgeRest[adjEdges[k]];
      }
      return L;
    };

    const minBase = L * 0.2;
    const hingeA = this.hingeA;
    const hingeB = this.hingeB;
    const hingeC = this.hingeC;
    const hingeD = this.hingeD;
    const hingeRest = this.hingeRest;
    for (let h = 0; h < this.hingeCount; h++) {
      const a = hingeA[h];
      const b = hingeB[h];
      const c = hingeC[h];
      const d = hingeD[h];
      const base = Math.max(minBase, getRest(a, b));
      const ac = getRest(a, c);
      const bc = getRest(b, c);
      const ad = getRest(a, d);
      const bd = getRest(b, d);

      const inv2Base = 0.5 / base;
      const alongC = (base * base + ac * ac - bc * bc) * inv2Base;
      const alongD = (base * base + ad * ad - bd * bd) * inv2Base;
      const hSum = Math.sqrt(Math.max(0, ac * ac - alongC * alongC)) + Math.sqrt(Math.max(0, ad * ad - alongD * alongD));
      const dAlong = alongC - alongD;
      const flatSpan = Math.sqrt(hSum * hSum + dAlong * dAlong);

      const cC = cellsByIdx[c];
      const cD = cellsByIdx[d];
      const curve = cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0;
      // Gentle dihedral fold angle without buckling edges
      hingeRest[h] = flatSpan * clamp(0.92 - Math.abs(curve) * 0.22, 0.68, 0.98);
    }
  }

  // Establish the next developmental pose before resuming idle integration.
  step(iterations = 14, { lightDirectionY = 1.0 } = {}) {
    const n = this.count;
    if (n <= 1) return;

    this.lightDirectionY = lightDirectionY;
    const totalIters = Math.max(4, iterations * 3);
    for (let iter = 0; iter < totalIters; iter++) {
      const progress = iter / Math.max(1, totalIters - 1);
      const alpha = 1.0 - progress * 0.88;

      this.applyTropism(alpha * this.baseEdgeLength / 30);
      this.projectConstraints(alpha, iter % 4 === 0 || iter === totalIters - 1, 1, 3);
    }
    this._poseRevision++;
  }

  applyTropism(forceScale) {
    const lightDirectionY = this.lightDirectionY ?? 1;
    const { px, py, pz, invMass, tropism, turgor, count } = this;
    const rim = this.ledgeRadius + 0.08;
    const coreR = this.baseEdgeLength * 1.5;
    for (let i = 1; i < count; i++) {
      const w = invMass[i];
      if (w === 0) continue;
      const trop = tropism[i];
      const turg = turgor[i];
      const x = px[i];
      const y = py[i];
      const z = pz[i];
      const r = Math.sqrt(x * x + z * z);

      // Downward gravitational acceleration increases as turgor falls; active
      // phototropic lift scales by invMass (F/m) and hydraulic head loss with height
      // so heavy or tall canopies naturally arch under their own weight.
      const grav = 0.30 + 0.24 * (1 - turg);
      if (trop >= 0) {
        const head = 1 / (1 + Math.max(0, y) * 1.8);
        const lift = (0.34 + trop * 0.92) * lightDirectionY * turg * Math.min(1.1, w) * head;
        py[i] = y + forceScale * (lift - grav);
        if (r > 1e-4 && r < coreR) {
          const s = (forceScale * 0.08 * (1 - r / coreR)) / r;
          px[i] = x + x * s;
          pz[i] = z + z * s;
        }
      } else {
        // Arch outward past the stone basin rim first, then cascade downward under gravity!
        if (r < rim) {
          const rx = r > 1e-4 ? x / r : Math.cos(i * 2.4);
          const rz = r > 1e-4 ? z / r : Math.sin(i * 2.4);
          const archFade = 0.45 + 0.55 * (1 - r / rim);
          px[i] = x + rx * forceScale * 0.90 * archFade;
          pz[i] = z + rz * forceScale * 0.90 * archFade;
          py[i] = y + forceScale * (0.14 * turg - grav * 0.4);
        } else {
          const s = (forceScale * 0.08 / (1 + (r - rim) * 2.5)) / r;
          py[i] = y + forceScale * (trop * 1.05 - grav);
          px[i] = x + x * s;
          pz[i] = z + z * s;
        }
      }
    }
  }

  projectConstraints(alpha, separate, strength, edgePasses = 1) {
    const n = this.count;
    const repulseR = this.baseEdgeLength * 0.52;
    const repulseR2 = repulseR * repulseR;
    const { px, py, pz, invMass, edgeA, edgeB, edgeRest, edgeCount, hingeC, hingeD, hingeRest, hingeCount } = this;

    // 2. Structural edge distance constraints (primary shape authority)
    const edgeStiff = strength * 0.78;
    for (let pass = 0; pass < edgePasses; pass++) {
      for (let e = 0; e < edgeCount; e++) {
        const a = edgeA[e];
        const b = edgeB[e];
        const wA = invMass[a];
        const wB = invMass[b];
        const wSum = wA + wB;
        if (wSum === 0) continue;

        const dx = px[b] - px[a];
        const dy = py[b] - py[a];
        const dz = pz[b] - pz[a];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 1e-6) continue;

        const corr = ((dist - edgeRest[e]) / dist) * (edgeStiff / wSum);
        const cA = corr * wA;
        const cB = corr * wB;
        px[a] += dx * cA;
        py[a] += dy * cA;
        pz[a] += dz * cA;
        px[b] -= dx * cB;
        py[b] -= dy * cB;
        pz[b] -= dz * cB;
      }
    }

    // 3. Soft frustration-free cross-hinge bending constraints
    const hingeStiff = strength * 0.22;
    for (let h = 0; h < hingeCount; h++) {
      const c = hingeC[h];
      const d = hingeD[h];
      const wC = invMass[c];
      const wD = invMass[d];
      const wSum = wC + wD;
      if (wSum === 0) continue;

      const dx = px[d] - px[c];
      const dy = py[d] - py[c];
      const dz = pz[d] - pz[c];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < 1e-6) continue;

      const corr = ((dist - hingeRest[h]) / dist) * (hingeStiff / wSum);
      const cC = corr * wC;
      const cD = corr * wD;
      px[c] += dx * cC;
      py[c] += dy * cC;
      pz[c] += dz * cC;
      px[d] -= dx * cD;
      py[d] -= dy * cD;
      pz[d] -= dz * cD;
    }

    // 4. Non-adjacent vertex separation (keeps leaves, branches, and petals open and volumetric)
    if (separate && this.heads) {
      const pushScale = strength * .24 * (.35 + alpha * .65);
      const { heads, next, px, py, pz, bins } = this;
      const invRepulseR = 1 / repulseR;
      if (n <= 96) {
        for (let i = 1; i < n; i++) {
          for (let j = 0; j < i; j++) {
            const dx = px[i] - px[j];
            if (Math.abs(dx) >= repulseR) continue;
            const dy = py[i] - py[j];
            if (Math.abs(dy) >= repulseR) continue;
            const dz = pz[i] - pz[j];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= repulseR2 || this.isAdjacent(i, j)) continue;
            const d = Math.sqrt(d2);
            const push = (repulseR - d) * pushScale;
            const sx = d ? dx / d * push : push;
            const sy = d ? dy / d * push : 0;
            const sz = d ? dz / d * push : 0;
            px[i] += sx; py[i] += sy; pz[i] += sz;
            if (j) { px[j] -= sx; py[j] -= sy; pz[j] -= sz; }
          }
        }
      } else {
        const mask = heads.length - 1;
        heads.fill(-1);
        for (let i = 0; i < n; i++) {
          // Insert after querying so every pair is processed once.
          const x = bins[3 * i] = Math.floor(px[i] * invRepulseR);
          const y = bins[3 * i + 1] = Math.floor(py[i] * invRepulseR);
          const z = bins[3 * i + 2] = Math.floor(pz[i] * invRepulseR);
          for (let u = x - 1; u <= x + 1; u++) {
            const hu = Math.imul(u, 73856093);
            for (let v = y - 1; v <= y + 1; v++) {
              const huv = hu ^ Math.imul(v, 19349663);
              for (let w = z - 1; w <= z + 1; w++) {
                for (let j = heads[(huv ^ Math.imul(w, 83492791)) & mask]; j >= 0; j = next[j]) {
                  if (bins[3 * j] !== u || bins[3 * j + 1] !== v || bins[3 * j + 2] !== w) continue;
                  const dx = px[i] - px[j];
                  if (Math.abs(dx) >= repulseR) continue;
                  const dy = py[i] - py[j];
                  if (Math.abs(dy) >= repulseR) continue;
                  const dz = pz[i] - pz[j];
                  const d2 = dx * dx + dy * dy + dz * dz;
                  if (d2 >= repulseR2 || this.isAdjacent(i, j)) continue;
                  const d = Math.sqrt(d2);
                  const push = (repulseR - d) * pushScale;
                  const sx = d ? dx / d * push : push;
                  const sy = d ? dy / d * push : 0;
                  const sz = d ? dz / d * push : 0;
                  px[i] += sx; py[i] += sy; pz[i] += sz;
                  if (j) { px[j] -= sx; py[j] -= sy; pz[j] -= sz; }
                }
              }
            }
          }
          const key = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
          next[i] = heads[key];
          heads[key] = i;
        }
      }
    }

    // 5. Stone planter basin, masonry wall cascade boundary & surrounding architectural colliders
    px[0] = 0;
    py[0] = 0.02;
    pz[0] = 0;
    const ledgeR = this.ledgeRadius;
    const wallR = ledgeR + 0.06;
    const floorY = Math.min(-0.02, this.groundFloorY);
    const boxCount = this.envBoxCount;
    const boxes = this.envBoxes;
    const safeR2 = this.envSafeRadiusSq;
    for (let i = 1; i < n; i++) {
      let x = px[i];
      let z = pz[i];
      const r2 = x * x + z * z;
      const r = Math.sqrt(r2);
      if (r < ledgeR) {
        if (py[i] < 0.03) py[i] = 0.03;
      } else {
        if (py[i] < floorY) py[i] = floorY;
        if (py[i] < 0.02 && r < wallR) {
          const scaleOut = wallR / Math.max(1e-4, r);
          x *= scaleOut;
          z *= scaleOut;
          px[i] = x;
          pz[i] = z;
        }
      }

      if (boxCount > 0 && !(py[i] >= 0.03 && x * x + z * z < safeR2)) {
        let y = py[i];
        for (let b = 0; b < boxCount; b++) {
          const o = b * 7;
          const minX = boxes[o];
          if (x <= minX) continue;
          const maxX = boxes[o + 3];
          if (x >= maxX) continue;
          const minY = boxes[o + 1];
          if (y <= minY) continue;
          const maxY = boxes[o + 4];
          if (y >= maxY) continue;
          const minZ = boxes[o + 2];
          if (z <= minZ) continue;
          const maxZ = boxes[o + 5];
          if (z >= maxZ) continue;

          let best = x - minX;
          let axis = 0;
          const dxHi = maxX - x;
          if (dxHi < best) { best = dxHi; axis = 1; }
          if (boxes[o + 6] > 0.5) {
            const dyLo = y - minY;
            if (dyLo < best) { best = dyLo; axis = 2; }
          }
          const dyHi = maxY - y;
          if (dyHi < best) { best = dyHi; axis = 3; }
          const dzLo = z - minZ;
          if (dzLo < best) { best = dzLo; axis = 4; }
          const dzHi = maxZ - z;
          if (dzHi < best) { axis = 5; }

          if (axis === 0) x = minX;
          else if (axis === 1) x = maxX;
          else if (axis === 2) y = minY;
          else if (axis === 3) y = maxY;
          else if (axis === 4) z = minZ;
          else z = maxZ;
        }
        px[i] = x;
        py[i] = y;
        pz[i] = z;
      }
    }
  }

  exportCoordinatesById() {
    const out = {};
    for (let i = 0; i < this.count; i++) {
      out[this.indexToId[i]] = [
        Math.round((this.reference?.x ?? this.px)[i] * 10000) / 10000,
        Math.round((this.reference?.y ?? this.py)[i] * 10000) / 10000,
        Math.round((this.reference?.z ?? this.pz)[i] * 10000) / 10000,
      ];
    }
    return out;
  }

  importCoordinatesById(coords = {}) {
    for (const [key, vec] of Object.entries(coords)) {
      const id = Number(key);
      if (!Number.isInteger(id) || !Array.isArray(vec) || vec.length < 3) continue;
      let idx = id >= 0 && id < this._idToIdx.length ? this._idToIdx[id] : -1;
      if (idx < 0) {
        idx = this.count++;
        this._ensureCapacity(this.count);
        this._setIdIndex(id, idx);
        this.indexToId[idx] = id;
        this.invMass[idx] = id === 0 ? 0 : 1;
      }
      const x = Number(vec[0]) || 0;
      const y = Number(vec[1]) || 0;
      const z = Number(vec[2]) || 0;
      this.px[idx] = x;
      this.py[idx] = y;
      this.pz[idx] = z;
      this.prevPx[idx] = x;
      this.prevPy[idx] = y;
      this.prevPz[idx] = z;
    }
    this._poseRevision++;
  }
}
