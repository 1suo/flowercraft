const DB_NAME = 'flowercraft-specimens';
const DB_VERSION = 1;
const STORE_NAME = 'specimens';

function openDatabase() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Specimen storage is unavailable.'));
  });
}

const keyFor = (userId, nodeId) => `${userId || 'local'}:${nodeId}`;
const gardenKeyFor = (userId, nodeId) => `${userId || 'local'}:garden:${nodeId}`;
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

export async function saveGardenSpecimen(userId, nodeId, specimen) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({
      key: gardenKeyFor(userId, nodeId),
      userId: String(userId || 'local'),
      nodeId,
      garden: true,
      specimen: toPlainJson(specimen),
      updatedAt: Date.now(),
    });
    transaction.oncomplete = () => { db.close(); resolve(true); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Garden specimen could not be saved.')); };
  });
}

export async function loadGardenSpecimen(userId, nodeId) {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(gardenKeyFor(userId, nodeId));
    request.onsuccess = () => resolve(request.result?.specimen || null);
    request.onerror = () => reject(request.error || new Error('Garden specimen could not be loaded.'));
    transaction.oncomplete = () => db.close();
  });
}

export async function deleteGardenSpecimen(userId, nodeId) {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(gardenKeyFor(userId, nodeId));
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Garden specimen could not be deleted.')); };
  });
}
