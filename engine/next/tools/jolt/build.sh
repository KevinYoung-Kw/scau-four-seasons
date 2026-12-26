#!/bin/bash
# SPDX-License-Identifier: MIT
# Run from engine/ with bash next/tools/jolt/build.sh [--check]
set -eu
cd "$(dirname "$0")/../../.."
jolt="${JOLT_ROOT:-../../tools15/JoltPhysics}"
sdk="${EMSDK_ROOT:-../../tools15/emsdk}"
sysroot="$sdk/upstream/emscripten/cache/sysroot"
build="$PWD/local/v15/jolt"
export TMPDIR="$build/" CLANG_MODULE_CACHE_PATH="$build/modules" XDG_CACHE_HOME="$build/cache"
mkdir -p "$build" "$CLANG_MODULE_CACHE_PATH" "$XDG_CACHE_HOME" local/v15/rebind
flags=(-std=c++17 -I"$jolt" -DNDEBUG -fno-rtti -fno-exceptions -ffp-contract=off -fno-math-errno)
# Use emsdk's LLVM + sysroot directly to generate a self-contained, scalar
# WebAssembly module. No loader module, Emscripten runtime or JS imports.
"$sdk/upstream/bin/clang++" --target=wasm32-unknown-emscripten --sysroot="$sysroot" \
  -idirafter "$sysroot/include/compat" "${flags[@]}" -O3 -nostdlib \
  -Wl,--no-entry,--export=limit,--export=output,--export-memory,--strip-all \
  -Wl,-z,stack-size=8192,--initial-memory=65536,--max-memory=65536 \
  next/tools/jolt/joints.cpp -o "$build/joints.wasm"
cp "$build/joints.wasm" local/v15/rebind/joints.wasm
wc -c local/v15/rebind/joints.wasm
if [[ "${1:-}" == --check ]]; then
  "${CXX:-clang++}" "${flags[@]}" -O2 next/tools/jolt/native.cpp -o "$build/native"
  JOLT_NATIVE="$build/native" node --import tsx --test next/tests/jolt.test.ts
fi
