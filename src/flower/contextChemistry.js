import { config } from '../config.js';
import { Chemical, ChemicalRegistry, elementInfo } from './chemical.js';
import { clamp, clamp01, DeterministicRng } from './determinism.js';

export const CONTEXT_VERSION = config.chemistry.version; // 'hg-chem-1'

// Sample a sparse, heavy-tailed 8-bit pseudo-atom inventory (codes 256..511) before any bonds exist.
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
      if (!free[b] || edges.some((e) => e.a === a && e.b === b)) continue;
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

/**
 * Derives an emergent optical & physical signature from an array of `{ chemical, amount }`
 * entries with zero hardcoded chemical names or fixed templates.
 */
export function describeSpringSignature(molecules = []) {
  let totalAmount = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let mobSum = 0;
  let rigSum = 0;
  let photoSum = 0;
  let chromoSum = 0;
  let reactSum = 0;
  let siteTotal = 0;

  for (const entry of molecules) {
    const chem = entry?.chemical || entry;
    const amt = Math.max(0, Number(entry?.amount ?? 1) || 0);
    if (!chem || !(amt > 0)) continue;
    totalAmount += amt;
    siteTotal += Math.round(chem.atomCount * amt);
    const rgb = chem.optics?.rgb || [0.5, 0.5, 0.5];
    const w = amt * (0.25 + (chem.optics?.chromophore || 0));
    rSum += rgb[0] * w;
    gSum += rgb[1] * w;
    bSum += rgb[2] * w;
    mobSum += (chem.traits?.mobility || 0) * amt;
    rigSum += (chem.traits?.rigidity || 0) * amt;
    photoSum += (chem.traits?.photosynthetic || 0) * amt;
    chromoSum += (chem.optics?.chromophore || 0) * amt;
    reactSum += (chem.traits?.reactivity || 0) * amt;
  }

  const denom = Math.max(1e-4, totalAmount);
  const wSum = Math.max(1e-4, molecules.reduce((s, e) => {
    const chem = e?.chemical || e;
    const amt = Math.max(0, Number(e?.amount ?? 1) || 0);
    return s + amt * (0.25 + (chem?.optics?.chromophore || 0));
  }, 0));
  const rgb = [clamp01(rSum / wSum), clamp01(gSum / wSum), clamp01(bSum / wSum)];
  const maxC = Math.max(rgb[0], rgb[1], rgb[2]);
  const minC = Math.min(rgb[0], rgb[1], rgb[2]);
  const chroma = maxC - minC;

  let hueName = 'Clear';
  if (chroma >= 0.07) {
    let hue = 0;
    if (maxC === rgb[0]) hue = 60 * (((rgb[1] - rgb[2]) / chroma) % 6);
    else if (maxC === rgb[1]) hue = 60 * ((rgb[2] - rgb[0]) / chroma + 2);
    else hue = 60 * ((rgb[0] - rgb[1]) / chroma + 4);
    if (hue < 0) hue += 360;
    if (hue < 24 || hue >= 332) hueName = 'Crimson';
    else if (hue < 72) hueName = 'Amber';
    else if (hue < 162) hueName = 'Emerald';
    else if (hue < 204) hueName = 'Cyan';
    else if (hue < 262) hueName = 'Cobalt';
    else hueName = 'Violet';
  }

  const mobility = clamp01(mobSum / denom);
  const rigidity = clamp01(rigSum / denom);
  const photosynthetic = clamp01(photoSum / denom);
  const chromophore = clamp01(chromoSum / denom);
  const reactivity = clamp01(reactSum / denom);

  let phaseName = 'Solute';
  if (rigidity >= 0.34) phaseName = 'Ringed';
  else if (reactivity >= 0.42) phaseName = 'Reactive';
  else if (mobility >= 0.62) phaseName = 'Mobile';
  else if (photosynthetic >= 0.32) phaseName = 'Resonant';

  return {
    title: `${hueName} ${phaseName} Spring`,
    subtitle: `${molecules.length} species · ${siteTotal} sites`,
    rgb,
    mobility,
    rigidity,
    photosynthetic,
    chromophore,
    reactivity,
  };
}

export function generateAqueductContext(seed = Date.now(), {
  title = '',
  key = '',
  infusionRate = config.chemistry.defaultInfusionRate,
} = {}) {
  const rng = new DeterministicRng('context:' + seed);
  const inventory = sampleInventory(rng, 32);
  const molecules = [];
  while (inventory.length) {
    molecules.push({ chemical: assemble(rng, inventory, rng.int(3, 10)), amount: 1 });
  }
  const sig = describeSpringSignature(molecules);
  return normalizeContext({
    key: key || `spring-${seed}`,
    title: title || sig.title,
    subtitle: sig.subtitle,
    version: CONTEXT_VERSION,
    infusionRate,
    molecules,
  });
}

/**
 * Generates deterministic geological springs directly from a world seed and stratum index
 * without fixed global preset numbers.
 */
export function generateGeologicalSprings(worldSeed = 2026, count = 4) {
  const baseRng = new DeterministicRng(`geology:${worldSeed}`);
  const out = [];
  for (let i = 0; i < count; i++) {
    const stratumSeed = baseRng.int(100, 0x7fffffff);
    const spring = generateAqueductContext(stratumSeed, { key: `stratum-${i + 1}` });
    out.push({
      ...spring,
      unlockLevel: i === 0 ? 1 : i === 1 ? 1 : i + 1,
    });
  }
  return out;
}

