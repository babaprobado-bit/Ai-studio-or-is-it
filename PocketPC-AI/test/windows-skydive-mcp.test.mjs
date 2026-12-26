import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WindowsSkydiveMcpClient, parseSkydiveEndpoint, mapWindowsSkydiveToolCall } from '../src/windows-skydive-mcp.mjs';

const TOKEN = 'pocketpc-test-windows-skydive-token-123456';

async function makeFixture(t, { urlHost = '127.0.0.1', fakeFetch } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'pocketpc-skydive-'));
  const configPath = join(directory, 'windows_gui.yaml');
  const tokenPath = join(directory, 'hermes-token.txt');
  await writeFile(configPath, '  windows_gui:\n    url: "http://' + urlHost + ':8766/mcp"\n');
  await writeFile(tokenPath, TOKEN);
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    directory,
    configPath,
    tokenPath,
    env: {
      WINDOWS_SKYDIVE_CONFIG_FILE: configPath,
      WINDOWS_SKYDIVE_TOKEN_FILE: tokenPath
    },
    fakeFetch
  };
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

test('Windows Skydive endpoint parser accepts only the local HTTP MCP listener', () => {
  assert.equal(parseSkydiveEndpoint('  windows_gui:\n    url: "http://127.0.0.1:8766/mcp"\n').href,
    'http://127.0.0.1:8766/mcp');
  assert.throws(() => parseSkydiveEndpoint('    url: "http://localhost:9000/mcp"\n'));
  assert.throws(() => parseSkydiveEndpoint('    url: "http://[::1]:9000/mcp"\n'));
  for (const url of [
    'http://192.168.1.20:8766/mcp',
    'http://example.com:8766/mcp',
    'https://127.0.0.1:8766/mcp',
    'http://0.0.0.0:8766/mcp',
    'http://127.0.0.1:8766/other',
    'http://user:secret@127.0.0.1:8766/mcp',
    'http://127.0.0.1:8766/mcp?redirect=1'
  ]) {
    assert.throws(() => parseSkydiveEndpoint('url: "' + url + '"'));
  }
});

test('Skydive mapping exposes only PocketPC read/input tools and preserves upstream focus safety', () => {
  assert.deepEqual(mapWindowsSkydiveToolCall('mouse_click', {
    x: 20, y: 30, button: 'right', click_count: 1
  }), {
    name: 'mouse',
    arguments: { monitor: 1, action: 'click', x: 20, y: 30, button: 'right', observe: 'none' }
  });
  assert.deepEqual(mapWindowsSkydiveToolCall('mouse_drag', {
    from_x: 1, from_y: 2, to_x: 30, to_y: 40, button: 'left'
  }), {
    name: 'mouse',
    arguments: {
      monitor: 1, action: 'drag',
      path: [{ x: 1, y: 2 }, { x: 30, y: 40 }],
      observe: 'none'
    }
  });
  assert.deepEqual(mapWindowsSkydiveToolCall('key_press', {
    key: 'l', modifiers: ['ctrl', 'shift']
  }), {
    name: 'keyboard',
    arguments: { monitor: 1, action: 'keypress', keys: ['CTRL', 'SHIFT', 'L'], observe: 'none' }
  });
  assert.throws(() => mapWindowsSkydiveToolCall('mouse_drag', {
    from_x: 1, from_y: 2, to_x: 3, to_y: 4, button: 'right'
  }), /left-button only/);
  assert.throws(() => mapWindowsSkydiveToolCall('key_press', { key: 'Escape' }), /reserved/);
  assert.throws(() => mapWindowsSkydiveToolCall('dom', {}), /not enabled/);
});

