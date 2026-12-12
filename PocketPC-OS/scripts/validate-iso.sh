#!/usr/bin/env bash
set -Eeuo pipefail
ISO="${1:-dist/PocketPC-OS-dev-amd64.iso}"
[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }
command -v xorriso >/dev/null 2>&1 || { echo "xorriso is required" >&2; exit 1; }
REPORT="$(mktemp)"
trap 'rm -f "$REPORT"' EXIT
xorriso -indev "$ISO" -report_el_torito plain 2>&1 | tee "$REPORT"
grep -qi "El Torito" "$REPORT" || { echo "No El Torito boot record found" >&2; exit 1; }
if [[ -f "$ISO.sha256" ]]; then
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure validation passed. A QEMU or physical boot test is still required."
