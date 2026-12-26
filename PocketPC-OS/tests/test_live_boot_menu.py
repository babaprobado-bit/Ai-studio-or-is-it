import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "configure-live-boot-menu.py"
SPEC = importlib.util.spec_from_file_location("configure_live_boot_menu", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


SAMPLE_MENU = """label live-@FLAVOUR@
    menu label ^Live (amd64)
    menu default
    kernel /live/vmlinuz
    append initrd=/live/initrd.img boot=live components username=pocketpc

label live-@FLAVOUR@-failsafe
    menu label ^Live (amd64 failsafe)
    kernel /live/vmlinuz
    append initrd=/live/initrd.img boot=live components username=pocketpc noapic
"""


class LiveBootMenuTests(unittest.TestCase):
    def test_adds_opt_in_persistent_entry_without_changing_default(self):
        result = MODULE.add_persistent_entry(SAMPLE_MENU)
        sections = MODULE.label_rows(result.splitlines())
        labels = [name for _, name in sections]

        self.assertEqual(
            labels,
            [
                "live-@FLAVOUR@",
                MODULE.PERSISTENT_LABEL,
                "live-@FLAVOUR@-failsafe",
            ],
        )
        self.assertEqual(
            sum("menu default" in line.lower() for line in result.splitlines()),
            1,
        )
        self.assertIn(
            "append initrd=/live/initrd.img boot=live components username=pocketpc "
            "persistence persistence-label=persistence",
            result,
        )
        self.assertIn("menu label PocketPC Live (persistent storage)", result)
        normal_section = result.split("label live-@FLAVOUR@", 1)[1].split(
            f"label {MODULE.PERSISTENT_LABEL}", 1
        )[0]
        self.assertNotIn("persistence", normal_section)

    def test_requires_normal_live_entry(self):
        with self.assertRaisesRegex(ValueError, "Could not find normal Live"):
            MODULE.add_persistent_entry("label live-failsafe\n append boot=live\n")

    def test_requires_exactly_one_append_directive(self):
        menu = SAMPLE_MENU.replace(
            "    append initrd=/live/initrd.img boot=live components username=pocketpc\n",
            "    kernel-options boot=live\n",
        )
        with self.assertRaisesRegex(ValueError, "exactly one append"):
            MODULE.add_persistent_entry(menu)

    def test_rejects_duplicate_entry(self):
        menu = MODULE.add_persistent_entry(SAMPLE_MENU)
        with self.assertRaisesRegex(ValueError, "already exists"):
            MODULE.add_persistent_entry(menu)

    def test_cli_writes_updated_template(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "live.cfg.in"
            target.write_text(SAMPLE_MENU, encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), str(target)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn(
                MODULE.PERSISTENT_LABEL,
                target.read_text(encoding="utf-8"),
            )


if __name__ == "__main__":
    unittest.main()
