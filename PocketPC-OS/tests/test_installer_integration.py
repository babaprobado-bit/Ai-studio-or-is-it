from __future__ import annotations

import ast
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
WINDOWS_PREFLIGHT = ROOT / "scripts/windows-usbless-preflight.ps1"
PACKAGE_LIST = ROOT / "config/package-lists/pocketpc.list.chroot"
SETTINGS = ROOT / "config/includes.chroot/etc/calamares/settings.conf"
PARTITION_SETTINGS = ROOT / "config/includes.chroot/etc/calamares/modules/partition.conf"
BRANDING = ROOT / "config/includes.chroot/etc/calamares/branding/debian/branding.desc"
LOGO = ROOT / "config/includes.chroot/etc/calamares/branding/debian/pocketpc-logo.svg"
LIVE_USER_CONFIG = ROOT / "config/includes.chroot/etc/live/config.conf.d/10-user-setup.conf"
AUTOSTART = ROOT / "config/includes.chroot/etc/skel/.config/openbox/autostart"
DESKTOP = ROOT / "config/includes.chroot/usr/share/applications/calamares-install-debian.desktop"
SHELL = ROOT / "config/includes.chroot/usr/local/share/pocketpc/pocketpc_shell.py"


class CalamaresInstallerIntegrationTests(unittest.TestCase):
    def test_live_image_installs_calamares_and_debian_live_settings(self):
        packages = PACKAGE_LIST.read_text(encoding="utf-8").splitlines()
        self.assertIn("calamares", packages)
        self.assertIn("calamares-settings-debian", packages)
        self.assertIn("sudo", packages)

    def test_live_installer_user_has_debian_wrapper_authorization_prerequisites(self):
        groups = LIVE_USER_CONFIG.read_text(encoding="utf-8")
        self.assertIn(" bluetooth sudo", groups)
        packages = PACKAGE_LIST.read_text(encoding="utf-8").splitlines()
        self.assertIn("sudo", packages)

    def test_windows_usb_less_preflight_is_read_only_and_checks_platform_gates(self):
        source = WINDOWS_PREFLIGHT.read_text(encoding="utf-8")
        for required in (
            "GetFirmwareType",
            "Get-Partition",
            "Confirm-SecureBootUEFI",
            "Get-BitLockerVolume",
            "NTFS",
            "EFI System Partition",
        ):
            self.assertIn(required, source)
        lowered = source.lower()
        for forbidden in (
            "bcdedit /set",
            "setfirmwareenvironmentvariable",
            "suspend-bitlocker",
            "disable-bitlocker",
            "format-volume",
            "initialize-disk",
            "set-partition",
            "mount-diskimage",
        ):
            self.assertNotIn(forbidden, lowered)

    def test_live_session_starts_graphical_polkit_agent(self):
        autostart = AUTOSTART.read_text(encoding="utf-8")
        self.assertIn("lxpolkit >/dev/null 2>&1 &", autostart)
        packages = PACKAGE_LIST.read_text(encoding="utf-8").splitlines()
        self.assertIn("lxpolkit", packages)

    def test_installation_requires_explicit_preinstall_confirmation(self):
        settings = SETTINGS.read_text(encoding="utf-8")
        self.assertRegex(settings, r"(?m)^prompt-install:\s*true$")
        self.assertRegex(settings, r"(?m)^dont-chroot:\s*false$")

    def test_partition_page_has_no_preselected_destructive_action(self):
        config = PARTITION_SETTINGS.read_text(encoding="utf-8")
        self.assertRegex(config, r"(?m)^initialPartitioningChoice:\s*none$")
        self.assertRegex(config, r"(?m)^initialSwapChoice:\s*none$")

    def test_installer_branding_is_ai_os(self):
        config = BRANDING.read_text(encoding="utf-8")
        self.assertIn("productName: AI OS", config)
        self.assertIn("bootloaderEntryName: AI OS", config)
        self.assertTrue(LOGO.is_file())
        self.assertIn("<svg", LOGO.read_text(encoding="utf-8"))
        self.assertIn(">AI OS</text>", LOGO.read_text(encoding="utf-8"))

    def test_desktop_entry_runs_live_installer_wrapper(self):
        desktop = DESKTOP.read_text(encoding="utf-8")
        self.assertIn("Name=AI OS Installer", desktop)
        self.assertIn("Exec=calamares-install-debian", desktop)

    def test_application_center_exposes_one_installer_entry(self):
        source = SHELL.read_text(encoding="utf-8")
        parsed = ast.parse(source)
        definitions = [
            node for node in ast.walk(parsed)
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
            and node.name == "show_applications"
        ]
        self.assertEqual(len(definitions), 1)
        self.assertIn('("AI OS Installer", "System"', source)
        self.assertIn('"calamares-install-debian"', source)


if __name__ == "__main__":
    unittest.main()
