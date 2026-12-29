import { config } from '../config.js';
import { forageWildGenotype } from '../data/babylonSeeds.js';
import { measureProtoOrganDifferentiation } from './cellDifferentiation.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
} from './contextChemistry.js';
import { clamp, clamp01, DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';
import {
  buildSettledExtrinsicPhysics,
  extractObservableFieldContext,
  snapshotCheckpointFields,
} from './observableFields.js';
import { createGraphOnlyFlower, GraphTopologyPoseProxy } from './observables.js';
import {
  buildPresetSelectionConfig,
  cloneSelectionConfig,
  CRITERION_REGISTRY,
  DEFAULT_SELECTION_CONFIG,
  evaluateCriteriaTree,
  indexEvaluatedTreeById,
  listRegisteredCriteria,
  normalizeSelectionConfig,
  randomizeSelectionConfig,
  registerSelectionCriterion,
  SELECTION_PRESET_IDS,
} from './selectionCriteriaConfig.js';
import {
  evaluateExpressionProgram,
  rescoreExpressionEvaluation,
} from './selectionExpressions.js';

export {
  buildPresetSelectionConfig,
  buildSettledExtrinsicPhysics,
  cloneSelectionConfig,
  createGraphOnlyFlower,
  CRITERION_REGISTRY,
  DEFAULT_SELECTION_CONFIG,
  evaluateCriteriaTree,
  evaluateExpressionProgram,
  extractObservableFieldContext,
  GraphTopologyPoseProxy,
  indexEvaluatedTreeById,
  listRegisteredCriteria,
  normalizeSelectionConfig,
  randomizeSelectionConfig,
  registerSelectionCriterion,
  rescoreExpressionEvaluation,
  SELECTION_PRESET_IDS,
};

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
  idealVertices = 1050,
  maxCleanVertices = 12000,
  initialContextKeys = null,
  selectionConfig = null,
  ontogenyTrace = null,
  prevFieldSnapshot = null,
  archiveSignatures = [],
  skipExpressionEval = false,
} = {}) {
  const selCfg = normalizeSelectionConfig(selectionConfig);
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
      bladeChiralityScore: 0,
      foldingScore: 0,
      venationGemScore: 0,
      ontogenySculptScore: 0,
      ontogenyVitalityScore: 0,
      architectureScore: 0,
      symmetryScore: 0,
      regularityScore: 0,
      chromaticScore: 0,
      pollinatorScore: 0,
      bestSymmetryOrder: 1,
      criteriaTree: null,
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
        gemClusterCount: 0,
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

  // Exact O(1) Hypergraph division, apoptotic collapse, and T1 edge-flip counters!
  const totalDivisions = Math.max(1, hg.maxVertexId - 3);
  const apoptoticCollapseCount = Math.max(0, (hg.maxVertexId + 1) - n);
  const t1EdgeFlipCount = Math.max(0, (hg.topologyRevision - 1) - totalDivisions - apoptoticCollapseCount);
  const apoptoticCollapseRatio = apoptoticCollapseCount / totalDivisions;
  const t1EdgeFlipRatio = t1EdgeFlipCount / totalDivisions;

  const oklabByVertex = new Array(maxId);
  const geneByVertex = new Int16Array(maxId).fill(-1);
  const bladeFaceScalar = new Float32Array(maxId);
  const vascularPotential = new Float32Array(maxId);
  const chiralPhase = new Float32Array(maxId);
  const tropByVertex = new Float32Array(maxId);
  const lumAndPollenByVertex = new Float32Array(maxId);

  const contextSpecies = initialContextKeys
    || new Set(flower.context.molecules.map((m) => m.chemical.getStructuralKey()));
  const totalSpecies = new Set();
  const synthesizedSpecies = new Set();
  const basalGeneCounts = new Map();
  const distalGeneCounts = new Map();
  const territoryStats = new Map();

  let maxHopScan = 1;
  for (const v of hg.vertexSet) {
    if (hopArr[v] > maxHopScan) maxHopScan = hopArr[v];
  }

  const basalCut = Math.max(2, Math.floor(maxHopScan * 0.33));
  const midCut = Math.max(basalCut + 1, Math.floor(maxHopScan * 0.67));

  let deg3Count = 0;
  let deg34Count = 0;
  let deg6Count = 0;
  let deg8PlusCount = 0;
  let regularSheetCount = 0;
  let hubCount = 0;
  let sqCurvDefectSum = 0;
  let sumEnergy = 0;
  let sumTurgor = 0;
  let anisotropyDevSum = 0;
  let apoptosisReadyCount = 0;
  let basalCnt = 0, midCnt = 0, distalCnt = 0;
  let midL = 0, midA = 0, midB = 0;
  let basalL = 0, basalA = 0, basalB = 0, basalC = 0;
  let distalL = 0, distalA = 0, distalB = 0, distalC = 0, distalLum = 0;
  let totalChroma = 0;

  for (const [v, cell] of flower.cells.entries()) {
    const deg = degrees[v] || hg.degree(v);
    if (v !== 0) {
      if (deg === 3) deg3Count++;
      if (deg <= 4) deg34Count++;
      else if (deg >= 5 && deg <= 7) {
        regularSheetCount++;
        if (deg === 6) deg6Count++;
      } else {
        deg8PlusCount++;
      }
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
    const curv = cell.morphogenesis.curvature;
    const aniso = cell.morphogenesis.anisotropy ?? 1.0;

    anisotropyDevSum += Math.abs(aniso - 1.0);
    if (cell.energy < 0.14 && cell.age >= 6) apoptosisReadyCount++;

    // Intrinsic adaxial/abaxial surface polarity, chiral orientation, and vascular rib potential
    bladeFaceScalar[v] = cell.epigenetic[0] * 0.55 + curv * 0.45 + (lab[0] - 0.5) * 0.30;
    chiralPhase[v] = Math.PI * (cell.epigenetic[1] + cell.epigenetic[2] * 0.55 + curv * 0.45);
    tropByVertex[v] = trop + (cell.morphogenesis.edgeScale - 1.0) * 0.5;
    vascularPotential[v] = lig * 0.42 + Math.abs(cell.polarPump) * 0.36 + cell.structuralMass * 0.22;
    lumAndPollenByVertex[v] = app.luminescence + Math.min(0.6, cell.surfacePollenAmount() * 0.35);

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
  const meanCellAnisotropyDev = anisotropyDevSum / n;
  const meanApoptosisReadyRatio = apoptosisReadyCount / nonRoot;

  // Build exact Geodesic Contour Tree & scale-invariant organ decomposition
  const tree = buildGeodesicContourTree(hg, hopArr, oklabByVertex);
  const decomp = decomposeContourOrgans(tree, n);
  const { maxHop, levelCounts, nodes, compIdByVertex } = tree;

  // 1-ring & 2-ring discrete Gaussian curvature fields k1, k2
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

  // Packing & macro-lamina breadth features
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

  const midLo = Math.max(1, Math.floor(maxHop * 0.22));
  const midHi = Math.max(midLo + 1, Math.ceil(maxHop * 0.78));
  let midGirthSum = 0, midGirthCnt = 0;
  for (let h = midLo; h <= midHi && h <= maxHop; h++) {
    midGirthSum += levelCounts[h];
    midGirthCnt++;
  }
  const meanBodyGirthNorm = (midGirthCnt > 0 ? midGirthSum / midGirthCnt : 1) / scaleS;
  const peakGirthNorm = Math.max(...levelCounts) / scaleS;

  // Dual-Surface Adaxial/Abaxial Ribbon Polarity per contour ring (size >= 8)
  const bladeFaceSign = new Int8Array(maxId);
  let creasedRingCount = 0;
  let eligibleRibbonRings = 0;
  let faceContrastSum = 0;
  for (let i = 1; i < nodes.length; i++) {
    const nd = nodes[i];
    if (nd.size < 8) continue;
    eligibleRibbonRings++;
    let sMean = 0;
    let marginPeaks = 0;
    for (let k = 0; k < nd.vertices.length; k++) {
      const v = nd.vertices[k];
      sMean += bladeFaceScalar[v];
      if (Math.abs(k1[v]) >= 0.16) marginPeaks++;
    }
    sMean /= nd.vertices.length;
    if (marginPeaks >= 2) creasedRingCount++;

    let posL = 0, posA = 0, posB = 0, posN = 0;
    let negL = 0, negA = 0, negB = 0, negN = 0;
    for (let k = 0; k < nd.vertices.length; k++) {
      const v = nd.vertices[k];
      const lab = oklabByVertex[v];
      if (bladeFaceScalar[v] >= sMean) {
        bladeFaceSign[v] = 1;
        if (lab) { posL += lab[0]; posA += lab[1]; posB += lab[2]; posN++; }
      } else {
        bladeFaceSign[v] = -1;
        if (lab) { negL += lab[0]; negA += lab[1]; negB += lab[2]; negN++; }
      }
    }
    if (posN > 0 && negN > 0) {
      faceContrastSum += Math.hypot(posL / posN - negL / negN, posA / posN - negA / negN, posB / posN - negB / negN)
        + Math.abs(sMean) * 0.12;
    }
  }
  const bladeFaceContrast = eligibleRibbonRings > 0 ? faceContrastSum / eligibleRibbonRings : 0;
  const bladeMarginCreaseRatio = eligibleRibbonRings > 0 ? creasedRingCount / eligibleRibbonRings : 0;

  // Helical / Chiral Cleavage Torsion along geodesic hop rings
  const ringCos = new Float64Array(maxHop + 1);
  const ringSin = new Float64Array(maxHop + 1);
  const ringTropSum = new Float64Array(maxHop + 1);
  const ringTropSq = new Float64Array(maxHop + 1);
  for (const v of hg.vertexSet) {
    if (v === 0) continue;
    const h = hopArr[v];
    if (h < 1 || h > maxHop) continue;
    const w = 1 + Math.abs(tropByVertex[v]);
    ringCos[h] += Math.cos(chiralPhase[v]) * w;
    ringSin[h] += Math.sin(chiralPhase[v]) * w;
    ringTropSum[h] += tropByVertex[v];
    ringTropSq[h] += tropByVertex[v] * tropByVertex[v];
  }
  let signedTwistSum = 0;
  let absTwistSum = 0;
  let prevPhi = null;
  let lateralDipoleSum = 0, lateralDipoleRings = 0;
  for (let h = 1; h <= maxHop; h++) {
    const cnt = levelCounts[h];
    if (cnt < 4) continue;
    const meanT = ringTropSum[h] / cnt;
    const varT = Math.max(0, ringTropSq[h] / cnt - meanT * meanT);
    lateralDipoleSum += Math.sqrt(varT);
    lateralDipoleRings++;
    if (Math.hypot(ringCos[h], ringSin[h]) > 1e-4) {
      const phi = Math.atan2(ringSin[h], ringCos[h]);
      if (prevPhi !== null) {
        const dPhi = Math.atan2(Math.sin(phi - prevPhi), Math.cos(phi - prevPhi));
        signedTwistSum += dPhi;
        absTwistSum += Math.abs(dPhi);
      }
      prevPhi = phi;
    }
  }
  const cumulativeHelicalTwist = Math.abs(signedTwistSum);
  const chiralConsistency = Math.abs(signedTwistSum) / (absTwistSum + 0.14);
  const ringLateralDipole = lateralDipoleRings > 0 ? lateralDipoleSum / lateralDipoleRings : 0;

  // Edge pass: degree smoothness, territory assortativity, dual-face ring contiguity, k2 smoothness
  let edgeDegreeJumpSum = 0;
  let pimpleHubAdjacencies = 0;
  let steepValenceEdges = 0;
  let adjacentOutlierEdges = 0;
  let sameBandColorEdgeDiff = 0, sameBandEdges = 0;
  let crossBandColorEdgeDiff = 0, crossBandEdges = 0;
  let sameGeneEdges = 0, geneTrackedEdges = 0;
  let withinTerritoryColorDiff = 0, withinTerritoryEdges = 0;
  let crossTerritoryColorDiff = 0, crossTerritoryEdges = 0;
  let sameBladeFaceEdges = 0, totalBladeRingEdges = 0;
  let k2EdgeGradSum = 0, k2Edges = 0;

  for (let e = 0; e < edgeCount * 2; e += 2) {
    const u = edgePairs[e];
    const v = edgePairs[e + 1];
    if (u === 0 || v === 0) continue;
    const du = degrees[u];
    const dv = degrees[v];
    const jump = Math.abs(du - dv);
    edgeDegreeJumpSum += jump;
    if (jump >= 3) steepValenceEdges++;
    if ((du <= 4 && dv <= 4) || (du >= 8 && dv >= 8)) adjacentOutlierEdges++;
    if ((du <= 3 && dv >= 8) || (dv <= 3 && du >= 8)) pimpleHubAdjacencies++;

    k2EdgeGradSum += Math.abs(k2[u] - k2[v]);
    k2Edges++;

    const gu = geneByVertex[u];
    const gv = geneByVertex[v];
    if (gu >= 0 && gv >= 0) {
      geneTrackedEdges++;
      if (gu === gv) sameGeneEdges++;
    }

    if (hopArr[u] === hopArr[v] && compIdByVertex[u] === compIdByVertex[v]) {
      const su = bladeFaceSign[u];
      const sv = bladeFaceSign[v];
      if (su !== 0 && sv !== 0) {
        totalBladeRingEdges++;
        if (su === sv) sameBladeFaceEdges++;
      }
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

  const bladeDipoleAssortativity = totalBladeRingEdges > 0
    ? clamp01((sameBladeFaceEdges / totalBladeRingEdges - 0.50) / 0.44)
    : 0;

  // 1D Geodesic Vascular Venation Ribs: high transverse contrast across ring, smooth continuity along hop
  const isVeinVertex = new Uint8Array(maxId);
  let veinCellCount = 0;
  let veinAnisoSum = 0;
  for (const v of hg.vertexSet) {
    const h = hopArr[v];
    if (h < 2 || h >= maxHop) continue;
    const rv = vascularPotential[v];
    const lv = oklabByVertex[v];
    if (!lv) continue;

    let transDiffSum = 0, transCnt = 0;
    let bestBasalDiff = Infinity;
    let bestApicalDiff = Infinity;

    for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
      const u = adjTargets[m];
      if (u === 0) continue;
      const lu = oklabByVertex[u];
      if (!lu) continue;
      const diff = Math.abs(rv - vascularPotential[u])
        + 0.65 * Math.hypot(lv[0] - lu[0], lv[1] - lu[1], lv[2] - lu[2]);
      const dh = hopArr[u] - h;
      if (dh === 0) {
        transDiffSum += diff;
        transCnt++;
      } else if (dh === -1 && diff < bestBasalDiff) {
        bestBasalDiff = diff;
      } else if (dh === 1 && diff < bestApicalDiff) {
        bestApicalDiff = diff;
      }
    }

    if (transCnt > 0 && bestBasalDiff < Infinity && bestApicalDiff < Infinity) {
      const transMean = transDiffSum / transCnt;
      const longMean = 0.5 * (bestBasalDiff + bestApicalDiff);
      const ratio = transMean / (longMean + 0.012);
      if (transMean >= 0.026 && ratio >= 1.42) {
        isVeinVertex[v] = 1;
        veinCellCount++;
        veinAnisoSum += ratio;
      }
    }
  }
  let connectedVeinCount = 0;
  if (veinCellCount > 0) {
    for (const v of hg.vertexSet) {
      if (!isVeinVertex[v]) continue;
      const h = hopArr[v];
      for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
        const u = adjTargets[m];
        if (isVeinVertex[u] && Math.abs(hopArr[u] - h) === 1) {
          connectedVeinCount++;
          break;
        }
      }
    }
  }
  const veinCellFraction = veinCellCount / nonRoot;
  const veinAnisotropyRatio = veinCellCount > 0 ? veinAnisoSum / veinCellCount : 1.0;
  const veinLongitudinalContinuity = veinCellCount > 0 ? connectedVeinCount / veinCellCount : 0;

  // Territories & Biomechanic Counterpoise
  let geneRatedCells = 0;
  for (const ts of territoryStats.values()) geneRatedCells += ts.count;
  let shannonH = 0;
  let simpsonSum = 0;
  const majorTerritories = [];
  const territoryLabByGene = new Map();
  if (geneRatedCells > 0) {
    for (const [gIdx, ts] of territoryStats.entries()) {
      const p = ts.count / geneRatedCells;
      if (p > 0) {
        shannonH -= p * Math.log(p);
        simpsonSum += p * p;
      }
      const meanLab = [ts.sumL / ts.count, ts.sumA / ts.count, ts.sumB / ts.count];
      territoryLabByGene.set(gIdx, meanLab);
      if (ts.count >= Math.max(6, n * 0.035)) {
        majorTerritories.push({
          gIdx,
          count: ts.count,
          trop: ts.sumTrop / ts.count,
          lig: ts.sumLig / ts.count,
          turg: ts.sumTurg / ts.count,
          lab: meanLab,
        });
      }
    }
  }
  const effectiveTerritories = geneRatedCells > 0 ? Math.exp(shannonH) : 1.0;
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
  const archAndDrapeBonus = (majorTerritories.length >= 2 && maxTerrTrop > 0.08 && minTerrTrop < 0.05)
    ? clamp01((maxTerrTrop - minTerrTrop) * 1.4)
    : 0;

  // Coherent Focal "Gem Nodes" & Nectar-Guide Ocelli (2..maxGemSize connected high-contrast clusters)
  const bMeanL = basalCnt > 0 ? basalL / basalCnt : 0.5;
  const bMeanA = basalCnt > 0 ? basalA / basalCnt : 0;
  const bMeanB = basalCnt > 0 ? basalB / basalCnt : 0;
  const bMeanC = basalCnt > 0 ? basalC / basalCnt : 0;

  const isGemCandidate = new Uint8Array(maxId);
  const gemHostContrast = new Float32Array(maxId);
  for (const v of hg.vertexSet) {
    if (v === 0) continue;
    const lv = oklabByVertex[v];
    if (!lv) continue;
    const hostLab = territoryLabByGene.get(geneByVertex[v]) || [bMeanL, bMeanA, bMeanB];
    const dHost = Math.hypot(lv[0] - hostLab[0], lv[1] - hostLab[1], lv[2] - hostLab[2]);
    // Also detect compact ruby/gold minor-gene gem islands contrasting against neighbor ring
    let nbrDE = 0, nbrCnt = 0;
    for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
      const u = adjTargets[m];
      const lu = oklabByVertex[u];
      if (lu && geneByVertex[u] !== geneByVertex[v]) {
        nbrDE += Math.hypot(lv[0] - lu[0], lv[1] - lu[1], lv[2] - lu[2]);
        nbrCnt++;
      }
    }
    const boundaryDE = nbrCnt > 0 ? nbrDE / nbrCnt : 0;
    const accent = Math.max(dHost, boundaryDE * 0.92, lumAndPollenByVertex[v] * 0.85);
    if (accent >= 0.145 && lv[3] >= 0.065) {
      isGemCandidate[v] = 1;
      gemHostContrast[v] = accent;
    }
  }

  const gemVisited = new Uint8Array(maxId);
  const maxGemSize = Math.max(18, Math.floor(n * 0.042));
  let gemClusterCount = 0;
  let isolatedSingleSpeckles = 0;
  let gemContrastSum = 0;
  let gemCoherenceSum = 0;
  const bfs = [];
  for (const seedV of hg.vertexSet) {
    if (!isGemCandidate[seedV] || gemVisited[seedV]) continue;
    bfs.length = 0;
    bfs.push(seedV);
    gemVisited[seedV] = 1;
    let head = 0;
    let cL = 0, cA = 0, cB = 0, cContrast = 0;
    while (head < bfs.length) {
      const cur = bfs[head++];
      const lc = oklabByVertex[cur];
      cL += lc[0]; cA += lc[1]; cB += lc[2];
      cContrast += gemHostContrast[cur];
      for (let m = adjOffsets[cur]; m < adjOffsets[cur + 1]; m++) {
        const nb = adjTargets[m];
        if (isGemCandidate[nb] && !gemVisited[nb]) {
          gemVisited[nb] = 1;
          bfs.push(nb);
        }
      }
    }
    const sz = bfs.length;
    if (sz === 1) {
      isolatedSingleSpeckles++;
    } else if (sz >= 2 && sz <= maxGemSize) {
      const mL = cL / sz, mA = cA / sz, mB = cB / sz;
      let varSum = 0;
      for (let k = 0; k < sz; k++) {
        const lk = oklabByVertex[bfs[k]];
        varSum += Math.hypot(lk[0] - mL, lk[1] - mA, lk[2] - mB);
      }
      const internalSpread = varSum / sz;
      if (internalSpread <= 0.11) {
        gemClusterCount++;
        gemContrastSum += cContrast / sz;
        gemCoherenceSum += clamp01(1 - internalSpread * 7.5);
      }
    }
  }
  const meanGemContrast = gemClusterCount > 0 ? gemContrastSum / gemClusterCount : 0;
  const gemCoherence = gemClusterCount > 0 ? gemCoherenceSum / gemClusterCount : 0;
  const isolatedSingleSpeckleRatio = isolatedSingleSpeckles / nonRoot;

  // Remaining shared geometric, symmetry, and chromatic features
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

  const reachIndex = maxHop / scaleS;
  const axialProportionScore = reachIndex < 0.42
    ? clamp01((reachIndex - 0.24) / 0.18) * 0.72
    : reachIndex <= 1.25
      ? 0.72 + 0.28 * clamp01(1 - Math.abs(reachIndex - 0.76) / 0.48)
      : clamp01(1 - (reachIndex - 1.25) * 0.65);

  const organCount = decomp.qualifiedOrgans.length;
  const meanOrganIso = organCount > 0
    ? decomp.qualifiedOrgans.reduce((s, o) => s + o.isoperimetricRatio, 0) / organCount
    : 1.0;

  const rmsK2 = Math.sqrt(k2SqSum / nonRoot);
  const rmsRawK = Math.sqrt(Math.max(1e-6, meanSqCurvDefect));
  const macroCurvatureRetention = clamp01((rmsK2 / (rmsRawK * 0.36 + 0.06)) * 0.72);
  const domeFrac = domeCount / nonRoot;
  const saddleFrac = saddleCount / nonRoot;
  const saddleDomeBalance = clamp01(Math.sqrt(domeFrac * saddleFrac) / 0.19);
  const curvatureFieldSmooth = k2Edges > 0 ? clamp01(1 - (k2EdgeGradSum / k2Edges) * 3.8) : 0.5;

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

  const bestSymmetryOrder = organCount >= 2 ? organCount : 1;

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
  const chemNoveltyScore = clamp01(synthesizedSpecies.size / 10);
  const pollinatorScoreRaw = clamp01(
    clamp01(pollinatorSignal * 0.42) * 0.62
    + clamp01(distalPollenCells / 14) * 0.18
    + chemNoveltyScore * 0.20,
  );

  const avgEnergy = sumEnergy / n;
  const avgTurgor = sumTurgor / n;
  const expressedCount = flower.expressedGenes?.size || 1;
  const territoryDiversitySimple = clamp01((effectiveTerritories - 1.25) / 2.15);
  const ontogenyVitalityRaw = clamp01(
    clamp01(avgEnergy * 1.45) * 0.32
    + clamp01(avgTurgor * 1.35) * 0.20
    + clamp01((expressedCount - 1) / 5 + territoryDiversitySimple * 0.35) * 0.26
    + chemNoveltyScore * 0.22,
  );

  const deg6Ratio = deg6Count / nonRoot;
  const deg34Ratio = deg34Count / nonRoot;
  const deg8PlusRatio = deg8PlusCount / nonRoot;
  const steepValenceEdgeRatio = steepValenceEdges / Math.max(1, edgeCount);
  const adjacentOutlierEdgeRatio = adjacentOutlierEdges / Math.max(1, edgeCount);
  const useExpressionProgram = Boolean(selCfg.expressionProgram && !skipExpressionEval);
  const protoDiff = measureProtoOrganDifferentiation(flower, {
    includeAssignments: useExpressionProgram,
  });

  // Assemble complete coordinate-free feature bag for the declarative Nested Criteria Tree!
  const featureBag = {
    vertexCount: n,
    hypergraphMaxVertices: hg.maxVertices || 0,
    targetMinVertices,
    idealVertices,
    maxCleanVertices,
    maxHop,
    reachIndex,
    axialProportionScore,
    ballPackingDensity,
    maxBandCrowding,
    maxLoopNorm,
    meanSqCurvDefect,
    regularRatio,
    deg6Ratio,
    deg34Ratio,
    deg8PlusRatio,
    meanEdgeDegJump,
    steepValenceEdgeRatio,
    adjacentOutlierEdgeRatio,
    excessDeg3Ratio,
    pimpleClusterRatio,
    hubRatio,
    maxActiveBranches: decomp.maxActiveBranches,
    meanBodyGirthNorm,
    peakGirthNorm,
    protoOrganScore: protoDiff.protoOrganScore,
    protoOrganCount: protoDiff.protoOrganCount,
    distinctCellTypes: protoDiff.distinctTypes,
    protoOrganCoherence: protoDiff.spatialCoherence,
    protoOrganCoverage: protoDiff.macroDomainCoverage,
    protoOrganBalance: protoDiff.balanceEntropy,
    protoOrganContrast: protoDiff.meanContrast,
    effectiveTerritories,
    territoryAssortativity,
    geneSpatialDivergence,
    tropSpan,
    ligSpan,
    archAndDrapeBonus,
    bladeDipoleAssortativity,
    bladeFaceContrast,
    bladeMarginCreaseRatio,
    meanCellAnisotropyDev,
    cumulativeHelicalTwist,
    chiralConsistency,
    ringLateralDipole,
    basalStalkHops: decomp.basalStalkHops,
    chamberCount: decomp.chamberCount,
    hierarchyDepth: decomp.hierarchyDepth,
    serialNeckProminence: decomp.bestSerialNeckProminence,
    meanBladeFlare: decomp.meanBladeFlare,
    profileSmoothness: decomp.profileSmoothness,
    classifiedRatio: decomp.classifiedRatio,
    lobeCount: organCount,
    meanOrganIsoperimetric: meanOrganIso,
    whorlSymmetry: decomp.whorlSymmetry,
    contourBranchBalance,
    saddleDomeBalance,
    macroCurvatureRetention,
    curvatureFieldSmooth,
    veinCellFraction,
    veinAnisotropyRatio,
    veinLongitudinalContinuity,
    gemClusterCount,
    meanGemContrast,
    gemCoherence,
    isolatedSingleSpeckleRatio,
    distalLuminescence: dMeanLum,
    multiZoneContrast,
    territoryColorCoherence,
    chromaRichness,
    pollinatorScoreRaw,
    apoptoticCollapseRatio,
    t1EdgeFlipRatio,
    meanApoptosisReadyRatio,
    avgEnergy,
    synthesizedMolecules: synthesizedSpecies.size,
    ontogenyVitalityRaw,
    ontogenyTrace,
  };

  // Evaluate the nested, expandable selection configuration tree!
  const evaluatedTree = evaluateCriteriaTree(selCfg.criteriaTree, featureBag);
  const byId = indexEvaluatedTreeById(evaluatedTree);

  const scoreOf = (id, fallback = 0) => (byId.has(id) ? byId.get(id).score : fallback);

  const euclideanGate = scoreOf('foundation.euclidean_anti_cabbage', 1);
  const silkGate = scoreOf('foundation.manifold_silkiness', regularityScore);
  const breadthGate = scoreOf('foundation.macro_lamina_breadth', 0.8);
  const cleanlinessGate = clamp01(euclideanGate * silkGate);
  const macroTissueScore = scoreOf('group_foundation_gate', clamp01(cleanlinessGate * breadthGate));
  const territoryScore = scoreOf('group_territories_and_blades', scoreOf('sub_anatomical_territories', 0.5));
  const bladeChiralityScore = scoreOf('sub_blades_and_chirality', 0.5);
  const architectureScore = scoreOf('group_chamber_organ_tree', 0.5);
  const foldingScore = scoreOf('patterning.gaussian_folding', 0.5);
  const venationGemScore = scoreOf('sub_venation_gems_chroma', 0.5);
  const ontogenySculptScore = scoreOf('group_ontogeny_and_sculpting', 0.5);
  const symmetryScore = scoreOf('patterning.motif_symmetry', decomp.whorlSymmetry);
  const chromaticScore = scoreOf('patterning.multi_zone_chromatics', multiZoneContrast);
  const pollinatorScore = scoreOf('patterning.pollinator_salience', pollinatorScoreRaw);
  const ontogenyVitalityScore = scoreOf('ontogeny.vitality_and_metabolism', ontogenyVitalityRaw);
  let aestheticScore = evaluatedTree.score;
  let expressionEvaluation = null;
  let phenotypeSignature = null;

  if (useExpressionProgram) {
    const fieldCtx = buildFlowerObservableFieldContext(flower, {
      needsExtrinsic: Boolean(selCfg.expressionProgram.needsExtrinsic),
      initialContextKeys: contextSpecies,
      prevFieldSnapshot,
      contourTree: tree,
      organDecomp: decomp,
      protoDiff,
    });
    expressionEvaluation = evaluateExpressionProgram(selCfg.expressionProgram, fieldCtx, {
      archiveSignatures,
    });
    aestheticScore = expressionEvaluation.score;
    phenotypeSignature = expressionEvaluation.signatureVector;
  }

  // Configurable MAP-Elites Behavioral Descriptor
  const ht = selCfg.mapElites?.habitThresholds || {};
  const habitBin = ballPackingDensity >= (ht.voluminousPackingMin ?? 0.88)
    ? 0 // Voluminous Hood / Pitcher
    : reachIndex >= (ht.spireReachMin ?? 0.80)
      ? 3 // Arching Spire / Cascade
      : organCount >= (ht.corollaMinOrgans ?? 3)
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
  const paletteBin = (dMeanLum >= 0.16 || (Math.max(deltaEStemToCrown, interTerritoryDeltaE) >= 0.22 && dMeanC >= 0.135))
    ? 3
    : dMeanC < 0.068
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
    rawWeightedBeauty: Number(aestheticScore.toFixed(4)),
    cleanlinessGate: Number(cleanlinessGate.toFixed(4)),
    euclideanGate: Number(euclideanGate.toFixed(4)),
    macroTissueScore: Number(macroTissueScore.toFixed(4)),
    territoryScore: Number(territoryScore.toFixed(4)),
    bladeChiralityScore: Number(bladeChiralityScore.toFixed(4)),
    foldingScore: Number(foldingScore.toFixed(4)),
    venationGemScore: Number(venationGemScore.toFixed(4)),
    ontogenySculptScore: Number(ontogenySculptScore.toFixed(4)),
    ontogenyVitalityScore: Number(ontogenyVitalityScore.toFixed(4)),
    architectureScore: Number(architectureScore.toFixed(4)),
    symmetryScore: Number(symmetryScore.toFixed(4)),
    regularityScore: Number(regularityScore.toFixed(4)),
    chromaticScore: Number(chromaticScore.toFixed(4)),
    pollinatorScore: Number(pollinatorScore.toFixed(4)),
    bestSymmetryOrder,
    criteriaTree: evaluatedTree,
    expressionEvaluation,
    phenotypeSignature,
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
      deg6Ratio: Number(deg6Ratio.toFixed(3)),
      regularRatio: Number(regularRatio.toFixed(3)),
      meanEdgeDegJump: Number(meanEdgeDegJump.toFixed(3)),
      protoOrganScore: protoDiff.protoOrganScore,
      protoOrganCount: protoDiff.protoOrganCount,
      distinctCellTypes: protoDiff.distinctTypes,
      protoOrganCoherence: protoDiff.spatialCoherence,
      protoOrganCoverage: protoDiff.macroDomainCoverage,
      protoOrganContrast: protoDiff.meanContrast,
      effectiveTerritories: Number(effectiveTerritories.toFixed(2)),
      territoryAssortativity: Number(territoryAssortativity.toFixed(3)),
      biomechanicCounterpoise: Number(clamp01(tropSpan / 0.52).toFixed(3)),
      bladeDipoleAssortativity: Number(bladeDipoleAssortativity.toFixed(3)),
      cumulativeHelicalTwist: Number(cumulativeHelicalTwist.toFixed(2)),
      chiralConsistency: Number(chiralConsistency.toFixed(3)),
      veinCellFraction: Number(veinCellFraction.toFixed(3)),
      veinAnisotropyRatio: Number(veinAnisotropyRatio.toFixed(2)),
      gemClusterCount,
      meanGemContrast: Number(meanGemContrast.toFixed(3)),
      apoptoticCollapseCount,
      t1EdgeFlipCount,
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
 * Canonical observable field context builder shared between mature ontogeny
 * fitness evaluation (`evaluateMeshAestheticFitness`) and Spearman rank-disagreement
 * probe screening (`growProbeObservableFieldContext`), guaranteeing identical
 * Reeb contour-tree branch decomposition, 11D proto-organ assignments,
 * developmental checkpoint temporal deltas, and 3D extrinsic curvature.
 */
export function buildFlowerObservableFieldContext(flower, {
  needsExtrinsic = false,
  initialContextKeys = null,
  prevFieldSnapshot = null,
  contourTree = null,
  organDecomp = null,
  protoDiff = null,
} = {}) {
  const hg = flower.hypergraph;
  const contextSpecies = initialContextKeys
    || new Set(flower.context.molecules.map((m) => m.chemical.getStructuralKey()));

  let tree = contourTree;
  let decomp = organDecomp;
  if (!tree || !decomp) {
    const hopArr = hg.computeRootDistanceArray();
    const oklabByVertex = new Array(hg.maxVertexId + 2);
    for (const [v, cell] of flower.cells.entries()) {
      const app = cell.getAppearance();
      const lift = 1 + app.luminescence * 0.25;
      oklabByVertex[v] = linearRgbToOklab(
        Math.min(1.2, app.r * lift),
        Math.min(1.2, app.g * lift),
        Math.min(1.2, app.b * lift),
      );
    }
    tree = buildGeodesicContourTree(hg, hopArr, oklabByVertex);
    decomp = decomposeContourOrgans(tree, hg.vertexCount);
  }

  const pd = (protoDiff && protoDiff.assignments)
    ? protoDiff
    : measureProtoOrganDifferentiation(flower, { includeAssignments: true });

  return extractObservableFieldContext(flower, {
    needsExtrinsic,
    initialContextKeys: contextSpecies,
    prevSnapshot: prevFieldSnapshot,
    contourTree: tree,
    organDecomp: decomp,
    protoAssignments: pd.assignments || null,
  });
}

/**
 * Grows a probe specimen across juvenile -> mature stages using the exact same
 * two-checkpoint snapshot + contour-tree + proto-organ + 3D extrinsic pipeline
 * as `evaluateGenotypeOntogenyGraph`, so Spearman probe screening evaluates
 * every topology and temporal-delta operator faithfully.
 */
export function growProbeObservableFieldContext({
  genotype,
  context,
  juvenileAge = 60,
  matureAge = 200,
  maxVertices = 900,
  terraceLight = 0.9,
  terraceMoisture = 0.9,
  maxRewritesPerTick = 3,
  needsExtrinsic = true,
} = {}) {
  const normContext = normalizeContext(context);
  const initialKeys = new Set(normContext.molecules.map((m) => m.chemical.getStructuralKey()));
  const flower = createGraphOnlyFlower({
    genotype,
    context: normContext,
    maxVertices,
  });

  const firstAge = Math.max(12, Math.min(juvenileAge, matureAge - 8));
  advanceFlowerSubstepped(flower, firstAge, {
    terraceLight,
    terraceMoisture,
    maxRewritesPerTick,
    physicsStepsPerGrow: 0,
  });
  if (flower.hypergraph.vertexCount < 16) return null;

  const earlySnapshot = snapshotCheckpointFields(flower, initialKeys);
  const rem = Math.max(1, matureAge - flower.age);
  advanceFlowerSubstepped(flower, rem, {
    terraceLight,
    terraceMoisture,
    maxRewritesPerTick,
    physicsStepsPerGrow: 0,
  });
  if (flower.hypergraph.vertexCount < 24 || !flower.hypergraph.validateManifold().valid) {
    return null;
  }

  return buildFlowerObservableFieldContext(flower, {
    needsExtrinsic,
    initialContextKeys: initialKeys,
    prevFieldSnapshot: earlySnapshot,
  });
}

export function advanceFlowerSubstepped(flower, deltaSteps, {
  terraceLight = 0.9,
  terraceMoisture = 0.9,
  maxRewritesPerTick = 3,
  physicsStepsPerGrow = 1,
  substepAbove = 520,
  substepInterval = 4,
}) {
  if (deltaSteps <= 0) return;
  if (physicsStepsPerGrow <= 0) {
    flower.grow(deltaSteps, {
      terraceLight,
      terraceMoisture,
      physicsStepsPerGrow: 0,
      maxRewritesPerTick,
    });
    return;
  }

  let remaining = deltaSteps;
  while (remaining > 0) {
    if (flower.hypergraph.vertexCount < substepAbove || substepInterval <= 1) {
      const chunk = Math.min(remaining, 24);
      flower.grow(chunk, {
        terraceLight,
        terraceMoisture,
        physicsStepsPerGrow,
        maxRewritesPerTick,
      });
      remaining -= chunk;
    } else {
      const skip = Math.min(remaining - 1, substepInterval - 1);
      if (skip > 0) {
        flower.grow(skip, {
          terraceLight,
          terraceMoisture,
          physicsStepsPerGrow: 0,
          maxRewritesPerTick,
        });
        remaining -= skip;
      }
      flower.grow(1, {
        terraceLight,
        terraceMoisture,
        physicsStepsPerGrow,
        maxRewritesPerTick,
      });
      remaining -= 1;
    }
  }
  if (typeof flower.physics?.step === 'function') {
    flower.physics.step(2, { lightDirectionY: terraceLight });
  }
}

/**
 * Multi-Stage Climax Ontogenetic Evaluation Driven by `selectionConfig.ontogeny`:
 * - Evaluates up to 4 developmental checkpoints (e.g. Ages [130, 300, 460, 620], `maxVertices = 2250`).
 * - Sub-steps 3D XPBD relaxation above `520` vertices (~3.4x faster while maintaining canopy light parity).
 * - Measures multi-phase metamorphosis (chamber/tier multiplication + late chromophore bloom)
 *   and determinate meristem self-arrest before evaluating the full Nested Criteria Tree.
 */
export function evaluateGenotypeOntogenyGraph({
  genotype,
  context,
  selectionConfig = null,
  juvenileAge = null,
  matureAge = null,
  checkpoints = null,
  maxVertices = null,
  terraceLight = null,
  terraceMoisture = null,
  maxRewritesPerTick = null,
  physicsStepsPerGrow = null,
  earlyReject = false,
  archiveSignatures = [],
} = {}) {
  const selCfg = normalizeSelectionConfig(selectionConfig);
  const ont = selCfg.ontogeny;

  let ages;
  if (Array.isArray(checkpoints) && checkpoints.length >= 2) {
    ages = [...checkpoints].sort((a, b) => a - b);
  } else if (matureAge !== null) {
    const j = juvenileAge ?? Math.max(20, Math.round(matureAge * 0.32));
    if (matureAge >= 460) {
      const m1 = Math.round(j + (matureAge - j) * 0.36);
      const m2 = Math.round(j + (matureAge - j) * 0.70);
      ages = [j, m1, m2, matureAge];
    } else {
      ages = [Math.min(j, matureAge - 10), matureAge];
    }
  } else {
    ages = [...(ont.checkpoints || [130, 300, 460, 620])].sort((a, b) => a - b);
  }

  const effMaxVertices = maxVertices ?? ont.maxVertices ?? 2250;
  const effLight = terraceLight ?? ont.terraceLight ?? 0.9;
  const effMoisture = terraceMoisture ?? ont.terraceMoisture ?? 0.9;
  const effMaxRewrites = maxRewritesPerTick ?? ont.maxRewritesPerTick ?? 3;
  const effPhysSteps = physicsStepsPerGrow ?? ont.physicsStepsPerGrow ?? 1;
  const substepAbove = ont.physicsSubstepAboveVertices ?? 520;
  const substepInterval = ont.physicsSubstepInterval ?? 4;

  const normContext = normalizeContext(context);
  const initialKeys = new Set(normContext.molecules.map((m) => m.chemical.getStructuralKey()));
  const flower = effPhysSteps > 0
    ? new Flower({ genotype, context: normContext, maxVertices: effMaxVertices })
    : createGraphOnlyFlower({ genotype, context: normContext, maxVertices: effMaxVertices });

  // Checkpoint 0: Juvenile anti-cabbage / anti-stump filter
  const firstAge = Math.max(12, ages[0]);
  advanceFlowerSubstepped(flower, firstAge, {
    terraceLight: effLight,
    terraceMoisture: effMoisture,
    maxRewritesPerTick: effMaxRewrites,
    physicsStepsPerGrow: effPhysSteps,
    substepAbove,
    substepInterval,
  });

  const juvVertices = flower.hypergraph.vertexCount;
  const juvTargetMin = Math.max(70, Math.round(firstAge * 1.25));
  const juvEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: juvTargetMin,
    idealVertices: Math.round(juvTargetMin * 1.8),
    maxCleanVertices: Math.max(12000, effMaxVertices),
    initialContextKeys: initialKeys,
    selectionConfig: selCfg,
    skipExpressionEval: true,
  });

  const er = ont.earlyReject || {};
  const rejectMode = er.mode || (selCfg.expressionProgram ? 'survival-only' : 'legacy-aesthetic');
  const rejectedJuvenile = earlyReject && (
    rejectMode === 'survival-only'
      ? (
        !juvEval.validManifold
        || juvVertices < (er.minVertices ?? 28)
        || (er.maxPhysicalCollapsePacking !== null
          && juvEval.diagnostics.ballPackingDensity > (er.maxPhysicalCollapsePacking ?? 3.6))
      )
      : (
        juvVertices < (er.minVertices ?? Math.max(60, Math.round(firstAge * 0.72)))
        || juvEval.diagnostics.ballPackingDensity > (er.maxPacking ?? 2.25)
        || juvEval.diagnostics.meanSqCurvDefect > (er.maxCurvDefect ?? 1.88)
        || juvEval.diagnostics.regularRatio < (er.minRegularRatio ?? 0.71)
        || juvEval.euclideanGate < (er.minEuclideanGate ?? 0.12)
      )
  );
  if (rejectedJuvenile) {
    return {
      earlyRejected: true,
      flower,
      score: Number((juvEval.aestheticScore * 0.42).toFixed(4)),
      unfoldingBonus: 0,
      mature: juvEval,
      juvenile: juvEval,
      ontogenyTrace: null,
    };
  }

  const earlyFieldSnapshot = selCfg.expressionProgram
    ? snapshotCheckpointFields(flower, initialKeys)
    : null;

  const stageSnapshots = [{
    age: flower.age,
    vertices: juvVertices,
    arch: juvEval.architectureScore,
    chambers: juvEval.diagnostics.chamberCount,
    tiers: juvEval.diagnostics.hierarchyDepth,
    molecules: juvEval.diagnostics.synthesizedMolecules,
    chroma: juvEval.diagnostics.distalChroma,
  }];

  // Intermediate developmental checkpoints
  for (let s = 1; s < ages.length - 1; s++) {
    const delta = Math.max(1, ages[s] - flower.age);
    advanceFlowerSubstepped(flower, delta, {
      terraceLight: effLight,
      terraceMoisture: effMoisture,
      maxRewritesPerTick: effMaxRewrites,
      physicsStepsPerGrow: effPhysSteps,
      substepAbove,
      substepInterval,
    });
    const midHop = flower.hypergraph.computeRootDistanceArray();
    const midTree = buildGeodesicContourTree(flower.hypergraph, midHop);
    const midDecomp = decomposeContourOrgans(midTree, flower.hypergraph.vertexCount);
    stageSnapshots.push({
      age: flower.age,
      vertices: flower.hypergraph.vertexCount,
      arch: null,
      chambers: midDecomp.chamberCount,
      tiers: midDecomp.hierarchyDepth,
      molecules: null,
      chroma: null,
    });
  }

  // Final climax checkpoint
  const finalAge = ages[ages.length - 1];
  const finalDelta = Math.max(1, finalAge - flower.age);
  advanceFlowerSubstepped(flower, finalDelta, {
    terraceLight: effLight,
    terraceMoisture: effMoisture,
    maxRewritesPerTick: effMaxRewrites,
    physicsStepsPerGrow: effPhysSteps,
    substepAbove,
    substepInterval,
  });

  const finalV = flower.hypergraph.vertexCount;
  const prevSnap = stageSnapshots[stageSnapshots.length - 1];
  const firstSnap = stageSnapshots[0];
  const earlyRate = (prevSnap.vertices - firstSnap.vertices) / Math.max(1, prevSnap.age - firstSnap.age);
  const lateRate = (finalV - prevSnap.vertices) / Math.max(1, flower.age - prevSnap.age);
  const lateRateRatio = earlyRate > 0.15 ? lateRate / earlyRate : 1.0;
  const hitHardVertexCap = finalV >= effMaxVertices - 6;

  // Preliminary pass to capture climax architecture/chemistry deltas for ontogenyTrace
  const climaxMinV = finalAge >= 460 ? 950 : finalAge >= 250 ? 620 : 340;
  const climaxIdealV = finalAge >= 460 ? 1550 : finalAge >= 250 ? 960 : 540;

  const prelimEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: climaxMinV,
    idealVertices: climaxIdealV,
    maxCleanVertices: Math.max(12000, effMaxVertices),
    initialContextKeys: initialKeys,
    selectionConfig: selCfg,
    skipExpressionEval: true,
  });

  const ontogenyTrace = {
    checkpoints: [...stageSnapshots.map((x) => x.age), flower.age],
    vertexTrajectory: [...stageSnapshots.map((x) => x.vertices), finalV],
    earlyGrowthRate: Number(earlyRate.toFixed(3)),
    lateGrowthRate: Number(lateRate.toFixed(3)),
    lateRateRatio: Number(lateRateRatio.toFixed(3)),
    hitHardVertexCap,
    archDelta: Number(Math.max(0, prelimEval.architectureScore - juvEval.architectureScore * 0.65).toFixed(4)),
    chamberGain: Math.max(0, prelimEval.diagnostics.chamberCount - firstSnap.chambers),
    tierGain: Math.max(0, prelimEval.diagnostics.hierarchyDepth - firstSnap.tiers),
    moleculeGain: Math.max(0, prelimEval.diagnostics.synthesizedMolecules - firstSnap.molecules),
    chromaGain: Number(Math.max(0, prelimEval.diagnostics.distalChroma - firstSnap.chroma).toFixed(4)),
  };

  const matEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: climaxMinV,
    idealVertices: climaxIdealV,
    maxCleanVertices: Math.max(12000, effMaxVertices),
    initialContextKeys: initialKeys,
    selectionConfig: selCfg,
    ontogenyTrace,
    prevFieldSnapshot: earlyFieldSnapshot,
    archiveSignatures,
  });

  return {
    earlyRejected: false,
    flower,
    checkpoints: ages,
    score: matEval.aestheticScore,
    unfoldingBonus: Number(clamp01(ontogenyTrace.archDelta + ontogenyTrace.tierGain * 0.25).toFixed(4)),
    mature: matEval,
    juvenile: juvEval,
    ontogenyTrace,
  };
}

