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

    this.capacity = 0;
    this.count = 0;
    this.idToIndex = new Map();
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
    this.adjacent = new Set();

    this._syncedRevision = -1;
    this._ensureCapacity(64);
    this._seedBootstrapPositions();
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
    this.indexToId = [0, 1, 2, 3];
    this.count = 4;
    for (let i = 0; i < 4; i++) {
      this.idToIndex.set(i, i);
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
    }
  }

  relax(dt, accelerator) {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    const h = 1 / 60;
    this.accumulator = (this.accumulator ?? 0) + Math.min(dt, .08);
    if (this.accumulator < h) return false;
    if (!this.reference) {
      const x = this.px.slice(), y = this.py.slice(), z = this.pz.slice();
      const old = this.previousReference;
      if (old) {
        // Vertex slots are append-only. Preserve existing tissue displacement
        // through a growth step without letting it enter the biological solve.
        for (let i=1; i<old.count; i++) {
          this.px[i] += this.prevPx[i] - old.x[i];
          this.py[i] += this.prevPy[i] - old.y[i];
          this.pz[i] += this.prevPz[i] - old.z[i];
        }
        this.previousReference = null;
      }
      this.reference = {
        x, y, z, count: this.count,
        lastX: this.px.slice(), lastY: this.py.slice(), lastZ: this.pz.slice(),
      };
    }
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
      this.projectConstraints(.12, true, .075);
    }
    return true;
  }

  hasVertex(id) {
    return this.idToIndex.has(id);
  }

  getVertexPosition(id) {
    const idx = this.idToIndex.get(id);
    if (idx === undefined) return { x: 0, y: 0.2, z: 0 };
    return { x: this.px[idx], y: this.py[idx], z: this.pz[idx] };
  }

  // Seed the daughter from the actual parent centroid and surface normal.
  seedNewVertex(newId, parents = [], extrudeOutward = 0.42, tropismBias = 0.2) {
    if (this.idToIndex.has(newId)) return;
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this.idToIndex.set(newId, idx);
    this.indexToId[idx] = newId;

    let cx = 0;
    let cy = 0;
    let cz = 0;
    let validParents = 0;

    for (const pid of parents) {
      const pIdx = this.idToIndex.get(pid);
      if (pIdx !== undefined) {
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
      const i0 = this.idToIndex.get(parents[0]);
      const i1 = this.idToIndex.get(parents[1]);
      const i2 = this.idToIndex.get(parents[2]);
      if (i0 !== undefined && i1 !== undefined && i2 !== undefined) {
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
    const normalLength = Math.hypot(outX, outY, outZ) || 1;
    outY += tropismBias * normalLength * 0.65;

    const norm = Math.hypot(outX, outY, outZ) || 1;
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
    const i = this.idToIndex.get(id);
    const parent = this.idToIndex.get(face[corner]);
    for (const [pos, prev] of [[this.px,this.prevPx],[this.py,this.prevPy],[this.pz,this.prevPz]]) {
      pos[i] += (pos[parent] - prev[i]) / morph.anisotropy;
      prev[i] = pos[parent];
    }
  }

  /**
   * Synchronizes SoA constraint arrays with hypergraph topology & cell morphogenesis.
   */
  syncFromFlower(hypergraph, cellsById) {
    this.solveVersion = (this.solveVersion ?? 0) + 1;
    for (const v of hypergraph.vertexSet) {
      if (!this.idToIndex.has(v)) {
        const nbrs = hypergraph.getNeighbors(v).filter((n) => this.idToIndex.has(n));
        this.seedNewVertex(v, nbrs, 0.35);
      }
    }

    const n = this.count;
    for (let i = 0; i < n; i++) {
      const id = this.indexToId[i];
      const cell = cellsById.get(id);
      // Anchor root vertex 0 firmly; give basal frame 1..3 heavier mass for a sturdy stem base
      this.invMass[i] = id === 0 ? 0 : id <= 3 ? 0.45 : 1 / (0.85 + (cell?.structuralMass || 0.3) * 0.5);
      this.tropism[i] = cell ? cell.morphogenesis.tropism : 0.2;
      this.turgor[i] = cell ? clamp(cell.turgor * 0.55 + cell.energy * 0.45, 0.2, 1.0) : 0.7;
    }

    const L = this.baseEdgeLength;
    const edgeLengthLookup = new Map();

    const topologyChanged = this._syncedRevision !== hypergraph.topologyRevision;
    if (topologyChanged) {
      const { edges, hinges } = hypergraph.extractConstraintTopology();
      this.edgeCount = edges.length;
      this.edgeA = new Uint16Array(this.edgeCount);
      this.edgeB = new Uint16Array(this.edgeCount);
      this.edgeRest = new Float32Array(this.edgeCount);

      this.adjacent.clear();
      this.heads = new Int32Array(2 ** Math.ceil(Math.log2(4*n)));
      this.next = new Int32Array(n);

      for (let e = 0; e < this.edgeCount; e++) {
        const ia = this.idToIndex.get(edges[e][0]);
        const ib = this.idToIndex.get(edges[e][1]);
        this.edgeA[e] = ia;
        this.edgeB[e] = ib;
        this.adjacent.add(Math.min(ia,ib) * n + Math.max(ia,ib));
      }

      this.hingeCount = hinges.length;
      this.hingeA = new Uint16Array(this.hingeCount);
      this.hingeB = new Uint16Array(this.hingeCount);
      this.hingeC = new Uint16Array(this.hingeCount);
      this.hingeD = new Uint16Array(this.hingeCount);
      this.hingeRest = new Float32Array(this.hingeCount);

      for (let h = 0; h < this.hingeCount; h++) {
        this.hingeA[h] = this.idToIndex.get(hinges[h][0]);
        this.hingeB[h] = this.idToIndex.get(hinges[h][1]);
        this.hingeC[h] = this.idToIndex.get(hinges[h][2]);
        this.hingeD[h] = this.idToIndex.get(hinges[h][3]);
      }

      this.faceCount = hypergraph.faces.length;
      this.faceIndices = new Uint16Array(this.faceCount * 3);
      for (let f = 0; f < this.faceCount; f++) {
        const face = hypergraph.faces[f];
        this.faceIndices[f * 3] = this.idToIndex.get(face[0]);
        this.faceIndices[f * 3 + 1] = this.idToIndex.get(face[1]);
        this.faceIndices[f * 3 + 2] = this.idToIndex.get(face[2]);
      }

      this._syncedRevision = hypergraph.topologyRevision;
    }

    // Root-distance gradients define a local growth axis. Anisotropy
    // lengthens longitudinal bonds at the expense of transverse bonds.
    const hops = hypergraph.computeRootDistances();
    for (let e = 0; e < this.edgeCount; e++) {
      const ia = this.edgeA[e];
      const ib = this.edgeB[e];
      const cA = cellsById.get(this.indexToId[ia]);
      const cB = cellsById.get(this.indexToId[ib]);
      const scaleA = cA ? cA.morphogenesis.edgeScale : 1.0;
      const scaleB = cB ? cB.morphogenesis.edgeScale : 1.0;
      const axial = hops.get(cA.id) !== hops.get(cB.id);
      const ratio = (cA.morphogenesis.anisotropy + cB.morphogenesis.anisotropy) / 2;
      const swelling = 0.65 + 0.35 * (this.turgor[ia] + this.turgor[ib]) / 2;
      const rest = L * swelling * (scaleA + scaleB) * 0.5 * (axial ? ratio : 1 / ratio);
      this.edgeRest[e] = rest;
      const lo = ia < ib ? ia : ib;
      const hi = ia < ib ? ib : ia;
      edgeLengthLookup.set(lo * n + hi, rest);
    }

    // 2. Compute frustration-free cross-hinge rest spans from actual triangle edge lengths!
    const getRest = (u, v) => {
      const lo = u < v ? u : v;
      const hi = u < v ? v : u;
      return edgeLengthLookup.get(lo * n + hi) || L;
    };

    for (let h = 0; h < this.hingeCount; h++) {
      const a = this.hingeA[h];
      const b = this.hingeB[h];
      const c = this.hingeC[h];
      const d = this.hingeD[h];
      const base = Math.max(0.1, getRest(a, b));
      const ac = getRest(a, c);
      const bc = getRest(b, c);
      const ad = getRest(a, d);
      const bd = getRest(b, d);

      const alongC = (base*base + ac*ac - bc*bc) / (2*base);
      const alongD = (base*base + ad*ad - bd*bd) / (2*base);
      const h1 = Math.sqrt(Math.max(0, ac*ac - alongC*alongC));
      const h2 = Math.sqrt(Math.max(0, ad*ad - alongD*alongD));
      const flatSpan = Math.hypot(h1+h2, alongC-alongD);

      const cC = cellsById.get(this.indexToId[c]);
      const cD = cellsById.get(this.indexToId[d]);
      const curve = cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0;
      // Gentle dihedral fold angle without buckling edges
      this.hingeRest[h] = flatSpan * clamp(0.92 - Math.abs(curve) * 0.22, 0.68, 0.98);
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
      this.projectConstraints(alpha, iter % 2 === 0, 1);
    }
  }

  applyTropism(forceScale) {
    const lightDirectionY = this.lightDirectionY ?? 1;
    for (let i = 1; i < this.count; i++) {
      const w = this.invMass[i];
      if (w === 0) continue;
      const trop = this.tropism[i];
      const turg = this.turgor[i];
      const r = Math.hypot(this.px[i], this.pz[i]);

      // Phototropism (>0 reaches upward) vs Hanging Vine cascade (<0 arches out and drapes over stone ledge!)
      if (trop >= 0) {
        this.py[i] += forceScale * (0.25 + trop * 0.9) * lightDirectionY * turg;
        if (r > 1e-4) {
          this.px[i] += (this.px[i] / r) * forceScale * 0.18;
          this.pz[i] += (this.pz[i] / r) * forceScale * 0.18;
        }
      } else {
        // Arch outward past the stone basin rim first, then cascade gracefully downward!
        if (r < this.ledgeRadius + 0.08) {
          const rx = r > 1e-4 ? this.px[i] / r : Math.cos(i * 2.4);
          const rz = r > 1e-4 ? this.pz[i] / r : Math.sin(i * 2.4);
          this.px[i] += rx * forceScale * 0.95;
          this.pz[i] += rz * forceScale * 0.95;
          this.py[i] += forceScale * 0.12;
        } else {
          this.py[i] += forceScale * (trop * 1.15 - 0.35);
          this.px[i] += (this.px[i] / r) * forceScale * 0.22;
          this.pz[i] += (this.pz[i] / r) * forceScale * 0.22;
        }
      }
    }
  }

  projectConstraints(alpha, separate, strength) {
    const n = this.count;
    const repulseR = this.baseEdgeLength * 0.52;
    const repulseR2 = repulseR * repulseR;

    // 2. Structural edge distance constraints (primary shape authority)
    for (let e = 0; e < this.edgeCount; e++) {
      const a = this.edgeA[e];
      const b = this.edgeB[e];
      const wA = this.invMass[a];
      const wB = this.invMass[b];
      const wSum = wA + wB;
      if (wSum === 0) continue;

      const dx = this.px[b] - this.px[a];
      const dy = this.py[b] - this.py[a];
      const dz = this.pz[b] - this.pz[a];
      const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
      if (dist < 1e-6) continue;

      const corr = ((dist - this.edgeRest[e]) / dist) * (strength * 0.78 / wSum);
      this.px[a] += dx * corr * wA;
      this.py[a] += dy * corr * wA;
      this.pz[a] += dz * corr * wA;
      this.px[b] -= dx * corr * wB;
      this.py[b] -= dy * corr * wB;
      this.pz[b] -= dz * corr * wB;
    }

    // 3. Soft frustration-free cross-hinge bending constraints
    for (let h = 0; h < this.hingeCount; h++) {
      const c = this.hingeC[h];
      const d = this.hingeD[h];
      const wC = this.invMass[c];
      const wD = this.invMass[d];
      const wSum = wC + wD;
      if (wSum === 0) continue;

      const dx = this.px[d] - this.px[c];
      const dy = this.py[d] - this.py[c];
      const dz = this.pz[d] - this.pz[c];
      const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
      if (dist < 1e-6) continue;

      const corr = ((dist - this.hingeRest[h]) / dist) * (strength * 0.22 / wSum);
      this.px[c] += dx * corr * wC;
      this.py[c] += dy * corr * wC;
      this.pz[c] += dz * corr * wC;
      this.px[d] -= dx * corr * wD;
      this.py[d] -= dy * corr * wD;
      this.pz[d] -= dz * corr * wD;
    }

    // 4. Non-adjacent vertex separation (keeps leaves, branches, and petals open and volumetric)
    if (separate && this.heads) {
      const pushScale = strength * .24 * (.35 + alpha * .65);
      const {heads, next, px, py, pz} = this;
      const hash = (x,y,z) => (Math.imul(x,73856093) ^ Math.imul(y,19349663) ^ Math.imul(z,83492791)) & (heads.length-1);
      heads.fill(-1);
      // For small meshes a direct scan costs less than 27 hash probes.
      const bins = this.bins;
      const separatePair = (i,j) => {
        const dx=px[i]-px[j];
        if (Math.abs(dx)>=repulseR) return;
        const dy=py[i]-py[j], dz=pz[i]-pz[j];
        const d2=dx*dx+dy*dy+dz*dz;
        if (d2>=repulseR2 || this.adjacent.has(j*n+i)) return;
        const d=Math.sqrt(d2);
        const push=(repulseR-d)*pushScale;
        const sx=d ? dx/d*push : push, sy=d ? dy/d*push : 0, sz=d ? dz/d*push : 0;
        px[i]+=sx; py[i]+=sy; pz[i]+=sz;
        if (j) { px[j]-=sx; py[j]-=sy; pz[j]-=sz; }
      };
      for (let i=0; i<n; i++) {
        if (n<=96) {
          for (let j=0;j<i;j++) separatePair(i,j);
          continue;
        }
        // Insert after querying so every pair is processed once.
        const x = bins[3*i] = Math.floor(px[i]/repulseR);
        const y = bins[3*i+1] = Math.floor(py[i]/repulseR);
        const z = bins[3*i+2] = Math.floor(pz[i]/repulseR);
        for (let u=x-1; u<=x+1; u++)
        for (let v=y-1; v<=y+1; v++)
        for (let w=z-1; w<=z+1; w++) {
          for (let j=heads[hash(u,v,w)]; j>=0; j=next[j]) {
            if (bins[3*j]===u && bins[3*j+1]===v && bins[3*j+2]===w) separatePair(i,j);
          }
        }
        const key=hash(x,y,z);
        next[i]=heads[key];
        heads[key]=i;
      }
    }

    // 5. Stone planter basin & Babylonian masonry wall cascade boundary
    this.px[0] = 0;
    this.py[0] = 0.02;
    this.pz[0] = 0;
    for (let i = 1; i < n; i++) {
      const r = Math.hypot(this.px[i], this.pz[i]);
      if (r < this.ledgeRadius) {
        if (this.py[i] < 0.03) this.py[i] = 0.03;
      } else {
        if (this.py[i] < -this.maxCascadeDrop) this.py[i] = -this.maxCascadeDrop;
        if (this.py[i] < 0.02 && r < this.ledgeRadius + 0.06) {
          const scaleOut = (this.ledgeRadius + 0.06) / Math.max(1e-4, r);
          this.px[i] *= scaleOut;
          this.pz[i] *= scaleOut;
        }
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
      let idx = this.idToIndex.get(id);
      if (idx === undefined) {
        idx = this.count++;
        this._ensureCapacity(this.count);
        this.idToIndex.set(id, idx);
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
  }
}
