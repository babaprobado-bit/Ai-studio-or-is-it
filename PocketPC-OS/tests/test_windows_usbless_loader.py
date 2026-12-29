from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
BUILD = (ROOT / "scripts/add-uefi-boot.sh").read_text(encoding="utf-8")
VALIDATE = (ROOT / "scripts/validate-iso.sh").read_text(encoding="utf-8")
WORKFLOW = (ROOT.parent / ".github/workflows/pocketpc-os-iso.yml").read_text(encoding="utf-8")
README = (ROOT / "README.md").read_text(encoding="utf-8")


class WindowsUsbLessLoaderTests(unittest.TestCase):
    def test_standalone_loader_searches_fixed_ntfs_iso_path(self):
        self.assertIn('insmod ntfs', BUILD)
        self.assertIn('insmod search_fs_file', BUILD)
        self.assertIn('insmod loopback', BUILD)
        self.assertIn('set pocketpc_iso_path="/PocketPC-OS/PocketPC-OS-dev-amd64.iso"', BUILD)
        self.assertIn('search --no-floppy --file --set=root "$pocketpc_iso_path"', BUILD)
        self.assertIn('findiso=/PocketPC-OS/PocketPC-OS-dev-amd64.iso', BUILD)

    def test_loader_is_standalone_x86_64_efi_and_format_checked(self):
        self.assertIn('--format=x86_64-efi', BUILD)
        self.assertIn('--output="$WINDOWS_EFI_EXECUTABLE"', BUILD)
        self.assertIn('grub-file --is-x86_64-efi "$WINDOWS_EFI_EXECUTABLE"', BUILD)
        self.assertIn('grub-file --is-x86_64-efi "$WINDOWS_UEFI_LOADER"', VALIDATE)

    def test_ci_publishes_the_windows_loader_with_the_iso(self):
        self.assertIn('PocketPC-OS/dist/windows-usbless/grubx64.efi', WORKFLOW)

    def test_documentation_does_not_claim_windows_setup_is_complete(self):
        self.assertIn('firmware-entry installer is still a separate milestone', README)
        self.assertIn('do not register it manually', README.lower())


if __name__ == "__main__":
    unittest.main()
