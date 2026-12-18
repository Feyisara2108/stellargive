#!/usr/bin/env bash
# Prints a size breakdown of the optimized stellar_give.wasm:
#   - each wasm section (code, data, and every custom section)
#   - total bytes of `doc` strings in the contract spec
#   - code-body size of each exported contract function
#
# Section and function sizes are read with Python's standard library, so this
# script does not add a Cargo or npm dependency. The Stellar CLI (already
# required by scripts/build-contract.sh) supplies the spec JSON.
#
# scripts/** is a NOTE-level path: this file exists so size-reduction changes
# can show which section and which function they affected.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACT_DIR="$ROOT_DIR/contracts/stellar-give"
LIB_RS="$CONTRACT_DIR/src/lib.rs"
OPTIMIZED_WASM="$CONTRACT_DIR/target/wasm32v1-none/release/stellar_give.optimized.wasm"

if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: python3 is required to parse wasm sections and per-function sizes, and it was not found in PATH." >&2
    exit 1
fi

if command -v stellar >/dev/null 2>&1; then
    CLI=stellar
elif command -v soroban >/dev/null 2>&1; then
    CLI=soroban
else
    echo "Error: neither 'stellar' nor 'soroban' CLI found in PATH. Install the Stellar CLI to read contract-spec doc strings." >&2
    exit 1
fi

echo "Building optimized contract..."
bash "$ROOT_DIR/scripts/build-contract.sh"

if [ ! -f "$OPTIMIZED_WASM" ]; then
    echo "Error: optimized wasm not found at $OPTIMIZED_WASM" >&2
    exit 1
fi

SPEC_JSON="$(mktemp)"
trap 'rm -f "$SPEC_JSON"' EXIT

if ! "$CLI" contract info interface --wasm "$OPTIMIZED_WASM" --output json >"$SPEC_JSON"; then
    echo "Error: '$CLI contract info interface' failed, so spec doc-string size cannot be measured." >&2
    exit 1
fi

python3 - "$OPTIMIZED_WASM" "$LIB_RS" "$SPEC_JSON" <<'PY'
import json
import pathlib
import sys

wasm_path, lib_path, spec_path = sys.argv[1:]
data = pathlib.Path(wasm_path).read_bytes()
if data[:4] != b"\0asm":
    sys.exit(f"Error: {wasm_path} is not a wasm binary.")

def leb(buf, i):
    result = 0
    shift = 0
    while i < len(buf):
        byte = buf[i]
        i += 1
        result |= (byte & 0x7F) << shift
        if byte < 0x80:
            return result, i
        shift += 7
        if shift > 63:
            raise ValueError("LEB128 integer is too long")
    raise ValueError("truncated LEB128")

def read_name(buf, i):
    length, i = leb(buf, i)
    end = i + length
    return buf[i:end].decode("utf-8", "replace"), end

SECTION_NAMES = {
    1: "type",
    2: "import",
    3: "function",
    4: "table",
    5: "memory",
    6: "global",
    7: "export",
    8: "start",
    9: "element",
    10: "code",
    11: "data",
    12: "data count",
}

i = 8
sections = []
while i < len(data):
    section_id = data[i]
    i += 1
    size, i = leb(data, i)
    payload = data[i : i + size]
    i += size
    custom_name = ""
    if section_id == 0 and payload:
        custom_name, _ = read_name(payload, 0)
    sections.append((section_id, custom_name, size, payload))

print()
print(f"Optimized wasm: {wasm_path}")
print(f"Total size:     {len(data)} bytes")
print()
print("Wasm sections")
print("-------------")
print(f"{'Section':<24} {'Bytes':>10}")
for section_id, custom_name, size, _payload in sections:
    if section_id == 0:
        label = f"custom:{custom_name or '(unnamed)'}"
    else:
        label = SECTION_NAMES.get(section_id, f"id:{section_id}")
    print(f"{label:<24} {size:10d}")

import_funcs = 0
exports = []
code_sizes = []
for section_id, _name, _size, payload in sections:
    if section_id == 2:
        count, j = leb(payload, 0)
        for _ in range(count):
            _mod, j = read_name(payload, j)
            _field, j = read_name(payload, j)
            kind = payload[j]
            j += 1
            if kind == 0:
                import_funcs += 1
                _type_idx, j = leb(payload, j)
            elif kind == 1:
                j += 1  # table limits flag is followed by more; not needed
                # Fall through is unsafe. Imports of non-functions are rare in
                # this contract; bail if we see one so the report is not wrong.
                raise SystemExit(
                    "Error: wasm import is not a function; this report only sizes function imports."
                )
            else:
                raise SystemExit(
                    f"Error: unsupported wasm import kind {kind}; refusing to guess function sizes."
                )
    elif section_id == 7:
        count, j = leb(payload, 0)
        for _ in range(count):
            name, j = read_name(payload, j)
            kind = payload[j]
            j += 1
            index, j = leb(payload, j)
            if kind == 0:
                exports.append((name, index))
    elif section_id == 10:
        count, j = leb(payload, 0)
        for _ in range(count):
            body_size, j = leb(payload, j)
            code_sizes.append(body_size)
            j += body_size

fn_names = []
for line in pathlib.Path(lib_path).read_text().splitlines():
    stripped = line.strip()
    if stripped.startswith("pub fn "):
        fn_names.append(stripped.split("(", 1)[0].removeprefix("pub fn ").strip())

by_export = {}
for name, index in exports:
    body_index = index - import_funcs
    if body_index < 0 or body_index >= len(code_sizes):
        by_export[name] = None
    else:
        by_export[name] = code_sizes[body_index]

print()
print("Exported contract functions")
print("---------------------------")
print(f"{'Function':<32} {'Code bytes':>10}")
missing = []
for name in fn_names:
    size = by_export.get(name)
    if size is None:
        missing.append(name)
        print(f"{name:<32} {'MISSING':>10}")
    else:
        print(f"{name:<32} {size:10d}")

if missing:
    raise SystemExit(
        "Error: exported code size missing for: " + ", ".join(missing)
    )

def collect_docs(node, found):
    if isinstance(node, dict):
        doc = node.get("doc")
        if isinstance(doc, str):
            found.append(doc)
        for value in node.values():
            collect_docs(value, found)
    elif isinstance(node, list):
        for value in node:
            collect_docs(value, found)

spec = json.loads(pathlib.Path(spec_path).read_text())
docs = []
collect_docs(spec, docs)
total = sum(len(item.encode("utf-8")) for item in docs)
print()
print("Contract spec doc strings")
print("-------------------------")
print(f"Count: {len(docs)}")
print(f"Total: {total} bytes")
PY
