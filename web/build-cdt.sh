#!/bin/sh
# Optional maintainer build. Static deployments use the checked-in module.
set -eu
cd "$(dirname "$0")/.."
include=PythonCDT/CDT/CDT/include
if ! test -f "$include/CDT.h"; then
  echo 'Initialize PythonCDT and its CDT submodule before rebuilding.' >&2
  exit 1
fi
zig c++ -target wasm32-wasi -mexec-model=reactor -std=c++17 -Os -DNDEBUG \
  -fno-exceptions -DCDT_DISABLE_EXCEPTIONS -fno-rtti -ffp-contract=off -isystem "$include" \
  -Wl,--export=pointBuffer -Wl,--export=wallBuffer -Wl,--export=faceBuffer \
  -Wl,--export=triangulate -Wl,-z,stack-size=1048576 -Wl,--max-memory=16777216 -Wl,--strip-all \
  web/cdt.cpp -o web/public/cdt.wasm
chmod 644 web/public/cdt.wasm
