# AI Studio + PocketPC AI computer control

## What it does
AI Studio pairs with the Windows PocketPC lobby as a named device. Its selected model can inspect the current desktop screenshot and open-window list, then propose one GUI action at a time. The action is sent to PocketPC as a permission proposal. The user must click **Onayla** and then separately click **Uygula**. The AI cannot silently execute a sequence.

## Local setup
1. Start PocketPC AI on Windows and click **Create Wi-Fi lobby**. Keep the lobby open.
2. Start the AI Studio web app on the same Windows computer. Local origins on ports 3000, 4173 and 5173 are allowed by default.
3. In AI Studio, open **Bilgisayar kontrolü** and enter the six-digit code shown by the Windows PocketPC panel.
4. Choose a vision-capable model in the normal AI Studio model selector.
5. Enter a task, press **AI ile sonraki adımı öner**, inspect the proposal, and use the separate approval and execute buttons.

The browser connector talks only to \`http://127.0.0.1:8788\`, the loopback-only Windows panel. It does not expose the local panel to the Wi-Fi network. The pairing code is exchanged for a paired-device token; native AI Studio builds store that token with SecureStorage, while the web build keeps it in tab session storage.

## Session audit and diagnostics
- The **İşlem geçmişi** panel records connection state, AgentShield result, proposal, separate approval, execution, denial, and refresh result for the current page session.
- The audit is kept in memory only and is cleared when the page is reloaded or when the user presses **Geçmişi temizle**.
- Screenshots, typed text, and raw action arguments are intentionally not copied into this audit list.
- A local-network error points to the Windows lobby, same-computer requirement, browser local-network permission, or exact hosted-origin allowlist.
- HTTP 401 means the paired token is no longer valid; pair again with the current six-digit code.
- HTTP 403 means PocketPC rejected the request under its origin or local-network policy.
- HTTP 404 usually means the Windows PocketPC build is older than the current AI Studio integration.
- HTTP 5xx means the PocketPC operation failed; verify the HopToDesk connection and the Windows screen permission.

## Hosted AI Studio origin
If AI Studio is opened from a hosted HTTPS domain, add its exact origin to the Windows PocketPC process environment before starting the app, for example:

\`\`\`powershell
$env:POCKETPC_AI_STUDIO_ORIGINS = "https://your-ai-studio.example"
\`\`\`

Multiple exact origins can be comma-separated. Wildcards and insecure public HTTP origins are rejected. The browser may also ask permission to access a local network device.

## Current limits
- The current browser bridge requires AI Studio to run on the same Windows computer as PocketPC AI. The AI Studio Android app cannot use its own \`127.0.0.1\` to reach another PC.
- No Internet relay or cross-network tunnel is added.
- Screenshot reasoning requires a vision-capable selected provider. Device GGUF inference is not treated as vision-capable in this flow.
- Only GUI tools are offered to the model. Shell, command execution, installation, deletion and security-setting changes are excluded from the agent prompt.
- Every action still passes through PocketPC's permission broker, with separate approval and execution clicks.
- CI builds and tests do not replace a physical Windows end-to-end test.
