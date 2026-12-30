from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = (ROOT / "scripts/windows-usbless-uefi.ps1").read_text(encoding="utf-8")
BUILD = (ROOT / "scripts/add-uefi-boot.sh").read_text(encoding="utf-8")
VALIDATE = (ROOT / "scripts/validate-iso.sh").read_text(encoding="utf-8")
WORKFLOW = (ROOT.parent / ".github/workflows/pocketpc-os-iso.yml").read_text(encoding="utf-8")
README = (ROOT / "README.md").read_text(encoding="utf-8")


class WindowsUsbLessLoaderTests(unittest.TestCase):
    def test_loader_searches_fixed_ntfs_iso_path(self):
        for value in ("insmod ntfs", "insmod search_fs_file", "insmod loopback",
                      'set ai_os_iso_path="/AI-OS/AI-OS-dev-amd64.iso"',
                      'findiso=/AI-OS/AI-OS-dev-amd64.iso'):
            self.assertIn(value, BUILD)

    def test_build_outputs_ai_os_iso_filename(self):
        build_script = (ROOT / "scripts/build-iso.sh").read_text(encoding="utf-8")
        self.assertIn('ISO_OUTPUT="$ROOT_DIR/dist/AI-OS-dev-amd64.iso"', build_script)

    def test_loader_is_standalone_x64_efi_and_validated(self):
        self.assertIn('--format=x86_64-efi', BUILD)
        self.assertIn('--output="$WINDOWS_EFI_EXECUTABLE"', BUILD)
        self.assertIn('grub-file --is-x86_64-efi "$WINDOWS_UEFI_LOADER"', VALIDATE)

    def test_installer_encodes_uefi_option_and_gpt_device_path(self):
        for value in ("EFI_LOAD_OPTION", "PartitionGuid.ToByteArray()", "StartLba",
                      "SizeLba", "BootOrder", "SetFirmwareEnvironmentVariableExW"):
            self.assertIn(value, SCRIPT)

    def test_install_is_explicit_and_no_bcd_or_partition_writes(self):
        self.assertIn("[switch]$Install", SCRIPT)
        self.assertIn("[switch]$Remove", SCRIPT)
        self.assertIn("Type INSTALL", SCRIPT)
        self.assertIn("Type REMOVE", SCRIPT)
        for value in ("bcdedit", "BootNext", "Clear-Disk", "Format-Volume",
                      "Initialize-Disk", "New-Partition", "Remove-Partition", "Set-Disk"):
            self.assertNotIn(value.lower(), SCRIPT.lower())

    def test_secure_boot_and_bitlocker_are_not_changed(self):
        self.assertIn("Secure Boot is enabled", SCRIPT)
        self.assertIn("do not disable Secure Boot", SCRIPT)
        self.assertIn("Get-BitLockerVolume", SCRIPT)
        self.assertIn("do not suspend/decrypt BitLocker", SCRIPT)

    def test_state_scoped_removal_and_rollback(self):
        self.assertIn("[IO.Path]::GetTempPath()", SCRIPT)
        for value in ("OptionHash", "LoaderHash", "BootOrderOriginal", "RecoveryRequired",
                      "SeSystemEnvironmentPrivilege", "Remove-BootNumberFromOrder",
                      "Add-BootNumberToOrder", "BootOrder rollback preservation self-test failed",
                      "BootOrder restoration preservation self-test failed",
                      "BootOrder empty guard self-test failed"):
            self.assertIn(value, SCRIPT)
        self.assertEqual(SCRIPT.count("[uint16[]]$numbers = Decode-BootOrder -Data $Data"), 2)
        self.assertIn("BootOrder contains the selected number but its Boot#### is absent", SCRIPT)
        self.assertIn("preserving the unrelated firmware entry and BootOrder.", SCRIPT)
        self.assertIn("$numbers = Decode-BootOrder -Data $Data", SCRIPT)
        self.assertIn("$remaining = New-Object System.Collections.Generic.List[uint16]", SCRIPT)
        self.assertNotIn("$numbers = @(Decode-BootOrder -Data $Data)", SCRIPT)
        self.assertIn("if ($loaderMoved -and $bootEntryRemoved -and $null -ne $esp)", SCRIPT)
        self.assertIn("[IO.File]::Move($tempTarget, $target)", SCRIPT)
        self.assertIn("$loaderMoved = $false", SCRIPT)
        self.assertIn("$loaderMoved = $true", SCRIPT)
        self.assertIn("if ($loaderMoved -and $bootEntryRemoved -and $null -ne $esp)", SCRIPT)
        self.assertIn("EFI loader staging hash mismatch.", SCRIPT)
        self.assertNotIn("Copy-Item -LiteralPath $loader.FullName -Destination $target", SCRIPT)
        self.assertIn("$next = Remove-BootNumberFromOrder -Data $old -Number $number", SCRIPT)
        self.assertIn("$restore = Add-BootNumberToOrder -Data $currentOrder.Data -Number $number", SCRIPT)
        self.assertNotIn('Write-Uefi -Name "BootOrder" -Data $old', SCRIPT)
        self.assertNotIn("return ,$list.ToArray()", SCRIPT)

    def test_artifact_contains_windows_loader_scripts(self):
        self.assertIn("PocketPC-OS/dist/windows-usbless/grubx64.efi", WORKFLOW)
        self.assertIn("PocketPC-OS/scripts/windows-usbless-uefi.ps1", WORKFLOW)
        self.assertIn("PocketPC-OS/scripts/windows-usbless-preflight.ps1", WORKFLOW)

    def test_readme_documents_install_and_remove(self):
        self.assertIn("windows-usbless-uefi.ps1", README)
        self.assertIn("one-time firmware boot menu", README)
        self.assertIn("Type INSTALL", README)


if __name__ == "__main__":
    unittest.main()
