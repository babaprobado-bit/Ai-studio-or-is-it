from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

SOURCE_DIR = (
    Path(__file__).resolve().parents[1]
    / "config/includes.chroot/usr/local/share/pocketpc"
)
sys.path.insert(0, str(SOURCE_DIR))

from pocketpc_install_preflight import (
    GIB,
    MINIMUM_TARGET_BYTES,
    inspect_installation_preflight,
)


class InstallationPreflightTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.sys_block = self.root / "sys/block"
        self.sys_class = self.root / "sys/class/block"
        self.devices = self.root / "sys/devices/pci/block"
        self.sys_block.mkdir(parents=True)
        self.sys_class.mkdir(parents=True)
        self.devices.mkdir(parents=True)
        self.meminfo = self.root / "proc/meminfo"
        self.meminfo.parent.mkdir(parents=True)
        self.meminfo.write_text("MemTotal: 8192000 kB\n", encoding="utf-8")
        self.mounts = self.root / "proc/mounts"
        self.mounts.write_text("", encoding="utf-8")
        self.efi = self.root / "sys/firmware/efi"
        self.swaps = self.root / "proc/swaps"
        self.swaps.write_text(
            "Filename Type Size Used Priority\\n", encoding="utf-8"
        )

    def tearDown(self):
        self.temp.cleanup()

    def add_disk(self, name, size_gib=64, read_only=0, removable=0):
        real = self.devices / name
        real.mkdir(parents=True)
        (real / "size").write_text(str(size_gib * GIB // 512), encoding="utf-8")
        (real / "ro").write_text(str(read_only), encoding="utf-8")
        (real / "removable").write_text(str(removable), encoding="utf-8")
        (real / "device").mkdir()
        (real / "device/model").write_text("Test Disk", encoding="utf-8")
        (real / "device/vendor").write_text("TestVendor", encoding="utf-8")
        (real / "queue").mkdir()
        (real / "queue/rotational").write_text("0", encoding="utf-8")
        (self.sys_block / name).symlink_to(real, target_is_directory=True)
        (self.sys_class / name).symlink_to(real, target_is_directory=True)
        return real

    def add_partition(self, disk, name, number=1):
        part = disk / name
        part.mkdir()
        (part / "partition").write_text(str(number), encoding="utf-8")
        (self.sys_class / name).symlink_to(part, target_is_directory=True)
        return part

    def inspect(self):
        return inspect_installation_preflight(
            self.sys_block, self.sys_class, self.meminfo, self.mounts, self.efi,
            self.swaps,
        )

    def test_unmounted_writable_disk_is_only_a_manual_review_hint(self):
        self.add_disk("sdb", 64)
        report = self.inspect()
        self.assertTrue(report["read_only"])
        self.assertTrue(report["disks"][0]["potential_target_for_manual_review"])
        self.assertFalse(report["disk_writes_performed"])
        self.assertFalse(report["partitions_changed"])

    def test_mounted_system_disk_is_never_suggested(self):
        disk = self.add_disk("sda", 256)
        self.add_partition(disk, "sda2", 2)
        self.mounts.write_text("/dev/sda2 / ext4 rw 0 0\n", encoding="utf-8")
        item = self.inspect()["disks"][0]
        self.assertTrue(item["mounted"])
        self.assertTrue(item["root_device"])
        self.assertFalse(item["potential_target_for_manual_review"])

    def test_any_mounted_partition_marks_its_whole_disk_mounted(self):
        disk = self.add_disk("sdb", 128)
        self.add_partition(disk, "sdb1")
        self.mounts.write_text("/dev/sdb1 /media/data ext4 rw 0 0\n", encoding="utf-8")
        item = self.inspect()["disks"][0]
        self.assertTrue(item["mounted"])
        self.assertEqual(item["mountpoints"], ["/media/data"])
        self.assertFalse(item["potential_target_for_manual_review"])

    def test_active_swap_partition_prevents_disk_target_hint(self):
        disk = self.add_disk("sdb", 128)
        self.add_partition(disk, "sdb2", 2)
        self.swaps.write_text(
            "Filename Type Size Used Priority\\n/dev/sdb2 partition 4194300 0 -2\\n",
            encoding="utf-8",
        )
        item = self.inspect()["disks"][0]
        self.assertTrue(item["active_swap"])
        self.assertFalse(item["potential_target_for_manual_review"])

    def test_unresolved_active_swap_device_suppresses_all_target_hints(self):
        self.add_disk("sdb", 128)
        self.swaps.write_text(
            "Filename Type Size Used Priority\\n/dev/mapper/unknown-swap partition 1024 0 -2\\n",
            encoding="utf-8",
        )
        report = self.inspect()
        self.assertFalse(report["disks"][0]["potential_target_for_manual_review"])
        self.assertTrue(any("active /dev swap" in item for item in report["warnings"]))

    def test_read_only_disk_is_not_suggested(self):
        self.add_disk("sdb", 128, read_only=1)
        self.assertFalse(self.inspect()["disks"][0]["potential_target_for_manual_review"])

    def test_small_disk_is_not_suggested(self):
        self.add_disk("sdb", 16)
        self.assertEqual(MINIMUM_TARGET_BYTES, 32 * GIB)
        self.assertFalse(self.inspect()["disks"][0]["potential_target_for_manual_review"])

    def test_unresolved_mounted_device_suppresses_all_target_hints(self):
        self.add_disk("sdb", 128)
        self.mounts.write_text(
            "/dev/mapper/unknown-root / ext4 rw 0 0\n", encoding="utf-8"
        )
        report = self.inspect()
        self.assertFalse(report["disks"][0]["potential_target_for_manual_review"])
        self.assertTrue(any("could not be mapped" in item for item in report["warnings"]))


    def test_live_loop_device_suppresses_target_hints(self):
        self.add_disk("sdb", 128)
        loop = self.devices / "loop0"
        loop.mkdir()
        (loop / "size").write_text("1024", encoding="utf-8")
        (self.sys_class / "loop0").symlink_to(loop, target_is_directory=True)
        self.mounts.write_text(
            "/dev/loop0 /run/live/medium squashfs ro 0 0\\n", encoding="utf-8"
        )
        report = self.inspect()
        self.assertFalse(report["disks"][0]["potential_target_for_manual_review"])
        self.assertTrue(any("could not be mapped" in item for item in report["warnings"]))

    def test_device_mapper_mount_is_traced_to_physical_disk(self):
        disk = self.add_disk("sda", 256)
        partition = self.add_partition(disk, "sda3", 3)
        mapper = self.devices / "dm-0"
        mapper.mkdir()
        (mapper / "slaves").mkdir()
        (mapper / "slaves/sda3").symlink_to(partition, target_is_directory=True)
        (self.sys_class / "dm-0").symlink_to(mapper, target_is_directory=True)
        self.mounts.write_text(
            "/dev/dm-0 / ext4 rw 0 0\\n", encoding="utf-8"
        )
        item = self.inspect()["disks"][0]
        self.assertTrue(item["mounted"])
        self.assertTrue(item["root_device"])
        self.assertFalse(item["potential_target_for_manual_review"])

    def test_partition_entries_are_not_listed_as_independent_disks(self):
        disk = self.add_disk("sdb", 64)
        self.add_partition(disk, "sdb1")
        self.assertEqual([item["name"] for item in self.inspect()["disks"]], ["sdb"])

    def test_missing_memory_information_is_unknown(self):
        self.meminfo.unlink()
        self.add_disk("sdb")
        report = self.inspect()
        self.assertIsNone(report["memory_bytes"])
        self.assertIsNone(report["memory_gib"])

    def test_uefi_is_detected(self):
        self.add_disk("sdb")
        self.efi.mkdir(parents=True)
        self.assertEqual(self.inspect()["firmware_mode"], "UEFI")

    def test_inventory_does_not_modify_system_files(self):
        disk = self.add_disk("sdb", 64)
        before_size = (disk / "size").read_text(encoding="utf-8")
        before_mounts = self.mounts.read_text(encoding="utf-8")
        self.inspect()
        self.assertEqual((disk / "size").read_text(encoding="utf-8"), before_size)
        self.assertEqual(self.mounts.read_text(encoding="utf-8"), before_mounts)


if __name__ == "__main__":
    unittest.main()
