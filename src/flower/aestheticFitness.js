import { config } from '../config.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
} from './contextChemistry.js';
import { clamp, clamp01, DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { OPCODE_TABLE } from './genevm.js';
import { Gene, Genotype } from './genotype.js';

const TAU = Math.PI * 2;

export const HABIT_NICHE_LABELS = Object.freeze([
  'Rosette Chalice',
  'Flared Corolla',
  'Branched Crown',
  'Stalked Spire',
]);

export const SYMMETRY_NICHE_LABELS = Object.freeze([
  'Bilateral / Cup (1-2)',
  'Trimeric Whorl (3)',
  'Tetrameric Cross (4)',
  'Pentameric+ Blossom (5+)',
]);

export const PALETTE_NICHE_LABELS = Object.freeze([
  'Botanical Jade',
  'Solar Terracotta',
  'Lapis & Violet',
  'Polychrome / Luminous',
]);

/**
 * Zero-solver topological pose proxy replacing PhysicsXPBD during pure mesh-graph ontogenesis.
 * Maintains O(1) slot bookkeeping and lightweight topological height/radius proxies so
 * Flower.grow() executes full cis-regulated GeneVM, enzymatic reactions, vascular diffusion,
 * and genus-0 Hypergraph rewrites with zero XPBD constraint or collision overhead.
 */
export class GraphTopologyPoseProxy {
  constructor({ baseEdgeLength = config.hypergraph.baseEdgeLength, initialCapacity = 128 } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.count = 0;
    this._poseRevision = 1;
    this._syncedRevision = -1;
    this.px = new Float32Array(initialCapacity);
    this.py = new Float32Array(initialCapacity);
    this.pz = new Float32Array(initialCapacity);
    this.prevPx = this.px;
    this.prevPy = this.py;
    this.prevPz = this.pz;
    this.indexToId = new Int32Array(initialCapacity).fill(-1);
    this._idToIdx = new Int32Array(initialCapacity).fill(-1);
    this._cellsByIndex = [];
    this.faceCount = 0;
    this.faceIndices = new Uint16Array(0);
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
      const nx = new Float32Array(cap);
      const ny = new Float32Array(cap);
      const nz = new Float32Array(cap);
      const ni = new Int32Array(cap).fill(-1);
      nx.set(this.px);
      ny.set(this.py);
      nz.set(this.pz);
      ni.set(this.indexToId);
      this.px = nx;
      this.py = ny;
      this.pz = nz;
      this.prevPx = nx;
      this.prevPy = ny;
      this.prevPz = nz;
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
      const ang = (TAU * k) / 3;
      this._putVertex(id, Math.cos(ang) * L * 0.72, L * 0.82, Math.sin(ang) * L * 0.72);
    }
  }

  snapshotPreviousPositions() {}

  removeVertex(vertexId) {
    if (vertexId < 0 || vertexId >= this._idToIdx.length) return -1;
    const idx = this._idToIdx[vertexId];
    if (idx < 0) return -1;
    const last = this.count - 1;
    if (idx !== last) {
      const movedId = this.indexToId[last];
      this.px[idx] = this.px[last];
      this.py[idx] = this.py[last];
      this.pz[idx] = this.pz[last];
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
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let n = 0;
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
    const lift = L * (0.35 + clamp(tropism, -0.5, 1) * 0.45);
    const out = L * (0.35 + extrude * 0.65);
    this._putVertex(newId, mx + dx * out, Math.max(0, my + lift), mz + dz * out);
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
      Math.max(0, my + L * 0.24 * clamp(tropism, -0.5, 1)),
      mz + dz * L * 0.28,
    );
  }

  seedNewVertex(newId, anchor, extrude = 0.42, tropism = 0.25) {
    const list = Array.isArray(anchor) ? anchor : [0];
    const [mx, my, mz] = this._meanCoords(list);
    let r = Math.hypot(mx, mz);
    let dx;
    let dz;
    if (r > 1e-5) {
      dx = mx / r;
      dz = mz / r;
    } else {
      const ang = ((newId * 2.399963229728653) % TAU);
      dx = Math.cos(ang);
      dz = Math.sin(ang);
    }
    const L = this.baseEdgeLength;
    const out = L * (0.38 + extrude * 0.68);
    const lift = L * (0.32 + clamp(tropism, -0.6, 1) * 0.56);
    this._putVertex(newId, mx + dx * out, Math.max(0, my + lift), mz + dz * out);
  }

  syncFromFlower(hypergraph) {
    if (this.count === 0) this.seedRootTetrahedron();
    for (const v of hypergraph.vertexSet) {
      if (v >= this._idToIdx.length || this._idToIdx[v] < 0) {
        const nbrs = hypergraph.getNeighbors(v);
        const [mx, my, mz] = this._meanCoords(nbrs);
        this._putVertex(v, mx, my + this.baseEdgeLength * 0.25, mz);
      }
    }
    this._syncedRevision = hypergraph.topologyRevision;
    this._poseRevision++;
  }

  step() {}

  relax() {
    return false;
  }
}

/**
 * Instantiates a Flower wired to GraphTopologyPoseProxy so developmental growth
 * operates strictly on the mesh graph, chemistry, and GeneVM with zero XPBD solver cost.
 */
export function createGraphOnlyFlower(options = {}) {
  const flower = new Flower(options);
  const proxy = new GraphTopologyPoseProxy({
    baseEdgeLength: flower.physics?.baseEdgeLength || config.hypergraph.baseEdgeLength,
    initialCapacity: Math.min(512, Math.max(64, (options.maxVertices || 160) + 16)),
  });
  proxy.seedRootTetrahedron();
  proxy.syncFromFlower(flower.hypergraph);
  flower.physics = proxy;
  return flower;
}

/**
 * Converts linear sRGB [0..1] into Björn Ottosson's perceptual OKLab (L, a, b),
 * returning [L, a, b, chroma, hue].
 */
export function linearRgbToOklab(rRaw, gRaw, bRaw) {
  const r = clamp(rRaw, 0, 1.5);
  const g = clamp(gRaw, 0, 1.5);
  const b = clamp(bRaw, 0, 1.5);

  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b));
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b));
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b));

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const okb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const chroma = Math.hypot(a, okb);
  const hue = Math.atan2(okb, a);
  return [L, a, okb, chroma, hue];
}

/**
 * Computes a purely intrinsic, coordinate-free topological azimuth angle theta(v) in (-pi, pi]
 * on the genus-0 triangulation punctured at root vertex 0 via harmonic Jacobi relaxation
 * seeded from the oriented cyclic 1-ring around vertex 0.
 */
