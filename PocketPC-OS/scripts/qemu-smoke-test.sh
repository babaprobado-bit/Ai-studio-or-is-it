#!/usr/bin/env bash
set -Eeuo pipefail

ISO="${1:-dist/PocketPC-OS-dev-amd64.iso}"
TIMEOUT_SECONDS="${2:-420}"
QEMU_BIN="${QEMU_BIN:-qemu-system-x86_64}"
LOG_SUFFIX="${QEMU_LOG_SUFFIX:-}"

[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }
command -v "$QEMU_BIN" >/dev/null 2>&1 || {
  echo "QEMU executable not found: $QEMU_BIN" >&2
  exit 1
}
[[ "$TIMEOUT_SECONDS" =~ ^[0-9]+$ ]] && (( TIMEOUT_SECONDS > 0 )) || {
  echo "Timeout must be a positive number of seconds." >&2
  exit 1
}

SERIAL_LOG="${ISO}${LOG_SUFFIX}.serial.log"
QEMU_LOG="${ISO}${LOG_SUFFIX}.qemu.log"
DEBUG_LOG="${ISO}${LOG_SUFFIX}.debug.log"
MONITOR_LOG="${ISO}${LOG_SUFFIX}.monitor.log"
SCREEN_EARLY="${ISO}${LOG_SUFFIX}.screen-20s.ppm"
SCREEN_FINAL="${ISO}${LOG_SUFFIX}.screen-final.ppm"
QMP_SOCKET="${ISO}.qmp.sock"
: > "$SERIAL_LOG"
: > "$QEMU_LOG"
: > "$DEBUG_LOG"
: > "$MONITOR_LOG"
rm -f "$QMP_SOCKET" "$SCREEN_EARLY" "$SCREEN_FINAL"

QEMU_PID=""
cleanup() {
  if [[ -n "$QEMU_PID" ]] && kill -0 "$QEMU_PID" 2>/dev/null; then
    kill "$QEMU_PID" 2>/dev/null || true
    wait "$QEMU_PID" 2>/dev/null || true
  fi
  rm -f "$QMP_SOCKET"
}
trap cleanup EXIT

capture_qmp() {
  local screenshot="$1"
  python3 - "$QMP_SOCKET" "$MONITOR_LOG" "$screenshot" <<'PY'
import json
import socket
import sys
import time

socket_path, log_path, screenshot = sys.argv[1:]
sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
sock.settimeout(3)

for _ in range(30):
    try:
        sock.connect(socket_path)
        break
    except (FileNotFoundError, ConnectionRefusedError):
        time.sleep(0.1)
else:
    raise SystemExit("QMP socket did not become available")

stream = sock.makefile("rwb", buffering=0)
greeting = stream.readline()
if not greeting:
    raise SystemExit("QMP did not send its greeting")

def request(payload):
    stream.write((json.dumps(payload) + "\r\n").encode("utf-8"))
    while True:
        line = stream.readline()
        if not line:
            raise RuntimeError("QMP connection closed")
        response = json.loads(line)
        if "return" in response or "error" in response:
            return response

def hmp(command):
    return request({
        "execute": "human-monitor-command",
        "arguments": {"command-line": command}
    })

with open(log_path, "a", encoding="utf-8") as log:
    log.write("QMP greeting: " + greeting.decode("utf-8", "replace").strip() + "\n")
    capabilities = request({"execute": "qmp_capabilities"})
    log.write("qmp_capabilities: " + json.dumps(capabilities) + "\n")
    for command in ("info status", "info block", "screendump " + screenshot):
        try:
            result = hmp(command)
            log.write(command + ": " + json.dumps(result) + "\n")
        except Exception as exc:
            log.write(command + ": ERROR " + repr(exc) + "\n")
sock.close()
PY
}

# Validate the actual PocketPC UI, not a service-manager marker. The screenshot
# must contain sizeable regions of the shell's exact dark theme and accent
# palette. A text console or boot splash cannot satisfy this check.
is_pocketpc_desktop() {
  python3 - "$1" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
try:
    data = path.read_bytes()
    if not data.startswith(b"P6"):
        raise ValueError("not a binary PPM screenshot")
    pos = 2
    tokens = []
    while len(tokens) < 3:
        while pos < len(data) and data[pos] in b" \t\r\n":
            pos += 1
        if pos < len(data) and data[pos] == 35:
            while pos < len(data) and data[pos] not in b"\r\n":
                pos += 1
            continue
        start = pos
        while pos < len(data) and data[pos] not in b" \t\r\n":
            pos += 1
        tokens.append(int(data[start:pos]))
    width, height, maximum = tokens
    while pos < len(data) and data[pos] in b" \t\r\n":
        pos += 1
    pixels = data[pos:]
    if maximum != 255 or len(pixels) != width * height * 3:
        raise ValueError("unexpected PPM format or pixel length")
    palette = {
        "background": bytes((11, 16, 32)),
        "panel": bytes((17, 27, 48)),
        "cyan": bytes((117, 220, 229)),
        "border": bytes((38, 56, 84)),
        "purple": bytes((169, 155, 255)),
    }
    counts = {}
    for name, rgb in palette.items():
        counts[name] = sum(
            pixels[i:i+3] == rgb for i in range(0, len(pixels), 3)
        )
    print("PocketPC palette pixel counts: " + ", ".join(f"{k}={v}" for k,v in counts.items()))
    if counts["background"] > 20000 and counts["panel"] > 20000 and counts["cyan"] > 50 and counts["border"] > 500:
        raise SystemExit(0)
    raise SystemExit(1)
except (OSError, ValueError, IndexError) as exc:
    print(f"Screenshot validation error: {exc}", file=sys.stderr)
    raise SystemExit(1)
PY
}

