import { config } from '../config.js';
import { Chemical, ChemicalRegistry, ELEMENTS, resolveElementZ } from './chemical.js';
import { clamp, clamp01, DeterministicRng, stableHashString } from './determinism.js';

export const CONTEXT_VERSION = config.chemistry.version; // 'hg-chem-1'

function makeMol(id, name, atomSymbols, edgeTuples, charges = {}) {
  const nodes = atomSymbols.map((sym, idx) => ({
    id: idx,
    type: resolveElementZ(sym),
    charge: charges[idx] || 0,
  }));
  const edges = edgeTuples.map(([a, b, order = 1]) => ({ a, b, order }));
  return ChemicalRegistry.register(new Chemical({ id, name, nodes, edges }));
}

function buildPresetContexts() {
  // Common foundational molecules
  const water = makeMol('mol_water', 'Aqua Euphrates', ['O', 'H', 'H'], [[0, 1, 1], [0, 2, 1]]);
  const silicate = makeMol('mol_silicate', 'Terracotta Silicate', ['Si', 'O', 'O', 'H', 'H'], [[0, 1, 2], [0, 2, 1], [2, 3, 1], [0, 4, 1]]);
  const pyrrole = makeMol(
    'mol_pyrrole',
    'Pyrrole Precursor',
    ['N', 'C', 'C', 'C', 'C', 'H'],
    [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 0, 1], [0, 5, 1]],
  );
  const mgChlorin = makeMol(
    'mol_mg_chlorin',
    'Chlorin Emerald',
    ['Mg', 'N', 'N', 'C', 'C', 'C', 'C', 'O'],
    [[0, 1, 1], [0, 2, 1], [1, 3, 2], [3, 4, 1], [4, 2, 2], [2, 5, 1], [5, 6, 2], [6, 1, 1], [4, 7, 2]],
  );
  const flavylium = makeMol(
    'mol_flavylium',
    'Ishtar Rose Flavylium',
    ['O', 'C', 'C', 'C', 'C', 'C', 'O', 'H'],
    [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [3, 6, 1], [6, 7, 1]],
    { 0: 1 },
  );
  const carotene = makeMol(
    'mol_saffron',
    'Babylon Saffron Polyene',
    ['C', 'C', 'C', 'C', 'C', 'C', 'O', 'H'],
    [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 6, 2], [0, 7, 1]],
  );
  const cuAzurin = makeMol(
    'mol_cu_lapis',
    'Lapis Azurin Complex',
    ['Cu', 'N', 'N', 'S', 'C', 'C', 'C'],
    [[0, 1, 1], [0, 2, 1], [0, 3, 1], [1, 4, 2], [4, 5, 1], [5, 2, 2], [3, 6, 1]],
  );
  const luciferin = makeMol(
    'mol_luciferin',
    'Nocturne Thiazole',
    ['P', 'O', 'S', 'N', 'C', 'C', 'C'],
    [[0, 1, 2], [0, 4, 1], [4, 2, 1], [2, 5, 1], [5, 3, 2], [3, 6, 1], [6, 4, 2]],
  );
  const fePhenolic = makeMol(
    'mol_fe_amber',
    'Cedar Iron Tannin',
    ['Fe', 'O', 'O', 'C', 'C', 'C', 'C'],
    [[0, 1, 1], [0, 2, 1], [1, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 2, 1]],
  );
  const phosphate = makeMol(
    'mol_phosphate',
    'Vital Phosphate',
    ['P', 'O', 'O', 'O', 'H', 'H'],
    [[0, 1, 2], [0, 2, 1], [0, 3, 1], [2, 4, 1], [3, 5, 1]],
  );

  return [
    {
      key: 'euphrates-spring',
      title: 'Euphrates Spring',
      subtitle: 'Balanced river minerals, emerald chlorin & rose blossoms',
      version: CONTEXT_VERSION,
      infusionRate: 0.28,
      molecules: [
        { chemical: water, amount: 2.6 },
        { chemical: mgChlorin, amount: 1.45 },
        { chemical: pyrrole, amount: 1.2 },
        { chemical: flavylium, amount: 0.95 },
        { chemical: silicate, amount: 0.85 },
        { chemical: phosphate, amount: 0.9 },
      ],
    },
    {
      key: 'ishtar-lapis',
      title: 'Ishtar Lapis Cistern',
      subtitle: 'Copper-azurin cyan luminescence & golden polyene stars',
      version: CONTEXT_VERSION,
      infusionRate: 0.30,
      molecules: [
        { chemical: water, amount: 2.3 },
        { chemical: cuAzurin, amount: 1.65 },
        { chemical: mgChlorin, amount: 1.05 },
        { chemical: carotene, amount: 1.15 },
        { chemical: luciferin, amount: 0.95 },
        { chemical: pyrrole, amount: 0.9 },
      ],
    },
    {
      key: 'solar-nectar',
      title: 'Solar Hanging Wine',
      subtitle: 'High-energy anthocyanins, saffron polyenes & warm cedar',
      version: CONTEXT_VERSION,
      infusionRate: 0.32,
      molecules: [
        { chemical: water, amount: 2.1 },
        { chemical: flavylium, amount: 1.75 },
        { chemical: carotene, amount: 1.5 },
        { chemical: mgChlorin, amount: 1.1 },
        { chemical: fePhenolic, amount: 0.85 },
        { chemical: phosphate, amount: 1.0 },
      ],
    },
    {
      key: 'moonlit-canal',
      title: 'Moonlit Paludarium',
      subtitle: 'Bioluminescent thiazoles, deep jade moss & bog minerals',
      version: CONTEXT_VERSION,
      infusionRate: 0.26,
      molecules: [
        { chemical: water, amount: 2.8 },
        { chemical: luciferin, amount: 1.7 },
        { chemical: cuAzurin, amount: 1.25 },
        { chemical: mgChlorin, amount: 1.35 },
        { chemical: fePhenolic, amount: 0.9 },
        { chemical: silicate, amount: 0.8 },
      ],
    },
  ];
}

