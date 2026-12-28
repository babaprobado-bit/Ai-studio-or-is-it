"""Privacy-conscious, read-only PocketPC recovery diagnostics."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

from pocketpc_live_session import detect_storage_mode, describe_storage_mode


def _read(path: str | Path, default: str = "") -> str:
    try:
        return Path(path).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return default


def _release_name(path: str | Path) -> str:
    for line in _read(path).splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip().strip('"')
    return "Unknown Linux distribution"


def _command(command_runner, args: list[str], timeout: float = 3.0):
    try:
        return command_runner(
            args, capture_output=True, text=True, check=False, timeout=timeout
        )
    except (OSError, subprocess.SubprocessError, TypeError):
        return None


def _service_state(command_runner) -> str:
    result = _command(command_runner, ["systemctl", "is-active", "pocketpc-ai-kernel.service"])
    if result is None:
        return "unknown"
    value = (getattr(result, "stdout", "") or "").strip().lower()
    return value if value in {"active", "inactive", "failed", "activating", "deactivating"} else "unknown"


def _network_summary(command_runner) -> dict:
    result = _command(
        command_runner,
        ["nmcli", "--terse", "--fields", "TYPE,STATE", "device", "status"],
    )
    if result is None or getattr(result, "returncode", 1) != 0:
        return {"status": "unavailable", "connected_devices": 0}
    connected = 0
    for line in (getattr(result, "stdout", "") or "").splitlines():
        # TYPE:STATE, never retain device names, SSIDs, MACs, or raw output.
        fields = line.rsplit(":", 1)
        if len(fields) == 2 and fields[1].strip().lower() == "connected":
            connected += 1
    return {
        "status": "connected" if connected else "no active connection reported",
        "connected_devices": connected,
    }


def _kernel_health(health_url: str = "http://127.0.0.1:8765/health") -> str:
    try:
        with urlopen(health_url, timeout=2.0) as response:
            if response.status != 200:
                return "unavailable"
            payload = json.loads(response.read(65536).decode("utf-8"))
    except (OSError, URLError, UnicodeError, json.JSONDecodeError, ValueError):
        return "unavailable"
    if (
        isinstance(payload, dict)
        and payload.get("ok") is True
        and payload.get("service") == "pocketpc-ai-kernel"
    ):
        return "online"
    return "unavailable"


def collect_recovery_report(
    *,
    os_release_path: str | Path = "/etc/os-release",
    cmdline_path: str | Path = "/proc/cmdline",
    meminfo_path: str | Path = "/proc/meminfo",
    efi_path: str | Path = "/sys/firmware/efi",
    persistence_root: str | Path = "/run/live/persistence",
    root_path: str | Path = "/",
    command_runner=subprocess.run,
    health_checker=_kernel_health,
) -> dict:
    """Collect a small health snapshot. Does not read logs or user documents."""
    memory_bytes = None
    for line in _read(meminfo_path).splitlines():
        if line.startswith("MemTotal:"):
            fields = line.split()
            try:
                memory_bytes = int(fields[1]) * 1024
            except (ValueError, IndexError):
                pass
            break

    try:
        usage = shutil.disk_usage(root_path)
        storage = {
            "total_bytes": usage.total,
            "used_bytes": usage.used,
            "free_bytes": usage.free,
        }
    except OSError:
        storage = {"total_bytes": None, "used_bytes": None, "free_bytes": None}

    try:
        persistence_mode = detect_storage_mode(
            cmdline_path=cmdline_path,
            persistence_root=persistence_root,
        )
        persistence_status = describe_storage_mode(persistence_mode)
    except (OSError, ValueError):
        persistence_status = "Live session · storage mode could not be checked"

    kernel_health = health_checker()
    return {
        "system": {
            "distribution": _release_name(os_release_path),
            "kernel_release": _read("/proc/sys/kernel/osrelease", "unknown"),
            "firmware_mode": "UEFI" if Path(efi_path).exists() else "BIOS/legacy or unknown",
            "memory_bytes": memory_bytes,
        },
        "storage": {
            **storage,
            "persistence_status": persistence_status,
        },
        "services": {
            "pocketpc_ai_kernel": _service_state(command_runner),
            "ai_kernel_api": kernel_health if kernel_health in {"online", "unavailable"} else "unavailable",
        },
        "network": _network_summary(command_runner),
        "privacy": {
            "raw_logs_collected": False,
            "user_documents_collected": False,
            "credentials_collected": False,
        },
    }


def render_recovery_report(report: dict) -> str:
    system = report["system"]
    storage = report["storage"]
    services = report["services"]
    network = report["network"]
    memory = system["memory_bytes"]
    memory_text = f"{memory / (1024 ** 3):.1f} GiB" if memory is not None else "unknown"
    free = storage["free_bytes"]
    free_text = f"{free / (1024 ** 3):.1f} GiB" if free is not None else "unknown"
    return "\n".join([
        "POCKETPC OS — RECOVERY DIAGNOSTICS",
        "=" * 40,
        f"System: {system['distribution']}",
        f"Kernel: {system['kernel_release']}",
        f"Firmware: {system['firmware_mode']}",
        f"Memory: {memory_text}",
        f"Root filesystem free: {free_text}",
        f"Live storage: {storage['persistence_status']}",
        f"AI Kernel service: {services['pocketpc_ai_kernel']}",
        f"AI Kernel API: {services['ai_kernel_api']}",
        f"Network: {network['status']} ({network['connected_devices']} connected device(s))",
        "",
        "Privacy: no raw logs, user documents, or credentials collected.",
        "This report is diagnostic only; it does not repair or modify the system.",
    ])
