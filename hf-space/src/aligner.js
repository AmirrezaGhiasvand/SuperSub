import { getImportedAlignerAsset, getOnnxModelFile, getRecommendedAlignerAsset } from './model-store.js';

let ortPromise;
const sessions = new Map();

async function ort() {
  if (!ortPromise) ortPromise = import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/+esm');
  return ortPromise;
}

async function asset(model, file) {
  if (model.remoteCache) return getRecommendedAlignerAsset(file);
  const found = await getImportedAlignerAsset(model, file);
  if (!found) throw new Error(`فایل ${file} در پوشهٔ مدل هم‌ترازی پیدا نشد.`);
  return found;
}

async function load(model, device) {
  const ortApi = await ort();
  ortApi.env.wasm.numThreads = 1;
  const modelFile = model.remoteCache ? 'model.int8.onnx' : await findOnnxName(model);
  const [weights, vocabulary] = await Promise.all([asset(model, modelFile), asset(model, 'vocab.json')]);
  const options = { executionProviders: device === 'webgpu' ? ['webgpu'] : ['wasm'], graphOptimizationLevel: 'all' };
  const session = await ortApi.InferenceSession.create(new Uint8Array(weights), options);
  const vocab = JSON.parse(new TextDecoder().decode(vocabulary));
  return { ortApi, session, vocab, modelId: model.id, blankId: Number(vocab['[PAD]'] ?? vocab['<pad>'] ?? vocab['<blk>'] ?? 0) };
}

async function findOnnxName(model) {
  if (model.alignerOnnxPath) return model.alignerOnnxPath;
  const candidates = ['model.int8.onnx', 'model.onnx', 'onnx/model_quantized.onnx', 'onnx/model.onnx'];
  for (const candidate of candidates) {
    try {
      if (model.remoteCache) return candidate;
      if (await getOnnxModelFile(model.id, candidate)) return candidate;
    } catch { /* try next expected export name */ }
  }
  throw new Error('فایل ONNX هم‌ترازی در پوشه پیدا نشد.');
}

export async function createAligner(model, device = 'wasm') {
  if (!model) throw new Error('مدل هم‌ترازی ONNX فارسی را انتخاب کنید.');
  const key = `${model.id}:${device}`;
  if (sessions.has(key)) return sessions.get(key);
  try {
    const loaded = await load(model, device);
    sessions.set(key, loaded);
    return loaded;
  } catch (error) {
    if (device === 'webgpu') {
      const loaded = await load(model, 'wasm');
      sessions.set(`${model.id}:wasm`, loaded);
      return loaded;
    }
    throw error;
  }
}

