import { Chemical, ChemicalRegistry } from './chemical.js';
import { DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';

const FEATURE_COUNT = 32;

const STRIDE_MUTATION_RATES = {
  fine: { geneRate: 0.12, opcodeRate: 0.14 },
  subtle: { geneRate: 0.12, opcodeRate: 0.14 },
  local: { geneRate: 0.12, opcodeRate: 0.14 },
  explore: { geneRate: 0.22, opcodeRate: 0.24 },
  medium: { geneRate: 0.22, opcodeRate: 0.24 },
  bold: { geneRate: 0.36, opcodeRate: 0.38 },
  leap: { geneRate: 0.36, opcodeRate: 0.38 },
  broad: { geneRate: 0.36, opcodeRate: 0.38 },
};

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function featureDistance(a, b) {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function normalizeContextItems(items) {
  if (!items) return [];
  const list = items instanceof Map ? Array.from(items.values()) : Array.from(items);
  const out = [];
  for (const item of list) {
    if (!item) continue;
    let chemical = item.chemical || null;
    if (!chemical && item.molecule) {
      chemical = ChemicalRegistry.register(Chemical.fromSerialized(item.molecule));
    } else if (!chemical && item.notation) {
      chemical = ChemicalRegistry.register(Chemical.fromNotation(item.notation));
    }
    const amount = Number(item.quantity ?? item.amount);
    if (!chemical || !Number.isFinite(amount) || amount <= 0) continue;
    out.push({
      chemical,
      amount,
      ...(item.context && typeof item.context === 'object' ? { context: { ...item.context } } : {}),
    });
  }
  return out;
}

export function extractPhenotypeFeatureVector(flower) {
  const vector = new Float32Array(FEATURE_COUNT);
  const cells = flower?.cells || [];
  const cellCount = cells.length;
  if (cellCount === 0) return vector;

  const faceCount = flower.graph?.faceByKey?.size || 0;
  const rootDistances = typeof flower._getRootDistances === 'function'
    ? flower._getRootDistances()
    : null;

  let sumDegree = 0;
  let sumDegreeSq = 0;
  let sumRootDist = 0;
  let maxRootDist = 0;
  let sumSurface = 0;
  let sumCanopy = 0;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumRSq = 0;
  let sumGSq = 0;
  let sumBSq = 0;
  let sumAlpha = 0;
  let sumEdgeAlpha = 0;
  let sumBloom = 0;
  let sumRepro = 0;
  let sumRestScale = 0;
  let sumCurvature = 0;
  let sumCurvatureSq = 0;
  const descSums = new Float64Array(8);
  const uniqueChems = new Set();

  for (let i = 0; i < cellCount; i++) {
    const cell = cells[i];
    const degree = flower.graph?.getVertexInfo?.(cell.id)?.neighbors?.size || 0;
    sumDegree += degree;
    sumDegreeSq += degree * degree;

    const rootDist = rootDistances?.get(cell.id) || 0;
    sumRootDist += rootDist;
    if (rootDist > maxRootDist) maxRootDist = rootDist;

    const boundary = cell.boundaryExposure || { surface: 0.5, canopy: 0.5 };
    sumSurface += clamp01(boundary.surface ?? 0.5);
    sumCanopy += clamp01(boundary.canopy ?? 0.5);

    const view = cell.getChemistryView();
    const color = cell.getColor(view, { includeRenderTraits: false });
    const r = clamp01(color?.metabolic?.[0] ?? 0.5);
    const g = clamp01(color?.metabolic?.[1] ?? 0.5);
    const b = clamp01(color?.metabolic?.[2] ?? 0.5);
    sumR += r;
    sumG += g;
    sumB += b;
    sumRSq += r * r;
    sumGSq += g * g;
    sumBSq += b * b;
    sumAlpha += clamp01(color?.alpha ?? 1);
    sumEdgeAlpha += clamp01(color?.edgeAlpha ?? 1);
    sumBloom += clamp01(color?.bloom?.bloomStrength ?? 0);
    sumRepro += clamp01(color?.bloom?.reproductivePotential ?? 0);

    for (let byteIdx = 0; byteIdx < 8; byteIdx++) {
      descSums[byteIdx] += (cell.getDescriptorByte(byteIdx) || 0) / 255;
    }

    const morph = cell.morphogenesis || { restScale: 1, curvature: 0 };
    const restScale = Number.isFinite(morph.restScale) ? morph.restScale : 1;
    const curvature = Number.isFinite(morph.curvature) ? morph.curvature : 0;
    sumRestScale += restScale;
    sumCurvature += curvature;
    sumCurvatureSq += curvature * curvature;

    for (const chemId of cell.chemicalContext.keys()) {
      uniqueChems.add(chemId);
    }
  }

  const invN = 1 / cellCount;
  const meanDegree = sumDegree * invN;
  const degreeVar = Math.max(0, sumDegreeSq * invN - meanDegree * meanDegree);
  const meanR = sumR * invN;
  const meanG = sumG * invN;
  const meanB = sumB * invN;
  const stdR = Math.sqrt(Math.max(0, sumRSq * invN - meanR * meanR));
  const stdG = Math.sqrt(Math.max(0, sumGSq * invN - meanG * meanG));
  const stdB = Math.sqrt(Math.max(0, sumBSq * invN - meanB * meanB));
  const meanCurvature = sumCurvature * invN;
  const stdCurvature = Math.sqrt(Math.max(0, sumCurvatureSq * invN - meanCurvature * meanCurvature));

  vector[0] = clamp01(Math.log1p(cellCount) / Math.log1p(256));
  vector[1] = clamp01(faceCount / Math.max(1, cellCount * 2.5));
  vector[2] = clamp01(meanDegree / 8);
  vector[3] = clamp01(Math.sqrt(degreeVar) / 3);
  vector[4] = clamp01((sumRootDist * invN) / 8);
  vector[5] = clamp01(maxRootDist / 16);
  vector[6] = clamp01(sumSurface * invN);
  vector[7] = clamp01(sumCanopy * invN);
  vector[8] = meanR;
  vector[9] = meanG;
  vector[10] = meanB;
  vector[11] = clamp01(stdR * 2);
  vector[12] = clamp01(stdG * 2);
  vector[13] = clamp01(stdB * 2);
  vector[14] = clamp01(sumAlpha * invN);
  vector[15] = clamp01(sumEdgeAlpha * invN);
  vector[16] = clamp01(sumBloom * invN);
  vector[17] = clamp01(sumRepro * invN);
  for (let byteIdx = 0; byteIdx < 8; byteIdx++) {
    vector[18 + byteIdx] = clamp01(descSums[byteIdx] * invN);
  }
  vector[26] = clamp01(((sumRestScale * invN) - 0.65) / 0.9);
  vector[27] = clamp01((meanCurvature + 0.65) / 1.3);
  vector[28] = clamp01(stdCurvature * 2);
  vector[29] = clamp01(uniqueChems.size / 32);
  vector[30] = clamp01((flower.getExpressionProgress?.() || 0) / 100);
  vector[31] = clamp01((Math.log1p(flower.particles?.length || 0) + Math.log1p(flower.seeds?.length || 0)) / 8);

  return vector;
}

function selectFarthestPointKMedoids(pool, k, rng) {
  if (pool.length <= k) return [...pool];

  // Farthest-point seeding starting from a top-divergent candidate with deterministic RNG tie-break
  const scoredStart = pool
    .map((item, idx) => ({
      idx,
      score: item.parentDistance + rng.next() * 1e-4,
    }))
    .sort((a, b) => b.score - a.score);

  const selectedIndices = [scoredStart[0].idx];
  const selectedSet = new Set(selectedIndices);

  while (selectedIndices.length < k) {
    let bestIdx = -1;
    let bestMinDist = -1;
    for (let i = 0; i < pool.length; i++) {
      if (selectedSet.has(i)) continue;
      let minDist = Infinity;
      for (const mIdx of selectedIndices) {
        const d = featureDistance(pool[i].features, pool[mIdx].features);
        if (d < minDist) minDist = d;
      }
      const jittered = minDist + rng.next() * 1e-6;
      if (jittered > bestMinDist) {
        bestMinDist = jittered;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    selectedIndices.push(bestIdx);
    selectedSet.add(bestIdx);
  }

  // One k-medoids swap pass to refine pairwise dispersion across clusters
  const totalMedoidDispersion = (indices) => {
    let total = 0;
    for (let i = 0; i < indices.length; i++) {
      for (let j = i + 1; j < indices.length; j++) {
        total += featureDistance(pool[indices[i]].features, pool[indices[j]].features);
      }
    }
    return total;
  };

  let bestDispersion = totalMedoidDispersion(selectedIndices);
  for (let slot = 0; slot < selectedIndices.length; slot++) {
    const currentMedoid = selectedIndices[slot];
    for (let candidateIdx = 0; candidateIdx < pool.length; candidateIdx++) {
      if (selectedSet.has(candidateIdx)) continue;
      const trial = [...selectedIndices];
      trial[slot] = candidateIdx;
      const trialDispersion = totalMedoidDispersion(trial);
      if (trialDispersion > bestDispersion + 1e-6) {
        selectedSet.delete(selectedIndices[slot]);
        selectedSet.add(candidateIdx);
        selectedIndices[slot] = candidateIdx;
        bestDispersion = trialDispersion;
      }
    }
    if (selectedIndices[slot] !== currentMedoid) {
      // Keep updated medoid
      selectedSet.add(selectedIndices[slot]);
    }
  }

  return selectedIndices.map((idx) => {
    const item = pool[idx];
    let minNearest = Infinity;
    for (const otherIdx of selectedIndices) {
      if (otherIdx === idx) continue;
      const d = featureDistance(item.features, pool[otherIdx].features);
      if (d < minNearest) minNearest = d;
    }
    return {
      ...item,
      diversityScore: Number.isFinite(minNearest) ? minNearest : item.parentDistance,
    };
  });
}

export async function screenDiverseMutationBatch({
  parentFlower,
  secondaryParentFlower = null,
  count = 8,
  screenPoolSize = 20,
  previewAge = 10,
  stride = 'explore',
  lockShape = false,
  lockColor = false,
  mutateContext = false,
  parentContextSource = null,
  createContextForIndex = null,
  seed = 1,
} = {}) {
  const targetCount = Math.max(1, Math.round(Number(count) || 8));
  const poolSize = Math.max(targetCount, Math.round(Number(screenPoolSize) || 20));
  const steps = Math.max(1, Math.round(Number(previewAge) || 10));
  const strideKey = String(stride || 'explore').toLowerCase();
  const rates = STRIDE_MUTATION_RATES[strideKey] || STRIDE_MUTATION_RATES.explore;

  const parentGenotype = parentFlower?.genotype instanceof Genotype
    ? parentFlower.genotype
    : Genotype.fromHexString(parentFlower?.genotypeHex || parentFlower?.genotype?.toHexString?.() || '');
  const secondaryGenotype = secondaryParentFlower?.genotype instanceof Genotype
    ? secondaryParentFlower.genotype
    : (secondaryParentFlower?.genotypeHex ? Genotype.fromHexString(secondaryParentFlower.genotypeHex) : null);

  const expressedGeneIndices = parentFlower?.expressedGeneIndices || null;
  const baseContextSource = normalizeContextItems(
    parentContextSource?.length ? parentContextSource : parentFlower?.contextSource,
  );

  const rng = new DeterministicRng(`screen:${seed}:${parentFlower?.identityKey || ''}:${strideKey}`);

  let parentFeatures = extractPhenotypeFeatureVector(parentFlower);
  if ((parentFlower?.cells?.length || 0) < 4) {
    const baseline = new Flower(parentGenotype, {
      contextMode: parentFlower?.contextMode,
      contextFluxRate: parentFlower?.contextFluxRate,
      defaultContextAmount: parentFlower?.defaultContextAmount,
      defaultContextCount: parentFlower?.defaultContextCount,
      contextSource: normalizeContextItems(baseContextSource),
    });
    for (let step = 0; step < steps; step++) {
      await baseline.grow();
    }
    parentFeatures = extractPhenotypeFeatureVector(baseline);
  }

  const candidates = [];
  for (let i = 0; i < poolSize; i++) {
    const candSeed = Math.floor(rng.next() * 0xffffffff);
    const candRng = new DeterministicRng(`cand:${seed}:${i}:${candSeed}`);

    let candidateGenotype = secondaryGenotype
      ? parentGenotype.crossover(secondaryGenotype, candRng)
      : parentGenotype;
    candidateGenotype = candidateGenotype.mutate(rates.geneRate, rates.opcodeRate, {
      stride: strideKey,
      expressedGeneIndices,
      lockShape: Boolean(lockShape),
      lockColor: Boolean(lockColor),
      rng: candRng,
    });

    const rawContext = mutateContext && typeof createContextForIndex === 'function'
      ? createContextForIndex(i, candRng, baseContextSource)
      : baseContextSource;
    const candidateContext = normalizeContextItems(rawContext);

    const candidateFlower = new Flower(candidateGenotype, {
      contextMode: parentFlower?.contextMode,
      contextFluxRate: parentFlower?.contextFluxRate,
      defaultContextAmount: parentFlower?.defaultContextAmount,
      defaultContextCount: parentFlower?.defaultContextCount,
      contextSource: candidateContext,
    });

    for (let step = 0; step < steps; step++) {
      await candidateFlower.grow();
    }

    const features = extractPhenotypeFeatureVector(candidateFlower);
    const parentDistance = featureDistance(features, parentFeatures);
    candidates.push({
      index: i,
      flower: candidateFlower,
      genotype: candidateGenotype,
      genotypeHex: candidateGenotype.toHexString(),
      contextSource: candidateContext,
      features,
      cellCount: candidateFlower.cells.length,
      parentDistance,
    });
  }

  const viable = candidates.filter((candidate) => candidate.cellCount >= 4);
  const viablePool = viable.length > 0
    ? viable
    : [...candidates].sort((a, b) => b.cellCount - a.cellCount || b.parentDistance - a.parentDistance);

  // Filter near-clones of the parent and pairwise near-clones
  const distinctPool = [];
  const nearClones = [];
  for (const candidate of viablePool) {
    const isParentClone = candidate.parentDistance < 0.004;
    const isSiblingClone = distinctPool.some((existing) => featureDistance(candidate.features, existing.features) < 0.02);
    if (isParentClone || isSiblingClone) {
      nearClones.push(candidate);
    } else {
      distinctPool.push(candidate);
    }
  }

  const samplingPool = [...distinctPool];
  if (samplingPool.length < targetCount) {
    nearClones.sort((a, b) => b.parentDistance - a.parentDistance);
    for (const candidate of nearClones) {
      if (samplingPool.length >= targetCount) break;
      samplingPool.push(candidate);
    }
  }

  const selected = selectFarthestPointKMedoids(samplingPool, targetCount, rng);

  return {
    selected,
    candidates,
    poolSize: candidates.length,
    viableCount: viable.length,
    filteredNearClones: nearClones.length,
    parentFeatures,
  };
}
