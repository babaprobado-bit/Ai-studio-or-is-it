# AI Studio product decisions

These decisions are the product baseline for the current AI Studio project. Keep AI Studio and PocketPC as separate products in all future design, implementation, packaging, and documentation work.

## Product boundary: AI Studio vs PocketPC

### AI Studio

AI Studio is the primary AI workspace and must feel like a normal GPT application first, not like a remote-desktop product.

- Android uses a mobile-first chat experience with a mobile navigation bar and quick access to model and tool menus.
- Desktop uses a ChatGPT-style chat layout combined with a workspace layout, making efficient use of wide screens.
- The UI uses a dark theme. Do not use a white page/background. Use readable text, modern dark surfaces, and balanced accent colors.
- AI Studio may provide its own computer-control panel, and its agents may use approved computer-control capabilities under user-defined permissions.
- The AI Studio chat screen must not be replaced by, or visually dominated by, a live PocketPC desktop screen.

### PocketPC

PocketPC is a separate product focused on controlling a computer from a phone.

- Its primary purpose is remote computer viewing and control.
- Pairing uses QR and/or a join code.
- It has its own user experience and computer-control interface.
- It may integrate or communicate with AI Studio where useful, but it is not an AI Studio continuation, a mode of the AI Studio chat screen, or the main identity of the AI Studio APK.

**Non-negotiable rule:** Never merge the product identities or navigation concepts of AI Studio and PocketPC. Shared integration does not mean shared product identity. Do not package the PocketPC interface as the default AI Studio experience.

## AI Studio core modules

The following capabilities belong in the AI Studio core application:

1. Agent Orchestrator
2. ECC Skills
3. Local Coder
4. Memory Center
5. AgentShield
6. MCP / Connector Center

PocketPC remains a separate product, with an integration point where appropriate.

## Plugin Market

These are optional installable plugins, not mandatory core screens or bundled default modules:

- Social Media Studio
- Automation Center

Users discover, install, configure, and manage these through Plugin Market.

## Agent and model behavior

### Agent Orchestrator: controlled automation

- Analyze a task and split it into subtasks.
- Automatically choose suitable expert agents and models.
- Let the user inspect and change task assignments.
- Track progress and combine the results.
- Support backup-provider failover when a provider fails.

### ECC Skills: automatic plus manual control

- Automatically select relevant Skills for a task.
- Let the user manually add or remove Skills.
- Make the selected Skills visible and controllable.

### Local Coder: hybrid execution

- Support both local models (including supported Ollama/GGUF paths) and API models.
- Choose a suitable execution route for the task.
- Let the user inspect or override the selected route.

### AI Team: hybrid team composition

- Keep reusable expert roles such as planning, coding, research, testing, and security.
- Dynamically select or create task-specific agents when needed.
- Allow the user to inspect and adjust the team and task assignments.

## Computer-control permissions

AI Studio computer control is available through both a dedicated control panel and agent capabilities.

Use user-defined permission profiles, with permissions scoped per agent. Permissions for reading files, opening applications, keyboard/mouse actions, writing files, and external data transfer should be distinguishable. High-impact actions such as deleting files, installing software, publishing, or sending data externally require explicit approval. AgentShield should inspect and enforce applicable security rules. Users must be able to revoke permissions.

## UI acceptance criteria

- Desktop: ChatGPT-style conversation plus workspace composition; efficient use of wide screens.
- Android: mobile-first conversation, mobile navigation, quick model/tool access.
- Both: dark visual system, no white page background, readable contrast, restrained accent colors.
- Keep the default AI Studio experience focused on chat and AI work. Do not turn the home screen into a PocketPC remote-desktop dashboard.