export function computeTopologicalAzimuth(hypergraph, hopArr = hypergraph.computeRootDistanceArray()) {
  const maxId = hypergraph.maxVertexId + 1;
  const cosU = new Float32Array(maxId);
  const sinW = new Float32Array(maxId);
  const nextU = new Float32Array(maxId);
  const nextW = new Float32Array(maxId);
  const pinned = new Uint8Array(maxId);
  const theta = new Float32Array(maxId);

  pinned[0] = 1;
  const rootRing = hypergraph.getOrderedRing(0);
  const ringLen = Math.max(1, rootRing.length);
  for (let m = 0; m < rootRing.length; m++) {
    const v = rootRing[m];
    const ang = (TAU * m) / ringLen;
    cosU[v] = Math.cos(ang);
    sinW[v] = Math.sin(ang);
    pinned[v] = 1;
  }

  const edgeTable = hypergraph.getUndirectedEdgeTable();
  const { adjOffsets, adjTargets } = edgeTable;

  // Bucket vertices by geodesic hop distance so distal cells inherit parent angular sector first
  let maxHop = 1;
  for (const v of hypergraph.vertexSet) {
    if (hopArr[v] > maxHop) maxHop = hopArr[v];
  }
  const byHop = Array.from({ length: maxHop + 1 }, () => []);
  for (const v of hypergraph.vertexSet) {
    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    byHop[h].push(v);
  }

  for (let h = 2; h <= maxHop; h++) {
    const bucket = byHop[h];
    for (let i = 0; i < bucket.length; i++) {
      const v = bucket[i];
      if (pinned[v]) continue;
      let su = 0;
      let sw = 0;
      let cnt = 0;
      const start = adjOffsets[v];
      const end = adjOffsets[v + 1];
      for (let e = start; e < end; e++) {
        const nb = adjTargets[e];
        if (hopArr[nb] < h && nb !== 0) {
          su += cosU[nb];
          sw += sinW[nb];
          cnt++;
        }
      }
      if (cnt > 0) {
        const norm = Math.hypot(su, sw);
        if (norm > 1e-6) {
          cosU[v] = su / norm;
          sinW[v] = sw / norm;
        } else {
          const fallback = ((v * 2.399963229728653) % TAU);
          cosU[v] = Math.cos(fallback);
          sinW[v] = Math.sin(fallback);
        }
      }
    }
  }

  // 8 harmonic circular Jacobi sweeps across the 2-manifold graph
  const Sweeps = 8;
  for (let iter = 0; iter < Sweeps; iter++) {
    for (const v of hypergraph.vertexSet) {
      if (pinned[v]) {
        nextU[v] = cosU[v];
        nextW[v] = sinW[v];
        continue;
      }
      const hv = hopArr[v];
      let su = cosU[v] * 0.35;
      let sw = sinW[v] * 0.35;
      const start = adjOffsets[v];
      const end = adjOffsets[v + 1];
      for (let e = start; e < end; e++) {
        const nb = adjTargets[e];
        if (nb === 0) continue;
        const w = hopArr[nb] < hv ? 1.35 : hopArr[nb] === hv ? 1.0 : 0.65;
        su += cosU[nb] * w;
        sw += sinW[nb] * w;
      }
      const norm = Math.hypot(su, sw);
      if (norm > 1e-6) {
        nextU[v] = su / norm;
        nextW[v] = sw / norm;
      } else {
        nextU[v] = cosU[v];
        nextW[v] = sinW[v];
      }
    }
    for (const v of hypergraph.vertexSet) {
      cosU[v] = nextU[v];
      sinW[v] = nextW[v];
    }
  }

  for (const v of hypergraph.vertexSet) {
    theta[v] = v === 0 ? 0 : Math.atan2(sinW[v], cosU[v]);
  }
  return { theta, cosU, sinW, maxHop };
}

function circularSpacingEvenness(angles) {
  const k = angles.length;
  if (k <= 1) return 0;
  const sorted = [...angles]
    .map((a) => ((a % TAU) + TAU) % TAU)
    .sort((a, b) => a - b);
  const ideal = TAU / k;
  let sqErr = 0;
  for (let i = 0; i < k; i++) {
    const next = i + 1 < k ? sorted[i + 1] : sorted[0] + TAU;
    const gap = next - sorted[i];
    const diff = (gap - ideal) / ideal;
    sqErr += diff * diff;
  }
  const rmse = Math.sqrt(sqErr / k);
  return clamp01(1 - rmse * 0.85);
}

/**
 * Extracts geodesic level-sets and super-level connected organ lobes (Reeb / discrete Morse decomposition)
 * purely on the mesh graph without 3D coordinates.
 */
