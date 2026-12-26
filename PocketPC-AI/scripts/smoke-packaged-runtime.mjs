import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import https from 'node:https';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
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
  // The QR lobby contract intentionally fixes the HTTPS service at 8787.
  // Exercise the production defaults instead of an arbitrary ephemeral port.
  const ports = [8787, 8788];
  const servers = ports.map(() => createServer());
  try {
    for (let index = 0; index < servers.length; index += 1) {
      const server = servers[index];
      const port = ports[index];
      await new Promise((resolve, reject) => {
        const onError = (error) => reject(new Error(
          'PocketPC smoke test requires production port ' + port + ' to be free: ' + error.message
        ));
        server.once('error', onError);
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', onError);
          resolve();
        });
      });
    }
    return ports;
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => {
      if (!server.listening) return resolve();
      server.close(() => resolve());
    })));
  }
}

function statusCode(response) {
  return response.statusCode ?? response.status;
}

function contentType(response) {
  return response.headers?.['content-type'] ?? response.headers?.get?.('content-type') ?? '';
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(1_500) });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch {
    throw new Error('Expected JSON from ' + url + ', received: ' + text.slice(0, 200));
  }
  return { response, text, json };
}

function fetchPinnedHttps(url, expectedFingerprint, options = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: options.method || 'GET',
      headers: options.headers || {},
      rejectUnauthorized: false,
      timeout: 3_000
    }, (response) => {
      const certificate = response.socket.getPeerCertificate();
      const actualFingerprint = String(certificate.fingerprint256 || '').replace(/:/g, '').toLowerCase();
      const expected = String(expectedFingerprint || '').replace(/:/g, '').toLowerCase();
      if (!actualFingerprint || actualFingerprint !== expected) {
        response.resume();
        reject(new Error('LAN TLS certificate fingerprint did not match lan-config.json.'));
        return;
      }

      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { /* HTML is expected for the root route. */ }
        resolve({ response, text, json });
      });
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('LAN TLS request timed out.')));
    request.on('error', reject);
    request.end(options.body);
  });
}

