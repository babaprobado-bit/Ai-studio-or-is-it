# PocketPC AI Kernel v0.1

Loopback API: 127.0.0.1:8765. Endpoints: GET /health, /v1/models, /v1/tasks, /v1/memory, /v1/tools; POST /v1/chat, /v1/memory, /v1/tools/call; DELETE /v1/memory with explicit confirmation.

Local-first Ollama adapter uses POCKETPC_OLLAMA_URL (default 127.0.0.1:11434). Optional OpenAI-compatible adapter uses POCKETPC_OPENAI_BASE_URL, POCKETPC_OPENAI_API_KEY, POCKETPC_OPENAI_MODEL. Secrets stay in environment variables. Remote fallback after local failure is disabled unless POCKETPC_ALLOW_REMOTE_FALLBACK=1.

No inference engine or model weights are bundled yet. This kernel detects a separately installed Ollama. No shell, PowerShell or arbitrary process tool is exposed. Memory requires explicit consent and rejects common secret patterns. systemd uses a dynamic unprivileged identity and private state storage.
