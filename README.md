# AI OS

**AI OS** is an experimental, bootable x86_64 desktop operating system built on Debian 13 (Trixie). Its goal is to make an AI workspace, AI Team and system-level AI services part of the operating system itself, rather than shipping another Android APK or a standalone chat page.

## What is included

- **AI OS desktop:** a dark graphical desktop based on Xorg, LightDM and Openbox.
- **AI Workspace:** the operating system's built-in AI work area, connected to the local AI Kernel.
- **AI Kernel:** local API, model router, GGUF model manager and CPU-based llama.cpp runtime.
- **AI Team:** sequential text-only agent orchestration.
- **AgentShield:** policy and approval broker for agent actions.
- **Local memory and task stores**, plus a read-only MCP bridge.
- **Everyday desktop applications:** browser, file manager, text/code editors, archive manager, office suite, PDF/image viewers, media player, calculator, network and Bluetooth tools, system diagnostics and graphical Task Manager.
- **USB-free live boot paths:** existing GRUB2 on Linux, and a guarded Windows UEFI preview path.
- **Experimental Calamares installer:** manual disk selection; destructive installation has not been validated yet.

Model weights are not bundled in the ISO. The local runtime is CPU-only in this build. Optional model downloads use an allowlist and checksum verification. Remote providers are optional and configured separately.

## Security boundaries

AI Kernel services bind to loopback only. AI agents are not given arbitrary shell, PowerShell or process-execution tools. The MCP bridge is read-only. The computer-control companion is still experimental and uses a separate proposal and approval flow; live screen-vision control is not implemented. Do not treat the current build as a certified or production-safe computer-control system.

## Current status

This is a development preview, not a release-ready operating system. The ISO build and structural validation run in GitHub Actions. BIOS/UEFI QEMU boot tests are optional and are not enabled in the default CI run. Physical-hardware boot and disk installation have not been certified.

The Social Media Studio module is deferred and is not part of the active release milestone.

## Build and boot documentation

See [PocketPC-OS/README.md](PocketPC-OS/README.md) for dependencies, build commands, ISO validation and USB-free boot instructions. The `PocketPC-OS/` directory is a retained internal source path; the product being developed is **AI OS**.

GitHub Actions builds the `AI-OS-dev-amd64.iso` artifact from the `feature/pocketpc-hybrid-foundation` branch when OS configuration, scripts, tests or the workflow change.
