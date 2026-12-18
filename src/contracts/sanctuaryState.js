import { TERRACE_PLOTS } from '../flower/terraceEcology.js';

export const SANCTUARY_STATE_VERSION = 'hg-sanctuary-1';
export const SANCTUARY_PLOT_COUNT = TERRACE_PLOTS.length;

export function normalizeSanctuaryRecord(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const season = Math.max(0, Math.floor(Number(source.season) || 0));
  const amberYield = Math.max(0, Number((Number(source.amberYield) || 0).toFixed(2)));
  const naturalSelectionEnabled = source.naturalSelectionEnabled !== false;
  const revision = Math.max(0, Math.floor(Number(source.revision) || 0));

  const rawSlots = Array.isArray(source.slots) ? source.slots : [];
  const slotsByIndex = new Map();
  for (const item of rawSlots) {
    const idx = Number(item?.plotIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= SANCTUARY_PLOT_COUNT) continue;
    slotsByIndex.set(idx, {
      plotIndex: idx,
      nodeId: item?.nodeId ? String(item.nodeId).slice(0, 80) : null,
      contextId: item?.contextId ? String(item.contextId).toLowerCase().slice(0, 64) : null,
      pinned: Boolean(item?.pinned),
      plantedSeason: Math.max(0, Math.floor(Number(item?.plantedSeason) || 0)),
      soilEnrichment: Math.max(0, Math.min(1, Number(item?.soilEnrichment) || 0)),
      specimen: item?.specimen && typeof item.specimen === 'object' ? item.specimen : null,
    });
  }

  const slots = Array.from({ length: SANCTUARY_PLOT_COUNT }, (_, idx) => (
    slotsByIndex.get(idx) || {
      plotIndex: idx,
      nodeId: null,
      contextId: null,
      pinned: false,
      plantedSeason: 0,
      soilEnrichment: 0,
      specimen: null,
    }
  ));

  return {
    version: SANCTUARY_STATE_VERSION,
    revision,
    season,
    naturalSelectionEnabled,
    amberYield,
    aqueductContext: source.aqueductContext && typeof source.aqueductContext === 'object'
      ? source.aqueductContext
      : null,
    slots,
    updatedAt: Math.max(0, Math.floor(Number(source.updatedAt) || Date.now())),
  };
}
