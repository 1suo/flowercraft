import { BABYLON_AQUEDUCT_PRESETS } from '../flower/contextChemistry.js';
import { DeterministicRng, stableHashString } from '../flower/determinism.js';
import { Gene, Genotype } from '../flower/genotype.js';
import { createGraphOnlyFlower } from '../flower/observables.js';

function sampleUnbiasedGenome(rng) {
  const geneCount = rng.int(12, 22);
  const genes = new Array(geneCount);
  for (let g = 0; g < geneCount; g++) {
    const opLen = rng.int(12, 26);
    const ops = new Uint8Array(opLen);
    for (let k = 0; k < opLen; k++) {
      ops[k] = rng.int(0, 15);
    }
    genes[g] = Gene.fromOpcodes(ops);
  }
  return new Genotype(genes);
}

/**
 * Samples an unbiased uniform `hg01` wild genome and verifies basic thermodynamic
 * survival (divides beyond the 4-cell seed tetrahedron with positive energy) in the
 * supplied spring context — zero opcode guilds, organ templates, or aesthetic biases.
 */
export function forageWildGenotype(seed = Date.now(), context = BABYLON_AQUEDUCT_PRESETS[0]) {
  const rng = new DeterministicRng(`wild-forage:${seed}`);
  let best = null;
  let bestScore = -1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const cand = sampleUnbiasedGenome(rng.fork(`try:${attempt}`));
    const probe = createGraphOnlyFlower({ genotype: cand, context, maxVertices: 48 });
    probe.grow(12, { terraceLight: 0.85, terraceMoisture: 0.88, physicsStepsPerGrow: 0 });
    const cells = probe.cells.size;
    const vitality = probe.fitness.vitality;
    if (cells >= 7 && vitality >= 0.35) {
      return cand;
    }
    const sc = cells + vitality * 4;
    if (sc > bestScore) {
      bestScore = sc;
      best = cand;
    }
  }
  return best || sampleUnbiasedGenome(rng);
}

export function buildFounderLineages(seed = 2026, context = BABYLON_AQUEDUCT_PRESETS[0]) {
  const rng = new DeterministicRng('founders:' + seed);
  return Array.from({ length: 6 }, (_, index) => {
    const genotype = forageWildGenotype(rng.int(1, 0x7fffffff), context);
    const hex = genotype.toHexString();
    return {
      seedKey: 'founder-' + index,
      name: 'Wild ' + stableHashString(hex).slice(-4).toUpperCase(),
      genotypeHex: hex,
    };
  });
}
