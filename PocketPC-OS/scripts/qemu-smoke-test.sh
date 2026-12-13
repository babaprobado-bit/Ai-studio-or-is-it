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
: > "$SERIAL_LOG"
: > "$QEMU_LOG"
QEMU_PID=""
cleanup() {
  if [[ -n "$QEMU_PID" ]] && kill -0 "$QEMU_PID" 2>/dev/null; then
    kill "$QEMU_PID" 2>/dev/null || true
    wait "$QEMU_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "Booting PocketPC OS in headless QEMU (TCG); waiting for the LightDM readiness marker..."
"$QEMU_BIN" \
  -machine pc,accel=tcg \
  -m 3072 \
  -smp 2 \
  -display none \
  -serial "file:$SERIAL_LOG" \
  -monitor none \
  -no-reboot \
  -no-shutdown \
  -nic none \
  -cdrom "$ISO" \
  -boot order=d >"$QEMU_LOG" 2>&1 &
QEMU_PID=$!

DEADLINE=$((SECONDS + TIMEOUT_SECONDS))
while (( SECONDS < DEADLINE )); do
  if grep -Fq 'POCKETPC_LIGHTDM_READY' "$SERIAL_LOG"; then
    echo "PASS: Debian live boot started LightDM and emitted the readiness marker."
    echo "This smoke test verifies boot and LightDM startup; visual desktop interaction still needs a manual/QEMU screenshot test."
    exit 0
  fi
  if ! kill -0 "$QEMU_PID" 2>/dev/null; then
    echo "FAIL: QEMU exited before LightDM became ready." >&2
    tail -n 100 "$SERIAL_LOG" >&2 || true
    tail -n 60 "$QEMU_LOG" >&2 || true
    exit 1
  fi
  sleep 2
done

echo "FAIL: LightDM did not emit its readiness marker within ${TIMEOUT_SECONDS}s." >&2
echo "--- serial console ---" >&2
tail -n 100 "$SERIAL_LOG" >&2 || true
echo "--- QEMU output ---" >&2
tail -n 60 "$QEMU_LOG" >&2 || true
exit 1
