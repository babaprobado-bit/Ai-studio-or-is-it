#!/usr/bin/env bash
set -Eeuo pipefail

ISO="${1:-dist/PocketPC-OS-dev-amd64.iso}"
TIMEOUT_SECONDS="${2:-300}"
QEMU_BIN="${QEMU_BIN:-qemu-system-x86_64}"

[[ -s "$ISO" ]] || { echo "ISO missing or empty: $ISO" >&2; exit 1; }
command -v "$QEMU_BIN" >/dev/null 2>&1 || {
  echo "QEMU executable not found: $QEMU_BIN" >&2
  exit 1
}
[[ "$TIMEOUT_SECONDS" =~ ^[0-9]+$ ]] && (( TIMEOUT_SECONDS > 0 )) || {
  echo "Timeout must be a positive number of seconds." >&2
  exit 1
}

SERIAL_LOG="${ISO}.serial.log"
QEMU_LOG="${ISO}.qemu.log"
DEBUG_LOG="${ISO}.debug.log"
MONITOR_LOG="${ISO}.monitor.log"
SCREEN_EARLY="${ISO}.screen-20s.ppm"
SCREEN_FINAL="${ISO}.screen-final.ppm"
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
    for command in (
        "info status",
        "info block",
        "info registers",
        "screendump " + screenshot,
    ):
        try:
            result = hmp(command)
            log.write(command + ": " + json.dumps(result) + "\n")
        except Exception as exc:
            log.write(command + ": ERROR " + repr(exc) + "\n")
sock.close()
PY
}

echo "Booting PocketPC OS in headless QEMU (TCG); capturing VGA, BIOS debug, and serial diagnostics..."
"$QEMU_BIN" \
  -machine pc,accel=tcg \
  -m 3072 \
  -smp 2 \
  -display none \
  -vga std \
  -qmp "unix:$QMP_SOCKET,server=on,wait=off" \
  -debugcon "file:$DEBUG_LOG" \
  -global isa-debugcon.iobase=0x402 \
  -serial "file:$SERIAL_LOG" \
  -no-reboot \
  -no-shutdown \
  -nic none \
  -cdrom "$ISO" \
  -boot order=d >"$QEMU_LOG" 2>&1 &
QEMU_PID=$!

DEADLINE=$((SECONDS + TIMEOUT_SECONDS))
EARLY_CAPTURED=0
while (( SECONDS < DEADLINE )); do
  if grep -Fq 'POCKETPC_LIGHTDM_READY' "$SERIAL_LOG"; then
    capture_qmp "$SCREEN_FINAL" || true
    echo "PASS: Debian live boot started LightDM and emitted the readiness marker."
    echo "Visual desktop interaction still needs a manual/QEMU screenshot test."
    exit 0
  fi
  if ! kill -0 "$QEMU_PID" 2>/dev/null; then
    echo "FAIL: QEMU exited before LightDM became ready." >&2
    capture_qmp "$SCREEN_FINAL" || true
    tail -n 100 "$SERIAL_LOG" >&2 || true
    tail -n 100 "$DEBUG_LOG" >&2 || true
    tail -n 80 "$QEMU_LOG" >&2 || true
    exit 1
  fi
  if (( EARLY_CAPTURED == 0 && SECONDS >= 20 )); then
    capture_qmp "$SCREEN_EARLY" || true
    EARLY_CAPTURED=1
  fi
  sleep 2
done

capture_qmp "$SCREEN_FINAL" || true
echo "FAIL: LightDM did not emit its readiness marker within ${TIMEOUT_SECONDS}s." >&2
echo "--- serial console ---" >&2
tail -n 100 "$SERIAL_LOG" >&2 || true
echo "--- BIOS debug console ---" >&2
tail -n 100 "$DEBUG_LOG" >&2 || true
echo "--- QEMU output ---" >&2
tail -n 80 "$QEMU_LOG" >&2 || true
echo "--- QEMU monitor diagnostics ---" >&2
tail -n 100 "$MONITOR_LOG" >&2 || true
exit 1
