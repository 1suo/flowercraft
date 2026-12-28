import { writeFileSync } from 'node:fs';
import { forageWildGenotype } from '../src/data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  toCanonicalContextObject,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { Flower } from '../src/flower/flower.js';
import { Genotype } from '../src/flower/genotype.js';
import { extractEmergentObservables } from '../src/flower/observables.js';

const args = process.argv.slice(2);
const readArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? Number(args[idx + 1]) : fallback;
};
const readStrArg = (flag, fallback = null) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const generations = Math.max(1, readArg('--generations', 8));
const batchSize = Math.max(2, readArg('--batch', 12));
const evalAge = Math.max(16, readArg('--age', 64));
const seed = readArg('--seed', 2026);
const outPath = readStrArg('--out', null);

const rng = new DeterministicRng(`emergent-evolution:${seed}`);
const archive = new Map();

function evaluateCandidate(genotype, context, gen) {
  const flw = new Flower({ genotype, context, maxVertices: 600 });
  flw.grow(evalAge, { terraceLight: 0.88, terraceMoisture: 0.9, physicsStepsPerGrow: 2 });
  const obs = extractEmergentObservables(flw, context);
  if (!obs.metabolic.viable) return false;
  const nicheKey = `${obs.optics.spectralBand}:n${Math.min(4, obs.biochemistry.novelCount)}:h${Math.min(3, Math.floor(obs.spatial.height * 3))}`;
  const score = obs.metabolic.vitality * 0.55 + Math.min(1, obs.biochemistry.novelCount / 4) * 0.25 + Math.min(1, obs.spatial.cellCount / 120) * 0.20;
  const prev = archive.get(nicheKey);
  if (!prev || score > prev.score) {
    archive.set(nicheKey, {
      nicheKey,
      generation: gen,
      score: Number(score.toFixed(4)),
      genotypeHex: genotype.toHexString(),
      context: toCanonicalContextObject(context),
      observables: obs,
    });
    return true;
  }
  return false;
}

for (let i = 0; i < batchSize; i++) {
  const ctx = BABYLON_AQUEDUCT_PRESETS[i % BABYLON_AQUEDUCT_PRESETS.length];
  const g = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
  evaluateCandidate(g, ctx, 0);
}

for (let gen = 1; gen <= generations; gen++) {
  const elites = [...archive.values()];
  for (let b = 0; b < batchSize; b++) {
    const pA = elites.length ? rng.pick(elites) : null;
    let child = pA ? Genotype.fromHexString(pA.genotypeHex) : forageWildGenotype(rng.int(1, 0x7fffffff));
    if (elites.length >= 2 && rng.chance(0.45)) {
      const pB = rng.pick(elites);
      child = Genotype.crossover(child, Genotype.fromHexString(pB.genotypeHex), rng);
    }
    const stride = rng.chance(0.3) ? 'refine' : rng.chance(0.75) ? 'explore' : 'wild';
    child = child.mutate({ stride, allowStructuralDrift: true, rng });
    let ctx = pA ? pA.context : BABYLON_AQUEDUCT_PRESETS[b % BABYLON_AQUEDUCT_PRESETS.length];
    if (rng.chance(0.25)) {
      ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.2);
    }
    evaluateCandidate(child, ctx, gen);
  }
  process.stderr.write(`Gen ${gen}/${generations}: ${archive.size} emergent niches\n`);
}

const summary = {
  seed,
  generations,
  evalAge,
  occupiedNiches: archive.size,
  elites: [...archive.values()].sort((a, b) => b.score - a.score),
};

if (outPath) {
  writeFileSync(outPath, JSON.stringify(summary, null, 2));
}
console.log(`Emergent evolution complete: ${archive.size} niches discovered.`);
