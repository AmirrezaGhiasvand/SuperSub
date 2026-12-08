import { NAVA_GGML, PERSIAN_ALIGNER } from './config.js';
import { getModels, getModel, saveModel, saveModelFile, getModelFile, removeModel, removeModelFiles } from './storage.js';

const CACHE_NAME = 'supersub-model-weights-v1';
const cacheUrl = (id, asset = 'model') => new URL(`./__model-cache__/${encodeURIComponent(id)}/${encodeURIComponent(asset)}`, location.href).href;

async function weightsCache() {
  if (!('caches' in window)) throw new Error('این مرورگر ذخیرهٔ امن مدل‌ها را پشتیبانی نمی‌کند.');
  return caches.open(CACHE_NAME);
}

export async function listModels() { return getModels(); }
export async function activeModel() {
  const all = await getModels();
  return all.find((item) => item.active) || null;
}

export async function setActiveModel(id) {
  const models = await getModels();
  await Promise.all(models.map((item) => saveModel({ ...item, active: item.role !== 'aligner' && item.id === id })));
  return models.find((item) => item.id === id) || null;
}

export async function setActiveAligner(id) {
  const models = await getModels();
  await Promise.all(models.filter((item) => item.role === 'aligner').map((item) => saveModel({ ...item, selectedAligner: item.id === id })));
  return models.find((item) => item.id === id) || null;
}

export async function installRecommended(onProgress = () => {}) {
  const existing = await getModel(NAVA_GGML.id);
  const alignerExisting = await getModel(PERSIAN_ALIGNER.id);
  const cache = await weightsCache();
  const navaCached = existing && await cache.match(cacheUrl(NAVA_GGML.id));
  const alignerCached = alignerExisting && await cache.match(cacheUrl(PERSIAN_ALIGNER.id, 'model.int8.onnx'));
  if (navaCached && alignerCached) {
    await setActiveModel(existing.id);
    await setActiveAligner(alignerExisting.id);
    return { asr: existing, aligner: alignerExisting };
  }
  const total = NAVA_GGML.sizeBytes + PERSIAN_ALIGNER.files.reduce((sum, file) => sum + file.sizeBytes, 0);
  let base = 0;
  async function fetchAsset(url, id, key, expectedSize) {
    const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (!response.ok || !response.body) throw new Error(`دریافت ${key} شروع نشد. اتصال اینترنت را بررسی کنید.`);
    const length = Number(response.headers.get('content-length')) || expectedSize;
    const [progressStream, cacheStream] = response.body.tee();
    let received = 0;
    const progressTask = (async () => {
      const reader = progressStream.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        onProgress(Math.min(99, Math.round((base + received) / total * 100)), base + received, total);
      }
    })();
    await cache.put(cacheUrl(id, key), new Response(cacheStream, { headers: response.headers }));
    await progressTask;
    base += received;
    return received;
  }

  let navaBytes = 0;
  if (!navaCached) navaBytes = await fetchAsset(NAVA_GGML.url, NAVA_GGML.id, 'model', NAVA_GGML.sizeBytes);
  let alignerBytes = 0;
  for (const file of PERSIAN_ALIGNER.files) {
    if (await cache.match(cacheUrl(PERSIAN_ALIGNER.id, file.path))) continue;
    alignerBytes += await fetchAsset(file.url, PERSIAN_ALIGNER.id, file.path, file.sizeBytes);
  }
  const asr = { ...NAVA_GGML, role: 'asr', active: true, installedAt: existing?.installedAt || Date.now(), bytes: existing?.bytes || navaBytes };
  const aligner = { id: PERSIAN_ALIGNER.id, name: PERSIAN_ALIGNER.name, repo: PERSIAN_ALIGNER.repo, type: 'onnx', role: 'aligner', remoteCache: true, selectedAligner: true, active: false, installedAt: alignerExisting?.installedAt || Date.now(), bytes: alignerExisting?.bytes || alignerBytes };
  await saveModel(asr);
  await saveModel(aligner);
  await setActiveModel(asr.id);
  await setActiveAligner(aligner.id);
  onProgress(100, total, total);
  return { asr, aligner };
}

export async function importGgml(file) {
  if (!file) return null;
  if (!/\.(bin|ggml|gguf)$/i.test(file.name)) throw new Error('فایل انتخاب‌شده شبیه مدل GGML نیست.');
  const id = `ggml-${crypto.randomUUID()}`;
  const cache = await weightsCache();
  await cache.put(cacheUrl(id), new Response(file, { headers: { 'content-type': 'application/octet-stream' } }));
  const model = { id, name: file.name, type: 'ggml', role: 'asr', bytes: file.size, active: true, installedAt: Date.now() };
  await saveModel(model);
  await setActiveModel(id);
  return model;
}

function normalizedRelativePath(file) {
  const value = file.webkitRelativePath || file.name;
  return value.split('/').slice(1).join('/') || file.name;
}

