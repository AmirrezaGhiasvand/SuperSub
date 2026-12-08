import { NAVA_ONNX_MODEL_ID } from './config.js';
import { getModels, getOnnxModelFile } from './model-store.js';

let transformersPromise;
const transcribers = new Map();

export async function inspectDevice() {
  let adapter = null;
  if ('gpu' in navigator && navigator.gpu?.requestAdapter) {
    try {
      adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        const device = await adapter.requestDevice();
        device.destroy();
      }
    } catch { adapter = null; }
  }
  return {
    webgpu: Boolean(adapter),
    isolated: Boolean(crossOriginIsolated),
    threads: navigator.hardwareConcurrency || 2,
    memory: navigator.deviceMemory || null,
  };
}

async function transformers() {
  if (!transformersPromise) transformersPromise = import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm');
  return transformersPromise;
}

function localModelFetch(baseFetch, models) {
  return async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    const localPath = url.pathname.match(/\/models\/supersub\/([^/]+)\/resolve\/[^/]+\/(.+)$/);
    if (localPath) {
      const [, modelId, filePath] = localPath;
      if (models.some((model) => model.id === modelId && model.role === 'asr' && model.type === 'onnx')) {
        const file = await getOnnxModelFile(modelId, decodeURIComponent(filePath));
        if (!file) return new Response('Model file not found in selected folder.', { status: 404 });
        return new Response(file, { headers: { 'content-type': filePath.endsWith('.json') ? 'application/json' : 'application/octet-stream' } });
      }
    }
    return baseFetch(input, init);
  };
}

async function loadOnnxTranscriber(model, device, onProgress) {
  const { pipeline, env } = await transformers();
  const localModelId = model?.type === 'onnx' && model.role === 'asr' ? `supersub/${model.id}` : null;
  const modelId = localModelId || NAVA_ONNX_MODEL_ID;
  if (!modelId) throw new Error('یک پوشهٔ مدل گفتار ONNX را انتخاب کنید یا مدل GGML نوا را نصب کنید.');
  const models = await getModels();
  const baseFetch = env.fetch || fetch.bind(window);
  const runtimeEnv = {
    allowLocalModels: Boolean(localModelId),
    allowRemoteModels: Boolean(!localModelId),
    localModelPath: `${location.origin}/models/`,
    useBrowserCache: true,
    fetch: localModelFetch(baseFetch, models),
  };
  const options = { dtype: 'q8', env: runtimeEnv, progress_callback: onProgress };
  if (device === 'webgpu') options.device = 'webgpu';
  const transcriber = await pipeline('automatic-speech-recognition', modelId, options);
  return { type: 'asr', modelId, transcriber };
}

export async function createOnnxTranscriber(model, device = 'wasm', onProgress) {
  const key = `${model?.id || 'recommended'}:${device}`;
  if (transcribers.has(key)) return transcribers.get(key);
  try {
    const loaded = await loadOnnxTranscriber(model, device, onProgress);
    transcribers.set(key, loaded);
    return loaded;
  } catch (error) {
    if (device === 'webgpu') {
      const loaded = await loadOnnxTranscriber(model, 'wasm', onProgress);
      transcribers.set(`${model?.id || 'recommended'}:wasm`, loaded);
      return loaded;
    }
    throw error;
  }
}

export async function transcribeOnnx(loaded, samples, language = 'fa') {
  const result = await loaded.transcriber(samples, {
    language: language === 'fa' ? 'persian' : language,
    task: 'transcribe',
  });
  return String(result?.text || '').trim();
}

export async function createGgmlWorker() {
  return new Worker(new URL('./ggml-worker.js', import.meta.url));
}
