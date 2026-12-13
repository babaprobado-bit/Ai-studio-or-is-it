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

# live-build in the Trixie environment may still emit the obsolete
# "trixie/updates" security suite. Disable that generated entry; the
# correct trixie-security archive is supplied in config/archives for both
# the build chroot and the resulting live system.
lb config \
  --mode debian \
  --distribution trixie \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --bootloader grub-pc \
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
  --bootappend-live "boot=live components username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us"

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
