export const NAVA_GGML = Object.freeze({
  id: 'nava-ggml-q5',
  name: 'نوا · GGML Q5',
  type: 'ggml',
  url: 'https://huggingface.co/Nimruz/Nava-ggml/resolve/main/ggml-nava-q5_0.bin?download=true',
  sizeBytes: 530_000_000,
  source: 'Nimruz/Nava-ggml',
});

export const PERSIAN_ALIGNER = Object.freeze({
  id: 'parseh-aligner-fa',
  name: 'هم‌تراز فارسی · CTC int8',
  type: 'onnx',
  role: 'aligner',
  repo: 'parseh/aligner-fa',
  files: [
    { path: 'model.int8.onnx', url: 'https://huggingface.co/parseh/aligner-fa/resolve/main/model.int8.onnx?download=true', sizeBytes: 356_000_000 },
    { path: 'vocab.json', url: 'https://huggingface.co/parseh/aligner-fa/resolve/main/vocab.json?download=true', sizeBytes: 700 },
  ],
});

// Set this after publishing a validated browser-ready NAVA Whisper ONNX model.
export const NAVA_ONNX_MODEL_ID = '';
export const WHISPER_WASM_URL = './engines/whisper/whisper.js';
export const FFMPEG_VERSION = '0.12.15';
export const FFMPEG_CORE_VERSION = '0.12.10';
