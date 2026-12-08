/*
 * Adapter for whisper.cpp's official Emscripten `whisper.wasm` example.
 * That API returns before its pthread finishes; whisper_print_timings is the
 * completion signal emitted by whisper.cpp after inference ends.
 */
const WHISPER_JS = new URL('../engines/whisper/whisper.js', self.location.href).href;
const WHISPER_WORKER = new URL('../engines/whisper/libmain.worker.js', self.location.href).href;
let engine = null;
let instance = 0;
let captured = [];
let runTimer = 0;
let finishRun = null;

function output(line) {
  const value = String(line);
  if (finishRun) {
    if (value.startsWith('supersub_text:')) {
      const text = value.slice('supersub_text:'.length).trim();
      if (text) captured.push(text);
    }
    if (value.includes('whisper_print_timings:')) {
      clearTimeout(runTimer);
      const done = finishRun;
      finishRun = null;
      done();
    }
  }
}

async function load(model) {
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  self.Module = {
    print: output,
    printErr: output,
    locateFile: (name) => name.endsWith('.worker.js') ? WHISPER_WORKER : new URL(name, WHISPER_JS).href,
    onRuntimeInitialized: resolveReady,
    onAbort: (reason) => rejectReady(new Error(`موتور whisper.cpp متوقف شد: ${reason}`)),
  };
  importScripts(WHISPER_JS);
  engine = self.Module;
  await Promise.race([
    ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('راه‌اندازی موتور WASM بیش از حد طول کشید.')), 180000)),
  ]);
  if (!engine.FS_createDataFile || !engine.init || !engine.full_default) {
    throw new Error('نسخهٔ موتور whisper.cpp با رابط SuperSub سازگار نیست.');
  }
  const bytes = new Uint8Array(model);
  engine.FS_createDataFile('/', 'nava.bin', bytes, true, true);
  instance = engine.init('/nava.bin');
  if (!instance) throw new Error('بارگذاری مدل GGML ناموفق بود. این مدل یا دستگاه با موتور مرورگر سازگار نیست.');
  self.postMessage({ type: 'loaded' });
}

async function transcribe(samples, language, offset) {
  if (!engine || !instance) throw new Error('ابتدا مدل GGML را بارگذاری کنید.');
  if (finishRun) throw new Error('پردازش صوتی دیگری در جریان است.');
  captured = [];
  const completed = new Promise((resolve, reject) => {
    finishRun = resolve;
    runTimer = setTimeout(() => {
      finishRun = null;
      reject(new Error('پردازش این بخش بیش از ۳۰ دقیقه طول کشید.'));
    }, 30 * 60 * 1000);
  });
  const result = engine.full_default(instance, new Float32Array(samples), language, 2, false);
  if (result !== 0) {
    clearTimeout(runTimer);
    finishRun = null;
    throw new Error(`موتور whisper.cpp خطای ${result} داد.`);
  }
  await completed;
  const text = captured.join(' ').trim();
  self.postMessage({ type: 'result', segments: [], text });
}

self.onmessage = async (event) => {
  const { type, model, samples, language = 'fa', offset = 0 } = event.data || {};
  try {
    if (type === 'load') await load(model);
    if (type === 'run') await transcribe(samples, language, offset);
  } catch (error) {
    self.postMessage({ type: 'error', message: error?.message || String(error) });
  }
};
