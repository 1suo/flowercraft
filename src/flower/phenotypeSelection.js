import { config } from '../config.js';
import { evaluateMeshAestheticFitness } from './aestheticFitness.js';
import { mutateContextChemistry, normalizeContext } from './contextChemistry.js';
import { clamp01, DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';

/**
 * Extracts a 12D normalized phenotypic feature vector combining physical span,
 * ecological vitality, dominant optics, and intrinsic mesh-graph beauty axes.
 */
export function extractPhenotypeVector(flower, precomputedAesthetic = null) {
  const summary = flower.getTelemetrySummary();
  const topPigment = summary.spectrum[0]?.rgb || [0.3, 0.6, 0.35];
  const aesthetic = precomputedAesthetic || evaluateMeshAestheticFitness(flower, { targetMinVertices: 14, idealVertices: 36 });
  return [
    clamp01(summary.span.height / 2.2),
    clamp01(summary.span.radius / 1.5),
    clamp01(summary.span.cascade / 1.2),
    clamp01(summary.fitness.pollenExport ?? summary.fitness.reproductiveBloom ?? 0),
    clamp01(summary.fitness.score),
    topPigment[0],
    topPigment[1],
    topPigment[2],
    aesthetic.architectureScore,
    aesthetic.symmetryScore,
    aesthetic.chromaticScore,
    clamp01(aesthetic.diagnostics.lobeCount / 6),
  ];
}

export function phenotypeDistance(vecA, vecB) {
  let sum = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    const d = vecA[i] - vecB[i];
    sum += d * d;
  }
  return Math.sqrt(sum / Math.max(1, len));
}

function describeCandidateTraits(candidateFlower, parentSummary, novelty, aesthetic) {
  const sum = candidateFlower.getTelemetrySummary();
  const badges = [sum.formLabel];

  if (aesthetic && aesthetic.symmetryScore >= 0.58 && aesthetic.diagnostics.lobeCount >= 3) {
    badges.push(`${aesthetic.diagnostics.lobeCount}-Lobe Whorl`);
  } else if (aesthetic && aesthetic.chromaticScore >= 0.62) {
    badges.push('Floral Contrast');
  }

  const fitDelta = Math.round((sum.fitness.score - parentSummary.fitness.score) * 100);
  if (fitDelta >= 4) badges.push(`+${fitDelta}% Fit`);
  else if ((sum.fitness.pollenExport || 0) >= 0.36) badges.push('Rich Pollen');

  if (sum.span.cascade >= 0.22) badges.push('Weeping Vine');
  else if (sum.spectrum[0]?.luminescence >= 0.25) badges.push('Bioluminescent');

  return {
    formLabel: sum.formLabel,
    noveltyPercent: Math.round(clamp01(novelty * 2.4) * 100),
    aestheticScore: aesthetic ? aesthetic.aestheticScore : undefined,
    traitBadges: badges.slice(0, 3),
    summary: sum,
  };
}

/**
 * Fast artificial-selection breeding funnel:
 * Generates an oversampled pool of mutated / crossbred candidates, grows them to preview maturity,
 * filters low-vitality duds, and selects `batchSize` phenotypically diverse offspring via k-medoids
 * farthest-point sampling.
 */
