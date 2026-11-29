# PocketPC AI

PocketPC AI is a separate Android + Web + Windows product for controlling a Windows PC. The first code foundation is intentionally independent from AI Studio.

## What is now in the repository

- A responsive web control panel.
- A Windows-local Node.js service bound only to 127.0.0.1.
- A HopToDesk MCP client adapter that reads its local mcp.json discovery file and uses the authenticated WebSocket JSON-RPC interface.
- A narrow allowlist for screen/window reads and basic mouse/keyboard actions.
- A permission broker: every write action must be proposed, explicitly approved, and executed once.
- A provider catalogue for HopToDesk, RustDesk, MeshCentral, and Apache Guacamole.
- Tests for permission gating and request validation.

## Run locally

Requirements: Windows 10/11 and Node.js 22 or later.

1. Install and open HopToDesk on the Windows computer.
2. Open a terminal in this folder and run:

   npm install

3. If the automatic discovery path does not find HopToDesk's mcp.json, set HOPTODESK_MCP_CONFIG to the full path of that file.
4. Start the local panel:

   npm start

5. Open http://127.0.0.1:8787 in the browser on that same Windows computer.
6. Press Connect, then use the screen/window read controls. Mouse and keyboard changes must be separately approved.

Run the local tests with npm test.

## Current limitations

- This is the first integration foundation, not a finished remote-control product.
- The service deliberately listens on 127.0.0.1 only. A phone or another computer cannot connect to it over Wi-Fi yet.
- Android-native packaging, TLS device pairing, remote relay, live WebRTC/video streaming, file transfer, clipboard permissions, and a full AI task planner are not implemented yet.
- The HopToDesk adapter uses the local MCP interface on the same Windows computer. Remote dashboard MCP and API-key storage are not implemented.
- RustDesk, MeshCentral, and Guacamole are listed as engine options, not yet wired into PocketPC AI's session transport.

## Security rules

- No public network listener, unauthenticated remote endpoint, general-purpose shell tool, or background screen capture.
- Read-only screen/window calls are separate from write calls.
- Mouse and keyboard actions are restricted to an allowlist and require user approval before they are sent.
- Approval records expire after two minutes and can be consumed only once.
- The local web panel rejects non-loopback requests and does not enable CORS.
- Keep HopToDesk credentials and discovery tokens on the Windows computer. Never paste them into the web page, source code, or GitHub.

See ARCHITECTURE.md and THIRD_PARTY_NOTICES.md for design and licensing boundaries.