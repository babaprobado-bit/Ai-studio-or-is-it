# PocketPC product decisions

PocketPC is the primary application. AI Studio is an embedded extension, not the main product shell.

## Product identity and home screen

- PocketPC is the main product. Its default home screen shows the connected computer's real desktop view and the AI chat beside it.
- AI Studio is a plugin/extension inside PocketPC. Its model picker, chat experience, Agent Orchestrator, Skills, coding and plugin tools are available through the embedded AI area. It does not replace the PocketPC home screen.
- Desktop layout: computer view is the dominant pane; AI chat is a persistent side pane. Keep pairing, connection status, refresh and permissions available without hiding the desktop.
- Android layout: show the computer view first and the chat directly below it on narrow screens; retain a reachable PocketPC navigation bar and avoid white surfaces.
- Dark visual system only. No white chat screen, white sidebar or light plugin dialogs.

## Core PocketPC capabilities

1. Computer screen view and secure Windows pairing, including QR and lobby-code connection.
2. Embedded AI Studio extension with chat and model selection.
3. Agent Orchestrator for task planning and specialist assignment.
4. ECC Skills with automatic selection plus manual pin/exclude.
5. Local Coder with local GGUF, Ollama and API routing.
6. Memory Center with per-project context and device storage.
7. AgentShield checks for prompts and agent-generated content.
8. Collaborative AI Team: coordinator, specialist agents, backup agents, shared task context and final synthesis.
9. MCP / Connector Center and Plugin Market.

## Optional extensions

- Social Media Studio and Automation Center remain optional downloads managed through Plugin Market.
- Optional extensions must not be presented as installed or active until their installation succeeds.

## Collaborative agent behavior

- Normal chat uses the AI Team by default when at least two model engines are configured and ready.
- The coordinator plans the task, assigns specialist work, receives their contributions and produces a consolidated answer. Specialists may work concurrently, share task context and hand off to backups on failure.
- Keep model-call budgets, provider status, AgentShield checks and user consent visible. A single configured model must not be described as a collaborating team.
- Users can disable collaborative mode to use one selected model.

## Computer-control safety

- Computer actions are proposals. AI agents do not execute computer actions directly.
- Each agent has a deny-by-default permission profile.
- Approval and Apply remain separate user actions. Preserve the audit trail and revocation controls.
- Do not expose unrestricted shell or PowerShell commands to the agent.

## Build and branch rules

- Windows EXE and Android APK must be built from the same shared application revision.
- Keep platform-specific capabilities behind their native bridges and test them separately.
- Keep this work on feature/pocketpc-hybrid-foundation; do not modify or merge into main.