export function screenDiverseMutationBatch({
  primaryParentGenotype,
  secondaryParentGenotype = null,
  context = null,
  parentGeneration = 0,
  parentNodeIds = [],
  stride = 'explore',
  lockShape = false,
  lockColor = false,
  mutateChemistry = false,
  previewAge = config.selection.candidatePreviewAge,
  batchSize = config.selection.candidateBatchSize,
  terraceLight = 0.85,
  terraceMoisture = 0.9,
  seed = Date.now(),
} = {}) {
  const rng = new DeterministicRng(seed);
  const baseGenotype = primaryParentGenotype instanceof Genotype
    ? primaryParentGenotype
    : Genotype.fromHexString(primaryParentGenotype);
  const mateGenotype = secondaryParentGenotype
    ? (secondaryParentGenotype instanceof Genotype
      ? secondaryParentGenotype
      : Genotype.fromHexString(secondaryParentGenotype))
    : null;
  const baseContext = normalizeContext(context);

  // Reference grown parent baseline for delta & novelty metrics
  const parentRef = new Flower({
    genotype: baseGenotype.clone(),
    context: baseContext,
    generation: parentGeneration,
    maxVertices: 96,
  });
  parentRef.grow(previewAge, { terraceLight, terraceMoisture, physicsStepsPerGrow: 4 });
  parentRef.physics.step(4, { lightDirectionY: terraceLight });
  const parentVec = extractPhenotypeVector(parentRef);
  const parentSummary = parentRef.getTelemetrySummary();

  const poolSize = Math.max(batchSize + 3, batchSize * 2);
  const pool = [];

  for (let i = 0; i < poolSize; i++) {
    const branchRng = rng.fork(`cand:${i}`);
    let childGenotype = mateGenotype
      ? Genotype.crossover(baseGenotype, mateGenotype, branchRng)
      : baseGenotype.clone();

    childGenotype = childGenotype.mutate({
      stride,
      lockShape,
      lockColor,
      rng: branchRng,
    });

    const childContext = mutateChemistry
      ? mutateContextChemistry(baseContext, branchRng.int(1, 0x7fffffff), stride === 'wild' ? 0.35 : 0.2)
      : baseContext;

    const specimen = new Flower({
      genotype: childGenotype,
      context: childContext,
      generation: parentGeneration + 1,
      parentIds: parentNodeIds,
      maxVertices: 110,
    });
    specimen.grow(previewAge, {
      terraceLight,
      terraceMoisture,
      physicsStepsPerGrow: 4,
    });
    specimen.physics.step(4, { lightDirectionY: terraceLight });

    const aesthetic = evaluateMeshAestheticFitness(specimen, { targetMinVertices: 12, idealVertices: 36 });
    const vec = extractPhenotypeVector(specimen, aesthetic);
    const novelty = phenotypeDistance(vec, parentVec);
    const viability = specimen.fitness.score * 0.65
      + aesthetic.aestheticScore * 0.45
      + novelty * 0.35
      + (specimen.cells.size >= 8 ? 0.2 : -0.4);
    pool.push({
      index: i,
      flower: specimen,
      genotype: childGenotype,
      context: childContext,
      vector: vec,
      novelty,
      viability,
      aesthetic,
    });
  }

  // Sort by viability and run farthest-point k-medoids diversity selection
  pool.sort((a, b) => b.viability - a.viability);
  const viablePool = pool.slice(0, Math.max(batchSize, pool.length - 1));
  const selected = [viablePool[0]];
  const used = new Set([viablePool[0].index]);

  while (selected.length < batchSize && selected.length < viablePool.length) {
    let bestCand = null;
    let bestScore = -Infinity;

    for (const cand of viablePool) {
      if (used.has(cand.index)) continue;
      let minDist = Infinity;
      for (const picked of selected) {
        const d = phenotypeDistance(cand.vector, picked.vector);
        if (d < minDist) minDist = d;
      }
      const combined = minDist * 0.65 + cand.viability * 0.35;
      if (combined > bestScore) {
        bestScore = combined;
        bestCand = cand;
      }
    }

    if (!bestCand) break;
    used.add(bestCand.index);
    selected.push(bestCand);
  }

  return selected.map((entry, slot) => {
    const meta = describeCandidateTraits(entry.flower, parentSummary, entry.novelty, entry.aesthetic);
    return {
      slot,
      id: entry.flower.id,
      name: entry.flower.name,
      flower: entry.flower,
      genotypeHex: entry.genotype.toHexString(),
      context: entry.context,
      ...meta,
    };
  });
}
