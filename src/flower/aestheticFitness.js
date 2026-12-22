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
  'Voluminous Hood / Pitcher',
  'Chambered Waisted Chalice',
  'Broad-Blade Corolla Crown',
  'Arching Spire / Cascade',
]);

export const SYMMETRY_NICHE_LABELS = Object.freeze([
  'Solitary / Sculpted Fold (1-2)',
  'Trimeric Whorl (3)',
  'Tetrameric Cross (4)',
  'Pentameric+ Panicle (5+)',
]);

export const PALETTE_NICHE_LABELS = Object.freeze([
  'Botanical Jade',
  'Solar Terracotta',
  'Lapis & Violet',
  'Polychrome / Luminous',
]);

/**
 * Lightweight pose proxy for fast coordinate-free graph-only ontogenesis tests.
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
      Math.max(0, my + L * (0.35 + clamp(tropism, -0.5, 1) * 0.45)),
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
      Math.max(0, my + L * 0.24 * clamp(tropism, -0.5, 1)),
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
      const ang = (newId * 2.399963229728653) % TAU;
      dx = Math.cos(ang);
      dz = Math.sin(ang);
    }
    const L = this.baseEdgeLength;
    this._putVertex(
      newId,
      mx + dx * L * (0.38 + extrude * 0.68),
      Math.max(0, my + L * (0.32 + clamp(tropism, -0.6, 1) * 0.56)),
      mz + dz * L * (0.38 + extrude * 0.68),
    );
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

export function createGraphOnlyFlower(options = {}) {
  const flower = new Flower(options);
  const proxy = new GraphTopologyPoseProxy({
    baseEdgeLength: flower.physics?.baseEdgeLength || config.hypergraph.baseEdgeLength,
    initialCapacity: Math.min(1024, Math.max(64, (options.maxVertices || 640) + 16)),
  });
  proxy.seedRootTetrahedron();
  proxy.syncFromFlower(flower.hypergraph);
  flower.physics = proxy;
  return flower;
}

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
  return [L, a, okb, Math.hypot(a, okb), Math.atan2(okb, a)];
}

/**
 * Exact Geodesic Level-Band Contour-Tree (Discrete Reeb Graph) Decomposition:
 *
 * 1. Partitions all vertices by unweighted geodesic hop distance h = 0..H from root v0 = 0.
 * 2. Decomposes each level h into connected contour components C_{h,k} (connected within hop h
 *    or sharing an apical bridge vertex at hop h+1 so diagonal triangle zig-zags around a single
 *    tube contour never falsely split one cylinder into disconnected fragments).
 * 3. Links every contour component C_{h,k} to its primary parent contour component at h-1, forming
 *    the exact rooted Contour Tree T_Reeb.
 * 4. Computes subtree vertex counts, face estimates, geodesic tip persistence, isoperimetric
 *    neck ratio (organFaces / cutRingPerimeter), and per-loop Euclidean embeddability excess
 *    eta(C_{h,k}) = |C_{h,k}| / (5.6 * h).
 */
/**
 * Exact Super-Level Inclusion Contour Tree (Discrete Reeb Tree on S^2 \ {v0}):
 *
 * By Jordan-Brouwer duality on the punctured genus-0 manifold S^2 \ {v0}, the true contour
 * necks at geodesic height h are in 1-to-1 correspondence with the connected components Omega
 * of the super-level set M_{>= h} = { v : d(v) >= h }.
 * - Every component Omega at level h is contained in a UNIQUE component at level h - 1 (exact tree!).
 * - Cut-ring neck perimeter is |dOmega| = |{ u in Omega : d(u) === h }|.
 * - Subtree mass is |Omega|, persistence is max_{u in Omega} d(u) - h + 1.
 * - Hyperbolic cabbage domes (one huge M_{>= h} with |dOmega| = 170 at h = 6) stay ONE node with
 *   eta = 170 / (5.4*6 + 4) = 4.67 instead of falsely fragmenting into fake "lobes"!
 */
export function buildGeodesicContourTree(hypergraph, hopArr, oklabByVertex = null) {
  const edgeTable = hypergraph.getUndirectedEdgeTable();
  const { adjOffsets, adjTargets } = edgeTable;
  const maxId = hypergraph.maxVertexId + 2;

  let maxHop = 0;
  for (const v of hypergraph.vertexSet) {
    if (hopArr[v] > maxHop) maxHop = hopArr[v];
  }

  const levelBuckets = Array.from({ length: maxHop + 1 }, () => []);
  for (const v of hypergraph.vertexSet) {
    const h = hopArr[v] >= 0 ? hopArr[v] : 0;
    levelBuckets[h].push(v);
  }
  const levelCounts = levelBuckets.map((b) => b.length);

  // activeCompAtPrevLevel[v] stores the tree node ID of the M_{>= h-1} component containing v
  const prevCompOfVertex = new Int32Array(maxId).fill(0);
  const visitedAtH = new Int32Array(maxId).fill(-1);
  const compIdByVertex = new Int32Array(maxId).fill(0);

  const nodes = [{
    id: 0,
    hop: 0,
    size: 1,
    vertices: [0],
    parentId: -1,
    children: [],
    subtreeVertices: hypergraph.vertexCount,
    maxSubtreeHop: maxHop,
    persistence: maxHop + 1,
    isoperimetricRatio: Math.max(1, 2 * hypergraph.vertexCount - 1),
    hyperbolicExcess: 0,
    maxSubtreeExcess: 0,
    meanLab: oklabByVertex?.[0] ? oklabByVertex[0].slice(0, 3) : [0.5, 0, 0],
  }];

  const queue = [];
  for (let h = 1; h <= maxHop; h++) {
    // Visit all vertices in M_{>= h}; start from levelBuckets[h] (every component of M_{>= h}
    // on a connected graph rooted at 0 MUST intersect level h!).
    const seeds = levelBuckets[h];
    for (let i = 0; i < seeds.length; i++) {
      const seed = seeds[i];
      if (visitedAtH[seed] === h) continue;

      const nodeId = nodes.length;
      const parentId = prevCompOfVertex[seed];
      queue.length = 0;
      queue.push(seed);
      visitedAtH[seed] = h;

      const boundaryVerts = [];
      let subV = 0;
      let peakH = h;
      let sumL = 0, sumA = 0, sumB = 0;

      let head = 0;
      while (head < queue.length) {
        const u = queue[head++];
        subV++;
        const hu = hopArr[u];
        if (hu > peakH) peakH = hu;
        if (hu === h) {
          boundaryVerts.push(u);
          compIdByVertex[u] = nodeId;
        }
        const lab = oklabByVertex?.[u];
        if (lab) {
          sumL += lab[0];
          sumA += lab[1];
          sumB += lab[2];
        }

        const s = adjOffsets[u];
        const e = adjOffsets[u + 1];
        for (let m = s; m < e; m++) {
          const nb = adjTargets[m];
          if (hopArr[nb] >= h && visitedAtH[nb] !== h) {
            visitedAtH[nb] = h;
            queue.push(nb);
          }
        }
      }

      const bSize = Math.max(1, boundaryVerts.length);
      const spanHops = peakH - h + 1;
      const profile = new Int32Array(spanHops);
      for (let k = 0; k < queue.length; k++) {
        const u = queue[k];
        prevCompOfVertex[u] = nodeId;
        const rel = hopArr[u] - h;
        if (rel >= 0 && rel < spanHops) profile[rel]++;
      }
      let peakWidth = bSize;
      for (let r = 0; r < spanHops; r++) {
        if (profile[r] > peakWidth) peakWidth = profile[r];
      }
      const bladeFlare = peakWidth / Math.max(4, bSize);

      const euclidCap = 6.4 * h + 8;
      const hyperbolicExcess = bSize / euclidCap;
      const approxFaces = Math.max(1, 2 * subV - bSize);
      const isoperimetricRatio = approxFaces / Math.max(3, bSize);

      const node = {
        id: nodeId,
        hop: h,
        size: bSize,
        peakWidth,
        bladeFlare,
        profile: Array.from(profile),
        vertices: boundaryVerts,
        parentId,
        children: [],
        subtreeVertices: subV,
        maxSubtreeHop: peakH,
        persistence: spanHops,
        isoperimetricRatio,
        hyperbolicExcess,
        maxSubtreeExcess: hyperbolicExcess,
        meanLab: [sumL / subV, sumA / subV, sumB / subV],
      };
      nodes.push(node);
      if (nodes[parentId]) {
        nodes[parentId].children.push(nodeId);
      }
    }
  }

  for (let id = nodes.length - 1; id >= 1; id--) {
    const nd = nodes[id];
    let mx = nd.hyperbolicExcess;
    for (let c = 0; c < nd.children.length; c++) {
      const ch = nodes[nd.children[c]];
      if (ch.maxSubtreeExcess > mx) mx = ch.maxSubtreeExcess;
    }
    nd.maxSubtreeExcess = mx;
    if (mx > nodes[0].maxSubtreeExcess) nodes[0].maxSubtreeExcess = mx;
  }

  return {
    maxHop,
    levelCounts,
    nodes,
    compIdByVertex,
  };
}

