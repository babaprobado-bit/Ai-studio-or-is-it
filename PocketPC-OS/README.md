# PocketPC OS

**Milestone:** first bootable x86_64 live-image foundation. This is a development preview, not a persistent installer or hardware-certified release.

## Base and desktop
- Debian 13 Trixie stable.
- Xorg, LightDM, Openbox, NetworkManager.
- PocketPC dark desktop shell launched automatically in the live session.
- File manager, terminal, and network settings for the human desktop user.
- AI Studio, Social Media Studio, AI Core, and AgentShield are marked as pending until their runtime packages are included.

The existing `AI-Studio/` and `PocketPC-AI/` folders remain separate. This is a new OS build target.

## Build (Debian/Ubuntu host)

```bash
sudo apt-get update
sudo apt-get install -y live-build debootstrap squashfs-tools xorriso \
  grub-pc-bin grub-efi-amd64-bin mtools dosfstools syslinux-common syslinux-utils isolinux
cd PocketPC-OS
sudo bash ./scripts/build-iso.sh
```

Output: `dist/PocketPC-OS-dev-amd64.iso` and its `.sha256` checksum.

Clean rebuild: `sudo env CLEAN_BUILD=1 bash ./scripts/build-iso.sh`

Validate: `sudo bash ./scripts/validate-iso.sh dist/PocketPC-OS-dev-amd64.iso`

QEMU graphical boot smoke test (requires `qemu-system-x86`):

```bash
sudo apt-get install -y qemu-system-x86
sudo bash ./scripts/qemu-smoke-test.sh dist/PocketPC-OS-dev-amd64.iso
```

The automated smoke test boots with QEMU's TCG emulator and waits for LightDM's graphical display-manager startup message on the serial console. It verifies the boot and display-manager stage, not visual rendering or interaction; those still require a screenshot/manual VM test.

For an interactive VM:

```bash
qemu-system-x86_64 -enable-kvm -m 4096 -smp 4 -machine q35 \
  -cdrom dist/PocketPC-OS-dev-amd64.iso -boot d
```

Remove `-enable-kvm` on hosts without KVM. Use a disposable VM.

## Current scope
This image establishes a Debian live desktop and PocketPC shell. It does not yet ship a disk installer, recovery/rollback, OTA updates, local inference, packaged AI Studio/Social Studio, agent scheduler, or AgentShield runtime. The UI reports these integrations as pending rather than simulating success.

GitHub Actions builds, inspects, smoke-tests, and uploads the ISO when this directory changes on the PocketPC feature branch or in a PR to main.
