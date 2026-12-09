#!/usr/bin/env bash
# Builds the strong bot (tools/pvp-rust as a library) as WebAssembly into packages/shared/src/data/pvpBot.wasm.
# Needs rustup's stable toolchain with the wasm32-unknown-unknown target (Homebrew: `brew install rustup`, then
# `rustup toolchain install stable --target wasm32-unknown-unknown`).
set -euo pipefail
cd "$(dirname "$0")/.."
RUSTUP=$(command -v rustup || echo /opt/homebrew/opt/rustup/bin/rustup)
[ -x "$RUSTUP" ] || { echo "rustup not found" >&2; exit 1; }
export RUSTC=$("$RUSTUP" which rustc --toolchain stable)
"$RUSTUP" run stable cargo build --release --lib --target wasm32-unknown-unknown \
  --manifest-path tools/pvp-rust/Cargo.toml --target-dir tools/pvp-rust/target-dev
cp tools/pvp-rust/target-dev/wasm32-unknown-unknown/release/pvp.wasm packages/shared/src/data/pvpBot.wasm
echo "pvpBot.wasm: $(wc -c < packages/shared/src/data/pvpBot.wasm) bytes"