export function analyzeReebOrganTopology(hypergraph, hopArr, maxHop, theta, oklabByVertex) {
  const n = hypergraph.vertexCount;
  const levelCounts = new Int32Array(maxHop + 1);
  for (const v of hypergraph.vertexSet) {
    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    levelCounts[h]++;
  }

  const edgeTable = hypergraph.getUndirectedEdgeTable();
  const { adjOffsets, adjTargets } = edgeTable;
  const maxId = hypergraph.maxVertexId + 1;

  // Count distinct connected local maxima caps of geodesic hop distance (filtering 1-vertex degree-3 pimples)
  const isLocalPeak = new Uint8Array(maxId);
  for (const v of hypergraph.vertexSet) {
    if (v === 0 || hopArr[v] < 2) continue;
    const hv = hopArr[v];
    const start = adjOffsets[v];
    const end = adjOffsets[v + 1];
    let strictlyHigher = 0;
    let strictlyLower = 0;
    for (let e = start; e < end; e++) {
      const nb = adjTargets[e];
      if (hopArr[nb] > hv) strictlyHigher++;
      else if (hopArr[nb] < hv) strictlyLower++;
    }
    if (strictlyHigher === 0 && strictlyLower > 0) isLocalPeak[v] = 1;
  }

  const peakVisited = new Uint8Array(maxId);
  let tipCapCount = 0;
  let pimplePeakCount = 0;
  const queue = [];
  for (const v of hypergraph.vertexSet) {
    if (!isLocalPeak[v] || peakVisited[v]) continue;
    queue.length = 0;
    queue.push(v);
    peakVisited[v] = 1;
    let compSize = 0;
    let minDeg = 99;
    while (queue.length > 0) {
      const cur = queue.pop();
      compSize++;
      const deg = adjOffsets[cur + 1] - adjOffsets[cur];
      if (deg < minDeg) minDeg = deg;
      const s = adjOffsets[cur];
      const e = adjOffsets[cur + 1];
      for (let i = s; i < e; i++) {
        const nb = adjTargets[i];
        if (isLocalPeak[nb] && !peakVisited[nb]) {
          peakVisited[nb] = 1;
          queue.push(nb);
        }
      }
    }
    if (compSize === 1 && minDeg === 3) {
      pimplePeakCount++;
    } else {
      tipCapCount++;
    }
  }

  // Stem constriction vs upper corolla / canopy expansion
  const splitLevel = Math.max(1, Math.floor(maxHop * 0.45));
  let stemWidth = Infinity;
  for (let h = 1; h <= splitLevel; h++) {
    if (levelCounts[h] > 0 && levelCounts[h] < stemWidth) stemWidth = levelCounts[h];
  }
  if (!Number.isFinite(stemWidth)) stemWidth = levelCounts[1] || 3;

  let crownWidth = 0;
  let crownPeakLevel = splitLevel;
  for (let h = splitLevel + 1; h <= maxHop; h++) {
    if (levelCounts[h] > crownWidth) {
      crownWidth = levelCounts[h];
      crownPeakLevel = h;
    }
  }
  if (crownWidth === 0) crownWidth = levelCounts[maxHop] || stemWidth;
  const flareRatio = crownWidth / Math.max(2, stemWidth);

  // Scan super-level cuts { v : hopArr[v] >= hCut } to detect persistent multi-cell petals / branches
  const minLobeVertices = Math.max(3, Math.floor(n * 0.04));
  const minCut = Math.max(2, Math.floor(maxHop * 0.38));
  const maxCut = Math.max(minCut, maxHop - 1);

  let bestCut = {
    cutHop: minCut,
    lobeCount: 1,
    lobes: [],
    lobeSizeBalance: 0,
    lobeAngularEvenness: 0,
    lobeColorHomology: 0,
    quality: 0,
  };

  const visited = new Uint8Array(maxId);
  for (let hCut = minCut; hCut <= maxCut; hCut++) {
    visited.fill(0);
    const lobes = [];
    for (const v of hypergraph.vertexSet) {
      if (v === 0 || hopArr[v] < hCut || visited[v]) continue;
      queue.length = 0;
      queue.push(v);
      visited[v] = 1;
      let size = 0;
      let maxLobeHop = hCut;
      let su = 0;
      let sw = 0;
      let sumL = 0;
      let sumA = 0;
      let sumB = 0;
      while (queue.length > 0) {
        const cur = queue.pop();
        size++;
        if (hopArr[cur] > maxLobeHop) maxLobeHop = hopArr[cur];
        su += Math.cos(theta[cur]);
        sw += Math.sin(theta[cur]);
        const lab = oklabByVertex[cur];
        if (lab) {
          sumL += lab[0];
          sumA += lab[1];
          sumB += lab[2];
        }
        const s = adjOffsets[cur];
        const e = adjOffsets[cur + 1];
        for (let i = s; i < e; i++) {
          const nb = adjTargets[i];
          if (nb !== 0 && hopArr[nb] >= hCut && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
      const persistence = maxLobeHop - hCut + 1;
      if (size >= minLobeVertices && (persistence >= 2 || size >= minLobeVertices + 2)) {
        lobes.push({
          size,
          persistence,
          angle: Math.atan2(sw, su),
          meanLab: [sumL / size, sumA / size, sumB / size],
        });
      }
    }

    if (lobes.length === 0) continue;
    lobes.sort((a, b) => b.size - a.size);

    let sizeBalance = 0;
    let angularEvenness = 0;
    let colorHomology = 0;

    if (lobes.length >= 2) {
      const meanSize = lobes.reduce((acc, l) => acc + l.size, 0) / lobes.length;
      const variance = lobes.reduce((acc, l) => acc + (l.size - meanSize) ** 2, 0) / lobes.length;
      const cv = Math.sqrt(variance) / Math.max(1, meanSize);
      sizeBalance = clamp01(1 - cv * 0.95);
      angularEvenness = circularSpacingEvenness(lobes.map((l) => l.angle));

      let pairDistSum = 0;
      let pairCnt = 0;
      for (let i = 0; i < lobes.length; i++) {
        for (let j = i + 1; j < lobes.length; j++) {
          const dL = lobes[i].meanLab[0] - lobes[j].meanLab[0];
          const dA = lobes[i].meanLab[1] - lobes[j].meanLab[1];
          const dB = lobes[i].meanLab[2] - lobes[j].meanLab[2];
          pairDistSum += Math.hypot(dL, dA, dB);
          pairCnt++;
        }
      }
      const meanPairDeltaE = pairCnt > 0 ? pairDistSum / pairCnt : 0;
      colorHomology = clamp01(1 - meanPairDeltaE * 3.2);
    }

    const totalLobeCoverage = lobes.reduce((acc, l) => acc + l.size, 0) / Math.max(1, n);
    // Sweet spot for botanical organ count is 3..8 balanced petals/fronds/branches (with 2-fold bilateral also valid)
    const countPref = lobes.length === 1
      ? 0.25
      : lobes.length === 2
        ? 0.68
        : lobes.length <= 7
          ? 1.0
          : clamp01(1 - (lobes.length - 7) * 0.14);
    const quality = countPref
      * (0.35 + 0.35 * sizeBalance + 0.30 * angularEvenness)
      * clamp01(totalLobeCoverage * 2.4);

    if (quality > bestCut.quality) {
      bestCut = {
        cutHop: hCut,
        lobeCount: lobes.length,
        lobes,
        lobeSizeBalance: sizeBalance,
        lobeAngularEvenness: angularEvenness,
        lobeColorHomology: colorHomology,
        quality,
      };
    }
  }

  return {
    levelCounts: Array.from(levelCounts),
    stemWidth,
    crownWidth,
    crownPeakLevel,
    flareRatio,
    tipCapCount,
    pimplePeakCount,
    bestCut,
  };
}

/**
 * Evaluates the complete coordinate-free Mesh-Graph & Cellular-Optics Aesthetic Fitness Landscape.
 * Never reads 3D XYZ vertex coordinates; operates exclusively on `flower.hypergraph` and `flower.cells`.
 */
export function evaluateMeshAestheticFitness(flower, {
  targetMinVertices = 26,
  idealVertices = 56,
  maxCleanVertices = 260,
  initialContextKeys = null,
} = {}) {
  const hg = flower.hypergraph;
  const n = hg.vertexCount;
  const manifold = hg.validateManifold();
  if (!manifold.valid || n < 5) {
    return {
      validManifold: manifold.valid,
      aestheticScore: 0,
      cleanlinessGate: 0,
      ontogenyVitalityScore: 0,
      architectureScore: 0,
      symmetryScore: 0,
      regularityScore: 0,
      chromaticScore: 0,
      pollinatorScore: 0,
      bestSymmetryOrder: 1,
      niche: {
        habitBin: 0,
        symmetryBin: 0,
        paletteBin: 0,
        key: '0-0-0',
        label: `${HABIT_NICHE_LABELS[0]} · ${SYMMETRY_NICHE_LABELS[0]} · ${PALETTE_NICHE_LABELS[0]}`,
      },
      diagnostics: { vertexCount: n, maxHop: 1, lobeCount: 0, flareRatio: 1, deltaEStemToCrown: 0 },
    };
  }

  const hopArr = hg.computeRootDistanceArray();
  const edgeTable = hg.getUndirectedEdgeTable();
  const { edgePairs, edgeCount, degrees } = edgeTable;
  const { theta, maxHop } = computeTopologicalAzimuth(hg, hopArr);

  const maxId = hg.maxVertexId + 1;
  const oklabByVertex = new Array(maxId);
  const lumByVertex = new Float32Array(maxId);

  const contextSpecies = initialContextKeys
    || new Set(flower.context.molecules.map((m) => m.chemical.getStructuralKey()));
  const totalSpecies = new Set();
  const synthesizedSpecies = new Set();
  const basalGeneCounts = new Map();
  const distalGeneCounts = new Map();

  let deg3Count = 0;
  let deg4Count = 0;
  let regularSheetCount = 0; // degrees 5, 6, 7 (smooth discrete Gaussian curvature)
  let hubCount = 0; // degree >= 9
  let sumEnergy = 0;
  let sumTurgor = 0;
  let basalLigSum = 0;
  let basalCnt = 0;
  let distalLigSum = 0;
  let distalTurgSum = 0;
  let distalCurvSum = 0;
  let distalCnt = 0;

  let basalL = 0;
  let basalA = 0;
  let basalB = 0;
  let basalChroma = 0;
  let distalL = 0;
  let distalA = 0;
  let distalB = 0;
  let distalChroma = 0;
  let distalLum = 0;
  let totalChroma = 0;

  const basalCut = Math.max(1, Math.floor(maxHop * 0.35));
  const distalCut = Math.max(2, Math.ceil(maxHop * 0.65));

  for (const [v, cell] of flower.cells.entries()) {
    const deg = degrees[v] || hg.degree(v);
    if (v !== 0) {
      if (deg === 3) deg3Count++;
      else if (deg === 4) deg4Count++;
      else if (deg >= 5 && deg <= 7) regularSheetCount++;
      if (deg >= 9) hubCount++;
    }

    const app = cell.getAppearance();
    const lift = 1 + app.luminescence * 0.25;
    const lab = linearRgbToOklab(
      Math.min(1.2, app.r * lift),
      Math.min(1.2, app.g * lift),
      Math.min(1.2, app.b * lift),
    );
    oklabByVertex[v] = lab;
    lumByVertex[v] = app.luminescence;

    sumEnergy += cell.energy;
    const turg = cell.turgor;
    const lig = cell.lignification;
    sumTurgor += turg;
    totalChroma += lab[3];

    for (const sk of cell.chemicals.keys()) {
      totalSpecies.add(sk);
      if (!contextSpecies.has(sk)) synthesizedSpecies.add(sk);
    }

    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    if (h <= basalCut) {
      basalCnt++;
      basalLigSum += lig;
      basalL += lab[0];
      basalA += lab[1];
      basalB += lab[2];
      basalChroma += lab[3];
      if (cell.lastGeneIndex >= 0) {
        basalGeneCounts.set(cell.lastGeneIndex, (basalGeneCounts.get(cell.lastGeneIndex) || 0) + 1);
      }
    }
    if (h >= distalCut) {
      distalCnt++;
      distalLigSum += lig;
      distalTurgSum += turg;
      distalCurvSum += Math.abs(cell.morphogenesis.curvature);
      distalL += lab[0];
      distalA += lab[1];
      distalB += lab[2];
      distalChroma += lab[3];
      distalLum += app.luminescence;
      if (cell.lastGeneIndex >= 0) {
        distalGeneCounts.set(cell.lastGeneIndex, (distalGeneCounts.get(cell.lastGeneIndex) || 0) + 1);
      }
    }
  }

  const reeb = analyzeReebOrganTopology(hg, hopArr, maxHop, theta, oklabByVertex);
  const nonRootCount = Math.max(1, n - 1);

  // 1. Mesh Regularity & Anti-Pimple / Anti-Slop Cleanliness Gate (P_clean)
  let edgeDegreeJumpSum = 0;
  let pimpleHubAdjacencies = 0;
  let sameBandColorEdgeDiff = 0;
  let sameBandEdges = 0;
  let crossBandColorEdgeDiff = 0;
  let crossBandEdges = 0;

  for (let e = 0; e < edgeCount * 2; e += 2) {
    const u = edgePairs[e];
    const v = edgePairs[e + 1];
    if (u === 0 || v === 0) continue;
    const du = degrees[u];
    const dv = degrees[v];
    edgeDegreeJumpSum += Math.abs(du - dv);
    if ((du === 3 && dv >= 8) || (dv === 3 && du >= 8)) {
      pimpleHubAdjacencies++;
    }
    const lu = oklabByVertex[u];
    const lv = oklabByVertex[v];
    if (lu && lv) {
      const dCol = Math.hypot(lu[0] - lv[0], lu[1] - lv[1], lu[2] - lv[2]);
      if (hopArr[u] === hopArr[v]) {
        sameBandColorEdgeDiff += dCol;
        sameBandEdges++;
      } else {
        crossBandColorEdgeDiff += dCol;
        crossBandEdges++;
      }
    }
  }

  const regularRatio = regularSheetCount / nonRootCount;
  const meanEdgeDegJump = edgeCount > 0 ? edgeDegreeJumpSum / Math.max(1, edgeCount) : 0;
  const allowedDeg3 = Math.min(12, Math.max(4, reeb.bestCut.lobeCount * 2 + 2));
  const excessDeg3Ratio = Math.max(0, deg3Count - allowedDeg3) / nonRootCount;
  const pimpleClusterRatio = pimpleHubAdjacencies / Math.max(1, edgeCount);
  const hubRatio = hubCount / nonRootCount;

  const regularityScore = clamp01(
    regularRatio * 0.62
    + clamp01(1 - (meanEdgeDegJump - 0.85) * 0.42) * 0.38
    - pimpleClusterRatio * 0.55,
  );

  const maturityRamp = n < targetMinVertices
    ? clamp01((n - 6) / Math.max(1, targetMinVertices - 6)) ** 1.35
    : n <= idealVertices
      ? 0.82 + 0.18 * clamp01((n - targetMinVertices) / Math.max(1, idealVertices - targetMinVertices))
      : n <= maxCleanVertices
        ? 1.0
        : clamp01(1 - (n - maxCleanVertices) / 180);

  const antiPimpleFactor = clamp01(1 - excessDeg3Ratio * 2.35 - pimpleClusterRatio * 1.65 - hubRatio * 2.2);
  const cleanlinessGate = clamp01(maturityRamp * (0.18 + 0.82 * antiPimpleFactor));

  // 2. Architectural Differentiation & Organogenesis (S_arch)
  const reachIndex = maxHop / Math.sqrt(n);
  // On a genus-0 closed triangulation (circumference >= 3 per hop ring), 90-vertex manifolds span reachIndex ~ 0.38..0.85
  const reachScore = clamp01(
    reachIndex < 0.36
      ? (reachIndex / 0.36) * 0.30
      : reachIndex <= 0.95
        ? 0.35 + 0.65 * Math.sin(Math.min(1, (reachIndex - 0.36) / 0.46) * (Math.PI * 0.5))
        : Math.max(0.55, 1 - (reachIndex - 0.95) * 0.45),
  );

  const flareScore = clamp01((reeb.flareRatio - 0.85) / 1.85);
  const organLobeScore = reeb.bestCut.lobeCount >= 2
    ? clamp01(0.32 + reeb.bestCut.quality * 0.78)
    : clamp01(flareScore * 0.62);

  // Mechanical & genetic spatial division of labor (basal lignified stalk -> turgid curved crown)
  const meanBasalLig = basalCnt > 0 ? basalLigSum / basalCnt : 0.4;
  const meanDistalLig = distalCnt > 0 ? distalLigSum / distalCnt : 0.4;
  const meanDistalTurg = distalCnt > 0 ? distalTurgSum / distalCnt : 0.4;
  const meanDistalCurv = distalCnt > 0 ? distalCurvSum / distalCnt : 0;

  let geneSpatialDivergence = 0;
  if (basalGeneCounts.size > 0 && distalGeneCounts.size > 0) {
    const allGenes = new Set([...basalGeneCounts.keys(), ...distalGeneCounts.keys()]);
    let l1 = 0;
    for (const g of allGenes) {
      const pB = (basalGeneCounts.get(g) || 0) / Math.max(1, basalCnt);
      const pD = (distalGeneCounts.get(g) || 0) / Math.max(1, distalCnt);
      l1 += Math.abs(pB - pD);
    }
    geneSpatialDivergence = clamp01(l1 * 0.5);
  }

  const mechanicsDiffScore = clamp01(
    clamp01((meanBasalLig - meanDistalLig + 0.08) * 2.2) * 0.30
    + clamp01(meanDistalTurg * 1.25) * 0.25
    + clamp01(meanDistalCurv * 1.9) * 0.20
    + geneSpatialDivergence * 0.25,
  );

  const architectureScore = clamp01(
    reachScore * 0.28
    + flareScore * 0.24
    + organLobeScore * 0.30
    + mechanicsDiffScore * 0.18,
  );

  // 3. Combinatorial Rotational & Whorl Symmetry (S_sym)
  // Evaluate Fourier harmonics k in {2, 3, 4, 5, 6, 8} over topological disk azimuth theta(v) on distal tissue
  const orders = [2, 3, 4, 5, 6, 8];
  let bestHarmonic = 0;
  let bestSymmetryOrder = reeb.bestCut.lobeCount >= 2 ? reeb.bestCut.lobeCount : 1;

  const crownStartHop = Math.max(2, Math.floor(maxHop * 0.45));
  let weightSum = 0;
  const reK = new Float64Array(orders.length);
  const imK = new Float64Array(orders.length);

  for (const v of hg.vertexSet) {
    if (v === 0 || hopArr[v] < crownStartHop) continue;
    const deg = degrees[v];
    const lab = oklabByVertex[v];
    // Weight positive-curvature margin/tip features & pigmented corolla tissue
    const curvFeature = Math.max(0.15, (7 - Math.min(7, deg)) * 0.35);
    const chromaFeature = 0.25 + (lab ? lab[3] * 2.4 : 0);
    const hopWeight = (hopArr[v] - crownStartHop + 1) / Math.max(1, maxHop - crownStartHop + 1);
    const w = curvFeature * chromaFeature * (0.45 + 0.55 * hopWeight);
    weightSum += w;
    const ang = theta[v];
    for (let j = 0; j < orders.length; j++) {
      const k = orders[j];
      reK[j] += w * Math.cos(k * ang);
      imK[j] += w * Math.sin(k * ang);
    }
  }

  if (weightSum > 1e-5) {
    for (let j = 0; j < orders.length; j++) {
      const k = orders[j];
      // Prefer classic floral rotational orders 3, 4, 5, 6 slightly over bilateral 2
      const floralPrior = (k >= 3 && k <= 6) ? 1.08 : k === 8 ? 1.0 : 0.88;
      const amp = (Math.hypot(reK[j], imK[j]) / weightSum) * floralPrior;
      if (amp > bestHarmonic) {
        bestHarmonic = amp;
        bestSymmetryOrder = k;
      }
    }
  }

  const fourierSymScore = clamp01(bestHarmonic * 2.15);
  const whorlLobeSymScore = reeb.bestCut.lobeCount >= 2
    ? clamp01(
      reeb.bestCut.lobeSizeBalance * 0.38
      + reeb.bestCut.lobeAngularEvenness * 0.38
      + reeb.bestCut.lobeColorHomology * 0.24,
    )
    : fourierSymScore * 0.55;

  const symmetryScore = clamp01(fourierSymScore * 0.52 + whorlLobeSymScore * 0.48);

  // 4. Perceptual Chromatic Patterning, Contrast & Harmony (S_chroma)
  const bMeanL = basalCnt > 0 ? basalL / basalCnt : 0.5;
  const bMeanA = basalCnt > 0 ? basalA / basalCnt : 0;
  const bMeanB = basalCnt > 0 ? basalB / basalCnt : 0;
  const bMeanC = basalCnt > 0 ? basalChroma / basalCnt : 0;

  const dMeanL = distalCnt > 0 ? distalL / distalCnt : bMeanL;
  const dMeanA = distalCnt > 0 ? distalA / distalCnt : bMeanA;
  const dMeanB = distalCnt > 0 ? distalB / distalCnt : bMeanB;
  const dMeanC = distalCnt > 0 ? distalChroma / distalCnt : bMeanC;
  const dMeanLum = distalCnt > 0 ? distalLum / distalCnt : 0;
  const meanChroma = totalChroma / Math.max(1, n);

  const deltaEStemToCrown = Math.hypot(dMeanL - bMeanL, dMeanA - bMeanA, dMeanB - bMeanB);

  // Between-band structured color variance vs within-band local edge noise (Graph Fisher Discriminant)
  const bandSumL = new Float64Array(maxHop + 1);
  const bandSumA = new Float64Array(maxHop + 1);
  const bandSumB = new Float64Array(maxHop + 1);
  const bandN = new Int32Array(maxHop + 1);
  for (const v of hg.vertexSet) {
    const lab = oklabByVertex[v];
    if (!lab) continue;
    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    bandSumL[h] += lab[0];
    bandSumA[h] += lab[1];
    bandSumB[h] += lab[2];
    bandN[h]++;
  }
  let betweenBandVar = 0;
  const allMeanL = bandSumL.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const allMeanA = bandSumA.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const allMeanB = bandSumB.reduce((a, b) => a + b, 0) / Math.max(1, n);
  for (let h = 0; h <= maxHop; h++) {
    if (bandN[h] === 0) continue;
    const ml = bandSumL[h] / bandN[h];
    const ma = bandSumA[h] / bandN[h];
    const mb = bandSumB[h] / bandN[h];
    const d2 = (ml - allMeanL) ** 2 + (ma - allMeanA) ** 2 + (mb - allMeanB) ** 2;
    betweenBandVar += d2 * (bandN[h] / n);
  }
  const betweenBandStd = Math.sqrt(betweenBandVar);
  const withinBandNoise = sameBandEdges > 0 ? sameBandColorEdgeDiff / sameBandEdges : 0;
  const crossBandStep = crossBandEdges > 0 ? crossBandColorEdgeDiff / crossBandEdges : 0;

  // Coherent zonation: clear radial/axial color bands without salt-and-pepper intra-ring noise
  const patternCoherence = clamp01(
    ((betweenBandStd * 2.4 + crossBandStep * 0.9) / (withinBandNoise + 0.022)) * 0.24,
  );
  const stemToBloomContrast = clamp01(deltaEStemToCrown * 4.2 + Math.max(0, dMeanC - bMeanC) * 3.5);
  const chromaRichness = clamp01(dMeanC * 4.8 + meanChroma * 2.2 + dMeanLum * 0.85);

  const chromaticScore = clamp01(
    stemToBloomContrast * 0.40
    + patternCoherence * 0.30
    + chromaRichness * 0.30,
  );

  // 5. Ecological Virtual Pollinator Salience (S_poll)
  // Rewards surface pollen exported specifically on exposed distal corolla tips that contrast with basal tissue
  let pollinatorSignal = 0;
  let pollenBearingDistal = 0;
  for (const [v, cell] of flower.cells.entries()) {
    if (v === 0) continue;
    const surfPollen = cell.surfacePollenAmount();
    if (surfPollen <= 0.008) continue;
    const hopNorm = maxHop > 0 ? (hopArr[v] / maxHop) : 0;
    const deg = degrees[v];
    // Exposed positive/flat curvature cells (deg <= 6) are accessible to pollinators; deep deg>=8 creases are occluded
    const exposure = deg <= 6 ? 1.0 : Math.max(0.2, 1 - (deg - 6) * 0.28);
    const lab = oklabByVertex[v];
    const localContrast = lab
      ? Math.hypot(lab[0] - bMeanL, lab[1] - bMeanA, lab[2] - bMeanB)
      : 0;
    const attraction = cell.surfacePollenAttraction();
    pollinatorSignal += attraction * exposure * (0.25 + 0.75 * (hopNorm ** 1.4)) * (0.45 + localContrast * 3.6);
    if (hopNorm >= 0.55) pollenBearingDistal++;
  }
  const chemNoveltyScore = clamp01(synthesizedSpecies.size / 4);
  const pollinatorScore = clamp01(
    clamp01(pollinatorSignal * 0.85) * 0.68
    + clamp01(pollenBearingDistal / Math.max(3, reeb.bestCut.lobeCount)) * 0.16
    + chemNoveltyScore * 0.16,
  );

  // 6. Ontogenetic Vitality & Regulatory Complexity (S_vital)
  const avgEnergy = sumEnergy / n;
  const avgTurgor = sumTurgor / n;
  const expressedCount = flower.expressedGenes?.size || 1;
  const regulatoryRichness = clamp01((expressedCount - 1) / 3.5 + geneSpatialDivergence * 0.35);
  const ontogenyVitalityScore = clamp01(
    clamp01(avgEnergy * 1.45) * 0.38
    + clamp01(avgTurgor * 1.35) * 0.24
    + regulatoryRichness * 0.22
    + chemNoveltyScore * 0.16,
  );

  // Multiplicative cleanliness & vitality gates prevent Goodhart wireheading
  const rawWeightedBeauty = (
    architectureScore * 0.25
    + symmetryScore * 0.20
    + regularityScore * 0.15
    + chromaticScore * 0.24
    + pollinatorScore * 0.16
  );
  const vitalityGate = Math.pow(Math.max(0.01, ontogenyVitalityScore), 0.42);
  const aestheticScore = clamp01(cleanlinessGate * vitalityGate * rawWeightedBeauty);

  // 3D MAP-Elites Behavioral Descriptor calibrated to genus-0 2-manifold geometry
  const habitBin = reachIndex >= 0.60
    ? 3 // Stalked Spire (deep geodesic hop hierarchy)
    : reeb.bestCut.lobeCount >= 3 && reachIndex >= 0.50
      ? 2 // Branched Crown (multi-branch canopy)
      : reeb.flareRatio >= 2.6
        ? 1 // Flared Corolla (wide trumpet/bell expansion)
        : 0; // Rosette Chalice (compact low-hop cup)

  const effectiveOrder = reeb.bestCut.lobeCount >= 2 ? reeb.bestCut.lobeCount : bestSymmetryOrder;
  const symmetryBin = effectiveOrder >= 5
    ? 3 // Pentameric+ Blossom (5+ petals/lobes)
    : effectiveOrder === 4
      ? 2 // Tetrameric Cross (4-fold)
      : effectiveOrder === 3
        ? 1 // Trimeric Whorl (3-fold)
        : 0; // Solitary / Bilateral (1-2 fold)

  const crownHue = Math.atan2(dMeanB, dMeanA);
  const paletteBin = (dMeanLum >= 0.16 || (deltaEStemToCrown >= 0.21 && dMeanC >= 0.115))
    ? 3 // Polychrome / Luminous
    : dMeanC < 0.068
      ? 0 // Botanical Jade / Subtle
      : (crownHue >= -0.35 && crownHue <= 1.75)
        ? 1 // Solar Terracotta / Gold / Coral
        : 2; // Lapis / Violet / Cyan

  const nicheKey = `${habitBin}-${symmetryBin}-${paletteBin}`;
  const nicheLabel = `${HABIT_NICHE_LABELS[habitBin]} · ${SYMMETRY_NICHE_LABELS[symmetryBin]} · ${PALETTE_NICHE_LABELS[paletteBin]}`;

  return {
    validManifold: true,
    aestheticScore: Number(aestheticScore.toFixed(4)),
    rawWeightedBeauty: Number(rawWeightedBeauty.toFixed(4)),
    cleanlinessGate: Number(cleanlinessGate.toFixed(4)),
    ontogenyVitalityScore: Number(ontogenyVitalityScore.toFixed(4)),
    architectureScore: Number(architectureScore.toFixed(4)),
    symmetryScore: Number(symmetryScore.toFixed(4)),
    regularityScore: Number(regularityScore.toFixed(4)),
    chromaticScore: Number(chromaticScore.toFixed(4)),
    pollinatorScore: Number(pollinatorScore.toFixed(4)),
    bestSymmetryOrder: effectiveOrder,
    niche: {
      habitBin,
      symmetryBin,
      paletteBin,
      key: nicheKey,
      label: nicheLabel,
    },
    diagnostics: {
      vertexCount: n,
      faceCount: hg.faceCount,
      maxHop,
      reachIndex: Number(reachIndex.toFixed(3)),
      flareRatio: Number(reeb.flareRatio.toFixed(3)),
      stemWidth: reeb.stemWidth,
      crownWidth: reeb.crownWidth,
      lobeCount: reeb.bestCut.lobeCount,
      lobeSizeBalance: Number(reeb.bestCut.lobeSizeBalance.toFixed(3)),
      lobeAngularEvenness: Number(reeb.bestCut.lobeAngularEvenness.toFixed(3)),
      tipCapCount: reeb.tipCapCount,
      pimplePeakCount: reeb.pimplePeakCount,
      deg3Count,
      regularRatio: Number(regularRatio.toFixed(3)),
      deltaEStemToCrown: Number(deltaEStemToCrown.toFixed(4)),
      distalChroma: Number(dMeanC.toFixed(4)),
      distalLuminescence: Number(dMeanLum.toFixed(4)),
      synthesizedMolecules: synthesizedSpecies.size,
      totalMolecules: totalSpecies.size,
      expressedGenes: expressedCount,
      geneSpatialDivergence: Number(geneSpatialDivergence.toFixed(3)),
      levelCounts: reeb.levelCounts,
    },
  };
}

/**
 * Evaluates a genotype across two developmental checkpoints (juvenile -> mature)
 * purely on the mesh graph without physics, rewarding progressive ontogenetic unfolding.
 */
export function evaluateGenotypeOntogenyGraph({
  genotype,
  context,
  juvenileAge = 14,
  matureAge = 32,
  maxVertices = 180,
  terraceLight = 0.9,
  terraceMoisture = 0.9,
  maxRewritesPerTick = 3,
} = {}) {
  const normContext = normalizeContext(context);
  const initialKeys = new Set(normContext.molecules.map((m) => m.chemical.getStructuralKey()));
  const flower = createGraphOnlyFlower({
    genotype,
    context: normContext,
    maxVertices,
  });

  const step1 = Math.max(4, Math.min(juvenileAge, matureAge - 4));
  flower.grow(step1, {
    terraceLight,
    terraceMoisture,
    physicsStepsPerGrow: 0,
    maxRewritesPerTick,
  });
  const juvVertices = flower.hypergraph.vertexCount;
  const juvEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: 12,
    idealVertices: 26,
    initialContextKeys: initialKeys,
  });

  const step2 = Math.max(1, matureAge - step1);
  flower.grow(step2, {
    terraceLight,
    terraceMoisture,
    physicsStepsPerGrow: 0,
    maxRewritesPerTick,
  });
  const matEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: 24,
    idealVertices: 56,
    maxCleanVertices: maxVertices,
    initialContextKeys: initialKeys,
  });

  // Progressive unfolding bonus: specimen actually develops from juvenile bud into a differentiated adult
  const growthGain = clamp01((matEval.diagnostics.vertexCount - juvVertices) / 18);
  const unfoldingBonus = clamp01(
    growthGain * 0.65
    + Math.max(0, matEval.architectureScore - juvEval.architectureScore * 0.6) * 0.35,
  );

  const combinedScore = clamp01(
    matEval.aestheticScore * (0.86 + 0.14 * unfoldingBonus)
    + juvEval.cleanlinessGate * 0.04 * matEval.cleanlinessGate,
  );

  return {
    flower,
    score: Number(combinedScore.toFixed(4)),
    unfoldingBonus: Number(unfoldingBonus.toFixed(4)),
    mature: matEval,
    juvenile: juvEval,
  };
}

