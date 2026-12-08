# Browser model assets

The Hugging Face Static Space serves only the UI and engine files. Keep model weights in a separate Hugging Face model repository; do not commit them here.

## Recommended NAVA model

NAVA's ready-to-use GGML export is `Nimruz/Nava-ggml/ggml-nava-q5_0.bin` (about 0.53 GB). The app downloads it only after the user selects **Install recommended**. It is cached locally for reuse.

NAVA was trained without reliable timestamp tokens. SuperSub transcribes quiet-bounded chunks (maximum 30 seconds), then runs forced alignment with a Persian CTC model to get word-level times.

## Persian alignment ONNX

The recommended installer gets `parseh/aligner-fa/model.int8.onnx` and `vocab.json` directly from Hugging Face. This is a ready CTC forced-alignment network; it takes 16 kHz mono audio and the known transcript. The model card reports about 2.9 GB peak RSS for its 30-second CPU benchmark. That is a serious constraint for phones and low-memory computers, even though its ONNX file is about 356 MB. The published checks used generated speech for timing monotonicity and do not establish real-speech timing accuracy. SuperSub must not promise perfect alignment; transcript errors, accents, noise, and vocabulary coverage affect timing.

Users may also import a compatible Persian ONNX aligner folder containing an ONNX file and `vocab.json`. Keep the model attribution/licence with any redistribution. The recommended config is in `src/config.js`.

## NAVA ONNX (optional)

NAVA's source Transformers weights do not currently include a browser-ready ONNX export. To offer NAVA through Transformers.js, export the source checkpoint with Optimum, quantize the ONNX weights, compare the export against the source, publish it separately and configure `NAVA_ONNX_MODEL_ID`. A user-provided ONNX Whisper model can be selected without that recommended artifact.

## whisper.cpp browser engine

The upstream whisper.cpp v1.9.6 browser target is compiled and included at `engines/whisper/whisper.js`. Rebuild it with the pinned instructions in [`engines/whisper/README.md`](engines/whisper/README.md). Its upstream build uses pthreads; `coi-serviceworker.js` enables cross-origin isolation for the static Space. The adapter patches the upstream example to use NAVA's required no-timestamps mode and emit transcript text for the Persian forced aligner. Emscripten 3.1.58 embeds its pthread worker in the generated file. The official browser example documents limits above small model size, so NAVA on phones remains an unverified high-memory case.

The application detects WebGPU, but only uses it for GGML if `engines/whisper-webgpu/` is populated by a tested browser-compatible build. Otherwise it reports CPU/WASM. Do not label GGML GPU-accelerated just because `navigator.gpu` exists.

## Acceptance before enabling accurate generation

1. Compare NAVA source output with GGML and ONNX exports on clean speech, conversational speech, noisy speech, names, mixed Persian/English and long audio.
2. Verify quiet-point chunks never exceed 30 seconds and all returned word offsets are restored correctly.
3. Measure forced-alignment word coverage and boundary error against manually checked references.
4. Confirm GPU allocation failure retries CPU, and that cancel/low-memory errors leave the subtitle editor usable.
5. Test the recommended download and model cache on current Android Chrome and iOS Safari devices. Do not claim universal mobile compatibility before this passes.
