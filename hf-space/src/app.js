import { NAVA_GGML } from './config.js';
import { activeModel, clearStoredModels, getGgmlBytes, importGgml, importOnnxFolder, installRecommended, listModels, removeStoredModel, setActiveAligner, setActiveModel } from './model-store.js';
import { createGgmlWorker, createOnnxTranscriber, inspectDevice, transcribeOnnx } from './runtime.js';
import { alignWords, createAligner } from './aligner.js';
import { audioChunks } from './media.js';
import { getProject, getProjects, removeProject, saveProject } from './storage.js';

const $ = (selector) => document.querySelector(selector);
const ui = {
  welcome: $('#welcome-view'), editor: $('#editor-view'), history: $('#history-view'),
  videoInput: $('#video-input'), replaceInput: $('#replace-input'), dropZone: $('#drop-zone'),
  player: $('#video-player'), frame: $('#video-frame'), placeholder: $('#video-placeholder'),
  caption: $('#caption-overlay'), timeline: $('#timeline'), cueText: $('#cue-text'),
  cueStart: $('#cue-start'), cueEnd: $('#cue-end'), cueCount: $('#cue-count'),
  models: $('#model-sheet'), generation: $('#generation-sheet'), message: $('#toast'),
};

let state = {
  project: null, videoFile: null, videoUrl: null, duration: 0, selected: -1,
  device: { webgpu: false }, asrModel: null, alignerModel: null,
  worker: null, cancelled: false, saving: null, toastTimer: null,
  settings: { language: 'fa', automatic: true, pause: 0.45, limit: 8 },
};

function showToast(message, duration = 3200) {
  ui.message.textContent = message;
  ui.message.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => ui.message.classList.remove('visible'), duration);
}

function faNumber(number) {
  return String(number).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

function time(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60).toString().padStart(2, '0');
  const remainder = (value % 60).toFixed(1).padStart(4, '0');
  return `${minutes}:${remainder}`;
}

