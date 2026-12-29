#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "$EUID" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi
for tool in lb debootstrap xorriso mksquashfs grub-mkstandalone grub-file mkfs.vfat mmd mcopy; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing build dependency: $tool" >&2; exit 1; }
done

# GitHub's contents API creates regular files. live-build hooks and the
# Openbox autostart entry must be executable inside the image.
chmod 0755 \
  config/hooks/0100-pocketpc-permissions.hook.chroot \
  config/includes.chroot/usr/local/bin/pocketpc-shell \
  config/includes.chroot/etc/skel/.config/openbox/autostart

if [[ "${CLEAN_BUILD:-0}" == "1" ]]; then
  lb clean --purge || true
fi

# Ubuntu 24.04's live-build (3.0~a57) uses the singular --bootloader option.
# The initial live-build pass creates the BIOS ISOLINUX image. A standalone
# x86_64 GRUB EFI application is added after the live filesystem is built.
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

# Ubuntu 24.04 ships an older live-build template with legacy Syslinux paths.
# Debian 13 moved the ISOLINUX binary and BIOS menu modules. Stage real files
# in the template: ISOLINUX must be able to load ldlinux.c32 from the ISO root
# at /isolinux, not follow a host-only symlink.
LIVE_BUILD_ROOT="${LIVE_BUILD:-/usr/share/live/build}"
ISOLINUX_TEMPLATE_DIR="$LIVE_BUILD_ROOT/bootloaders/isolinux"
ISOLINUX_BIN="/usr/lib/ISOLINUX/isolinux.bin"
SYSLINUX_BIOS_DIR="/usr/lib/syslinux/modules/bios"
[[ -d "$ISOLINUX_TEMPLATE_DIR" ]] || {
  echo "Missing live-build ISOLINUX template directory: $ISOLINUX_TEMPLATE_DIR" >&2
  exit 1
}
[[ -s "$ISOLINUX_BIN" ]] || {
  echo "Host ISOLINUX binary not found: $ISOLINUX_BIN" >&2
  exit 1
}
rm -f "$ISOLINUX_TEMPLATE_DIR/isolinux.bin"
install -m 0644 "$ISOLINUX_BIN" "$ISOLINUX_TEMPLATE_DIR/isolinux.bin"

for module in ldlinux.c32 libcom32.c32 libutil.c32 vesamenu.c32; do
  source_module="$SYSLINUX_BIOS_DIR/$module"
  [[ -s "$source_module" ]] || {
    echo "Host Syslinux BIOS module not found: $source_module" >&2
    exit 1
  }
  rm -f "$ISOLINUX_TEMPLATE_DIR/$module"
  install -m 0644 "$source_module" "$ISOLINUX_TEMPLATE_DIR/$module"
done
echo "Staged ISOLINUX binary and required Syslinux BIOS modules, including ldlinux.c32."

# Ubuntu 24.04's live-build a57 helper still calls the removed "rsvg" binary.
# Debian 13 provides rsvg-convert, whose output argument uses -o.
LIVE_BUILD_SYSLINUX_HELPER="/usr/lib/live/build/lb_binary_syslinux"
if [[ ! -f "$LIVE_BUILD_SYSLINUX_HELPER" ]]; then
  echo "Cannot find live-build Syslinux helper: $LIVE_BUILD_SYSLINUX_HELPER" >&2
  exit 1
fi
python3 - "$LIVE_BUILD_SYSLINUX_HELPER" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
source = path.read_text(encoding="utf-8")
replacements = (
    ("chroot/usr/bin/rsvg librsvg2-bin", "chroot/usr/bin/rsvg-convert librsvg2-bin"),
    ("if [ ! -e /usr/bin/rsvg ]", "if [ ! -e /usr/bin/rsvg-convert ]"),
    ('Echo_error "/usr/bin/rsvg - no such file"', 'Echo_error "/usr/bin/rsvg-convert - no such file"'),
    ('Chroot chroot "rsvg --format png --height 480 --width 640 splash.svg splash.png"',
     'Chroot chroot "rsvg-convert --format png --height 480 --width 640 splash.svg -o splash.png"'),
    ('rsvg --format png --height 480 --width 640 "${_TARGET}/splash.svg" "${_TARGET}/splash.png"',
     'rsvg-convert --format png --height 480 --width 640 "${_TARGET}/splash.svg" -o "${_TARGET}/splash.png"'),
    ('s|@FLAVOUR@|${LB_LINUX_FLAVOUR}|g',
     's|@FLAVOUR@|${LB_LINUX_FLAVOURS}|g'),
)
changed = 0
for old, new in replacements:
    if old in source:
        source = source.replace(old, new)
        changed += 1
