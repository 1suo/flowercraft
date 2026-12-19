export const LOCAL_WORLD_KEY = 'edenica:world:v2';
export const LOCAL_LINEAGES_KEY = 'edenica:lineages:v2';
export const LOCAL_SESSION_KEY = 'edenica:session:v2';

const IDB_NAME = 'edenica-sanctuary-v2';
const IDB_STORE = 'kv';

let idbPromise = null;

function openSanctuaryIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

export async function readIdbRecord(key) {
  const db = await openSanctuaryIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeIdbRecord(key, value) {
  const db = await openSanctuaryIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function readLocalJson(key, fallback = null) {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocalSession(sessionObj) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionObj));
  } catch {}
}

/**
 * Persists the full world snapshot to IndexedDB (unlimited quota) and mirrors it to
 * synchronous `localStorage`. If large mature canopies ever exceed browser `localStorage`
 * 5 MB quota, automatically retries with coordinate-stripped compact specimen records
 * so terrain, shrines, chemistry, resources, season, and biological cells never fail to save.
 */
let lsQuotaExceeded = false;

export function writeLocalWorld(fullPayload, buildCompactPayload = null) {
  // Strip any nested Vue reactive Proxies (e.g. cjmProgress.claimedIds) so
  // IndexedDB structured clone never fails with DataCloneError, and reuse the
  // serialized string for synchronous localStorage.
  let json = null;
  let plain = fullPayload;
  try {
    json = JSON.stringify(fullPayload);
    plain = JSON.parse(json);
  } catch {}
  void writeIdbRecord(LOCAL_WORLD_KEY, plain);
  if (typeof localStorage === 'undefined') return;
  if (!lsQuotaExceeded && json !== null) {
    try {
      localStorage.setItem(LOCAL_WORLD_KEY, json);
      return;
    } catch {
      lsQuotaExceeded = true;
    }
  }
  if (typeof buildCompactPayload === 'function') {
    try {
      localStorage.setItem(LOCAL_WORLD_KEY, JSON.stringify(buildCompactPayload()));
    } catch {}
  }
}

export function writeLocalLineages(list) {
  let json = null;
  let plain = list;
  try {
    json = JSON.stringify(list);
    plain = JSON.parse(json);
  } catch {}
  void writeIdbRecord(LOCAL_LINEAGES_KEY, plain);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_LINEAGES_KEY, json ?? JSON.stringify(list));
  } catch {}
}
