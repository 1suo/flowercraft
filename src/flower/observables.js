import { config } from '../config.js';
import { clamp, clamp01 } from './determinism.js';
import { Flower } from './flower.js';

/**
 * Classifies an sRGB color tuple [r, g, b] in [0, 1] into one of 7 emergent
 * optical absorption bands derived purely from molecular Beer-Lambert transmittance.
 */
export function classifySpectralBand(rgb = [0.52, 0.52, 0.52]) {
  const r = clamp01(Number(rgb[0]) || 0);
  const g = clamp01(Number(rgb[1]) || 0);
  const b = clamp01(Number(rgb[2]) || 0);
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  if (chroma < 0.085) return 'alabaster';

  let hueDeg = 0;
  if (maxC === r) {
    hueDeg = 60 * (((g - b) / chroma) % 6);
  } else if (maxC === g) {
    hueDeg = 60 * ((b - r) / chroma + 2);
  } else {
    hueDeg = 60 * ((r - g) / chroma + 4);
  }
  if (hueDeg < 0) hueDeg += 360;

  if (hueDeg < 22 || hueDeg >= 332) return 'crimson';
  if (hueDeg < 72) return 'amber';
  if (hueDeg < 162) return 'emerald';
  if (hueDeg < 204) return 'cyan';
  if (hueDeg < 262) return 'cobalt';
  return 'violet';
}

export const SPECTRAL_BAND_LABELS = Object.freeze({
  crimson: 'Crimson Band',
  amber: 'Amber Band',
  emerald: 'Emerald Band',
  cyan: 'Cyan Band',
  cobalt: 'Cobalt Band',
  violet: 'Violet Band',
  alabaster: 'Alabaster Neutral',
});

const PROXY_TAU = Math.PI * 2;

/**
 * Shared coordinate-free physics proxy for fast headless ontogenetic screening
 * (evaluates full hg01 GeneVM, molecular reactions, basal-contact uptake, edge
 * transport, and genus-0 topology rewrites without running 3D XPBD relaxation).
 */
export class GraphTopologyPoseProxy {
  constructor({
    baseEdgeLength = config.hypergraph.baseEdgeLength,
    ledgeRadius = 0.52,
    maxCascadeDrop = 1.45,
    initialCapacity = 128,
  } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.ledgeRadius = ledgeRadius;
    this.maxCascadeDrop = maxCascadeDrop;
    this.groundFloorY = -maxCascadeDrop;
    const cap = Math.max(64, initialCapacity);
    this.count = 0;
    this.faceCount = 0;
    this._poseRevision = 1;
    this._syncedRevision = -1;
    this.sleeping = true;
    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pz = new Float32Array(cap);
    this.prevPx = new Float32Array(cap);
    this.prevPy = new Float32Array(cap);
    this.prevPz = new Float32Array(cap);
    this.indexToId = new Int32Array(cap).fill(-1);
    this._idToIdx = new Int32Array(cap).fill(-1);
    this.faceIndices = new Uint16Array(64);
    this._cellsByIndex = [];
    this.seedRootTetrahedron();
  }

  _ensureSlotCapacity(vertexId) {
    if (vertexId >= this._idToIdx.length) {
      let cap = Math.max(64, this._idToIdx.length);
      while (cap <= vertexId) cap *= 2;
      const grown = new Int32Array(cap).fill(-1);
      grown.set(this._idToIdx);
      this._idToIdx = grown;
    }
    if (this.count + 2 >= this.px.length) {
      const cap = this.px.length * 2;
      const growF32 = (arr) => {
        const next = new Float32Array(cap);
        next.set(arr);
        return next;
      };
      this.px = growF32(this.px);
      this.py = growF32(this.py);
      this.pz = growF32(this.pz);
      this.prevPx = growF32(this.prevPx);
      this.prevPy = growF32(this.prevPy);
      this.prevPz = growF32(this.prevPz);
      const ni = new Int32Array(cap).fill(-1);
      ni.set(this.indexToId);
      this.indexToId = ni;
    }
  }

  _putVertex(vertexId, x, y, z) {
    this._ensureSlotCapacity(vertexId);
    let idx = this._idToIdx[vertexId];
    if (idx < 0) {
      idx = this.count++;
      this._idToIdx[vertexId] = idx;
      this.indexToId[idx] = vertexId;
    }
    this.px[idx] = x;
    this.py[idx] = y;
    this.pz[idx] = z;
    this.prevPx[idx] = x;
    this.prevPy[idx] = y;
    this.prevPz[idx] = z;
    this._poseRevision++;
    return idx;
  }

