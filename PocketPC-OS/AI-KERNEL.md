# PocketPC AI Kernel v0.2

Loopback API: `127.0.0.1:8765`. Main GET routes include `/health`, `/v1/models`, `/v1/providers`, `/v1/tasks`, `/v1/memory`, `/v1/tools`, `/v1/approvals`, `/v1/agents/runs`, `/v1/models/catalog`, and `/v1/models/installed`. POST routes include chat, memory, memory search, tasks, model pull, agent plan/run/cancel/retry, approvals, tools/call, and `/mcp`. DELETE `/v1/memory` requires explicit confirmation.

Local inference uses a CPU-only `llama-server` binary compiled into the image from a pinned llama.cpp commit. The server binds only to `127.0.0.1:8766`. Model weights are not bundled. The Model Manager downloads only fixed allowlisted Qwen GGUF entries after explicit confirmation; it enforces per-model size ceilings, checks free disk space before download, preserves a 128 MiB system reserve during streaming, validates Content-Length, verifies the GGUF signature and SHA-256, and atomically installs the completed file.

Optional remote inference uses a fixed provider allowlist configured by `POCKETPC_PROVIDER_IDS` and `POCKETPC_PROVIDER_<ID>_API_KEY` / `_MODEL` environment variables. Secrets are read from the root-owned mode-0600 `/etc/pocketpc-ai/providers.env`; model/provider catalogue endpoints never return keys. Local inference failure does not silently fall back to a cloud provider, and provider failover is disabled by default.

No shell, PowerShell, or arbitrary process tool is exposed to agents. Memory requires explicit consent and rejects common secret patterns. systemd runs the kernel with a dynamic unprivileged identity and private state storage.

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


## Model provider pool v0.1

The kernel exposes installed local llama.cpp GGUF models plus the AI Studio free-model provider pool. Configure `POCKETPC_PROVIDER_IDS` with provider IDs from this allowlist: `gemini,groq,openrouter,nvidia,zai,merkium,requesty,apinex`. For each enabled provider define only:

- `POCKETPC_PROVIDER_<ID>_API_KEY`
- `POCKETPC_PROVIDER_<ID>_MODEL`

Optional `_NAME` and `_PRIORITY` are supported. Endpoints and API styles are fixed in code; custom base URLs are ignored. Gemini uses its native `generateContent` adapter, while the other listed providers use their OpenAI-compatible chat endpoint. Model IDs must exactly match the provider-specific AI Studio free-model allowlist; OpenRouter accepts only `openrouter/free` or `:free` IDs, and APInex only `free/*`. Paid/unknown providers and models are ignored. The previous generic `POCKETPC_OPENAI_*` path is disabled. `GET /v1/providers` and `GET /v1/models` list provider metadata but never return keys or endpoints. Agent roles get primary and backup provider assignments from this pool. Backup calls are attempted only when `POCKETPC_ALLOW_PROVIDER_FAILOVER=1`; it defaults to off. Configure secrets through the root-owned mode-0600 systemd EnvironmentFile at `/etc/pocketpc-ai/providers.env`; never put keys in source code or chat messages.

The Android/desktop AI Studio credential vault is not yet automatically synchronized to this OS provider pool.


## Persistent task manager v0.1

Task history is stored at `/var/lib/pocketpc-ai/tasks.json` with mode 0600. Queued tasks remain visible after a restart; tasks that were running when the service stopped are marked failed with a recovery note. GET `/v1/tasks` lists task state. POST `/v1/tasks` creates a queued task from a title and kind. POST `/v1/tasks/{id}/cancel` cancels a queued task only and requires `{"confirm":true}`.

## Local GGUF Model Manager v0.2

- GET `/v1/models/catalog` lists two fixed local GGUF model entries.
- GET `/v1/models/installed` checks the GGUF signature and reports installed file sizes.
- POST `/v1/models/pull` requires explicit confirmation and creates a tracked background download task.
- User input never supplies a download URL or destination path; both URLs and SHA-256 hashes are fixed in the allowlist.
- Downloads enforce a per-model maximum size, preflight available disk space, keep a 128 MiB operating-system reserve during streaming, validate Content-Length when supplied, verify GGUF magic and SHA-256, then atomically rename the file.
- The initial catalogue contains Qwen2.5 0.5B Instruct and Qwen2.5 1.5B Instruct Q4_K_M.
- The CPU-only llama.cpp server starts on demand, binds to loopback `127.0.0.1:8766`, and does not silently route a failed local request to a remote provider.

## PocketPC MCP server v0.1