function srtTime(seconds) {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(millis / 3600000);
  const minutes = Math.floor(millis / 60000) % 60;
  const secs = Math.floor(millis / 1000) % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis % 1000).padStart(3, '0')}`;
}

function persistSettings() {
  state.settings = {
    language: $('#video-language').value,
    automatic: $('#automatic-cues').checked,
    pause: Math.min(2, Math.max(.1, Number($('#pause-threshold').value) || .45)),
    limit: Math.min(30, Math.max(1, Number($('#word-limit').value) || 8)),
  };
  $('#word-limit').disabled = state.settings.automatic;
}

function projectRecord() {
  if (!state.project) return null;
  return {
    ...state.project,
    videoName: state.videoFile?.name || state.project.videoName || '',
    cues: state.project.cues || [],
    settings: { ...state.settings },
    updatedAt: Date.now(),
    generated: Boolean(state.project.generated || state.project.cues?.length),
  };
}

function queueSave() {
  if (!state.project || !state.project.cues?.length) return;
  clearTimeout(state.saving);
  $('#save-state').textContent = 'در حال ذخیره…';
  state.saving = setTimeout(async () => {
    try {
      state.project = projectRecord();
      await saveProject(state.project);
      $('#save-state').textContent = 'ذخیره‌شده روی این دستگاه';
    } catch (error) {
      $('#save-state').textContent = 'ذخیره نشد';
      showToast(error.message || 'ذخیرهٔ پروژه انجام نشد.');
    }
  }, 300);
}

function createProject(file) {
  state.selected = -1;
  state.project = {
    id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''), videoName: file.name,
    cues: [], generated: false, createdAt: Date.now(), updatedAt: Date.now(), settings: { ...state.settings },
  };
  $('#project-name').textContent = state.project.name;
  $('#project-delete').hidden = true;
  $('#save-state').textContent = 'زیرنویسی ذخیره نشده';
  showEditor();
}

function showEditor() {
  ui.welcome.hidden = true;
  ui.history.hidden = true;
  ui.editor.hidden = false;
  renderCues();
  updateCaption();
}

function showWelcome() {
  releaseVideo();
  state.project = null;
  state.selected = -1;
  ui.editor.hidden = true;
  ui.history.hidden = true;
  ui.welcome.hidden = false;
}

function releaseVideo() {
  ui.player.pause();
  ui.player.removeAttribute('src');
  ui.player.load();
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  state.videoUrl = null;
  state.videoFile = null;
  state.duration = 0;
  ui.placeholder.hidden = false;
  $('#clip-name').textContent = state.project?.videoName || 'بدون فایل';
  $('#generate').disabled = true;
}

function openProject(project) {
  state.selected = -1;
  state.project = { ...project, cues: project.cues || [] };
  state.settings = { ...state.settings, ...(project.settings || {}) };
  $('#project-name').textContent = project.name || 'پروژهٔ بدون نام';
  $('#clip-name').textContent = project.videoName || 'ویدیو دوباره انتخاب نشده';
  $('#video-language').value = state.settings.language || 'fa';
  $('#automatic-cues').checked = state.settings.automatic !== false;
  $('#pause-threshold').value = state.settings.pause || .45;
  $('#word-limit').value = state.settings.limit || 8;
  persistSettings();
  $('#project-delete').hidden = false;
  $('#save-state').textContent = 'زیرنویس‌ها روی این دستگاه ذخیره شده‌اند';
  showEditor();
  releaseVideo();
  $('#clip-name').textContent = project.videoName ? `برای پیش‌نمایش، ${project.videoName} را دوباره انتخاب کنید` : 'ویدیو دوباره انتخاب نشده';
  $('#generate').disabled = true;
}

async function attachVideo(file, isNew) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !file.type.startsWith('audio/') && !/\.(mp4|mov|mkv|webm|mp3|wav|m4a|aac)$/i.test(file.name)) {
    showToast('این فایل ویدیو یا صدا نیست.');
    return;
  }
  if (isNew || !state.project) createProject(file);
  else {
    state.project.videoName = file.name;
    $('#clip-name').textContent = file.name;
  }
  releaseVideo();
  state.videoFile = file;
  state.videoUrl = URL.createObjectURL(file);
  ui.player.src = state.videoUrl;
  ui.placeholder.hidden = true;
  $('#clip-name').textContent = file.name;
  $('#project-name').textContent = state.project.name;
  ui.player.onloadedmetadata = () => {
    state.duration = Number.isFinite(ui.player.duration) ? ui.player.duration : 0;
    $('#generate').disabled = !state.asrModel || !state.alignerModel;
    updateTimelineTimes();
  };
  ui.player.onerror = () => showToast('مرورگر نمی‌تواند این ویدیو را پخش کند. برای ساخت زیرنویس، فایل صوتی سازگار انتخاب کنید.');
  if (isNew) showEditor();
  updateCaption();
}

function renderCues() {
  const cues = state.project?.cues || [];
  ui.timeline.replaceChildren();
  $('#cue-count').textContent = `${faNumber(cues.length)} جمله`;
  if (!cues.length) {
    const empty = document.createElement('p');
    empty.className = 'timeline-empty';
    empty.textContent = 'بعد از ساخت زیرنویس، جمله‌ها اینجا دیده می‌شوند.';
    ui.timeline.append(empty);
    $('#empty-editor').hidden = false;
    $('#caption-editor').hidden = true;
    $('#download-srt').disabled = true;
    return;
  }
  $('#empty-editor').hidden = state.selected >= 0;
  $('#caption-editor').hidden = state.selected < 0;
  $('#download-srt').disabled = false;
  cues.forEach((cue, index) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'timeline-row';
    row.setAttribute('aria-current', index === state.selected ? 'true' : 'false');
    const stamp = document.createElement('span');
    stamp.className = 'timeline-time';
    stamp.textContent = time(cue.start);
    const textNode = document.createElement('span');
    textNode.className = 'timeline-text';
    textNode.dir = 'auto';
    textNode.textContent = cue.text;
    row.append(stamp, textNode);
    row.addEventListener('click', () => selectCue(index, true));
    ui.timeline.append(row);
  });
  if (state.selected >= 0 && state.selected < cues.length) fillEditor();
}

function fillEditor() {
  const cue = state.project?.cues?.[state.selected];
  if (!cue) return;
  $('#empty-editor').hidden = true;
  $('#caption-editor').hidden = false;
  ui.cueText.value = cue.text;
  ui.cueStart.value = Number(cue.start).toFixed(2);
  ui.cueEnd.value = Number(cue.end).toFixed(2);
  $('#cue-position').textContent = `${faNumber(state.selected + 1)} از ${faNumber(state.project.cues.length)}`;
  $('#project-delete').hidden = false;
}

function selectCue(index, play) {
  const cues = state.project?.cues || [];
  if (!cues[index]) return;
  state.selected = index;
  renderCues();
  ui.timeline.querySelectorAll('.timeline-row')[index]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  ui.player.currentTime = cues[index].start;
  if (play && state.videoFile) ui.player.play().catch(() => {});
  updateCaption();
}

function updateCaption() {
  const cue = state.project?.cues?.find((item) => ui.player.currentTime >= item.start && ui.player.currentTime <= item.end);
  ui.caption.textContent = cue?.text || '';
  if (cue) {
    const index = state.project.cues.indexOf(cue);
    if (index !== state.selected) {
      state.selected = index;
      renderCues();
    }
  }
}

function updateTimelineTimes() {
  if (!Number.isFinite(ui.player.currentTime)) return;
  ui.frame.dataset.time = time(ui.player.currentTime);
}

async function refreshModelState() {
  const models = await listModels();
  state.asrModel = models.find((model) => model.active && (model.type === 'ggml' || model.role === 'asr')) || null;
  state.alignerModel = models.find((model) => model.role === 'aligner' && model.selectedAligner) || models.find((model) => model.role === 'aligner') || null;
  $('#active-model').textContent = state.asrModel ? `مدل گفتار: ${state.asrModel.name}` : 'مدلی بارگذاری نشده است';
  $('#aligner-state').textContent = state.alignerModel ? `مدل «${state.alignerModel.name}» آماده است` : 'مدل ONNX هم‌ترازی هنوز انتخاب نشده است';
  setDeviceStatus();
  $('#generate').disabled = !state.videoFile || !state.asrModel || !state.alignerModel;
  renderModelList(models);
  return models;
}

function renderModelList(models) {
  const list = $('#model-list');
  list.replaceChildren();
  models.forEach((model) => {
    const active = model.role === 'aligner' ? model.id === state.alignerModel?.id : model.id === state.asrModel?.id;
    const row = document.createElement('div');
    row.className = 'model-row';
    row.dataset.active = String(active);
    const label = document.createElement('span');
    label.className = 'model-row-name';
    label.textContent = model.name;
    const meta = document.createElement('small');
    meta.className = 'model-row-meta';
    meta.textContent = `${model.role === 'aligner' ? 'هم‌ترازی' : 'گفتار'} · ${model.type.toUpperCase()} · ${formatBytes(model.bytes || 0)}`;
    label.append(meta);
    const actions = document.createElement('span');
    actions.className = 'model-row-actions';
    if (!active) {
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.textContent = 'انتخاب';
      choose.addEventListener('click', async () => {
        if (model.role === 'aligner') await setActiveAligner(model.id);
        else await setActiveModel(model.id);
        await refreshModelState();
      });
      actions.append(choose);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'پاک‌کردن';
    remove.addEventListener('click', async () => {
      await removeStoredModel(model);
      await refreshModelState();
      showToast('مدل از حافظهٔ این مرورگر پاک شد.');
    });
    actions.append(remove);
    row.append(label, actions);
    list.append(row);
  });
}

function setDeviceStatus() {
  const badge = $('#device-status');
  if (state.device.webgpu) {
    badge.dataset.mode = 'gpu';
    badge.innerHTML = state.asrModel?.type === 'ggml'
      ? '<i></i><span>GPU شناسایی شد · مدل GGML با CPU</span>'
      : '<i></i><span>شتاب GPU در دسترس</span>';
  } else {
    badge.dataset.mode = 'cpu';
    badge.innerHTML = '<i></i><span>حالت CPU · سازگار با مرورگر</span>';
  }
}

function setPhase(text, percent, engineText = 'محلی') {
  $('#generation-phase').textContent = text;
  $('#generation-progress').value = Math.max(0, Math.min(100, percent));
  $('#generation-percent').textContent = `${faNumber(Math.round(percent))}٪`;
  $('#generation-engine').textContent = engineText;
}

async function loadGgmlWorker(model) {
  if (!state.device.isolated) throw new Error('موتور GGML به جداسازی امن مرورگر نیاز دارد. صفحه را تازه کنید تا تنظیمات اجرای محلی فعال شود.');
  const worker = await createGgmlWorker();
  const bytes = await getGgmlBytes(model.id);
  state.worker = worker;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { worker.terminate(); reject(new Error('بارگذاری مدل بیشتر از زمان معمول طول کشید.')); }, 180000);
    worker.onmessage = (event) => {
      if (event.data.type === 'loaded') { clearTimeout(timeout); resolve(worker); }
      if (event.data.type === 'error') { clearTimeout(timeout); worker.terminate(); reject(new Error(event.data.message)); }
    };
    worker.onerror = (event) => { clearTimeout(timeout); worker.terminate(); reject(new Error(event.message || 'موتور GGML بارگذاری نشد.')); };
    worker.postMessage({ type: 'load', model: bytes }, [bytes]);
  });
}

function runGgml(worker, samples, offset, language = 'fa') {
  return new Promise((resolve, reject) => {
    const handler = (event) => {
      if (event.data.type === 'result') { worker.removeEventListener('message', handler); resolve(event.data); }
      if (event.data.type === 'error') { worker.removeEventListener('message', handler); reject(new Error(event.data.message)); }
    };
    worker.addEventListener('message', handler);
    const buffer = samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength);
    worker.postMessage({ type: 'run', samples: buffer, offset, language }, [buffer]);
  });
}

function makeCues(words, settings) {
  const cues = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    cues.push({ start: Math.max(0, group[0].start), end: Math.max(group[0].start + .12, group.at(-1).end), text: group.map((item) => item.word).join(' ').trim() });
    group = [];
  };
  for (const word of words) {
    const previous = group.at(-1);
    if (previous && ((word.start - previous.end >= settings.pause) || (!settings.automatic && group.length >= settings.limit) || word.end - group[0].start > 6)) flush();
    group.push(word);
    if (/[.!؟?؛،]$/u.test(word.word)) flush();
  }
  flush();
  return cues;
}

async function generateSubtitles() {
  if (!state.videoFile || !state.asrModel) { showToast('ابتدا فایل و مدل گفتار را انتخاب کنید.'); return; }
  if (!state.alignerModel) { showToast('برای زمان‌بندی دقیق، مدل ONNX هم‌ترازی فارسی را انتخاب کنید.'); ui.models.showModal(); return; }
  persistSettings();
  if (state.settings.language !== 'fa' && state.asrModel.id === NAVA_GGML.id) {
    showToast('مدل نوا برای زبان فارسی آموزش دیده است.');
    return;
  }
  state.cancelled = false;
  state.busy = true;
  $('#cancel-generation').textContent = 'لغو پردازش';
  $('#generation').showModal();
  setPhase('آماده‌سازی مدل و صدا…', 0);
  const started = Date.now();
  try {
    let worker = null;
    let transcriber = null;
    if (state.asrModel.type === 'ggml') {
      setPhase('بارگذاری مدل نوا…', 4, 'GGML · WASM');
      worker = await loadGgmlWorker(state.asrModel);
    } else {
      setPhase('بارگذاری مدل ONNX…', 4, state.device.webgpu ? 'WebGPU' : 'WASM · CPU');
      try { transcriber = await createOnnxTranscriber(state.asrModel, state.device.webgpu ? 'webgpu' : 'wasm'); }
      catch (error) {
        if (state.device.webgpu) {
          showToast('GPU در این مدل آماده نشد؛ پردازش با CPU ادامه دارد.');
          transcriber = await createOnnxTranscriber(state.asrModel, 'wasm');
        } else throw error;
      }
    }
    const aligner = await createAligner(state.alignerModel, state.device.webgpu ? 'webgpu' : 'wasm');
    const words = [];
    let chunkCount = 0;
    setPhase('استخراج صدا از ویدیو…', 8, state.device.webgpu ? 'GPU در دسترس' : 'CPU');
    for await (const part of audioChunks(state.videoFile, state.duration, (percent) => setPhase('استخراج صدا از ویدیو…', 8 + percent * .55, 'روی دستگاه شما'))) {
      for (const chunk of part.chunks) {
        if (state.cancelled) throw new DOMException('لغو شد', 'AbortError');
        chunkCount += 1;
        const base = 40 + Math.min(40, chunkCount * 2);
        setPhase(`تشخیص گفتار · بخش ${faNumber(chunkCount)}`, base, state.asrModel.type === 'ggml' ? 'GGML · WASM' : (state.device.webgpu ? 'WebGPU' : 'WASM · CPU'));
        const text = state.asrModel.type === 'ggml'
          ? (await runGgml(worker, chunk.samples, 0, state.settings.language)).text
          : await transcribeOnnx(transcriber, chunk.samples, state.settings.language);
        if (!text) continue;
        setPhase(`هم‌ترازی دقیق واژه‌ها · بخش ${faNumber(chunkCount)}`, Math.min(92, base + 3), 'Persian CTC · ONNX');
        const aligned = await alignWords(aligner, chunk.samples, text);
        aligned.forEach((word) => words.push({ ...word, start: word.start + chunk.offset, end: word.end + chunk.offset }));
      }
    }
    if (state.cancelled) throw new DOMException('لغو شد', 'AbortError');
    if (!words.length) throw new Error('گفتاری برای زیرنویس پیدا نشد.');
    state.project.cues = makeCues(words.sort((a, b) => a.start - b.start), state.settings);
    state.project.generated = true;
    state.selected = 0;
    state.project = projectRecord();
    await saveProject(state.project);
    $('#save-state').textContent = 'زیرنویس‌ها روی این دستگاه ذخیره شدند';
    $('#project-delete').hidden = false;
    renderCues();
    setPhase('زیرنویس آماده است.', 100, `تمام‌شده در ${faNumber(Math.round((Date.now() - started) / 1000))} ثانیه`);
    setTimeout(() => ui.generation.close(), 450);
    showToast(`${faNumber(state.project.cues.length)} زیرنویس با هم‌ترازی واژه‌ها ساخته شد.`);
  } catch (error) {
    if (error?.name === 'AbortError' || state.cancelled) {
      ui.generation.close();
      showToast('پردازش لغو شد.');
    } else {
      console.error(error);
      setPhase('ساخت زیرنویس انجام نشد.', 0, 'خطا');
      $('#cancel-generation').textContent = 'بستن';
      showToast(error.message || 'ساخت زیرنویس انجام نشد.', 6000);
    }
  } finally {
    state.busy = false;
    state.worker?.terminate();
    state.worker = null;
  }
}

function downloadSrt() {
  const cues = state.project?.cues || [];
  if (!cues.length) return;
  const contents = cues.map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`).join('\n');
  const blob = new Blob([`\uFEFF${contents}`], { type: 'text/plain;charset=utf-8' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `${state.project.name || 'supersub'}.srt`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

async function renderHistory() {
  const list = $('#history-list');
  list.replaceChildren();
  const projects = (await getProjects()).filter((project) => project.generated && project.cues?.length).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!projects.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'هنوز زیرنویسی ساخته نشده است.';
    list.append(empty);
  }
  projects.forEach((project) => {
    const item = document.createElement('div');
    item.className = 'history-item';
    const open = document.createElement('button');
    open.className = 'history-open';
    open.type = 'button';
    open.innerHTML = `${escapeHtml(project.name)}<small>${faNumber(project.cues.length)} جمله · ویدیو برای پیش‌نمایش دوباره انتخاب شود</small>`;
    open.addEventListener('click', () => openProject(project));
    const del = document.createElement('button');
    del.className = 'history-delete';
    del.type = 'button';
    del.textContent = 'حذف';
    del.addEventListener('click', async () => { await removeProject(project.id); renderHistory(); });
    item.append(open, del);
    list.append(item);
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function showHistory() {
  ui.welcome.hidden = true;
  ui.editor.hidden = true;
  ui.history.hidden = false;
  renderHistory();
}

function updateCueFromEditor() {
  const cue = state.project?.cues?.[state.selected];
  if (!cue) return;
  const start = Number(ui.cueStart.value);
  const end = Number(ui.cueEnd.value);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return;
  cue.text = ui.cueText.value;
  cue.start = start;
  cue.end = end;
  queueSave();
  renderCues();
  updateCaption();
}

function bindEvents() {
  ui.videoInput.addEventListener('change', () => { const file = ui.videoInput.files?.[0]; ui.videoInput.value = ''; attachVideo(file, true); });
  ui.replaceInput.addEventListener('change', () => { const file = ui.replaceInput.files?.[0]; ui.replaceInput.value = ''; attachVideo(file, false); });
  $('#replace-video').addEventListener('click', () => ui.replaceInput.click());
  ui.dropZone.addEventListener('dragover', (event) => { event.preventDefault(); ui.dropZone.classList.add('dragging'); });
  ui.dropZone.addEventListener('dragleave', () => ui.dropZone.classList.remove('dragging'));
  ui.dropZone.addEventListener('drop', (event) => { event.preventDefault(); ui.dropZone.classList.remove('dragging'); attachVideo(event.dataTransfer.files?.[0], true); });
  $('#new-project').addEventListener('click', showWelcome);
  $('#history-open').addEventListener('click', showHistory);
  $('#history-back').addEventListener('click', () => { ui.history.hidden = true; ui.welcome.hidden = false; });
  $('#history-new').addEventListener('click', showWelcome);
  $('#models-open').addEventListener('click', () => ui.models.showModal());
  $('#models-open-editor').addEventListener('click', () => ui.models.showModal());
  $('#generate').addEventListener('click', generateSubtitles);
  $('#download-srt').addEventListener('click', downloadSrt);
  $('#cancel-generation').addEventListener('click', () => {
    if (!state.busy) { ui.generation.close(); return; }
    state.cancelled = true;
    state.worker?.terminate();
    state.worker = null;
  });
  $('#expand-video').addEventListener('click', () => ui.frame.requestFullscreen?.().catch(() => {}));
  $('#cue-text').addEventListener('input', updateCueFromEditor);
  $('#cue-start').addEventListener('change', updateCueFromEditor);
  $('#cue-end').addEventListener('change', updateCueFromEditor);
  $('#cue-prev').addEventListener('click', () => selectCue(Math.max(0, state.selected - 1), false));
  $('#cue-next').addEventListener('click', () => selectCue(Math.min((state.project?.cues?.length || 1) - 1, state.selected + 1), false));
  $('#cue-play').addEventListener('click', () => { if (state.project?.cues?.[state.selected]) { ui.player.currentTime = state.project.cues[state.selected].start; ui.player.play().catch(() => {}); } });
  $('#cue-delete').addEventListener('click', () => {
    if (!state.project?.cues?.length) return;
    state.project.cues.splice(state.selected, 1);
    state.selected = Math.min(state.selected, state.project.cues.length - 1);
    if (!state.project.cues.length) { state.project.generated = false; state.project.cues = []; }
    renderCues(); queueSave();
  });
  $('#project-delete').addEventListener('click', async () => {
    if (state.project?.id) await removeProject(state.project.id);
    showWelcome();
  });
  $('#timeline-toggle').addEventListener('click', (event) => {
    const expanded = event.currentTarget.getAttribute('aria-expanded') === 'true';
    event.currentTarget.setAttribute('aria-expanded', String(!expanded));
    ui.timeline.hidden = expanded;
    event.currentTarget.textContent = expanded ? 'بازکردن' : 'جمع‌کردن';
  });
  ui.player.addEventListener('timeupdate', () => { updateCaption(); updateTimelineTimes(); });
  ui.player.addEventListener('loadedmetadata', () => {
    state.duration = Number.isFinite(ui.player.duration) ? ui.player.duration : 0;
    $('#generate').disabled = !state.asrModel || !state.alignerModel;
  });
  ui.timeline.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp') { event.preventDefault(); selectCue(Math.max(0, state.selected - 1), false); }
    if (event.key === 'ArrowDown') { event.preventDefault(); selectCue(Math.min((state.project?.cues?.length || 1) - 1, state.selected + 1), false); }
  });
  $('#theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('supersub-theme', next);
  });
  $('#automatic-cues').addEventListener('change', persistSettings);
  $('#pause-threshold').addEventListener('change', persistSettings);
  $('#word-limit').addEventListener('change', persistSettings);
  $('#video-language').addEventListener('change', persistSettings);

  $('#install-nava').addEventListener('click', async () => {
    const button = $('#install-nava');
    const panel = $('#model-progress');
    const progress = panel.querySelector('progress');
    button.disabled = true;
    panel.hidden = false;
    try {
      await installRecommended((percent, received, total) => {
        progress.value = percent;
        $('#model-progress-label').textContent = `${faNumber(percent)}٪ · ${formatBytes(received)} از ${formatBytes(total)}`;
      });
      await refreshModelState();
      showToast('مدل نوا روی همین دستگاه ذخیره شد.');
    } catch (error) { showToast(error.message || 'دریافت مدل انجام نشد.', 6000); }
    finally { button.disabled = false; }
  });

  $('#ggml-input').addEventListener('change', async (event) => {
    try { await importGgml(event.target.files?.[0]); await refreshModelState(); showToast('مدل GGML انتخاب شد.'); }
    catch (error) { showToast(error.message || 'مدل انتخاب نشد.'); }
    event.target.value = '';
  });
  $('#onnx-input').addEventListener('change', async (event) => {
    try {
      const role = $('#onnx-role').value;
      await importOnnxFolder(event.target.files, role, (percent, current, total) => {
        $('#active-model').textContent = `ذخیرهٔ فایل‌های مدل: ${faNumber(current)} از ${faNumber(total)} · ${faNumber(percent)}٪`;
      });
      await refreshModelState();
      showToast(role === 'aligner' ? 'مدل هم‌ترازی ONNX انتخاب شد.' : 'مدل گفتار ONNX انتخاب شد.');
    } catch (error) { showToast(error.message || 'مدل ONNX انتخاب نشد.', 5000); }
    event.target.value = '';
  });
  $('#clear-models').addEventListener('click', async () => {
    await clearStoredModels();
    await refreshModelState();
    showToast('مدل‌های ذخیره‌شده پاک شدند.');
  });
  $('#aligner-help').addEventListener('click', () => showToast('مدل گفتار و هم‌ترازی هر دو باید ONNX باشند. برای راهنمای آماده‌سازی، بخش MODEL-ASSETS در مخزن سوپِرساب را ببینید.', 6000));
}

function formatBytes(bytes) {
  if (!bytes) return '۰ بایت';
  const unit = bytes < 1024 ** 3 ? 'مگابایت' : 'گیگابایت';
  const value = bytes < 1024 ** 3 ? bytes / 1024 ** 2 : bytes / 1024 ** 3;
  return `${faNumber(value.toFixed(1))} ${unit}`;
}

async function init() {
  const theme = localStorage.getItem('supersub-theme') || 'dark';
  document.documentElement.dataset.theme = theme;
  bindEvents();
  state.device = await inspectDevice();
  setDeviceStatus();
  const models = await refreshModelState();
  const aligner = models.find((model) => model.role === 'aligner');
  const asr = await activeModel();
  if (asr) state.asrModel = asr;
  if (aligner) state.alignerModel = aligner;
  const requested = new URLSearchParams(location.search).get('project');
  if (requested) {
    const project = await getProject(requested);
    if (project?.generated) openProject(project);
  }
}

init().catch((error) => {
  console.error(error);
  showToast(error.message || 'سوپِرساب در این مرورگر آماده نشد.', 7000);
});
