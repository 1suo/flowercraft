const DB_NAME = 'edenica-specimens';
const LEGACY_DB_NAME = 'flowercraft-specimens';
const DB_VERSION = 1;
const STORE_NAME = 'specimens';
let migrationPromise = null;

function openLegacyDatabase() {
  return new Promise((resolve, reject) => {
    let created = false;
    const request = indexedDB.open(LEGACY_DB_NAME);
    request.onupgradeneeded = () => { created = true; };
    request.onsuccess = () => resolve({ database: request.result, created });
    request.onerror = () => reject(request.error || new Error('Legacy specimen storage is unavailable.'));
  });
}

function readAll(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).getAll();
    let records = [];
    request.onsuccess = () => { records = request.result || []; };
    request.onerror = () => reject(request.error || new Error('Legacy specimens could not be read.'));
    transaction.oncomplete = () => resolve(records);
    transaction.onerror = () => reject(transaction.error || new Error('Legacy specimens could not be read.'));
  });
}

function copyMissing(database, records) {
  if (!records.length) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAllKeys();
    request.onsuccess = () => {
      const existing = new Set(request.result || []);
      for (const record of records) {
        if (!existing.has(record.key)) store.put(record);
      }
    };
    request.onerror = () => reject(request.error || new Error('Edenica specimen storage could not be inspected.'));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Legacy specimens could not be migrated.'));
  });
}

function deleteLegacyDatabase() {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(LEGACY_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

async function migrateLegacyDatabase(database) {
  if (typeof indexedDB.databases === 'function') {
    try {
      const databases = await indexedDB.databases();
      if (!databases.some((entry) => entry.name === LEGACY_DB_NAME)) return;
    } catch {
      // Older/private browser contexts may not permit database enumeration.
    }
  }
  const legacy = await openLegacyDatabase();
  if (legacy.created || !legacy.database.objectStoreNames.contains(STORE_NAME)) {
    legacy.database.close();
    await deleteLegacyDatabase();
    return;
  }
  const records = await readAll(legacy.database);
  legacy.database.close();
  await copyMissing(database, records);
  await deleteLegacyDatabase();
}

function ensureLegacyMigration(database) {
  migrationPromise ||= migrateLegacyDatabase(database);
  return migrationPromise;
}

function openDatabase() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
    };
    request.onsuccess = async () => {
      try {
        await ensureLegacyMigration(request.result);
        resolve(request.result);
      } catch (error) {
        request.result.close();
        reject(error instanceof Error ? error : new Error('Legacy specimens could not be migrated.'));
      }
    };
    request.onerror = () => reject(request.error || new Error('Specimen storage is unavailable.'));
  });
}

const keyFor = (userId, nodeId) => `${userId || 'local'}:${nodeId}`;
const gardenKeyFor = (userId, nodeId, contextId) => {
  if (!contextId) throw new Error('Garden specimen context identity is required.');
  return `${userId || 'local'}:garden:${nodeId}:${contextId}`;
};
const toPlainJson = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

export async function saveSpecimen(userId, nodeId, specimen, lineage = null) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({
      key: keyFor(userId, nodeId),
      userId: String(userId || 'local'),
      nodeId,
      specimen: toPlainJson(specimen),
      lineage: toPlainJson(lineage),
      updatedAt: Date.now(),
    });
    transaction.oncomplete = () => { db.close(); resolve(true); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Specimen could not be saved.')); };
  });
}

export async function listSpecimens(userId) {
  const db = await openDatabase();
  if (!db) return [];
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const scopedUserId = String(userId || 'local');
    const prefix = `${scopedUserId}:`;
    const range = globalThis.IDBKeyRange?.bound(prefix, `${prefix}\uffff`);
    const request = transaction.objectStore(STORE_NAME).getAll(range);
    request.onsuccess = () => {
      resolve((request.result || []).filter((record) => (
        !record.garden
        && (record.userId === scopedUserId || String(record.key).startsWith(prefix))
      )));
    };
    request.onerror = () => reject(request.error || new Error('Specimen catalog could not be loaded.'));
    transaction.oncomplete = () => db.close();
  });
}

export async function loadSpecimen(userId, nodeId) {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(keyFor(userId, nodeId));
    request.onsuccess = () => resolve(request.result?.specimen || null);
    request.onerror = () => reject(request.error || new Error('Specimen could not be loaded.'));
    transaction.oncomplete = () => db.close();
  });
}

export async function deleteSpecimen(userId, nodeId) {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(keyFor(userId, nodeId));
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Specimen could not be deleted.')); };
  });
}

export async function saveGardenSpecimen(userId, nodeId, contextId, specimen) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({
      key: gardenKeyFor(userId, nodeId, contextId),
      userId: String(userId || 'local'),
      nodeId,
      contextId,
      garden: true,
      specimen: toPlainJson(specimen),
      updatedAt: Date.now(),
    });
    transaction.oncomplete = () => { db.close(); resolve(true); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Garden specimen could not be saved.')); };
  });
}

export async function loadGardenSpecimen(userId, nodeId, contextId) {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(gardenKeyFor(userId, nodeId, contextId));
    request.onsuccess = () => resolve(request.result?.specimen || null);
    request.onerror = () => reject(request.error || new Error('Garden specimen could not be loaded.'));
    transaction.oncomplete = () => db.close();
  });
}

export async function deleteGardenSpecimen(userId, nodeId, contextId = null) {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    if (contextId) {
      store.delete(gardenKeyFor(userId, nodeId, contextId));
    } else {
      const prefix = `${userId || 'local'}:garden:${nodeId}:`;
      const range = globalThis.IDBKeyRange?.bound(prefix, `${prefix}\uffff`);
      const request = store.getAllKeys(range);
      request.onsuccess = () => {
        for (const key of request.result || []) store.delete(key);
      };
      request.onerror = () => reject(request.error || new Error('Garden specimens could not be listed for deletion.'));
    }
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Garden specimen could not be deleted.')); };
  });
}