export const BABYLON_AQUEDUCT_PRESETS = buildPresetContexts();

/**
 * Generates a connected, valence-valid procedural molecule from a seeded RNG.
 */
export function generateProceduralMolecule(rng, {
  minAtoms = 4,
  maxAtoms = 10,
  conjugationBias = 0.45,
  metalProbability = 0.25,
  heteroBias = 0.35,
} = {}) {
  const count = rng.int(minAtoms, maxAtoms);
  const nodes = [];
  const remainingValence = [];

  for (let i = 0; i < count; i++) {
    let z = 6; // Carbon backbone
    if (i === 0 && rng.chance(metalProbability)) {
      z = rng.pick([12, 29, 26]); // Mg, Cu, Fe
    } else if (rng.chance(heteroBias)) {
      z = rng.pick([7, 8, 15, 16, 14]);
    } else if (i > 2 && rng.chance(0.22)) {
      z = 1; // Terminal H
    }
    const charge = (z === 8 || z === 7) && rng.chance(0.12) ? 1 : 0;
    nodes.push({ id: i, type: z, charge });
    remainingValence.push(Math.max(1, ELEMENTS[z].valence + charge));
  }

  const edges = [];
  const hasEdge = new Set();

  // Build spanning tree first so molecule is guaranteed connected
  for (let i = 1; i < count; i++) {
    const candidates = [];
    for (let j = 0; j < i; j++) {
      if (remainingValence[j] > 0) candidates.push(j);
    }
    const parent = candidates.length ? rng.pick(candidates) : i - 1;
    const canDouble = remainingValence[parent] >= 2 && remainingValence[i] >= 2
      && nodes[parent].type !== 1 && nodes[i].type !== 1;
    const order = canDouble && rng.chance(conjugationBias) ? 2 : 1;
    edges.push({ a: parent, b: i, order });
    hasEdge.add(`${parent}:${i}`);
    remainingValence[parent] = Math.max(0, remainingValence[parent] - order);
    remainingValence[i] = Math.max(0, remainingValence[i] - order);
  }

  // Optional ring closure if open valences remain
  if (count >= 5 && rng.chance(0.55)) {
    for (let tries = 0; tries < 6; tries++) {
      const a = rng.int(0, count - 2);
      const b = rng.int(a + 1, count - 1);
      if (nodes[a].type === 1 || nodes[b].type === 1) continue;
      if (remainingValence[a] >= 1 && remainingValence[b] >= 1 && !hasEdge.has(`${a}:${b}`)) {
        edges.push({ a, b, order: 1 });
        hasEdge.add(`${a}:${b}`);
        remainingValence[a]--;
        remainingValence[b]--;
        break;
      }
    }
  }

  return ChemicalRegistry.register(new Chemical({ nodes, edges }));
}

/**
 * Generates a full Aqueduct Chemical Context envelope (`hg-chem-1`).
 */
