# AI-Based Operating System — Architecture and implementation status

**Status:** Partially implemented development baseline. The Debian 13 live-image builder, AI OS desktop shell, loopback AI Kernel, Model Router, GGUF Model Manager, AgentShield approval broker, sequential text-only AI Team orchestrator, read-only MCP bridge, and Windows companion client are present on the feature branch. The ISO build pipeline performs static checks and payload/boot-record validation; QEMU boot checks are manual and opt-in. No physical-hardware certification is claimed.
**Target branch:** `feature/pocketpc-hybrid-foundation`
**Product direction:** The primary product is an AI-native desktop operating system distributed as a bootable x86_64 ISO. AI Studio, computer control, AgentShield, and the AI Kernel are current system capabilities. Social Media Studio is deferred and is not part of the active OS milestone.

## 1. Product definition

The AI OS is a bootable desktop operating system whose main interface is an AI workspace. It is not simply AI Studio in full-screen mode, and it is not a Windows EXE pretending to be an operating system.

The primary delivery target is a bootable x86_64 ISO. The disk installer and persistent installed-system workflow must be validated in disposable virtual machines before the OS is treated as install-ready.

The AI OS is the product. Companion clients and previously separate codebases are integration sources only; they do not replace the bootable operating system.

## 2. Reference projects and what to learn

### rwrife/aios — AI-first desktop and boot flow

Useful ideas:
- A bootable Linux live image with a native desktop shell.
- Conversation as the starting point for opening tools and apps.
- Local inference with configurable remote model providers.
- A desktop shell separated from per-chat workers and a structured tool host.
- Skills, browser tools, approved MCP servers, voice, and on-demand applications.

Limitations documented by the project: development preview, x86_64 build target, QEMU boot documented, physical hardware not certified, Secure Boot unsupported.

Repository: https://github.com/rwrife/aios

### agiresearch/AIOS — agent kernel and resource managers

Useful ideas:
- A separate AI kernel and SDK boundary.
- Explicit LLM, context, memory, storage, tool, and agent-scheduling managers.
- Structured tool/system calls instead of treating agents as ordinary chat messages.
- For computer-use tasks, isolation behind a virtual-machine controller and MCP server.

Repository: https://github.com/agiresearch/AIOS
Related SDK: https://github.com/agiresearch/Cerebrum

### BuckyOS — system services, multi-device model, and lifecycle

Useful ideas:
- Layered architecture: protocol, kernel, shared services, and applications.
- Persistent agent sessions that can pause, resume, and delegate work.
- One AI compute service for model/provider routing and usage policy.
- Task management, human approval, app packaging, identity, permissions, and device coordination.

Repository: https://github.com/buckyos/buckyos

## 3. AI OS architecture

Implement original operating-system code behind stable interfaces. Do not create a direct code mash-up of the three repositories.

### Layer A — Linux base and boot

Initial recommendation: evaluate a Debian-based x86_64 image for desktop hardware and driver coverage; keep Alpine as a lightweight alternative. This is an engineering recommendation, not permission to copy source from any reference project.

Responsibilities:
- Kernel, firmware, graphics, audio, Wi-Fi, Bluetooth, storage, power, and boot configuration.
- Optional Live-session persistence through a separately prepared data volume; this does not replace a disk installer.
- Recovery image and rollback strategy before public installation.
- Hardware detection and a fallback desktop when AI services are unavailable.

### Layer B — AI OS desktop shell

A native shell owns the desktop and launches first-party apps. AI Workspace is the home surface; normal settings and accessibility controls remain available.

Built-in surfaces:
- AI Home and conversational launcher.
- Desktop workspace and app windows.
- File browser and search.
- Model/provider center.
- Agent and task center.
- Network, audio, display, power, and system settings.
- Notifications, update/recovery, and device management.

The current AI Studio web UI can be hosted as a first-party workspace during migration. It must not become the OS boot layer or own system permissions.

### Layer C — AI system kernel

A provider-neutral loopback service exposes typed capabilities to first-party apps and agents. The current implementation includes a local CPU-only llama.cpp server, fixed free-provider adapters, capability-aware provider selection, persisted tasks/memory/agent runs, AgentShield approval records, and a read-only MCP endpoint.

Implemented now:
- **Model Router:** local GGUF models and a fixed free-provider pool; remote/provider failover is disabled by default.
- **Context Manager:** bounded context assembly and per-task isolation.
- **Memory Manager:** user-consented durable memory, bounded retrieval, and secret-pattern rejection.
- **Agent Orchestrator:** sequential text-only specialist stages, run persistence, cancellation, and selected-stage retry.
- **Tool Registry / MCP:** typed, read-only allowlisted observations; no arbitrary shell or process tool.
- **Task Manager:** persisted task status/progress, restart recovery, and queued-task cancellation.
- **AgentShield / Approval Manager:** separate propose, approve, and apply operations; the current write allowlist is deliberately narrow.
- **GGUF Model Manager:** fixed model catalogue, explicit download confirmation, pinned URLs/hashes, per-model size ceilings, and free-space reservation.

Not implemented yet: a general-purpose concurrent agent scheduler, broad app package manager, VM-backed untrusted-code sandbox, and full app install/update/disable/remove lifecycle.

UI code must not directly gain privileged OS access.

### Layer D — Agent runtime and sandbox

Agents run as isolated tasks with explicit capabilities, not as unrestricted desktop users.

Rules:
- No unrestricted shell or PowerShell access for agents.
- No arbitrary process launch, silent file browsing, hidden capture, or unrestricted network access.
- Use typed tools and narrowly scoped permissions.
- Run untrusted code in a disposable VM or stronger sandbox.
- Persist task state before side-effecting operations; recover without blindly replaying them.
- Require user approval before a separate, single-use apply step for write actions.

