import sys
import tempfile
import unittest
from pathlib import Path

SOURCE_DIR = (
    Path(__file__).resolve().parents[1]
    / "config/includes.chroot/usr/local/share/pocketpc"
)
sys.path.insert(0, str(SOURCE_DIR))

from pocketpc_live_session import (
    PERSISTENT,
    REQUESTED_UNAVAILABLE,
    TEMPORARY,
    UNKNOWN,
    describe_storage_mode,
    detect_storage_mode,
)


class LiveSessionDetectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "persistence"
        self.root.mkdir()
        self.cmdline = Path(self.temp.name) / "cmdline"
        self.cmdline.write_text("boot=live components quiet\n", encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_default_live_session_is_temporary(self):
        self.assertEqual(
            detect_storage_mode(self.cmdline, self.root),
            TEMPORARY,
        )

    def test_persistence_is_active_only_for_a_mounted_root_union_store(self):
        self.cmdline.write_text(
            "boot=live components persistence persistence-label=persistence\n",
            encoding="utf-8",
        )
        volume = self.root / "sdb2"
        volume.mkdir()
        (volume / "persistence.conf").write_text(
            "# PocketPC root persistence\n/ union\n",
            encoding="utf-8",
        )

        self.assertEqual(
            detect_storage_mode(
                self.cmdline,
                self.root,
                mount_checker=lambda path: path == str(volume),
            ),
            PERSISTENT,
        )

    def test_unmounted_volume_is_not_reported_as_persistent(self):
        self.cmdline.write_text("boot=live persistence\n", encoding="utf-8")
        volume = self.root / "sdb2"
        volume.mkdir()
        (volume / "persistence.conf").write_text("/ union\n", encoding="utf-8")

        self.assertEqual(
            detect_storage_mode(self.cmdline, self.root, mount_checker=lambda _: False),
            REQUESTED_UNAVAILABLE,
        )

    def test_custom_directory_persistence_is_not_mistaken_for_full_root_storage(self):
        self.cmdline.write_text("boot=live persistence\n", encoding="utf-8")
        volume = self.root / "sdb2"
        volume.mkdir()
        (volume / "persistence.conf").write_text(
            "/home union\n/var/lib/pocketpc-ai\n",
            encoding="utf-8",
        )

        self.assertEqual(
            detect_storage_mode(self.cmdline, self.root, mount_checker=lambda _: True),
            REQUESTED_UNAVAILABLE,
        )

    def test_invalid_or_missing_persistence_configuration_is_rejected(self):
        self.cmdline.write_text("boot=live persistence\n", encoding="utf-8")
        volume = self.root / "sdb2"
        volume.mkdir()
        (volume / "persistence.conf").write_text(
            "# / union is only a comment\n/home\n",
            encoding="utf-8",
        )

        self.assertEqual(
            detect_storage_mode(self.cmdline, self.root, mount_checker=lambda _: True),
            REQUESTED_UNAVAILABLE,
        )

    def test_missing_kernel_cmdline_is_unknown(self):
        missing = Path(self.temp.name) / "missing"
        self.assertEqual(detect_storage_mode(missing, self.root), UNKNOWN)

    def test_user_facing_status_does_not_claim_persistence_when_unavailable(self):
        self.assertIn("changes may reset", describe_storage_mode(REQUESTED_UNAVAILABLE))
        self.assertIn("saved to the persistence volume", describe_storage_mode(PERSISTENT))


if __name__ == "__main__":
    unittest.main()
