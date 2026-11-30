# AI Studio Windows desktop

This portable Windows package runs the complete AI Studio application inside a native WPF/WebView2 desktop window and starts the local PocketPC service beside it.

## Package contents

- **AI Studio.exe**: full AI Studio UI, all nine workspaces, chat, PocketPC computer control, and Local Coder.
- `AI-Studio/dist`: the built web application and speech inference runtime code. Speech model weights are not bundled.
- `PocketPC-AI`: local PocketPC service, Wi-Fi lobby, TLS setup script and production dependencies.
- `Runtime/node.exe`: bundled Node.js runtime.
- Self-contained .NET desktop runtime.

## First run

1. Extract the complete package to a folder.
2. Run **AI Studio.exe**.
3. AI Studio starts its local PocketPC service and opens the full application.
4. The computer-control panel connects to the loopback service. To connect an Android phone, use **Create Wi-Fi lobby** and pair from the Android app using the QR code and six-digit code.
5. Allow microphone access when Windows prompts you. Turkish speech models are downloaded only after pressing their in-app download buttons.

## Local Coder

- Windows provides the Local Coder workflow through a configured Ollama service or a configured API provider.
- Android includes the native llama.kt/GGUF Local Coder engine with model downloads managed inside AI Studio.
- GGUF and speech model weights are not bundled into the Windows EXE or Android APK.

## Privacy and requirements

- Microsoft Edge WebView2 Evergreen Runtime must be installed on Windows.
- The local PocketPC API stays on loopback port 8788. Android phone access is opt-in and uses the separate HTTPS LAN endpoint on port 8787.
- Microphone access is requested only when a user starts voice input. Recognition and TTS run on-device after the user downloads the selected model.
- Remote GUI actions keep separate proposal, approval and execute steps.
- The Windows app uses a local virtual HTTPS origin for microphone access and persistent on-device model cache.