test('Skydive adapter authenticates locally, primes screenshot context and maps safe tools', async (t) => {
  const calls = [];
  const server = createServer(async (request, response) => {
    assert.equal(request.url, '/mcp');
    assert.equal(request.headers.authorization, 'Bearer ' + TOKEN);
    let body = '';
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body);
    calls.push(message);
    if (message.method === 'notifications/initialized') {
      response.writeHead(202);
      response.end();
      return;
    }
    if (message.method === 'initialize') {
      sendJson(response, 200, {
        jsonrpc: '2.0', id: message.id,
        result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'windows-skydive', version: '0.2.3' } }
      });
      return;
    }
    if (message.method === 'tools/list') {
      sendJson(response, 200, {
        jsonrpc: '2.0', id: message.id,
        result: { tools: [{ name: 'AX' }, { name: 'system_info' }, { name: 'screenshot' }, { name: 'mouse' }, { name: 'keyboard' }, { name: 'dom' }] }
      });
      return;
    }
    if (message.method === 'tools/call') {
      const result = message.params.name === 'screenshot'
        ? { content: [{ type: 'image', mimeType: 'image/jpeg', data: 'c2NyZWVuc2hvdA==' }] }
        : { content: [{ type: 'text', text: 'action accepted' }] };
      sendJson(response, 200, { jsonrpc: '2.0', id: message.id, result });
      return;
    }
    sendJson(response, 200, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unsupported method' } });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const fixture = await makeFixture(t);
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/mcp';
  await writeFile(fixture.configPath, '  windows_gui:\n    url: "' + endpoint + '"\n');
  const client = new WindowsSkydiveMcpClient({ env: fixture.env });
  t.after(() => client.disconnect());

  const status = await client.connect();
  assert.equal(status.connected, true);
  assert.equal(status.endpoint, '127.0.0.1:' + server.address().port + '/mcp');
  assert.deepEqual(status.tools, [
    'screenshot', 'get_window_list', 'get_accessibility_tree',
    'find_accessibility_control', 'activate_window', 'click_accessibility_control',
    'mouse_move', 'mouse_drag', 'mouse_click', 'type_text', 'key_press'
  ]);
  const initialScreenshot = calls.find((call) => call.method === 'tools/call');
  assert.deepEqual(initialScreenshot.params, { name: 'screenshot', arguments: { monitor: 1 } });

  const image = await client.callTool('screenshot', {});
  assert.equal(image.content[0].data, 'c2NyZWVuc2hvdA==');
  await client.callTool('get_window_list', {});
  await client.callTool('get_accessibility_tree', { window_ref: 'w2' });
  await client.callTool('find_accessibility_control', {
    window_ref: 'w2', role: 'button', name_contains: 'Save'
  });
  await client.callTool('activate_window', { window_ref: 'w2' });
  await client.callTool('click_accessibility_control', { control_ref: 'r12' });
  await client.callTool('mouse_move', { x: 15, y: 22 });
  await client.callTool('mouse_click', { x: 15, y: 22, button: 'left', click_count: 2 });
  await client.callTool('mouse_drag', { from_x: 15, from_y: 22, to_x: 50, to_y: 60, button: 'left' });
  await client.callTool('type_text', { text: 'PocketPC' });
  await client.callTool('key_press', { key: 'Enter', modifiers: ['ctrl'] });

  const toolCalls = calls.filter((call) => call.method === 'tools/call').slice(1);
  assert.deepEqual(toolCalls.map((call) => call.params.name), [
    'screenshot', 'AX', 'AX', 'AX', 'AX', 'AX', 'mouse', 'mouse', 'mouse', 'keyboard', 'keyboard'
  ]);
  assert.deepEqual(toolCalls[2].params.arguments, { mode: 'observe', window_ref: 'w2', observe: 'tree' });
  assert.deepEqual(toolCalls[3].params.arguments, { mode: 'find', window_ref: 'w2', query: { role: 'button', name_contains: 'Save' } });
  assert.deepEqual(toolCalls[4].params.arguments, { mode: 'act', actions: [{ type: 'activate', ref: 'w2' }] });
  assert.deepEqual(toolCalls[5].params.arguments, { mode: 'act', actions: [{ type: 'click', ref: 'r12' }] });
  assert.deepEqual(toolCalls[8].params.arguments.path, [
    { x: 15, y: 22 }, { x: 50, y: 60 }
  ]);
  assert.deepEqual(toolCalls[10].params.arguments.keys, ['CTRL', 'ENTER']);
  await assert.rejects(client.callTool('find_accessibility_control', { window_ref: 'w2', query: { role: 'button' } }), /Unsupported argument/);
  await assert.rejects(client.callTool('click_accessibility_control', { control_ref: 'w2' }), /current Skydive control reference/);
  await assert.rejects(client.callTool('run_command', {}), /not enabled/);
  await client.disconnect();
  assert.equal(client.getStatus().connected, false);
});

