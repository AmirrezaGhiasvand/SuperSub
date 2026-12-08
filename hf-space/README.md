---
title: SuperSub
emoji: 🎬
colorFrom: yellow
colorTo: gray
sdk: static
pinned: false
short_description: Persian subtitles, generated privately in your browser.
---

# SuperSub Web

Persian-first, browser-only subtitle editor. Video stays on the device. Subtitle projects are saved in this browser; video files are not retained.

## Deploy as a Hugging Face Static Space

This folder is the Space root. Publish its contents to a new **Static** Space, or create a branch from this folder with `git subtree split --prefix=hf-space -b supersub-space` and push that branch to the Space's `main` branch.

The recommended download combines [NAVA Q5 GGML](https://huggingface.co/Nimruz/Nava-ggml) for speech recognition with [Parseh Persian forced alignment ONNX](https://huggingface.co/parseh/aligner-fa) for word timing. Both are fetched only after the user chooses **Install recommended**, then cached by this browser. The aligner card reports validation limits; the model has not been validated on real speech by its publisher.

## Model choices

- **Install recommended:** downloads NAVA Q5 GGML (about 530 MB) and the Parseh int8 ONNX aligner (about 356 MB), plus its vocabulary, after the user chooses the action.
- **Locate downloaded model:** choose one GGML file or an ONNX model folder. ONNX models must be compatible with Transformers.js Whisper ASR.
- GPU status is checked in the browser. ONNX prefers WebGPU then uses WASM/CPU. GGML uses the bundled whisper.cpp WebAssembly engine; a WebGPU engine can be selected when a compatible build is provided. CPU fallback is available.
- CTranslate2 models are not supported by this browser app. Use the existing local SuperSub app for those models.

## Current limitation

The Persian aligner is available as a ready ONNX download. The compiled whisper.cpp browser engine is included at `engines/whisper/whisper.js`; rebuild it with `engines/whisper/README.md` when updating the pinned source. NAVA weights are not checked in. The engine requires cross-origin isolation and carries substantial memory/performance limits for NAVA on phones. Alignment code and this end-to-end browser pipeline have not been validated in a real browser; see `MODEL-ASSETS.md` for acceptance details.

No video or transcript is sent to a SuperSub server. Model files are fetched directly from Hugging Face only when requested and cached by the browser.
