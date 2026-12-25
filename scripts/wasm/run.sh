#!/bin/sh
# Rebuild and test locally. No compiler or Wasm binary is used by the web app.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -f "$work/trace.wasm" && rmdir "$work"' EXIT
"${ZIG:-zig}" cc -target wasm32-freestanding -O3 -msimd128 -mnontrapping-fptoint \
  -fno-fast-math -ffp-contract=off -nostdlib -Wl,--no-entry -Wl,--strip-all \
  -Wl,-z,stack-size=65536 -Wl,--export=ground -Wl,--export=density \
  -Wl,--export=canopy -Wl,--export=cars -Wl,--export=result -o "$work/trace.wasm" trace.c
node bench.mjs "$work/trace.wasm" "$@"
