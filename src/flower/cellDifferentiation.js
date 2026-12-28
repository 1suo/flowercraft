function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

const DIM = 11;
const MAX_K = 6;
const MERGE_DIST_SQ = 0.42 * 0.42;

function sqDist(a, aOff, b, bOff) {
  let s = 0;
  for (let d = 0; d < DIM; d++) {
    const diff = a[aOff + d] - b[bOff + d];
    s += diff * diff;
  }
  return s;
}

/**
 * First-principles spatial cell differentiation metric ("proto-organs by area").
 *
 * Clusters live cells on their 11D emergent biophysical/epigenetic/optical state
 * (epigenetic[0..3], structuralMass, turgor, energy, RGB pigment, luminescence),
 * merges near-identical clusters so uniform tissue cannot fake differentiation,
 * then runs graph BFS on the triangular hypergraph to measure contiguous
 * multi-cell proto-organ domains (area coverage, spatial coherence above random
 * chance, area balance entropy, and inter-organ phenotypic contrast).
 */
export function measureProtoOrganDifferentiation(flower, { includeAssignments = false } = {}) {
  const hg = flower?.hypergraph;
  const cellsMap = flower?.cells;
  if (!hg || !cellsMap || hg.vertexSet.size < 16) {
    return {
      protoOrganScore: 0,
      distinctTypes: 1,
      protoOrganCount: 0,
      spatialCoherence: 0,
      macroDomainCoverage: 0,
      balanceEntropy: 0,
      meanContrast: 0,
      domainSizes: [],
    };
  }

  const vIds = [...hg.vertexSet];
  const V = vIds.length;
  const maxId = hg.maxVertexId + 1;
  const idToIdx = new Int32Array(maxId).fill(-1);
  const feats = new Float32Array(V * DIM);

  for (let i = 0; i < V; i++) {
    const vId = vIds[i];
    idToIdx[vId] = i;
    const cell = cellsMap.get(vId);
    if (!cell) continue;
    const off = i * DIM;
    const epi = cell.epigenetic;
    feats[off + 0] = epi ? Math.tanh(epi[0] || 0) * 0.85 : 0;
    feats[off + 1] = epi ? Math.tanh(epi[1] || 0) * 0.85 : 0;
    feats[off + 2] = epi ? Math.tanh(epi[2] || 0) * 0.85 : 0;
    feats[off + 3] = epi ? Math.tanh(epi[3] || 0) * 0.85 : 0;
    feats[off + 4] = clamp01(cell.structuralMass ?? 0) * 1.15;
    feats[off + 5] = clamp01(cell.turgor ?? 0) * 0.75;
    feats[off + 6] = clamp01(cell.energy ?? 0) * 0.75;
    const app = cell.getAppearance ? cell.getAppearance() : null;
    feats[off + 7] = clamp01(app?.r ?? cell._rawR ?? 0) * 0.9;
    feats[off + 8] = clamp01(app?.g ?? cell._rawG ?? 0) * 0.9;
    feats[off + 9] = clamp01(app?.b ?? cell._rawB ?? 0) * 0.9;
    feats[off + 10] = clamp01(app?.luminescence ?? cell._rawLum ?? 0) * 0.8;
  }

  // Deterministic farthest-point seeding for K = MAX_K
  const centroids = new Float32Array(MAX_K * DIM);
  for (let d = 0; d < DIM; d++) centroids[d] = feats[d];

  const minDistSq = new Float32Array(V);
  let kActive = 1;
  for (let i = 0; i < V; i++) {
    minDistSq[i] = sqDist(feats, i * DIM, centroids, 0);
  }
  while (kActive < MAX_K) {
    let bestIdx = -1;
    let bestD = -1;
    for (let i = 0; i < V; i++) {
      if (minDistSq[i] > bestD) {
        bestD = minDistSq[i];
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestD < MERGE_DIST_SQ * 0.5) break;
    for (let d = 0; d < DIM; d++) {
      centroids[kActive * DIM + d] = feats[bestIdx * DIM + d];
    }
    for (let i = 0; i < V; i++) {
      const dist = sqDist(feats, i * DIM, centroids, kActive * DIM);
      if (dist < minDistSq[i]) minDistSq[i] = dist;
    }
    kActive++;
  }

  if (kActive < 2) {
    return {
      protoOrganScore: 0,
      distinctTypes: 1,
      protoOrganCount: 1,
      spatialCoherence: 0,
      macroDomainCoverage: 1,
      balanceEntropy: 0,
      meanContrast: 0,
      domainSizes: [V],
    };
  }

  // 6 iterations of Lloyd k-means
  const labels = new Int16Array(V);
  const sums = new Float32Array(kActive * DIM);
  const counts = new Int32Array(kActive);

  for (let iter = 0; iter < 6; iter++) {
    sums.fill(0);
    counts.fill(0);
    for (let i = 0; i < V; i++) {
      const off = i * DIM;
      let bestK = 0;
      let bestD = sqDist(feats, off, centroids, 0);
      for (let k = 1; k < kActive; k++) {
        const d = sqDist(feats, off, centroids, k * DIM);
        if (d < bestD) {
          bestD = d;
          bestK = k;
        }
      }
      labels[i] = bestK;
      counts[bestK]++;
      const cOff = bestK * DIM;
      for (let d = 0; d < DIM; d++) sums[cOff + d] += feats[off + d];
    }
    for (let k = 0; k < kActive; k++) {
      if (counts[k] === 0) continue;
      const inv = 1 / counts[k];
      const cOff = k * DIM;
      for (let d = 0; d < DIM; d++) centroids[cOff + d] = sums[cOff + d] * inv;
    }
  }

  // Merge centroids that are too close or too tiny (< 2.5% area)
  const minTypeCells = Math.max(8, Math.floor(V * 0.025));
  const alive = [];
  for (let k = 0; k < kActive; k++) {
    if (counts[k] >= minTypeCells) alive.push(k);
  }
  alive.sort((a, b) => counts[b] - counts[a]);

  const kept = [];
  for (const k of alive) {
    let tooClose = false;
    for (const prev of kept) {
      if (sqDist(centroids, k * DIM, centroids, prev * DIM) < MERGE_DIST_SQ) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) kept.push(k);
  }

  const distinctTypes = kept.length;
  if (distinctTypes < 2) {
    return {
      protoOrganScore: 0,
      distinctTypes: 1,
      protoOrganCount: 1,
      spatialCoherence: 0,
      macroDomainCoverage: 1,
      balanceEntropy: 0,
      meanContrast: 0,
      domainSizes: [V],
    };
  }

  // Re-assign every cell to its nearest kept distinct cell type
  const finalCounts = new Int32Array(distinctTypes);
  for (let i = 0; i < V; i++) {
    const off = i * DIM;
    let bestT = 0;
    let bestD = sqDist(feats, off, centroids, kept[0] * DIM);
    for (let t = 1; t < distinctTypes; t++) {
      const d = sqDist(feats, off, centroids, kept[t] * DIM);
      if (d < bestD) {
        bestD = d;
        bestT = t;
      }
    }
    labels[i] = bestT;
    finalCounts[bestT]++;
  }

  // 1. Area balance entropy across distinct cell types
  let entropy = 0;
  let randomSameProb = 0;
  for (let t = 0; t < distinctTypes; t++) {
    const p = finalCounts[t] / V;
    if (p > 0) {
      entropy -= p * Math.log(p);
      randomSameProb += p * p;
    }
  }
  const maxEntropy = Math.log(Math.min(5, distinctTypes));
  const typeRichness = clamp01((distinctTypes - 1) / 3); // peaks at 4+ distinct cell types
  const balanceEntropy = clamp01((maxEntropy > 0 ? entropy / maxEntropy : 0) * (0.45 + 0.55 * typeRichness));

  // 2. Spatial coherence (same-type edge homophily above random chance) + contiguous proto-organ BFS
  const { edgePairs, edgeCount, adjOffsets, adjTargets } = hg.getUndirectedEdgeTable();
  let sameTypeEdges = 0;
  for (let e = 0; e < edgeCount; e++) {
    const i1 = idToIdx[edgePairs[e * 2]];
    const i2 = idToIdx[edgePairs[e * 2 + 1]];
    if (i1 >= 0 && i2 >= 0 && labels[i1] === labels[i2]) {
      sameTypeEdges++;
    }
  }
  const sameTypeEdgeFrac = edgeCount > 0 ? sameTypeEdges / edgeCount : 0;
  const spatialCoherence = randomSameProb < 0.99
    ? clamp01((sameTypeEdgeFrac - randomSameProb) / (1 - randomSameProb))
    : 0;

  // BFS for contiguous same-type tissue domains (proto-organs by area)
  const visited = new Uint8Array(V);
  const queue = new Int32Array(V);
  const macroMinSize = Math.max(12, Math.floor(V * 0.025));
  const macroSizes = [];
  let macroCellsTotal = 0;

  for (let i = 0; i < V; i++) {
    if (visited[i]) continue;
    const t = labels[i];
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    while (head < tail) {
      const curIdx = queue[head++];
      const curId = vIds[curIdx];
      const start = adjOffsets[curId];
      const end = adjOffsets[curId + 1];
      for (let a = start; a < end; a++) {
        const nId = adjTargets[a];
        const nIdx = nId < maxId ? idToIdx[nId] : -1;
        if (nIdx >= 0 && !visited[nIdx] && labels[nIdx] === t) {
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
    if (tail >= macroMinSize) {
      macroSizes.push(tail);
      macroCellsTotal += tail;
    }
  }
  macroSizes.sort((a, b) => b - a);

  const protoOrganCount = macroSizes.length;
  const macroDomainCoverage = clamp01(macroCellsTotal / V);
  // Reward having 3..10 substantial contiguous proto-organs (not 1 monolith, not 80 tiny speckles)
  const organCountFactor = protoOrganCount < 2
    ? 0
    : protoOrganCount <= 10
      ? clamp01((protoOrganCount - 1) / 4)
      : clamp01(1 - (protoOrganCount - 10) / 20);

  // 3. Inter-organ phenotypic contrast (mean pairwise distance between distinct cell-type centroids)
  let pairDistSum = 0;
  let pairCount = 0;
  for (let a = 0; a < distinctTypes; a++) {
    for (let b = a + 1; b < distinctTypes; b++) {
      pairDistSum += Math.sqrt(sqDist(centroids, kept[a] * DIM, centroids, kept[b] * DIM));
      pairCount++;
    }
  }
  const meanContrast = pairCount > 0 ? clamp01((pairDistSum / pairCount) / 1.35) : 0;

  const protoOrganScore = clamp01(
    (balanceEntropy * 0.28
      + spatialCoherence * 0.28
      + macroDomainCoverage * 0.20
      + organCountFactor * 0.12
      + meanContrast * 0.12)
      * (protoOrganCount >= 2 ? 1 : 0.25),
  );

  const result = {
    protoOrganScore: Number(protoOrganScore.toFixed(4)),
    distinctTypes,
    protoOrganCount,
    spatialCoherence: Number(spatialCoherence.toFixed(4)),
    macroDomainCoverage: Number(macroDomainCoverage.toFixed(4)),
    balanceEntropy: Number(balanceEntropy.toFixed(4)),
    meanContrast: Number(meanContrast.toFixed(4)),
    domainSizes: macroSizes.slice(0, 12),
  };

  if (includeAssignments) {
    const assignments = new Map();
    for (let i = 0; i < V; i++) assignments.set(vIds[i], labels[i]);
    result.assignments = assignments;
  }

  return result;
}
