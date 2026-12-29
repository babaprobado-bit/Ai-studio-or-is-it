#!/usr/bin/env bash
set -Eeuo pipefail

ISO="$1"
if [[ -z "$ISO" ]]; then
  ISO="dist/PocketPC-OS-dev-amd64.iso"
fi
[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }
command -v xorriso >/dev/null 2>&1 || { echo "xorriso is required" >&2; exit 1; }

WINDOWS_UEFI_LOADER="$(dirname "$ISO")/windows-usbless/grubx64.efi"
[[ -s "$WINDOWS_UEFI_LOADER" ]] || {
  echo "Standalone Windows USB-free UEFI loader is missing: $WINDOWS_UEFI_LOADER" >&2
  exit 1
}
command -v grub-file >/dev/null 2>&1 || {
  echo "grub-file is required to validate the standalone EFI loader" >&2
  exit 1
}
grub-file --is-x86_64-efi "$WINDOWS_UEFI_LOADER" || {
  echo "Standalone Windows USB-free loader is not a valid x86_64 EFI executable" >&2
  exit 1
}
echo "Validated standalone x86_64 EFI loader: $WINDOWS_UEFI_LOADER"


TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

xorriso -indev "$ISO" -report_el_torito plain >"$TMP_DIR/el-torito.txt" 2>&1
cat "$TMP_DIR/el-torito.txt"
grep -qi "El Torito" "$TMP_DIR/el-torito.txt" || {
  echo "No El Torito boot record found" >&2
  exit 1
}

grep -Eq 'El Torito boot img.*BIOS' "$TMP_DIR/el-torito.txt" || {
  echo "The ISO is missing its BIOS boot entry" >&2
  exit 1
}
grep -Eiq 'El Torito boot img.*(EFI|UEFI)' "$TMP_DIR/el-torito.txt" || {
  echo "The ISO is missing its UEFI boot entry" >&2
  exit 1
}

EFI_IMAGE="$TMP_DIR/efi.img"
xorriso -osirrox on -indev "$ISO" -extract /boot/grub/efi.img "$EFI_IMAGE" >/dev/null 2>&1 || {
  echo "Could not extract the EFI System Partition image" >&2
  exit 1
}
command -v mcopy >/dev/null 2>&1 || {
  echo "mcopy (mtools) is required to inspect the EFI System Partition" >&2
  exit 1
}
mcopy -i "$EFI_IMAGE" ::/EFI/BOOT/BOOTX64.EFI "$TMP_DIR/BOOTX64.EFI" >/dev/null 2>&1 || {
  echo "The EFI System Partition is missing EFI/BOOT/BOOTX64.EFI" >&2
  exit 1
}
[[ -s "$TMP_DIR/BOOTX64.EFI" ]] || {
  echo "The x86_64 UEFI boot executable is empty" >&2
  exit 1
}
echo "Found x86_64 UEFI fallback executable in the EFI System Partition."

UEFI_GRUB_CFG="$TMP_DIR/uefi-grub.cfg"
mcopy -i "$EFI_IMAGE" ::/EFI/BOOT/grub.cfg "$UEFI_GRUB_CFG" >/dev/null 2>&1 || {
  echo "The EFI System Partition is missing EFI/BOOT/grub.cfg" >&2
  exit 1
}
python3 - "$UEFI_GRUB_CFG" <<'PY'
from pathlib import Path
import sys

config = Path(sys.argv[1]).read_text(encoding="utf-8")
required_entries = (
    "menuentry 'PocketPC OS (Live)'",
    "menuentry 'PocketPC OS (Persistent Live)'",
)
for entry in required_entries:
    if entry not in config:
        raise SystemExit(f"UEFI GRUB menu is missing: {entry}")
lines = config.splitlines()
sections = []
current = None
for line in lines:
    stripped = line.strip()
    if stripped.startswith("menuentry "):
        current = [stripped]
        sections.append(current)
    elif current is not None:
        current.append(stripped)
if len(sections) < 2:
    raise SystemExit("UEFI GRUB menu must contain normal and persistent entries")
normal, persistent = sections[:2]
normal_linux = next((line for line in normal if line.startswith("linux ")), "")
persistent_linux = next((line for line in persistent if line.startswith("linux ")), "")
if "persistence" in normal_linux.split():
    raise SystemExit("UEFI normal Live entry must remain non-persistent")
persistent_args = set(persistent_linux.split())
if not {"persistence", "persistence-label=persistence"}.issubset(persistent_args):
    raise SystemExit("UEFI persistent Live entry is missing live-boot persistence arguments")
if "set default=0" not in config or "set timeout=5" not in config:
    raise SystemExit("UEFI GRUB must show the menu and default to normal Live")
print("UEFI menu contains normal and opt-in persistent Live entries.")
PY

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
               if label.startswith("live-") and "failsafe" not in label
               and "persistent" not in label), None)
persistent = next((body for label, body in sections
                   if label == "live-pocketpc-persistent"), None)