export const BABYLON_AQUEDUCT_PRESETS = Object.freeze(generateGeologicalSprings(2026, 4));

/**
 * Normalizes any context representation (runtime or serialized JSON) into a canonical runtime object.
 */
export function normalizeContext(raw) {
  if (!raw) return normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]);

  if (Array.isArray(raw)) {
    const entries = raw
      .map((entry) => {
        const molData = entry?.chemical || entry?.molecule || entry;
        const chem = molData instanceof Chemical ? ChemicalRegistry.register(molData) : Chemical.deserialize(molData);
        const amount = clamp(Number(entry?.amount ?? entry?.quantity ?? 1) || 1, 0.01, 32);
        return { chemical: chem, amount: Number(amount.toFixed(4)) };
      })
      .filter((e) => e.chemical.atomCount > 0);
    const fallbackMols = entries.length ? entries : normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]).molecules;
    const sig = describeSpringSignature(fallbackMols);
    return {
      key: 'custom',
      title: sig.title,
      subtitle: sig.subtitle,
      version: CONTEXT_VERSION,
      infusionRate: config.chemistry.defaultInfusionRate,
      molecules: fallbackMols,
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

  const sig = describeSpringSignature(molecules);
  return {
    key: String(raw.key || 'custom'),
    title: String(raw.title || sig.title).slice(0, 64),
    subtitle: String(raw.subtitle || sig.subtitle).slice(0, 120),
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

  const sig = describeSpringSignature(nextMolecules);
  return normalizeContext({
    key: 'mutated',
    title: sig.title,
    subtitle: sig.subtitle,
    infusionRate: clamp(ctx.infusionRate + rng.range(-0.04, 0.04), 0.08, 0.8),
    molecules: nextMolecules,
  });
}

export function summarizeContextSpectrum(rawContext) {
  const ctx = normalizeContext(rawContext);
  const sig = describeSpringSignature(ctx.molecules);
  let totalAmount = 0;
  let lum = 0;
  let energy = 0;
  const swatches = [];

  for (const { chemical, amount } of ctx.molecules) {
    totalAmount += amount;
    lum += chemical.traits.luminescence * amount;
    energy += chemical.traits.energyDensity * amount;
    swatches.push({
      id: chemical.id,
      name: chemical.name,
      formula: chemical.formula,
      amount,
      rgb: chemical.optics.rgb,
      chromophore: chemical.optics.chromophore,
      mobility: chemical.traits.mobility,
      rigidity: chemical.traits.rigidity,
      photosynthetic: chemical.traits.photosynthetic,
    });
  }

  const denom = Math.max(0.001, totalAmount);
  return {
    title: ctx.title,
    subtitle: ctx.subtitle || sig.subtitle,
    infusionRate: ctx.infusionRate,
    speciesCount: ctx.molecules.length,
    mobilityPotential: sig.mobility,
    photosyntheticPotential: sig.photosynthetic,
    bioluminescence: clamp01(lum / denom),
    energyRichness: clamp01(energy / denom),
    mineralRigidity: sig.rigidity,
    reactivityPotential: sig.reactivity,
    rgb: sig.rgb,
    swatches: swatches.sort((a, b) => (b.chromophore * b.amount) - (a.chromophore * a.amount)),
  };
}

/**
 * One graph reaction in the finite spring. Uses fixed-point units so normalization
 * never rounds a depleted reactant back into existence, and returns a live Before -> After
 * physical & optical delta for the Crucible preview.
 */
export function reactSpring(context, indexA, indexB, mode) {
  const unary = mode === 'cyclize' || mode === 'cleave';
  if (!unary && mode !== 'condense' && mode !== 'chelate') return null;
  const stock = context?.molecules || [];
  const a = stock[indexA];
  const b = unary ? null : stock[indexB];
  if (!a || (!unary && !b)) return null;
  const reaction = ChemicalRegistry.react(a.chemical, b?.chemical, mode);
  if (!reaction?.products.length) return null;

  const units = (entry) => Math.round(entry.amount * 10000);
  const extent = Math.min(9500, Math.floor(units(a) / (a === b ? 2 : 1)), b ? units(b) : Infinity);
  if (extent < 100) return null;
  const balance = new Map(stock.map((m) => [m.chemical.getStructuralKey(), { chemical: m.chemical, units: units(m) }]));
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
  for (const { chemical, units: u } of balance.values()) {
    if (!u) continue;
    if (u < 100 || u > 320000) return null;
    molecules.push({ chemical, amount: u / 10000 });
  }
  if (molecules.length > 16) return null;

  const beforeSig = describeSpringSignature(stock);
  const afterSig = describeSpringSignature(molecules);
  const nextContext = normalizeContext({
    ...context,
    title: afterSig.title,
    subtitle: afterSig.subtitle,
    molecules,
  });

  return {
    context: nextContext,
    product: reaction.products[0],
    products: reaction.products,
    energyDelta: reaction.energyDelta,
    traitDelta: {
      beforeRgb: beforeSig.rgb,
      afterRgb: afterSig.rgb,
      mobilityDelta: Number((afterSig.mobility - beforeSig.mobility).toFixed(3)),
      rigidityDelta: Number((afterSig.rigidity - beforeSig.rigidity).toFixed(3)),
      photoDelta: Number((afterSig.photosynthetic - beforeSig.photosynthetic).toFixed(3)),
      chromoDelta: Number((afterSig.chromophore - beforeSig.chromophore).toFixed(3)),
    },
  };
}
