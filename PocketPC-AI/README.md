# PocketPC AI

PocketPC AI is a separate product for controlling a Windows PC from Android or a web browser.

## Product targets

- **Clients:** Android app, responsive Web panel, Windows desktop Agent.
- **Control:** screen viewing, mouse/keyboard input, and user-selected file operations.
- **AI:** an optional task-planning agent that proposes steps and waits for approval before acting.
- **Foundation:** hybrid approach: evaluate mature open-source remote-desktop components and build the user experience, permissions, orchestration, and product-specific systems ourselves.
- **Device constraint:** the Windows Agent must stay lightweight on low-memory PCs. Heavy AI inference should not be required on the controlled PC.

## Planned MVP sequence

1. Windows Agent starts with a clear tray/status indicator and a safe, revocable pairing flow.
2. Android and Web clients can discover/pair with a PC and view its screen.
3. Add explicit mouse and keyboard control, with a visible session indicator and a one-tap disconnect.
4. Add separately permissioned file transfer and clipboard features.
5. Add the AI task planner. The agent explains the proposed action sequence and asks before any action that changes the PC.
6. Add secure internet relay and multi-device management after LAN testing.

## Non-goals for the first MVP

- No hidden or unattended remote control.
- No silent file access, command execution, or background capture.
- No AI action that bypasses the user's approval.
- No assumption that an open-source component can be redistributed without checking its license and obligations.

## Project status

Planning only. No Windows Agent, Android client, Web panel, relay service, or AI action executor is claimed to be implemented by this document.
