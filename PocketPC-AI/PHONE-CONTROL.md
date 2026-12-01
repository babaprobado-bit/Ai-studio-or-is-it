# PocketPC: Windows -> Android phone control

This is a separate reverse-control channel. The existing Android -> Windows remote desktop stream remains unchanged.

## Session flow

1. Pair the Android AI Studio app with the Windows PocketPC Wi-Fi lobby using the existing QR code and one-time code.
2. Enable the AI Studio Accessibility service manually in Android Settings.
3. On Android, press **Telefonu paylaş** and accept the native confirmation dialog.
4. On Windows, choose that paired phone in the PocketPC panel and press **Bağlan**.
5. Windows receives a downscaled JPEG screen preview. Clicking or dragging sends a tap or swipe; Back and ordinary text input are separate actions.
6. Stop the session from either device, or revoke the paired phone from Windows.

## Safety boundaries

- The phone does not share its screen or accept input until the user enables the Accessibility service and confirms a visible sharing session.
- The channel is bound to the paired device and one-use, short-lived tickets over the pinned HTTPS certificate.
- The separate signaling channel does not reuse the existing Windows-screen WebRTC role pair.
- Only tap, swipe, Back, and ordinary text entry are accepted. Shell commands, arbitrary intents, file access, clipboard access, and password-field typing are not exposed.
- Phone frames are downscaled and sent only while the explicit session is active.
