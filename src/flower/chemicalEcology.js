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

function compareCodepoints(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function canonicalEntries(sourceEntries) {
  const grouped = new Map();
  for (let index = 0; index < sourceEntries.length; index++) {
    const entry = sourceEntries[index];
    const amount = Number(entry?.amount) || 0;
    const chemical = entry?.chemical;
    if (amount <= 0) continue;
    const summary = typeof chemical?.getEcologySummary === 'function'
      ? chemical.getEcologySummary()
      : null;
    const traits = entry?.traits || summary?.traits || chemical?.getTraitVector?.();
    if (!traits) continue;
    const key = summary?.key || chemical?.getStructuralKey?.() || String(entry?.id ?? chemical?.id ?? index);
    const current = grouped.get(key);
    if (current) {
      current.amount += amount;
    } else {
      grouped.set(key, { key, chemical, amount, traits, summary });
    }
  }
  return [...grouped.values()].sort((left, right) => compareCodepoints(left.key, right.key));
}

export function aggregateChemicalEcology(sourceEntries = []) {
  const ecology = new Float32Array(64);
  const entries = canonicalEntries(sourceEntries);
  let totalAmount = 0;
  for (let i = 0; i < entries.length; i++) totalAmount += entries[i].amount;
  if (totalAmount <= 0) return ecology;

  const invTotal = 1 / totalAmount;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const weight = entry.amount * invTotal;
    const traits = entry.traits;
    for (let index = 0; index < 16; index++) ecology[index] += (traits[index] || 0) * weight;
  }
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const weight = entry.amount * invTotal;
    const traits = entry.traits;
    for (let index = 0; index < 16; index++) {
      const delta = (traits[index] || 0) - ecology[index];
      ecology[16 + index] += delta * delta * weight;
    }
  }

  const siteWeighted = new Float32Array(7);
  let siteWeight = 0;
  const tailNumerators = new Float64Array(TAIL_TRAITS.length);
  const tailDenominators = new Float64Array(TAIL_TRAITS.length);
  let energyFlux = 0;
  let transportFlux = 0;
  let sizeMass = 0;
  let atomMass = 0;
  let entropy = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const amount = entry.amount;
    const traits = entry.traits;
    const summary = entry.summary;
    for (let index = 0; index < TAIL_TRAITS.length; index++) {
      const value = clamp01(traits[TAIL_TRAITS[index]] || 0);
      tailNumerators[index] += amount * value * value;
      tailDenominators[index] += amount * value;
    }
    if (summary) {
      energyFlux += amount * summary.energyFluxFactor;
      transportFlux += amount * summary.transportFluxFactor;
      sizeMass += amount * summary.sizeMassFactor;
      atomMass += amount * summary.atomCount;
      const sw = summary.siteWeighted;
      for (let s = 0; s < 7; s++) siteWeighted[s] += sw[s] * amount;
      siteWeight += summary.siteWeight * amount;
    } else {
      energyFlux += amount * (traits[3] || 0) * (traits[8] || 0);
      transportFlux += amount * (traits[2] || 0) * (traits[4] || 0) * (traits[6] || 0);
      sizeMass += amount * (traits[0] || 0);
      atomMass += amount * (entry.chemical?.nodes?.length || 0);
      const sites = entry.chemical?.getSiteDescriptors?.(8) || [];
      for (let sIdx = 0; sIdx < sites.length; sIdx++) {
        const site = sites[sIdx];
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
    const probability = amount * invTotal;
    if (probability > 0) entropy -= probability * Math.log(probability);
  }
  for (let index = 0; index < TAIL_TRAITS.length; index++) {
    ecology[32 + index] = tailDenominators[index] > 1e-12
      ? clamp01(tailNumerators[index] / tailDenominators[index])
      : 0;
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
    const invSiteWeight = 1 / siteWeight;
    for (let index = 0; index < 7; index++) ecology[48 + index] = clamp01(siteWeighted[index] * invSiteWeight);
  }
  ecology[55] = saturate(siteWeight, 8);

  const effectiveSpecies = Math.exp(entropy);
  ecology[56] = clamp01((effectiveSpecies - 1) / 15);
  ecology[57] = entries.length > 1 ? clamp01(entropy / Math.log(entries.length)) : 0;
  ecology[58] = saturate(atomMass * invTotal, 8);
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
