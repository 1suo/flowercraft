import { atomInventoryOf } from './contextChemistry.js';
import { analyzeChemicalContext, CHEMICAL_CONTEXT_VECTOR_LABELS } from './chemicalContextAnalysis.js';

export const CHEMICAL_CONTEXT_PREVIEW_VERSION = 'fc-chemical-context-preview-1';

const COMPOSITION_CELL_COUNT = 32;
const PREVIEW_CELL_COUNT = 64;
const EPSILON = 1e-9;

const COMPOSITION_FAMILIES = Object.freeze([
  'material', 'material', 'structure', 'structure',
  'field', 'field', 'reaction', 'reaction',
  'energy', 'energy', 'transport', 'transport',
  'strain', 'strain', 'persistence', 'persistence',
  'material', 'structure', 'field', 'reaction',
  'energy', 'transport', 'strain', 'persistence',
  'material', 'structure', 'field', 'reaction',
  'energy', 'transport', 'strain', 'persistence',
]);

function familyForAnalysisLabel(label) {
  if (label.startsWith('quantity.')) return 'material';
  if (label.startsWith('inventory.')) return 'transport';
  if (label.startsWith('topology.') || label.startsWith('motif.')) return 'structure';
  if (label.startsWith('energy.')) return 'energy';
  if (label.startsWith('opportunity.')) return 'reaction';
  if (label === 'atom.massMean' || label === 'atom.radiusMean') return 'material';
  if (label === 'atom.valenceMean' || label.startsWith('graph.')) return 'structure';
  if (label === 'atom.electronegativityMean' || label.startsWith('atom.charge')) return 'field';
  if (label === 'trait.mass') return 'material';
  if (label === 'trait.mobility' || label === 'trait.permeability') return 'transport';
  if (label === 'trait.energy') return 'energy';
  if (label === 'trait.field') return 'field';
  if (label === 'trait.reactivity') return 'reaction';
  if (label === 'trait.persistence') return 'persistence';
  return 'strain';
}

export const CHEMICAL_CONTEXT_PREVIEW_FAMILIES = Object.freeze([
  ...COMPOSITION_FAMILIES,
  ...CHEMICAL_CONTEXT_VECTOR_LABELS.map(familyForAnalysisLabel),
].slice(0, PREVIEW_CELL_COUNT));

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeLog(values) {
  const max = values.reduce((current, value) => Math.max(current, value), 0);
  if (max <= EPSILON) return values.map(() => 0);
  const denominator = Math.log1p(max);
  return values.map((value) => clamp01(Math.log1p(Math.max(0, value)) / denominator));
}

function compositionBins(sourceOrContract) {
  const inventory = atomInventoryOf(sourceOrContract);
  const bins = new Array(COMPOSITION_CELL_COUNT).fill(0);
  for (let type = 0; type < inventory.length; type++) {
    bins[Math.floor((type & 0xff) / 8)] += Math.max(0, inventory[type] || 0);
  }
  return normalizeLog(bins);
}

function analysisVector(sourceOrContract) {
  try {
    return analyzeChemicalContext(sourceOrContract).vector.map(clamp01);
  } catch {
    return new Array(CHEMICAL_CONTEXT_VECTOR_LABELS.length).fill(0);
  }
}

export function chemicalContextPreviewVector(sourceOrContract = []) {
  const vector = [
    ...compositionBins(sourceOrContract),
    ...analysisVector(sourceOrContract),
  ].slice(0, PREVIEW_CELL_COUNT);
  while (vector.length < PREVIEW_CELL_COUNT) vector.push(0);
  return Float32Array.from(vector);
}
