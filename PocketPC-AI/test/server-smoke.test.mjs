import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request as httpRequest, createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { randomInt } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function requestWithHostHeader(url, hostHeader) {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: target.hostname,
      port: Number(target.port),
      path: target.pathname,
      method: 'GET',
      headers: { Host: hostHeader }
    }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.once('error', reject);
    request.end();
  });
}


function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const body = JSON.stringify(payload);
    const request = httpRequest({
      hostname: target.hostname,
      port: Number(target.port),
      path: target.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch {}
        resolve({ status: response.statusCode, data });
      });
    });
    request.once('error', reject);
    request.end(body);
  });
}

async function reservePort() {
  // Avoid the bind(0)-close-rebind race when Node's test runner executes
  // integration files in parallel. Try randomized candidates and let the
  // kernel confirm that each candidate can be bound before handing it off.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = randomInt(20_000, 60_000);
    const server = createServer();
    try {
      const port = await new Promise((resolve, reject) => {
        const onError = (error) => reject(error);
        const onListening = () => {
          server.removeListener('error', onError);
          resolve(server.address().port);
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidate, '127.0.0.1');
      });
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      return port;
    } catch (error) {
      if (server.listening) {
        await new Promise((resolve) => server.close(() => resolve()));
      }
      if (error?.code !== 'EADDRINUSE') throw error;
    }
  }
  throw new Error('Could not reserve a free loopback test port after 40 randomized attempts.');
}

async function waitForHealth(child, url, stderr) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error('PocketPC AI server exited before becoming ready: ' + stderr());
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.ok) return response;
    } catch {}
    await delay(100);
  }
  throw new Error('PocketPC AI server did not become ready: ' + stderr());
}

test('the real local service starts, serves its UI, and keeps LAN pairing disabled by default', async (t) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'pocketpc-server-smoke-'));
  const port = await reservePort();
  let panelPort = await reservePort();
  while (panelPort === port) panelPort = await reservePort();

  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      LOCAL_PANEL_PORT: String(panelPort),
      POCKETPC_DATA_DIR: dataDirectory
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });

  let errorOutput = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    errorOutput = (errorOutput + chunk).slice(-4000);
  });

  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => child.once('exit', resolve)),
        delay(2500)
      ]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    await rm(dataDirectory, { recursive: true, force: true });
  });

  const baseUrl = 'http://127.0.0.1:' + port;
  await waitForHealth(child, baseUrl + '/api/health', () => errorOutput);

  const healthResponse = await fetch(baseUrl + '/api/health');
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(await healthResponse.json(), {
    ok: true,
    product: 'PocketPC AI',
    version: '0.2.0',
    mode: 'local'
  });

  const panelResponse = await fetch(baseUrl + '/');
  assert.equal(panelResponse.status, 200);
  assert.match(await panelResponse.text(), /PocketPC AI/);

  const lanInfoResponse = await fetch(baseUrl + '/api/lan-info');
  assert.equal(lanInfoResponse.status, 200);
  assert.equal((await lanInfoResponse.json()).enabled, false);

  const pairResponse = await fetch(baseUrl + '/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: '123456', deviceName: 'Smoke test phone' })
  });
  assert.equal(pairResponse.status, 403);
  assert.match((await pairResponse.json()).error, /Enable the explicit LAN TLS mode/);

  const hostileHostStatus = await requestWithHostHeader(
    baseUrl + '/api/health',
    'untrusted.example:' + port
  );
  assert.equal(hostileHostStatus, 403);
});

test('the local server routes authenticated Skydive AX observations through the MCP client', async (t) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'pocketpc-ax-server-smoke-'));
  const localAppData = join(dataDirectory, 'appdata');
  const skydiveDirectory = join(localAppData, 'GUI-Owl-MCP');
  await mkdir(skydiveDirectory, { recursive: true });
  const token = 'pocketpc-smoke-token-0123456789abcdef';
  await writeFile(join(skydiveDirectory, 'hermes-token.txt'), token, 'utf8');

  const calls = [];
  const skydive = createHttpServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const message = bodyText ? JSON.parse(bodyText) : {};
    calls.push({
      method: message.method,
      name: message.params?.name,
      args: message.params?.arguments,
      authorization: request.headers.authorization
    });
    if (message.method === 'notifications/initialized') {
      response.writeHead(202);
      response.end();
      return;
    }
    let result;
    if (message.method === 'initialize') {
      result = {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'windows-skydive', version: '0.2.3' }
      };
    } else if (message.method === 'tools/list') {
      result = {
        tools: [
          { name: 'AX' }, { name: 'screenshot' },
          { name: 'mouse' }, { name: 'keyboard' }
        ]
      };
    } else if (message.method === 'tools/call' && message.params?.name === 'screenshot') {
      result = { content: [{ type: 'image', mimeType: 'image/jpeg', data: 'c2NyZWVuc2hvdA==' }] };
    } else if (message.method === 'tools/call' && message.params?.name === 'AX') {
      const mode = message.params.arguments?.mode;
      const text = mode === 'apps'
        ? 'w2 · Settings'
        : mode === 'observe'
          ? 'r12 · Save button · role=button'
          : mode === 'find'
            ? 'r12 · Save button · role=button'
            : 'AX action accepted';
      result = { content: [{ type: 'text', text }] };
    } else {
      result = { content: [{ type: 'text', text: 'ok' }] };
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });
  skydive.listen(0, '127.0.0.1');
  await once(skydive, 'listening');
  const skydivePort = skydive.address().port;
  await writeFile(
    join(skydiveDirectory, 'windows_gui.yaml'),
    '  windows_gui:\n    url: "http://127.0.0.1:' + skydivePort + '/mcp"\n',
    'utf8'
  );

  const port = await reservePort();
  let panelPort = await reservePort();
  while (panelPort === port) panelPort = await reservePort();
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      LOCAL_PANEL_PORT: String(panelPort),
      POCKETPC_DATA_DIR: dataDirectory,
      LOCALAPPDATA: localAppData
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let errorOutput = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    errorOutput = (errorOutput + chunk).slice(-4000);
  });

  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => child.once('exit', resolve)),
        delay(2500)
      ]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    await rm(dataDirectory, { recursive: true, force: true });
    await new Promise((resolve) => skydive.close(resolve));
  });

  const baseUrl = 'http://127.0.0.1:' + port;
  await waitForHealth(child, baseUrl + '/api/health', () => errorOutput);

  const connect = await postJson(baseUrl + '/api/connect', { provider: 'skydive' });
  assert.equal(connect.status, 200, JSON.stringify(connect.data));
  assert.equal(connect.data.connection.connected, true);
  assert.equal(connect.data.connection.provider, 'skydive');

  const tree = await postJson(baseUrl + '/api/read/accessibility/tree', { windowRef: 'w2' });
  assert.equal(tree.status, 200);
  assert.match(tree.data.text, /Save button/);

  const found = await postJson(baseUrl + '/api/read/accessibility/find', {
    windowRef: 'w2', role: 'button', nameContains: 'Save'
  });
  assert.equal(found.status, 200);
  assert.match(found.data.text, /r12/);

  const axCalls = calls.filter((call) => call.name === 'AX');
  assert.deepEqual(axCalls.map((call) => call.args), [
    { mode: 'apps' },
    { mode: 'observe', window_ref: 'w2', observe: 'tree' },
    { mode: 'find', window_ref: 'w2', query: { role: 'button', name_contains: 'Save' } }
  ]);
  assert.ok(calls.every((call) => call.authorization === 'Bearer ' + token));
});
