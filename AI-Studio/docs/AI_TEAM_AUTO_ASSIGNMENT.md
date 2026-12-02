# AI Team: Automatic Specialist and Backup Assignment

AI Team no longer requires the user to check provider boxes or manually choose which model owns each task. It builds its candidate roster from providers that pass the current providerIsReady checks. Those checks continue to enforce the app's free-model allowlists and local-runtime readiness.

## Execution model

1. **Coordinator**: the first ready provider in the coordinator priority list plans the task, dependencies and acceptance criteria. Gemini is preferred when it is connected; Route LLM's selected destination is respected when Route LLM is enabled.
2. **Specialists**: classifyAgentRole classifies each plan item. assignAgentProviders ranks ready models by role affinity and current assignment load.
3. **Backup**: each task receives a different backup provider when one is available. A backup is selected before the worker starts, and both IDs are emitted to the activity log.
4. **Failover**: a provider error triggers one retry against the primary for retryable network/rate-limit/server failures. If the primary still fails, the backup takes the same task with the same conversation history and skill context. The result records both assigned providers and which provider actually completed the task.
5. **Synthesis**: the coordinator merges successful and partial worker outputs.

## Role affinity

- Architecture / planning: Gemini, NVIDIA NIM, Z.ai, Groq, Ollama.
- Code / implementation / data: Ollama, on-device GGUF, NVIDIA NIM, Z.ai, Groq, Gemini.
- Testing: Groq, Ollama, device GGUF, NVIDIA NIM, Gemini.
- Security review: Gemini, NVIDIA NIM, Groq, Ollama, Z.ai.
- Research: Gemini, OpenRouter, Requesty, Hugging Face, APInex, Groq.
- Documentation / UX: Gemini, Merkium, Groq, Requesty, Z.ai.
- Performance: Ollama, device GGUF, NVIDIA NIM, Groq, Gemini.
- Automation: Groq, Gemini, Ollama, NVIDIA NIM, Z.ai, Requesty.

The ranked lists are preferences, not claims that every listed service is always available. Only ready providers are candidates.

## Safety and budget

- Every coordinator, primary, retry and backup request is counted by the same Agent Swarm provider-call budget.
- The final synthesis call remains reserved by the existing budget guard.
- Budget exhaustion does not activate a backup beyond the shared limit.
- AgentShield-blocked content is not passed to a backup. A safety block remains a blocked result, not a transport error.
- Live provider calls still require user confirmation, with the shared call budget disclosed.
- If only two models are ready, the coordinator may be the different-provider backup. If only one model is ready, AI Team does not run.
- A cancelled AI Team run does not silently fall back to a single-model request.

The AI Team screen includes a deterministic task preview. Actual execution uses the live coordinator-generated plan, then role-based primary/backup assignment. The preview is illustrative and is not a promise that a specific provider will always be selected.
