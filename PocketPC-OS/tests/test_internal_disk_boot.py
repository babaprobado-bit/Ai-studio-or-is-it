from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

SCRIPT_PATH = (
    Path(__file__).resolve().parents[1]
    / "scripts/create-usbless-grub-entry.py"
)
SPEC = importlib.util.spec_from_file_location(
    "create_usbless_grub_entry", SCRIPT_PATH
)
if SPEC is None or SPEC.loader is None:
    raise ImportError(f"Could not load USB-less GRUB helper from {SCRIPT_PATH}")
USBLESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(USBLESS)

BEGIN_MARKER = USBLESS.BEGIN_MARKER
END_MARKER = USBLESS.END_MARKER
apply_grub_entry = USBLESS.apply_grub_entry
render_grub_entry = USBLESS.render_grub_entry
replace_managed_block = USBLESS.replace_managed_block
validate_iso_path = USBLESS.validate_iso_path


class UsbLessGrubEntryTests(unittest.TestCase):
    def test_accepts_normal_internal_disk_iso_path(self):
        self.assertEqual(
            validate_iso_path("/boot/iso/PocketPC-OS-dev-amd64.iso"),
            "/boot/iso/PocketPC-OS-dev-amd64.iso",
        )

    def test_rejects_grub_injection_and_path_traversal(self):
        invalid = [
            "relative.iso",
            "/boot/../etc/PocketPC.iso",
            "/boot//PocketPC.iso",
            "/boot/PocketPC.iso'\\nreboot",
            "/boot/PocketPC.iso with spaces",
            "/boot/PocketPC.img",
            "/",
        ]
        for value in invalid:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    validate_iso_path(value)

    def test_renders_findiso_loopback_and_live_kernel_paths(self):
        entry = render_grub_entry("/boot/iso/PocketPC.iso")
        self.assertIn("loopback loop", entry)
        self.assertIn("findiso=$pocketpc_iso_path", entry)
        self.assertIn("(loop)/live/vmlinuz", entry)
        self.assertIn("(loop)/live/initrd.img", entry)
        self.assertIn("menuentry 'PocketPC OS (Internal Disk ISO)'", entry)
        self.assertIn(BEGIN_MARKER, entry)
        self.assertIn(END_MARKER, entry)

    def test_rendered_entry_preserves_required_live_boot_arguments(self):
        entry = render_grub_entry("/data/PocketPC.iso")
        for argument in (
            "boot=live", "username=pocketpc", "hostname=pocketpc",
            "locales=en_US.UTF-8", "keyboard-layouts=us",
        ):
            self.assertIn(argument, entry)

    def test_adds_managed_block_without_changing_existing_entries(self):
        original = "#!/bin/sh\nexec tail -n +3 $0\n# Existing custom entry\n"
        entry = render_grub_entry("/iso/PocketPC.iso")
        result = replace_managed_block(original, entry)
        self.assertIn("# Existing custom entry", result)
        self.assertIn("PocketPC OS (Internal Disk ISO)", result)

    def test_replaces_managed_block_idempotently(self):
        first = replace_managed_block("#!/bin/sh\n", render_grub_entry("/one.iso"))
        second = replace_managed_block(first, render_grub_entry("/two.iso"))
        self.assertEqual(second.count(BEGIN_MARKER), 1)
        self.assertEqual(second.count(END_MARKER), 1)
        self.assertIn("set pocketpc_iso_path='/two.iso'", second)
        self.assertNotIn("set pocketpc_iso_path='/one.iso'", second)

    def test_rejects_incomplete_or_duplicated_markers(self):
        with self.assertRaises(ValueError):
            replace_managed_block(BEGIN_MARKER, render_grub_entry("/iso/PocketPC.iso"))
        duplicated = BEGIN_MARKER + "\n" + END_MARKER + "\n" + BEGIN_MARKER + "\n" + END_MARKER
        with self.assertRaises(ValueError):
            replace_managed_block(duplicated, render_grub_entry("/iso/PocketPC.iso"))

    def test_apply_creates_backup_and_runs_update_grub(self):
        with tempfile.TemporaryDirectory() as folder:
            custom = Path(folder) / "40_custom"
            custom.write_text("#!/bin/sh\nexec tail -n +3 $0\n", encoding="utf-8")
            calls = []

            def runner(args, **kwargs):
                calls.append(args)
                return SimpleNamespace(returncode=0, stdout="ok", stderr="")

            backup = apply_grub_entry(
                custom, render_grub_entry("/boot/iso/PocketPC.iso"),
                command_runner=runner,
            )
            self.assertTrue(backup.is_file())
            self.assertIn("PocketPC OS (Internal Disk ISO)", custom.read_text())
            self.assertEqual(calls, [["update-grub"]])

    def test_failed_update_restores_original_custom_file(self):
        with tempfile.TemporaryDirectory() as folder:
            custom = Path(folder) / "40_custom"
            original = "#!/bin/sh\nexec tail -n +3 $0\n"
            custom.write_text(original, encoding="utf-8")
            calls = []

            def runner(args, **kwargs):
                calls.append(args)
                if len(calls) == 1:
                    return SimpleNamespace(returncode=1, stdout="", stderr="bad config")
                return SimpleNamespace(returncode=0, stdout="restored", stderr="")

            with self.assertRaises(RuntimeError):
                apply_grub_entry(
                    custom, render_grub_entry("/boot/iso/PocketPC.iso"),
                    command_runner=runner,
                )
            self.assertEqual(custom.read_text(encoding="utf-8"), original)
            self.assertEqual(len(calls), 2)

    def test_refuses_symlink_custom_file(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "40_custom"
            real = Path(folder) / "real"
            real.write_text("#!/bin/sh\n", encoding="utf-8")
            target.symlink_to(real)
            with self.assertRaises(ValueError):
                apply_grub_entry(target, render_grub_entry("/iso/PocketPC.iso"))


if __name__ == "__main__":
    unittest.main()
