"""Read-only detection of Debian live-boot persistence state."""

from pathlib import Path
import os
import re

TEMPORARY = "temporary"
PERSISTENT = "persistent"
REQUESTED_UNAVAILABLE = "requested-unavailable"
UNKNOWN = "unknown"


def _uses_root_union(configuration):
    """Return True only when persistence.conf explicitly configures '/ union'."""
    for raw_line in configuration.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        tokens = line.split()
        if tokens and tokens[0] == "/" and "union" in tokens[1:]:
            return True
    return False


def detect_storage_mode(
    cmdline_path="/proc/cmdline",
    persistence_root="/run/live/persistence",
    mount_checker=os.path.ismount,
):
    """Check the boot argument and a mounted, correctly configured store.

    This function never mounts, formats, or writes to storage.
    """
    try:
        arguments = set(Path(cmdline_path).read_text(encoding="utf-8").split())
    except OSError:
        return UNKNOWN

    if "persistence" not in arguments:
        return TEMPORARY

    root = Path(persistence_root)
    try:
        candidates = tuple(root.iterdir())
    except OSError:
        return REQUESTED_UNAVAILABLE

    for candidate in candidates:
        try:
            if not candidate.is_dir() or not mount_checker(str(candidate)):
                continue
            config = candidate / "persistence.conf"
            if not config.is_file():
                continue
            content = config.read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            continue
        if _uses_root_union(content):
            return PERSISTENT

    return REQUESTED_UNAVAILABLE


def describe_storage_mode(mode):
    """User-facing, non-ambiguous session status."""
    descriptions = {
        TEMPORARY: "Live session · changes reset after reboot",
        PERSISTENT: "Persistent Live · changes saved to the persistence volume",
        REQUESTED_UNAVAILABLE: (
            "Persistence requested · no valid volume mounted; changes may reset"
        ),
        UNKNOWN: "Live session · storage mode could not be checked",
    }
    return descriptions.get(mode, descriptions[UNKNOWN])
