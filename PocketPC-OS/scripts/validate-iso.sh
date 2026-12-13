#!/usr/bin/env bash
set -Eeuo pipefail

ISO="${1:-dist/PocketPC-OS-dev-amd64.iso}"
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

# ISOLINUX 6.04 requires ldlinux.c32 before it can display or load the menu.
# Extract the boot directory and fail early if a required BIOS module is absent.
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
grep -Eiq '^[[:space:]]*timeout[[:space:]]+50[[:space:]]*
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure and required ISOLINUX modules validated. A QEMU or physical boot test is still required."
 "$ISOLINUX_CFG" || {
  echo "ISOLINUX menu timeout is not set to five seconds" >&2
  exit 1
}
python3 - "$LIVE_CFG" <<'PY'
from pathlib import Path
import re
import sys

lines = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
label_indexes = [i for i, line in enumerate(lines)
                 if re.match(r"^\\s*label\\s+", line, re.IGNORECASE)]
sections = []
for n, start in enumerate(label_indexes):
    end = label_indexes[n + 1] if n + 1 < len(label_indexes) else len(lines)
    sections.append((lines[start], lines[start:end]))

normal = next((body for label, body in sections
               if re.match(r"^\\s*label\\s+live-(?!.*failsafe)\\S*\\s*$", label, re.IGNORECASE)), None)
failsafe = next((body for label, body in sections
                 if re.match(r"^\\s*label\\s+live-\\S*-failsafe\\s*$", label, re.IGNORECASE)), None)
if normal is None or failsafe is None:
    raise SystemExit("Expected normal Live and failsafe entries in generated menu")
if not any(re.match(r"^\\s*menu\\s+default\\s*$", line, re.IGNORECASE) for line in normal):
    raise SystemExit("Normal Live entry is not marked as the default")
if any(re.match(r"^\\s*menu\\s+default\\s*$", line, re.IGNORECASE) for line in failsafe):
    raise SystemExit("Failsafe entry must not be the default")
print("Normal Live is the only default entry; failsafe remains optional.")
PY

if [[ -f "$ISO.sha256" ]]; then
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure and required ISOLINUX modules validated. A QEMU or physical boot test is still required."
