# PocketPC AI — Hybrid architecture

## Product goal

Android and Web clients control a user-authorized Windows Agent. AI Studio may later connect through a narrow, separately permissioned API. The two products keep separate code, credentials, data stores, and release workflows.

## Initial implementation

### Windows-local service
- Node.js service with a loopback-only HTTP listener.
- Reads HopToDesk's local MCP discovery file; validates that its WebSocket endpoint is loopback.
- Uses JSON-RPC 2.0 and the documented MCP protocol version.
- Exposes only screenshot, window-list, mouse, and keyboard tools.
- Does not expose a shell, arbitrary process execution, file-system browsing, or hidden capture.

### Web panel
- Responsive mobile-first layout.
- Connection state, screen preview, window list, action requests, and approval controls.
- Uses same-origin HTTP requests to the local service.
- Does not contain or receive the HopToDesk MCP token.

### Permission broker
- Read and write tools are classified separately.
- Write actions require a pending proposal, explicit approval, and a single-use execution.
- Proposals expire after two minutes.
- Tool names and arguments are allowlisted and validated on the service, not trusted from the browser.

## Provider strategy

| Provider | Strength adopted | Integration status |
|---|---|---|
| HopToDesk | Android/Windows/web coverage, direct remote desktop, local MCP tool interface | Local MCP adapter implemented |
| RustDesk | P2P and self-hostable relay/rendezvous design | Evaluation only |
| MeshCentral | Browser-first device management and fleet view | Evaluation only |
| Apache Guacamole | HTML5 browser gateway for RDP/VNC/SSH | Evaluation only |

No upstream implementation source is copied. See THIRD_PARTY_NOTICES.md before adding or packaging any component.

## Planned next stages

1. Android client and device identity.
2. TLS-protected remote transport with QR pairing, short-lived credentials, revocation, and replay protection.
3. Live screen streaming and touch/keyboard mapping.
4. Provider adapters for selected external engines.
5. File transfer and clipboard, each with independent permission scopes.
6. AI task planner that produces an action plan and pauses for approval before each change.
7. Optional AI Studio connector using a documented API and separate credentials.

## Non-negotiable security gates

- The current local service must not be exposed directly to a LAN or the public internet.
- Remote transport must use authenticated TLS and revocable device pairing before the service can bind beyond loopback.
- Disconnect must immediately stop input forwarding and screen streaming.
- Screen viewing, input control, clipboard, and file access remain separate permissions.
- No AI-generated command may bypass the human approval path.
- Audit records retain action metadata and outcomes, not passwords, tokens, or unnecessary screen contents.