#!/usr/bin/env python3
"""Generate or install a GRUB2 entry to boot PocketPC OS from an internal-disk ISO.

This utility never partitions, formats, installs GRUB itself, or changes EFI NVRAM.
It only adds a managed menu entry to an already-existing GRUB2 40_custom file.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

BEGIN_MARKER = "# BEGIN POCKETPC USB-LESS ISO BOOT"
END_MARKER = "# END POCKETPC USB-LESS ISO BOOT"
SAFE_PATH = re.compile(r"^/[A-Za-z0-9_./+-]+$")


def validate_iso_path(value: str) -> str:
    """Validate the path as it will appear from the GRUB-visible partition root."""
    if not isinstance(value, str) or not SAFE_PATH.fullmatch(value):
        raise ValueError(
            "ISO path must be an absolute GRUB filesystem path using only "
            "letters, numbers, slash, dot, underscore, plus, or hyphen."
        )
    parts = value.split("/")
    if value == "/" or any(part in {"", ".", ".."} for part in parts[1:]):
        raise ValueError("ISO path must name a file and may not contain empty, '.' or '..' components.")
    if not value.lower().endswith(".iso"):
        raise ValueError("ISO path must end in .iso.")
    return value


def render_grub_entry(iso_path: str) -> str:
    """Render one BIOS/UEFI-compatible GRUB2 menu entry."""
    iso_path = validate_iso_path(iso_path)
    return "\n".join([
        BEGIN_MARKER,
        "# The ISO must stay on a partition that the OS installation will KEEP.",
        "# This entry boots the Live system; it does not install or format disks.",
        "menuentry 'PocketPC OS (Internal Disk ISO)' --class pocketpc {",
        "    insmod part_gpt",
        "    insmod part_msdos",
        "    insmod fat",
        "    insmod ext2",
        "    insmod ntfs",
        "    insmod search_fs_file",
        "    insmod loopback",
        "    insmod iso9660",
        f"    set pocketpc_iso_path='{iso_path}'",
        "    search --no-floppy --file --set=root \"$pocketpc_iso_path\"",
        "    loopback loop \"$pocketpc_iso_path\"",
        "    linux (loop)/live/vmlinuz boot=live findiso=$pocketpc_iso_path components "
        "username=pocketpc hostname=pocketpc locales=en_US.UTF-8 keyboard-layouts=us "
        "console=tty0 console=ttyS0,115200n8 systemd.show_status=1 systemd.log_target=console",
        "    initrd (loop)/live/initrd.img",
        "}",
        END_MARKER,
        "",
    ])


def replace_managed_block(existing: str, entry: str) -> str:
    """Append or replace only the block owned by this tool."""
    begin_count = existing.count(BEGIN_MARKER)
    end_count = existing.count(END_MARKER)
    if begin_count != end_count or begin_count > 1:
        raise ValueError("GRUB custom file contains an incomplete or duplicated PocketPC block.")
    if begin_count == 1:
        start = existing.index(BEGIN_MARKER)
        end = existing.index(END_MARKER, start) + len(END_MARKER)
        prefix = existing[:start].rstrip()
        suffix = existing[end:].lstrip("\r\n")
        parts = [part for part in (prefix, entry.rstrip(), suffix.rstrip()) if part]
        return "\n\n".join(parts) + "\n"
    prefix = existing.rstrip()
    return (prefix + "\n\n" if prefix else "") + entry


def _atomic_write(path: Path, content: str, mode: int) -> None:
    descriptor, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, stat.S_IMODE(mode))
        os.replace(temporary, path)
    except Exception:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def apply_grub_entry(
    custom_file: str | Path,
    entry: str,
    *,
    command_runner=subprocess.run,
    update_command: str = "update-grub",
) -> Path:
    """Back up and update an existing GRUB custom menu, then regenerate GRUB config."""
    target = Path(custom_file)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"Existing GRUB custom file not found: {target}")
    if target.is_symlink():
        raise ValueError("Refusing to edit a symlink as the GRUB custom file.")
    current = target.read_text(encoding="utf-8")
    updated = replace_managed_block(current, entry)
    mode = target.stat().st_mode

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = target.with_name(f"{target.name}.pocketpc-backup-{stamp}")
    counter = 1
    while backup.exists():
        backup = target.with_name(f"{target.name}.pocketpc-backup-{stamp}-{counter}")
        counter += 1
    shutil.copy2(target, backup)

    _atomic_write(target, updated, mode)
    try:
        result = command_runner(
            [update_command],
            capture_output=True,
            text=True,
            check=False,
            timeout=180,
        )
        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "").strip()
            raise RuntimeError(f"{update_command} failed: {detail or 'no diagnostic output'}")
    except Exception:
        _atomic_write(target, current, mode)
        try:
            command_runner(
                [update_command], capture_output=True, text=True,
                check=False, timeout=180
            )
        except Exception:
            pass
        raise
    return backup


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="pocketpc-usbless-grub",
        description=(
            "Create a GRUB2 menu entry to boot PocketPC OS from an ISO on an "
            "internal disk. Requires an existing GRUB2 installation."
        ),
    )
    parser.add_argument(
        "--iso-path",
        required=True,
        help="Path as seen from the root of the partition containing the ISO, e.g. /boot/iso/PocketPC-OS.iso",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--output", help="Write a GRUB2 snippet to a file (works on Windows too).")
    mode.add_argument(
        "--install",
        action="store_true",
        help="Append to /etc/grub.d/40_custom and run update-grub (Linux, root required).",
    )
    args = parser.parse_args(argv)

    try:
        entry = render_grub_entry(args.iso_path)
        if args.output:
            output = Path(args.output)
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(entry, encoding="utf-8")
            print(f"GRUB2 entry written to: {output}")
            print("Add this entry to your existing GRUB2 custom menu.")
            return 0
        if args.install:
            if platform.system() != "Linux":
                raise RuntimeError("--install is supported only on Linux with an existing GRUB2 setup.")
            if not hasattr(os, "geteuid") or os.geteuid() != 0:
                raise PermissionError("Run --install as root (sudo).")
            custom_file = Path("/etc/grub.d/40_custom")
            backup = apply_grub_entry(custom_file, entry)
            print(f"GRUB2 entry installed. Backup: {backup}")
            print("Reboot and choose 'PocketPC OS (Internal Disk ISO)'.")
            return 0
        sys.stdout.write(entry)
        return 0
    except (OSError, ValueError, RuntimeError, PermissionError) as exc:
        print(f"USB-less GRUB setup failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
