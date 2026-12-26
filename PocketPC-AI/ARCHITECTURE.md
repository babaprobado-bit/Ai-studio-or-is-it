# PocketPC AI — Hybrid architecture

## Product goal

Android and Web clients control a user-authorized Windows Agent. AI Studio may later connect through a narrow, separately permissioned API. The two products keep separate code, credentials, data stores, and release workflows.

## Implemented foundation

### Windows-local control service
- Node.js service with loopback-only HTTP as the default mode.
- Explicit LAN mode starts an HTTPS listener on the local network only when the user runs the Windows certificate setup script and starts the service with the LAN command.
- Provides Windows Skydive and HopToDesk MCP adapters behind one PocketPC control interface.
- Windows Skydive is packaged as a pinned v0.2.3 MIT-licensed executable. PocketPC reads its local discovery YAML and bearer token, validates the endpoint as loopback HTTP, and uses JSON-RPC 2.0.
- Maps Skydive screenshot, AX app listing/tree observation/control search, and narrowly scoped window activation/control clicks into PocketPC's allowlist, alongside mouse and keyboard input. DOM/browser extension, clipboard, arbitrary AX action batches, process launch and shell tools are not exposed.
- Skydive's screenshot-before-input and foreground-window checks remain active. PocketPC's own lease and action validation are applied before each autonomous input.
- The launcher starts only the fixed, bundled Windows Skydive executable from the Windows-local panel.

### LAN pairing and identity
- PowerShell creates a local TLS certificate and exports it into the ignored .local folder.
- The Android client pins the exact SHA-256 certificate fingerprint before sending any pairing request.
- A six-digit, one-time code expires after five minutes, has a strict attempt limit, and is consumed after successful pairing.
- Each paired device receives a cryptographically random bearer token. The Windows service stores only a SHA-256 token hash.
- Pairing records live in the local .local directory. A paired device can revoke its own token.
- The LAN listener accepts only RFC1918 IPv4 clients and known local host addresses. It is disabled by default.

### Android client
- Native Android app for pairing, reconnecting, screen snapshots, and basic touch/text input.
- Uses a custom TLS certificate pin instead of accepting arbitrary self-signed certificates.
- Stores the device token encrypted with an Android Keystore AES-GCM key.
- Maps a touch on the screen preview to the native screenshot coordinates.
- With live control off, mouse and keyboard changes create an approval proposal and require a separate execute action. Direct input requires the user to start a lease, which expires and is action-limited.

### WebRTC live display
- Windows-local browser starts display capture only after a direct user click and a fresh browser screen/window chooser.
- A single-use, 30-second ticket binds each host/viewer signaling socket to one paired device ID.
- WebSocket signaling is size-limited, rate-limited, role-checked, and relays only offer/answer/ICE-candidate/stop messages.
- Video travels peer-to-peer over local Wi-Fi. No STUN/TURN service, public relay, or cross-network route is enabled in this stage.
- Android renders video through the system WebView WebRTC engine; existing TLS-pinned OkHttp carries signaling.

### Windows desktop companion
- Native .NET WPF application embeds the existing web panel with Microsoft Edge WebView2; the web UI is reused rather than forked.
- The desktop process starts and owns a bundled Node.js child process, waits for its health endpoint, and terminates it when the app closes.
- Node.js, TLS certificates, pairing hashes and other private state live under the current user's LocalAppData folder, not in the installation directory.
- Default startup is loopback-only. Enabling phone access requires explicit confirmation, creates the TLS certificate, and restarts the HTTPS LAN endpoint.
- In LAN mode, the HTTPS Android endpoint uses the configured LAN port; a second HTTP panel port is bound strictly to 127.0.0.1 so the desktop app keeps working without accepting LAN HTTP traffic.
- WebView2 navigation is restricted to the local loopback panel. Pop-ups and developer tools are disabled.
- A dedicated screen-capture confirmation is shown before WebView2 proceeds to its Windows display/window picker.

### Web panel
- Responsive mobile-first panel for local Windows use.
- Connection state, screen preview, action requests, and approval controls.
- Uses same-origin requests to the local service.
- Does not contain or receive the HopToDesk MCP token or Android device token.

### Permission broker
- Read and write tools are classified separately.
- Write actions require a pending proposal, explicit approval, and a single-use execution.
- Proposals expire after two minutes and only one write proposal may be active at a time.
- Tool names and arguments are allowlisted and validated on the service, not trusted from the client.

## Provider strategy

| Provider | Strength adopted | Integration status |
|---|---|---|
| Windows Skydive | Windows Accessibility (AX), named control lookup/activation/click, screen capture, mouse and keyboard with focus guards | Bundled v0.2.3 local HTTP MCP adapter; AX writes and live input use PocketPC's expiring lease |
| HopToDesk | Android/Windows/web coverage, direct remote desktop, local MCP tool interface | Optional local MCP adapter retained |
| RustDesk | P2P and self-hostable relay/rendezvous design | Evaluation only |
| MeshCentral | Browser-first device management and fleet view | Evaluation only |
| Apache Guacamole | HTML5 browser gateway for RDP/VNC/SSH | Evaluation only |

No upstream implementation source is copied. The standalone Skydive executable is bundled with its MIT license text. See THIRD_PARTY_NOTICES.md before adding or packaging any component.

## Remaining stages

1. Real Windows + Android LAN smoke test with a trusted local network.
2. Portable Windows desktop shell packaging, signing and MSI installer.
3. Cross-network WebRTC with a reviewed TURN relay, reconnection, and bandwidth adaptation.
4. QR pairing and device-management screen with revoke controls.
5. Provider adapters for selected external engines.
6. File transfer and clipboard, each with independent permission scopes.
7. AI task planner that generates bounded GUI actions inside a user-started, expiring live-control lease, with AgentShield enforcing the allowlist and action budget.
8. Optional AI Studio connector using a documented API and separate credentials.

## Non-negotiable security gates

- The default local service must remain loopback-only.
- LAN mode must use authenticated TLS with certificate pinning and revocable device pairing.
- Internet/public relay must not be enabled until authenticated transport, device identity, rate limits, replay protection, and server-side authorization have been reviewed.
- WebRTC signaling tickets must be single-use, short-lived, bound to a paired device, and invalidated on revoke or disconnect.
- Disconnect must immediately stop input forwarding and screen streaming.
- Screen viewing, input control, clipboard, and file access remain separate permissions.
- Direct GUI input is available only within an explicit, expiring, action-limited user-started lease. No shell or arbitrary process execution is exposed to the agent.
- Audit records retain action metadata and outcomes, not passwords, tokens, or unnecessary screen contents.