function resampleOrganProfile8(profile) {
  const vec = new Float64Array(8);
  const len = profile?.length || 0;
  if (len <= 0) return vec;
  let normSq = 0;
  for (let i = 0; i < 8; i++) {
    const pos = len === 1 ? 0 : (i / 7) * (len - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(len - 1, lo + 1);
    const f = pos - lo;
    const v = profile[lo] * (1 - f) + profile[hi] * f;
    vec[i] = v;
    normSq += v * v;
  }
  const inv = normSq > 1e-9 ? 1 / Math.sqrt(normSq) : 0;
  for (let i = 0; i < 8; i++) vec[i] *= inv;
  return vec;
}

/**
 * Scale-Invariant Macro-Tissue & Hierarchical Organ Decomposition on the Geodesic Contour Tree.
 * All girth, stalk, waist, and chamber thresholds scale with S = sqrt(totalVertices) so both
 * 500-cell and 3,000+ cell organisms decompose consistently without skinny-tube truncation.
 */
function decomposeContourOrgans(tree, totalVertices) {
  const { nodes, maxHop, levelCounts } = tree;
  const scaleS = Math.sqrt(Math.max(16, totalVertices));
  const minOrganVertices = Math.max(18, Math.floor(totalVertices * 0.042));
  const minPersistence = Math.max(4, Math.min(8, Math.floor(maxHop * 0.20)));
  const minIsoperimetric = 2.45;

  const minBranchMass = Math.max(8, Math.floor(totalVertices * 0.015));
  const branchesAtHop = new Int32Array(maxHop + 1);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (nd.subtreeVertices >= minBranchMass) branchesAtHop[nd.hop]++;
  }
  let maxActiveBranches = 1;
  for (let h = 1; h <= maxHop; h++) {
    if (branchesAtHop[h] > maxActiveBranches) maxActiveBranches = branchesAtHop[h];
  }

  // 1. Scale-invariant single-trunk stalk / basal corm-to-stem trace
  const stalkCap = Math.max(26, Math.round(scaleS * 1.12));
  const basalBulbCap = Math.max(34, Math.round(scaleS * 1.65));
  let basalStalkHops = 0;
  let stalkVertexCount = 0;
  for (let h = 1; h <= maxHop; h++) {
    if (levelCounts[h] <= stalkCap && branchesAtHop[h] <= 1) {
      basalStalkHops++;
      stalkVertexCount += levelCounts[h];
    } else if (
      h <= Math.max(5, Math.floor(maxHop * 0.35))
      && levelCounts[h] <= basalBulbCap
      && h + 1 <= maxHop
      && levelCounts[h + 1] < levelCounts[h]
      && branchesAtHop[h] <= 1
    ) {
      basalStalkHops++;
      stalkVertexCount += levelCounts[h];
    } else {
      break;
    }
  }

  // 2. Multi-Chamber Serial Swell -> Waist -> Flare Detection (scale-invariant on exact hop girths!)
  let bestSerialNeckProminence = 1.0;
  let serialNeckHop = -1;
  let chamberCount = 1;
  const minChamberGirth = Math.max(16, scaleS * 0.72);

  if (maxHop >= 7) {
    const chamberPeaks = [];
    for (let h = 2; h <= maxHop - 1; h++) {
      const cur = levelCounts[h];
      if (
        cur >= minChamberGirth
        && cur >= levelCounts[h - 1]
        && cur >= levelCounts[Math.min(maxHop, h + 1)]
      ) {
        if (chamberPeaks.length === 0 || h - chamberPeaks[chamberPeaks.length - 1].hop >= 3) {
          chamberPeaks.push({ hop: h, girth: cur });
        } else if (cur > chamberPeaks[chamberPeaks.length - 1].girth) {
          chamberPeaks[chamberPeaks.length - 1] = { hop: h, girth: cur };
        }
      }
    }

    let validWaists = 0;
    for (let p = 0; p + 1 < chamberPeaks.length; p++) {
      const pkA = chamberPeaks[p];
      const pkB = chamberPeaks[p + 1];
      let minW = Infinity;
      for (let h = pkA.hop + 1; h < pkB.hop; h++) {
        if (levelCounts[h] < minW) minW = levelCounts[h];
      }
      if (minW < Infinity && pkA.girth / Math.max(4, minW) >= 1.18 && pkB.girth / Math.max(4, minW) >= 1.22) {
        validWaists++;
      }
    }
    chamberCount = 1 + validWaists;

    let lowerPeak = 0;
    for (let h = 2; h <= maxHop - 2; h++) {
      if (levelCounts[h - 1] > lowerPeak) lowerPeak = levelCounts[h - 1];
      const neck = Math.max(4, levelCounts[h]);
      if (lowerPeak >= minChamberGirth && lowerPeak / neck >= 1.18) {
        let upperPeak = 0;
        for (let h2 = h + 1; h2 <= maxHop; h2++) {
          if (levelCounts[h2] > upperPeak) upperPeak = levelCounts[h2];
        }
        if (upperPeak / neck >= 1.28) {
          const prom = Math.sqrt((lowerPeak / neck) * (upperPeak / neck));
          if (prom > bestSerialNeckProminence) {
            bestSerialNeckProminence = prom;
            serialNeckHop = h;
          }
        }
      }
    }
  }

  // Axial contour-profile smoothness (penalizing jagged accordion girth jumps)
  let secondDiffSum = 0;
  let secondDiffCount = 0;
  for (let h = 2; h < maxHop; h++) {
    const d2 = Math.abs(levelCounts[h + 1] - 2 * levelCounts[h] + levelCounts[h - 1]);
    const scale = Math.max(10, levelCounts[h]);
    secondDiffSum += d2 / scale;
    secondDiffCount++;
  }
  const profileSmoothness = secondDiffCount > 0
    ? clamp01(1 - (secondDiffSum / secondDiffCount) * 1.10)
    : 0.5;

  // 3. Extract spatulate/petaloid macro-organs & hierarchical multi-tier bifurcations
  const qualifiedOrgans = [];
  let hierarchyDepth = 1;
  const maxChaliceNeck = Math.max(24, Math.round(scaleS * 2.05));

  function collectSubBifurcationCount(nodeId) {
    const nd = nodes[nodeId];
    if (!nd) return 0;
    const valid = nd.children
      .map((cid) => nodes[cid])
      .filter((ch) => ch.subtreeVertices >= minOrganVertices && ch.persistence >= minPersistence);
    if (valid.length >= 2) return valid.length;
    for (const ch of valid) {
      const sub = collectSubBifurcationCount(ch.id);
      if (sub >= 2) return sub;
    }
    return 0;
  }

  function collectOrgans(nodeId, depth = 1) {
    const nd = nodes[nodeId];
    if (!nd) return;
    if (depth > hierarchyDepth) hierarchyDepth = depth;

    const viableChildBranches = nd.children
      .map((cid) => nodes[cid])
      .filter((ch) => ch.subtreeVertices >= minOrganVertices && ch.persistence >= minPersistence);

    if (viableChildBranches.length >= 2) {
      for (const ch of viableChildBranches) {
        let bestNeck = ch;
        let cur = ch;
        while (cur.children.length === 1) {
          const next = nodes[cur.children[0]];
          if (next.subtreeVertices >= minOrganVertices && next.persistence >= minPersistence - 1) {
            if (next.isoperimetricRatio * (0.7 + 0.3 * next.bladeFlare) > bestNeck.isoperimetricRatio * (0.7 + 0.3 * bestNeck.bladeFlare)) {
              bestNeck = next;
            }
            cur = next;
          } else {
            break;
          }
        }
        const deeperSplit = collectSubBifurcationCount(ch.id);
        if (deeperSplit >= 2 && ch.subtreeVertices > totalVertices * 0.28) {
          collectOrgans(ch.id, depth + 1);
        } else if (bestNeck.isoperimetricRatio >= minIsoperimetric && (bestNeck.maxSubtreeExcess || 1) <= 2.35) {
          qualifiedOrgans.push(bestNeck);
        }
      }
      return;
    }

    // Single-trunk continuation: detect constricted macro-hood / pitcher / waisted chalice
    for (const cid of nd.children) {
      const ch = nodes[cid];
      const parentGirth = Math.max(nd.size, 6);
      const isMacroHoodOrChalice = nd.hop >= 3
        && ch.children.length <= 1
        && ch.size <= maxChaliceNeck
        && ch.subtreeVertices >= Math.max(30, totalVertices * 0.18)
        && ch.subtreeVertices <= totalVertices * 0.84
        && ch.persistence >= 4
        && ch.isoperimetricRatio >= 3.1
        && (ch.maxSubtreeExcess || 1) <= 2.25
        && (ch.size <= parentGirth * 0.94 || ch.bladeFlare >= 1.24);

      if (isMacroHoodOrChalice && collectSubBifurcationCount(cid) < 2) {
        qualifiedOrgans.push(ch);
      } else {
        collectOrgans(cid, depth);
      }
    }
  }

  collectOrgans(0, 1);

  // 4. Sibling Organ Motif Homology (8-point normalized profile cosine similarity) & Whorl Balance
  let whorlSymmetry = 0;
  let organHomology = 0;
  let motifHomology = 0;
  if (qualifiedOrgans.length >= 2) {
    const sizes = qualifiedOrgans.map((o) => o.subtreeVertices);
    const meanSz = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const cvSz = Math.sqrt(sizes.reduce((s, x) => s + (x - meanSz) ** 2, 0) / sizes.length) / Math.max(1, meanSz);
    const sizeBal = clamp01(1 - cvSz * 0.88);

    const pers = qualifiedOrgans.map((o) => o.persistence);
    const meanP = pers.reduce((a, b) => a + b, 0) / pers.length;
    const cvP = Math.sqrt(pers.reduce((s, x) => s + (x - meanP) ** 2, 0) / pers.length) / Math.max(1, meanP);
    const depthBal = clamp01(1 - cvP * 0.90);

    const hops = qualifiedOrgans.map((o) => o.hop);
    const meanH = hops.reduce((a, b) => a + b, 0) / hops.length;
    const hopSpread = Math.sqrt(hops.reduce((s, x) => s + (x - meanH) ** 2, 0) / hops.length);
    const whorlAlignment = clamp01(1 - hopSpread / Math.max(2.5, maxHop * 0.36));

    const profiles8 = qualifiedOrgans.map((o) => resampleOrganProfile8(o.profile));
    let colorDistSum = 0;
    let cosSum = 0;
    let pairs = 0;
    for (let i = 0; i < qualifiedOrgans.length; i++) {
      for (let j = i + 1; j < qualifiedOrgans.length; j++) {
        const a = qualifiedOrgans[i].meanLab;
        const b = qualifiedOrgans[j].meanLab;
        colorDistSum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        let dot = 0;
        for (let q = 0; q < 8; q++) dot += profiles8[i][q] * profiles8[j][q];
        cosSum += dot;
        pairs++;
      }
    }
    organHomology = pairs > 0 ? clamp01(1 - (colorDistSum / pairs) * 2.8) : 0.5;
    motifHomology = pairs > 0 ? clamp01(((cosSum / pairs) - 0.55) / 0.43) : 0.5;
    whorlSymmetry = clamp01(
      sizeBal * 0.28
      + depthBal * 0.22
      + motifHomology * 0.26
      + whorlAlignment * 0.12
      + organHomology * 0.12,
    );
  } else if (qualifiedOrgans.length === 1) {
    const org = qualifiedOrgans[0];
    motifHomology = clamp01(0.50 + 0.35 * clamp01((org.bladeFlare - 1.05) / 0.95));
    whorlSymmetry = clamp01(
      0.38 * profileSmoothness
      + 0.34 * motifHomology
      + 0.28 * clamp01((bestSerialNeckProminence - 1.05) / 1.1),
    );
    organHomology = 0.65;
  } else {
    motifHomology = clamp01(0.45 * profileSmoothness);
    whorlSymmetry = clamp01(
      0.35 * profileSmoothness
      + 0.30 * clamp01((bestSerialNeckProminence - 1.08) / 1.1),
    );
  }

  const organVerticesTotal = qualifiedOrgans.reduce((s, o) => s + o.subtreeVertices, 0);
  const classifiedRatio = clamp01((organVerticesTotal + stalkVertexCount) / Math.max(1, totalVertices));
  const meanBladeFlare = qualifiedOrgans.length > 0
    ? qualifiedOrgans.reduce((s, o) => s + (o.bladeFlare || 1), 0) / qualifiedOrgans.length
    : clamp01(bestSerialNeckProminence);

  return {
    basalStalkHops,
    stalkVertexCount,
    serialNeckHop,
    bestSerialNeckProminence,
    chamberCount,
    hierarchyDepth,
    meanBladeFlare,
    profileSmoothness,
    maxActiveBranches,
    qualifiedOrgans,
    organVerticesTotal,
    classifiedRatio,
    whorlSymmetry,
    organHomology,
    motifHomology,
  };
}

