param(
  [string]$Image = 'emscripten/emsdk:3.1.58'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$sourcePath = Join-Path $repoRoot '.tools\whisper.cpp'
if (-not (Test-Path -LiteralPath (Join-Path $sourcePath 'CMakeLists.txt'))) {
  throw 'Whisper.cpp source is missing. Run the pinned source checkout from hf-space/engines/whisper/README.md.'
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw 'Docker Desktop is required to build the pinned Emscripten engine on Windows.'
}
$expectedCommit = '96ec4d9823e9d0211944172da35f9f29134af990'
$actualCommit = (& git -C $sourcePath rev-parse HEAD).Trim()
if ($actualCommit -ne $expectedCommit) {
  throw "Expected whisper.cpp v1.9.6 at $expectedCommit; found $actualCommit. Follow the pinned checkout instructions first."
}

$sourceMount = $sourcePath.Replace('\', '/')
$outputMount = (Resolve-Path (Join-Path $PSScriptRoot '.')).Path.Replace('\', '/')
$adapterMount = $PSScriptRoot.Replace('\', '/')
$containerScript = @'
set -euo pipefail
if git -C /whisper apply --check /adapter/whisper-nava.patch; then
  git -C /whisper apply /adapter/whisper-nava.patch
elif git -C /whisper diff --quiet -- examples/whisper.wasm/emscripten.cpp; then
  echo 'The pinned NAVA no-timestamps adapter patch did not apply.' >&2
  exit 1
fi
emcmake cmake -S /whisper -B /whisper/build-supersub-wasm \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_SERVER=OFF \
  -DWHISPER_WASM_SINGLE_FILE=ON -DWHISPER_CURL=OFF -DWHISPER_SDL2=OFF
cmake --build /whisper/build-supersub-wasm --target libmain --parallel 2
mkdir -p /output
cp /whisper/build-supersub-wasm/bin/whisper.wasm/main.js /output/whisper.js
cp /whisper/build-supersub-wasm/bin/libmain.worker.js /output/libmain.worker.js
'@
$encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($containerScript))
docker run --rm --mount "type=bind,source=$sourceMount,target=/whisper" --mount "type=bind,source=$adapterMount,target=/adapter" --mount "type=bind,source=$outputMount,target=/output" $Image bash -lc "echo $encoded | base64 -d | bash"
if ($LASTEXITCODE -ne 0) { throw "Emscripten build failed with exit code $LASTEXITCODE." }
Write-Host "Built whisper.cpp engine files in $outputMount"
