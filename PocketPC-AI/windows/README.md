# PocketPC Windows Server

The Windows EXE is only the PocketPC host/server. The Android APK is the primary app: model selection, AI settings, AgentShield permissions, suggestions, and the separate Approve/Apply controls stay on the phone.

## First run
1. Extract the complete ZIP package.
2. Run **PocketPC Server.exe**.
3. Press **Sunucuyu Başlat**. The server does not start automatically.
4. Keep the phone and PC on the same private Wi-Fi network.
5. Scan the QR code in the PocketPC APK, or enter the six-digit one-time lobby code.
6. Stop the server from this panel when remote access is no longer needed.

## Windows server responsibilities
- Start/stop the local PocketPC service.
- Create the LAN TLS configuration and show the QR code, server URL, and temporary pairing code.
- Show paired devices and allow revoking a device.
- Stream/control signaling is hosted by this server. AI decisions and settings are not configured here.

## Security
- LAN access is opt-in and uses HTTPS/TLS.
- Pairing codes expire and have attempt limits.
- Only paired devices can access authenticated endpoints.
- Remote write actions still require a separate user approval and apply step in the Android app.
- The Windows EXE does not expose a terminal or PowerShell interface to the AI.

Microsoft Windows x64 and the bundled Node.js runtime are required.