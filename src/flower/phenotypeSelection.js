import { Chemical, ChemicalRegistry } from './chemical.js';
import { DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';
import { exportFlowerSnapshot } from './specimenSnapshot.js';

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
  vector[26] = clamp01(((sumRestScale * invN) - 0.50) / 1.40);
  vector[27] = clamp01((meanCurvature + 0.90) / 1.80);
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

function classifyFormLabel(features) {
  const restScale = 0.50 + clamp01(features?.[26] ?? 0.357) * 1.40;
  const curvature = clamp01(features?.[27] ?? 0.5) * 1.80 - 0.90;
  const curvStd = (features?.[28] ?? 0) * 0.5;

  const curvScore = Math.abs(curvature);
  const scaleScore = Math.abs(restScale - 1.08) * 1.2;

  if (curvScore >= 0.32 && curvScore >= scaleScore) {
    return curvature > 0 ? 'Cupped Bell' : 'Ruffled Margin';
  }
  if (restScale >= 1.24) return 'Flared Corolla';
  if (restScale <= 0.85) return 'Compact Rosette';
  if (curvature >= 0.22) return 'Cupped Bell';
  if (curvature <= -0.22 || (curvStd >= 0.30 && curvature < 0)) return 'Ruffled Margin';
  if (curvStd >= 0.26) return 'Sculpted Bloom';
  return 'Balanced Form';
}

export function describePhenotypeDelta(parentFeatures, childFeatures, { isHybrid = false, cellCount = 0 } = {}) {
  const p = parentFeatures || new Float32Array(FEATURE_COUNT);
  const c = childFeatures || new Float32Array(FEATURE_COUNT);

  const formLabel = classifyFormLabel(c);
  const dist = featureDistance(p, c);
  const noveltyPercent = Math.max(0, Math.min(99, Math.round((1 - Math.exp(-dist * 1.55)) * 100)));

  const childRestScale = 0.50 + clamp01(c[26] ?? 0.357) * 1.40;
  const parentRestScale = 0.50 + clamp01(p[26] ?? 0.357) * 1.40;
  const childCurvature = clamp01(c[27] ?? 0.5) * 1.80 - 0.90;
  const parentCurvature = clamp01(p[27] ?? 0.5) * 1.80 - 0.90;

  const childRgb = [c[8] ?? 0.5, c[9] ?? 0.5, c[10] ?? 0.5];
  const parentRgb = [p[8] ?? 0.5, p[9] ?? 0.5, p[10] ?? 0.5];
  const rgbShift = Math.hypot(
    childRgb[0] - parentRgb[0],
    childRgb[1] - parentRgb[1],
    childRgb[2] - parentRgb[2],
  );
  const childSpread = (Math.max(...childRgb) - Math.min(...childRgb))
    + ((c[11] ?? 0) + (c[12] ?? 0) + (c[13] ?? 0)) * 0.14;
  const parentSpread = (Math.max(...parentRgb) - Math.min(...parentRgb))
    + ((p[11] ?? 0) + (p[12] ?? 0) + (p[13] ?? 0)) * 0.14;

  const parentApproxCells = Math.expm1((p[0] ?? 0) * Math.log1p(256));
  const resolvedCells = Number.isFinite(cellCount) && cellCount > 0
    ? cellCount
    : Math.round(Math.expm1((c[0] ?? 0) * Math.log1p(256)));

  const scoredTags = [];
  if (isHybrid) scoredTags.push({ tag: '× Hybrid', priority: 10 });

  if (childRestScale >= 1.24 && childRestScale - parentRestScale > 0.08) {
    scoredTags.push({ tag: 'Flared Corolla', priority: 4 + (childRestScale - 1.2) });
  } else if (childRestScale <= 0.85 && parentRestScale - childRestScale > 0.08) {
    scoredTags.push({ tag: 'Compact Rosette', priority: 4 + (0.9 - childRestScale) });
  }

  if (childCurvature >= 0.22 && childCurvature - parentCurvature > 0.08) {
    scoredTags.push({ tag: 'Cupped Bell', priority: 4.2 + childCurvature });
  } else if (childCurvature <= -0.22 && parentCurvature - childCurvature > 0.08) {
    scoredTags.push({ tag: 'Ruffled Margin', priority: 4.2 + Math.abs(childCurvature) });
  }

  if (rgbShift >= 0.09) {
    scoredTags.push({ tag: 'Hue Shift', priority: 3.5 + rgbShift * 4 });
  }
  if (childSpread - parentSpread >= 0.05) {
    scoredTags.push({ tag: '+Vivid', priority: 3.3 + (childSpread - parentSpread) * 4 });
  }
  if (resolvedCells >= Math.max(12, parentApproxCells * 1.2)) {
    scoredTags.push({ tag: '+Cells', priority: 3.0 + (resolvedCells - parentApproxCells) / Math.max(10, parentApproxCells) });
  }

  if (scoredTags.length === 0 && formLabel !== 'Balanced Form') {
    scoredTags.push({ tag: formLabel, priority: 1 });
  }

  scoredTags.sort((a, b) => b.priority - a.priority);
  const traitBadges = [];
  for (const entry of scoredTags) {
    if (traitBadges.includes(entry.tag)) continue;
    traitBadges.push(entry.tag);
    if (traitBadges.length >= 2) break;
  }

  return {
    traitBadges,
    noveltyPercent,
    formLabel,
  };
}

export async function screenDiverseMutationBatch({
  parentFlower,
  secondaryParentFlower = null,
  count = 8,
  screenPoolSize = 16,
  previewAge = 24,
  stride = 'explore',
  lockShape = false,
  lockColor = false,
  mutateContext = false,
  parentContextSource = null,
  createContextForIndex = null,
  seed = 1,
} = {}) {
  const targetCount = Math.max(1, Math.round(Number(count) || 8));
  const poolSize = Math.max(targetCount, Math.round(Number(screenPoolSize) || 16));
  const steps = Math.max(1, Math.round(Number(previewAge) || 24));
  const stage1Steps = Math.min(10, steps);
  const finalistCount = Math.max(targetCount, Math.min(poolSize, targetCount + 4));
  const strideKey = String(stride || 'explore').toLowerCase();
  const rates = STRIDE_MUTATION_RATES[strideKey] || STRIDE_MUTATION_RATES.explore;

  const parentGenotype = parentFlower?.genotype instanceof Genotype
    ? parentFlower.genotype
    : Genotype.fromHexString(parentFlower?.genotypeHex || parentFlower?.genotype?.toHexString?.() || '');
  const secondaryGenotype = secondaryParentFlower?.genotype instanceof Genotype
    ? secondaryParentFlower.genotype
    : (secondaryParentFlower?.genotypeHex ? Genotype.fromHexString(secondaryParentFlower.genotypeHex) : null);
  const isHybrid = Boolean(secondaryGenotype);

  const expressedGeneIndices = parentFlower?.expressedGeneIndices || null;
  const baseContextSource = normalizeContextItems(
    parentContextSource?.length ? parentContextSource : parentFlower?.contextSource,
  );

  const rng = new DeterministicRng(`screen:${seed}:${parentFlower?.identityKey || ''}:${strideKey}`);

  const hasExportableParent = typeof parentFlower?.graph?.snapshot === 'function' && (parentFlower?.cells?.length || 0) >= 4;
  let baselineParent = hasExportableParent ? parentFlower : null;
  if (!baselineParent) {
    baselineParent = new Flower(parentGenotype, {
      contextMode: parentFlower?.contextMode,
      contextFluxRate: parentFlower?.contextFluxRate,
      defaultContextAmount: parentFlower?.defaultContextAmount,
      defaultContextCount: parentFlower?.defaultContextCount,
      contextSource: normalizeContextItems(baseContextSource),
    });
    for (let step = 0; step < steps; step++) {
      await baselineParent.grow();
    }
  }
  const parentFeatures = (parentFlower?.cells?.length || 0) >= 4
    ? extractPhenotypeFeatureVector(parentFlower)
    : extractPhenotypeFeatureVector(baselineParent);
  const parentSnapshot = exportFlowerSnapshot(baselineParent);
  const parentFormLabel = classifyFormLabel(parentFeatures);

  // Stage 1: fast screening of all poolSize candidates up to min(10, steps)
  const stage1Candidates = [];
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
    const resolvedRawContext = rawContext?.length ? rawContext : baseContextSource;
    const candidateContext = normalizeContextItems(resolvedRawContext);

    const candidateFlower = new Flower(candidateGenotype, {
      contextMode: parentFlower?.contextMode,
      contextFluxRate: parentFlower?.contextFluxRate,
      defaultContextAmount: parentFlower?.defaultContextAmount,
      defaultContextCount: parentFlower?.defaultContextCount,
      contextSource: candidateContext,
    });

    for (let step = 0; step < stage1Steps; step++) {
      await candidateFlower.grow();
    }

    const stage1Features = extractPhenotypeFeatureVector(candidateFlower);
    const stage1Distance = featureDistance(stage1Features, parentFeatures);
    const stage1Cells = candidateFlower.cells.length;
    const stage1Viability = (stage1Cells >= 10 ? 2.0 : stage1Cells >= 5 ? 1.0 : 0)
      + Math.min(1.0, stage1Cells / 16);
    stage1Candidates.push({
      index: i,
      flower: candidateFlower,
      genotype: candidateGenotype,
      genotypeHex: candidateGenotype.toHexString(),
      contextSource: candidateContext,
      features: stage1Features,
      cellCount: stage1Cells,
      parentDistance: stage1Distance,
      stage1Score: stage1Viability * 0.65 + stage1Distance * 1.2,
    });
  }

  const finalists = [...stage1Candidates]
    .sort((a, b) => b.stage1Score - a.stage1Score || b.cellCount - a.cellCount || a.index - b.index)
    .slice(0, finalistCount);

  // Stage 2: grow finalists to full previewAge plus up to 6 catch-up steps for sub-12-cell genotypes
  for (const candidate of finalists) {
    for (let step = stage1Steps; step < steps; step++) {
      await candidate.flower.grow();
    }
    let catchupSteps = 0;
    while (candidate.flower.cells.length < 12 && catchupSteps < 6) {
      await candidate.flower.grow();
      catchupSteps++;
    }
    candidate.features = extractPhenotypeFeatureVector(candidate.flower);
    candidate.cellCount = candidate.flower.cells.length;
    candidate.parentDistance = featureDistance(candidate.features, parentFeatures);
  }

  const mature12 = finalists.filter((candidate) => candidate.cellCount >= 12);
  const mature10 = finalists.filter((candidate) => candidate.cellCount >= 10);
  const viable = finalists.filter((candidate) => candidate.cellCount >= 4);
  let viablePool;
  if (mature12.length >= targetCount) {
    viablePool = mature12;
  } else if (mature10.length >= targetCount) {
    viablePool = mature10;
  } else {
    const matureSet = new Set(mature10);
    const supplemental = (viable.length > 0 ? viable : finalists)
      .filter((candidate) => !matureSet.has(candidate))
      .sort((a, b) => b.cellCount - a.cellCount || b.parentDistance - a.parentDistance || a.index - b.index);
    viablePool = [...mature10, ...supplemental];
  }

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
  const inPool = new Set(samplingPool);
  if (samplingPool.length < targetCount) {
    nearClones.sort((a, b) => (
      (b.cellCount >= 10 ? 1 : 0) - (a.cellCount >= 10 ? 1 : 0)
      || b.cellCount - a.cellCount
      || b.parentDistance - a.parentDistance
    ));
    for (const candidate of nearClones) {
      if (samplingPool.length >= targetCount) break;
      if (inPool.has(candidate)) continue;
      samplingPool.push(candidate);
      inPool.add(candidate);
    }
  }
  if (samplingPool.length < targetCount) {
    const remaining = [...finalists]
      .filter((candidate) => !inPool.has(candidate))
      .sort((a, b) => b.cellCount - a.cellCount || b.parentDistance - a.parentDistance || a.index - b.index);
    for (const candidate of remaining) {
      if (samplingPool.length >= targetCount) break;
      samplingPool.push(candidate);
      inPool.add(candidate);
    }
  }

  const selected = selectFarthestPointKMedoids(samplingPool, Math.min(targetCount, samplingPool.length), rng)
    .map((candidate) => {
      const delta = describePhenotypeDelta(parentFeatures, candidate.features, {
        isHybrid,
        cellCount: candidate.cellCount,
      });
      return {
        ...candidate,
        snapshot: exportFlowerSnapshot(candidate.flower),
        traitBadges: delta.traitBadges,
        noveltyPercent: delta.noveltyPercent,
        formLabel: delta.formLabel,
      };
    });

  return {
    selected,
    candidates: finalists,
    poolSize: stage1Candidates.length,
    viableCount: viable.length,
    filteredNearClones: nearClones.length,
    parentFeatures,
    parentSnapshot,
    parentFormLabel,
  };
}
