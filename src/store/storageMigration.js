const CURRENT_PREFIX = 'edenica:';
const LEGACY_PREFIX = 'flowercraft:';

export function legacyStorageKeyFor(key) {
  return key.startsWith(CURRENT_PREFIX)
    ? `${LEGACY_PREFIX}${key.slice(CURRENT_PREFIX.length)}`
    : null;
}

export function readMigratedStorage(storage, key) {
  const current = storage?.getItem?.(key);
  const legacyKey = legacyStorageKeyFor(key);
  if (current !== null && current !== undefined) {
    if (legacyKey) storage?.removeItem?.(legacyKey);
    return current;
  }
  if (!legacyKey) return null;
  const legacy = storage?.getItem?.(legacyKey);
  if (legacy === null || legacy === undefined) return null;
  storage?.setItem?.(key, legacy);
  storage?.removeItem?.(legacyKey);
  return legacy;
}

export function writeMigratedStorage(storage, key, value) {
  storage?.setItem?.(key, value);
  const legacyKey = legacyStorageKeyFor(key);
  if (legacyKey) storage?.removeItem?.(legacyKey);
}

export function removeMigratedStorage(storage, key) {
  storage?.removeItem?.(key);
  const legacyKey = legacyStorageKeyFor(key);
  if (legacyKey) storage?.removeItem?.(legacyKey);
}
