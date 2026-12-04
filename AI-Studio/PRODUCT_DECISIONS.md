# Product decisions (source of truth)

These decisions are product requirements. Do not merge the two products or redesign one as a skin of the other.

## Product boundary

- **AI Studio** is the main GPT-style application: a normal chat-first experience on mobile and a wide workspace on desktop.
- **PocketPC** is a separate computer-control product focused on pairing with and remotely viewing/controlling a computer. It has its own UI and connection flow.
- AI Studio may include its own computer-control panel and agents may request computer-control capabilities. This does not turn AI Studio into PocketPC. The products may communicate through an explicit integration, but their identity, primary UI, and purpose remain separate.

## Core AI Studio modules (installed by default)

1. Agent Orchestrator
2. ECC Skills
3. Local Coder
4. Memory Center
5. AgentShield
6. PocketPC integration entry / connection capability (not a PocketPC UI replacement)
7. MCP / Connector Center

## Optional modules (install through Plugin Market)

- Social Media Studio
- Automation Center

These optional modules must not be treated as default core modules. Plugin Market must own their installation, enable/disable, update, and uninstall lifecycle.

## Selected operating modes

- **Agent Orchestrator: B** — automatic task routing with per-run manual expert-role additions and exclusions; security review remains mandatory on security-sensitive tasks.
- **ECC Skills: B** — automatic Skill selection plus manual add/remove and pin/exclude controls.
- **Local Coder: B** — hybrid local + API engines; choose by task suitability, while allowing a manual engine override. API calls must retain the existing user-consent step.
- **AI Studio computer control: C** — both a dedicated control panel and agent-accessible capabilities.
- **Agent permissions: C** — per-agent capability profiles; sensitive actions require explicit approval and permissions can be revoked.
- **AI Team: C** — hybrid team: stable expert roles plus task-specific agents selected/created for the current task.

## UI constraints

- Desktop: ChatGPT-like chat and left navigation combined with a workspace-style project/tool area; use wide screens efficiently.
- Android: mobile-first chat and bottom navigation, with model and tool controls easy to reach.
- Dark theme only; do not introduce a white page background. Keep surfaces readable and accents restrained.

## Safety and control boundaries

- Agent-generated computer actions are suggestions, not direct execution. Per-agent permissions and the separate approval/apply flow remain mandatory.
- Do not expose shell or PowerShell as an unrestricted agent tool.
- Plugin packages are imported as reviewed, supported content; do not execute arbitrary scripts from downloaded archives.
