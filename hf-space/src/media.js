import { FFMPEG_CORE_VERSION, FFMPEG_VERSION } from './config.js';

let ffmpegPromise;
async function getFfmpeg(onLog = () => {}) {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const { FFmpeg } = await import(`https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/esm/index.js`);
      const { toBlobURL } = await import(`https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js`);
      const ffmpeg = new FFmpeg();
      ffmpeg.on('log', ({ message }) => onLog(message));
      const root = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd`;
      await ffmpeg.load({
        coreURL: await toBlobURL(`${root}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${root}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ffmpeg;
    })();
  }
  return ffmpegPromise;
}

export async function* audioChunks(file, duration, onProgress = () => {}, cancelled = () => false) {
  const ffmpeg = await getFfmpeg();
  const inputName = `source-${crypto.randomUUID()}`;
  await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
  const chunkSeconds = 30;
  for (let offset = 0; offset < duration; offset += chunkSeconds) {
    if (cancelled()) throw new DOMException('لغو شد', 'AbortError');
    const seconds = Math.min(chunkSeconds, duration - offset);
    const outputName = `audio-${offset}.f32`;
    const rc = await ffmpeg.exec(['-ss', String(offset), '-i', inputName, '-t', String(seconds), '-map', '0:a:0?', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_f32le', '-f', 'f32le', outputName]);
    if (rc !== 0) throw new Error('صدای ویدیو خوانده نشد. فایل را با فرمت دیگری امتحان کنید.');
    const bytes = await ffmpeg.readFile(outputName);
    const exact = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const samples = new Float32Array(exact);
    await ffmpeg.deleteFile(outputName);
    yield { chunks: splitQuiet(samples).map((part) => ({ samples: part.samples, offset: offset + part.start / 16000 })) };
    onProgress(Math.min(65, Math.round((offset + seconds) / duration * 65)), offset + seconds, duration);
  }
  await ffmpeg.deleteFile(inputName);
}

function splitQuiet(samples) {
  const max = 30 * 16000;
  const floor = 20 * 16000;
  const search = 3 * 16000;
  const chunks = [];
  let start = 0;
  while (samples.length - start > max) {
    const ideal = start + max;
    const min = Math.max(start + floor, ideal - search);
    let cut = ideal;
    let quietness = Infinity;
    for (let point = min; point < ideal; point += 1600) {
      let energy = 0;
      for (let i = point; i < Math.min(point + 1600, samples.length); i += 1) energy += samples[i] * samples[i];
      if (energy < quietness) { quietness = energy; cut = point; }
    }
    chunks.push({ samples: samples.slice(start, cut), start });
    start = cut;
  }
  if (start < samples.length) chunks.push({ samples: samples.slice(start), start });
  return chunks;
}
