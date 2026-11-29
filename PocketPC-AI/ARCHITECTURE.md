# PocketPC AI — Architecture and safety boundaries

## Components

### Windows Agent
- Small, user-visible background application with tray icon and clear connected/disconnected state.
- Responsible for screen capture, input forwarding, and separately permissioned local capabilities.
- Uses a low-resource design: bounded frame rate/resolution, adaptive quality, idle throttling, cancellation, and explicit cleanup.
- Does not host a large language model or expose a general-purpose command shell in the MVP.

### Android client
- Device pairing, PC list, remote screen, touch-to-pointer mapping, keyboard entry, and session controls.
- Local storage for device identity and revocable session metadata.
- Clear disconnect and permission indicators.

### Web client
- Responsive browser interface with the same project/device/session model as Android.
- Browser permission limits are respected; no assumption of unrestricted local PC access.

### Connection service
- LAN-first discovery and connection.
- Internet relay can be added later for networks where direct connections are unavailable.
- Device identity, short-lived pairing, encrypted transport, rate limits, replay protection, and session revocation are required design gates.
- Do not expose an unauthenticated listening endpoint to the public internet.

### AI Agent Orchestrator
- Receives a user task, prepares a proposed plan, and identifies required capabilities.
- A permission broker maps actions to narrow scopes such as screen view, mouse/keyboard, clipboard, or selected file access.
- Any change-making action is shown to the user and requires explicit approval.
- Destructive, account/security-sensitive, or broad system changes are outside the MVP.
- Audit records should contain action metadata and outcomes, not passwords, access tokens, or unnecessary screen contents.

## Suggested implementation boundaries

- Android: Kotlin/Compose or the existing Android client stack selected during implementation.
- Web: a separate responsive client using a shared typed API contract.
- Windows: a lightweight native Agent with the smallest viable permission surface.
- Real-time display/input: evaluate maintained, license-compatible remote-desktop foundations; compare latency, Android/Web support, encryption, relay options, and resource use before selecting one.
- Backend: identity, pairing, device registry, relay coordination, revocation, and audit metadata.
- AI integration: consume AI Studio through an explicit connector/API. Do not import AI Studio internals or share credentials between products.

## Acceptance gates

- Pairing can be revoked from either side.
- A session shows which PC is connected and when it is active.
- Screen view and control permissions can be independently disabled.
- AI cannot execute a change without a visible approval decision.
- Disconnect immediately stops input forwarding and screen streaming.
- Low-memory Windows machines remain responsive under adaptive quality settings.
- Security and license reviews pass before public distribution.

## Status

Architecture proposal only. These are requirements and evaluation criteria, not implemented features.
