import { config } from '../config.js';
import { mutateContextChemistry, normalizeContext } from './contextChemistry.js';
import { clamp01, DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';
import { extractEmergentObservables } from './observables.js';

/**
 * Extracts a 12D normalized first-principles observable vector combining physical span,
 * surface-to-volume ratio, metabolic vitality, synthesized chemical diversity, and optical response.
 * Zero organ templates or hardcoded botanical preferences.
 */
export function extractPhenotypeVector(flower, precomputedObs = null) {
  const obs = precomputedObs || extractEmergentObservables(flower);
  return [
    clamp01(obs.spatial.height / 1.6),
    clamp01(obs.spatial.radius / 1.2),
    clamp01(obs.spatial.cascadeDrop / 0.9),
    clamp01(obs.spatial.areaToVolume / 8.0),
    clamp01(obs.metabolic.vitality),
    clamp01(obs.metabolic.meanStructuralMass),
    clamp01(obs.biochemistry.novelCount / 5),
    clamp01(obs.biochemistry.surfaceExportFlux * 2.5),
    obs.optics.dominantRgb[0],
    obs.optics.dominantRgb[1],
    obs.optics.dominantRgb[2],
    clamp01(obs.optics.chromophoreMean + obs.optics.maxLuminescence * 0.5),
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

function describeCandidateObservables(candidateFlower, novelty, obs) {
  const sum = candidateFlower.getTelemetrySummary();
  const badges = [`${obs.spatial.cellCount} cells · ${obs.spatial.height.toFixed(2)}h`];

  if (obs.biochemistry.novelCount > 0) {
    badges.push(`${obs.biochemistry.novelCount} novel mol${obs.biochemistry.novelCount === 1 ? '' : 's'}`);
  }
  if (obs.optics.maxLuminescence >= 0.16) {
    badges.push(`${Math.round(obs.optics.maxLuminescence * 100)}% lum`);
  } else if (obs.optics.spectralBand !== 'alabaster') {
    badges.push(obs.optics.spectralLabel);
  }
  if (obs.spatial.cascadeDrop >= 0.16) {
    badges.push(`${obs.spatial.cascadeDrop.toFixed(2)} drop`);
  } else if (obs.biochemistry.surfaceExportFlux >= 0.12) {
    badges.push('Surface export');
  }

  return {
    formLabel: sum.formLabel,
    noveltyPercent: Math.round(clamp01(novelty * 2.4) * 100),
    observables: obs,
    traitBadges: badges.slice(0, 3),
    summary: sum,
  };
}

/**
 * Unbiased first-principles selection funnel:
 * Generates an oversampled pool of mutated / recombined offspring, grows them to preview maturity,
 * filters strictly by metabolic viability (non-collapsed dividing organism with positive energy),
 * and picks `batchSize` maximally diverse phenotypes via farthest-point sampling so the human
 * player acts as the sole aesthetic selector.
 */
export function screenDiverseMutationBatch({
  primaryParentGenotype,
  secondaryParentGenotype = null,
  context = null,
  parentGeneration = 0,
  parentNodeIds = [],
  stride = 'explore',
  allowStructuralDrift = true,
  mutateChemistry = false,
  previewAge = 34,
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

  const parentRef = new Flower({
    genotype: baseGenotype.clone(),
    context: baseContext,
    generation: parentGeneration,
    maxVertices: 160,
  });
  parentRef.grow(previewAge, { terraceLight, terraceMoisture, physicsStepsPerGrow: 4 });
  parentRef.physics.step(4, { lightDirectionY: terraceLight });
  const parentObs = extractEmergentObservables(parentRef, baseContext);
  const parentVec = extractPhenotypeVector(parentRef, parentObs);

  const poolSize = Math.max(batchSize + 4, batchSize * 2 + 2);
  const pool = [];

  for (let i = 0; i < poolSize; i++) {
    const branchRng = rng.fork(`cand:${i}`);
    let childGenotype = mateGenotype
      ? Genotype.crossover(baseGenotype, mateGenotype, branchRng)
      : baseGenotype.clone();

    childGenotype = childGenotype.mutate({
      stride,
      allowStructuralDrift,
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
      maxVertices: 180,
    });
    specimen.grow(previewAge, {
      terraceLight,
      terraceMoisture,
      physicsStepsPerGrow: 4,
    });
    specimen.physics.step(4, { lightDirectionY: terraceLight });

    const obs = extractEmergentObservables(specimen, childContext);
    const vec = extractPhenotypeVector(specimen, obs);
    const novelty = phenotypeDistance(vec, parentVec);
    // Viability checks ONLY thermodynamic survival & active morphogenesis — zero shape/organ bias.
    const survivalGate = obs.metabolic.viable ? 1.0 : 0.15;
    const viability = survivalGate * (
      specimen.fitness.vitality * 0.55
      + clamp01(obs.spatial.cellCount / 24) * 0.25
      + novelty * 0.20
    );
    pool.push({
      index: i,
      flower: specimen,
      genotype: childGenotype,
      context: childContext,
      vector: vec,
      novelty,
      viability,
      obs,
    });
  }

  pool.sort((a, b) => b.viability - a.viability);
  const viablePool = pool.slice(0, Math.max(batchSize, pool.length - 2));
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
      const combined = minDist * 0.72 + cand.viability * 0.28;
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
    const meta = describeCandidateObservables(entry.flower, entry.novelty, entry.obs);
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