/**
 * Strictly Coordinate-Free Macro-Tissue & Higher-Order Morphogenetic Aesthetic Evaluator (v4).
 *
 * Layered Hierarchy:
 * - Foundation (`macroTissueScore`, `cleanlinessGate`, `euclideanGate`):
 *   Rewards large-scale silky degree-5..7 tissue sheets & coherent macro-volumes while
 *   eliminating random hyperbolic cabbages via intrinsic Gaussian curvature turbulence E[(deg-6)^2].
 * - Higher-Order Pillar 1 (`territoryScore`):
 *   Contiguous multi-gene organ territories (Shannon diversity x Ising boundary assortativity)
 *   plus arch-and-drape biomechanic tropism/lignification counterpoise.
 * - Higher-Order Pillar 2 (`architectureScore`):
 *   Scale-invariant multi-chamber swell-waist-flare rhythm, spatulate/petaloid broad-blade flare,
 *   and nested hierarchical contour-tree branching.
 * - Higher-Order Pillar 3 (`foldingScore`):
 *   2-ring graph-smoothed Gaussian curvature dome/saddle macro-folding (cupped hoods + flared rims).
 * - Higher-Order Pillar 4 (`symmetryScore`, `chromaticScore`, `pollinatorScore`):
 *   8-point subtree motif profile homology and territory-aligned 3-zone OKLab pigment gradients.
 */
