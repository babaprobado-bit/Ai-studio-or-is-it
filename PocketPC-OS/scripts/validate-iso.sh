#!/usr/bin/env bash
set -Eeuo pipefail

ISO="$1"
if [[ -z "$ISO" ]]; then
  ISO="dist/PocketPC-OS-dev-amd64.iso"
fi
[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }
command -v xorriso >/dev/null 2>&1 || { echo "xorriso is required" >&2; exit 1; }

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

xorriso -indev "$ISO" -report_el_torito plain >"$TMP_DIR/el-torito.txt" 2>&1
cat "$TMP_DIR/el-torito.txt"
grep -qi "El Torito" "$TMP_DIR/el-torito.txt" || {
  echo "No El Torito boot record found" >&2
  exit 1
}

# Extract the actual boot folder so these checks verify ISO contents.
xorriso -osirrox on -indev "$ISO" -extract /isolinux "$TMP_DIR/isolinux" >/dev/null 2>&1 || {
  echo "Could not extract /isolinux from the ISO for validation" >&2
  exit 1
}
for module in isolinux.bin ldlinux.c32 libcom32.c32 libutil.c32 vesamenu.c32; do
  if [[ ! -s "$TMP_DIR/isolinux/$module" ]]; then
    echo "Required ISOLINUX boot file is missing: /isolinux/$module" >&2
    exit 1
  fi
  echo "Found required boot file: /isolinux/$module"
done

ISOLINUX_CFG="$TMP_DIR/isolinux/isolinux.cfg"
LIVE_CFG="$TMP_DIR/isolinux/live.cfg"
[[ -s "$ISOLINUX_CFG" && -s "$LIVE_CFG" ]] || {
  echo "ISOLINUX configuration files are missing from the ISO" >&2
  exit 1
}
grep -qxF "timeout 50" "$ISOLINUX_CFG" || {
  echo "ISOLINUX menu timeout is not set to five seconds" >&2
  exit 1
}

python3 - "$LIVE_CFG" <<'PY'
from pathlib import Path
import sys

lines = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
labels = []
for index, line in enumerate(lines):
    stripped = line.strip()
    if stripped.lower().startswith("label "):
        labels.append((index, stripped.split(None, 1)[1]))

sections = []
for position, (start, label) in enumerate(labels):
    end = labels[position + 1][0] if position + 1 < len(labels) else len(lines)
    sections.append((label, lines[start:end]))

normal = next((body for label, body in sections
               if label.startswith("live-") and "failsafe" not in label), None)
failsafe = next((body for label, body in sections
                 if label.startswith("live-") and "failsafe" in label), None)
if normal is None or failsafe is None:
    raise SystemExit("Expected normal Live and failsafe entries in generated menu")
if not any(line.strip().lower() == "menu default" for line in normal):
    raise SystemExit("Normal Live entry is not marked as the default")
if any(line.strip().lower() == "menu default" for line in failsafe):
    raise SystemExit("Failsafe entry must not be the default")
print("Normal Live is the only default entry; failsafe remains optional.")
PY

if [[ -f "$ISO.sha256" ]]; then
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure, boot modules, menu default and timeout validated."
