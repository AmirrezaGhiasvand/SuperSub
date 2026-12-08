# whisper.cpp browser engine

The engine is built from upstream whisper.cpp **v1.9.6** (commit `96ec4d9823e9d0211944172da35f9f29134af990`) using the official `examples/whisper.wasm` Emscripten target. The build is pinned to Emscripten **3.1.58**. The resulting `whisper.js` is a generated artifact and is intentionally not committed; NAVA weights are never part of this source tree.

## Build on Windows

1. Install and start Docker Desktop with the Linux container engine.
2. From the repository root, clone the pinned upstream source into the ignored tools directory:

   ```powershell
   New-Item -ItemType Directory -Force .tools | Out-Null
   git clone --filter=blob:none https://github.com/ggml-org/whisper.cpp.git .tools/whisper.cpp
   git -C .tools/whisper.cpp checkout 96ec4d9823e9d0211944172da35f9f29134af990
   git -C .tools/whisper.cpp submodule update --init --recursive
   ```

3. Build the browser files:

   ```powershell
   .\hf-space\engines\whisper\build.ps1
   ```

The repository workflow `Build SuperSub whisper.cpp browser engine` also builds `whisper.js` and publishes it as a seven-day downloadable Actions artifact. Emscripten 3.1.58 embeds its pthread worker in this file. After downloading the artifact, place `whisper.js` beside this README before publishing the Static Space.

The build downloads the pinned Emscripten image on first use and needs internet access. On Linux/macOS, follow the upstream Emscripten setup for version 3.1.58, then run `emcmake cmake` and build the `libmain` target with the same options shown in `build.ps1`. The build produces a single `whisper.js` file.

## Runtime requirements and limits

- The upstream WASM target uses pthreads and therefore requires cross-origin isolation. `hf-space/coi-serviceworker.js` supplies the COOP/COEP headers for static hosting; the first visit may reload once while the service worker takes control.
- The adapter in `src/ggml-worker.js` calls the actual upstream API (`FS_createDataFile`, `init`, `full_default`) and waits for whisper.cpp's timing completion message before returning the transcription.
- The upstream example documents comfortable browser use only through the small model size. NAVA is a large-v3-turbo-sized model. Its GGML file may exceed browser memory or practical CPU limits, especially on phones. A successful compile alone does not mean NAVA inference is supported on all devices.
- GGML runs on CPU/WASM. WebGPU detection does not accelerate this build. User-provided ONNX Whisper models can use WebGPU through the separate ONNX path.
- Validate model loading and 30-second Persian inference in current Android Chrome, iOS Safari, and desktop Chromium before enabling public generation. The app must report memory/load failures without losing the user's project.

Upstream source and licensing: [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp), MIT. This integration is a separate worker adapter around the upstream WASM example.
