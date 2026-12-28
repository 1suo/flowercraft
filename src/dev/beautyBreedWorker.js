import { forageWildGenotype } from '../data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { DeterministicRng } from '../flower/determinism.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { extractEmergentObservables } from '../flower/observables.js';

self.onmessage = (event) => {
  const t0 = performance.now();
  const data = event.data || {};
  const {
    jobId,
    variantIndex = 0,
    parentHex = null,
    mateHex = null,
    context = null,
    stride = 'explore',
    allowStructuralDrift = true,
    mutateChemistry = true,
    chemMutRate = 0.25,
    age = 80,
    seed = Date.now(),
  } = data;

  const rng = new DeterministicRng(`emergent-breed:${seed}:${jobId}:${variantIndex}`);
  let runtimeCtx = normalizeContext(
    context || BABYLON_AQUEDUCT_PRESETS[rng.int(0, BABYLON_AQUEDUCT_PRESETS.length - 1)],
  );

  let child;
  let origin = stride;
  if (!parentHex || stride === 'immigrant') {
    child = forageWildGenotype(rng.int(1, 0x7fffffff), runtimeCtx);
    origin = 'wild-forage';
  } else {
    child = Genotype.fromHexString(parentHex);
    if (mateHex && (data.parentSource === 'crossover' || variantIndex % 3 === 2)) {
      child = Genotype.crossover(child, Genotype.fromHexString(mateHex), rng);
      origin = 'crossover';
    }
    child = child.mutate({
      stride,
      allowStructuralDrift,
      rng,
    });
  }

  if (mutateChemistry && chemMutRate > 0 && rng.chance(chemMutRate)) {
    runtimeCtx = mutateContextChemistry(
      runtimeCtx,
      rng.int(1, 0x7fffffff),
      stride === 'refine' ? 0.12 : stride === 'wild' ? 0.28 : 0.20,
    );
  }

  const evalAge = Math.max(16, Math.min(240, Number(age) || 80));
  const flw = new Flower({
    genotype: child,
    context: runtimeCtx,
    maxVertices: 900,
  });
  flw.grow(evalAge, { terraceLight: 0.88, terraceMoisture: 0.9, physicsStepsPerGrow: 2 });
  const observables = extractEmergentObservables(flw, runtimeCtx);

  self.postMessage({
    jobId,
    variantIndex,
    origin,
    genotypeHex: child.toHexString(),
    geneCount: child.genes.length,
    context: toCanonicalContextObject(runtimeCtx),
    observables,
    vitality: observables.metabolic.vitality,
    durationMs: Math.round(performance.now() - t0),
  });
};