failsafe = next((body for label, body in sections
                 if label.startswith("live-") and "failsafe" in label), None)
if normal is None or persistent is None or failsafe is None:
    raise SystemExit("Expected normal, persistent, and failsafe Live entries in generated menu")
if not any(line.strip().lower() == "menu default" for line in normal):
    raise SystemExit("Normal Live entry is not marked as the default")
if any(line.strip().lower() == "menu default" for body in (persistent, failsafe)
       for line in body):
    raise SystemExit("Persistent and failsafe entries must not be defaults")
persistent_append = [
    line.strip().split(None, 1)[1]
    for line in persistent
    if line.strip().lower().startswith("append ")
]
if len(persistent_append) != 1:
    raise SystemExit("Persistent Live entry must contain exactly one append directive")
persistent_args = set(persistent_append[0].split())
if not {"persistence", "persistence-label=persistence"}.issubset(persistent_args):
    raise SystemExit("Persistent Live entry is missing the live-boot persistence arguments")
normal_append = [
    line.strip().split(None, 1)[1]
    for line in normal
    if line.strip().lower().startswith("append ")
]
if any("persistence" in value.split() or
       any(arg.startswith("persistence-label=") for arg in value.split())
       for value in normal_append):
    raise SystemExit("Normal Live entry must remain non-persistent")
print("Normal Live remains the default; persistent Live and failsafe are opt-in.")
PY


# Validate the actual live root filesystem, not just the ISO boot records.
# Extract only PocketPC-critical files from SquashFS to keep this inexpensive.
command -v unsquashfs >/dev/null 2>&1 || {
  echo "unsquashfs (squashfs-tools) is required to inspect the live root filesystem" >&2
  exit 1
}

SQUASHFS="$TMP_DIR/filesystem.squashfs"
xorriso -osirrox on -indev "$ISO" -extract /live/filesystem.squashfs "$SQUASHFS" >/dev/null 2>&1 || {
  echo "Could not extract /live/filesystem.squashfs from the ISO" >&2
  exit 1
}
[[ -s "$SQUASHFS" ]] || {
  echo "The ISO contains a missing or empty live filesystem.squashfs" >&2
  exit 1
}

PAYLOAD_ROOT="$TMP_DIR/pocketpc-payload"
PAYLOAD_PATHS="$TMP_DIR/pocketpc-payload-paths.txt"
cat > "$PAYLOAD_PATHS" <<'PATHS'
etc/systemd/system/pocketpc-ai-kernel.service
etc/systemd/system/multi-user.target.wants
etc/skel/.config/openbox/autostart
usr/local/bin/pocketpc-shell
usr/local/bin/pocketpc-ai-core
usr/local/bin/llama-server
usr/local/bin/pocketpc-install-check
usr/local/bin/pocketpc-recovery-check
usr/bin/calamares
usr/bin/calamares-install-debian
usr/share/applications/calamares-install-debian.desktop
etc/calamares/settings.conf
etc/calamares/modules/partition.conf
etc/calamares/branding/debian/branding.desc
etc/calamares/branding/debian/pocketpc-logo.svg
etc/live/config.conf.d/10-user-setup.conf
usr/bin/sudo
usr/bin/lxpolkit
usr/local/share/pocketpc/pocketpc_shell.py
usr/local/share/pocketpc/pocketpc_live_session.py
usr/local/share/pocketpc/pocketpc_install_preflight.py
usr/local/share/pocketpc/pocketpc_recovery_report.py
usr/local/share/pocketpc/pocketpc_control_client.py
usr/local/share/pocketpc/pocketpc_social_studio.py
usr/local/lib/pocketpc-ai/pocketpc_ai_kernel.py
usr/local/lib/pocketpc-ai/pocketpc_agent_security.py
usr/local/lib/pocketpc-ai/pocketpc_agent_orchestrator.py
usr/local/lib/pocketpc-ai/pocketpc_model_manager.py
usr/local/lib/pocketpc-ai/pocketpc_mcp_server.py
PATHS

if ! unsquashfs -e "$PAYLOAD_PATHS" -d "$PAYLOAD_ROOT" "$SQUASHFS" >"$TMP_DIR/squashfs-extract.log" 2>&1; then
  cat "$TMP_DIR/squashfs-extract.log" >&2
  echo "Could not inspect PocketPC files inside the live SquashFS" >&2
  exit 1
fi

while IFS= read -r payload; do
  [[ -n "$payload" ]] || continue
  extracted="$PAYLOAD_ROOT/$payload"
  if [[ "$payload" == "etc/systemd/system/multi-user.target.wants" ]]; then
    service_link="$extracted/pocketpc-ai-kernel.service"
    [[ -L "$service_link" ]] || {
      echo "PocketPC AI kernel service is not enabled for multi-user.target: /$payload/pocketpc-ai-kernel.service" >&2
      exit 1
    }
    [[ "$(readlink -- "$service_link")" == "../pocketpc-ai-kernel.service" ]] || {
      echo "PocketPC AI kernel service enablement link points to an unexpected target" >&2
      exit 1
    }
  else
    [[ -s "$extracted" ]] || {
      echo "Required PocketPC runtime file is missing from the live SquashFS: /$payload" >&2
      exit 1
    }
  fi
  echo "Found PocketPC runtime payload: /$payload"