export function evaluateMeshAestheticFitness(flower, {
  targetMinVertices = 520,
  idealVertices = 960,
  maxCleanVertices = 8000,
  initialContextKeys = null,
} = {}) {
  const hg = flower.hypergraph;
  const n = hg.vertexCount;
  const manifold = hg.validateManifold();
  if (!manifold.valid || n < 8) {
    return {
      validManifold: manifold.valid,
      aestheticScore: 0,
      cleanlinessGate: 0,
      euclideanGate: 0,
      macroTissueScore: 0,
      territoryScore: 0,
      foldingScore: 0,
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
      diagnostics: {
        vertexCount: n,
        faceCount: hg.faceCount,
        maxHop: 1,
        chamberCount: 1,
        lobeCount: 0,
        flareRatio: 1,
        maxHyperbolicExcess: 0,
        classifiedRatio: 0,
        basalStalkHops: 0,
        effectiveTerritories: 1,
        deltaEStemToCrown: 0,
        levelCounts: [1],
      },
    };
  }

  const scaleS = Math.sqrt(n);
  const hopArr = hg.computeRootDistanceArray();
  const edgeTable = hg.getUndirectedEdgeTable();
  const { edgePairs, edgeCount, degrees, adjOffsets, adjTargets } = edgeTable;
  const maxId = hg.maxVertexId + 2;

  const oklabByVertex = new Array(maxId);
  const geneByVertex = new Int16Array(maxId).fill(-1);
  const contextSpecies = initialContextKeys
    || new Set(flower.context.molecules.map((m) => m.chemical.getStructuralKey()));
  const totalSpecies = new Set();
  const synthesizedSpecies = new Set();
  const basalGeneCounts = new Map();
  const distalGeneCounts = new Map();
  const territoryStats = new Map(); // geneIdx -> { count, sumTrop, sumLig, sumTurg, sumL, sumA, sumB }

  let maxHopScan = 1;
  for (const v of hg.vertexSet) {
    if (hopArr[v] > maxHopScan) maxHopScan = hopArr[v];
  }

  const basalCut = Math.max(2, Math.floor(maxHopScan * 0.33));
  const midCut = Math.max(basalCut + 1, Math.floor(maxHopScan * 0.67));

  let deg3Count = 0;
  let regularSheetCount = 0;
  let hubCount = 0;
  let sqCurvDefectSum = 0;
  let sumEnergy = 0;
  let sumTurgor = 0;
  let basalLigSum = 0, basalCnt = 0;
  let midCnt = 0, midL = 0, midA = 0, midB = 0;
  let distalLigSum = 0, distalTurgSum = 0, distalCurvSum = 0, distalCnt = 0;
  let basalL = 0, basalA = 0, basalB = 0, basalC = 0;
  let distalL = 0, distalA = 0, distalB = 0, distalC = 0, distalLum = 0;
  let totalChroma = 0;

  for (const [v, cell] of flower.cells.entries()) {
    const deg = degrees[v] || hg.degree(v);
    if (v !== 0) {
      if (deg === 3) deg3Count++;
      else if (deg >= 5 && deg <= 7) regularSheetCount++;
      if (deg >= 9) hubCount++;
      const dk = 6 - deg;
      sqCurvDefectSum += dk * dk;
    }

    const app = cell.getAppearance();
    const lift = 1 + app.luminescence * 0.25;
    const lab = linearRgbToOklab(
      Math.min(1.2, app.r * lift),
      Math.min(1.2, app.g * lift),
      Math.min(1.2, app.b * lift),
    );
    oklabByVertex[v] = lab;

    const gIdx = cell.lastGeneIndex >= 0 ? cell.lastGeneIndex : -1;
    geneByVertex[v] = gIdx;
    const turg = cell.turgor;
    const lig = cell.lignification;
    const trop = cell.morphogenesis.tropism;

    if (gIdx >= 0) {
      let ts = territoryStats.get(gIdx);
      if (!ts) {
        ts = { count: 0, sumTrop: 0, sumLig: 0, sumTurg: 0, sumL: 0, sumA: 0, sumB: 0 };
        territoryStats.set(gIdx, ts);
      }
      ts.count++;
      ts.sumTrop += trop;
      ts.sumLig += lig;
      ts.sumTurg += turg;
      ts.sumL += lab[0];
      ts.sumA += lab[1];
      ts.sumB += lab[2];
    }

    sumEnergy += cell.energy;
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
      basalC += lab[3];
      if (gIdx >= 0) basalGeneCounts.set(gIdx, (basalGeneCounts.get(gIdx) || 0) + 1);
    } else if (h < midCut) {
      midCnt++;
      midL += lab[0];
      midA += lab[1];
      midB += lab[2];
    }
    if (h >= midCut) {
      distalCnt++;
      distalLigSum += lig;
      distalTurgSum += turg;
      distalCurvSum += Math.abs(cell.morphogenesis.curvature);
      distalL += lab[0];
      distalA += lab[1];
      distalB += lab[2];
      distalC += lab[3];
      distalLum += app.luminescence;
      if (gIdx >= 0) distalGeneCounts.set(gIdx, (distalGeneCounts.get(gIdx) || 0) + 1);
    }
  }

  const nonRoot = Math.max(1, n - 1);
  const regularRatio = regularSheetCount / nonRoot;
  const meanSqCurvDefect = sqCurvDefectSum / nonRoot;

  // Build exact Geodesic Contour Tree & scale-invariant organ decomposition
  const tree = buildGeodesicContourTree(hg, hopArr, oklabByVertex);
  const decomp = decomposeContourOrgans(tree, n);
  const { maxHop, levelCounts, nodes } = tree;

  // =========================================================================
  // LAYER 0/1: FOUNDATION — MACRO-TISSUE SCALE, LAMINA SILKINESS & ANTI-CABBAGE
  // =========================================================================
  // Separates smooth macro-tissue volumes (kappa ~ 0.4-1.7, regularRatio ~ 0.88-0.95,
  // meanSqCurvDefect ~ 0.65-1.45) from random hyperbolic cabbages (kappa ~ 3.4-5.0,
  // regularRatio ~ 0.42, meanSqCurvDefect ~ 3.6) AND skinny 1D noodles (kappa < 0.25).
  const ballPackingDensity = n / (2.4 * maxHop * maxHop + 6);
  let maxBandCrowding = 0;
  for (let h = 3; h <= maxHop; h++) {
    const bandCap = 8.2 * h + 0.65 * scaleS;
    const bandCrowd = levelCounts[h] / bandCap;
    if (bandCrowd > maxBandCrowding) maxBandCrowding = bandCrowd;
  }

  let weightedExcessSum = 0;
  let weightedMass = 0;
  let maxHyperbolicExcess = 0;
  let maxSingleLoopSize = 0;
  for (let i = 1; i < nodes.length; i++) {
    const nd = nodes[i];
    if (nd.size > maxSingleLoopSize) maxSingleLoopSize = nd.size;
    if (nd.hop >= 2) {
      if (nd.hyperbolicExcess > maxHyperbolicExcess) maxHyperbolicExcess = nd.hyperbolicExcess;
      weightedExcessSum += nd.hyperbolicExcess * nd.size;
      weightedMass += nd.size;
    }
  }
  const meanHyperbolicExcess = weightedMass > 0 ? weightedExcessSum / weightedMass : 1.0;
  const maxLoopNorm = maxSingleLoopSize / scaleS;

  const packingOverBudget = Math.max(0, ballPackingDensity - 1.74) * 1.15
    + Math.max(0, maxBandCrowding - 1.32) * 0.88
    + Math.max(0, maxLoopNorm - 4.30) * 0.55
    + Math.max(0, meanSqCurvDefect - 1.58) * 1.05
    + Math.max(0, 0.72 - regularRatio) * 2.40;
  const euclideanGate = clamp01(Math.exp(-1.60 * packingOverBudget * packingOverBudget));

  // Edge pass: degree smoothness, territory assortativity, and color boundary sharpness
  let edgeDegreeJumpSum = 0;
  let pimpleHubAdjacencies = 0;
  let sameBandColorEdgeDiff = 0, sameBandEdges = 0;
  let crossBandColorEdgeDiff = 0, crossBandEdges = 0;
  let sameGeneEdges = 0, geneTrackedEdges = 0;
  let withinTerritoryColorDiff = 0, withinTerritoryEdges = 0;
  let crossTerritoryColorDiff = 0, crossTerritoryEdges = 0;

  for (let e = 0; e < edgeCount * 2; e += 2) {
    const u = edgePairs[e];
    const v = edgePairs[e + 1];
    if (u === 0 || v === 0) continue;
    const du = degrees[u];
    const dv = degrees[v];
    edgeDegreeJumpSum += Math.abs(du - dv);
    if ((du <= 3 && dv >= 8) || (dv <= 3 && du >= 8)) pimpleHubAdjacencies++;

    const gu = geneByVertex[u];
    const gv = geneByVertex[v];
    if (gu >= 0 && gv >= 0) {
      geneTrackedEdges++;
      if (gu === gv) sameGeneEdges++;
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
      if (gu >= 0 && gv >= 0) {
        if (gu === gv) {
          withinTerritoryColorDiff += dCol;
          withinTerritoryEdges++;
        } else {
          crossTerritoryColorDiff += dCol;
          crossTerritoryEdges++;
        }
      }
    }
  }

  const meanEdgeDegJump = edgeCount > 0 ? edgeDegreeJumpSum / edgeCount : 0;
  const allowedDeg3 = Math.max(5, decomp.qualifiedOrgans.length * 3 + 3);
  const excessDeg3Ratio = Math.max(0, deg3Count - allowedDeg3) / nonRoot;
  const pimpleClusterRatio = pimpleHubAdjacencies / Math.max(1, edgeCount);
  const hubRatio = hubCount / nonRoot;

  const regularityScore = clamp01(
    Math.pow(clamp01((regularRatio - 0.48) / 0.45), 1.3) * 0.66
    + clamp01(1 - (meanEdgeDegJump - 0.72) * 0.52) * 0.34
    - pimpleClusterRatio * 0.85,
  );

  const maturityRamp = n < targetMinVertices
    ? Math.pow(clamp01((n - 14) / Math.max(1, targetMinVertices - 14)), 1.50)
    : n <= idealVertices
      ? 0.84 + 0.16 * clamp01((n - targetMinVertices) / Math.max(1, idealVertices - targetMinVertices))
      : n <= maxCleanVertices
        ? 1.0
        : clamp01(1 - (n - maxCleanVertices) / 1500);

  const antiShredFactor = decomp.maxActiveBranches <= 7
    ? 1.0
    : clamp01(1 - (decomp.maxActiveBranches - 7) * 0.10);
  const silkinessFactor = clamp01(0.54 + 0.46 * clamp01((regularRatio - 0.64) / 0.27));
  const antiDefectFactor = clamp01(1 - excessDeg3Ratio * 2.8 - pimpleClusterRatio * 2.2 - hubRatio * 2.5)
    * antiShredFactor
    * silkinessFactor;
  const cleanlinessGate = clamp01(maturityRamp * antiDefectFactor * euclideanGate);

  // Macro-tissue lamina breadth: rewards lush 2D/3D broad sheets & chambers (like 0-0-1's 65..122-cell
  // body) over skinny 1D toothpicks (kappa < 0.35), while euclideanGate eliminates >1.74 cabbages.
  const midLo = Math.max(1, Math.floor(maxHop * 0.22));
  const midHi = Math.max(midLo + 1, Math.ceil(maxHop * 0.78));
  let midGirthSum = 0, midGirthCnt = 0;
  for (let h = midLo; h <= midHi && h <= maxHop; h++) {
    midGirthSum += levelCounts[h];
    midGirthCnt++;
  }
  const meanBodyGirthNorm = (midGirthCnt > 0 ? midGirthSum / midGirthCnt : 1) / scaleS;
  const peakGirthNorm = Math.max(...levelCounts) / scaleS;
  const laminaBreadthScore = clamp01(
    clamp01((meanBodyGirthNorm - 0.85) / 1.15) * 0.44
    + clamp01((peakGirthNorm - 1.55) / 1.65) * 0.28
    + clamp01((ballPackingDensity - 0.30) / 0.58) * 0.28,
  );
  const macroTissueScore = clamp01(
    cleanlinessGate * (0.48 + 0.52 * (regularityScore * 0.42 + laminaBreadthScore * 0.58)),
  );

  // =========================================================================
  // HIGHER-ORDER PILLAR 1: CONTIGUOUS MULTI-TERRITORY GENE & BIOMECHANIC DOMAINS
  // =========================================================================
  let geneRatedCells = 0;
  for (const ts of territoryStats.values()) geneRatedCells += ts.count;
  let shannonH = 0;
  let simpsonSum = 0;
  const majorTerritories = [];
  if (geneRatedCells > 0) {
    for (const [gIdx, ts] of territoryStats.entries()) {
      const p = ts.count / geneRatedCells;
      if (p > 0) {
        shannonH -= p * Math.log(p);
        simpsonSum += p * p;
      }
      if (ts.count >= Math.max(6, n * 0.035)) {
        majorTerritories.push({
          gIdx,
          count: ts.count,
          trop: ts.sumTrop / ts.count,
          lig: ts.sumLig / ts.count,
          turg: ts.sumTurg / ts.count,
          lab: [ts.sumL / ts.count, ts.sumA / ts.count, ts.sumB / ts.count],
        });
      }
    }
  }
  const effectiveTerritories = geneRatedCells > 0 ? Math.exp(shannonH) : 1.0;
  // Sweet spot: 2.8 .. 6.0 macroscopic gene territories (penalizes 1-gene monocultures!)
  const territoryDiversity = effectiveTerritories <= 6.5
    ? clamp01((effectiveTerritories - 1.25) / 2.15)
    : clamp01(1 - (effectiveTerritories - 6.5) * 0.12);

  const rawGeneAgreement = geneTrackedEdges > 0 ? sameGeneEdges / geneTrackedEdges : 1.0;
  const territoryAssortativity = simpsonSum < 0.94
    ? clamp01((rawGeneAgreement - simpsonSum) / Math.max(0.06, 1 - simpsonSum))
    : 0.20;

  let tropSpan = 0, minTerrTrop = 0, maxTerrTrop = 0, ligSpan = 0;
  if (majorTerritories.length >= 2) {
    minTerrTrop = Infinity;
    maxTerrTrop = -Infinity;
    let minLig = Infinity, maxLig = -Infinity;
    for (const mt of majorTerritories) {
      if (mt.trop < minTerrTrop) minTerrTrop = mt.trop;
      if (mt.trop > maxTerrTrop) maxTerrTrop = mt.trop;
      if (mt.lig < minLig) minLig = mt.lig;
      if (mt.lig > maxLig) maxLig = mt.lig;
    }
    tropSpan = maxTerrTrop - minTerrTrop;
    ligSpan = maxLig - minLig;
  }
  // Arch-and-drape bonus: one territory reaches upward (> +0.08) while another cascades/drapes (< +0.05)
  const archAndDrapeBonus = (majorTerritories.length >= 2 && maxTerrTrop > 0.08 && minTerrTrop < 0.05)
    ? clamp01((maxTerrTrop - minTerrTrop) * 1.4)
    : 0;
  const biomechanicCounterpoise = clamp01(
    clamp01(tropSpan / 0.55) * 0.48
    + archAndDrapeBonus * 0.28
    + clamp01(ligSpan / 0.16) * 0.24,
  );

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

  const territoryScore = clamp01(
    territoryDiversity * (0.35 + 0.65 * territoryAssortativity) * 0.54
    + biomechanicCounterpoise * 0.24
    + geneSpatialDivergence * 0.22,
  );

  // =========================================================================
  // HIGHER-ORDER PILLAR 2: SCALE-INVARIANT MULTI-CHAMBER & SPATULATE BLADE TREE
  // =========================================================================
  const reachIndex = maxHop / scaleS;
  // Smooth arch across both voluminous hood/pitcher habits (reach ~ 0.48-0.70) and tall spires (0.70-1.15)
  const axialProportionScore = reachIndex < 0.42
    ? clamp01((reachIndex - 0.24) / 0.18) * 0.72
    : reachIndex <= 1.25
      ? 0.72 + 0.28 * clamp01(1 - Math.abs(reachIndex - 0.76) / 0.48)
      : clamp01(1 - (reachIndex - 1.25) * 0.65);

  const chamberArticulationScore = clamp01(
    clamp01((decomp.bestSerialNeckProminence - 1.08) / 1.15) * 0.52
    + clamp01((decomp.chamberCount - 1) / 2) * 0.26
    + clamp01((decomp.basalStalkHops - 1) / 7) * 0.22,
  );

  const organCount = decomp.qualifiedOrgans.length;
  const meanOrganIso = organCount > 0
    ? decomp.qualifiedOrgans.reduce((s, o) => s + o.isoperimetricRatio, 0) / organCount
    : 1.0;
  const bladeFlareBonus = clamp01((decomp.meanBladeFlare - 1.02) / 0.85);
  const hierarchyBonus = clamp01((decomp.hierarchyDepth - 1) * 0.55);

  const organMultiplicityPref = organCount === 0
    ? 0.22 * clamp01((decomp.bestSerialNeckProminence - 1.15) / 0.85)
    : organCount === 1
      ? 0.80 + 0.15 * bladeFlareBonus
      : organCount <= 6
        ? 1.0
        : clamp01(1 - (organCount - 6) * 0.12);

  const organQuality = organCount === 0
    ? organMultiplicityPref
    : clamp01(
      (clamp01((meanOrganIso - 1.8) / 4.2) * 0.58 + bladeFlareBonus * 0.28 + hierarchyBonus * 0.14)
      * organMultiplicityPref
      * clamp01(0.42 + decomp.classifiedRatio * 0.85),
    );

  const architectureScore = clamp01(
    chamberArticulationScore * 0.30
    + organQuality * 0.34
    + axialProportionScore * 0.20
    + decomp.profileSmoothness * 0.16,
  );

  // =========================================================================
  // HIGHER-ORDER PILLAR 3: 2-RING GAUSSIAN CURVATURE DOME & SADDLE FOLDING
  // =========================================================================
  const k1 = new Float32Array(maxId);
  const k2 = new Float32Array(maxId);
  for (const v of hg.vertexSet) {
    if (v === 0) continue;
    let sum = 6 - (degrees[v] || 6);
    let cnt = 1;
    for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
      const u = adjTargets[m];
      if (u !== 0) {
        sum += 6 - (degrees[u] || 6);
        cnt++;
      }
    }
    k1[v] = sum / cnt;
  }
  let k2SqSum = 0;
  let domeCount = 0;
  let saddleCount = 0;
  for (const v of hg.vertexSet) {
    if (v === 0) continue;
    let sum = k1[v];
    let cnt = 1;
    for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
      const u = adjTargets[m];
      if (u !== 0) {
        sum += k1[u];
        cnt++;
      }
    }
    const val = sum / cnt;
    k2[v] = val;
    k2SqSum += val * val;
    if (val > 0.065) domeCount++;
    else if (val < -0.050) saddleCount++;
  }
  let k2EdgeGradSum = 0;
  let k2Edges = 0;
  for (let e = 0; e < edgeCount * 2; e += 2) {
    const u = edgePairs[e];
    const v = edgePairs[e + 1];
    if (u === 0 || v === 0) continue;
    k2EdgeGradSum += Math.abs(k2[u] - k2[v]);
    k2Edges++;
  }
  const rmsK2 = Math.sqrt(k2SqSum / nonRoot);
  const rmsRawK = Math.sqrt(Math.max(1e-6, meanSqCurvDefect));
  const macroCurvatureRetention = clamp01((rmsK2 / (rmsRawK * 0.36 + 0.06)) * 0.72);
  const domeFrac = domeCount / nonRoot;
  const saddleFrac = saddleCount / nonRoot;
  const saddleDomeBalance = clamp01(Math.sqrt(domeFrac * saddleFrac) / 0.19);
  const curvatureFieldSmooth = k2Edges > 0 ? clamp01(1 - (k2EdgeGradSum / k2Edges) * 3.8) : 0.5;

  const foldingScore = clamp01(
    (saddleDomeBalance * 0.44 + macroCurvatureRetention * 0.30 + curvatureFieldSmooth * 0.26)
    * clamp01((regularRatio - 0.58) / 0.30),
  );

  // =========================================================================
  // HIGHER-ORDER PILLAR 4: SUBTREE MOTIF HOMOLOGY & MULTI-ZONE CHROMATICS
  // =========================================================================
  let levelSplitBalanceSum = 0;
  let splitLevels = 0;
  for (let h = 2; h <= maxHop; h++) {
    const levelNodes = nodes.filter((nd) => nd.hop === h && nd.size >= 4);
    if (levelNodes.length >= 2) {
      const meanS = levelNodes.reduce((a, b) => a + b.size, 0) / levelNodes.length;
      const cv = Math.sqrt(levelNodes.reduce((s, x) => s + (x.size - meanS) ** 2, 0) / levelNodes.length) / Math.max(1, meanS);
      levelSplitBalanceSum += clamp01(1 - cv * 0.88);
      splitLevels++;
    }
  }
  const contourBranchBalance = splitLevels > 0
    ? (levelSplitBalanceSum / splitLevels) * clamp01(splitLevels / 4)
    : 0.42 * decomp.profileSmoothness;

  const symmetryScore = organCount >= 2
    ? clamp01(decomp.whorlSymmetry * 0.74 + contourBranchBalance * 0.26)
    : clamp01(decomp.whorlSymmetry * 0.68 + contourBranchBalance * 0.32);

  const bestSymmetryOrder = organCount >= 2 ? organCount : 1;

  // 3-Zone & Territory-Aligned OKLab Chromatics
  const bMeanL = basalCnt > 0 ? basalL / basalCnt : 0.5;
  const bMeanA = basalCnt > 0 ? basalA / basalCnt : 0;
  const bMeanB = basalCnt > 0 ? basalB / basalCnt : 0;
  const bMeanC = basalCnt > 0 ? basalC / basalCnt : 0;

  const mMeanL = midCnt > 0 ? midL / midCnt : bMeanL;
  const mMeanA = midCnt > 0 ? midA / midCnt : bMeanA;
  const mMeanB = midCnt > 0 ? midB / midCnt : bMeanB;

  let dMeanL = distalCnt > 0 ? distalL / distalCnt : mMeanL;
  let dMeanA = distalCnt > 0 ? distalA / distalCnt : mMeanA;
  let dMeanB = distalCnt > 0 ? distalB / distalCnt : mMeanB;
  let dMeanC = distalCnt > 0 ? distalC / distalCnt : bMeanC;
  const dMeanLum = distalCnt > 0 ? distalLum / distalCnt : 0;

  if (organCount >= 1) {
    let oL = 0, oA = 0, oB = 0, wSum = 0;
    for (const org of decomp.qualifiedOrgans) {
      oL += org.meanLab[0] * org.subtreeVertices;
      oA += org.meanLab[1] * org.subtreeVertices;
      oB += org.meanLab[2] * org.subtreeVertices;
      wSum += org.subtreeVertices;
    }
    if (wSum > 0) {
      dMeanL = oL / wSum;
      dMeanA = oA / wSum;
      dMeanB = oB / wSum;
      dMeanC = Math.hypot(dMeanA, dMeanB);
    }
  }

  const deltaEStemToCrown = Math.hypot(dMeanL - bMeanL, dMeanA - bMeanA, dMeanB - bMeanB);
  const deltaE3Zone = Math.hypot(mMeanL - bMeanL, mMeanA - bMeanA, mMeanB - bMeanB)
    + Math.hypot(dMeanL - mMeanL, dMeanA - mMeanA, dMeanB - mMeanB);

  let interTerritoryDeltaE = 0;
  if (majorTerritories.length >= 2) {
    let sumDE = 0, pairs = 0;
    for (let i = 0; i < majorTerritories.length; i++) {
      for (let j = i + 1; j < majorTerritories.length; j++) {
        const la = majorTerritories[i].lab;
        const lb = majorTerritories[j].lab;
        sumDE += Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
        pairs++;
      }
    }
    interTerritoryDeltaE = pairs > 0 ? sumDE / pairs : 0;
  }

  const withinBandNoise = sameBandEdges > 0 ? sameBandColorEdgeDiff / sameBandEdges : 0;
  const withinTerrNoise = withinTerritoryEdges > 0 ? withinTerritoryColorDiff / withinTerritoryEdges : withinBandNoise;
  const crossTerrStep = crossTerritoryEdges > 0 ? crossTerritoryColorDiff / crossTerritoryEdges : (crossBandEdges > 0 ? crossBandColorEdgeDiff / crossBandEdges : 0);

  const territoryColorCoherence = clamp01(
    ((interTerritoryDeltaE * 1.45 + crossTerrStep * 0.85) / (withinTerrNoise + 0.024)) * 0.20,
  );
  const multiZoneContrast = clamp01(
    (Math.max(deltaEStemToCrown, deltaE3Zone * 0.65, interTerritoryDeltaE * 0.9) - 0.022) * 4.2
    + Math.max(0, dMeanC - bMeanC) * 2.6,
  );
  const chromaRichness = clamp01(((totalChroma / n) * 0.45 + dMeanC * 0.55 - 0.02) * 4.6 + dMeanLum * 0.95);

  const chromaticScore = clamp01(
    multiZoneContrast * 0.40
    + territoryColorCoherence * 0.32
    + chromaRichness * 0.28,
  );

  // Pollinator salience & secondary chemistry richness
  let pollinatorSignal = 0;
  let distalPollenCells = 0;
  for (const [v, cell] of flower.cells.entries()) {
    if (v === 0) continue;
    const surf = cell.surfacePollenAmount();
    if (surf <= 0.01) continue;
    const hopNorm = maxHop > 0 ? hopArr[v] / maxHop : 0;
    if (hopNorm < 0.45) continue;
    const deg = degrees[v];
    const exposure = deg <= 6 ? 1.0 : Math.max(0.15, 1 - (deg - 6) * 0.3);
    const lab = oklabByVertex[v];
    const localDeltaE = lab ? Math.hypot(lab[0] - bMeanL, lab[1] - bMeanA, lab[2] - bMeanB) : 0;
    pollinatorSignal += cell.surfacePollenAttraction() * exposure * (hopNorm ** 1.4) * (0.22 + localDeltaE * 4.0);
    distalPollenCells++;
  }
  const chemNoveltyScore = clamp01(synthesizedSpecies.size / 8);
  const pollinatorScore = clamp01(
    clamp01(pollinatorSignal * 0.42) * 0.62
    + clamp01(distalPollenCells / 14) * 0.18
    + chemNoveltyScore * 0.20,
  );

  // Vitality & Multi-Gene Expression Health
  const avgEnergy = sumEnergy / n;
  const avgTurgor = sumTurgor / n;
  const expressedCount = flower.expressedGenes?.size || 1;
  const ontogenyVitalityScore = clamp01(
    clamp01(avgEnergy * 1.45) * 0.32
    + clamp01(avgTurgor * 1.35) * 0.20
    + clamp01((expressedCount - 1) / 5 + territoryDiversity * 0.35) * 0.26
    + chemNoveltyScore * 0.22,
  );

  // Layered Fitness Composition:
  // Foundation gate (`macroTissueGate`) unlocks the 4 higher-order pillars above tissue size!
  const higherOrderBeauty = (
    territoryScore * 0.24
    + architectureScore * 0.28
    + foldingScore * 0.16
    + symmetryScore * 0.13
    + chromaticScore * 0.13
    + pollinatorScore * 0.06
  );

  const macroFoundation = cleanlinessGate * (0.64 + 0.36 * laminaBreadthScore);
  const vitalityGate = Math.pow(Math.max(0.01, ontogenyVitalityScore), 0.42);
  const aestheticScore = clamp01(macroFoundation * vitalityGate * higherOrderBeauty);

  // 3D MAP-Elites Behavioral Descriptor calibrated to 900-1500+ cell macro-tissue morphologies
  const habitBin = ballPackingDensity >= 0.92
    ? 0 // Voluminous Hood / Pitcher
    : reachIndex >= 0.82
      ? 3 // Arching Spire / Cascade
      : organCount >= 3
        ? 2 // Broad-Blade Corolla Crown
        : 1; // Chambered Waisted Chalice

  const symmetryBin = organCount >= 5
    ? 3
    : organCount === 4
      ? 2
      : organCount === 3
        ? 1
        : 0;

  const crownHue = Math.atan2(dMeanB, dMeanA);
  const paletteBin = (dMeanLum >= 0.15 || (Math.max(deltaEStemToCrown, interTerritoryDeltaE) >= 0.16 && dMeanC >= 0.105))
    ? 3
    : dMeanC < 0.065
      ? 0
      : (crownHue >= -0.35 && crownHue <= 1.75)
        ? 1
        : 2;

  const nicheKey = `${habitBin}-${symmetryBin}-${paletteBin}`;
  const nicheLabel = `${HABIT_NICHE_LABELS[habitBin]} · ${SYMMETRY_NICHE_LABELS[symmetryBin]} · ${PALETTE_NICHE_LABELS[paletteBin]}`;

  const stemWidth = Math.max(1, Math.min(...levelCounts.slice(1, Math.max(2, Math.floor(maxHop * 0.45)))));
  const crownWidth = Math.max(1, ...levelCounts.slice(Math.max(1, Math.floor(maxHop * 0.45))));

  return {
    validManifold: true,
    aestheticScore: Number(aestheticScore.toFixed(4)),
    rawWeightedBeauty: Number(higherOrderBeauty.toFixed(4)),
    cleanlinessGate: Number(cleanlinessGate.toFixed(4)),
    euclideanGate: Number(euclideanGate.toFixed(4)),
    macroTissueScore: Number(macroTissueScore.toFixed(4)),
    territoryScore: Number(territoryScore.toFixed(4)),
    foldingScore: Number(foldingScore.toFixed(4)),
    ontogenyVitalityScore: Number(ontogenyVitalityScore.toFixed(4)),
    architectureScore: Number(architectureScore.toFixed(4)),
    symmetryScore: Number(symmetryScore.toFixed(4)),
    regularityScore: Number(regularityScore.toFixed(4)),
    chromaticScore: Number(chromaticScore.toFixed(4)),
    pollinatorScore: Number(pollinatorScore.toFixed(4)),
    bestSymmetryOrder,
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
      ballPackingDensity: Number(ballPackingDensity.toFixed(3)),
      maxBandCrowding: Number(maxBandCrowding.toFixed(3)),
      maxHyperbolicExcess: Number(maxHyperbolicExcess.toFixed(3)),
      meanHyperbolicExcess: Number(meanHyperbolicExcess.toFixed(3)),
      meanSqCurvDefect: Number(meanSqCurvDefect.toFixed(3)),
      maxSingleLoopSize,
      basalStalkHops: decomp.basalStalkHops,
      chamberCount: decomp.chamberCount,
      hierarchyDepth: decomp.hierarchyDepth,
      serialNeckProminence: Number(decomp.bestSerialNeckProminence.toFixed(3)),
      meanBladeFlare: Number(decomp.meanBladeFlare.toFixed(2)),
      profileSmoothness: Number(decomp.profileSmoothness.toFixed(3)),
      maxActiveBranches: decomp.maxActiveBranches,
      classifiedRatio: Number(decomp.classifiedRatio.toFixed(3)),
      lobeCount: organCount,
      meanOrganIsoperimetric: Number(meanOrganIso.toFixed(2)),
      motifHomology: Number(decomp.motifHomology.toFixed(3)),
      flareRatio: Number((crownWidth / stemWidth).toFixed(2)),
      deg3Count,
      regularRatio: Number(regularRatio.toFixed(3)),
      effectiveTerritories: Number(effectiveTerritories.toFixed(2)),
      territoryAssortativity: Number(territoryAssortativity.toFixed(3)),
      biomechanicCounterpoise: Number(biomechanicCounterpoise.toFixed(3)),
      saddleDomeBalance: Number(saddleDomeBalance.toFixed(3)),
      deltaEStemToCrown: Number(deltaEStemToCrown.toFixed(4)),
      interTerritoryDeltaE: Number(interTerritoryDeltaE.toFixed(4)),
      distalChroma: Number(dMeanC.toFixed(4)),
      distalLuminescence: Number(dMeanLum.toFixed(4)),
      synthesizedMolecules: synthesizedSpecies.size,
      totalMolecules: totalSpecies.size,
      expressedGenes: expressedCount,
      geneSpatialDivergence: Number(geneSpatialDivergence.toFixed(3)),
      levelCounts,
    },
  };
}

