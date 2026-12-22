import { evaluateGenotypeOntogenyGraph, normalizeSelectionConfig } from '../flower/aestheticFitness.js';
import {
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { DeterministicRng } from '../flower/determinism.js';
import { Genotype } from '../flower/genotype.js';

self.onmessage = (event) => {
  const {
    jobId,
    parentHex,
    mateHex,
    context,
    selectionConfig,
    variantIndex,
    seed,
  } = event.data;

  const rng = new DeterministicRng(`live-breed:${seed}:${variantIndex}`);
  const cfg = normalizeSelectionConfig(selectionConfig);
  let child = Genotype.fromHexString(parentHex);
  let origin = 'refine';

  if (mateHex && variantIndex % 4 === 3) {
    child = Genotype.crossover(child, Genotype.fromHexString(mateHex), rng);
    origin = 'crossover';
  }

  const lockShape = variantIndex === 1 || variantIndex === 5;
  const lockColor = variantIndex === 2 || variantIndex === 6;
  const stride = variantIndex < 4 ? 'refine' : variantIndex < 7 ? 'explore' : 'wild';

  child = child.mutate({
    stride,
    lockShape,
    lockColor,
    rng,
  });

  if (lockShape) origin = `${origin}+color-polish`;
  else if (lockColor) origin = `${origin}+morph-polish`;
  else if (stride !== 'refine') origin = stride;

  let runtimeCtx = normalizeContext(context);
  if (lockShape || rng.chance(0.35)) {
    runtimeCtx = mutateContextChemistry(
      runtimeCtx,
      rng.int(1, 0x7fffffff),
      stride === 'refine' ? 0.12 : 0.22,
    );
  }
  const canonicalCtx = toCanonicalContextObject(runtimeCtx);

  const res = evaluateGenotypeOntogenyGraph({
    genotype: child,
    context: runtimeCtx,
    selectionConfig: cfg,
    earlyReject: false,
  });

  self.postMessage({
    jobId,
    variantIndex,
    origin,
    genotypeHex: child.toHexString(),
    geneCount: child.genes.length,
    context: canonicalCtx,
    score: res.score,
    unfoldingBonus: res.unfoldingBonus,
    mature: res.mature,
    ontogenyTrace: res.ontogenyTrace,
  });
};
