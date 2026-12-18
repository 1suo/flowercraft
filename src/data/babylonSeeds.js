import { DeterministicRng } from '../flower/determinism.js';
import { Genotype } from '../flower/genotype.js';

// Each genome samples its own nucleotide frequencies. No species name, color,
// organ or preferred habitat is encoded in the founder catalogue.
export function buildFounderLineages(seed = 2026) {
  const rng = new DeterministicRng('founders:' + seed);
  return Array.from({ length: 6 }, (_, index) => {
    const pool = Array.from('ATCG');
    for (let i=0;i<6;i++) pool.push(rng.pick(pool));
    const genes = Array.from({ length: rng.int(12,28) }, () =>
      Array.from({ length: rng.int(14,32)*2 }, () => rng.pick(pool)).join(''));
    const genotype = new Genotype(genes);
    return {
      seedKey: 'founder-' + index,
      name: 'Seed ' + String(index+1).padStart(2,'0'),
      genotypeHex: genotype.toHexString(),
    };
  });
}
