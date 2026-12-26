import {
  buildRegulatorySeedGenotype,
  evaluateGenotypeOntogenyGraph,
  normalizeSelectionConfig,
} from '../flower/aestheticFitness.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { DeterministicRng } from '../flower/determinism.js';
import { Genotype } from '../flower/genotype.js';

self.onmessage = (event) => {
  const t0 = performance.now();
  const data = event.data || {};
  const mode = data.mode || 'breed';
  const cfg = normalizeSelectionConfig(data.selectionConfig);

  if (mode === 'evolve') {
    const {
      jobId,
      workerIndex = 0,
      parentHex = null,
      mateHex = null,
      context = null,
      parentSource = 'elites',
      stride = 'explore',
      traitLock = 'free',
      climaxAge = 330,
      chemMutRate = 0.25,
      earlyReject = true,
      seed = Date.now(),
    } = data;

    const rng = new DeterministicRng(`live-evolve:${workerIndex}:${seed}:${jobId}`);
    let child;
    let origin = stride;

    if (parentSource === 'immigrant' || stride === 'immigrant' || !parentHex) {
      child = buildRegulatorySeedGenotype(rng);
      origin = 'immigrant';
    } else {
      child = Genotype.fromHexString(parentHex);
      if (parentSource === 'crossover' && mateHex) {
        child = Genotype.crossover(child, Genotype.fromHexString(mateHex), rng);
        origin = 'crossover';
      } else {
        origin = parentSource === 'current' ? `cur-${stride}` : stride;
      }

      const lockShape = traitLock === 'lock-shape';
      const lockColor = traitLock === 'lock-color';
      const effStride = stride === 'immigrant' ? 'wild' : stride;
      child = child.mutate({
        stride: effStride,
        lockShape,
        lockColor,
        rng,
      });
      if (lockShape) origin += '+color';
      else if (lockColor) origin += '+morph';
    }

      const mutateChem = data.mutateChemistry !== false && chemMutRate > 0;
      let runtimeCtx = normalizeContext(
        context || BABYLON_AQUEDUCT_PRESETS[rng.int(0, BABYLON_AQUEDUCT_PRESETS.length - 1)],
      );
      if (mutateChem && rng.chance(chemMutRate)) {
        runtimeCtx = mutateContextChemistry(
          runtimeCtx,
          rng.int(1, 0x7fffffff),
          stride === 'refine' ? 0.12 : stride === 'wild' ? 0.28 : 0.20,
        );
      }
    const canonicalCtx = toCanonicalContextObject(runtimeCtx);

    const effAge = Math.max(85, Number(climaxAge) || 330);
    const maxVertices = effAge >= 480 ? 2150 : effAge >= 280 ? 1450 : 820;
    const res = evaluateGenotypeOntogenyGraph({
      genotype: child,
      context: runtimeCtx,
      selectionConfig: cfg,
      matureAge: effAge,
      maxVertices,
      physicsStepsPerGrow: 0,
      earlyReject: Boolean(earlyReject && stride !== 'refine'),
    });

    self.postMessage({
      mode: 'evolve',
      jobId,
      workerIndex,
      earlyRejected: res.earlyRejected,
      origin,
      climaxAge: effAge,
      presetId: cfg.id,
      genotypeHex: child.toHexString(),
      geneCount: child.genes.length,
      context: canonicalCtx,
      score: res.score,
      unfoldingBonus: res.unfoldingBonus,
      mature: res.mature,
      ontogenyTrace: res.ontogenyTrace,
      durationMs: Math.round(performance.now() - t0),
    });
    return;
  }

  // Default: single-batch `Breed 8` mode
  const {
    jobId,
    parentHex,
    mateHex,
    context,
    variantIndex,
    seed,
    mutateChemistry = true,
    chemMutRate = 0.35,
  } = data;

  const rng = new DeterministicRng(`live-breed:${seed}:${variantIndex}`);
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
  if (mutateChemistry && chemMutRate > 0 && (lockShape || rng.chance(chemMutRate))) {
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
    mode: 'breed',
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
    durationMs: Math.round(performance.now() - t0),
  });
};
