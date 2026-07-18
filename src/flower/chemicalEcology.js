import { Chemical } from './chemical.js';

const TAIL_TRAITS = [3, 4, 5, 7, 8, 9, 12, 14];

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function saturate(value, k = 1) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(value / (value + Math.max(0.000001, k)));
}

function canonicalEntries(sourceEntries) {
  const grouped = new Map();
  for (let index = 0; index < sourceEntries.length; index++) {
    const entry = sourceEntries[index];
    const amount = Number(entry?.amount) || 0;
    const chemical = entry?.chemical;
    const traits = entry?.traits || chemical?.getTraitVector?.();
    if (amount <= 0 || !traits) continue;
    const key = chemical?.getStructuralKey?.() || String(entry?.id ?? chemical?.id ?? index);
    const current = grouped.get(key);
    if (current) {
      current.amount += amount;
    } else {
      grouped.set(key, { key, chemical, amount, traits });
    }
  }
  return [...grouped.values()].sort((left, right) => left.key.localeCompare(right.key));
}

export function aggregateChemicalEcology(sourceEntries = []) {
  const ecology = new Float32Array(64);
  const entries = canonicalEntries(sourceEntries);
  const totalAmount = entries.reduce((sum, entry) => sum + entry.amount, 0);
  if (totalAmount <= 0) return ecology;

  for (const entry of entries) {
    const weight = entry.amount / totalAmount;
    for (let index = 0; index < 16; index++) ecology[index] += (entry.traits[index] || 0) * weight;
  }
  for (const entry of entries) {
    const weight = entry.amount / totalAmount;
    for (let index = 0; index < 16; index++) {
      const delta = (entry.traits[index] || 0) - ecology[index];
      ecology[16 + index] += delta * delta * weight;
    }
  }

  const siteWeighted = new Float32Array(8);
  let siteWeight = 0;
  const tailNumerators = new Array(TAIL_TRAITS.length).fill(0);
  const tailDenominators = new Array(TAIL_TRAITS.length).fill(0);
  let energyFlux = 0;
  let transportFlux = 0;
  let sizeMass = 0;
  let atomMass = 0;
  let entropy = 0;
  for (const entry of entries) {
    for (let index = 0; index < TAIL_TRAITS.length; index++) {
      const value = clamp01(entry.traits[TAIL_TRAITS[index]] || 0);
      tailNumerators[index] += entry.amount * value * value;
      tailDenominators[index] += entry.amount * value;
    }
    energyFlux += entry.amount * (entry.traits[3] || 0) * (entry.traits[8] || 0);
    transportFlux += entry.amount * (entry.traits[2] || 0) * (entry.traits[4] || 0) * (entry.traits[6] || 0);
    sizeMass += entry.amount * (entry.traits[0] || 0);
    atomMass += entry.amount * (entry.chemical?.nodes?.length || 0);
    const probability = entry.amount / totalAmount;
    if (probability > 0) entropy -= probability * Math.log(probability);
  }
  for (let index = 0; index < TAIL_TRAITS.length; index++) {
    ecology[32 + index] = tailDenominators[index] > 1e-12
      ? clamp01(tailNumerators[index] / tailDenominators[index])
      : 0;
  }

  for (const entry of entries) {
    const amount = entry.amount;
    const traits = entry.traits;
    const sites = entry.chemical?.getSiteDescriptors?.(8) || [];
    for (const site of sites) {
      const values = site.values || [];
      const weight = amount * (site.score || 1);
      siteWeighted[0] += (values[1] || 0) * weight;
      siteWeighted[1] += (values[2] || 0) * weight;
      siteWeighted[2] += clamp01(((values[3] || 0) + 1) / 2) * weight;
      siteWeighted[3] += (values[4] || 0) * weight;
      siteWeighted[4] += (values[5] || 0) * weight;
      siteWeighted[5] += (values[6] || 0) * weight;
      siteWeighted[6] += clamp01(((values[7] || 0) + 1) / 2) * weight;
      siteWeight += weight;
    }
  }

  ecology[40] = ecology[34];
  ecology[41] = saturate(energyFlux, 4);
  ecology[42] = saturate(transportFlux, 4);
  ecology[43] = ecology[7];
  ecology[44] = clamp01(Math.sqrt(ecology[23] || 0));
  ecology[45] = saturate(totalAmount, 8);
  ecology[46] = saturate(sizeMass, 8);
  ecology[47] = clamp01(ecology[45] * (0.5 + 0.5 * ecology[46]) * (0.5 + 0.5 * ecology[1]));
  if (siteWeight > 0) {
    for (let index = 0; index < 7; index++) ecology[48 + index] = clamp01(siteWeighted[index] / siteWeight);
  }
  ecology[55] = saturate(siteWeight, 8);

  const effectiveSpecies = Math.exp(entropy);
  ecology[56] = clamp01((effectiveSpecies - 1) / 15);
  ecology[57] = entries.length > 1 ? clamp01(entropy / Math.log(entries.length)) : 0;
  ecology[58] = saturate(atomMass / totalAmount, 8);
  ecology[59] = clamp01(0.35 * ecology[5] + 0.25 * ecology[40] + 0.2 * ecology[48] + 0.2 * ecology[52]);
  ecology[60] = clamp01(0.35 * ecology[6] + 0.25 * ecology[2] + 0.2 * ecology[42] + 0.2 * (1 - ecology[47]));
  ecology[61] = clamp01(0.35 * ecology[15] + 0.25 * ecology[4] + 0.2 * ecology[12] + 0.2 * ecology[33]);
  ecology[62] = clamp01(0.25 * ecology[41] + 0.2 * ecology[43] + 0.2 * ecology[14] + 0.2 * ecology[10] + 0.15 * ecology[47]);
  ecology[63] = clamp01(0.3 * ecology[5] + 0.25 * ecology[9] + 0.2 * ecology[10] + 0.15 * ecology[40] + 0.1 * (1 - ecology[57]));
  return ecology;
}

function contextSourceEntries(source = []) {
  const entries = [];
  for (let index = 0; index < source.length; index++) {
    const item = source[index];
    const amount = Math.max(0, Number(item?.quantity ?? item?.amount) || 0);
    if (!amount) continue;
    try {
      const serialized = item?.molecule || item?.chemical || item;
      const chemical = typeof serialized?.getTraitVector === 'function'
        ? serialized
        : Chemical.fromSerialized(serialized);
      entries.push({ id: chemical.id || index, chemical, amount });
    } catch {
      // A malformed saved molecule must not prevent the remaining source from being previewed.
    }
  }
  return entries;
}

export function contextSourceProjection(source = []) {
  const entries = contextSourceEntries(source);
  return {
    ecology: aggregateChemicalEcology(entries),
  };
}

export function contextSourceEcology(source = []) {
  return contextSourceProjection(source).ecology;
}
