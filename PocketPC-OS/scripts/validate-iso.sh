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

if [[ -f "$ISO.sha256" ]]; then
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure and required ISOLINUX modules validated. A QEMU or physical boot test is still required."
