import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const configuredDuration = Number(process.env.POCKETPC_SOAK_DURATION_MS ?? 600_000);
if (!Number.isSafeInteger(configuredDuration) || configuredDuration < 1_000 || configuredDuration > 3_600_000) {
  throw new RangeError('POCKETPC_SOAK_DURATION_MS must be between 1000 and 3600000.');
}

const startedAt = Date.now();
let currentChild = null;
let interruptedBy = null;

function forwardSignal(signal) {
  interruptedBy = signal;
  if (currentChild && currentChild.exitCode === null && currentChild.signalCode === null) {
    currentChild.kill(signal);
  }
}

process.once('SIGINT', () => forwardSignal('SIGINT'));
process.once('SIGTERM', () => forwardSignal('SIGTERM'));

function runFullTestSuite(cycle) {
  return new Promise((resolve, reject) => {
    currentChild = spawn(process.execPath, ['--test'], {
      cwd: projectRoot,
      env: process.env,
      stdio: 'inherit'
    });
    currentChild.once('error', reject);
    currentChild.once('exit', (code, signal) => {
      currentChild = null;
      resolve({ code, signal, cycle });
    });
  });
}

let cycles = 0;
let failed = false;
console.log('[PocketPC soak] Running the full Node test suite continuously for at least ' +
  Math.round(configuredDuration / 1000) + ' seconds. There is no fixed run-count limit.');

while (!interruptedBy && Date.now() - startedAt < configuredDuration) {
  cycles += 1;
  const cycleStartedAt = Date.now();
  console.log('[PocketPC soak] Starting suite cycle ' + cycles + '.');
  const result = await runFullTestSuite(cycles);
  const cycleSeconds = ((Date.now() - cycleStartedAt) / 1000).toFixed(1);

  if (interruptedBy) break;
  if (result.code !== 0 || result.signal) {
    failed = true;
    console.error('[PocketPC soak] Cycle ' + cycles + ' failed after ' + cycleSeconds +
      's (exit=' + result.code + ', signal=' + result.signal + ').');
    break;
  }

  const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('[PocketPC soak] Cycle ' + cycles + ' passed in ' + cycleSeconds +
    's; elapsed=' + elapsedSeconds + 's.');
}

const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
if (interruptedBy) {
  console.error('[PocketPC soak] Interrupted by ' + interruptedBy + ' after ' + elapsedSeconds + 's.');
  process.exitCode = interruptedBy === 'SIGINT' ? 130 : 143;
} else if (failed) {
  process.exitCode = 1;
} else {
  console.log('[PocketPC soak] PASS: ' + cycles + ' full suite cycles completed over ' +
    elapsedSeconds + 's.');
}
