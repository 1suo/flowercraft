import { Chemical, ChemicalRegistry } from './chemical.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';
import { screenDiverseMutationBatch } from './phenotypeSelection.js';

function deserializeContextItems(items = []) {
  const list = Array.isArray(items) ? items : [];
  return list
    .map((item) => {
      if (!item) return null;
      const chemical = item.chemical
        || (item.molecule ? Chemical.fromSerialized(item.molecule) : null)
        || (item.notation ? Chemical.fromNotation(item.notation) : null);
      const amount = Number(item.quantity ?? item.amount);
      if (!chemical || !Number.isFinite(amount) || amount <= 0) return null;
      return {
        chemical: ChemicalRegistry.register(chemical),
        amount,
        ...(item.context && typeof item.context === 'object' ? { context: { ...item.context } } : {}),
      };
    })
    .filter(Boolean);
}

function serializeContextItems(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      const molecule = item?.chemical?.serialize ? item.chemical.serialize() : item?.molecule;
      if (!molecule) return null;
      const amount = Number(item.amount ?? item.quantity);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      return {
        molecule,
        amount,
        ...(item.context && typeof item.context === 'object' ? { context: { ...item.context } } : {}),
      };
    })
    .filter(Boolean);
}

self.onmessage = async (event) => {
  const payload = event?.data || {};
  const {
    requestId,
    parentGenotypeHex,
    secondaryGenotypeHex = null,
    parentContextSource = [],
    contextMode,
    contextFluxRate,
    defaultContextAmount,
    defaultContextCount,
    expressedGeneIndices = null,
    previewAge = 24,
    count = 8,
    screenPoolSize = 16,
    stride = 'explore',
    lockShape = false,
    lockColor = false,
    mutateContext = false,
    childContextSources = null,
    seed = 1,
  } = payload;

  try {
    ChemicalRegistry.clear();
    const parentGenotype = Genotype.fromHexString(parentGenotypeHex || '');
    const parentContext = deserializeContextItems(parentContextSource);
    const parentFlower = new Flower(parentGenotype, {
      contextMode,
      contextFluxRate,
      defaultContextAmount,
      defaultContextCount,
      contextSource: parentContext,
    });
    if (Array.isArray(expressedGeneIndices)) {
      parentFlower.expressedGeneIndices = new Set(expressedGeneIndices);
    }

    let secondaryParentFlower = null;
    if (typeof secondaryGenotypeHex === 'string' && secondaryGenotypeHex) {
      const secondaryGenotype = Genotype.fromHexString(secondaryGenotypeHex);
      secondaryParentFlower = new Flower(secondaryGenotype, {
        contextMode,
        contextFluxRate,
        defaultContextAmount,
        defaultContextCount,
        contextSource: parentContext,
      });
    }

    const createContextForIndex = mutateContext && childContextSources
      ? (index) => {
        const raw = Array.isArray(childContextSources)
          ? childContextSources[index]
          : childContextSources[String(index)];
        const items = deserializeContextItems(raw);
        return items.length ? items : parentContext;
      }
      : null;

    const batch = await screenDiverseMutationBatch({
      parentFlower,
      secondaryParentFlower,
      count,
      screenPoolSize,
      previewAge,
      stride,
      lockShape,
      lockColor,
      mutateContext,
      parentContextSource: parentContext,
      createContextForIndex,
      seed,
    });

    const result = {
      selected: (batch.selected || []).map((entry) => ({
        index: entry.index,
        genotypeHex: entry.genotypeHex,
        cellCount: entry.cellCount,
        parentDistance: entry.parentDistance,
        diversityScore: entry.diversityScore,
        noveltyPercent: entry.noveltyPercent,
        formLabel: entry.formLabel,
        traitBadges: [...(entry.traitBadges || [])],
        snapshot: entry.snapshot,
        features: Array.from(entry.features || []),
        contextSource: serializeContextItems(entry.contextSource),
      })),
      poolSize: batch.poolSize,
      viableCount: batch.viableCount,
      filteredNearClones: batch.filteredNearClones,
      parentFeatures: Array.from(batch.parentFeatures || []),
      parentSnapshot: batch.parentSnapshot,
      parentFormLabel: batch.parentFormLabel,
    };

    self.postMessage({ requestId, result });
  } catch (error) {
    self.postMessage({
      requestId,
      error: error?.message || String(error),
    });
  }
};