export function generateAqueductContext(seed = Date.now(), {
  title = '',
  speciesCount = 6,
  infusionRate = config.chemistry.defaultInfusionRate,
  solarConjugation = 0.5,
  mineralRichness = 0.35,
} = {}) {
  const rng = new DeterministicRng(seed);
  const water = BABYLON_AQUEDUCT_PRESETS[0].molecules[0].chemical;
  const byKey = new Map([[water.getStructuralKey(), { chemical: water, amount: Number(rng.range(2.0, 2.9).toFixed(3)) }]]);

  // Always include at least one Mg/photosynthetic driver so baseline plants can photosynthesize
  const photoMol = generateProceduralMolecule(rng, {
    minAtoms: 6,
    maxAtoms: 9,
    conjugationBias: clamp01(0.45 + solarConjugation * 0.35),
    metalProbability: 0.85,
    heteroBias: 0.45,
  });
  byKey.set(photoMol.getStructuralKey(), {
    chemical: photoMol,
    amount: Number(rng.range(1.1, 1.75).toFixed(3)),
  });

  let guard = 0;
  while (byKey.size < clamp(speciesCount, 3, 10) && guard < 24) {
    guard++;
    const mol = generateProceduralMolecule(rng, {
      minAtoms: 4,
      maxAtoms: 10,
      conjugationBias: clamp01(solarConjugation),
      metalProbability: clamp01(mineralRichness * 0.55),
      heteroBias: clamp01(0.28 + mineralRichness * 0.35),
    });
    const key = mol.getStructuralKey();
    if (byKey.has(key)) {
      byKey.get(key).amount = Number((byKey.get(key).amount + 0.45).toFixed(3));
    } else {
      byKey.set(key, {
        chemical: mol,
        amount: Number(rng.range(0.7, 1.65).toFixed(3)),
      });
    }
  }

  const hashTag = stableHashString(String(seed)).slice(0, 4).toUpperCase();
  return normalizeContext({
    title: title || `Aqueduct Brew #${hashTag}`,
    version: CONTEXT_VERSION,
    infusionRate: Number(clamp(infusionRate, 0.05, 0.95).toFixed(3)),
    molecules: [...byKey.values()],
  });
}

/**
 * Normalizes any context representation (runtime or serialized JSON) into a canonical runtime object.
 */
export function normalizeContext(raw) {
  if (!raw) return normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]);

  // Legacy array envelope fallback if an array of { molecule, amount } is passed
  if (Array.isArray(raw)) {
    const entries = raw
      .map((entry) => {
        const molData = entry?.chemical || entry?.molecule || entry;
        const chem = molData instanceof Chemical ? ChemicalRegistry.register(molData) : Chemical.deserialize(molData);
        const amount = clamp(Number(entry?.amount ?? entry?.quantity ?? 1) || 1, 0.01, 32);
        return { chemical: chem, amount: Number(amount.toFixed(4)) };
      })
      .filter((e) => e.chemical.atomCount > 0);
    return {
      key: 'custom',
      title: 'Custom Infusion',
      subtitle: 'Imported chemical context',
      version: CONTEXT_VERSION,
      infusionRate: config.chemistry.defaultInfusionRate,
      molecules: entries.length ? entries : normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]).molecules,
    };
  }

  const merged = new Map();
  const list = Array.isArray(raw.molecules) ? raw.molecules : [];
  for (const item of list) {
    const molSource = item?.chemical || item?.molecule || item;
    const chem = molSource instanceof Chemical ? ChemicalRegistry.register(molSource) : Chemical.deserialize(molSource);
    if (!chem || chem.atomCount === 0) continue;
    const amt = clamp(Number(item?.amount ?? item?.quantity ?? 1) || 1, 0.01, 32);
    const sk = chem.getStructuralKey();
    if (merged.has(sk)) {
      merged.get(sk).amount = Number(clamp(merged.get(sk).amount + amt, 0.01, 32).toFixed(4));
    } else {
      merged.set(sk, { chemical: chem, amount: Number(amt.toFixed(4)) });
    }
  }

  const molecules = [...merged.values()].sort((a, b) =>
    a.chemical.getStructuralKey().localeCompare(b.chemical.getStructuralKey()),
  );

  if (molecules.length === 0) {
    return normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]);
  }

  return {
    key: String(raw.key || 'custom'),
    title: String(raw.title || 'Aqueduct Infusion').slice(0, 64),
    subtitle: String(raw.subtitle || '').slice(0, 120),
    version: CONTEXT_VERSION,
    infusionRate: Number(clamp(Number(raw.infusionRate) || config.chemistry.defaultInfusionRate, 0.05, 0.95).toFixed(3)),
    molecules,
  };
}

/**
 * Produces an exact, deterministic canonical object & JSON string for content-addressed SHA-256 hashing & TON storage.
 */
export function toCanonicalContextObject(rawContext) {
  const ctx = normalizeContext(rawContext);
  return {
    version: CONTEXT_VERSION,
    title: ctx.title,
    infusionRate: ctx.infusionRate,
    molecules: ctx.molecules.map(({ chemical, amount }) => ({
      id: chemical.id,
      name: chemical.name,
      formula: chemical.formula,
      amount: Number(amount.toFixed(4)),
      nodes: chemical.nodes.map((n) => ({ id: n.id, type: n.type, charge: n.charge })),
      edges: chemical.edges.map((e) => ({ a: e.a, b: e.b, order: e.order })),
    })),
  };
}

