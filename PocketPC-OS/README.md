# PocketPC OS

**Milestone:** Debian 13 x86_64 live image with AI-kernel foundation and an experimental Calamares installer integration. Disk installation has not yet been validated in a disposable VM or on physical hardware.

## Base and desktop
- Debian 13 Trixie with Xorg, LightDM, Openbox, and NetworkManager.
- PocketPC dark desktop shell starts automatically in the live session.
- File manager, terminal, audio controls, and network settings remain available to the desktop user.
- The image build hook compiles a pinned, CPU-only llama.cpp server binary. No model weights are bundled.
- The PocketPC AI Kernel, Model Router, GGUF model manager, AgentShield approval broker, sequential text-only AI Team orchestrator, local memory/task stores, and read-only MCP bridge are included in the OS source payload.
- Social Media Studio is currently an offline-first content-draft workspace, not a full video editor or renderer.
- PocketPC Control is a Windows companion client using TLS certificate pinning and separate propose/approve/apply operations.

The existing AI-Studio and PocketPC-AI projects remain separate companion/product codebases. The OS has its own shell and loopback AI Kernel API; the full standalone AI Studio web application is not copied wholesale into the live image.

## Included everyday applications
- **Firefox ESR:** web browsing.
- **PCManFM:** file management.
- **Mousepad:** plain-text editing.
- **Geany:** lightweight code editor and IDE.
- **Xfce Terminal:** terminal emulator for the desktop user.
- **Xarchiver:** archive management.
- **LibreOffice Writer, Calc and Impress:** documents, spreadsheets and presentations.
- **Galculator:** calculator.
- **Ristretto:** image viewing.
- **Evince:** PDF and document viewing.
- **MPV:** local audio/video playback.
- **Xfce Screenshooter:** desktop, window and selected-area screenshots.
- **ARandR:** visual monitor layout and rotation controls.
- **Xfce Power Manager:** laptop battery, lid, idle and display power handling in the Openbox session.
- **LXAppearance + ObConf:** GTK appearance and Openbox settings.
- **LXPolKit:** graphical authorization prompts for administrator tasks such as the installer.
- **Blueman + BlueZ:** Bluetooth device management.
- **UDisks2 + GVfs:** user-session removable-storage discovery and mounting integration for PCManFM.
- **exfatprogs, ntfs-3g and dosfstools:** common USB-drive filesystem support (exFAT, NTFS and FAT).
- **PCI Utils + USB Utils + lshw + rfkill + smartmontools:** hardware inventory, wireless radio controls and disk-health diagnostics.
- **Pavucontrol + PipeWire:** audio device and volume controls.
- **NetworkManager:** Wi-Fi and wired connection management.
- **Firmware coverage:** common Intel, Realtek, Atheros, Broadcom and MediaTek Wi-Fi/graphics firmware, plus Intel/AMD CPU microcode where supported.

The Applications area in the PocketPC shell lists the included launchers, checks whether each executable exists in the running image, and disables launch for missing tools. It does not install packages or grant AI agents terminal access.

## Build (Debian/Ubuntu host)

```bash
sudo apt-get update
sudo apt-get install -y live-build debootstrap squashfs-tools xorriso \
  grub-pc-bin grub-efi-amd64-bin mtools dosfstools syslinux-common syslinux-utils isolinux
cd PocketPC-OS
sudo bash ./scripts/build-iso.sh
```

Output: dist/PocketPC-OS-dev-amd64.iso and its .sha256 checksum.

Clean rebuild: sudo env CLEAN_BUILD=1 bash ./scripts/build-iso.sh

Validate BIOS/UEFI boot records and the actual live SquashFS payload:

```bash
sudo bash ./scripts/validate-iso.sh dist/PocketPC-OS-dev-amd64.iso
```

## USB-free boot from an internal disk

PocketPC OS can be started from an ISO stored on an internal SSD/HDD when the computer already has a working GRUB2 bootloader. The ISO is loop-mounted by GRUB2 and Debian live-boot locates the original ISO with `findiso`. This boots the PocketPC Live session without a USB stick; it is not yet a disk installer.

**Important:** keep the ISO on a separate existing partition or disk that will not be erased by a future installation. Do not place the only ISO copy on a partition selected for formatting. This helper never partitions, formats, installs GRUB, modifies EFI NVRAM, or changes disks.

