# PocketPC AI

PocketPC AI is a separate Android + Web + Windows product for controlling a Windows PC. The first code foundation is intentionally independent from AI Studio.

## Implemented foundation

- Responsive remote-session workspace with desktop navigation and a compact mobile layout.
- Windows-local Node.js service bound only to 127.0.0.1.
- HopToDesk MCP client adapter using the documented local discovery file, token-first WebSocket authentication, and JSON-RPC 2.0.
- Narrow allowlist for screen/window reads and basic mouse/keyboard actions.
- Clickable screen snapshot: coordinates map to the screenshot's native dimensions and create a reviewable mouse action.
- Permission broker: one outstanding write proposal at a time; actions require explicit approval, can be denied/cancelled, expire after two minutes, and execute only once.
- Provider catalogue for HopToDesk, RustDesk, MeshCentral, and Apache Guacamole.
- Automated Node.js checks and a local doctor command.

## Run locally

Requirements: Windows 10/11 and Node.js 22 or later.

1. Install and open HopToDesk on the Windows computer.
2. Open a terminal in this folder and run: npm install
3. If auto-discovery does not find HopToDesk's mcp.json, set HOPTODESK_MCP_CONFIG to its full path.
4. Check the installation and local MCP connection: npm run doctor
5. Start the local panel: npm start
6. Open http://127.0.0.1:8787 in a browser on that same Windows computer.
7. Press Connect and Refresh screen. Click the screen preview to create a mouse action, or use the keyboard controls. Each change requires approval.

Run the tests with npm test.

## Current limitations

- This is an early local-control foundation, not a finished remote-control product.
- The service deliberately listens on 127.0.0.1 only. An Android phone or another computer cannot connect over Wi-Fi yet.
- Android-native packaging, TLS device pairing, remote relay, live screen streaming, file transfer, clipboard permissions, and a complete AI task planner are not implemented.
- The HopToDesk adapter uses its local MCP interface on the same Windows computer. Remote dashboard MCP is not integrated.
- RustDesk, MeshCentral, and Guacamole are listed as engine options, not yet wired into PocketPC AI's session transport.
- UI files are hand-implemented in this branch. Figma access can be used once the Figma connection is authorized.

## Security rules

- No public network listener, unauthenticated remote endpoint, general-purpose shell tool, or hidden screen capture.
- Read-only screen/window calls are separate from write calls.
- Mouse and keyboard actions are restricted to an allowlist and require user approval before being sent.
- Only one action can be awaiting approval at a time. Approval expires after two minutes and can be executed only once.
- The local web panel rejects non-loopback requests and does not enable CORS.
- Keep HopToDesk discovery tokens on the Windows computer. Never paste them into the web page, source code, or GitHub.

See ARCHITECTURE.md and THIRD_PARTY_NOTICES.md for design and licensing boundaries.