export async function importOnnxFolder(fileList, role = 'asr', onProgress = () => {}) {
  const files = Array.from(fileList || []);
  if (!files.length) return null;
  const onnxFiles = files.filter((file) => file.name.toLowerCase().endsWith('.onnx'));
  const names = new Set(files.map((file) => file.name.toLowerCase()));
  if (!onnxFiles.length) throw new Error('پوشه باید دست‌کم یک فایل ONNX داشته باشد.');
  if (role === 'asr' && (!names.has('config.json') || !onnxFiles.some((file) => /encoder|decoder|whisper/i.test(file.name)))) {
    throw new Error('مدل گفتار باید فایل‌های ONNX و config.json سازگار با Whisper داشته باشد.');
  }
  if (role === 'aligner' && !names.has('vocab.json')) {
    throw new Error('پوشهٔ هم‌ترازی باید vocab.json و فایل ONNX داشته باشد.');
  }
  const id = `onnx-${crypto.randomUUID()}`;
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const estimate = await navigator.storage?.estimate?.();
  if (estimate?.quota && estimate.quota - estimate.usage < totalBytes * 1.15) {
    throw new Error('فضای ذخیرهٔ مرورگر برای این مدل کافی نیست. فایل‌های ذخیره‌شده را پاک کنید یا مدل GGML را انتخاب کنید.');
  }
  for (let index = 0; index < files.length; index += 1) {
    await saveModelFile(id, normalizedRelativePath(files[index]), files[index]);
    onProgress(Math.round((index + 1) / files.length * 100), index + 1, files.length);
  }
  const model = { id, name: files[0].webkitRelativePath?.split('/')[0] || 'مدل ONNX', type: 'onnx', role, bytes: totalBytes, fileCount: files.length, alignerOnnxPath: role === 'aligner' ? normalizedRelativePath(onnxFiles[0]) : undefined, active: role === 'asr', selectedAligner: role === 'aligner', installedAt: Date.now() };
  await saveModel(model);
  if (role === 'asr') await setActiveModel(id);
  if (role === 'aligner') await setActiveAligner(id);
  return model;
}

export async function getGgmlBytes(id) {
  const cache = await weightsCache();
  const response = await cache.match(cacheUrl(id));
  if (!response) throw new Error('فایل مدل در حافظهٔ مرورگر پیدا نشد. دوباره مدل را انتخاب کنید.');
  return response.arrayBuffer();
}

export async function getOnnxModelFile(modelId, relativePath) {
  const normalized = relativePath.replace(/^\/+/, '').replaceAll('\\', '/');
  const exact = await getModelFile(modelId, normalized);
  if (exact) return exact.blob;
  const basename = normalized.split('/').pop();
  const model = await getModel(modelId);
  if (!model) return null;
  const fallbacks = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
  if (!fallbacks.includes(basename) && !basename.endsWith('.onnx') && basename !== 'vocab.json') return null;
  const prefix = `${modelId}:`;
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('supersub-browser', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const matches = await new Promise((resolve, reject) => {
    const request = db.transaction('modelFiles', 'readonly').objectStore('modelFiles').getAll();
    request.onsuccess = () => resolve(request.result.filter((entry) => entry.key.startsWith(prefix) && entry.path.split('/').pop() === basename));
    request.onerror = () => reject(request.error);
  });
  db.close();
  return matches[0]?.blob || null;
}

export async function getRecommendedAlignerAsset(fileName) {
  const cache = await weightsCache();
  const response = await cache.match(cacheUrl(PERSIAN_ALIGNER.id, fileName));
  if (!response) throw new Error('مدل هم‌ترازی در حافظهٔ مرورگر پیدا نشد. دوباره مدل‌های پیشنهادی را دریافت کنید.');
  return response.arrayBuffer();
}

export async function getImportedAlignerAsset(model, fileName) {
  const path = fileName;
  const direct = await getModelFile(model.id, path);
  if (direct) return direct.blob.arrayBuffer();
  const modelFile = await getOnnxModelFile(model.id, path);
  return modelFile?.arrayBuffer?.() || null;
}

export async function removeStoredModel(model) {
  if (model.remoteCache) {
    const cache = await weightsCache();
    if (model.id === PERSIAN_ALIGNER.id) for (const file of PERSIAN_ALIGNER.files) await cache.delete(cacheUrl(model.id, file.path));
    else await cache.delete(cacheUrl(model.id));
  } else if (model.type === 'onnx') await removeModelFiles(model.id);
  else {
    const cache = await weightsCache();
    await cache.delete(cacheUrl(model.id));
  }
  await removeModel(model.id);
}

export async function clearStoredModels() {
  const models = await getModels();
  for (const model of models) await removeStoredModel(model);
}

export async function readModelFile(id, path) { return getModelFile(id, path); }