  seedRootTetrahedron() {
    this.count = 0;
    this._idToIdx.fill(-1);
    const L = this.baseEdgeLength;
    this._putVertex(0, 0, 0, 0);
    for (let k = 0; k < 3; k++) {
      const id = k === 0 ? 1 : k === 1 ? 3 : 2;
      const ang = (PROXY_TAU * k) / 3;
      this._putVertex(id, Math.cos(ang) * L * 0.72, L * 0.82, Math.sin(ang) * L * 0.72);
    }
  }

  hasVertex(id) {
    return id >= 0 && id < this._idToIdx.length && this._idToIdx[id] >= 0;
  }

  getVertexPosition(id) {
    const idx = this.hasVertex(id) ? this._idToIdx[id] : -1;
    return idx >= 0 ? { x: this.px[idx], y: this.py[idx], z: this.pz[idx] } : { x: 0, y: 0.08, z: 0 };
  }

  snapshotPreviousPositions() {
    this.prevPx.set(this.px.subarray(0, this.count));
    this.prevPy.set(this.py.subarray(0, this.count));
    this.prevPz.set(this.pz.subarray(0, this.count));
  }

  removeVertex(vertexId) {
    if (!this.hasVertex(vertexId) || vertexId <= 3) return -1;
    const idx = this._idToIdx[vertexId];
    const last = this.count - 1;
    if (idx !== last) {
      const movedId = this.indexToId[last];
      this.px[idx] = this.px[last];
      this.py[idx] = this.py[last];
      this.pz[idx] = this.pz[last];
      this.prevPx[idx] = this.prevPx[last];
      this.prevPy[idx] = this.prevPy[last];
      this.prevPz[idx] = this.prevPz[last];
      this.indexToId[idx] = movedId;
      this._cellsByIndex[idx] = this._cellsByIndex[last];
      if (movedId >= 0) this._idToIdx[movedId] = idx;
    }
    this.indexToId[last] = -1;
    this._idToIdx[vertexId] = -1;
    this._cellsByIndex[last] = undefined;
    this.count = last;
    this._poseRevision++;
    return idx;
  }

  _meanCoords(ids) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let i = 0; i < ids.length; i++) {
      const v = ids[i];
      const idx = v >= 0 && v < this._idToIdx.length ? this._idToIdx[v] : -1;
      if (idx >= 0) {
        sx += this.px[idx];
        sy += this.py[idx];
        sz += this.pz[idx];
        n++;
      }
    }
    if (n === 0) return [0, this.baseEdgeLength, 0];
    return [sx / n, sy / n, sz / n];
  }

  seedSplitVertex(newId, pId, ri, rj, neighbors, tropism = 0.25, extrude = 0.2) {
    const [mx, my, mz] = this._meanCoords(neighbors?.length ? neighbors : [pId, ri, rj]);
    const pIdx = pId >= 0 && pId < this._idToIdx.length ? this._idToIdx[pId] : -1;
    const px0 = pIdx >= 0 ? this.px[pIdx] : mx;
    const pz0 = pIdx >= 0 ? this.pz[pIdx] : mz;
    let dx = mx - px0 * 0.5;
    let dz = mz - pz0 * 0.5;
    const r = Math.hypot(dx, dz) || 1e-4;
    dx /= r;
    dz /= r;
    const L = this.baseEdgeLength;
    this._putVertex(
      newId,
      mx + dx * L * (0.35 + extrude * 0.65),
      Math.max(-this.maxCascadeDrop, my + L * (0.35 + clamp(tropism, -0.5, 1) * 0.45)),
      mz + dz * L * (0.35 + extrude * 0.65),
    );
  }

  seedEdgeVertex(newId, a, b, c, d, tropism = 0.25) {
    const [mx, my, mz] = this._meanCoords([a, b]);
    const [ox, , oz] = this._meanCoords([c, d]);
    let dx = mx - ox;
    let dz = mz - oz;
    const r = Math.hypot(dx, dz) || 1e-4;
    dx /= r;
    dz /= r;
    const L = this.baseEdgeLength;
    this._putVertex(
      newId,
      mx + dx * L * 0.28,
      Math.max(-this.maxCascadeDrop, my + L * 0.24 * clamp(tropism, -0.5, 1)),
      mz + dz * L * 0.28,
    );
  }

  seedNewVertex(newId, anchor, extrude = 0.42, tropism = 0.25) {
    const list = Array.isArray(anchor) ? anchor : [0];
    const [mx, my, mz] = this._meanCoords(list);
    const r = Math.hypot(mx, mz);
    let dx, dz;
    if (r > 1e-5) {
      dx = mx / r;
      dz = mz / r;
    } else {
      const ang = (newId * 2.399963229728653) % PROXY_TAU;
      dx = Math.cos(ang);
      dz = Math.sin(ang);
    }
    const L = this.baseEdgeLength;
    this._putVertex(
      newId,
      mx + dx * L * (0.38 + extrude * 0.68),
      Math.max(-this.maxCascadeDrop, my + L * (0.32 + clamp(tropism, -0.6, 1) * 0.56)),
      mz + dz * L * (0.38 + extrude * 0.68),
    );
  }

  syncFromFlower(hypergraph, cellsById = null, cellArray = null) {
    if (this.count === 0) this.seedRootTetrahedron();
    for (const v of hypergraph.vertexSet) {
      if (!this.hasVertex(v)) {
        const nbrs = hypergraph.getNeighbors(v);
        const [mx, my, mz] = this._meanCoords(nbrs);
        this._putVertex(v, mx, my + this.baseEdgeLength * 0.25, mz);
      }
    }
    if (cellsById) {
      this._cellsByIndex.length = this.count;
      for (let i = 0; i < this.count; i++) {
        const id = this.indexToId[i];
        this._cellsByIndex[i] = cellArray ? (cellArray[id] || cellsById.get(id)) : cellsById.get(id);
      }
    }
    const fCount = hypergraph.faceCount;
    this.faceCount = fCount;
    if (this.faceIndices.length < fCount * 3) {
      this.faceIndices = new Uint16Array(Math.max(64, fCount * 6));
    }
    for (let k = 0; k < fCount * 3; k++) {
      const v = hypergraph.heVert[k];
      this.faceIndices[k] = this.hasVertex(v) ? this._idToIdx[v] : 0;
    }
    this._syncedRevision = hypergraph.topologyRevision;
    this._poseRevision++;
  }

  step() {
    this._poseRevision++;
  }

  relax() {
    return false;
  }

  setEnvironmentColliders() {}
  setEnvironmentStimulus() { return false; }
  exportCoordinatesById() { return {}; }
  exportLivePoseById() { return {}; }
}

