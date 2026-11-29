import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { HopToDeskMcpClient } from '../src/hoptodesk-mcp.mjs';

test('HopToDesk MCP uses token-first auth and exposes only the safe tool allowlist', async (t) => {
  const token = 'pocketpc-test-token-1234567890';
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');

  const directory = await mkdtemp(join(tmpdir(), 'pocketpc-mcp-'));
  const configPath = join(directory, 'mcp.json');
  const previousConfig = process.env.HOPTODESK_MCP_CONFIG;
  const client = new HopToDeskMcpClient();
  let authenticated = false;
  const calls = [];
  const toolCalls = [];

  server.on('connection', (socket) => {
    socket.on('message', (buffer) => {
      const message = JSON.parse(buffer.toString('utf8'));
      if (Object.hasOwn(message, 'auth')) {
        authenticated = message.auth === token;
        return;
      }
      if (message.method === 'notifications/initialized') return;
      if (!authenticated) {
        socket.close(1008, 'authentication required');
        return;
      }
      calls.push(message.method);
      if (message.method === 'initialize') {
        socket.send(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'test', version: '1' } }
        }));
      } else if (message.method === 'tools/list') {
        socket.send(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            tools: [
              { name: 'screenshot' },
              { name: 'mouse_click' },
              {
                name: 'mouse_drag',
                inputSchema: {
                  type: 'object',
                  properties: {
                    from_x: { type: 'integer' },
                    from_y: { type: 'integer' },
                    to_x: { type: 'integer' },
                    to_y: { type: 'integer' },
                    button: { type: 'string', enum: ['left', 'right', 'middle'] }
                  },
                  required: ['from_x', 'from_y', 'to_x', 'to_y', 'button']
                }
              },
              { name: 'type_text' },
              { name: 'run_command' }
            ]
          }
        }));
      } else if (message.method === 'tools/call') {
        toolCalls.push(message.params);
        socket.send(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: { content: [{ type: 'text', text: 'mock screenshot response' }] }
        }));
      }
    });
  });

  await writeFile(configPath, JSON.stringify({
    mcp_version: '2024-11-05',
    server: 'hoptodesk-mcp',
    version: '1.0.0',
    transport: 'websocket',
    url: 'ws://127.0.0.1:' + server.address().port,
    port: server.address().port,
    token,
    pid: process.pid
  }));
  process.env.HOPTODESK_MCP_CONFIG = configPath;

  t.after(async () => {
    await client.disconnect();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
    if (previousConfig === undefined) delete process.env.HOPTODESK_MCP_CONFIG;
    else process.env.HOPTODESK_MCP_CONFIG = previousConfig;
  });

  const status = await client.connect();
  assert.equal(authenticated, true);
  assert.equal(status.endpoint, '127.0.0.1:' + server.address().port);
  assert.deepEqual(status.tools, ['screenshot', 'mouse_click', 'mouse_drag', 'type_text']);
  assert.deepEqual(calls, ['initialize', 'tools/list']);

  const result = await client.callTool('screenshot', {});
  assert.equal(result.content[0].text, 'mock screenshot response');
  await assert.rejects(
    client.callTool('run_command', { command: 'not allowed' }),
    /not enabled/
  );
  await client.callTool('mouse_drag', {
    from_x: 12, from_y: 24, to_x: 120, to_y: 240, button: 'left'
  });
  assert.deepEqual(toolCalls.at(-1), {
    name: 'mouse_drag',
    arguments: { from_x: 12, from_y: 24, to_x: 120, to_y: 240, button: 'left' }
  });
  assert.deepEqual(calls, ['initialize', 'tools/list', 'tools/call', 'tools/call']);
});