done < "$PAYLOAD_PATHS"

for executable in \
  usr/local/bin/pocketpc-shell \
  usr/local/bin/pocketpc-ai-core \
  usr/local/bin/llama-server \
  usr/local/bin/pocketpc-install-check \
  usr/local/bin/pocketpc-recovery-check \
  usr/bin/calamares \
  usr/bin/calamares-install-debian \
  usr/bin/sudo \
  usr/bin/lxpolkit \
  etc/skel/.config/openbox/autostart; do
  [[ -x "$PAYLOAD_ROOT/$executable" ]] || {
    echo "PocketPC startup executable is not marked executable in the ISO: /$executable" >&2
    exit 1
  }
done

SERVICE_UNIT="$PAYLOAD_ROOT/etc/systemd/system/pocketpc-ai-kernel.service"
grep -qxF "ExecStart=/usr/bin/python3 /usr/local/lib/pocketpc-ai/pocketpc_ai_kernel.py" "$SERVICE_UNIT" || {
  echo "PocketPC AI kernel systemd service has an unexpected ExecStart" >&2
  exit 1
}
for hardening in NoNewPrivileges=true ProtectSystem=strict ProtectHome=true; do
  grep -qxF "$hardening" "$SERVICE_UNIT" || {
    echo "PocketPC AI kernel systemd hardening directive is missing: $hardening" >&2
    exit 1
  }
done
grep -qxF "WantedBy=multi-user.target" "$SERVICE_UNIT" || {
  echo "PocketPC AI kernel service is not configured for multi-user.target" >&2
  exit 1
}

grep -qxF "exec /usr/bin/python3 /usr/local/share/pocketpc/pocketpc_shell.py" \
  "$PAYLOAD_ROOT/usr/local/bin/pocketpc-shell" || {
  echo "PocketPC shell launcher does not start the installed desktop application" >&2
  exit 1
}
grep -qxF "lxpolkit >/dev/null 2>&1 &" \
  "$PAYLOAD_ROOT/etc/skel/.config/openbox/autostart" || {
  echo "Openbox autostart does not launch a graphical PolicyKit authentication agent" >&2
  exit 1
}
grep -qxF "xfce4-power-manager --daemon >/dev/null 2>&1 &" \
  "$PAYLOAD_ROOT/etc/skel/.config/openbox/autostart" || {
  echo "Openbox autostart does not launch the desktop power manager" >&2
  exit 1
}
grep -qxF "exec /usr/local/bin/pocketpc-shell" \
  "$PAYLOAD_ROOT/etc/skel/.config/openbox/autostart" || {
  echo "Openbox autostart does not launch the PocketPC desktop shell" >&2
  exit 1
}

CALAMARES_SETTINGS="$PAYLOAD_ROOT/etc/calamares/settings.conf"
PARTITION_SETTINGS="$PAYLOAD_ROOT/etc/calamares/modules/partition.conf"
CALAMARES_BRANDING="$PAYLOAD_ROOT/etc/calamares/branding/debian/branding.desc"
CALAMARES_DESKTOP="$PAYLOAD_ROOT/usr/share/applications/calamares-install-debian.desktop"
grep -qxF "prompt-install: true" "$CALAMARES_SETTINGS" || {
  echo "Calamares must request explicit confirmation before installation" >&2
  exit 1
}
grep -qxF "initialPartitioningChoice: none" "$PARTITION_SETTINGS" || {
  echo "Calamares must not preselect a disk-partitioning action" >&2
  exit 1
}
grep -Eq "^[[:space:]]+productName: PocketPC OS$" "$CALAMARES_BRANDING" || {
  echo "Calamares installer branding is not configured for PocketPC OS" >&2
  exit 1
}
grep -qxF "Exec=calamares-install-debian" "$CALAMARES_DESKTOP" || {
  echo "PocketPC installer desktop launcher does not call the Debian live wrapper" >&2
  exit 1
}

LIVE_USER_CONFIG="$PAYLOAD_ROOT/etc/live/config.conf.d/10-user-setup.conf"
grep -qxF 'LIVE_USER_DEFAULT_GROUPS="audio cdrom dip floppy video plugdev netdev powerdev scanner bluetooth sudo"' "$LIVE_USER_CONFIG" || {
  echo "Live session user is missing the sudo group required by the Debian Calamares launcher" >&2
  exit 1
}

echo "PocketPC live payload, Calamares authorization prerequisites, install confirmation, no-default partitioning, branding, desktop launcher, AI modules and hardened service validated."

if [[ -f "$ISO.sha256" ]]; then
  (cd "$(dirname "$ISO")" && sha256sum --check "$(basename "$ISO").sha256")
else
  sha256sum "$ISO"
fi
echo "ISO structure, boot modules, menu default and timeout validated."
