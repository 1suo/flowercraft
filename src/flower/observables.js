import { config } from '../config.js';
import { clamp01 } from './determinism.js';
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

/**
 * Coordinate-free physics proxy for fast headless ontogenetic screening
 * (evaluates full hg01 GeneVM, molecular reactions, edge transport, and genus-0
 * topology rewrites without running 3D XPBD relaxation iterations).
 */
export class GraphTopologyPoseProxy {
  constructor({ baseEdgeLength = config.hypergraph.baseEdgeLength, ledgeRadius = 0.52, maxCascadeDrop = 1.45 } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.ledgeRadius = ledgeRadius;
    this.maxCascadeDrop = maxCascadeDrop;
    this.groundFloorY = -maxCascadeDrop;
    this.count = 4;
    this.faceCount = 4;
    this.px = new Float32Array(64);
    this.py = new Float32Array(64);
    this.pz = new Float32Array(64);
    this.prevPx = new Float32Array(64);
    this.prevPy = new Float32Array(64);
    this.prevPz = new Float32Array(64);
    this._idToIdx = new Int32Array(64).fill(-1);
    this.indexToId = [0, 1, 2, 3];
    this.faceIndices = new Uint16Array(64);
    this._cellsByIndex = [];
    this._syncedRevision = -1;
    this._poseRevision = 0;
    this.sleeping = true;
    for (let i = 0; i < 4; i++) {
      this._idToIdx[i] = i;
      this.py[i] = i === 0 ? 0.02 : baseEdgeLength * 0.72;
    }
  }

  _ensure(needed) {
    if (needed <= this.px.length) return;
    let cap = this.px.length * 2;
    while (cap < needed) cap *= 2;
    const grow = (arr) => {
      const next = new Float32Array(cap);
      next.set(arr);
      return next;
    };
    this.px = grow(this.px);
    this.py = grow(this.py);
    this.pz = grow(this.pz);
    this.prevPx = grow(this.prevPx);
    this.prevPy = grow(this.prevPy);
    this.prevPz = grow(this.prevPz);
  }

  _setIdx(id, idx) {
    if (id >= this._idToIdx.length) {
      let cap = this._idToIdx.length * 2;
      while (cap <= id) cap *= 2;
      const next = new Int32Array(cap).fill(-1);
      next.set(this._idToIdx);
      this._idToIdx = next;
    }
    this._idToIdx[id] = idx;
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

  _seedAt(newId, parents, tropism = 0.2) {
    if (this.hasVertex(newId)) return;
    const idx = this.count++;
    this._ensure(this.count);
    this._setIdx(newId, idx);
    this.indexToId[idx] = newId;
    let sumY = 0;
    let cnt = 0;
    for (let k = 0; k < parents.length; k++) {
      const pIdx = this.hasVertex(parents[k]) ? this._idToIdx[parents[k]] : -1;
      if (pIdx >= 0) {
        sumY += this.py[pIdx];
        cnt++;
      }
    }
    const baseY = cnt > 0 ? sumY / cnt : this.baseEdgeLength;
    this.py[idx] = Math.max(-this.maxCascadeDrop, baseY + this.baseEdgeLength * (0.25 + tropism * 0.45));
    this.prevPy[idx] = this.py[idx];
  }

  seedNewVertex(newId, parents = [], _extrude = 0.4, tropism = 0.2) {
    this._seedAt(newId, parents, tropism);
  }

  seedEdgeVertex(newId, a, b, _c, _d, tropism = 0.2) {
    this._seedAt(newId, [a, b], tropism);
  }

  seedSplitVertex(newId, pId, ri, rj, _nbrs, tropism = 0.2) {
    this._seedAt(newId, [pId, ri, rj], tropism);
  }

  removeVertex(id) {
    if (!this.hasVertex(id) || id <= 3) return -1;
    const idx = this._idToIdx[id];
    const last = this.count - 1;
    if (idx !== last) {
      const movedId = this.indexToId[last];
      this.px[idx] = this.px[last];
      this.py[idx] = this.py[last];
      this.pz[idx] = this.pz[last];
      this.indexToId[idx] = movedId;
      this._setIdx(movedId, idx);
    }
    this.indexToId.length = last;
    this._idToIdx[id] = -1;
    this.count = last;
    return idx;
  }

  syncFromFlower(hypergraph, cellsById, cellArray = null) {
    for (const v of hypergraph.vertexSet) {
      if (!this.hasVertex(v)) this._seedAt(v, hypergraph.getNeighbors(v), 0.2);
    }
    this._cellsByIndex.length = this.count;
    for (let i = 0; i < this.count; i++) {
      const id = this.indexToId[i];
      this._cellsByIndex[i] = cellArray ? (cellArray[id] || cellsById.get(id)) : cellsById.get(id);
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
    baseEdgeLength: flw.physics.baseEdgeLength,
    ledgeRadius: flw.physics.ledgeRadius,
    maxCascadeDrop: flw.physics.maxCascadeDrop,
  });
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