/**
 * Two-stage Macro-Tissue Ontogenetic Evaluation:
 * 1. Mid-ontogeny checkpoint (`juvenileAge`, default 120): aborts early on stalled stumps,
 *    warty curvature-turbulent cabbages, or low-regularity crumpled balls.
 * 2. Full macro-tissue evaluation (`matureAge`, default 330, `~950-1350` cells, `maxVertices = 1450`)
 *    where multi-chamber waists, broad spatulate blades, multi-gene territories, and Gaussian
 *    dome/saddle folds fully emerge.
 */
export function evaluateGenotypeOntogenyGraph({
  genotype,
  context,
  juvenileAge = 120,
  matureAge = 330,
  maxVertices = 1450,
  terraceLight = 0.9,
  terraceMoisture = 0.9,
  maxRewritesPerTick = 3,
  physicsStepsPerGrow = 1,
  earlyReject = false,
} = {}) {
  const normContext = normalizeContext(context);
  const initialKeys = new Set(normContext.molecules.map((m) => m.chemical.getStructuralKey()));
  const flower = physicsStepsPerGrow > 0
    ? new Flower({ genotype, context: normContext, maxVertices })
    : createGraphOnlyFlower({ genotype, context: normContext, maxVertices });

  const step1 = Math.max(12, Math.min(juvenileAge, matureAge - 10));
  flower.grow(step1, {
    terraceLight,
    terraceMoisture,
    physicsStepsPerGrow,
    maxRewritesPerTick,
  });

  const juvVertices = flower.hypergraph.vertexCount;
  const juvTargetMin = Math.max(80, Math.round(step1 * 1.4));
  const juvEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: juvTargetMin,
    idealVertices: Math.round(juvTargetMin * 1.8),
    maxCleanVertices: Math.max(8000, maxVertices),
    initialContextKeys: initialKeys,
  });

  if (
    earlyReject
    && (
      juvVertices < Math.max(60, Math.round(step1 * 0.85))
      || juvEval.diagnostics.ballPackingDensity > 2.15
      || juvEval.diagnostics.meanSqCurvDefect > 1.85
      || juvEval.diagnostics.regularRatio < 0.72
      || juvEval.euclideanGate < 0.14
    )
  ) {
    return {
      earlyRejected: true,
      flower,
      score: Number((juvEval.aestheticScore * 0.45).toFixed(4)),
      unfoldingBonus: 0,
      mature: juvEval,
      juvenile: juvEval,
    };
  }

  const step2 = Math.max(1, matureAge - step1);
  flower.grow(step2, {
    terraceLight,
    terraceMoisture,
    physicsStepsPerGrow,
    maxRewritesPerTick,
  });

  const matTargetMin = matureAge >= 250 ? 640 : 360;
  const matIdeal = matureAge >= 250 ? 960 : 540;
  const matEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: matTargetMin,
    idealVertices: matIdeal,
    maxCleanVertices: Math.max(8000, maxVertices),
    initialContextKeys: initialKeys,
  });

  const growthGain = clamp01((matEval.diagnostics.vertexCount - juvVertices) / Math.max(150, (matureAge - step1) * 1.8));
  const unfoldingBonus = clamp01(
    growthGain * 0.50
    + Math.max(0, matEval.architectureScore - juvEval.architectureScore * 0.55) * 0.28
    + Math.max(0, matEval.territoryScore - juvEval.territoryScore * 0.6) * 0.22,
  );

  const combinedScore = clamp01(matEval.aestheticScore * (0.88 + 0.12 * unfoldingBonus));

  return {
    earlyRejected: false,
    flower,
    score: Number(combinedScore.toFixed(4)),
    unfoldingBonus: Number(unfoldingBonus.toFixed(4)),
    mature: matEval,
    juvenile: juvEval,
  };
}

