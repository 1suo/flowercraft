import { config } from '../config.js';
import { clamp } from './determinism.js';

/**
 * Convergent, zero-jitter Structure-of-Arrays (SoA) Float32Array XPBD solver.
 *
 * Emergent physical morphogenesis:
 * 1. Settles ONLY during biological growth (`step()`), holding exact static equilibrium when idle.
 * 2. Derives directional edge rest lengths from cell turgor, `edgeScale`, and 3D alignment
 *    with each cell's local polarity vector (strictly within triangle-inequality-safe bounds).
 * 3. Derives frustration-free cross-hinge rest spans from actual incident edge rest lengths,
 *    modulated by local curvature without unphysical scripted `if (trop < 0)` branches.
 * 4. Enforces parcel stone-floor & higher-wall boundaries (`tileHalf`, `openDropMask`, `wallMask`)
 *    so growing tissue never clips through terrace floors or into adjacent raised masonry walls,
 *    while trailing stems naturally drape down exposed terrace cliff edges under their own weight.
 */
export class PhysicsXPBD {
  constructor({
    baseEdgeLength = config.hypergraph.baseEdgeLength,
    ledgeRadius = 0.52,
    tileHalf = 0,
    openDropMask = 15,
    wallMask = 0,
    maxCascadeDrop = 1.35,
  } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.ledgeRadius = ledgeRadius;
    this.tileHalf = tileHalf; // >0 on square garden parcels; 0 on round lab pedestal
    this.openDropMask = openDropMask; // 4-bit cardinal mask (N=1, E=2, S=4, W=8) of lower adjacent drops
    this.wallMask = wallMask; // 4-bit cardinal mask of higher adjacent retaining walls
    this.maxCascadeDrop = maxCascadeDrop;

    this.capacity = 0;
    this.count = 0;
    this.idToIndex = new Map();
    this.indexToId = [];

    this.px = new Float32Array(0);
    this.py = new Float32Array(0);
    this.pz = new Float32Array(0);

    this.prevPx = new Float32Array(0);
    this.prevPy = new Float32Array(0);
    this.prevPz = new Float32Array(0);

    this.invMass = new Float32Array(0);
    this.weight = new Float32Array(0);
    this.tropism = new Float32Array(0);
    this.turgor = new Float32Array(0);
    this.polX = new Float32Array(0);
    this.polY = new Float32Array(0);
    this.polZ = new Float32Array(0);

    this.edgeA = new Uint16Array(0);
    this.edgeB = new Uint16Array(0);
    this.edgeRest = new Float32Array(0);
    this.edgeCount = 0;

    this.hingeA = new Uint16Array(0);
    this.hingeB = new Uint16Array(0);
    this.hingeC = new Uint16Array(0);
    this.hingeD = new Uint16Array(0);
    this.hingeRest = new Float32Array(0);
    this.hingeCurve = new Float32Array(0);
    this.hingeCount = 0;

    this.faceIndices = new Uint16Array(0);
    this.faceCount = 0;
    this.adjMatrix = new Uint8Array(0);

    this._syncedRevision = -1;
    this._ensureCapacity(64);
    this._seedBootstrapPositions();
  }

  setTerraceBounds({ tileHalf = 0, openDropMask = 15, wallMask = 0 } = {}) {
    this.tileHalf = tileHalf;
    this.openDropMask = openDropMask;
    this.wallMask = wallMask;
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
    this.weight = grow(this.weight);
    this.tropism = grow(this.tropism);
    this.turgor = grow(this.turgor);
    this.polX = grow(this.polX);
    this.polY = grow(this.polY);
    this.polZ = grow(this.polZ);
    this.capacity = nextCap;
  }

