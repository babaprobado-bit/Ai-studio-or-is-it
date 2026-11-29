# PocketPC AI Windows desktop

The Windows companion is a native WPF desktop shell around the existing PocketPC AI local web interface and Node.js service.

## Package contents

- PocketPC AI.exe and the self-contained .NET desktop runtime.
- Runtime/node.exe plus the Node.js license.
- PocketPC-AI source, web panel, LAN setup script and the ws runtime dependency.
- Persistent private state and WebView2 profile under the current user's LocalAppData folder.

Node.js is bundled; users do not need to install Node separately. The Microsoft Edge WebView2 Evergreen Runtime must be present on Windows. It is commonly installed with Microsoft Edge.

## First run

1. Extract the complete PocketPC AI Windows package to a folder.
2. Run PocketPC AI.exe.
3. The app starts the Node service in loopback-only mode and displays the existing PocketPC AI panel inside its own window.
4. To connect an Android phone, press Enable phone access and approve the confirmation. The app creates a local TLS certificate, restarts the service in HTTPS LAN mode, and keeps the desktop panel on a separate loopback-only port.
5. Use the address, fingerprint and one-time pairing code shown in the Windows panel to pair the Android app.

## Notification area

- Minimize the window to move PocketPC AI into the Windows notification area (system tray).
- Double-click the tray icon or choose Open PocketPC AI to restore the window.
- The tray menu shows whether phone access is enabled and provides a Disable phone access action.
- Choose Exit and stop service to close the app and its local Node.js service. Merely minimizing does not stop the service.

## Important

- The LAN endpoint is opt-in and accepts private IPv4 network clients only.
- The desktop panel remains bound to 127.0.0.1; its separate HTTP port is not exposed to the LAN.
- Screen capture requires a fresh confirmation inside the Windows app and then the WebView2 screen/window picker.
- Mouse and keyboard actions continue through the existing proposal, approval and single-use execution flow.
- Closing the Windows app stops its child Node.js service.
- The first build is a portable ZIP package, not an MSI installer yet.