/**
 * Generates multi-territory macro-tissue seed genotypes combining:
 * 1. Basal vascular/corm metabolic pumps (`AA/AT/TC/TG/CA/CG`),
 * 2. Broad 2D lamina sheet expansion (`GT` paired-face blade split + `GC` curvature + `GA`),
 * 3. Arch-and-drape biomechanic counterpoise (`TG` tropism + epigenetic `CG`),
 * 4. Distal chromophore cyclization/chelation + pollinator throat accents (`CT/CC/GC/GG`).
 */
export function buildRegulatorySeedGenotype(rng) {
  const geneCount = rng.int(11, 18);
  const basalCutoff = Math.max(3, Math.floor(geneCount * rng.range(0.35, 0.52)));
  const laminaCutoff = Math.max(basalCutoff + 2, Math.floor(geneCount * rng.range(0.68, 0.82)));

  const basalMetabolicOps = ['AA', 'AT', 'AC', 'AG', 'TA', 'TC', 'TC', 'TG', 'CA', 'CT', 'CC', 'CG'];
  const laminaBladeOps = ['AG', 'AT', 'TA', 'TC', 'TT', 'TG', 'GT', 'GC', 'GA', 'GA', 'CT'];
  const archShootOps = ['AG', 'AG', 'TA', 'TC', 'TT', 'TG', 'TG', 'GA', 'GA', 'CA'];
  const floralThroatOps = ['AG', 'AC', 'TA', 'TT', 'TG', 'CT', 'CC', 'GC', 'GT', 'GG'];

  const genes = [];
  for (let g = 0; g < geneCount; g++) {
    const cisOps = Array.from({ length: 6 }, () => rng.pick(OPCODE_TABLE));
    const bodyLen = rng.int(8, 16);
    let pool;
    if (g < basalCutoff) {
      pool = basalMetabolicOps;
    } else if (g < laminaCutoff) {
      pool = rng.chance(0.58) ? laminaBladeOps : archShootOps;
    } else {
      pool = floralThroatOps;
    }
    const bodyOps = Array.from({ length: bodyLen }, () => rng.pick(pool));
    genes.push(new Gene([...cisOps, ...bodyOps].join('')));
  }
  return new Genotype(genes);
}

