import { BABYLON_AQUEDUCT_PRESETS } from '../flower/contextChemistry.js';
import { Genotype } from '../flower/genotype.js';

/**
 * Curated founder lineages for the Hanging Gardens of Babylon.
 * Each founder starts from pure `hg01` GeneVM bytecode tuned for a distinct terrace niche,
 * ready to cross-pollinate, mutate, and evolve across seasons.
 */
export function buildFounderLineages() {
  const archetypes = [
    {
      seedKey: 'ishtar-star-crown',
      name: 'Ishtar Star Lotus',
      archetype: 'star-lotus',
      seed: 1081,
      preferredTier: 3,
      presetKey: 'solar-nectar',
      note: 'Sun-loving crown blossom synthesizing rich flavylium magenta & saffron corollas.',
    },
    {
      seedKey: 'babylon-solar-palm',
      name: 'Marduk Solar Frond',
      archetype: 'arch-palm',
      seed: 2049,
      preferredTier: 3,
      presetKey: 'euphrates-spring',
      note: 'Phototropic upright canopy frond engineered for apex solar capture.',
    },
    {
      seedKey: 'euphrates-weeping-vine',
      name: 'Euphrates Hanging Vine',
      archetype: 'hanging-vine',
      seed: 3317,
      preferredTier: 2,
      presetKey: 'euphrates-spring',
      note: 'Negative-tropism cascading tendrils that spill gracefully over carved stone ledges.',
    },
    {
      seedKey: 'chaldean-lapis-fern',
      name: 'Chaldean Lapis Fern',
      archetype: 'lapis-fern',
      seed: 4471,
      preferredTier: 2,
      presetKey: 'ishtar-lapis',
      note: 'Spiral phyllotaxis fern chelating copper into luminous lapis-cyan leaves.',
    },
    {
      seedKey: 'akitu-coral-plume',
      name: 'Akitu Coral Plume',
      archetype: 'balanced',
      seed: 5593,
      preferredTier: 1,
      presetKey: 'ishtar-lapis',
      note: 'Paludarium waterline shrub thriving on downstream mineral runoff.',
    },
    {
      seedKey: 'nocturne-canal-moss',
      name: 'Nocturne Canal Calyx',
      archetype: 'hanging-vine',
      seed: 6733,
      preferredTier: 1,
      presetKey: 'moonlit-canal',
      note: 'Shade-adapted bioluminescent bog flora glowing beside the sanctuary canal.',
    },
  ];

  return archetypes.map((item) => {
    const genotype = Genotype.createArchetype(item.archetype, item.seed);
    const context = BABYLON_AQUEDUCT_PRESETS.find((p) => p.key === item.presetKey) || BABYLON_AQUEDUCT_PRESETS[0];
    return {
      ...item,
      genotypeHex: genotype.toHexString(),
      context,
    };
  });
}
