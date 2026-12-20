export const LOCAL_WORLD_KEY = 'edenica:world:v2';
export const LOCAL_LINEAGES_KEY = 'edenica:lineages:v2';
export const LOCAL_SESSION_KEY = 'edenica:session:v2';

export function scopedStorageKey(baseKey, scope = '') {
  const s = String(scope || '').trim();
  return s ? `${baseKey}:${s}` : baseKey;
}

const IDB_NAME = 'edenica-sanctuary-v2';
const IDB_STORE = 'kv';
const IDB_TIMEOUT_MS = 1200;

let idbPromise = null;

function withTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

function openSanctuaryIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  const openReq = new Promise((resolve) => {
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
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  idbPromise = withTimeout(openReq, IDB_TIMEOUT_MS, null).then((db) => {
    if (!db) idbPromise = null;
    return db;
  });
  return idbPromise;
}

export async function readIdbRecord(key) {
  const db = await openSanctuaryIdb();
  if (!db) return null;
  const readReq = new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return withTimeout(readReq, IDB_TIMEOUT_MS, null);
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

function writeIdbPlain(key, value, jsonFallback = null) {
  void writeIdbRecord(key, value).then((ok) => {
    if (ok) return;
    // Fallback if any nested field was a non-cloneable Vue Proxy.
    try {
      const plain = JSON.parse(jsonFallback ?? JSON.stringify(value));
      void writeIdbRecord(key, plain);
    } catch {}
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

export function writeLocalSession(sessionObj, scope = '') {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(scopedStorageKey(LOCAL_SESSION_KEY, scope), JSON.stringify(sessionObj));
  } catch {}
}

/**
 * Persists the full world snapshot to IndexedDB (unlimited quota) and mirrors it to
 * synchronous `localStorage`. If large mature canopies ever exceed browser `localStorage`
 * 5 MB quota, automatically retries with coordinate-stripped compact specimen records
 * so terrain, shrines, chemistry, resources, season, and biological cells never fail to save.
 */
let lsQuotaExceeded = false;

export function writeLocalWorld(fullPayload, buildCompactPayload = null, scope = '') {
  const key = scopedStorageKey(LOCAL_WORLD_KEY, scope);
  let json = null;
  if (!lsQuotaExceeded && typeof localStorage !== 'undefined') {
    try {
      json = JSON.stringify(fullPayload);
    } catch {}
  }
  writeIdbPlain(key, fullPayload, json);
  if (typeof localStorage === 'undefined') return;
  if (!lsQuotaExceeded && json !== null) {
    try {
      localStorage.setItem(key, json);
      return;
    } catch {
      lsQuotaExceeded = true;
    }
  }
  if (typeof buildCompactPayload === 'function') {
    try {
      localStorage.setItem(key, JSON.stringify(buildCompactPayload()));
    } catch {}
  }
}

export function writeLocalLineages(list, scope = '') {
  const key = scopedStorageKey(LOCAL_LINEAGES_KEY, scope);
  let json = null;
  try {
    json = JSON.stringify(list);
  } catch {}
  writeIdbPlain(key, list, json);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, json ?? JSON.stringify(list));
  } catch {}
}
