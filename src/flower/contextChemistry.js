import { config } from '../config.js';
import { Chemical, ChemicalRegistry, elementInfo } from './chemical.js';
import { clamp, clamp01, DeterministicRng, stableHashString } from './determinism.js';

export const CONTEXT_VERSION = config.chemistry.version; // 'hg-chem-1'

// Sample a sparse, heavy-tailed atom inventory before any bonds exist.
// Each draw removes exactly one unit. Exhausted valences start a new graph.
function sampleInventory(rng, count) {
  const weights = new Map();
  const variety = rng.int(4, 8);
  while (weights.size < variety) weights.set(256 + rng.int(0, 255), 10 ** rng.range(0, 1.5));
  const atoms = [...weights.keys()];
  const total = atoms.reduce((sum, type) => sum + weights.get(type), 0);
  while (atoms.length < count) {
    let choice = rng.next() * total;
    for (const [type, weight] of weights) {
      choice -= weight;
      if (choice <= 0) { atoms.push(type); break; }
    }
  }
  return atoms;
}

function assemble(rng, inventory, limit) {
  const nodes = [];
  const free = [];
  const edges = [];
  while (inventory.length && nodes.length < limit) {
    const hosts = free.flatMap((slots, i) => Array(slots).fill(i));
    if (nodes.length && !hosts.length) break;
    const [type] = inventory.splice(rng.int(0, inventory.length - 1), 1);
    const id = nodes.length;
    nodes.push({ id, type, charge: 0 });
    free.push(elementInfo(type).valence);
    if (!id) continue;
    const a = rng.pick(hosts);
    const order = Math.min(free[a], free[id], rng.chance(0.35) ? 2 : 1);
    edges.push({ a, b: id, order });
    free[a] -= order;
    free[id] -= order;
  }
  for (let a = 0; a < nodes.length; a++) {
    for (let b = a + 2; b < nodes.length && free[a]; b++) {
      if (!free[b] || edges.some(e => e.a === a && e.b === b)) continue;
      const contrast = Math.abs(elementInfo(nodes[a].type).en - elementInfo(nodes[b].type).en);
      if (rng.chance(contrast / (4 * nodes.length))) {
        edges.push({ a, b, order: 1 });
        free[a]--;
        free[b]--;
      }
    }
  }
  return ChemicalRegistry.register(new Chemical({ nodes, edges }));
}

export function generateProceduralMolecule(rng, { minAtoms = 4, maxAtoms = 10 } = {}) {
  const count = rng.int(minAtoms, maxAtoms);
  return assemble(rng, sampleInventory(rng, count), count);
}

export function generateAqueductContext(seed = Date.now(), {
  title = '', infusionRate = config.chemistry.defaultInfusionRate,
} = {}) {
  const rng = new DeterministicRng('context:' + seed);
  const inventory = sampleInventory(rng, 32);
  const molecules = [];
  while (inventory.length) {
    molecules.push({ chemical: assemble(rng, inventory, rng.int(3, 10)), amount: 1 });
  }
  return normalizeContext({ title: title || 'Spring ' + stableHashString(seed).slice(-5).toUpperCase(),
    version: CONTEXT_VERSION, infusionRate, molecules });
}

const PRESET_DEFS = [
  { seed: 781, title: 'Highland Spring' },
  { seed: 2026, title: 'Limestone Well' },
  { seed: 405, title: 'Sunlit Cistern' },
  { seed: 912, title: 'Deep Conduit' },
];

export const BABYLON_AQUEDUCT_PRESETS = PRESET_DEFS.map(({ seed, title }) => {
  const spring = generateAqueductContext(seed, { title });
  return { ...spring, key: 'spring-' + seed, subtitle: spring.molecules.length + ' compounds · 32 sites' };
});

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
    const novel = generateProceduralMolecule(rng);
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
  if (molecules.length > 16) return null;
  return {
    context: normalizeContext({ ...context, molecules }),
    product: reaction.products[0],
    products: reaction.products,
    energyDelta: reaction.energyDelta,
  };
}