if changed < 4:
    raise SystemExit(f"Unsupported live-build Syslinux helper: expected legacy rsvg and flavour references; changed {changed} patterns")
path.write_text(source, encoding="utf-8")
print(f"Patched legacy librsvg calls in live-build Syslinux helper ({changed} replacements).")
PY


# Debian mode in Ubuntu live-build 3.0~a57 does not create the gfxboot
# bootlogo archive, but lb_binary_syslinux unconditionally extracts it.
# Stage the complete stock ISOLINUX theme locally and add a valid empty
# newc archive; the later helper repacks the final bootlogo from theme assets.
ISOLINUX_CONFIG_DIR="$ROOT_DIR/config/bootloaders/isolinux"
mkdir -p "$(dirname "$ISOLINUX_CONFIG_DIR")"
rm -rf "$ISOLINUX_CONFIG_DIR"
cp -a "$ISOLINUX_TEMPLATE_DIR" "$ISOLINUX_CONFIG_DIR"

# The stock ISOLINUX menu waits forever when timeout is zero. Give the live
# image a five-second unattended boot and make normal Live the sole default.
ISOLINUX_CFG="$ISOLINUX_CONFIG_DIR/isolinux.cfg"
LIVE_CFG_TEMPLATE="$ISOLINUX_CONFIG_DIR/live.cfg.in"
[[ -f "$ISOLINUX_CFG" && -f "$LIVE_CFG_TEMPLATE" ]] || {
  echo "ISOLINUX menu templates are missing" >&2
  exit 1
}
sed -i -E '/^[[:space:]]*timeout[[:space:]]+/d' "$ISOLINUX_CFG"
printf '\nprompt 0\ntimeout 50\n' >> "$ISOLINUX_CFG"

python3 - "$LIVE_CFG_TEMPLATE" <<'PY'
from pathlib import Path
import sys

template = Path(sys.argv[1])
lines = template.read_text(encoding="utf-8").splitlines()

def label_rows(items):
    rows = []
    for index, line in enumerate(items):
        stripped = line.strip()
        if stripped.lower().startswith("label "):
            rows.append((index, stripped.split(None, 1)[1]))
    return rows

rows = label_rows(lines)
normal_index = next((i for i, name in rows if name == "live-@FLAVOUR@"), None)
if normal_index is None:
    raise SystemExit("Could not find normal Live entry in live.cfg.in")

# Clear every old marker and assign the only default to normal Live.
lines = [line for line in lines if line.strip().lower() != "menu default"]
rows = label_rows(lines)
normal_index = next((i for i, name in rows if name == "live-@FLAVOUR@"), None)
section_end = next((i for i, _ in rows if i > normal_index), len(lines))
menu_label_index = next(
    (i for i in range(normal_index + 1, section_end)
     if lines[i].strip().lower().startswith("menu label ")),
    None,
)
insert_at = menu_label_index + 1 if menu_label_index is not None else normal_index + 1
lines.insert(insert_at, "    menu default")
template.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Normal Live is the sole default entry; five-second auto-boot is enabled.")
PY

python3 "$ROOT_DIR/scripts/configure-live-boot-menu.py" "$LIVE_CFG_TEMPLATE"

python3 - "$ISOLINUX_CONFIG_DIR/bootlogo" <<'PY'
from pathlib import Path
import sys

# Minimal valid newc archive containing only the required TRAILER!!! record.
fields = (0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 11, 0)
header = b"070701" + b"".join(f"{value:08x}".encode("ascii") for value in fields)
record = header + b"TRAILER!!!\0"
record += b"\0" * ((-len(record)) % 4)
record += b"\0" * ((-len(record)) % 512)
if len(record) != 512:
    raise SystemExit(f"Unexpected empty CPIO size: {len(record)}")
Path(sys.argv[1]).write_bytes(record)
print("Added valid empty ISOLINUX bootlogo CPIO stub.")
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
bash "$ROOT_DIR/scripts/add-uefi-boot.sh" "$ISO_OUTPUT"
echo "PocketPC OS BIOS + UEFI ISO created: $ISO_OUTPUT"
cat "$ISO_OUTPUT.sha256"
