import { config } from '../config.js';
import { clamp } from './determinism.js';

/**
 * Ultra-fast Structure-of-Arrays (SoA) Float32Array XPBD solver for closed botanical meshes.
 *
 * Designed so 14+ simultaneous Hanging Gardens plants relax smoothly at 60 FPS on CPU
 * without worker-serialization overhead or WebGPU device limits.
 *
 * Features:
 * - Morphogenetic edge rest lengths (cell edgeScale & anisotropy)
 * - Momentum-conserving cross-hinge bending & petal cupping (cell curvature)
 * - Turgor surface inflation modulated by cell hydration & energy
 * - Phototropism (upward sun reach) vs Babylonian hanging-vine gravitropism (cascading over terrace rims!)
 * - Non-adjacent spatial repulsion preventing self-intersection
 */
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
    this.ox = new Float32Array(0);
    this.oy = new Float32Array(0);
    this.oz = new Float32Array(0);
    this.vx = new Float32Array(0);
    this.vy = new Float32Array(0);
    this.vz = new Float32Array(0);
    this.invMass = new Float32Array(0);
    this.tropism = new Float32Array(0);
    this.turgor = new Float32Array(0);
    this.nx = new Float32Array(0);
    this.ny = new Float32Array(0);
    this.nz = new Float32Array(0);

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
    this.ox = grow(this.ox);
    this.oy = grow(this.oy);
    this.oz = grow(this.oz);
    this.vx = grow(this.vx);
    this.vy = grow(this.vy);
    this.vz = grow(this.vz);
    this.invMass = grow(this.invMass);
    this.tropism = grow(this.tropism);
    this.turgor = grow(this.turgor);
    this.nx = new Float32Array(nextCap);
    this.ny = new Float32Array(nextCap);
    this.nz = new Float32Array(nextCap);
    this.capacity = nextCap;
  }

  _seedBootstrapPositions() {
    const L = this.baseEdgeLength;
    const r = L * 0.58;
    const h = L * 0.68;
    const init = [
      [0, 0, 0],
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
      this.invMass[i] = i === 0 ? 0 : 1;
      this.tropism[i] = 0.25;
      this.turgor[i] = 0.7;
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
   * Places a newly divided daughter vertex smoothly outward from its parent triangle or edge
   * before constraint relaxation runs, avoiding zero-origin pops or inverted triangles.
   */
  seedNewVertex(newId, parents = [], extrudeOutward = 0.16, tropismBias = 0.15) {
    if (this.idToIndex.has(newId)) return;
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this.idToIndex.set(newId, idx);
    this.indexToId[idx] = newId;

    let cx = 0;
    let cy = 0.25;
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

    // Compute local outward normal if 3 triangle vertices are provided
    let outX = cx;
    let outY = 0.45 + tropismBias * 0.4;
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

    const norm = Math.hypot(outX, outY, outZ) || 1;
    const step = this.baseEdgeLength * extrudeOutward;
    this.px[idx] = cx + (outX / norm) * step;
    this.py[idx] = cy + (outY / norm) * step + tropismBias * 0.04;
    this.pz[idx] = cz + (outZ / norm) * step;
    this.vx[idx] = 0;
    this.vy[idx] = 0;
    this.vz[idx] = 0;
    this.invMass[idx] = newId === 0 ? 0 : 1;
    this.tropism[idx] = tropismBias;
    this.turgor[idx] = 0.7;
  }

  /**
   * Synchronizes SoA constraint buffers whenever hypergraph topology or cell morphogenesis updates.
   */
  syncFromFlower(hypergraph, cellsById) {
    // Ensure every vertex has a coordinate slot
    for (const v of hypergraph.vertexSet) {
      if (!this.idToIndex.has(v)) {
        const nbrs = hypergraph.getNeighbors(v).filter((n) => this.idToIndex.has(n));
        this.seedNewVertex(v, nbrs, 0.2);
      }
    }

    const n = this.count;
    for (let i = 0; i < n; i++) {
      const id = this.indexToId[i];
      const cell = cellsById.get(id);
      this.invMass[i] = id === 0 ? 0 : 1 / (0.85 + (cell?.structuralMass || 0.3) * 0.5);
      this.tropism[i] = cell ? cell.morphogenesis.tropism : 0.2;
      this.turgor[i] = cell ? clamp(cell.moisture * 0.55 + cell.energy * 0.45, 0.1, 1.0) : 0.6;
    }

    const topologyChanged = this._syncedRevision !== hypergraph.topologyRevision;
    if (topologyChanged) {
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
        const ia = this.idToIndex.get(hinges[h][0]);
        const ib = this.idToIndex.get(hinges[h][1]);
        const ic = this.idToIndex.get(hinges[h][2]);
        const id = this.idToIndex.get(hinges[h][3]);
        this.hingeA[h] = ia;
        this.hingeB[h] = ib;
        this.hingeC[h] = ic;
        this.hingeD[h] = id;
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

    // Refresh morphogenetic rest targets from live cell tensors
    const L = this.baseEdgeLength;
    for (let e = 0; e < this.edgeCount; e++) {
      const cA = cellsById.get(this.indexToId[this.edgeA[e]]);
      const cB = cellsById.get(this.indexToId[this.edgeB[e]]);
      const scaleA = cA ? cA.morphogenesis.edgeScale : 1.0;
      const scaleB = cB ? cB.morphogenesis.edgeScale : 1.0;
      const aniso = cA && cB ? (cA.morphogenesis.anisotropy + cB.morphogenesis.anisotropy) * 0.5 : 1.0;
      this.edgeRest[e] = L * clamp((scaleA + scaleB) * 0.5 * (0.85 + aniso * 0.15), 0.65, 1.45);
    }

    const flatSpanFactor = 1.62; // sqrt(3) slightly relaxed for organic curvature
    for (let h = 0; h < this.hingeCount; h++) {
      const cC = cellsById.get(this.indexToId[this.hingeC[h]]);
      const cD = cellsById.get(this.indexToId[this.hingeD[h]]);
      const curve = cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0;
      const scale = cC && cD ? (cC.morphogenesis.edgeScale + cD.morphogenesis.edgeScale) * 0.5 : 1.0;
      this.hingeCurve[h] = curve;
      // Higher |curvature| folds the wing span inward cleanly while obeying triangle inequality
      this.hingeRest[h] = L * scale * flatSpanFactor * clamp(1 - Math.abs(curve) * 0.34, 0.62, 1.06);
    }
  }

  _computeVertexNormals() {
    const n = this.count;
    this.nx.fill(0, 0, n);
    this.ny.fill(0, 0, n);
    this.nz.fill(0, 0, n);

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
      const fnx = ay * bz - az * by;
      const fny = az * bx - ax * bz;
      const fnz = ax * by - ay * bx;
      this.nx[i0] += fnx; this.ny[i0] += fny; this.nz[i0] += fnz;
      this.nx[i1] += fnx; this.ny[i1] += fny; this.nz[i1] += fnz;
      this.nx[i2] += fnx; this.ny[i2] += fny; this.nz[i2] += fnz;
    }

    for (let i = 0; i < n; i++) {
      const len = Math.hypot(this.nx[i], this.ny[i], this.nz[i]);
      if (len > 1e-6) {
        this.nx[i] /= len;
        this.ny[i] /= len;
        this.nz[i] /= len;
      }
    }
  }

  /**
   * Advances XPBD physical relaxation by `steps` iterations.
   */
  step(steps = 1, { lightDirectionY = 1.0, windPhase = 0, windStrength = 0 } = {}) {
    const n = this.count;
    if (n <= 1) return;

    const substeps = Math.max(1, config.physics.substeps);
    const damping = config.physics.damping;
    const turgorStrength = config.physics.turgorPressure;
    const gravityBase = config.physics.gravityBase;
    const repulseR = this.baseEdgeLength * 0.78;
    const repulseR2 = repulseR * repulseR;

    for (let s = 0; s < steps; s++) {
      this._computeVertexNormals();

      for (let sub = 0; sub < substeps; sub++) {
        // 1. Predict positions with environmental & morphogenetic forces
        for (let i = 0; i < n; i++) {
          this.ox[i] = this.px[i];
          this.oy[i] = this.py[i];
          this.oz[i] = this.pz[i];
          if (this.invMass[i] === 0) {
            this.px[i] = 0;
            this.py[i] = 0;
            this.pz[i] = 0;
            continue;
          }

          const trop = this.tropism[i];
          const turg = this.turgor[i];
          const radial = Math.hypot(this.px[i], this.pz[i]);

          // Phototropism (>0 climbs sunward) vs hanging vine gravitropism (<0 cascades over rim!)
          const verticalDrive = trop >= 0
            ? trop * 0.016 * lightDirectionY * turg - gravityBase * (1 - turg * 0.55)
            : trop * 0.022 - gravityBase * 0.75;

          // Gentle outward radial flare when hanging or branching so foliage drapes over the planter rim
          let radialPushX = 0;
          let radialPushZ = 0;
          if (radial > 1e-4) {
            const flare = trop < 0 ? 0.0085 : 0.0025;
            radialPushX = (this.px[i] / radial) * flare;
            radialPushZ = (this.pz[i] / radial) * flare;
          }

          const windX = windStrength > 0
            ? Math.sin(windPhase + this.py[i] * 1.8 + i * 0.3) * windStrength * 0.004 * Math.min(1.5, Math.abs(this.py[i]) + radial)
            : 0;

          const inflation = turgorStrength * turg * 0.25;
          this.px[i] += this.vx[i] * damping + this.nx[i] * inflation + radialPushX + windX;
          this.py[i] += this.vy[i] * damping + this.ny[i] * inflation + verticalDrive;
          this.pz[i] += this.vz[i] * damping + this.nz[i] * inflation + radialPushZ;
        }

        // 2. Solve structural edge length constraints
        const edgeStiff = 1 / (1 + config.physics.edgeCompliance * 12);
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

          const corr = ((dist - this.edgeRest[e]) / dist) * (edgeStiff / wSum);
          this.px[a] += dx * corr * wA;
          this.py[a] += dy * corr * wA;
          this.pz[a] += dz * corr * wA;
          this.px[b] -= dx * corr * wB;
          this.py[b] -= dy * corr * wB;
          this.pz[b] -= dz * corr * wB;
        }

        // 3. Solve cross-wing hinge bending constraints (Newton's 3rd law conserved!)
        const bendStiff = 1 / (1 + config.physics.bendCompliance * 18);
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

          const corr = ((dist - this.hingeRest[h]) / dist) * (bendStiff / wSum) * 0.45;
          this.px[c] += dx * corr * wC;
          this.py[c] += dy * corr * wC;
          this.pz[c] += dz * corr * wC;
          this.px[d] -= dx * corr * wD;
          this.py[d] -= dy * corr * wD;
          this.pz[d] -= dz * corr * wD;
        }

        // 4. Non-adjacent vertex self-repulsion (prevents branch/petal collapse)
        if (sub === substeps - 1 && n <= 200) {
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
              const push = ((repulseR - d) / d) * 0.22;
              this.px[i] -= dx * push;
              this.py[i] -= dy * push;
              this.pz[i] -= dz * push;
              this.px[j] += dx * push;
              this.py[j] += dy * push;
              this.pz[j] += dz * push;
            }
          }
        }

        // 5. Babylonian terrace stone planter basin & hanging cascade ledge boundary
        this.px[0] = 0;
        this.py[0] = 0;
        this.pz[0] = 0;
        for (let i = 1; i < n; i++) {
          const r = Math.hypot(this.px[i], this.pz[i]);
          if (r < this.ledgeRadius) {
            // Inside stone basin floor
            if (this.py[i] < 0.01) this.py[i] = 0.01;
          } else {
            // Overhanging the terrace ledge: vines can drape down the masonry wall!
            if (this.py[i] < -this.maxCascadeDrop) {
              this.py[i] = -this.maxCascadeDrop;
            }
            // Keep cascading tendrils outside the vertical stone wall cylinder
            if (this.py[i] < 0 && r < this.ledgeRadius + 0.04) {
              const pushOut = (this.ledgeRadius + 0.04) / Math.max(1e-4, r);
              this.px[i] *= pushOut;
              this.pz[i] *= pushOut;
            }
          }
        }

        // 6. Update velocities
        for (let i = 1; i < n; i++) {
          this.vx[i] = clamp(this.px[i] - this.ox[i], -0.25, 0.25);
          this.vy[i] = clamp(this.py[i] - this.oy[i], -0.25, 0.25);
          this.vz[i] = clamp(this.pz[i] - this.oz[i], -0.25, 0.25);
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
      this.px[idx] = Number(vec[0]) || 0;
      this.py[idx] = Number(vec[1]) || 0;
      this.pz[idx] = Number(vec[2]) || 0;
      this.vx[idx] = 0;
      this.vy[idx] = 0;
      this.vz[idx] = 0;
    }
  }
}
