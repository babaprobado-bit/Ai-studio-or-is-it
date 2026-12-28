from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

SOURCE_DIR = (
    Path(__file__).resolve().parents[1]
    / "config/includes.chroot/usr/local/share/pocketpc"
)
sys.path.insert(0, str(SOURCE_DIR))

from pocketpc_recovery_report import collect_recovery_report, render_recovery_report


class RecoveryReportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.release = self.root / "os-release"
        self.release.write_text('PRETTY_NAME="PocketPC Test OS"\n', encoding="utf-8")
        self.cmdline = self.root / "cmdline"
        self.cmdline.write_text("boot=live quiet\n", encoding="utf-8")
        self.meminfo = self.root / "meminfo"
        self.meminfo.write_text("MemTotal: 4194304 kB\n", encoding="utf-8")
        self.efi = self.root / "efi"
        self.persistence = self.root / "persistence"
        self.persistence.mkdir()
        self.rootfs = self.root / "rootfs"
        self.rootfs.mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def runner(self, args, **kwargs):
        if args[0] == "systemctl":
            return SimpleNamespace(returncode=0, stdout="active\n")
        if args[0] == "nmcli":
            return SimpleNamespace(
                returncode=0, stdout="wifi:connected\nethernet:disconnected\n"
            )
        raise AssertionError("Unexpected external command: " + " ".join(args))

    def collect(self, command_runner=None, health_checker=None):
        return collect_recovery_report(
            os_release_path=self.release,
            cmdline_path=self.cmdline,
            meminfo_path=self.meminfo,
            efi_path=self.efi,
            persistence_root=self.persistence,
            root_path=self.rootfs,
            command_runner=command_runner or self.runner,
            health_checker=health_checker or (lambda: "online"),
        )

    def test_collects_basic_system_health(self):
        report = self.collect()
        self.assertEqual(report["system"]["distribution"], "PocketPC Test OS")
        self.assertEqual(report["system"]["memory_bytes"], 4 * 1024 ** 3)
        self.assertEqual(report["services"]["pocketpc_ai_kernel"], "active")
        self.assertEqual(report["services"]["ai_kernel_api"], "online")
        self.assertEqual(report["network"]["connected_devices"], 1)
        self.assertTrue(report["privacy"]["credentials_collected"] is False)

    def test_missing_service_command_is_reported_as_unknown(self):
        report = self.collect(command_runner=lambda *a, **k: (_ for _ in ()).throw(FileNotFoundError()))
        self.assertEqual(report["services"]["pocketpc_ai_kernel"], "unknown")
        self.assertEqual(report["network"]["status"], "unavailable")

    def test_kernel_api_unavailable_is_not_reported_as_online(self):
        report = self.collect(health_checker=lambda: "unavailable")
        self.assertEqual(report["services"]["ai_kernel_api"], "unavailable")

    def test_uefi_mode_is_detected(self):
        self.efi.mkdir()
        report = self.collect()
        self.assertEqual(report["system"]["firmware_mode"], "UEFI")

    def test_temporary_live_session_is_reported(self):
        report = self.collect()
        self.assertIn("changes reset", report["storage"]["persistence_status"])

    def test_recovery_report_avoids_raw_logs_and_personal_content(self):
        report = self.collect()
        rendered = render_recovery_report(report)
        self.assertNotIn("password", rendered.lower())
        self.assertNotIn("token", rendered.lower())
        self.assertNotIn("raw log", rendered.lower())
        self.assertIn("no raw logs", rendered.lower())

    def test_rendered_report_is_readable(self):
        rendered = render_recovery_report(self.collect())
        self.assertIn("POCKETPC OS — RECOVERY DIAGNOSTICS", rendered)
        self.assertIn("AI Kernel service: active", rendered)
        self.assertIn("Network: connected", rendered)


if __name__ == "__main__":
    unittest.main()
