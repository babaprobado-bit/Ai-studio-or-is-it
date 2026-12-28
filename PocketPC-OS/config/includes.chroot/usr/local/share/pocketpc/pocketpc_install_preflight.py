"""Conservative, read-only hardware inventory for a future PocketPC installer."""
from __future__ import annotations

from pathlib import Path

SECTOR_BYTES = 512
GIB = 1024 ** 3
MINIMUM_TARGET_BYTES = 32 * GIB
EXCLUDED_PREFIXES = ("loop", "ram", "zram", "dm-", "md", "sr")


def _read_text(path: Path, default: str = "") -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return default


def _read_int(path: Path, default: int = 0) -> int:
    try:
        return int(_read_text(path, str(default)).splitlines()[0])
    except (ValueError, IndexError):
        return default


def _backing_disks(source: str, sys_class_block: Path,
                   visited: set[str] | None = None) -> set[str]:
    """Resolve /dev paths, including mapper/RAID slave links, to physical disks."""
    if not source.startswith("/dev/"):
        return set()
    visited = set() if visited is None else visited
    device_path = Path(source)
    try:
        name = device_path.resolve(strict=True).name
    except OSError:
        name = device_path.name
    if not name or name in visited:
        return set()
    visited.add(name)
    entry = sys_class_block / name
    if not entry.exists():
        return set()
    try:
        parts = entry.resolve(strict=True).parts
    except OSError:
        parts = entry.resolve().parts
    try:
        index = parts.index("block")
        block_name = parts[index + 1]
    except (ValueError, IndexError):
        block_name = name
    if block_name.startswith(("loop", "ram", "zram")):
        return set()
    if not block_name.startswith(("dm-", "md")):
        return {block_name}

    result: set[str] = set()
    try:
        for slave in sorted((entry / "slaves").iterdir()):
            result.update(_backing_disks(
                f"/dev/{slave.name}", sys_class_block, visited
            ))
    except OSError:
        pass
    return result


def _mounted_disks(mounts_path: Path, sys_class_block: Path):
    mounted: dict[str, list[str]] = {}
    root_disks: set[str] = set()
    unresolved = False
    for line in _read_text(mounts_path).splitlines():
        fields = line.split()
        if len(fields) < 2 or not fields[0].startswith("/dev/"):
            continue
        source = fields[0].replace(r"\040", " ")
        mountpoint = fields[1].replace(r"\040", " ")
        parents = _backing_disks(source, sys_class_block)
        if not parents:
            unresolved = True
            continue
        for name in parents:
            mounted.setdefault(name, []).append(mountpoint)
            if mountpoint == "/":
                root_disks.add(name)
    return mounted, root_disks, unresolved


def _active_swap_disks(swaps_path: Path, sys_class_block: Path):
    """Return physical disks used by active block-device swap, plus uncertainty."""
    disks: set[str] = set()
    unresolved = False
    lines = _read_text(swaps_path).splitlines()
    for line in lines[1:]:  # Skip /proc/swaps header.
        fields = line.split()
        if not fields or not fields[0].startswith("/dev/"):
            continue
        source = fields[0].replace(r"\\040", " ")
        parents = _backing_disks(source, sys_class_block)
        if not parents:
            unresolved = True
        disks.update(parents)
    return disks, unresolved


def inspect_installation_preflight(
    sys_block_root="/sys/block",
    sys_class_block="/sys/class/block",
    meminfo_path="/proc/meminfo",
    mounts_path="/proc/mounts",
    efi_path="/sys/firmware/efi",
    swaps_path="/proc/swaps",
) -> dict:
    """Inspect memory and disks. Never mounts, writes, partitions, or formats."""
    sys_block = Path(sys_block_root)
    sys_class = Path(sys_class_block)
    memory_bytes = None
    for line in _read_text(Path(meminfo_path)).splitlines():
        if line.startswith("MemTotal:"):
            fields = line.split()
            try:
                memory_bytes = int(fields[1]) * 1024
            except (ValueError, IndexError):
                pass
            break

    mounted, root_disks, unresolved_mount = _mounted_disks(
        Path(mounts_path), sys_class
    )
    active_swap_disks, unresolved_swap = _active_swap_disks(
        Path(swaps_path), sys_class
    )
    unresolved = unresolved_mount or unresolved_swap
    disks = []
    try:
        entries = sorted(sys_block.iterdir(), key=lambda item: item.name)
    except OSError:
        entries = []

    for entry in entries:
        name = entry.name
        if name.startswith(EXCLUDED_PREFIXES) or not entry.is_dir():
            continue
        if (entry / "partition").exists():
            continue
        size_bytes = _read_int(entry / "size") * SECTOR_BYTES
        if size_bytes <= 0:
            continue
        is_mounted = name in mounted
        read_only = _read_int(entry / "ro") == 1
        rotational = _read_int(entry / "queue" / "rotational", -1)
        is_active_swap = name in active_swap_disks
        can_review = (
            size_bytes >= MINIMUM_TARGET_BYTES
            and not is_mounted
            and not is_active_swap
            and not read_only
            and not unresolved
        )
        disks.append({
            "name": name,
            "size_bytes": size_bytes,
            "size_gib": round(size_bytes / GIB, 1),
            "vendor": _read_text(entry / "device" / "vendor"),
            "model": _read_text(entry / "device" / "model"),
            "removable": _read_int(entry / "removable") == 1,
            "read_only": read_only,
            "mounted": is_mounted,
            "active_swap": is_active_swap,
            "root_device": name in root_disks,
            "mountpoints": sorted(set(mounted.get(name, []))),
            "media": ("rotational" if rotational == 1 else
                      "solid-state/flash" if rotational == 0 else "unknown"),
            "potential_target_for_manual_review": can_review,
        })

    warnings = []
    if unresolved_mount:
        warnings.append(
            "A mounted /dev device could not be mapped to its backing disk; "
            "all target hints are suppressed."
        )
    if unresolved_swap:
        warnings.append(
            "An active /dev swap device could not be mapped to its backing disk; "
            "all target hints are suppressed."
        )
    if not disks:
        warnings.append("No readable physical block devices were detected.")
    if not any(disk["potential_target_for_manual_review"] for disk in disks):
        warnings.append(
            "No disk is suggested. Manually inspect hardware and storage; "
            "this does not prove installation is impossible."
        )
    memory_gib = round(memory_bytes / GIB, 1) if memory_bytes is not None else None
    return {
        "read_only": True,
        "firmware_mode": ("UEFI" if Path(efi_path).exists()
                          else "BIOS/legacy or unknown"),
        "memory_bytes": memory_bytes,
        "memory_gib": memory_gib,
        "minimum_review_disk_gib": 32,
        "disks": disks,
        "warnings": warnings,
        "disk_writes_performed": False,
        "partitions_changed": False,
    }
