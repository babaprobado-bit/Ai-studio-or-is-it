#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "$EUID" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi
for tool in lb debootstrap xorriso mksquashfs; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing build dependency: $tool" >&2; exit 1; }
done

# GitHub's contents API creates regular files. live-build hooks and the
# Openbox autostart entry must be executable inside the image.
chmod 0755 \
  config/hooks/live/0100-pocketpc-permissions.hook.chroot \
  config/includes.chroot/usr/local/bin/pocketpc-shell \
  config/includes.chroot/etc/skel/.config/openbox/autostart

if [[ "${CLEAN_BUILD:-0}" == "1" ]]; then
  lb clean --purge || true
fi

# Ubuntu 24.04's live-build (3.0~a57) uses the singular --bootloader option.
# ISO images use Syslinux/ISOLINUX; this creates the boot record required by
# the iso-hybrid post-processing stage. UEFI is validated as a separate step.
lb config \
  --mode debian \
  --distribution trixie \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --bootloader syslinux \
  --archive-areas "main contrib non-free-firmware" \
  --security false \
  --debian-installer false \
  --firmware-binary true \
  --firmware-chroot true \
  --memtest none \
  --apt-recommends true \
  --initsystem systemd \
  --iso-application "PocketPC OS" \
  --iso-publisher "PocketPC Project" \
  --iso-volume "POCKETPC_OS" \
  --bootappend-live "boot=live components username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us console=tty0 console=ttyS0,115200n8 systemd.show_status=1 systemd.log_target=console"

# Debian publishes Contents indexes below each archive component (main/),
# but the packaged live-build helper still requests them at the suite root.
# Patch that lookup in the ephemeral CI builder; do not mutate the guest OS.
LIVE_BUILD_KERNEL_HELPER="/usr/lib/live/build/lb_chroot_linux-image"
if [[ ! -f "$LIVE_BUILD_KERNEL_HELPER" ]]; then
  echo "Cannot find live-build kernel helper: $LIVE_BUILD_KERNEL_HELPER" >&2
  exit 1
fi
python3 - "$LIVE_BUILD_KERNEL_HELPER" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
source = path.read_text(encoding="utf-8")
replacements = (
    ("/dists/${LB_PARENT_DISTRIBUTION}/Contents-${LB_ARCHITECTURES}.gz",
     "/dists/${LB_PARENT_DISTRIBUTION}/main/Contents-${LB_ARCHITECTURES}.gz"),
    ("/dists/${LB_DISTRIBUTION}/Contents-${LB_ARCHITECTURES}.gz",
     "/dists/${LB_DISTRIBUTION}/main/Contents-${LB_ARCHITECTURES}.gz"),
)
changed = 0
for old, new in replacements:
    if old in source:
        source = source.replace(old, new)
        changed += 1
if changed == 0 and "/main/Contents-${LB_ARCHITECTURES}.gz" not in source:
    raise SystemExit("Unsupported live-build helper: Contents index URL pattern not found")
path.write_text(source, encoding="utf-8")
print(f"Patched live-build Contents index lookup ({changed} replacement(s)).")
PY

lb build
mkdir -p dist
ISO_SOURCE="$(find . -maxdepth 1 -type f -name '*.iso' -printf '%T@ %p\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
if [[ -z "$ISO_SOURCE" || ! -s "$ISO_SOURCE" ]]; then
  echo "live-build did not produce an ISO in $ROOT_DIR" >&2
  exit 1
fi
ISO_OUTPUT="$ROOT_DIR/dist/PocketPC-OS-dev-amd64.iso"
cp -- "$ISO_SOURCE" "$ISO_OUTPUT"
sha256sum "$ISO_OUTPUT" > "$ISO_OUTPUT.sha256"
echo "PocketPC OS ISO created: $ISO_OUTPUT"
cat "$ISO_OUTPUT.sha256"