/**
 * Constructs a deterministic, physics-free 3D topological embedding directly from the mesh graph:
 * uses harmonic disk angle theta(v), geodesic level girth radius, and local Reeb organ flare
 * so evolved mesh graphs can be rendered and inspected without running PhysicsXPBD.
 */
export function buildIntrinsicGraphEmbedding(flower) {
  const hg = flower.hypergraph;
  const hopArr = hg.computeRootDistanceArray();
  const { theta, maxHop } = computeTopologicalAzimuth(hg, hopArr);
  const edgeTable = hg.getUndirectedEdgeTable();
  const { adjOffsets, adjTargets } = edgeTable;

  const levelCounts = new Int32Array(maxHop + 1);
  for (const v of hg.vertexSet) {
    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    levelCounts[h]++;
  }

  const maxId = hg.maxVertexId + 1;
  const posX = new Float32Array(maxId);
  const posY = new Float32Array(maxId);
  const posZ = new Float32Array(maxId);
  const colR = new Float32Array(maxId);
  const colG = new Float32Array(maxId);
  const colB = new Float32Array(maxId);

  const L = config.hypergraph.baseEdgeLength;

  for (const [v, cell] of flower.cells.entries()) {
    const app = cell.getAppearance();
    const lift = 1 + app.luminescence * 0.35;
    colR[v] = Math.min(1, app.r * lift);
    colG[v] = Math.min(1, app.g * lift);
    colB[v] = Math.min(1, app.b * lift);

    if (v === 0) {
      posX[0] = 0;
      posY[0] = 0;
      posZ[0] = 0;
      continue;
    }
    const h = hopArr[v] >= 0 ? hopArr[v] : 1;
    const hNorm = maxHop > 0 ? h / maxHop : 0;
    const ringCircumference = Math.max(3, levelCounts[h]);
    const tubeRadius = (ringCircumference * L) / TAU;
    const flare = hNorm > 0.45 ? 1 + ((hNorm - 0.45) / 0.55) ** 1.3 * 0.75 : 0.85;
    const deg = adjOffsets[v + 1] - adjOffsets[v];
    const tipPush = deg <= 4 ? L * 0.32 : 0;
    const r = tubeRadius * flare + tipPush;
    const ang = theta[v];
    const droop = hNorm > 0.65 ? ((hNorm - 0.65) ** 2) * (0.28 - cell.morphogenesis.tropism * 0.22) : 0;

    posX[v] = Math.cos(ang) * r;
    posY[v] = Math.max(0.01, h * L * 0.78 - droop);
    posZ[v] = Math.sin(ang) * r;
  }

  // 4 light topological Laplacian smoothing passes so triangles display cleanly without XPBD
  const nx = new Float32Array(maxId);
  const ny = new Float32Array(maxId);
  const nz = new Float32Array(maxId);
  for (let pass = 0; pass < 4; pass++) {
    for (const v of hg.vertexSet) {
      if (v === 0) continue;
      let sx = posX[v] * 2.0;
      let sy = posY[v] * 2.4;
      let sz = posZ[v] * 2.0;
      let w = 2.0;
      let wy = 2.4;
      const s = adjOffsets[v];
      const e = adjOffsets[v + 1];
      for (let i = s; i < e; i++) {
        const nb = adjTargets[i];
        sx += posX[nb];
        sy += posY[nb];
        sz += posZ[nb];
        w += 1;
        wy += 1;
      }
      nx[v] = sx / w;
      ny[v] = sy / wy;
      nz[v] = sz / w;
    }
    for (const v of hg.vertexSet) {
      if (v === 0) continue;
      posX[v] = nx[v];
      posY[v] = ny[v];
      posZ[v] = nz[v];
    }
  }

  const vertices = [];
  const idToCompact = new Int32Array(maxId).fill(-1);
  for (const v of hg.vertexSet) {
    idToCompact[v] = vertices.length;
    vertices.push([
      Number(posX[v].toFixed(4)),
      Number(posY[v].toFixed(4)),
      Number(posZ[v].toFixed(4)),
      Number(colR[v].toFixed(3)),
      Number(colG[v].toFixed(3)),
      Number(colB[v].toFixed(3)),
      hopArr[v] >= 0 ? hopArr[v] : 0,
    ]);
  }

  const faces = hg.faces.map(([a, b, c]) => [idToCompact[a], idToCompact[b], idToCompact[c]]);
  return { vertices, faces };
}