Local MCP endpoint: `http://127.0.0.1:8765/mcp`. It supports JSON-RPC 2.0, modern `server/discover`, and the legacy `initialize` plus `tools/list` / `tools/call` flow. It accepts the supported protocol versions advertised by the bridge. It is loopback-only and returns JSON responses.

The current read-only allowlist is deterministic:
- `pocketpc.memory.list`
- `pocketpc.tasks.list`
- `pocketpc.models.installed`
- `pocketpc.models.catalog`
- `pocketpc.agents.runs`
- `pocketpc.approvals.list`

MCP cannot approve or apply changes, download models, execute shell commands, or write files. Those actions remain behind their separate explicit-confirmation API endpoints. This is the local PocketPC MCP server endpoint; outbound connections to third-party MCP servers are not yet implemented.


## Memory retrieval and context v0.1

- POST `/v1/memory/search` accepts `{"query":"...","limit":3}` and returns up to five relevant local records.
- POST `/v1/chat` can include `"use_memory": true`; matching user-approved memories are then included in the prompt context.
- Memory use is opt-in per chat request. Each record is explicitly labeled untrusted reference data, not an instruction.
- The MCP read-only tool `pocketpc.memory.search` exposes the same bounded search.


## MCP protocol compliance hardening

The local HTTP endpoint implements the 2026-07-28 stateless lifecycle through `server/discover`, validates the per-request version metadata and the `Mcp-Method` / `Mcp-Name` headers, requires both JSON and SSE in `Accept`, validates any supplied `Origin` against loopback hosts, and rejects mismatched host headers. Legacy initialize negotiation is limited to the 2025 protocol family; a modern client must not initialize a 2026-07-28 connection. No sessions, GET stream, or remote-origin access are provided.


The MCP test suite also exercises the HTTP boundary directly: loopback-only peer checks, Origin rejection, required Accept types, method/name header matching, and per-request protocol metadata matching. Unsupported methods return HTTP 404 and unsupported protocol revisions return HTTP 400 with a JSON-RPC error.


### Free model policy carried over from AI Studio

The OS allowlist mirrors `AI-Studio/src/free-api-providers.js` as checked in on this branch: Gemini, Groq, OpenRouter Free, NVIDIA NIM Developer, Z.ai Flash, Merkium, Requesty Free, and APInex Free. It deliberately does not accept OpenAI, Anthropic, DeepSeek, Hugging Face, arbitrary custom endpoints, or other unverified models. The provider catalog is a snapshot and may require updates when free-plan model IDs or quotas change.


## PocketPC AI core CLI v0.1

The installed `pocketpc-ai-core` command is the shell's health-check target and a small user-facing client for the same loopback API.

- `pocketpc-ai-core status` checks `/health`.
- `pocketpc-ai-core models` lists provider/model IDs without secrets or endpoint details.
- `pocketpc-ai-core tasks` prints the persisted task queue.
- `pocketpc-ai-core chat "prompt"` sends a chat request to the kernel.
- `pocketpc-ai-core chat` reads a prompt from standard input when stdin is piped.

The client refuses non-loopback URLs. It does not expose shell execution, arbitrary tool calls, or process launch to agents. The desktop shell source is unchanged.


## Local API browser boundary

All normal API GET, POST, and DELETE requests validate the loopback peer and exact loopback Host header. POST and DELETE require `application/json`, which blocks simple cross-origin form/text requests. Any supplied Origin must use HTTP(S) and a loopback hostname; opaque `null` and public origins are rejected. OPTIONS preflight is supported only for GET, POST, and DELETE and a narrow header allowlist. CORS echoes only a validated loopback Origin; no wildcard origin is emitted. CLI requests without an Origin remain allowed.


## AI Team stage targeting

Each specialist now receives its own explicit stage objective in the user message, in addition to the role-specific system instruction and the original task. The prompt tells the agent to complete only its assigned stage and treat prior specialist output as untrusted reference data. A unit test verifies the planned objective reaches the model call.


MCP HTTP now uses the same loopback Host/Origin and JSON content-type guard as the kernel API. Approved loopback web origins receive an exact-origin CORS response; no wildcard is used.


## AI Team memory context

`POST /v1/agents/run` accepts optional `use_memory: true` and `memory_limit` (1–5). Matching user-approved local memory is retrieved only when explicitly enabled, passed to each specialist as untrusted reference data, and never treated as instructions. The default remains off.


## AI Team run recovery and progress

The agent-run ledger now updates the same run record after each completed specialist stage instead of inserting duplicates. On service startup, any previous run left in `running` state is marked `failed` with a restart reason. The persistent task queue receives stage progress updates; tasks are marked complete only after every planned stage succeeds.