/**
 * Reproduces the exact ontogenetic growth trajectory used by `evaluateGenotypeOntogenyGraph`
 * (matching checkpoint boundaries, maxVertices, physicsStepsPerGrow, and GraphTopologyPoseProxy)
 * so Studio inspection matches cloud evaluation bit-for-bit.
 */
export function reproduceEvaluatedFlower({
  genotype,
  context,
  evalAge = 560,
  juvenileAge = null,
  checkpoints = null,
  maxVertices = 2800,
  terraceLight = 0.9,
  terraceMoisture = 0.9,
  maxRewritesPerTick = 3,
  physicsStepsPerGrow = 0,
  substepAbove = 520,
  substepInterval = 4,
} = {}) {
  let ages;
  if (Array.isArray(checkpoints) && checkpoints.length >= 1) {
    ages = [...new Set(checkpoints.map(Number).filter((x) => x > 0))].sort((a, b) => a - b);
  } else {
    const j = juvenileAge ?? Math.max(20, Math.round(evalAge * 0.32));
    if (evalAge >= 460) {
      const m1 = Math.round(j + (evalAge - j) * 0.36);
      const m2 = Math.round(j + (evalAge - j) * 0.70);
      ages = [j, m1, m2, evalAge];
    } else if (evalAge > j) {
      ages = [Math.min(j, evalAge - 10), evalAge];
    } else {
      ages = [evalAge];
    }
  }

  const normContext = normalizeContext(context);
  const flower = physicsStepsPerGrow > 0
    ? new Flower({ genotype, context: normContext, maxVertices })
    : createGraphOnlyFlower({ genotype, context: normContext, maxVertices });

  for (const targetAge of ages) {
    const delta = targetAge - flower.age;
    if (delta > 0) {
      advanceFlowerSubstepped(flower, delta, {
        terraceLight,
        terraceMoisture,
        maxRewritesPerTick,
        physicsStepsPerGrow,
        substepAbove,
        substepInterval,
      });
    }
  }
  return flower;
}

