# Browser edition

Updated 2026-12-08. This is a separate Hugging Face Static Space source at `hf-space/`; it does not replace the Windows-local app.

## Product choices

- Persian interface, RTL layout, mobile-first; Vazirmatn for interface and captions, Martian Mono for timecodes. Brand uses the existing black/white palette and Mansvolve yellow accent. See [design tokens and wireframes](../hf-space/DESIGN.md).
- Video stays in the browser session and is not saved. Generated subtitles, cue times and project settings are stored in browser IndexedDB. Reopening a project requires selecting its video again for preview.
- Models are downloaded only after the user selects Install, or imported from a local file/folder. Weights are cached on the device.
- Browser model formats: ONNX and GGML. CTranslate2 is for the local desktop app only.
- ONNX uses Transformers.js/WebGPU when available and WASM/CPU fallback. GGML uses whisper.cpp WASM; current GGML browser route is CPU. The UI distinguishes GPU availability from actual use by the selected runtime.
- NAVA GGML Q5 is the recommended model, about 530 MB, from `Nimruz/Nava-ggml`.
- NAVA is transcribed in quiet-bounded chunks no longer than 30 seconds; `parseh/aligner-fa` supplies a ready ONNX CTC forced aligner. Its publisher measured about 2.9 GB peak RSS for a 30-second CPU alignment and did not claim real-speech accuracy, so mobile memory use and Persian timing quality remain release risks.

## Files

- `hf-space/index.html`, `styles.css`: Persian RTL responsive shell and mobile editor.
- `hf-space/src/app.js`: video selection, subtitle cue editing, project history, SRT export, model management and generation flow.
- `hf-space/src/model-store.js`, `storage.js`: browser model cache/import and subtitle-only IndexedDB persistence.
- `hf-space/src/runtime.js`: WebGPU detection, ONNX loading and Persian CTC forced alignment.
- `hf-space/src/media.js`, `ggml-worker.js`: local audio extraction and isolated whisper.cpp worker path.
- `hf-space/MODEL-ASSETS.md`: model preparation, engine setup and release acceptance requirements.

## Current implementation state

The UI, local project storage, model manager, audio extraction path, ONNX adapter, CTC alignment code and a whisper.cpp worker adapter are present. The worker now targets the official whisper.cpp WASM example API, with a pinned NAVA no-timestamps patch and the required cross-origin isolation service worker. It has not been built or validated in a real browser. A ready Persian ONNX aligner is configured, but its publisher's timing checks used generated speech rather than real speech. NAVA is beyond the model size the upstream browser example calls comfortable, so mobile memory/performance need particular scrutiny.

The static Space README is `hf-space/README.md`. Publish the contents of `hf-space/` as a Hugging Face Static Space root, for example by creating a `git subtree split --prefix=hf-space` branch. Model weights stay in separate Hub model repositories and are not committed here.

## Known compatibility limits

- ONNX import uses browser folder selection; mobile file managers may not expose directory picking. GGML can be selected as one file. Test target browsers before launch.
- Model and FFmpeg downloads may be large. Device storage and RAM vary. The app must preserve download progress, report errors, and never upload media.
- WebGPU adapter detection is a capability check, not a memory guarantee. Model load failure should retry ONNX on WASM. GGML currently uses CPU/WASM even when a GPU exists.
- NAVA timestamps are not trusted. Do not claim accurate timing until forced alignment has been checked against hand-timed Persian samples.
- The whisper.cpp browser build is pthread-enabled and needs cross-origin isolation; the service worker supplies it on static hosting. GGML runs on CPU/WASM, even when WebGPU exists. The upstream example documents comfortable browser use through small; NAVA is a large-v3-turbo-sized model and may exceed mobile memory or practical runtime limits.
