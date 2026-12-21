import { WORLD_GRID_SIZE } from '../world/wfcGenerator.js';
import { normalizeSimSpeed } from './simSpeed.js';

export const SANCTUARY_STATE_VERSION = 'edenica-modular-1';
export const SANCTUARY_TILE_COUNT = WORLD_GRID_SIZE * WORLD_GRID_SIZE;
export const MAX_SANCTUARY_TILES = 160;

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
    cjmProgress: source.cjmProgress && typeof source.cjmProgress === 'object' ? source.cjmProgress : {},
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