function buildStructuredSeedGenotype(rng) {
  // Structured regulatory seed initializer (unlike uniform i.i.d. ATCG pools):
  // pairs distinct cis-regulatory headers with specialized morphogenetic vs pigment-catalytic coding bodies.
  const geneCount = rng.int(10, 20);
  const senseOps = ['AA', 'AT', 'AC', 'AG'];
  const controlOps = ['TA', 'TT', 'TC', 'TG'];
  const chemOps = ['CA', 'CT', 'CC', 'CG'];
  const morphOps = ['GA', 'GT', 'GC', 'GG'];

  const genes = [];
  for (let g = 0; g < geneCount; g++) {
    const cisLen = 6;
    const bodyLen = rng.int(8, 18);
    const ops = [];
    for (let i = 0; i < cisLen; i++) ops.push(rng.pick(OPCODE_TABLE));

    const role = g % 3; // 0: stem/branch morphogenesis, 1: pigment/cyclization catalyst, 2: corolla/pollen specialist
    for (let i = 0; i < bodyLen; i++) {
      const p = rng.next();
      if (role === 0) {
        ops.push(p < 0.28 ? rng.pick(senseOps) : p < 0.58 ? rng.pick(controlOps) : rng.pick(morphOps));
      } else if (role === 1) {
        ops.push(p < 0.25 ? rng.pick(senseOps) : p < 0.48 ? rng.pick(controlOps) : rng.pick(chemOps));
      } else {
        ops.push(
          p < 0.22
            ? rng.pick(senseOps)
            : p < 0.48
              ? rng.pick(controlOps)
              : p < 0.76
                ? rng.pick(['CT', 'CC', 'CA'])
                : rng.pick(['GC', 'GT', 'GG']),
        );
      }
    }
    genes.push(new Gene(ops.join('')));
  }
  return new Genotype(genes);
}