/**
 * Single-process MAP-Elites runner (for unit/browser usage; multi-worker CLI uses worker pool).
 */
export function runMeshAestheticEvolution({
  seed = 20261222,
  initialPopulation = 64,
  generations = 24,
  batchPerGeneration = 32,
  juvenileAge = 85,
  matureAge = 185,
  maxVertices = 680,
  physicsStepsPerGrow = 1,
  coEvolveChemistry = true,
  seedGenotypes = [],
  contexts = BABYLON_AQUEDUCT_PRESETS,
} = {}) {
  const rng = new DeterministicRng(`mature-beauty:${seed}`);
  const archive = new Map();
  const history = [];
  let totalEvaluations = 0;

  function consider(genotype, context, generation, origin, earlyReject) {
    const res = evaluateGenotypeOntogenyGraph({
      genotype,
      context,
      juvenileAge,
      matureAge,
      maxVertices,
      physicsStepsPerGrow,
      earlyReject,
    });
    totalEvaluations++;
    if (res.earlyRejected) return false;

    const key = res.mature.niche.key;
    const prev = archive.get(key);
    if (!prev || res.score > prev.score) {
      archive.set(key, {
        id: `elite_${key}_g${generation}_${totalEvaluations}`,
        generation,
        origin,
        score: res.score,
        unfoldingBonus: res.unfoldingBonus,
        genotype,
        genotypeHex: genotype.toHexString(),
        context,
        metrics: res.mature,
        flower: res.flower,
      });
      return true;
    }
    return false;
  }

  for (let i = 0; i < initialPopulation; i++) {
    const baseCtx = contexts[i % contexts.length];
    const g = i < seedGenotypes.length
      ? (seedGenotypes[i] instanceof Genotype ? seedGenotypes[i].clone() : Genotype.fromHexString(seedGenotypes[i]))
      : buildRegulatorySeedGenotype(rng.fork(`init:${i}`));
    const ctx = coEvolveChemistry && i >= seedGenotypes.length && rng.chance(0.35)
      ? mutateContextChemistry(baseCtx, rng.int(1, 0x7fffffff), 0.18)
      : baseCtx;
    consider(g, ctx, 0, i < seedGenotypes.length ? 'founder' : 'regulatory-init', i >= seedGenotypes.length);
  }

  const recordGen = (gen) => {
    const elites = [...archive.values()].sort((a, b) => b.score - a.score);
    const mean = elites.length ? elites.reduce((s, e) => s + e.score, 0) / elites.length : 0;
    history.push({
      generation: gen,
      evaluations: totalEvaluations,
      occupiedNiches: elites.length,
      bestScore: elites[0]?.score ?? 0,
      meanArchiveScore: Number(mean.toFixed(4)),
    });
  };
  recordGen(0);

  for (let gen = 1; gen <= generations; gen++) {
    const progress = gen / Math.max(1, generations);
    for (let b = 0; b < batchPerGeneration; b++) {
      const elites = [...archive.values()];
      const br = rng.fork(`g:${gen}:b:${b}`);
      let child;
      let ctx = contexts[b % contexts.length];
      let origin = 'mutate';

      if (!elites.length || br.chance(0.10 * (1 - progress * 0.6))) {
        child = buildRegulatorySeedGenotype(br);
        origin = 'immigrant';
      } else {
        const pick = () => {
          if (br.chance(0.4)) return br.pick(elites);
          const a = br.pick(elites);
          const c = br.pick(elites);
          return a.score >= c.score ? a : c;
        };
        const pA = pick();
        ctx = pA.context;
        if (elites.length >= 3 && br.chance(0.48)) {
          const pB = pick();
          child = Genotype.crossover(pA.genotype, pB.genotype, br);
          origin = 'crossover';
        } else {
          child = pA.genotype.clone();
        }
        const stride = br.chance(0.25 + progress * 0.35) ? 'refine' : br.chance(0.8) ? 'explore' : 'wild';
        child = child.mutate({ stride, rng: br });
        if (coEvolveChemistry && br.chance(0.16)) {
          ctx = mutateContextChemistry(ctx, br.int(1, 0x7fffffff), 0.16);
        }
      }
      consider(child, ctx, gen, origin, true);
    }
    recordGen(gen);
  }

  const elites = [...archive.values()].sort((a, b) => b.score - a.score);
  return {
    seed,
    totalEvaluations,
    occupiedNiches: elites.length,
    totalNiches: 64,
    history,
    elites,
  };
}
