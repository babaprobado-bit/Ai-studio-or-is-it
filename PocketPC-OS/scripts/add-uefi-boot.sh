#!/usr/bin/env bash
set -Eeuo pipefail

ISO="$1"
[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }

for tool in grub-mkstandalone mkfs.vfat mmd mcopy xorriso; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "Missing UEFI image dependency: $tool" >&2
    exit 1
  }
done

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
EFI_IMAGE="$TMP_DIR/pocketpc-efi.img"
EFI_EXECUTABLE="$TMP_DIR/BOOTX64.EFI"
GRUB_CONFIG="$TMP_DIR/grub.cfg"
OUTPUT_ISO="$TMP_DIR/PocketPC-OS-uefi-amd64.iso"
REPORT="$TMP_DIR/el-torito.txt"

cat > "$GRUB_CONFIG" <<'GRUB'
set timeout=5
set default=0
insmod part_gpt
insmod part_msdos
insmod fat
insmod iso9660
insmod search
insmod search_fs_file
insmod linux
search --no-floppy --set=root --file /live/vmlinuz

menuentry 'PocketPC OS (Live)' {
  linux /live/vmlinuz boot=live components username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us console=tty0 console=ttyS0,115200n8 systemd.show_status=1 systemd.log_target=console
  initrd /live/initrd.img
}

menuentry 'PocketPC OS (Persistent Live)' {
  linux /live/vmlinuz boot=live components username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us console=tty0 console=ttyS0,115200n8 systemd.show_status=1 systemd.log_target=console persistence persistence-label=persistence
  initrd /live/initrd.img
}
GRUB

grub-mkstandalone \
  --format=x86_64-efi \
  --modules="part_gpt part_msdos fat iso9660 search search_fs_file linux normal configfile boot" \
  --output="$EFI_EXECUTABLE" \
  "boot/grub/grub.cfg=$GRUB_CONFIG"
[[ -s "$EFI_EXECUTABLE" ]] || {
  echo "GRUB did not produce the x86_64 EFI boot executable" >&2
  exit 1
}

dd if=/dev/zero of="$EFI_IMAGE" bs=1M count=16 status=none
# FAT volume labels are limited to 11 characters; keep this label portable.
mkfs.vfat -F 32 -n PPC_EFI "$EFI_IMAGE" >/dev/null
mmd -i "$EFI_IMAGE" ::/EFI
mmd -i "$EFI_IMAGE" ::/EFI/BOOT
mcopy -i "$EFI_IMAGE" "$EFI_EXECUTABLE" ::/EFI/BOOT/BOOTX64.EFI
mcopy -i "$EFI_IMAGE" "$GRUB_CONFIG" ::/EFI/BOOT/grub.cfg

xorriso \
  -indev "$ISO" \
  -outdev "$OUTPUT_ISO" \
  -map "$EFI_IMAGE" /boot/grub/efi.img \
  -append_partition 2 0xef "$EFI_IMAGE" \
  -boot_image any replay \
  -boot_image any next \
  -boot_image any efi_path=--interval:appended_partition_2:all:: \
  -commit

[[ -s "$OUTPUT_ISO" ]] || {
  echo "xorriso did not create the UEFI-enabled ISO" >&2
  exit 1
}
xorriso -indev "$OUTPUT_ISO" -report_el_torito plain > "$REPORT" 2>&1
cat "$REPORT"
grep -Eq 'El Torito boot img.*BIOS' "$REPORT" || {
  echo "The UEFI update removed the existing BIOS boot entry" >&2
  exit 1
}
grep -Eiq 'El Torito boot img.*(EFI|UEFI)' "$REPORT" || {
  echo "The ISO is missing its El Torito EFI boot entry" >&2
  exit 1
}

mv -- "$OUTPUT_ISO" "$ISO"
sha256sum "$ISO" > "$ISO.sha256"
echo "PocketPC BIOS + UEFI boot entries added: $ISO"
cat "$ISO.sha256"

# Build a separate standalone loader for Windows USB-free UEFI boot.
# The ISO must be stored at the same relative path on an existing NTFS volume.
WINDOWS_LOADER_DIR="$(dirname "$ISO")/windows-usbless"
WINDOWS_EFI_EXECUTABLE="$WINDOWS_LOADER_DIR/grubx64.efi"
WINDOWS_GRUB_CONFIG="$TMP_DIR/windows-usbless-grub.cfg"
WINDOWS_ISO_GRUB_PATH="/PocketPC-OS/PocketPC-OS-dev-amd64.iso"
mkdir -p "$WINDOWS_LOADER_DIR"

cat > "$WINDOWS_GRUB_CONFIG" <<'WINDOWS_GRUB'
set timeout=5
set default=0
insmod part_gpt
insmod part_msdos
insmod fat
insmod ntfs
insmod search
insmod search_fs_file
insmod loopback
insmod iso9660
insmod linux

set pocketpc_iso_path="/PocketPC-OS/PocketPC-OS-dev-amd64.iso"
menuentry 'PocketPC OS (Internal Disk ISO)' {
  search --no-floppy --file --set=root "$pocketpc_iso_path"
  loopback loop "$pocketpc_iso_path"
  linux (loop)/live/vmlinuz boot=live findiso=/PocketPC-OS/PocketPC-OS-dev-amd64.iso components username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us console=tty0 console=ttyS0,115200n8 systemd.show_status=1 systemd.log_target=console
  initrd (loop)/live/initrd.img
}
WINDOWS_GRUB

grub-mkstandalone \
  --format=x86_64-efi \
  --modules="part_gpt part_msdos fat ntfs search search_fs_file loopback iso9660 linux normal configfile boot" \
  --output="$WINDOWS_EFI_EXECUTABLE" \
  "boot/grub/grub.cfg=$WINDOWS_GRUB_CONFIG"
[[ -s "$WINDOWS_EFI_EXECUTABLE" ]] || {
  echo "GRUB did not produce the standalone Windows USB-free EFI loader" >&2
  exit 1
}
grub-file --is-x86_64-efi "$WINDOWS_EFI_EXECUTABLE" || {
  echo "The standalone Windows USB-free loader is not a valid x86_64 EFI executable" >&2
  exit 1
}
echo "Standalone Windows USB-free UEFI loader created: $WINDOWS_EFI_EXECUTABLE"
sha256sum "$WINDOWS_EFI_EXECUTABLE"
