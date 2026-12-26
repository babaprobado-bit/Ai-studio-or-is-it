# PocketPC AI

PocketPC AI is a separate Android + Web + Windows product for controlling a Windows PC.

## Current foundation

- Responsive remote-session web interface.
- Windows-local Node.js service, loopback-only by default.
- Windows Skydive v0.2.3 MCP adapter (bundled MIT-licensed Windows executable) plus the existing HopToDesk adapter.
- Narrow Windows AX, screenshot, window, mouse and keyboard tool allowlist.
- Review/approval flow when live control is off, plus an explicit time-limited live-control lease when the user starts direct input.
- Write-action approvals are bound to the device that requested them; the Windows local user retains administrative approval access.
- Opt-in HTTPS LAN mode with a generated local TLS certificate.
- One-time pairing code, per-device random bearer tokens, hashed token storage, rate limiting, self-revocation, and Windows-local device revocation.
- Native Android client with certificate fingerprint pinning and encrypted local session storage.
- Android screen snapshots and optional visible live preview with tap, double-tap, right-click, and real drag gestures.
- A WebRTC low-latency video receiver rendered by Android System WebView, with touch-to-move/click gestures and the existing approval-before-execution flow.
- Windows-local screen sharing starts only after a user click and a fresh browser screen/window consent prompt.
- Direct same-Wi-Fi media; short-lived one-time signaling tickets are relayed through the TLS-pinned Windows service.
- GitHub Actions checks for Node.js security tests and Android debug APK build.

## Windows desktop application

A native WPF desktop shell is in the windows/PocketPCAI.Windows project. It embeds the existing control panel with Microsoft Edge WebView2, starts the bundled Node.js service, and offers explicit Enable phone access / Disable phone access controls. The Windows desktop panel stays on a loopback-only port while Android uses the separate HTTPS LAN endpoint. The Windows CI job publishes a portable Windows x64 ZIP containing the app, Node runtime and backend files. The first package is portable rather than an MSI installer. Microsoft Edge WebView2 Evergreen Runtime is required.

See windows/README.md for the desktop package layout and first-run flow.


## Windows Skydive control engine

1. In the PocketPC Windows panel, choose **Windows Skydive** and click **Open Skydive**.
2. In Skydive, set **Settings → Network → Listen on → This PC only (127.0.0.1)**, then click **Start server**.
3. Return to PocketPC and click **Connect**. PocketPC reads Skydive's local windows_gui.yaml and bearer-token files from %LOCALAPPDATA%\GUI-Owl-MCP.
4. Refresh the desktop screenshot. Skydive requires a current screenshot before it accepts mouse or keyboard input.
5. Use **Start live control** for a time-limited direct-input session, or leave it off to keep the normal per-action review flow. Stop the live session when finished; Skydive's own Escape/Stop control remains available.

PocketPC refuses non-loopback Skydive URLs because Skydive's MCP listener uses plain HTTP. The bearer token is sent only to the same Windows PC. PocketPC exposes AX window-tree observation, role/name lookup, and bounded window activation/control clicks. Arbitrary AX action batches, Skydive's browser DOM and clipboard tools remain unavailable.

AI Studio can request AX tree and role/name observations before choosing a GUI action. AX text is filtered for common English and Turkish credential labels, then screened by AgentShield before it enters the next model prompt. Blocked AX evidence is discarded. Window/control references are cleared when the task changes, after 15 seconds, or after a write action; Skydive Live refreshes its window list before every automation step. Only bounded window activation and control clicks can be proposed as AX writes, and they remain subject to PocketPC's permission broker and live-control lease.

## Windows setup

Requirements: Windows 10/11, Node.js 22+, and PowerShell. The PocketPC Windows package includes Windows Skydive v0.2.3.

1. Open PowerShell in this folder.
2. Run the certificate setup once: powershell -ExecutionPolicy Bypass -File .\tools\setup-lan.ps1
3. Open a terminal in this folder and install dependencies: npm install
4. Start the explicitly enabled HTTPS LAN service: npm run start:lan
5. The terminal prints the Windows PC address, the TLS SHA-256 fingerprint, and a one-time pairing code. The Windows-local web panel also displays the current code and paired-device list. Keep the pairing code private. It expires after five minutes and works once; refresh the Paired devices panel to generate another code if needed.
6. Allow PocketPC AI through Windows Firewall only on Private networks if Windows asks.
7. On the phone, install the Android debug APK from the latest successful PocketPC AI checks workflow artifact. Enter the HTTPS address, the exact fingerprint, and the one-time code.

The certificate, passphrase, and paired-device hashes are saved under .local/. This folder is ignored by Git and must never be shared or committed.

## Android build

The source project is in android/. GitHub Actions builds a debug APK and stores it as an artifact for 14 days. The app requires HTTPS and an exact SHA-256 certificate fingerprint before it will send a pairing code or access token.

## Local web panel

Run npm start and open http://127.0.0.1:8787 on the Windows computer. This is the default loopback-only mode.

## Security boundaries

- LAN mode is opt-in. The default server still binds only to 127.0.0.1.
- LAN mode uses TLS 1.2 or newer and rejects non-private source addresses and unknown Host values.
- Pairing codes are one-time, expire after five minutes, and are rate limited.
- Android receives a random device token. The server stores only a SHA-256 hash of that token.
- The Android client pins the certificate fingerprint supplied out-of-band. A changed certificate requires a new verified fingerprint.
- Paired-device inventory and remote-device revocation are available only from the Windows-local web panel.
- Remote API routes require a paired device token. The pairing endpoint is the only unauthenticated write endpoint.
- Each paired device can approve only its own pending actions. The Windows local user can administer all device actions.
- The Windows-local web panel displays the pairing code, paired-device list, and a revoke control. Remote network clients cannot read this management information.
- With live control off, mouse and keyboard writes keep the approval/review flow. Live control is separately started by the user, has an expiring lease and action cap, and can be stopped at any time.
- Snapshot preview is user-started, bounded to approximately one frame per second, and stops when the app leaves the foreground.
- WebRTC screen sharing is user-started, requires a browser consent picker for every capture, and stops when either side disconnects or revokes access.
- No remote shell, silent file browsing, clipboard access, public relay, or background capture is included.
- Revoke the phone's access from the Android app using Disconnect & revoke, or from the Windows-local web panel under Paired devices.

## Current limitations

- This version uses LAN Wi-Fi only. Internet relay and access across different networks are not implemented.
- Windows Skydive must be open with its local MCP server started before PocketPC can connect. HopToDesk remains an optional alternate engine.
- WebRTC provides a direct low-latency video path over the same Wi-Fi network when direct ICE connectivity is available. It does not use a STUN/TURN relay or support cross-network internet access yet.
- The Web panel is intended for the Windows loopback UI. The native Android app is the supported paired remote client.
- The Android package has passed a CI debug build but still needs a real-device smoke test on the target Windows/Android network.

See ARCHITECTURE.md and THIRD_PARTY_NOTICES.md for design and licensing boundaries.
