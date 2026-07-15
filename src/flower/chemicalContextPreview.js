import { buildChemicalMotifFingerprint } from './chemicalMotifFingerprint.js';
import { stableHashUint } from './determinism.js';

export const CHEMICAL_CONTEXT_PREVIEW_VERSION = 'fc-chemical-context-preview-2';

const PREVIEW_CELL_COUNT = 64;
const EPSILON = 1e-9;
const FALLBACK_FAMILIES = Object.freeze([
  'motif', 'structure', 'reaction', 'field',
  'energy', 'transport', 'strain', 'material',
]);

export const CHEMICAL_CONTEXT_PREVIEW_FAMILIES = Object.freeze(
  Array.from({ length: PREVIEW_CELL_COUNT }, (_, index) => FALLBACK_FAMILIES[index % FALLBACK_FAMILIES.length]),
);

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function featureFamily(feature) {
  const key = String(feature?.key || '');
  const kind = String(feature?.kind || '');
  const description = String(feature?.description || '');
  const text = `${key} ${description}`.toLowerCase();
  if (kind === 'motif.exact') return 'motif';
  if (text.includes('charge') || text.includes('polar')) return 'field';
  if (text.includes('bondenergy') || text.includes('energy')) return 'energy';
  if (text.includes('break') || text.includes('strain') || text.includes('strained')) return 'strain';
  if (text.includes('ring') || text.includes('cyclic') || text.includes('branch')) return 'structure';
  if (text.includes('access') || text.includes('exposed') || text.includes('transport')) return 'transport';
  if (kind.startsWith('opportunity.')) return 'reaction';
  if (kind === 'motif.family') return 'structure';
  return 'material';
}

function dominantFamily(familyWeights, fallback) {
  let bestFamily = fallback;
  let bestWeight = 0;
  for (const [family, weight] of familyWeights.entries()) {
    if (weight > bestWeight || (weight === bestWeight && family < bestFamily)) {
      bestFamily = family;
      bestWeight = weight;
    }
  }
  return bestFamily;
}

export function chemicalContextPreviewCells(sourceOrContract = []) {
  const slots = Array.from({ length: PREVIEW_CELL_COUNT }, (_, index) => ({
    value: 0,
    familyWeights: new Map(),
    fallbackFamily: CHEMICAL_CONTEXT_PREVIEW_FAMILIES[index],
  }));

  let fingerprint = null;
  try {
    fingerprint = buildChemicalMotifFingerprint(sourceOrContract, { vectorDimensions: PREVIEW_CELL_COUNT });
  } catch {
    fingerprint = null;
  }

  for (const feature of fingerprint?.features || []) {
    const weight = Math.max(0, Number(feature.weight) || 0);
    if (weight <= EPSILON) continue;
    const index = stableHashUint(feature.key) % PREVIEW_CELL_COUNT;
    const slot = slots[index];
    slot.value += weight;
    const family = featureFamily(feature);
    slot.familyWeights.set(family, (slot.familyWeights.get(family) || 0) + weight);
  }

  const maxValue = slots.reduce((max, slot) => Math.max(max, slot.value), 0);
  return slots.map((slot) => ({
    value: maxValue > EPSILON ? clamp01(slot.value / maxValue) : 0,
    family: dominantFamily(slot.familyWeights, slot.fallbackFamily),
  }));
}

export function chemicalContextPreviewVector(sourceOrContract = []) {
  return Float32Array.from(chemicalContextPreviewCells(sourceOrContract), (cell) => cell.value);
}