1. Copy the PocketPC ISO to an existing internal-disk partition that you will keep. For example, put it at `/boot/iso/PocketPC-OS-dev-amd64.iso` on that partition.
2. On an existing Linux installation with GRUB2, run:

```bash
sudo python3 PocketPC-OS/scripts/create-usbless-grub-entry.py \
  --iso-path /boot/iso/PocketPC-OS-dev-amd64.iso --install
```

3. Restart and select **PocketPC OS (Internal Disk ISO)** in the GRUB2 menu.

To generate a config snippet without modifying the computer (also works on Windows with Python):

```bash
python PocketPC-OS/scripts/create-usbless-grub-entry.py \
  --iso-path /boot/iso/PocketPC-OS-dev-amd64.iso --output pocketpc-usbless.cfg
```

Add the generated snippet to an existing GRUB2 custom menu. The ISO path is relative to the root of the partition containing the ISO, not a Windows drive-letter path.

This first version requires an already-installed GRUB2 loader and supports its BIOS/UEFI menu entry.

### Windows-only UEFI preflight

A read-only PowerShell preflight is available for Windows PCs that do not already have GRUB2. Run it against an ISO already stored on an internal NTFS volume:

```powershell
powershell -NoProfile -File .\PocketPC-OS\scripts\windows-usbless-preflight.ps1 -IsoPath "C:\PocketPC\PocketPC-OS-dev-amd64.iso"
```

It reports UEFI mode, the EFI System Partition, Secure Boot state, the ISO volume's filesystem and drive type, and BitLocker encryption state when Windows exposes it. It does not mount the EFI partition, copy files, modify BCD/NVRAM, suspend BitLocker, or change boot order. A Secure Boot-enabled host is marked unsupported by this unsigned preview loader; the tool will not tell you to turn Secure Boot off.

The CI artifact contains the ISO, the standalone x86_64 EFI loader at windows-usbless/grubx64.efi, and the Windows helper scripts. The loader searches for /PocketPC-OS/PocketPC-OS-dev-amd64.iso on a fixed, unencrypted internal NTFS volume.

For Windows setup, extract the artifact and place the ISO at C:\PocketPC-OS\PocketPC-OS-dev-amd64.iso (or the same folder on another unencrypted internal NTFS drive). Open PowerShell as Administrator in the extracted artifact folder. First run the read-only preflight:

    powershell -NoProfile -File .\scripts\windows-usbless-preflight.ps1 -IsoPath "C:\PocketPC-OS\PocketPC-OS-dev-amd64.iso"

Then explicitly install the separate firmware entry:

    powershell -NoProfile -File .\scripts\windows-usbless-uefi.ps1 -Install -IsoPath "C:\PocketPC-OS\PocketPC-OS-dev-amd64.iso" -LoaderPath ".\dist\windows-usbless\grubx64.efi"

The helper is read-only by default. During `-Install`, it displays the prompt `Type INSTALL to add PocketPC UEFI entry`; the entry is created only after that exact confirmation. It temporarily mounts only the existing Windows system EFI partition, copies a new PocketPC loader without overwriting an existing file, and appends one separate Boot#### entry to UEFI BootOrder. It does not replace or edit Windows Boot Manager, BCD, partitions, filesystems, BitLocker settings, or Secure Boot settings. The entry is appended last; use the PC's one-time firmware boot menu to select PocketPC. Windows remains the default.

To remove only the recorded PocketPC entry:

    powershell -NoProfile -File .\scripts\windows-usbless-uefi.ps1 -Remove

Removal asks for the exact text `Type REMOVE` and verifies the stored ESP identity plus hashes before deleting the recorded firmware entry or unchanged EFI loader. If Secure Boot is enabled or the ISO volume is encrypted, the installer blocks and does not suggest disabling Secure Boot or suspending/decrypting BitLocker. This is a preview implementation and still needs UEFI VM and physical-hardware tests.

## Optional live persistence

The BIOS and UEFI boot menus provide two choices. **PocketPC OS (Live)** remains the five-second default and uses the normal temporary live session. **PocketPC OS (Persistent Live)** is an explicit opt-in mode that passes live-boot's `persistence` and `persistence-label=persistence` arguments.

Persistent mode requires a separate, prepared data volume with the filesystem label `persistence` and a `persistence.conf` file at the volume root containing:

```text
/ union
```

