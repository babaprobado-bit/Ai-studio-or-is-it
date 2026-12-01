# Route LLM

Route LLM is an optional two-stage chat router. Gemini 3.8 Flash is the default router. A user must connect it and at least one different destination provider before enabling it.

The routing model receives only the latest user task and the allowlisted ready-provider catalog. It returns JSON with a provider ID, short reason and confidence. AI Studio validates the provider ID against the exact ready-provider allowlist before sending the task to that destination. The router cannot select itself or an unavailable provider.

If routing fails or the model returns invalid output, a deterministic local heuristic selects only from the same ready destinations. The UI labels that decision as a local fallback. The routing request omits chat history, project context, shared-vault content and project memory. Enabling the feature requires a per-message confirmation because it adds one model request and consumes additional quota. Disabled by default.

Run unit checks with `npm run test:route-llm`.
