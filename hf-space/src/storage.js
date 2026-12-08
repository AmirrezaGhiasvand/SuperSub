const DB_NAME = 'supersub-browser';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('models')) db.createObjectStore('models', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('modelFiles')) db.createObjectStore('modelFiles', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('ذخیره‌ساز مرورگر در دسترس نیست.'));
  });
}

async function transact(storeName, mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try { result = action(store); } catch (error) { reject(error); return; }
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('ذخیره‌سازی انجام نشد.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('ذخیره‌سازی لغو شد.')); };
  });
}

export const saveProject = (project) => transact('projects', 'readwrite', (store) => store.put(project));
export const getProject = (id) => transact('projects', 'readonly', (store) => store.get(id));
export const getProjects = () => transact('projects', 'readonly', (store) => store.getAll());
export const removeProject = (id) => transact('projects', 'readwrite', (store) => store.delete(id));
export const saveModel = (model) => transact('models', 'readwrite', (store) => store.put(model));
export const getModel = (id) => transact('models', 'readonly', (store) => store.get(id));
export const getModels = () => transact('models', 'readonly', (store) => store.getAll());
export const removeModel = (id) => transact('models', 'readwrite', (store) => store.delete(id));

export async function saveModelFile(modelId, path, blob) {
  const key = `${modelId}:${path}`;
  return transact('modelFiles', 'readwrite', (store) => store.put({ key, modelId, path, blob }));
}

export async function getModelFile(modelId, path) {
  return transact('modelFiles', 'readonly', (store) => store.get(`${modelId}:${path}`));
}

export async function removeModelFiles(modelId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('modelFiles', 'readwrite');
    const store = tx.objectStore('modelFiles');
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (cursor.value.modelId === modelId) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