echo "Booting PocketPC OS in headless QEMU (TCG); validating the visible desktop screenshot..."
FIRMWARE_ARGS=()
QEMU_ARGS=()
if [[ -n "\${QEMU_FIRMWARE_CODE:-}" || -n "\${QEMU_FIRMWARE_VARS:-}" ]]; then
  [[ -s "\${QEMU_FIRMWARE_CODE:-}" ]] || {
    echo "QEMU UEFI code image is missing: \${QEMU_FIRMWARE_CODE:-unset}" >&2
    exit 1
  }
  [[ -s "\${QEMU_FIRMWARE_VARS:-}" ]] || {
    echo "QEMU UEFI variables image is missing: \${QEMU_FIRMWARE_VARS:-unset}" >&2
    exit 1
  }
  # OVMF uses separate pflash devices: immutable firmware code plus writable NVRAM.
  FIRMWARE_ARGS=(
    -drive "if=pflash,format=raw,unit=0,readonly=on,file=$QEMU_FIRMWARE_CODE"
    -drive "if=pflash,format=raw,unit=1,file=$QEMU_FIRMWARE_VARS"
  )
  # Explicit bootindex registers the optical drive with UEFI fw_cfg.
  QEMU_ARGS=(
    "\${FIRMWARE_ARGS[@]}"
    -machine pc,accel=tcg
    -m 3072
    -smp 2
    -display none
    -vga std
    -qmp "unix:$QMP_SOCKET,server=on,wait=off"
    -debugcon "file:$DEBUG_LOG"
    -global isa-debugcon.iobase=0x402
    -serial "file:$SERIAL_LOG"
    -no-reboot
    -no-shutdown
    -nic none
    -drive "file=$ISO,if=none,id=aios_cd,media=cdrom,readonly=on"
    -device "ide-cd,drive=aios_cd,bus=ide.1,unit=0,bootindex=1"
  )
else
  QEMU_ARGS=(
    -machine pc,accel=tcg
    -m 3072
    -smp 2
    -display none
    -vga std
    -qmp "unix:$QMP_SOCKET,server=on,wait=off"
    -debugcon "file:$DEBUG_LOG"
    -global isa-debugcon.iobase=0x402
    -serial "file:$SERIAL_LOG"
    -no-reboot
    -no-shutdown
    -nic none
    -cdrom "$ISO"
    -boot order=d
  )
fi
"$QEMU_BIN" "\${QEMU_ARGS[@]}" >"$QEMU_LOG" 2>&1 &
QEMU_PID=$!

DEADLINE=$((SECONDS + TIMEOUT_SECONDS))
LAST_CAPTURE=0
while (( SECONDS < DEADLINE )); do
  if ! kill -0 "$QEMU_PID" 2>/dev/null; then
    echo "FAIL: QEMU exited before the desktop screenshot was validated." >&2
    capture_qmp "$SCREEN_FINAL" || true
    tail -n 100 "$SERIAL_LOG" >&2 || true
    tail -n 100 "$DEBUG_LOG" >&2 || true
    tail -n 80 "$QEMU_LOG" >&2 || true
    exit 1
  fi
  if [[ -n "\${QEMU_FIRMWARE_CODE:-}" ]] && grep -q "UEFI Interactive Shell" "$SERIAL_LOG"; then
    echo "FAIL: UEFI firmware fell back to its interactive shell instead of booting the ISO." >&2
    capture_qmp "$SCREEN_FINAL" || true
    tail -n 100 "$SERIAL_LOG" >&2 || true
    tail -n 80 "$QEMU_LOG" >&2 || true
    tail -n 100 "$MONITOR_LOG" >&2 || true
    exit 1
  fi
  if (( SECONDS >= 20 && LAST_CAPTURE == 0 )); then
    capture_qmp "$SCREEN_EARLY" || true
    LAST_CAPTURE=$SECONDS
  elif (( SECONDS >= 60 && SECONDS - LAST_CAPTURE >= 12 )); then
    capture_qmp "$SCREEN_FINAL" || true
    LAST_CAPTURE=$SECONDS
    if is_pocketpc_desktop "$SCREEN_FINAL"; then
      echo "PASS: QEMU screenshot confirms that the PocketPC desktop is visible."
      exit 0
    fi
  fi
  sleep 2
done

capture_qmp "$SCREEN_FINAL" || true
echo "FAIL: PocketPC desktop palette was not detected within ${TIMEOUT_SECONDS}s." >&2
echo "--- serial console ---" >&2
tail -n 100 "$SERIAL_LOG" >&2 || true
echo "--- BIOS debug console ---" >&2
tail -n 100 "$DEBUG_LOG" >&2 || true
echo "--- QEMU output ---" >&2
tail -n 80 "$QEMU_LOG" >&2 || true
echo "--- QEMU monitor diagnostics ---" >&2
tail -n 100 "$MONITOR_LOG" >&2 || true
exit 1
