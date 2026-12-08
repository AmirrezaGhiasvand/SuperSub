# Current status

## Separate Hugging Face browser edition (in progress)

As of 2026-12-08, the Persian RTL mobile-first app shell is present in `hf-space/`, alongside rather than replacing the local app. It has a browser model manager for NAVA GGML/ONNX imports, video preview, subtitle-only local project history, cue editing and SRT export. The browser pipeline source includes Transformers.js ONNX fallback logic, a configured Parseh Persian CTC aligner, local FFmpeg audio extraction, a whisper.cpp adapter patched for NAVA no-timestamps mode, and a cross-origin isolation service worker.

The pinned whisper.cpp WASM runtime is built and included in `hf-space/engines/whisper/whisper.js` (GitHub Actions run 48038462278, whisper.cpp v1.9.6, Emscripten 3.1.58). This edition is **not release-ready**: no real-browser inference/UI or real-speech alignment acceptance run has been completed. The available aligner publisher reports high peak memory use and no real-speech accuracy claim. NAVA is larger than the upstream browser example's comfortable model range; mobile memory/performance are unverified. See [browser edition context](web-edition.md) and [model asset steps](../hf-space/MODEL-ASSETS.md).

Updated 2026-11-16. Current code is on main; this snapshot replaces historical implementation notes.

## Implemented

- Dependency-only Windows setup. Models are chosen locally; optional manual downloads never run during setup.
- Resident Load/Unload and disposable CPU INT8 inference with 2 threads, bounded <=60s windows, original timeline offsets and native-memory-failure recovery.
- FFmpeg browser preview and normalized PCM, delayed-audio leading-silence preservation, direct samples bypassing PyAV metadata_errors.
- Navbar project name/Generate/Cancel, browse only for new workspaces, left history/settings and default-open right inspector.
- Editor follows the cue under the playhead; gaps retain selection. Text/timing focus pauses playback and protects edits until focus leaves.
- Subtitle-only 180px timeline: zoom, drag/trim, snapping, boundary buttons, Alt bypass and start/end-at-playhead controls. Left/Right .1s, Shift arrows 1s, Up/Down subtitle starts. Single-click plays/selects; Enter/double-click edits; Escape clears selection.
- Autosave, project reset/restoration/deletion, SRT download and global forward/backward sync shifts.
- Default automatic word counts based on pauses (.45s, configurable .1–2s), optional manual limit, punctuation and 6s readability limits.
- Centered native fullscreen captions, fixed 16:9 letterboxing, compact desktop layout and Mansvolve-inspired monochrome/pill UI. Inter/Vazirmatn/Martian Mono fonts and OFL licenses are bundled.
- Versioned module startup/no-store responses prevent stale export failures.
- README now has verified comparison/download/file-role tables and ready-to-load instructions, checked 2026-11-16. No model weights were downloaded for documentation verification.

## Verified

28 Python tests and 10 JavaScript startup/timeline tests pass. DOM checks cover active-cue following, navbar, hidden browsing, default-open editor, keyboard/snapping, autosave and project restoration. Actual Turbo passed load/reuse/unload, silence and an eight-second speech sample yielding 11 timed words. FFmpeg conversion and delayed-audio fixtures pass.

File listings verified: Small, Medium, Large V3 Turbo, Large V3, Givia Persian source and Nava CT2. Only existing Turbo has local inference smoke results; other models are not accuracy/runtime benchmarks.

## Remaining

Real-browser visual/fullscreen/responsive/accessibility QA, full offline checks, long-file stress tests and comparative Persian accuracy/timing benchmarks remain outstanding. Large models can exceed system memory; greedy decoding/chunk cuts may affect recognition. Pause segmentation is not forced alignment.

Preview/audio extraction can finish the active step after cancellation. Restart does not resume jobs; empty imports can remain outside history. No GPU inference, Nava/forced alignment, batch queue, burned-in export, translation or diarization.

Runtime is FastAPI/static JS/JSON. React/TypeScript/Tailwind/SQLite were original proposals, not installation prerequisites. Data/assets/models/venv/tools/secrets are excluded from Git; licensed fonts in web/fonts are shipped source dependencies.

Supported-model policy update: user chose to keep the existing engine. Public recommendations and download helper now list Small, Medium, Turbo and Large V3 only. No conversion-only source or disabled Nava option is offered. Nava registrations are rejected and legacy entries are hidden without deleting files. Existing working local Persian CT2 models remain supported. install_models.py never converts and only fetches the exact runtime files.