/**
 * Unbiased wild seed genotype generator delegating to `forageWildGenotype`
 * (zero hardcoded opcode guild pools).
 */
export function buildRegulatorySeedGenotype(rng, context = null) {
  const seed = rng && typeof rng.int === 'function' ? rng.int(1, 0x7fffffff) : Date.now();
  return forageWildGenotype(seed, context);
}

/**
 * Single-process MAP-Elites runner driven by `selectionConfig`.
 */
export function runMeshAestheticEvolution({
  seed = 20261222,
  selectionConfig = null,
  initialPopulation = 48,
  generations = 20,
  batchPerGeneration = 28,
  juvenileAge = null,
  matureAge = null,
  maxVertices = null,
  physicsStepsPerGrow = null,
  coEvolveChemistry = true,
  seedGenotypes = [],
  contexts = BABYLON_AQUEDUCT_PRESETS,
} = {}) {
  const selCfg = normalizeSelectionConfig(selectionConfig);
  const rng = new DeterministicRng(`mature-beauty:${seed}`);
  const archive = new Map();
  const history = [];
  let totalEvaluations = 0;

  function consider(genotype, context, generation, origin, earlyReject) {
    const res = evaluateGenotypeOntogenyGraph({
      genotype,
      context,
      selectionConfig: selCfg,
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
        ontogenyTrace: res.ontogenyTrace,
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