export function createGraphOnlyFlower(options = {}) {
  const flw = new Flower(options);
  const proxy = new GraphTopologyPoseProxy({
    baseEdgeLength: flw.physics?.baseEdgeLength || config.hypergraph.baseEdgeLength,
    ledgeRadius: flw.physics?.ledgeRadius ?? 0.52,
    maxCascadeDrop: flw.physics?.maxCascadeDrop ?? 1.45,
    initialCapacity: Math.min(1024, Math.max(64, (options.maxVertices || 640) + 16)),
  });
  proxy.seedRootTetrahedron();
  proxy.syncFromFlower(flw.hypergraph, flw.cells);
  flw.physics = proxy;
  return flw;
}

/**
 * Extracts strictly first-principles physical, metabolic, biochemical, and optical
 * observables from a living Flower without any organ templates or hardcoded archetypes.
 */
export function extractEmergentObservables(flower, sourceContext = null) {
  const ctx = sourceContext || flower?.context;
  const inputKeys = new Set(
    Array.isArray(ctx?.molecules)
      ? ctx.molecules.map((entry) => (entry?.chemical || entry)?.getStructuralKey?.()).filter(Boolean)
      : [],
  );

  const cells = flower?.cells;
  const phys = flower?.physics;
  const hg = flower?.hypergraph;
  const n = Math.max(1, cells?.size || 0);

  let sumEnergy = 0;
  let sumTurgor = 0;
  let sumMass = 0;
  let sumSurfaceExport = 0;
  let sumChromo = 0;
  let maxLum = 0;
  let rWeight = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  let minY = 0;
  let maxY = 0.08;
  let maxR = 0.04;

  const novelByKey = new Map();
  const allSpeciesKeys = new Set();

  if (cells && phys) {
    const px = phys.px;
    const py = phys.py;
    const pz = phys.pz;
    const idToIdx = phys._idToIdx;

    for (const [v, cell] of cells.entries()) {
      sumEnergy += cell.energy;
      const turg = cell.turgor;
      sumTurgor += turg;
      sumMass += cell.structuralMass;
      sumSurfaceExport += cell.surfacePollenAmount();

      const app = cell.getAppearance();
      if (app.luminescence > maxLum) maxLum = app.luminescence;
      const cellChromo = Math.max(app.r, app.g, app.b) - Math.min(app.r, app.g, app.b);
      sumChromo += cellChromo;
      const w = 0.15 + cellChromo;
      rWeight += w;
      rSum += app.r * w;
      gSum += app.g * w;
      bSum += app.b * w;

      const idx = idToIdx && v < idToIdx.length ? idToIdx[v] : -1;
      if (idx >= 0) {
        const x = px[idx];
        const y = py[idx];
        const z = pz[idx];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        const r = Math.hypot(x, z);
        if (r > maxR) maxR = r;
      }

      const cCount = cell._chemCount;
      const cRefs = cell._chemRefs;
      const cAmts = cell._chemAmts;
      for (let i = 0; i < cCount; i++) {
        const chem = cRefs[i];
        const amt = cAmts[i];
        if (!chem || !(amt > 0.01)) continue;
        const sk = chem.getStructuralKey();
        allSpeciesKeys.add(sk);
        if (!inputKeys.has(sk)) {
          const prev = novelByKey.get(sk);
          if (prev) prev.amount += amt;
          else novelByKey.set(sk, { chemical: chem, amount: amt });
        }
      }
      if (cell._surfacePool && cell._surfacePool.size > 0) {
        for (const [sk, entry] of cell._surfacePool.entries()) {
          if (!(entry.amount > 0.01)) continue;
          allSpeciesKeys.add(sk);
          if (!inputKeys.has(sk)) {
            const prev = novelByKey.get(sk);
            if (prev) prev.amount += entry.amount;
            else novelByKey.set(sk, { chemical: entry.chemical, amount: entry.amount });
          }
        }
      }
    }
  }

  let area2 = 0;
  let vol6 = 0;
  if (phys && phys.faceCount > 0 && phys.faceIndices && phys.px) {
    const { px, py, pz, faceIndices, faceCount } = phys;
    for (let f = 0; f < faceCount; f++) {
      const fb = f * 3;
      const i0 = faceIndices[fb];
      const i1 = faceIndices[fb + 1];
      const i2 = faceIndices[fb + 2];
      const x0 = px[i0], y0 = py[i0], z0 = pz[i0];
      const x1 = px[i1], y1 = py[i1], z1 = pz[i1];
      const x2 = px[i2], y2 = py[i2], z2 = pz[i2];
      vol6 += x0 * (y1 * z2 - z1 * y2) + y0 * (z1 * x2 - x1 * z2) + z0 * (x1 * y2 - y1 * x2);
      const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
      const bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
      area2 += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    }
  }
  const surfaceArea = area2 * 0.5;
  const enclosedVolume = Math.abs(vol6) / 6;
  const areaToVolume = enclosedVolume > 1e-6
    ? surfaceArea / Math.cbrt(enclosedVolume * enclosedVolume)
    : 0;

  const meanEnergy = sumEnergy / n;
  const meanTurgor = sumTurgor / n;
  const meanStructuralMass = sumMass / n;
  const cellCount = cells?.size || 0;
  const faceCount = hg?.faceCount || 0;
  const height = Math.max(0, maxY - minY);
  const overhang = Math.max(0, maxR - (phys?.ledgeRadius ?? 0.52));
  const cascadeDrop = Math.max(0, -minY);
  const vitality = clamp01(meanEnergy * 0.52 + meanTurgor * 0.30 + clamp01(cellCount / 16) * 0.18);
  const viable = cellCount > 4 && meanEnergy >= 0.08;

  const dominantRgb = rWeight > 1e-5
    ? [
      Number(clamp01(rSum / rWeight).toFixed(3)),
      Number(clamp01(gSum / rWeight).toFixed(3)),
      Number(clamp01(bSum / rWeight).toFixed(3)),
    ]
    : [0.52, 0.52, 0.52];
  const spectralBand = classifySpectralBand(dominantRgb);

  const novelSynthesizedMolecules = [...novelByKey.entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([structuralKey, entry]) => ({
      structuralKey,
      id: entry.chemical.id,
      name: entry.chemical.name,
      formula: entry.chemical.formula,
      chemical: entry.chemical,
      amount: Number((entry.amount / n).toFixed(3)),
      rgb: entry.chemical.optics.rgb,
    }));

  return {
    metabolic: {
      meanEnergy: Number(meanEnergy.toFixed(3)),
      meanTurgor: Number(meanTurgor.toFixed(3)),
      meanStructuralMass: Number(meanStructuralMass.toFixed(3)),
      vitality: Number(vitality.toFixed(3)),
      viable,
    },
    spatial: {
      cellCount,
      faceCount,
      height: Number(height.toFixed(3)),
      radius: Number(maxR.toFixed(3)),
      overhang: Number(overhang.toFixed(3)),
      cascadeDrop: Number(cascadeDrop.toFixed(3)),
      surfaceArea: Number(surfaceArea.toFixed(4)),
      enclosedVolume: Number(enclosedVolume.toFixed(5)),
      areaToVolume: Number(areaToVolume.toFixed(3)),
    },
    biochemistry: {
      totalIntracellularSpecies: allSpeciesKeys.size,
      novelCount: novelSynthesizedMolecules.length,
      novelSynthesizedKeys: novelSynthesizedMolecules.map((m) => m.structuralKey),
      novelSynthesizedMolecules,
      surfaceExportFlux: Number((sumSurfaceExport / n).toFixed(3)),
    },
    optics: {
      dominantRgb,
      spectralBand,
      spectralLabel: SPECTRAL_BAND_LABELS[spectralBand] || 'Neutral',
      chromophoreMean: Number(clamp01(sumChromo / n).toFixed(3)),
      maxLuminescence: Number(clamp01(maxLum).toFixed(3)),
    },
  };
}