### Layer E — Built-in AI OS applications

These are built-in system applications, not optional downloads:
- **AI Studio:** chat, models, tools, files, coding, and workspace.
- **Agent Orchestrator / AI Team:** specialist agents, role assignment, backup assignment, and routing.
- **AgentShield:** policy checks, approval broker, audit history, and revoke controls.
- **Computer Control:** local desktop control and optional paired-PC remote control.
- **Social Media Studio:** deferred; keep its source isolated and do not make it a dependency of the current OS milestone.
- **Memory Center:** user/project memory and data controls.
- **MCP / Connector Center:** explicitly approved external tool connections.
- **Local Coder:** local coding workspace and model integration.

### Layer F — Device and network services

Keep the existing PocketPC-AI security design as the baseline for remote Windows control:
- LAN access remains opt-in.
- TLS certificate pinning and one-time pairing.
- Per-device identity and revocation.
- Separate view and input permissions.
- Separate propose, approve, and apply operations.
- No public relay until identity, transport, replay, and authorization have been reviewed.

The local OS control bridge and remote Windows bridge must be separate adapters behind one permission broker.

## 4. Existing repository integration

Current branch structure:
- `AI-Studio/`: existing AI Studio application and modules.
- `PocketPC-AI/`: Android + web + Windows control foundation, including pairing, streaming, and the approval broker.

Migration rules:
- Do not delete or merge the current folders prematurely.
- Bring capabilities into the AI OS through stable local APIs.
- Keep credentials, storage, signing keys, and process boundaries isolated.
- Continue using the Windows and Android clients as companion products.
- Add the ISO as a new build target under `PocketPC-OS/`.

## 5. Proposed milestones

### P0 — Repository and build foundation
- Add OS build directory and reproducible build scripts.
- Define hardware support and minimum resources.
- Pin dependencies and record third-party licenses.
- Create QEMU smoke-test workflow.

### P1 — Bootable prototype
- [x] Add reproducible x86_64 Debian live-image build and BIOS/UEFI packaging scripts.
- [x] Add an AI OS desktop shell and systemd AI Kernel service to the image definition.
- [x] Add static ISO boot-record and SquashFS payload validation.
- [ ] Produce and retain a successful ISO artifact from the current feature branch.
- [ ] Run optional QEMU BIOS/UEFI screenshot checks.
- [ ] Test display, keyboard, mouse, audio, networking, reboot, and shutdown in a disposable VM.
- Do not claim physical-device compatibility yet.

### P2 — Persistent installation
- [x] Add USB-free internal-disk ISO boot through an existing GRUB2 menu (Live boot only; no disk installer or partition changes).
- [x] Add opt-in Live persistence entries for BIOS and UEFI, without automatic disk changes.
- [x] Add read-only hardware/storage preflight with conservative manual-review hints; it does not partition or install.
- [x] Integrate Calamares and Debian Live installer support, with AI OS branding, explicit pre-install confirmation, and no preselected partitioning action.
- [x] Add read-only Windows UEFI/ESP/Secure Boot/BitLocker preflight; no BCD, ESP, or firmware changes.
- [x] Add a reversible Windows-native UEFI entry that starts the ISO from an internal NTFS volume. It appends a separate firmware entry, keeps Windows Boot Manager unchanged/default, requires typed install/remove confirmation, and refuses unsupported Secure Boot or BitLocker states.
- Validate disk layout, user creation, installed-system persistence, recovery, and update/rollback in disposable virtual machines.
- [x] Add a Windows-native UEFI boot path for Windows-only UEFI systems that do not already have GRUB2. This boots the Live ISO only; it is not the disk installer.
- Validate BIOS and UEFI installation in disposable virtual disks.
- Test real hardware before publishing a supported-device list.

### P3 — AI desktop
- Launch AI Home automatically.
- Connect current AI Studio through a local API.
- Add model management, local inference, provider routing, skills, and MCP tools.
- Include removable storage integration with UDisks2/GVfs and common FAT, exFAT, and NTFS filesystem support.

### P4 — Agent kernel and safety
- Add task/session persistence, scheduler, scoped tool registry, sandbox, and audit history.
- Integrate AgentShield's propose → approve → apply workflow.
- Test that agents cannot call arbitrary shell/process APIs.

### P5 — First-party apps
- Integrate Social Media Studio, Local Coder, Memory Center, AI Team, and connector management.
- Add app packaging, updates, permissions, and uninstall.

### P6 — Companion/device integration
- Connect Android and Windows companions to the OS permission broker.
- Add QR pairing and device management.
- Test network loss, token revocation, session expiry, and stream shutdown.

## 6. Licensing and reuse gate

Do not copy source files from a reference project until its applicable license and distribution obligations are confirmed.

- The current rwrife/aios root listing does not show a LICENSE file. Treat its code as unavailable for reuse unless the author supplies an explicit license or permission.
- The agiresearch/AIOS LICENSE path was checked and is empty. Treat its code as unavailable for reuse until maintainers confirm the license.
- BuckyOS contains an AGPL-3.0 LICENSE. Any code reuse or derivative distribution needs an AGPL compliance review; do not silently combine it with proprietary components.

We can independently implement comparable architecture and workflows, and use separately licensed dependencies after reviewing each dependency's own license. This is an engineering note, not legal advice.

## 7. First-milestone acceptance criteria

The first OS milestone is complete only when:
- A generated ISO boots in QEMU from a clean build.
- The AI OS desktop appears without starting the existing Windows service.
- Keyboard, mouse, display, audio, network, reboot, and shutdown are tested.
- Logs identify failures and boot has a recovery path.
- No API keys or private credentials are embedded in the image.
- The result is labelled a development prototype, not a hardware-certified release.