async function stopServer(child) {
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

async function runServerMode({ lanMode, dataDirectory, lanConfig }) {
  const [servicePort, panelPort] = await reservePorts();
  const args = ['src/server.mjs'];
  if (lanMode) args.push('--lan');

  const child = spawn(nodePath, args, {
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
        serviceHealth = lanMode
          ? await fetchPinnedHttps('https://127.0.0.1:' + servicePort + '/api/health', lanConfig.fingerprint)
          : await fetchJson('http://127.0.0.1:' + servicePort + '/api/health');

        const expectedMode = lanMode ? 'lan-tls' : 'local';
        if (panelHealth.response.ok && panelHealth.json.ok === true &&
            statusCode(serviceHealth.response) === 200 && serviceHealth.json?.ok === true &&
            serviceHealth.json.mode === expectedMode) break;
      } catch {
        panelHealth = null;
        serviceHealth = null;
      }
      await delay(200);
    }

    assert.ok(panelHealth?.response.ok && panelHealth.json.ok === true,
      'Windows local panel health endpoint did not become ready. ' + diagnostics);
    assert.equal(serviceHealth?.json?.mode, lanMode ? 'lan-tls' : 'local',
      'PocketPC server did not enter the expected network mode. ' + diagnostics);

    const mainBase = (lanMode ? 'https://' : 'http://') + '127.0.0.1:' + servicePort;
    const webResponse = lanMode
      ? await fetchPinnedHttps(mainBase + '/', lanConfig.fingerprint)
      : await (async () => {
          const response = await fetch(mainBase + '/', { signal: AbortSignal.timeout(2_000) });
          return { response, text: await response.text() };
        })();

    assert.equal(statusCode(webResponse.response), 200, 'Packaged PocketPC web panel must return HTTP 200.');
    assert.match(contentType(webResponse.response), /text\/html/i);
    assert.ok(webResponse.text.length > 100, 'Packaged PocketPC web panel must not be empty.');

    const providers = lanMode
      ? await fetchPinnedHttps(mainBase + '/api/providers', lanConfig.fingerprint)
      : await fetchJson(mainBase + '/api/providers');
    assert.equal(statusCode(providers.response), 200);
    assert.ok(Array.isArray(providers.json?.providers), 'Provider catalog must be available.');

    if (lanMode) {
      const lanInfo = await fetchJson('http://127.0.0.1:' + panelPort + '/api/lan-info');
      assert.equal(lanInfo.response.status, 200, 'LAN info endpoint must return HTTP 200: ' + JSON.stringify(lanInfo.json));
      assert.equal(lanInfo.json.enabled, true);
      assert.equal(String(lanInfo.json.fingerprint).toLowerCase(), String(lanConfig.fingerprint).toLowerCase());
      assert.ok(Array.isArray(lanInfo.json.addresses) && lanInfo.json.addresses.length > 0,
        'LAN panel must advertise at least one private IPv4 address.');
      assert.ok(lanInfo.json.pairing && typeof lanInfo.json.pairing.code === 'string' &&
        lanInfo.json.pairing.code.length >= 4, 'LAN pairing code must be available.');
      assert.match(lanInfo.json.qrDataUrl || '', /^data:image\/png;base64,/,
        'LAN panel must produce a QR code for the TLS-pinned lobby.');

      // Exercise the exact private-IP HTTPS listener that a phone uses.
      // Connecting via 127.0.0.1 would bypass the remote-device auth branch.
      const phoneBase = 'https://' + lanConfig.ip + ':' + servicePort;
      const paired = await fetchPinnedHttps(phoneBase + '/api/pair', lanConfig.fingerprint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: lanInfo.json.pairing.code,
          deviceName: 'PocketPC CI smoke phone'
        })
      });
      assert.equal(statusCode(paired.response), 201,
        'Phone pairing must succeed over private-IP HTTPS: ' + paired.text);
      assert.ok(typeof paired.json?.token === 'string' && paired.json.token.length >= 32,
        'Pairing must issue a device bearer token.');
      assert.ok(typeof paired.json?.device?.id === 'string',
        'Pairing must return a device identity.');

      const phoneTicket = await fetchPinnedHttps(
        phoneBase + '/api/stream/phone-host-ticket',
        lanConfig.fingerprint,
        { method: 'POST', headers: { authorization: 'Bearer ' + paired.json.token } }
      );
      assert.equal(statusCode(phoneTicket.response), 201,
        'A paired phone must be able to request a control ticket: ' + phoneTicket.text);
      assert.ok(typeof phoneTicket.json?.ticket === 'string' && phoneTicket.json.ticket.length > 20,
        'Authenticated phone-control ticket must be issued.');

      const unpaired = await fetchPinnedHttps(phoneBase + '/api/unpair', lanConfig.fingerprint, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + paired.json.token }
      });
      assert.equal(statusCode(unpaired.response), 200,
        'Phone token revocation must succeed: ' + unpaired.text);
      assert.equal(unpaired.json?.revoked, true);

      const revokedTicket = await fetchPinnedHttps(
        phoneBase + '/api/stream/phone-host-ticket',
        lanConfig.fingerprint,
        { method: 'POST', headers: { authorization: 'Bearer ' + paired.json.token } }
      );
      assert.equal(statusCode(revokedTicket.response), 401,
        'A revoked device token must no longer authorize phone control.');
    }

    console.log('Packaged ' + (lanMode ? 'LAN/TLS' : 'local') +
      ' runtime smoke test passed: Node.js, service health, desktop panel, web UI, ' +
      'provider catalog' + (lanMode ? ', certificate pin, QR payload, phone pairing, ticket authorization, and token revocation.' : '.'));
  } finally {
    await stopServer(child);
  }
}

const localDataDirectory = await mkdtemp(path.join(tmpdir(), 'pocketpc-package-local-smoke-'));
let lanDataDirectory = null;
try {
  await runServerMode({ lanMode: false, dataDirectory: localDataDirectory, lanConfig: null });

  lanDataDirectory = process.env.POCKETPC_LAN_SMOKE_DATA;
  if (!lanDataDirectory) {
    throw new Error('POCKETPC_LAN_SMOKE_DATA is required for the Windows LAN/TLS smoke test.');
  }
  const configPath = path.join(lanDataDirectory, 'lan-config.json');
  const lanConfig = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''));
  assert.ok(lanConfig.ip && lanConfig.pfxPath && lanConfig.passphrase && lanConfig.fingerprint,
    'LAN setup script must write the complete certificate configuration.');
  await stat(lanConfig.pfxPath);

  await runServerMode({ lanMode: true, dataDirectory: lanDataDirectory, lanConfig });
  console.log('Windows package smoke tests passed in local and LAN/TLS modes.');
} finally {
  await rm(localDataDirectory, { recursive: true, force: true });
  // The LAN folder intentionally has a restrictive Windows ACL. GitHub's
  // ephemeral runner removes its TEMP directory after the job completes.
}
