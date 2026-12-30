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


if __name__ == "__main__":
    unittest.main()