export function serializeCanonicalContext(rawContext) {
  return JSON.stringify(toCanonicalContextObject(rawContext));
}

export function deserializeCanonicalContext(serialized) {
  const parsed = typeof serialized === 'string' ? JSON.parse(serialized) : serialized;
  return normalizeContext(parsed);
}

/**
 * Gently mutates an aqueduct context for environmental drift or hybrid selection experiments.
 */
export function mutateContextChemistry(rawContext, seed = Date.now(), intensity = 0.25) {
  const ctx = normalizeContext(rawContext);
  const rng = new DeterministicRng(seed);
  const nextMolecules = ctx.molecules.map(({ chemical, amount }) => ({
    chemical,
    amount: Number(clamp(amount * (1 + rng.range(-intensity, intensity)), 0.15, 8.0).toFixed(3)),
  }));

  if (rng.chance(0.55) && nextMolecules.length < 8) {
    const novel = generateProceduralMolecule(rng, {
      minAtoms: 5,
      maxAtoms: 9,
      conjugationBias: 0.55,
      metalProbability: 0.35,
      heteroBias: 0.4,
    });
    nextMolecules.push({
      chemical: novel,
      amount: Number(rng.range(0.6, 1.35).toFixed(3)),
    });
  }

  return normalizeContext({
    key: 'mutated',
    title: `${ctx.title.replace(/\s*\+\d+$/, '')} +`,
    subtitle: 'Evolved aqueduct chemistry',
    infusionRate: clamp(ctx.infusionRate + rng.range(-0.04, 0.04), 0.08, 0.8),
    molecules: nextMolecules,
  });
}

export function summarizeContextSpectrum(rawContext) {
  const ctx = normalizeContext(rawContext);
  let totalAmount = 0;
  let photo = 0;
  let lum = 0;
  let energy = 0;
  let mineral = 0;
  const swatches = [];

  for (const { chemical, amount } of ctx.molecules) {
    totalAmount += amount;
    photo += chemical.traits.photosynthetic * amount;
    lum += chemical.traits.luminescence * amount;
    energy += chemical.traits.energyDensity * amount;
    mineral += (chemical.traits.metalCount > 0 ? 1 : chemical.traits.rigidity * 0.5) * amount;
    swatches.push({
      id: chemical.id,
      name: chemical.name,
      formula: chemical.formula,
      amount,
      rgb: chemical.optics.rgb,
      chromophore: chemical.optics.chromophore,
    });
  }

  const denom = Math.max(0.001, totalAmount);
  return {
    title: ctx.title,
    infusionRate: ctx.infusionRate,
    speciesCount: ctx.molecules.length,
    photosyntheticPotential: clamp01(photo / denom),
    bioluminescence: clamp01(lum / denom),
    energyRichness: clamp01(energy / denom),
    mineralRigidity: clamp01(mineral / denom),
    swatches: swatches.sort((a, b) => (b.chromophore * b.amount) - (a.chromophore * a.amount)),
  };
}

/** One graph reaction in the finite spring. Use fixed-point units so normalization
 * cannot round a depleted reactant back into existence or clip a full product. */
export function reactSpring(context, indexA, indexB, mode) {
  const unary = mode === 'cyclize' || mode === 'cleave';
  if (!unary && mode !== 'condense' && mode !== 'chelate') return null;
  const stock = context.molecules;
  const a = stock[indexA];
  const b = unary ? null : stock[indexB];
  if (!a || (!unary && !b)) return null;
  const reaction = ChemicalRegistry.react(a.chemical, b?.chemical, mode);
  if (!reaction?.products.length) return null;

  const units = (entry) => Math.round(entry.amount * 10000);
  const extent = Math.min(9500, Math.floor(units(a) / (a === b ? 2 : 1)), b ? units(b) : Infinity);
  if (extent < 100) return null;
  const balance = new Map(stock.map(m => [m.chemical.getStructuralKey(), { chemical: m.chemical, units: units(m) }]));
  for (const input of [a, b]) {
    if (input) balance.get(input.chemical.getStructuralKey()).units -= extent;
  }
  for (const chemical of reaction.products) {
    const key = chemical.getStructuralKey();
    const entry = balance.get(key) ?? { chemical, units: 0 };
    entry.units += extent;
    balance.set(key, entry);
  }
  const molecules = [];
  for (const { chemical, units } of balance.values()) {
    if (!units) continue;
    if (units < 100 || units > 320000) return null;
    molecules.push({ chemical, amount: units / 10000 });
  }
  return { context: normalizeContext({ ...context, molecules }), product: reaction.products[0] };
}
