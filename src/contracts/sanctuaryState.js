import { WORLD_GRID_SIZE } from '../world/wfcGenerator.js';
import { normalizeAtlasRecords } from './cjm.js';
import { normalizeSimSpeed } from './simSpeed.js';

export const SANCTUARY_STATE_VERSION = 'edenica-modular-1';
export const SANCTUARY_TILE_COUNT = WORLD_GRID_SIZE * WORLD_GRID_SIZE;
export const MAX_SANCTUARY_TILES = 160;

export function normalizeCjmProgress(raw = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const slots = Array.isArray(src.commissionSlots) ? src.commissionSlots : [0, 0, 0];
  return {
    plantsTended: Math.max(0, Math.floor(Number(src.plantsTended) || 0)),
    blocksBuilt: Math.max(0, Math.floor(Number(src.blocksBuilt) || 0)),
    labGrows: Math.max(0, Math.floor(Number(src.labGrows) || 0)),
    bredGenerations: Math.max(0, Math.floor(Number(src.bredGenerations) || 0)),
    alchemyInfusions: Math.max(0, Math.floor(Number(src.alchemyInfusions) || 0)),
    parcelsUnlocked: Math.max(0, Math.floor(Number(src.parcelsUnlocked) || 0)),
    beeVisits: Math.max(0, Math.floor(Number(src.beeVisits) || 0)),
    nurseryBirths: Math.max(0, Math.floor(Number(src.nurseryBirths) || 0)),
    claimedIds: Array.isArray(src.claimedIds)
      ? [...new Set(src.claimedIds.map((x) => String(x)).filter(Boolean))].slice(0, 32)
      : [],
    completedCommissions: Math.max(0, Math.floor(Number(src.completedCommissions) || 0)),
    commissionNonce: Math.max(0, Math.floor(Number(src.commissionNonce) || 0)),
    commissionSlots: [0, 1, 2].map((i) => Math.max(0, Math.floor(Number(slots[i]) || 0))),
    lastRerollSeason: Number.isFinite(Number(src.lastRerollSeason)) ? Math.floor(Number(src.lastRerollSeason)) : -1,
    discoveredMolecules: Array.isArray(src.discoveredMolecules)
      ? src.discoveredMolecules
          .filter((m) => typeof m?.key === 'string' && m.key.length > 0)
          .slice(0, 128)
          .map((m) => ({
            key: String(m.key).slice(0, 160),
            formula: String(m.formula || '').slice(0, 48),
            name: String(m.name || '').slice(0, 64),
            rgb: Array.isArray(m.rgb) ? m.rgb.slice(0, 3).map((c) => Number(c) || 0.5) : [0.5, 0.5, 0.5],
            season: Math.max(0, Math.floor(Number(m.season) || 0)),
          }))
      : [],
    records: normalizeAtlasRecords(src.records),
  };
}

export function normalizeSanctuaryRecord(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const season = Math.max(0, Math.floor(Number(source.season) || 0));
  const seed = Number.isFinite(Number(source.seed)) ? Math.floor(Number(source.seed)) : 2026;
  const naturalSelectionEnabled = source.naturalSelectionEnabled !== false;
  const revision = Math.max(0, Math.floor(Number(source.revision) || 0));

  const res = source.resources && typeof source.resources === 'object' ? source.resources : {};
  const resources = {
    pollen: Math.max(0, Math.floor(Number(res.pollen ?? res.flora ?? source.amberYield ?? 140) || 0)),
    stone: Math.max(0, Math.floor(Number(res.stone ?? 280) || 0)),
  };

  const amberYield = Number((Number(source.amberYield ?? resources.pollen) || 0).toFixed(2));

  return {
    version: SANCTUARY_STATE_VERSION,
    revision,
    seed,
    season,
    amberYield,
    naturalSelectionEnabled,
    resources,
    cjmProgress: normalizeCjmProgress(source.cjmProgress),
    aqueductContext: source.aqueductContext && typeof source.aqueductContext === 'object'
      ? source.aqueductContext
      : null,
    vertical: source.vertical === true,
    shrines: Array.isArray(source.shrines)
      ? source.shrines
          .filter((s) => Number.isInteger(Number(s?.tileIndex)) && Number(s.tileIndex) >= 0 && Number(s.tileIndex) < MAX_SANCTUARY_TILES && s?.context && typeof s.context === 'object')
          .slice(0, MAX_SANCTUARY_TILES)
          .map((s) => ({ tileIndex: Math.trunc(Number(s.tileIndex)), context: s.context }))
      : [],
    hives: Array.isArray(source.hives) ? source.hives.slice(0, MAX_SANCTUARY_TILES) : [],
    tiles: Array.isArray(source.tiles) ? source.tiles.slice(0, MAX_SANCTUARY_TILES) : [],
    specimens: Array.isArray(source.specimens) ? source.specimens.slice(0, MAX_SANCTUARY_TILES) : [],
    purchasedStoneApplied: Math.max(0, Math.floor(Number(source.purchasedStoneApplied) || 0)),
    simSpeed: Number.isFinite(Number(source.simSpeed)) ? normalizeSimSpeed(source.simSpeed) : undefined,
    savedAt: Number.isFinite(Number(source.savedAt)) ? Math.max(0, Math.floor(Number(source.savedAt))) : undefined,
    updatedAt: Math.max(0, Math.floor(Number(source.updatedAt ?? source.savedAt) || Date.now())),
  };
}
