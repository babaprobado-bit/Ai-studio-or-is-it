# PocketPC AI Kernel v0.1

Loopback API: 127.0.0.1:8765. Endpoints: GET /health, /v1/models, /v1/tasks, /v1/memory, /v1/tools; POST /v1/chat, /v1/memory, /v1/tools/call; DELETE /v1/memory with explicit confirmation.

Local-first Ollama adapter uses POCKETPC_OLLAMA_URL (default 127.0.0.1:11434). Optional OpenAI-compatible adapter uses POCKETPC_OPENAI_BASE_URL, POCKETPC_OPENAI_API_KEY, POCKETPC_OPENAI_MODEL. Secrets stay in environment variables. Remote fallback after local failure is disabled unless POCKETPC_ALLOW_REMOTE_FALLBACK=1.

No inference engine or model weights are bundled yet. This kernel detects a separately installed Ollama. No shell, PowerShell or arbitrary process tool is exposed. Memory requires explicit consent and rejects common secret patterns. systemd uses a dynamic unprivileged identity and private state storage.


## AgentShield and approvals v0.2

AgentShield scans agent proposals for private-key/token patterns, secret assignments, and attempts to override safety policy. The allowlist is intentionally narrow: only `memory.save` is currently available as an agent-proposed write action.

Approval is a two-request flow:

1. POST `/v1/approvals` with `tool: "memory.save"`, `arguments: { "title": "...", "content": "..." }` and optional `description`.
2. POST `/v1/approvals/{id}/approve` with `{ "confirm": true }`.
3. POST `/v1/approvals/{id}/apply` with `{ "confirm": true }`.

GET `/v1/approvals` lists proposals; GET `/v1/approvals/actions` lists the current allowlist. Applying without a separate approval is rejected. The ledger is local, persisted with mode 0600, and pending entries expire after 24 hours. No shell, PowerShell, arbitrary process, or unrestricted file-write action is exposed. This is an initial safety gate, not yet a general-purpose agent executor.


## Agent Orchestrator v0.1

- `POST /v1/agents/plan` accepts `{"task":"..."}` and returns a bounded plan of at most four sequential specialist stages.
- `POST /v1/agents/run` accepts `{"task":"..."}` and runs those stages through the configured ModelRouter.
- `GET /v1/agents/runs` returns the latest persisted runs.
- Stages are text-only: no shell, PowerShell, file-write, or tool execution is available to agents.
- Every agent output is scanned by AgentShield. A blocked output stops the run and is not stored as visible content.
- Run history is local, capped, and stored with mode 0600.

This first OS orchestrator uses the currently configured model adapter for each specialist role. It is a sequential role-based workflow, not yet multi-provider parallel routing or automatic backup-provider failover. Those require the next ModelRouter/provider-pool integration.