This stores the live system's writable changes on that volume across restarts. The PocketPC overview checks the kernel boot argument, mounted persistence volume, and `/ union` configuration before showing that the session is persistent; selecting the menu entry alone is not treated as proof. It does not install PocketPC OS to a disk and does not repartition or format anything automatically. Use a dedicated spare data volume, not a drive containing files you need. This initial persistence mode is unencrypted; only use non-sensitive test data until encrypted persistence is implemented.

## Experimental graphical installer

The PocketPC Live session adds the `sudo` group to its temporary live user because Debian's installer wrapper uses `sudo` and `pkexec`. Openbox also starts LXPolKit so the installer can display graphical authorization prompts. These are Live-session prerequisites; the installed user's groups are configured separately by Calamares.

The Live image includes **Calamares** and Debian Trixie's live-installer integration package. The PocketPC shell's Application Center exposes **PocketPC Installer**; it is not launched automatically during boot.

PocketPC overrides the installer branding, explicitly enables the final installation confirmation, and sets the initial partitioning choice to **none** so no disk action is preselected. The installer still allows a user to choose a disk layout and can write or format the selected drive after the user proceeds through its confirmation. Back up important files and do not test this preview on a drive containing data you need.

This is an integration milestone, not a validated release installer. Installation into disposable BIOS and UEFI virtual disks, rebooting into the installed system, recovery and update/rollback still need testing. A CI build only checks that the installer files and safety settings are inside the ISO; it does not prove a successful installation.

## Read-only installation readiness

The `pocketpc-install-check` utility reports firmware mode, memory, physical block devices, mounted, active-swap, and read-only state, and conservative disk-size hints for a future installer. A disk is labelled a **potential target for manual review** only when it appears unmounted, unused by active swap, writable, and has at least 32 GiB. If a mounted block device cannot be mapped safely, all target hints are suppressed.

This utility is inventory only. It does not select a disk, write to a block device, mount or unmount storage, create partitions, or format filesystems. The experimental Calamares installer is a separate, user-launched tool and requires the user to choose the target layout and confirm the installation.

## Recovery diagnostics

The `pocketpc-recovery-check` command prints a read-only health snapshot containing the OS/kernel version, firmware mode, memory, root filesystem free space, Live persistence state, AI Kernel service/API state, and a count of connected NetworkManager devices. It does not collect raw logs, SSIDs, device names, user documents, or credentials. Use `pocketpc-recovery-check --json` for machine-readable output or `pocketpc-recovery-check --save` to save a mode-0600 report in the current user's home folder.

This is a diagnostic helper, not an automatic repair or recovery system. Recovery media, rollback, and installed-system repair are still future milestones.

## Optional QEMU checks

Routine OS commits build the ISO and validate its structure and critical runtime payload. They do not automatically start a virtual machine.

To run the optional BIOS and UEFI screenshot checks, manually dispatch the PocketPC OS ISO workflow and set qemu_smoke to true. This checks the development image in an emulator; it does not certify physical hardware.

For an interactive disposable VM after producing the ISO:

```bash
qemu-system-x86_64 -enable-kvm -m 4096 -smp 4 -machine q35 \
  -cdrom PocketPC-OS/dist/PocketPC-OS-dev-amd64.iso -boot d
```

Remove -enable-kvm on hosts without KVM. Use a disposable VM.

## Local inference and model policy

The live-image build compiles a CPU-only llama-server binary from a pinned llama.cpp commit. The GGUF weights are not part of the ISO. A user must explicitly confirm a download from the fixed local model catalogue. Downloads enforce per-model size limits, preserve 128 MiB of free space for system operation, validate the GGUF signature, verify SHA-256, and only then install the file.

Remote model providers are optional and use a fixed free-model/provider allowlist. Credentials are read from the root-owned mode-0600 /etc/pocketpc-ai/providers.env file. Local model failure does not silently fall back to a remote provider.

## Current scope

The live image includes an experimental Calamares disk-installer integration, but its install flow is not yet validated. A production-ready persistent-install workflow, recovery/rollback, OTA updates, Secure Boot support, physical-device certification, a general-purpose untrusted-code sandbox, and full video rendering remain incomplete. The AI Team is currently a sequential, text-only orchestrator; it cannot run shell commands or arbitrary processes.

GitHub Actions builds and structurally validates the ISO when PocketPC-OS changes on the PocketPC feature branch or in a pull request to main. QEMU boot/screenshot checks are manual and opt-in.
