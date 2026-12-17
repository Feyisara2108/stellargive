#!/usr/bin/env bash
# Generate the TypeScript bindings package for the contract.
#
# Output goes to frontend/src/lib/bindings/generated/, never to
# frontend/src/lib/bindings/ itself: that directory holds the hand-written
# stellarGive.ts (and its test), and `stellar contract bindings typescript
# --overwrite` deletes everything already in its output directory.
#
# The generated directory is marked with a file this script writes, and the
# script refuses to run if the directory exists with files it did not create.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACT_DIR="$ROOT_DIR/contracts/stellar-give"
WASM="$CONTRACT_DIR/target/wasm32v1-none/release/stellar_give.wasm"
OUT_DIR="$ROOT_DIR/frontend/src/lib/bindings/generated"
MARKER=".generated-by-generate-types"

if ! command -v stellar >/dev/null 2>&1; then
  echo "error: 'stellar' CLI not found in PATH (install it: https://developers.stellar.org/docs/tools/cli)" >&2
  exit 1
fi

# Refuse to overwrite a directory this script did not create.
if [ -e "$OUT_DIR" ] && [ ! -f "$OUT_DIR/$MARKER" ]; then
  if [ ! -d "$OUT_DIR" ] || [ -n "$(ls -A "$OUT_DIR")" ]; then
    echo "error: $OUT_DIR exists and was not created by this script; refusing to overwrite it." >&2
    echo "       Move any hand-written files out of it, or remove it, then re-run." >&2
    exit 1
  fi
fi

# Build the contract first if the WASM is missing.
if [ ! -f "$WASM" ]; then
  if ! command -v cargo >/dev/null 2>&1; then
    echo "error: $WASM is missing and 'cargo' is not installed, so it cannot be built" >&2
    exit 1
  fi
  echo "WASM not found; building contract …"
  (
    cd "$CONTRACT_DIR"
    rustup target add wasm32v1-none >/dev/null 2>&1 || true
    cargo build --target wasm32v1-none --release
  )
fi
[ -f "$WASM" ] || { echo "error: WASM not found at $WASM after build" >&2; exit 1; }

stellar contract bindings typescript \
  --wasm "$WASM" \
  --output-dir "$OUT_DIR" \
  --overwrite

# Mark the directory as ours and keep it out of git (the generated package is
# rebuilt on demand; the hand-written bindings live in ../stellarGive.ts).
touch "$OUT_DIR/$MARKER"
printf '*\n' > "$OUT_DIR/.gitignore"

echo "Bindings generated in $OUT_DIR"
