#!/bin/sh
# Build from a checkout with the Blood 0.0.23 release toolchain on PATH.
set -eu
cd "$(dirname "$0")/../engine"
mkdir -p ../out
blood --version
blood check
blood test --release
blood build blameframe.root --target wasm32-unknown-unknown --emit cdylib --export-memory --release --opt 3 -o ../out/blameframe.wasm
