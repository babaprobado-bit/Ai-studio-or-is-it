import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const publishRoot = path.resolve(process.argv[2] || '');
if (!process.argv[2]) {
  throw new Error('Usage: node smoke-packaged-runtime.mjs <Windows publish directory>');
}

const nodePath = path.join(publishRoot, 'Runtime', 'node.exe');
const projectRoot = path.join(publishRoot, 'PocketPC-AI');
const serverEntry = path.join(projectRoot, 'src', 'server.mjs');
const webEntry = path.join(projectRoot, 'web', 'index.html');
const wsPackage = path.join(projectRoot, 'node_modules', 'ws');

for (const requiredPath of [nodePath, serverEntry, webEntry, wsPackage]) {
  await stat(requiredPath).catch(() => {
    throw new Error('Packaged runtime is missing: ' + requiredPath);
  });
}

const version = spawnSync(nodePath, ['--version'], { encoding: 'utf8', timeout: 5_000 });
if (version.error || version.status !== 0 || !/^v22\./.test(version.stdout.trim())) {
  throw new Error('Bundled Node.js runtime is not usable or is not Node 22: ' +
    (version.stderr || version.stdout || version.error?.message || 'unknown error'));
}

async function reservePorts() {
  const servers = [createServer(), createServer()];
  try {
    const ports = await Promise.all(servers.map(async (server) => {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      return server.address().port;
    }));
    return ports;
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => {
      if (!server.listening) return resolve();
      server.close(() => resolve());
    })));
  }
}

const [servicePort, panelPort] = await reservePorts();
const dataDirectory = await mkdtemp(path.join(tmpdir(), 'pocketpc-package-smoke-'));
const child = spawn(nodePath, ['src/server.mjs'], {
  cwd: projectRoot,
  env: {
    ...process.env,
    PORT: String(servicePort),
    LOCAL_PANEL_PORT: String(panelPort),
    POCKETPC_DATA_DIR: dataDirectory,
    NO_COLOR: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

let diagnostics = '';
const appendDiagnostic = (label, chunk) => {
  diagnostics = (diagnostics + label + ': ' + chunk.toString()).slice(-12_000);
};
child.stdout.on('data', (chunk) => appendDiagnostic('stdout', chunk));
child.stderr.on('data', (chunk) => appendDiagnostic('stderr', chunk));

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch {
    throw new Error('Expected JSON from ' + url + ', received: ' + text.slice(0, 200));
  }
  return { response, json };
}

async function stopServer() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const stopped = await Promise.race([
    exited.then(() => true),
    delay(3_000).then(() => false)
  ]);
  if (!stopped && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([once(child, 'exit'), delay(1_000)]);
  }
}

try {
  const deadline = Date.now() + 20_000;
  let panelHealth = null;
  let serviceHealth = null;

  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Packaged Node server exited before health check. ' + diagnostics);
    }
    try {
      panelHealth = await fetchJson('http://127.0.0.1:' + panelPort + '/api/health');
      serviceHealth = await fetchJson('http://127.0.0.1:' + servicePort + '/api/health');
      if (panelHealth.response.ok && panelHealth.json.ok === true &&
          serviceHealth.response.ok && serviceHealth.json.ok === true) break;
    } catch {
      panelHealth = null;
      serviceHealth = null;
    }
    await delay(200);
  }

  assert.ok(panelHealth?.response.ok && panelHealth.json.ok === true,
    'Windows local panel health endpoint did not become ready. ' + diagnostics);
  assert.ok(serviceHealth?.response.ok && serviceHealth.json.ok === true,
    'PocketPC service health endpoint did not become ready. ' + diagnostics);

  const webResponse = await fetch('http://127.0.0.1:' + servicePort + '/', {
    signal: AbortSignal.timeout(2_000)
  });
  assert.equal(webResponse.status, 200, 'Packaged PocketPC web panel must return HTTP 200.');
  assert.match(webResponse.headers.get('content-type') || '', /text\/html/i);
  const html = await webResponse.text();
  assert.ok(html.length > 100, 'Packaged PocketPC web panel must not be empty.');

  const providers = await fetchJson('http://127.0.0.1:' + servicePort + '/api/providers');
  assert.equal(providers.response.status, 200);
  assert.ok(Array.isArray(providers.json.providers), 'Provider catalog must be available.');

  console.log('Packaged runtime smoke test passed: bundled Node.js, PocketPC service health, ' +
    'desktop panel health, web UI, and provider catalog.');
} finally {
  await stopServer();
  await rm(dataDirectory, { recursive: true, force: true });
}
