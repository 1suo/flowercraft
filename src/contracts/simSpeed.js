// Garden speed presets shared by the live loop, growth unfolding, offline
// catch-up, persistence and UI. 1x = 2.4 s per season; 24x = 0.1 s (10/s).
export const SPEED_PRESETS = Object.freeze([0, 0.5, 1, 2, 4, 24]);
export const BASE_SECONDS_PER_SEASON = 2.4;

// Snap any stored value to a preset. Legacy "Fast" (3, 1 s/season) maps to 2x.
export function normalizeSimSpeed(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (n === 3) return 2;
  if (n <= 0) return 0;
  let best = SPEED_PRESETS[1];
  for (const p of SPEED_PRESETS) if (p > 0 && Math.abs(p - n) < Math.abs(best - n)) best = p;
  return best;
}

export function secondsPerSeason(speed) {
  return speed > 0 ? BASE_SECONDS_PER_SEASON / speed : Infinity;
}

export function speedLabel(speed) {
  return speed > 0 ? `${speed}×` : 'Pause';
}