function normalizedText(text) {
  return text.normalize('NFC')
    .replace(/[\u064A\u0649]/gu, 'ی')
    .replace(/\u0643/gu, 'ک')
    .replace(/[\u064B-\u065F\u0670]/gu, '')
    .replace(/\u200c/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function makeTarget(text, vocab) {
  const unknownId = vocab['<unk>'] ?? vocab['[UNK]'];
  const blankId = Number(vocab['[PAD]'] ?? vocab['<pad>'] ?? vocab['<blk>'] ?? 0);
  const ids = [];
  const ranges = [];
  const words = text.split(' ').filter(Boolean);
  for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
    const word = words[wordIndex];
    const start = ids.length;
    for (const char of word) {
      let id = vocab[char];
      if (id === undefined) {
        if (unknownId === undefined) throw new Error(`حرف «${char}» در واژگان مدل هم‌ترازی نیست.`);
        id = unknownId;
      }
      ids.push(Number(id));
    }
    ranges.push({ word, start, end: ids.length });
    if (wordIndex < words.length - 1) {
      const separator = vocab['|'];
      if (separator !== undefined) ids.push(Number(separator));
    }
  }
  if (!ids.length || ids.length >= 4000) throw new Error('متن این بخش برای هم‌ترازی مناسب نیست.');
  return { ids, ranges, blankId };
}

export async function alignWords(aligner, samples, transcript) {
  const text = normalizedText(transcript);
  if (!text) return [];
  const { ids, ranges, blankId } = makeTarget(text, aligner.vocab);
  const normalized = normalizeWaveform(samples);
  const ortApi = aligner.ortApi;
  const inputs = {};
  const primaryName = aligner.session.inputNames[0];
  inputs[primaryName] = new ortApi.Tensor('float32', normalized, [1, normalized.length]);
  for (const name of aligner.session.inputNames.slice(1)) {
    if (name.toLowerCase().includes('attention_mask')) {
      const mask = new BigInt64Array(normalized.length).fill(1n);
      inputs[name] = new ortApi.Tensor('int64', mask, [1, mask.length]);
    }
  }
  const outputs = await aligner.session.run(inputs);
  const logits = outputs[aligner.session.outputNames[0]];
  const dimensions = logits.dims;
  const frames = Number(dimensions.at(-2));
  const vocabSize = Number(dimensions.at(-1));
  if (!frames || !vocabSize) throw new Error('ابعاد خروجی هم‌ترازی قابل خواندن نیست.');
  const path = ctcViterbi(logits.data, frames, vocabSize, ids, blankId);
  const secondsPerFrame = (samples.length / 16000) / frames;
  const result = ranges.map((range) => {
    const framesForWord = path.filter((point) => point.tokenIndex >= range.start && point.tokenIndex < range.end).map((point) => point.frame);
    if (!framesForWord.length) return null;
    const start = Math.min(...framesForWord) * secondsPerFrame;
    const end = Math.min(samples.length / 16000, (Math.max(...framesForWord) + 1) * secondsPerFrame);
    return { word: range.word, start, end: Math.max(start + .035, end) };
  }).filter(Boolean);
  const coverage = result.length / Math.max(ranges.length, 1);
  if (coverage < .78) throw new Error('بخشی از واژه‌ها با گفتار هم‌تراز نشدند. متن گفتار را بازبینی یا قطعه را دوباره پردازش کنید.');
  return result;
}

function normalizeWaveform(samples) {
  let mean = 0;
  for (let i = 0; i < samples.length; i += 1) mean += samples[i];
  mean /= Math.max(samples.length, 1);
  let variance = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i] - mean;
    variance += value * value;
  }
  const deviation = Math.sqrt(variance / Math.max(samples.length, 1) + 1e-7);
  const result = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) result[i] = (samples[i] - mean) / deviation;
  return result;
}

function ctcViterbi(logits, frames, vocabSize, target, blankId) {
  const expanded = new Int32Array(target.length * 2 + 1);
  expanded[0] = blankId;
  for (let i = 0; i < target.length; i += 1) { expanded[i * 2 + 1] = target[i]; expanded[i * 2 + 2] = blankId; }
  if (expanded.length > frames * 2) throw new Error('متن این قطعه طولانی‌تر از توان هم‌ترازی صوت است.');
  let prior = new Float32Array(expanded.length).fill(-Infinity);
  prior[0] = 0;
  const back = new Int32Array(frames * expanded.length);
  for (let frame = 0; frame < frames; frame += 1) {
    const current = new Float32Array(expanded.length).fill(-Infinity);
    const offset = frame * vocabSize;
    for (let state = 0; state < expanded.length; state += 1) {
      const label = expanded[state];
      let best = prior[state], from = state;
      if (state > 0 && prior[state - 1] > best) { best = prior[state - 1]; from = state - 1; }
      if (state > 1 && label !== blankId && label !== expanded[state - 2] && prior[state - 2] > best) { best = prior[state - 2]; from = state - 2; }
      current[state] = best + Number(logits[offset + label]);
      back[frame * expanded.length + state] = from;
    }
    prior = current;
  }
  let state = prior.at(-1) > prior.at(-2) ? prior.length - 1 : prior.length - 2;
  const path = [];
  for (let frame = frames - 1; frame >= 0; frame -= 1) {
    const tokenIndex = expanded[state] === blankId ? -1 : Math.floor(state / 2);
    path.push({ frame, tokenIndex });
    state = back[frame * expanded.length + state];
  }
  return path.reverse();
}
