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
  'Pedicel Chalice',
  'Constricted Bloom',
  'Multi-Branch Crown',
  'Tall Spire / Vine',
]);

export const SYMMETRY_NICHE_LABELS = Object.freeze([
  'Solitary / Bilateral (1-2)',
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

      // Update active component ownership for all vertices in this super-level component
      for (let k = 0; k < queue.length; k++) {
        prevCompOfVertex[queue[k]] = nodeId;
      }

      const bSize = Math.max(1, boundaryVerts.length);
      const euclidCap = 5.4 * h + 4;
      const hyperbolicExcess = bSize / euclidCap;
      const approxFaces = Math.max(1, 2 * subV - bSize);
      const isoperimetricRatio = approxFaces / Math.max(3, bSize);

      const node = {
        id: nodeId,
        hop: h,
        size: bSize,
        vertices: boundaryVerts,
        parentId,
        children: [],
        subtreeVertices: subV,
        maxSubtreeHop: peakH,
        persistence: peakH - h + 1,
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

/**
 * Extracts disjoint persistent organs (branches, petals, fronds, stalked flower heads)
 * and tubular stalk segments from the Geodesic Contour Tree.
 */
function decomposeContourOrgans(tree, totalVertices) {
  const { nodes, maxHop, levelCounts } = tree;
  const minOrganVertices = Math.max(20, Math.floor(totalVertices * 0.04));
  const minPersistence = Math.max(4, Math.min(7, Math.floor(maxHop * 0.22)));
  const minIsoperimetric = 2.65;

  // Count significant active branches (>= 8 subtree vertices) at each geodesic hop
  // to reward clean single-trunk stalks and penalize chaotic 8-12 finger shredding.
  const branchesAtHop = new Int32Array(maxHop + 1);
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (nd.subtreeVertices >= 8) branchesAtHop[nd.hop]++;
  }
  let maxActiveBranches = 1;
  for (let h = 1; h <= maxHop; h++) {
    if (branchesAtHop[h] > maxActiveBranches) maxActiveBranches = branchesAtHop[h];
  }

  // 1. Measure continuous single-trunk tubular stalk (allows gentle basal/waist modulation up to 28 cells,
  //    like Champion #10's 6 -> 16 -> 22 -> 25 -> 20 -> 20 -> 20 -> 20 -> 22 -> 27 waisted stem!).
  let basalStalkHops = 0;
  let stalkVertexCount = 0;
  for (let h = 1; h <= maxHop; h++) {
    if (levelCounts[h] <= 28 && branchesAtHop[h] <= 1) {
      basalStalkHops++;
      stalkVertexCount += levelCounts[h];
    } else if (
      h <= 5
      && levelCounts[h] <= 32
      && h + 1 <= maxHop
      && levelCounts[h + 1] <= 26
      && branchesAtHop[h] <= 1
    ) {
      // Permit a single gentle basal bulb/node that immediately tapers back into a slender stem
      basalStalkHops++;
      stalkVertexCount += levelCounts[h];
    } else {
      break;
    }
  }

  // Detect serial neck / waist constriction (e.g. basal swell -> slender waist -> flared corolla bell)
  let bestSerialNeckProminence = 1.0;
  let serialNeckHop = -1;
  if (maxHop >= 8) {
    let lowerPeak = 0;
    for (let h = 2; h <= maxHop - 3; h++) {
      if (levelCounts[h - 1] > lowerPeak) lowerPeak = levelCounts[h - 1];
      const neck = levelCounts[h];
      if (lowerPeak >= 18 && neck >= 4 && lowerPeak / neck >= 1.18) {
        let upperPeak = 0;
        for (let h2 = h + 1; h2 <= maxHop; h2++) {
          if (levelCounts[h2] > upperPeak) upperPeak = levelCounts[h2];
        }
        if (upperPeak / neck >= 1.45) {
          const prom = Math.sqrt((lowerPeak / neck) * (upperPeak / neck));
          if (prom > bestSerialNeckProminence) {
            bestSerialNeckProminence = prom;
            serialNeckHop = h;
          }
        }
      }
    }
  }

  // Measure axial contour-profile smoothness (penalizing jagged accordion girth jumps)
  let secondDiffSum = 0;
  let secondDiffCount = 0;
  for (let h = 2; h < maxHop; h++) {
    const d2 = Math.abs(levelCounts[h + 1] - 2 * levelCounts[h] + levelCounts[h - 1]);
    const scale = Math.max(10, levelCounts[h]);
    secondDiffSum += d2 / scale;
    secondDiffCount++;
  }
  const profileSmoothness = secondDiffCount > 0
    ? clamp01(1 - (secondDiffSum / secondDiffCount) * 1.15)
    : 0.5;

  // 2. Find disjoint lateral/distal Reeb organs at bifurcation whorls OR constricted pedicel necks
  const qualifiedOrgans = [];

  function collectOrgans(nodeId) {
    const nd = nodes[nodeId];
    if (!nd) return;

    // Check if children represent a multi-organ bifurcation / whorl
    const viableChildBranches = nd.children
      .map((cid) => nodes[cid])
      .filter((ch) => ch.subtreeVertices >= minOrganVertices && ch.persistence >= minPersistence);

    if (viableChildBranches.length >= 2) {
      for (const ch of viableChildBranches) {
        // Walk down any narrow 1-child petiole neck of this branch to find its tightest attachment ring
        let bestNeck = ch;
        let cur = ch;
        while (cur.children.length === 1) {
          const next = nodes[cur.children[0]];
          if (next.subtreeVertices >= minOrganVertices && next.persistence >= minPersistence - 1) {
            if (next.isoperimetricRatio > bestNeck.isoperimetricRatio) bestNeck = next;
            cur = next;
          } else {
            break;
          }
        }
        // Check if this branch itself bifurcates further into sub-organs
        const deeperSplit = collectSubBifurcationCount(ch.id);
        if (deeperSplit >= 2 && ch.subtreeVertices > totalVertices * 0.42) {
          collectOrgans(ch.id);
        } else if (bestNeck.isoperimetricRatio >= minIsoperimetric && (bestNeck.maxSubtreeExcess || 1) <= 1.75) {
          qualifiedOrgans.push(bestNeck);
        }
      }
      return;
    }

    // Single main trunk continuation: check if it passes through a tight pedicel constriction into a clean chalice
    for (const cid of nd.children) {
      const ch = nodes[cid];
      const parentGirth = Math.max(nd.size, 6);
      const isConstrictedChalice = nd.hop >= 3
        && ch.children.length <= 1
        && ch.size <= 22
        && ch.subtreeVertices >= Math.max(30, totalVertices * 0.18)
        && ch.subtreeVertices <= totalVertices * 0.78
        && ch.persistence >= 4
        && ch.isoperimetricRatio >= 3.4
        && (ch.maxSubtreeExcess || 1) <= 1.45
        && ch.size <= parentGirth * 1.15;

      if (isConstrictedChalice && collectSubBifurcationCount(cid) < 2) {
        qualifiedOrgans.push(ch);
      } else {
        collectOrgans(cid);
      }
    }
  }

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

  collectOrgans(0);

  // Compute cyclic attachment spacing & homology across sibling organs sharing a parent or comparable whorl hop
  let whorlSymmetry = 0;
  let organHomology = 0;
  if (qualifiedOrgans.length >= 2) {
    const sizes = qualifiedOrgans.map((o) => o.subtreeVertices);
    const meanSz = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const cvSz = Math.sqrt(sizes.reduce((s, x) => s + (x - meanSz) ** 2, 0) / sizes.length) / Math.max(1, meanSz);
    const sizeBal = clamp01(1 - cvSz * 0.9);

    const pers = qualifiedOrgans.map((o) => o.persistence);
    const meanP = pers.reduce((a, b) => a + b, 0) / pers.length;
    const cvP = Math.sqrt(pers.reduce((s, x) => s + (x - meanP) ** 2, 0) / pers.length) / Math.max(1, meanP);
    const depthBal = clamp01(1 - cvP * 0.95);

    const hops = qualifiedOrgans.map((o) => o.hop);
    const meanH = hops.reduce((a, b) => a + b, 0) / hops.length;
    const hopSpread = Math.sqrt(hops.reduce((s, x) => s + (x - meanH) ** 2, 0) / hops.length);
    const whorlAlignment = clamp01(1 - hopSpread / Math.max(2.5, maxHop * 0.35));

    let colorDistSum = 0;
    let pairs = 0;
    for (let i = 0; i < qualifiedOrgans.length; i++) {
      for (let j = i + 1; j < qualifiedOrgans.length; j++) {
        const a = qualifiedOrgans[i].meanLab;
        const b = qualifiedOrgans[j].meanLab;
        colorDistSum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        pairs++;
      }
    }
    organHomology = pairs > 0 ? clamp01(1 - (colorDistSum / pairs) * 3.0) : 0.5;
    whorlSymmetry = clamp01(sizeBal * 0.38 + depthBal * 0.30 + whorlAlignment * 0.16 + organHomology * 0.16);
  } else if (qualifiedOrgans.length === 1) {
    // Solitary stalked chalice symmetry depends on circular uniformity of its contour rings
    const org = qualifiedOrgans[0];
    whorlSymmetry = clamp01(0.45 * clamp01(1.45 - (org.maxSubtreeExcess || 1)));
    organHomology = 0.5;
  }

  const organVerticesTotal = qualifiedOrgans.reduce((s, o) => s + o.subtreeVertices, 0);
  const classifiedRatio = clamp01((organVerticesTotal + stalkVertexCount) / Math.max(1, totalVertices));

  return {
    basalStalkHops,
    stalkVertexCount,
    serialNeckHop,
    bestSerialNeckProminence,
    profileSmoothness,
    maxActiveBranches,
    qualifiedOrgans,
    organVerticesTotal,
    classifiedRatio,
    whorlSymmetry,
    organHomology,
  };
}

/**
 * Strictly Coordinate-Free Mature Botanical Aesthetic Fitness Evaluator.
 *
 * Designed so random hyperbolic cabbage blobs (exponential circumference inflation |C_h| >> 5.6*h)
 * score < 0.12, while genuine multi-organ / stalked / constricted / symmetric botanical topologies
 * at mature 400-750 vertex scale score 0.50 - 0.90+.
 */
export function evaluateMeshAestheticFitness(flower, {
  targetMinVertices = 360,
  idealVertices = 540,
  maxCleanVertices = 900,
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
        lobeCount: 0,
        flareRatio: 1,
        maxHyperbolicExcess: 0,
        classifiedRatio: 0,
        basalStalkHops: 0,
        deltaEStemToCrown: 0,
        levelCounts: [1],
      },
    };
  }

  const hopArr = hg.computeRootDistanceArray();
  const edgeTable = hg.getUndirectedEdgeTable();
  const { edgePairs, edgeCount, degrees } = edgeTable;
  const maxId = hg.maxVertexId + 2;

  const oklabByVertex = new Array(maxId);
  const contextSpecies = initialContextKeys
    || new Set(flower.context.molecules.map((m) => m.chemical.getStructuralKey()));
  const totalSpecies = new Set();
  const synthesizedSpecies = new Set();
  const basalGeneCounts = new Map();
  const distalGeneCounts = new Map();

  let maxHopScan = 1;
  for (const v of hg.vertexSet) {
    if (hopArr[v] > maxHopScan) maxHopScan = hopArr[v];
  }

  const basalCut = Math.max(2, Math.floor(maxHopScan * 0.35));
  const distalCut = Math.max(3, Math.ceil(maxHopScan * 0.65));

  let deg3Count = 0;
  let regularSheetCount = 0;
  let hubCount = 0;
  let sumEnergy = 0;
  let sumTurgor = 0;
  let basalLigSum = 0, basalCnt = 0;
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
    }

    const app = cell.getAppearance();
    const lift = 1 + app.luminescence * 0.25;
    const lab = linearRgbToOklab(
      Math.min(1.2, app.r * lift),
      Math.min(1.2, app.g * lift),
      Math.min(1.2, app.b * lift),
    );
    oklabByVertex[v] = lab;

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
      basalC += lab[3];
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
      distalC += lab[3];
      distalLum += app.luminescence;
      if (cell.lastGeneIndex >= 0) {
        distalGeneCounts.set(cell.lastGeneIndex, (distalGeneCounts.get(cell.lastGeneIndex) || 0) + 1);
      }
    }
  }

  // Build exact Geodesic Contour Tree & decompose organs
  const tree = buildGeodesicContourTree(hg, hopArr, oklabByVertex);
  const decomp = decomposeContourOrgans(tree, n);
  const { maxHop, levelCounts, nodes } = tree;

  // 1. EUCLIDEAN ANTI-HYPERBOLIC-CABBAGE & 3D BALL-PACKING GATE (G_euclid)
  // Even if a cauliflower ball splits its outer hop ring into bumpy warts, packing |V| equilateral
  // triangles inside geodesic radius H has hard 3D area density kappa_ball = |V| / (2.4 * H^2 + 6).
  // Smooth stalked/branched plants have kappa_ball ~ 0.35 - 1.15; random ATCG balls hit 3.4 - 4.5!
  const ballPackingDensity = n / (2.4 * maxHop * maxHop + 6);
  let maxBandCrowding = 0;
  for (let h = 3; h <= maxHop; h++) {
    // Allow up to k_branch * cylinder girth, bounded by 3D spherical shell capacity ~ 6.8 * h + 8
    const bandCrowd = levelCounts[h] / (6.8 * h + 8);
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

  const packingOverBudget = Math.max(0, ballPackingDensity - 0.98) * 1.18
    + Math.max(0, maxBandCrowding - 1.12) * 0.78
    + Math.max(0, (maxSingleLoopSize - 60) / 36) * 0.62
    + Math.max(0, maxHyperbolicExcess - 1.22) * 0.60
    + Math.max(0, meanHyperbolicExcess - 0.88) * 0.60;
  const euclideanGate = clamp01(Math.exp(-1.55 * packingOverBudget * packingOverBudget));

  // 2. MATURITY & MANIFOLD VALENCE REGULARITY GATE (P_clean)
  let edgeDegreeJumpSum = 0;
  let pimpleHubAdjacencies = 0;
  let sameBandColorEdgeDiff = 0, sameBandEdges = 0;
  let crossBandColorEdgeDiff = 0, crossBandEdges = 0;

  for (let e = 0; e < edgeCount * 2; e += 2) {
    const u = edgePairs[e];
    const v = edgePairs[e + 1];
    if (u === 0 || v === 0) continue;
    const du = degrees[u];
    const dv = degrees[v];
    edgeDegreeJumpSum += Math.abs(du - dv);
    if ((du === 3 && dv >= 8) || (dv === 3 && du >= 8)) pimpleHubAdjacencies++;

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

  const nonRoot = Math.max(1, n - 1);
  const regularRatio = regularSheetCount / nonRoot;
  const meanEdgeDegJump = edgeCount > 0 ? edgeDegreeJumpSum / edgeCount : 0;
  const allowedDeg3 = Math.max(6, decomp.qualifiedOrgans.length * 3 + 4);
  const excessDeg3Ratio = Math.max(0, deg3Count - allowedDeg3) / nonRoot;
  const pimpleClusterRatio = pimpleHubAdjacencies / Math.max(1, edgeCount);
  const hubRatio = hubCount / nonRoot;

  const regularityScore = clamp01(
    Math.pow(clamp01((regularRatio - 0.45) / 0.48), 1.35) * 0.68
    + clamp01(1 - (meanEdgeDegJump - 0.75) * 0.52) * 0.32
    - pimpleClusterRatio * 0.85,
  );

  const maturityRamp = n < targetMinVertices
    ? Math.pow(clamp01((n - 16) / Math.max(1, targetMinVertices - 16)), 1.65)
    : n <= idealVertices
      ? 0.85 + 0.15 * clamp01((n - targetMinVertices) / Math.max(1, idealVertices - targetMinVertices))
      : n <= maxCleanVertices
        ? 1.0
        : clamp01(1 - (n - maxCleanVertices) / 350);

  // Anti-shredding penalty: 2..6 clean petals/branches are sculptural; >6 ragged fingers look chaotic
  const antiShredFactor = decomp.maxActiveBranches <= 6
    ? 1.0
    : clamp01(1 - (decomp.maxActiveBranches - 6) * 0.11);
  // Silky lamina bonus/gate: strongly favor >85% degree 5-6-7 smooth curvature sheets like Champion #10 (90.2%)
  const silkinessFactor = clamp01(0.55 + 0.45 * clamp01((regularRatio - 0.62) / 0.28));
  const antiDefectFactor = clamp01(1 - excessDeg3Ratio * 2.7 - pimpleClusterRatio * 2.1 - hubRatio * 2.6)
    * antiShredFactor
    * silkinessFactor;
  const cleanlinessGate = clamp01(maturityRamp * antiDefectFactor * euclideanGate);

  // 3. CONTOUR-TREE ARCHITECTURAL & SCULPTED ORGAN SCORE (S_arch)
  const reachIndex = maxHop / Math.sqrt(n);
  // At 540 vertices (sqrt = 23.2): Champion #10 hits maxHop=21 (reachIndex=0.905, packing=0.50)!
  const axialReachScore = clamp01((reachIndex - 0.36) / 0.54);

  const stalkScore = clamp01(
    clamp01((decomp.basalStalkHops - 1) / 8) * 0.62
    + clamp01((decomp.bestSerialNeckProminence - 1.12) / 1.25) * 0.38,
  );

  const organCount = decomp.qualifiedOrgans.length;
  const meanOrganIso = organCount > 0
    ? decomp.qualifiedOrgans.reduce((s, o) => s + o.isoperimetricRatio, 0) / organCount
    : 1.0;
  // Sweet spot is 2..6 clean distal petals/lobes/branches (or 1 sculpted long-stalked bell)
  const organMultiplicityPref = organCount === 0
    ? 0
    : organCount === 1
      ? 0.72
      : organCount <= 6
        ? 1.0
        : clamp01(1 - (organCount - 6) * 0.14);
  const organQuality = organCount === 0
    ? 0
    : clamp01((meanOrganIso - 2.0) / 4.2)
      * organMultiplicityPref
      * clamp01(0.35 + decomp.classifiedRatio * 0.95);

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
  const meanBasalLig = basalCnt > 0 ? basalLigSum / basalCnt : 0.4;
  const meanDistalLig = distalCnt > 0 ? distalLigSum / distalCnt : 0.4;
  const meanDistalCurv = distalCnt > 0 ? distalCurvSum / distalCnt : 0;
  const tissueDiffScore = clamp01(
    geneSpatialDivergence * 0.45
    + clamp01((meanBasalLig - meanDistalLig + 0.05) * 2.4) * 0.30
    + clamp01(meanDistalCurv * 1.8) * 0.25,
  );

  const architectureScore = clamp01(
    axialReachScore * 0.28
    + stalkScore * 0.24
    + organQuality * 0.26
    + decomp.profileSmoothness * 0.12
    + tissueDiffScore * 0.10,
  );

  // 4. REEB-TREE WHORL & CONTOUR SYMMETRY (S_sym — zero harmonic angle collapse!)
  // Measure how balanced contour splits are across all levels + qualified organ whorl symmetry
  let levelSplitBalanceSum = 0;
  let splitLevels = 0;
  for (let h = 2; h <= maxHop; h++) {
    const levelNodes = nodes.filter((nd) => nd.hop === h && nd.size >= 4);
    if (levelNodes.length >= 2) {
      const meanS = levelNodes.reduce((a, b) => a + b.size, 0) / levelNodes.length;
      const cv = Math.sqrt(levelNodes.reduce((s, x) => s + (x.size - meanS) ** 2, 0) / levelNodes.length) / Math.max(1, meanS);
      levelSplitBalanceSum += clamp01(1 - cv * 0.9);
      splitLevels++;
    }
  }
  const contourBranchBalance = splitLevels > 0
    ? (levelSplitBalanceSum / splitLevels) * clamp01(splitLevels / 4)
    : 0;

  const symmetryScore = organCount >= 2
    ? clamp01(decomp.whorlSymmetry * 0.72 + contourBranchBalance * 0.28)
    : clamp01(decomp.whorlSymmetry * 0.55 + contourBranchBalance * 0.35);

  const bestSymmetryOrder = organCount >= 2 ? organCount : 1;

  // 5. ORGAN-COHERENT OKLAB CHROMATICS & POLLINATOR SALIENCE (S_chroma, S_poll)
  const bMeanL = basalCnt > 0 ? basalL / basalCnt : 0.5;
  const bMeanA = basalCnt > 0 ? basalA / basalCnt : 0;
  const bMeanB = basalCnt > 0 ? basalB / basalCnt : 0;
  const bMeanC = basalCnt > 0 ? basalC / basalCnt : 0;

  // Measure distal color specifically on qualified distal organs if present, else distal hop zone
  let dMeanL = distalCnt > 0 ? distalL / distalCnt : bMeanL;
  let dMeanA = distalCnt > 0 ? distalA / distalCnt : bMeanA;
  let dMeanB = distalCnt > 0 ? distalB / distalCnt : bMeanB;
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
  const withinBandNoise = sameBandEdges > 0 ? sameBandColorEdgeDiff / sameBandEdges : 0;
  const crossBandStep = crossBandEdges > 0 ? crossBandColorEdgeDiff / crossBandEdges : 0;

  // Require true spatial zonation (contrast > noise), NOT near-uniform monochrome or random static
  const patternCoherence = clamp01(
    ((deltaEStemToCrown * 1.6 + crossBandStep * 0.8) / (withinBandNoise + 0.028)) * 0.22,
  );
  const stemToBloomContrast = clamp01((deltaEStemToCrown - 0.025) * 4.4 + Math.max(0, dMeanC - bMeanC) * 3.2);
  const chromaRichness = clamp01((dMeanC - 0.02) * 4.5 + dMeanLum * 0.9);

  const chromaticScore = clamp01(
    stemToBloomContrast * 0.45
    + patternCoherence * 0.30
    + chromaRichness * 0.25,
  );

  // Pollinator salience: surface pollen must sit on exposed distal tissue AND contrast with basal stem
  let pollinatorSignal = 0;
  let distalPollenCells = 0;
  for (const [v, cell] of flower.cells.entries()) {
    if (v === 0) continue;
    const surf = cell.surfacePollenAmount();
    if (surf <= 0.01) continue;
    const hopNorm = maxHop > 0 ? hopArr[v] / maxHop : 0;
    if (hopNorm < 0.5) continue;
    const deg = degrees[v];
    const exposure = deg <= 6 ? 1.0 : Math.max(0.15, 1 - (deg - 6) * 0.3);
    const lab = oklabByVertex[v];
    const localDeltaE = lab ? Math.hypot(lab[0] - bMeanL, lab[1] - bMeanA, lab[2] - bMeanB) : 0;
    pollinatorSignal += cell.surfacePollenAttraction() * exposure * (hopNorm ** 1.6) * (0.2 + localDeltaE * 4.2);
    distalPollenCells++;
  }
  const chemNoveltyScore = clamp01(synthesizedSpecies.size / 6);
  const pollinatorScore = clamp01(
    clamp01(pollinatorSignal * 0.45) * 0.65
    + clamp01(distalPollenCells / 12) * 0.18
    + chemNoveltyScore * 0.17,
  );

  // 6. VITALITY & REGULATORY COMPLEXITY
  const avgEnergy = sumEnergy / n;
  const avgTurgor = sumTurgor / n;
  const expressedCount = flower.expressedGenes?.size || 1;
  const ontogenyVitalityScore = clamp01(
    clamp01(avgEnergy * 1.45) * 0.34
    + clamp01(avgTurgor * 1.35) * 0.22
    + clamp01((expressedCount - 1) / 4 + geneSpatialDivergence * 0.4) * 0.24
    + chemNoveltyScore * 0.20,
  );

  const rawWeightedBeauty = (
    architectureScore * 0.32
    + symmetryScore * 0.18
    + regularityScore * 0.20
    + chromaticScore * 0.19
    + pollinatorScore * 0.11
  );

  const vitalityGate = Math.pow(Math.max(0.01, ontogenyVitalityScore), 0.45);
  const aestheticScore = clamp01(cleanlinessGate * vitalityGate * rawWeightedBeauty);

  // 3D MAP-Elites Behavioral Descriptor calibrated to mature 500-vertex contour trees
  const habitBin = reachIndex >= 0.64
    ? 3 // Tall Spire / Vine
    : organCount >= 3
      ? 2 // Multi-Branch Crown
      : decomp.bestSerialNeckProminence >= 1.38 || decomp.basalStalkHops >= 3
        ? 1 // Constricted Bloom
        : 0; // Pedicel Chalice

  const symmetryBin = organCount >= 5
    ? 3
    : organCount === 4
      ? 2
      : organCount === 3
        ? 1
        : 0;

  const crownHue = Math.atan2(dMeanB, dMeanA);
  const paletteBin = (dMeanLum >= 0.16 || (deltaEStemToCrown >= 0.18 && dMeanC >= 0.11))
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
    rawWeightedBeauty: Number(rawWeightedBeauty.toFixed(4)),
    cleanlinessGate: Number(cleanlinessGate.toFixed(4)),
    euclideanGate: Number(euclideanGate.toFixed(4)),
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
      maxSingleLoopSize,
      basalStalkHops: decomp.basalStalkHops,
      serialNeckProminence: Number(decomp.bestSerialNeckProminence.toFixed(3)),
      profileSmoothness: Number(decomp.profileSmoothness.toFixed(3)),
      maxActiveBranches: decomp.maxActiveBranches,
      classifiedRatio: Number(decomp.classifiedRatio.toFixed(3)),
      lobeCount: organCount,
      meanOrganIsoperimetric: Number(meanOrganIso.toFixed(2)),
      flareRatio: Number((crownWidth / stemWidth).toFixed(2)),
      deg3Count,
      regularRatio: Number(regularRatio.toFixed(3)),
      deltaEStemToCrown: Number(deltaEStemToCrown.toFixed(4)),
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
 * Two-stage mature ontogenetic evaluation:
 * 1. Mid-ontogeny screening checkpoint (`juvenileAge`, default 85): aborts early if the specimen
 *    is stalled (<48 cells) or already exploding into a severe hyperbolic cabbage (meanExcess > 2.25)
 *    when `earlyReject = true`.
 * 2. Full mature evaluation (`matureAge`, default 185, `maxVertices = 680`) using real `Flower`
 *    with `physicsStepsPerGrow = 1` by default so `state8[0]` light exposure matches 3D display 1:1
 *    while the fitness scorer itself remains 100% coordinate-free on the mesh graph.
 */
export function evaluateGenotypeOntogenyGraph({
  genotype,
  context,
  juvenileAge = 85,
  matureAge = 185,
  maxVertices = 680,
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
  const juvEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: 140,
    idealVertices: 240,
    maxCleanVertices: maxVertices,
    initialContextKeys: initialKeys,
  });

  // Fast anti-cabbage / anti-shred / anti-stump filter at mid-ontogeny checkpoint (~40 ms vs 260 ms!)
  if (
    earlyReject
    && (
      juvVertices < 60
      || juvEval.diagnostics.ballPackingDensity > 1.72
      || juvEval.diagnostics.maxBandCrowding > 1.65
      || juvEval.diagnostics.regularRatio < 0.68
      || juvEval.euclideanGate < 0.18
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

  const matEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: 360,
    idealVertices: 540,
    maxCleanVertices: maxVertices,
    initialContextKeys: initialKeys,
  });

  const growthGain = clamp01((matEval.diagnostics.vertexCount - juvVertices) / 160);
  const unfoldingBonus = clamp01(
    growthGain * 0.6
    + Math.max(0, matEval.architectureScore - juvEval.architectureScore * 0.5) * 0.4,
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
 * Generates regulatory-differentiated seed genotypes that separate non-dividing vascular/metabolic
 * stem regulators from apexSignal-gated meristem (`GA`) and corolla/pigment (`CT/CC/GC/GG`) genes.
 */
export function buildRegulatorySeedGenotype(rng) {
  const geneCount = rng.int(10, 18);
  const stemFraction = rng.range(0.45, 0.70);
  const stemCutoff = Math.max(3, Math.floor(geneCount * stemFraction));

  const metabolicOps = ['AA', 'AT', 'AC', 'AG', 'TA', 'TC', 'TC', 'TG', 'CA', 'CT', 'CC', 'CG'];
  const shootMeristemOps = ['AG', 'AG', 'TA', 'TC', 'TT', 'TG', 'GA', 'GA', 'CA'];
  const floralCorollaOps = ['AG', 'AC', 'TA', 'TT', 'CT', 'CC', 'GC', 'GT', 'GG'];

  const genes = [];
  for (let g = 0; g < geneCount; g++) {
    const cisOps = Array.from({ length: 6 }, () => rng.pick(OPCODE_TABLE));
    const bodyLen = rng.int(8, 16);
    let pool;
    if (g < stemCutoff) {
      // Non-dividing vascular pump & photosynthetic stem support gene
      pool = metabolicOps;
    } else if (g < geneCount - 2 || rng.chance(0.55)) {
      // Oriented vertex-split apical shoot / branch elongation gene
      pool = shootMeristemOps;
    } else {
      // Distal chromophore cyclization + petal flare + surface pollen gene
      pool = floralCorollaOps;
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