test('Skydive adapter rejects a remote MCP URL before sending credentials', async (t) => {
  const fixture = await makeFixture(t, { urlHost: '192.168.1.10' });
  let calls = 0;
  const client = new WindowsSkydiveMcpClient({
    env: fixture.env,
    fetchImpl: async () => { calls += 1; throw new Error('unexpected network call'); }
  });
  await assert.rejects(client.connect(), /local-only HTTP MCP endpoint/);
  assert.equal(calls, 0);
  assert.equal(client.getStatus().connected, false);
});

test('uses the documented Windows LOCALAPPDATA Skydive config and token paths', async (t) => {
  const localAppData = await mkdtemp(join(tmpdir(), 'pocketpc-skydive-localappdata-'));
  const settingsDirectory = join(localAppData, 'GUI-Owl-MCP');
  await (await import('node:fs/promises')).mkdir(settingsDirectory, { recursive: true });
  await writeFile(join(settingsDirectory, 'windows_gui.yaml'),
    '  windows_gui:\n    url: "http://127.0.0.1:8766/mcp"\n');
  await writeFile(join(settingsDirectory, 'hermes-token.txt'), TOKEN);
  t.after(() => rm(localAppData, { recursive: true, force: true }));

  const requests = [];
  const fakeFetch = async (url, options) => {
    requests.push({ url: String(url), authorization: options.headers.authorization });
    const message = options.body ? JSON.parse(options.body) : {};
    if (message.method === 'notifications/initialized') {
      return new Response('', { status: 202 });
    }
    const result = message.method === 'initialize'
      ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'windows-skydive', version: '0.2.3' } }
      : message.method === 'tools/list'
        ? { tools: [{ name: 'AX' }, { name: 'screenshot' }, { name: 'mouse' }, { name: 'keyboard' }] }
        : { content: [{ type: 'image', mimeType: 'image/jpeg', data: 'c2NyZWVuc2hvdA==' }] };
    return new Response(JSON.stringify({
      jsonrpc: '2.0',
      id: message.id,
      result
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = new WindowsSkydiveMcpClient({
    env: { LOCALAPPDATA: localAppData },
    fetchImpl: fakeFetch
  });
  t.after(() => client.disconnect());

  const status = await client.connect();
  assert.equal(status.connected, true);
  assert.equal(status.endpoint, '127.0.0.1:8766/mcp');
  assert.ok(requests.length >= 3);
  assert.ok(requests.every((request) => request.url === 'http://127.0.0.1:8766/mcp'));
  assert.ok(requests.every((request) => request.authorization === 'Bearer ' + TOKEN));
});

test('AX controls accept only current window/control references and bounded find queries', async () => {
  const { validateToolArguments, accessForTool } = await import('../src/protocol.mjs');
  assert.equal(accessForTool('get_accessibility_tree'), 'read');
  assert.equal(accessForTool('find_accessibility_control'), 'read');
  assert.equal(accessForTool('activate_window'), 'write');
  assert.equal(accessForTool('click_accessibility_control'), 'write');
  assert.deepEqual(validateToolArguments('find_accessibility_control', {
    window_ref: 'w2', role: 'button', name_contains: 'Save'
  }), { window_ref: 'w2', query: { role: 'button', name_contains: 'Save' } });
  assert.throws(() => validateToolArguments('get_accessibility_tree', { window_ref: 'r12' }));
  assert.throws(() => validateToolArguments('find_accessibility_control', { window_ref: 'w2' }));
  assert.throws(() => validateToolArguments('find_accessibility_control', {
    window_ref: 'w2', name_contains: 'x'.repeat(121)
  }));
  assert.throws(() => validateToolArguments('click_accessibility_control', { control_ref: 'w2' }));
  assert.throws(() => validateToolArguments('activate_window', { window_ref: 'window 2' }));
});
