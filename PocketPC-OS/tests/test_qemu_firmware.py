from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
QEMU_SCRIPT = (ROOT / "scripts/qemu-smoke-test.sh").read_text(encoding="utf-8")
WORKFLOW = (ROOT.parent / ".github/workflows/pocketpc-os-iso.yml").read_text(encoding="utf-8")


class QemuFirmwareTests(unittest.TestCase):
    def test_uefi_uses_separate_pflash_code_and_variables_images(self):
        self.assertIn('if=pflash,format=raw,unit=0,readonly=on,file=$QEMU_FIRMWARE_CODE', QEMU_SCRIPT)
        self.assertIn('if=pflash,format=raw,unit=1,file=$QEMU_FIRMWARE_VARS', QEMU_SCRIPT)
        self.assertIn("QEMU_FIRMWARE_CODE", QEMU_SCRIPT)
        self.assertIn("QEMU_FIRMWARE_VARS", QEMU_SCRIPT)
        self.assertNotIn('FIRMWARE_ARGS=(-bios "$QEMU_FIRMWARE")', QEMU_SCRIPT)

    def test_workflow_selects_matching_ovmf_code_and_vars_pair(self):
        self.assertIn('OVMF_CODE_4M.fd', WORKFLOW)
        self.assertIn('OVMF_VARS_4M.fd', WORKFLOW)
        self.assertIn('OVMF_VARS.fd', WORKFLOW)
        self.assertIn('QEMU_FIRMWARE_CODE="$OVMF_CODE"', WORKFLOW)
        self.assertIn('QEMU_FIRMWARE_VARS="$OVMF_VARS_RUN"', WORKFLOW)
        self.assertIn('cp "$OVMF_VARS" "$OVMF_VARS_RUN"', WORKFLOW)

    def test_qemu_argument_arrays_expand_as_shell_arrays(self):
        self.assertNotIn(r'\${', QEMU_SCRIPT)
        self.assertIn('"${FIRMWARE_ARGS[@]}"', QEMU_SCRIPT)
        self.assertIn('"${QEMU_ARGS[@]}"', QEMU_SCRIPT)
        self.assertIn('"$QEMU_BIN"', QEMU_SCRIPT)

    def test_uefi_cdrom_has_explicit_firmware_boot_index(self):
        self.assertIn('ide-cd,drive=aios_cd,bus=ide.1,unit=0,bootindex=1', QEMU_SCRIPT)
        self.assertIn('-drive "file=$ISO,if=none,id=aios_cd,media=cdrom,readonly=on"', QEMU_SCRIPT)
        self.assertIn('-boot order=d', QEMU_SCRIPT)
        self.assertIn('grep -q "UEFI Interactive Shell" "$SERIAL_LOG"', QEMU_SCRIPT)


if __name__ == "__main__":
    unittest.main()