/**
 * Automated Quality-Diversity (MAP-Elites) evolution over the pure Mesh-Graph Aesthetic Landscape.
 * Evolves a 64-niche archive (4 Habits x 4 Symmetry Modes x 4 Chromatic Modes) using
 * homologous cis-coding crossover, adaptive multi-stride mutation, and optional spring co-evolution.
 */
export function runMeshAestheticEvolution({
  seed = 20261222,
  initialPopulation = 96,
  generations = 28,
  batchPerGeneration = 48,
  juvenileAge = 14,
  matureAge = 32,
  maxVertices = 170,
  coEvolveChemistry = true,
  seedGenotypes = [],
  contexts = BABYLON_AQUEDUCT_PRESETS,
  onGeneration = null,
} = {}) {
  const rng = new DeterministicRng(`beauty-evo:${seed}`);
  const archive = new Map(); // nicheKey -> elite entry
  const history = [];
  let totalEvaluations = 0;

  function evaluateAndInsert(genotype, context, generation, origin) {
    const result = evaluateGenotypeOntogenyGraph({
      genotype,
      context,
      juvenileAge,
      matureAge,
      maxVertices,
    });
    totalEvaluations++;

    const nicheKey = result.mature.niche.key;
    const existing = archive.get(nicheKey);
    const candidateEntry = {
      id: `elite_${nicheKey}_g${generation}_${totalEvaluations}`,
      generation,
      origin,
      score: result.score,
      unfoldingBonus: result.unfoldingBonus,
      genotype,
      genotypeHex: genotype.toHexString(),
      context,
      metrics: result.mature,
      juvenileMetrics: result.juvenile,
      flower: result.flower,
    };

    let inserted = false;
    if (!existing || candidateEntry.score > existing.score) {
      archive.set(nicheKey, candidateEntry);
      inserted = true;
    }
    return { entry: candidateEntry, inserted };
  }

  // Phase 1: Seed initial population (provided founders + structured regulatory hypotheses)
  for (let i = 0; i < initialPopulation; i++) {
    const baseCtx = contexts[i % contexts.length];
    const genotype = i < seedGenotypes.length
      ? (seedGenotypes[i] instanceof Genotype ? seedGenotypes[i].clone() : Genotype.fromHexString(seedGenotypes[i]))
      : buildStructuredSeedGenotype(rng.fork(`init:${i}`));
    const ctx = coEvolveChemistry && i >= seedGenotypes.length && rng.chance(0.35)
      ? mutateContextChemistry(baseCtx, rng.int(1, 0x7fffffff), 0.18)
      : baseCtx;
    evaluateAndInsert(genotype, ctx, 0, i < seedGenotypes.length ? 'founder-seed' : 'structured-init');
  }

  const snapshotHistory = (gen) => {
    const elites = [...archive.values()].sort((a, b) => b.score - a.score);
    const meanElite = elites.length
      ? elites.reduce((acc, e) => acc + e.score, 0) / elites.length
      : 0;
    const top = elites[0];
    const row = {
      generation: gen,
      evaluations: totalEvaluations,
      occupiedNiches: elites.length,
      bestScore: top ? top.score : 0,
      meanArchiveScore: Number(meanElite.toFixed(4)),
      topNiche: top ? top.metrics.niche.label : '',
    };
    history.push(row);
    if (typeof onGeneration === 'function') onGeneration(row, elites);
  };

  snapshotHistory(0);

  // Phase 2: Quality-Diversity MAP-Elites + Tournament Homologous Crossover loop
  for (let gen = 1; gen <= generations; gen++) {
    const progress = gen / Math.max(1, generations);
    for (let b = 0; b < batchPerGeneration; b++) {
      const elites = [...archive.values()];
      const branchRng = rng.fork(`g:${gen}:b:${b}`);

      // Tournament selection (size 2) balances curiosity (uniform niche draw) with high-beauty exploitation
      const pickParent = () => {
        if (elites.length === 0) return null;
        if (branchRng.chance(0.45)) return branchRng.pick(elites);
        const a = branchRng.pick(elites);
        const c = branchRng.pick(elites);
        return a.score >= c.score ? a : c;
      };

      const parentA = pickParent();
      let childGenotype;
      let origin = 'mutate';
      let childContext = parentA ? parentA.context : contexts[0];

      if (!parentA || branchRng.chance(0.06 * (1 - progress * 0.7))) {
        childGenotype = buildStructuredSeedGenotype(branchRng);
        childContext = branchRng.pick(contexts);
        origin = 'immigrant';
      } else {
        const doCrossover = elites.length >= 3 && branchRng.chance(0.48);
        if (doCrossover) {
          let parentB = pickParent();
          if (parentB === parentA) parentB = branchRng.pick(elites);
          childGenotype = Genotype.crossover(parentA.genotype, parentB.genotype, branchRng);
          origin = 'crossover';
        } else {
          childGenotype = parentA.genotype.clone();
        }

        // Schedule stride: explore/wild early to fill morphological niches, refine later to polish symmetry & color
        const rStride = branchRng.next();
        const stride = rStride < (0.25 + progress * 0.35)
          ? 'refine'
          : rStride < (0.82 + progress * 0.10)
            ? 'explore'
            : 'wild';

        // Targeted trait-locked polishing 24% of the time in late generations:
        // lock clean topology and optimize pigments, or lock rich pigments and polish symmetry
        const lockShape = stride === 'refine' && parentA.metrics.architectureScore >= 0.62 && branchRng.chance(0.18);
        const lockColor = !lockShape && stride === 'refine' && parentA.metrics.chromaticScore >= 0.68 && branchRng.chance(0.16);

        childGenotype = childGenotype.mutate({
          stride,
          lockShape,
          lockColor,
          rng: branchRng,
        });
        if (lockShape) origin += '+color-polish';
        else if (lockColor) origin += '+morph-polish';

        if (coEvolveChemistry && branchRng.chance(stride === 'wild' ? 0.28 : 0.14)) {
          childContext = mutateContextChemistry(
            childContext,
            branchRng.int(1, 0x7fffffff),
            stride === 'refine' ? 0.10 : 0.22,
          );
        }
      }

      evaluateAndInsert(childGenotype, childContext, gen, origin);
    }
    snapshotHistory(gen);
  }

  const elites = [...archive.values()].sort((a, b) => b.score - a.score);
  return {
    seed,
    totalEvaluations,
    occupiedNiches: elites.length,
    totalNiches: HABIT_NICHE_LABELS.length * SYMMETRY_NICHE_LABELS.length * PALETTE_NICHE_LABELS.length,
    history,
    elites,
  };
}