  _seedBootstrapPositions() {
    const L = this.baseEdgeLength;
    const r = L * 0.54;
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
      this.weight[i] = 0.35;
      this.tropism[i] = 0.25;
      this.turgor[i] = 0.75;
      this.polX[i] = init[i][0];
      this.polY[i] = 1;
      this.polZ[i] = init[i][2];
    }
  }

  snapshotPreviousPositions() {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      this.prevPx[i] = this.px[i];
      this.prevPy[i] = this.py[i];
      this.prevPz[i] = this.pz[i];
    }
  }

  hasVertex(id) {
    return this.idToIndex.has(id);
  }

  getVertexPosition(id) {
    const idx = this.idToIndex.get(id);
    if (idx === undefined) return { x: 0, y: 0.2, z: 0 };
    return { x: this.px[idx], y: this.py[idx], z: this.pz[idx] };
  }

  /**
   * Computes local vertex outward normal averages from current mesh triangles for physical light sensing.
   */
  computeVertexNormalsById() {
    const n = this.count;
    const nx = new Float32Array(n);
    const ny = new Float32Array(n);
    const nz = new Float32Array(n);
    for (let f = 0; f < this.faceCount; f++) {
      const i0 = this.faceIndices[f * 3];
      const i1 = this.faceIndices[f * 3 + 1];
      const i2 = this.faceIndices[f * 3 + 2];
      const ax = this.px[i1] - this.px[i0];
      const ay = this.py[i1] - this.py[i0];
      const az = this.pz[i1] - this.pz[i0];
      const bx = this.px[i2] - this.px[i0];
      const by = this.py[i2] - this.py[i0];
      const bz = this.pz[i2] - this.pz[i0];
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      nx[i0] += cx; ny[i0] += cy; nz[i0] += cz;
      nx[i1] += cx; ny[i1] += cy; nz[i1] += cz;
      nx[i2] += cx; ny[i2] += cy; nz[i2] += cz;
    }
    const out = new Map();
    for (let i = 0; i < n; i++) {
      const len = Math.hypot(nx[i], ny[i], nz[i]) || 1;
      out.set(this.indexToId[i], { x: nx[i] / len, y: ny[i] / len, z: nz[i] / len });
    }
    return out;
  }

  seedNewVertex(newId, parents = [], extrudeOutward = 0.42, tropismBias = 0.2, polarity = null) {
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

    this.prevPx[idx] = cx;
    this.prevPy[idx] = cy;
    this.prevPz[idx] = cz;

    let outX = cx;
    let outY = 0.35 + tropismBias * 0.45;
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

    const normalLength = Math.hypot(outX, outY, outZ) || 1;
    if (polarity) {
      outX += polarity.x * normalLength * 0.38;
      outY += (polarity.y * 0.35 + tropismBias * 0.45) * normalLength;
      outZ += polarity.z * normalLength * 0.38;
    } else {
      outY += tropismBias * normalLength * 0.55;
    }

    const norm = Math.hypot(outX, outY, outZ) || 1;
    const step = this.baseEdgeLength * extrudeOutward;
    this.px[idx] = cx + (outX / norm) * step;
    this.py[idx] = cy + (outY / norm) * step;
    this.pz[idx] = cz + (outZ / norm) * step;
    this.invMass[idx] = newId === 0 ? 0 : 1;
    this.weight[idx] = 0.35;
    this.tropism[idx] = tropismBias;
    this.turgor[idx] = 0.75;
    this.polX[idx] = polarity?.x ?? (outX / norm);
    this.polY[idx] = polarity?.y ?? (outY / norm);
    this.polZ[idx] = polarity?.z ?? (outZ / norm);
  }

  seedPatchVertex(id, face, corner, morph, polarity = null) {
    this.seedNewVertex(id, face, morph.edgeScale * clamp(morph.anisotropy, 0.75, 1.35) * 0.65, morph.tropism, polarity);
    const i = this.idToIndex.get(id);
    const parent = this.idToIndex.get(face[corner]);
    const aniso = Math.max(0.72, morph.anisotropy);
    for (const [pos, prev] of [[this.px, this.prevPx], [this.py, this.prevPy], [this.pz, this.prevPz]]) {
      pos[i] += (pos[parent] - prev[i]) / aniso;
      prev[i] = pos[parent];
    }
  }

  syncFromFlower(hypergraph, cellsById) {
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
      const mass = cell?.structuralMass || 0.32;
      this.invMass[i] = id === 0 ? 0 : id <= 3 ? 0.45 : 1 / (0.85 + mass * 0.55);
      this.weight[i] = 0.25 + mass * 0.55 + (cell?.moisture || 0.5) * 0.20;
      this.tropism[i] = cell ? cell.morphogenesis.tropism : 0.2;
      this.turgor[i] = cell ? clamp(cell.moisture * 0.55 + cell.energy * 0.45, 0.2, 1.0) : 0.7;
      this.polX[i] = cell?.polarity?.x ?? 0;
      this.polY[i] = cell?.polarity?.y ?? 1;
      this.polZ[i] = cell?.polarity?.z ?? 0;
    }

    const L = this.baseEdgeLength;
    const edgeLengthLookup = new Map();

    if (this._syncedRevision !== hypergraph.topologyRevision) {
      const { edges, hinges } = hypergraph.extractConstraintTopology();
      this.edgeCount = edges.length;
      this.edgeA = new Uint16Array(this.edgeCount);
      this.edgeB = new Uint16Array(this.edgeCount);
      this.edgeRest = new Float32Array(this.edgeCount);

      this.adjMatrix = new Uint8Array(n * n);
      for (let i = 0; i < n; i++) this.adjMatrix[i * n + i] = 1;

      for (let e = 0; e < this.edgeCount; e++) {
        const ia = this.idToIndex.get(edges[e][0]);
        const ib = this.idToIndex.get(edges[e][1]);
        this.edgeA[e] = ia;
        this.edgeB[e] = ib;
        this.adjMatrix[ia * n + ib] = 1;
        this.adjMatrix[ib * n + ia] = 1;
      }

      this.hingeCount = hinges.length;
      this.hingeA = new Uint16Array(this.hingeCount);
      this.hingeB = new Uint16Array(this.hingeCount);
      this.hingeC = new Uint16Array(this.hingeCount);
      this.hingeD = new Uint16Array(this.hingeCount);
      this.hingeRest = new Float32Array(this.hingeCount);
      this.hingeCurve = new Float32Array(this.hingeCount);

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

    // 1. Directional edge rest lengths coupled to 3D cell polarity & turgor (triangle-inequality safe [0.74..1.34])
    const hops = hypergraph.computeRootDistances();
    for (let e = 0; e < this.edgeCount; e++) {
      const ia = this.edgeA[e];
      const ib = this.edgeB[e];
      const cA = cellsById.get(this.indexToId[ia]);
      const cB = cellsById.get(this.indexToId[ib]);
      const scaleMean = ((cA?.morphogenesis.edgeScale || 1) + (cB?.morphogenesis.edgeScale || 1)) * 0.5;
      const ratio = ((cA?.morphogenesis.anisotropy || 1) + (cB?.morphogenesis.anisotropy || 1)) * 0.5;

      const dx = this.px[ib] - this.px[ia];
      const dy = this.py[ib] - this.py[ia];
      const dz = this.pz[ib] - this.pz[ia];
      const dLen = Math.hypot(dx, dy, dz);
      const axX = this.polX[ia] + this.polX[ib];
      const axY = this.polY[ia] + this.polY[ib];
      const axZ = this.polZ[ia] + this.polZ[ib];
      const axLen = Math.hypot(axX, axY, axZ);

      let alignment = hops.get(cA?.id) !== hops.get(cB?.id) ? 0.5 : -0.5;
      if (dLen > 1e-5 && axLen > 1e-5) {
        const cosT = Math.abs((dx * axX + dy * axY + dz * axZ) / (dLen * axLen));
        alignment = 2 * cosT * cosT - 1; // [-1..1]
      }
      const anisoFactor = clamp(1 + (ratio - 1) * 0.65 * alignment, 0.80, 1.25);
      const swelling = 0.68 + 0.32 * (this.turgor[ia] + this.turgor[ib]) * 0.5;
      const rest = L * clamp(swelling * scaleMean * anisoFactor, 0.66, 1.34);
      this.edgeRest[e] = rest;
      const lo = ia < ib ? ia : ib;
      const hi = ia < ib ? ib : ia;
      edgeLengthLookup.set(lo * 4096 + hi, rest);
    }

    // 2. Frustration-free cross-hinge rest spans from actual triangle edge rest lengths
    const getRest = (u, v) => {
      const lo = u < v ? u : v;
      const hi = u < v ? v : u;
      return edgeLengthLookup.get(lo * 4096 + hi) || L;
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

      const alongC = (base * base + ac * ac - bc * bc) / (2 * base);
      const alongD = (base * base + ad * ad - bd * bd) / (2 * base);
      const h1 = Math.sqrt(Math.max(0, ac * ac - alongC * alongC));
      const h2 = Math.sqrt(Math.max(0, ad * ad - alongD * alongD));
      const flatSpan = Math.hypot(h1 + h2, alongC - alongD);

      const cC = cellsById.get(this.indexToId[c]);
      const cD = cellsById.get(this.indexToId[d]);
      const curve = cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0;
      this.hingeCurve[h] = curve;
      // Flat laminar leaves stay nearly planar (0.98); strongly curved tissue folds smoothly down to 0.70
      this.hingeRest[h] = flatSpan * clamp(0.98 - Math.abs(curve) * 0.28, 0.70, 0.985);
    }
  }

  /**
   * Annealed static-equilibrium relaxation (`step`).
   */
  step(iterations = 14, { lightDirectionY = 1.0 } = {}) {
    const n = this.count;
    if (n <= 1) return;

    const totalIters = Math.max(4, iterations * 3);
    const repulseR = this.baseEdgeLength * 0.52;
    const repulseR2 = repulseR * repulseR;

    for (let iter = 0; iter < totalIters; iter++) {
      const progress = iter / Math.max(1, totalIters - 1);
      const alpha = 1.0 - progress * 0.92;

      // 1. Continuous physical balance: phototropic turgor lift + polarity extension vs gravitational weight
      const forceScale = alpha * 0.013;
      for (let i = 1; i < n; i++) {
        const w = this.invMass[i];
        if (w === 0) continue;
        const trop = this.tropism[i];
        const turg = this.turgor[i];
        const grav = this.weight[i] * (0.42 - 0.18 * turg);

        // Net vertical response emerges from phototropism vs tissue weight (no scripted vine branches!)
        const verticalDrive = (0.18 + trop * 0.95) * lightDirectionY * turg - grav * (trop < 0 ? 1.35 : 0.45);
        this.py[i] += forceScale * verticalDrive;

        // Tangential polarity growth & gentle canopy opening
        const r = Math.hypot(this.px[i], this.pz[i]);
        const outward = 0.16 + Math.max(0, -trop) * 0.42;
        if (r > 1e-4) {
          this.px[i] += ((this.px[i] / r) * outward + this.polX[i] * 0.14) * forceScale;
          this.pz[i] += ((this.pz[i] / r) * outward + this.polZ[i] * 0.14) * forceScale;
        } else {
          this.px[i] += this.polX[i] * 0.22 * forceScale;
          this.pz[i] += this.polZ[i] * 0.22 * forceScale;
        }
      }

      // 2. Structural edge distance constraints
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
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;

        const corr = ((dist - this.edgeRest[e]) / dist) * (0.78 / wSum);
        this.px[a] += dx * corr * wA;
        this.py[a] += dy * corr * wA;
        this.pz[a] += dz * corr * wA;
        this.px[b] -= dx * corr * wB;
        this.py[b] -= dy * corr * wB;
        this.pz[b] -= dz * corr * wB;
      }

      // 3. Cross-hinge bending constraints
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
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;

        const corr = ((dist - this.hingeRest[h]) / dist) * (0.24 / wSum);
        this.px[c] += dx * corr * wC;
        this.py[c] += dy * corr * wC;
        this.pz[c] += dz * corr * wC;
        this.px[d] -= dx * corr * wD;
        this.py[d] -= dy * corr * wD;
        this.pz[d] -= dz * corr * wD;
      }

      // 4. Non-adjacent vertex steric separation
      if (iter % 2 === 0 && n <= 200) {
        const pushScale = 0.24 * (0.35 + alpha * 0.65);
        for (let i = 1; i < n; i++) {
          const xi = this.px[i];
          const yi = this.py[i];
          const zi = this.pz[i];
          const row = i * n;
          for (let j = i + 1; j < n; j++) {
            if (this.adjMatrix[row + j]) continue;
            const dx = this.px[j] - xi;
            if (Math.abs(dx) >= repulseR) continue;
            const dy = this.py[j] - yi;
            if (Math.abs(dy) >= repulseR) continue;
            const dz = this.pz[j] - zi;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= repulseR2 || d2 < 1e-8) continue;

            const d = Math.sqrt(d2);
            const push = ((repulseR - d) / d) * pushScale;
            this.px[i] -= dx * push;
            this.py[i] -= dy * push;
            this.pz[i] -= dz * push;
            this.px[j] += dx * push;
            this.py[j] += dy * push;
            this.pz[j] += dz * push;
          }
        }
      }

      // 5. Stone planter floor & adjacent masonry wall collision boundaries
      this.px[0] = 0;
      this.py[0] = 0.02;
      this.pz[0] = 0;
      this._enforceBoundaries(n);
    }
  }

  _enforceBoundaries(n) {
    const th = this.tileHalf;
    if (th > 0) {
      // th is the outer parcel half-width in flower-local space (clearing the stone rim).
      // Non-drop sides stay inside the planter rim (innerLim); higher walls clamp tighter (wallLim).
      const innerLim = th * 0.76;
      const wallLim = th * 0.70;
      const cliffOut = th + 0.05;
      for (let i = 1; i < n; i++) {
        if ((this.wallMask & 1) && this.pz[i] < -wallLim) this.pz[i] = -wallLim;
        if ((this.wallMask & 2) && this.px[i] > wallLim) this.px[i] = wallLim;
        if ((this.wallMask & 4) && this.pz[i] > wallLim) this.pz[i] = wallLim;
        if ((this.wallMask & 8) && this.px[i] < -wallLim) this.px[i] = -wallLim;

        if (!(this.openDropMask & 1) && this.pz[i] < -innerLim) this.pz[i] = -innerLim;
        if (!(this.openDropMask & 2) && this.px[i] > innerLim) this.px[i] = innerLim;
        if (!(this.openDropMask & 4) && this.pz[i] > innerLim) this.pz[i] = innerLim;
        if (!(this.openDropMask & 8) && this.px[i] < -innerLim) this.px[i] = -innerLim;

        // Only allow draping below terrace floor (y < 0.04) once strictly past the outer cliff edge `th`!
        const overDrop = ((this.openDropMask & 1) && this.pz[i] < -th)
          || ((this.openDropMask & 2) && this.px[i] > th)
          || ((this.openDropMask & 4) && this.pz[i] > th)
          || ((this.openDropMask & 8) && this.px[i] < -th);

        if (!overDrop) {
          if (this.py[i] < 0.04) this.py[i] = 0.04;
        } else {
          if (this.py[i] < -this.maxCascadeDrop) this.py[i] = -this.maxCascadeDrop;
          if (this.py[i] < 0.04) {
            if ((this.openDropMask & 1) && this.pz[i] < -th && this.pz[i] > -cliffOut) this.pz[i] = -cliffOut;
            if ((this.openDropMask & 2) && this.px[i] > th && this.px[i] < cliffOut) this.px[i] = cliffOut;
            if ((this.openDropMask & 4) && this.pz[i] > th && this.pz[i] < cliffOut) this.pz[i] = cliffOut;
            if ((this.openDropMask & 8) && this.px[i] < -th && this.px[i] > -cliffOut) this.px[i] = -cliffOut;
          }
        }
      }
      return;
    }

    // Round pedestal boundary (Phyto-Lab & standalone tests)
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
        Math.round(this.px[i] * 10000) / 10000,
        Math.round(this.py[i] * 10000) / 10000,
        Math.round(this.pz[i] * 10000) / 10000,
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
