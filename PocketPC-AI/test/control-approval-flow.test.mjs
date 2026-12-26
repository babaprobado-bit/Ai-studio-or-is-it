import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PermissionBroker } from '../src/permission-broker.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

test('autonomous grants are device-scoped and only authorize allowlisted GUI writes', () => {
  const broker = new PermissionBroker({ automationLeaseMs: 5_000 });
  assert.equal(broker.automationStatus('device-a').active, false);
  const firstLease = broker.startAutomation('device-a');
  assert.equal(firstLease.active, true);
  assert.equal(typeof firstLease.sessionId, 'string');
  assert.equal(broker.automationStatus('device-a').sessionId, firstLease.sessionId);
  assert.throws(() => broker.startAutomation('device-a'), /already active/);
  assert.equal(broker.automationStatus('device-b').active, false);
  assert.throws(
    () => broker.authorizeAutonomousAction('mouse_click', { x: 1, y: 2 }, 'device-b', '', firstLease.sessionId),
    /not enabled/
  );
  assert.throws(
    () => broker.authorizeAutonomousAction('run_command', { command: 'whoami' }, 'device-a', '', firstLease.sessionId)
  );
  assert.throws(
    () => broker.authorizeAutonomousAction('type_text', { text: 'secret' }, 'device-a', 'open settings', firstLease.sessionId)
  );
  assert.throws(
    () => broker.authorizeAutonomousAction('type_text', { text: 'Search' }, 'device-a', 'Search for Wi-Fi'),
    /not enabled/
  );
  const typed = broker.authorizeAutonomousAction('type_text', { text: 'Search' }, 'device-a', 'Search for Wi-Fi', firstLease.sessionId);
  assert.equal(typed.tool, 'type_text');
  const action = broker.authorizeAutonomousAction('mouse_click', { x: 1, y: 2 }, 'device-a', '', firstLease.sessionId);
  assert.equal(action.mode, 'autonomous');
  assert.deepEqual(action.args, { x: 1, y: 2, button: 'left', click_count: 1 });
  assert.equal(broker.automationStatus('device-a').remainingActions, 38);
  for (let index = 0; index < 38; index += 1) {
    broker.authorizeAutonomousAction('mouse_move', { x: index, y: 1 }, 'device-a', '', firstLease.sessionId);
  }
  assert.throws(
    () => broker.authorizeAutonomousAction('mouse_click', { x: 1, y: 2 }, 'device-a', '', firstLease.sessionId),
    /40-action/
  );
  assert.equal(broker.stopAutomation('device-a', firstLease.sessionId).active, false);
  const secondLease = broker.startAutomation('device-a');
  assert.notEqual(secondLease.sessionId, firstLease.sessionId);
  assert.throws(
    () => broker.authorizeAutonomousAction('mouse_click', { x: 1, y: 2 }, 'device-a', '', firstLease.sessionId),
    /not enabled/
  );
  assert.throws(
    () => broker.renewAutomation('device-a', firstLease.sessionId),
    /expired or changed/
  );
  assert.equal(broker.stopAutomation('device-a', firstLease.sessionId).sessionId, secondLease.sessionId);
  assert.equal(broker.automationStatus('device-a').active, true);
  const renewedLease = broker.renewAutomation('device-a', secondLease.sessionId);
  assert.equal(renewedLease.sessionId, secondLease.sessionId);
  assert.equal(renewedLease.active, true);
  broker.stopAutomation('device-a', secondLease.sessionId);
  assert.equal(broker.automationStatus('device-a').active, false);
});
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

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
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error('PocketPC server exited early: ' + stderr());
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error('PocketPC server did not become ready: ' + stderr());
}

async function postJson(baseUrl, pathname, payload = {}) {
  return fetch(baseUrl + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

test('AgentShield HTTP flow keeps proposal, approval and one-time execution separate', async (t) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'pocketpc-control-flow-'));
  const configPath = join(dataDirectory, 'hoptodesk-mcp.json');
  const servicePort = await reservePort();
  let panelPort = await reservePort();
  while (panelPort === servicePort) panelPort = await reservePort();

  const mcpServer = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(mcpServer, 'listening');
  const mcpToken = 'pocketpc-flow-test-token-123456789';
  const toolCalls = [];
  mcpServer.on('connection', (socket) => {
    let authenticated = false;
    socket.on('message', (buffer) => {
      const message = JSON.parse(buffer.toString('utf8'));
      if (Object.hasOwn(message, 'auth')) {
        authenticated = message.auth === mcpToken;
        return;
      }
      if (message.method === 'notifications/initialized') return;
      if (!authenticated) {
        socket.close(1008, 'authentication required');
        return;
      }
      if (message.method === 'initialize') {
        socket.send(JSON.stringify({
          jsonrpc: '2.0', id: message.id,
          result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fake-hoptodesk', version: '1' } }
        }));
      } else if (message.method === 'tools/list') {
        socket.send(JSON.stringify({
          jsonrpc: '2.0', id: message.id,
          result: { tools: [
            { name: 'screenshot' }, { name: 'get_window_list' },
            { name: 'mouse_click' }, { name: 'type_text' }, { name: 'key_press' }
          ] }
        }));
      } else if (message.method === 'tools/call') {
        toolCalls.push(message.params);
        socket.send(JSON.stringify({
          jsonrpc: '2.0', id: message.id,
          result: { content: [{ type: 'text', text: 'mock action acknowledged' }] }
        }));
      }
    });
  });

  await writeFile(configPath, JSON.stringify({
    mcp_version: '2024-11-05', server: 'hoptodesk-mcp', version: '1.0.0',
    transport: 'websocket', url: 'ws://127.0.0.1:' + mcpServer.address().port,
    port: mcpServer.address().port, token: mcpToken, pid: process.pid
  }));

  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(servicePort),
      LOCAL_PANEL_PORT: String(panelPort),
      POCKETPC_DATA_DIR: dataDirectory,
      HOPTODESK_MCP_CONFIG: configPath
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let errorOutput = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { errorOutput = (errorOutput + chunk).slice(-5000); });

  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), delay(2500)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    for (const socket of mcpServer.clients) socket.terminate();
    await new Promise((resolve) => mcpServer.close(resolve));
    await rm(dataDirectory, { recursive: true, force: true });
  });

  await waitForHealth(child, 'http://127.0.0.1:' + servicePort + '/api/health', () => errorOutput);
  const panelUrl = 'http://127.0.0.1:' + panelPort;

  const connectResponse = await postJson(panelUrl, '/api/connect/hoptodesk');
  assert.equal(connectResponse.status, 200);
  assert.equal((await connectResponse.json()).connection.connected, true);

  const invalidResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'run_command', args: { command: 'whoami' }
  });
  assert.equal(invalidResponse.status, 400);
  assert.equal(toolCalls.length, 0);

  const proposalResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'mouse_click', args: { x: 120, y: 80, button: 'left' }
  });
  assert.equal(proposalResponse.status, 201);
  const proposal = (await proposalResponse.json()).proposal;
  assert.equal(proposal.status, 'pending');
  assert.equal(toolCalls.length, 0, 'proposal must not call the remote desktop tool');

  const executeBeforeApproval = await postJson(panelUrl, `/api/actions/${proposal.id}/execute`);
  assert.equal(executeBeforeApproval.status, 500);
  assert.equal(toolCalls.length, 0, 'unapproved action must not execute');

  const missingConfirmation = await postJson(panelUrl, `/api/actions/${proposal.id}/approve`, { confirm: false });
  assert.equal(missingConfirmation.status, 500);
  const pendingAfterRejectedConfirmation = await fetch(panelUrl + '/api/session');
  assert.equal((await pendingAfterRejectedConfirmation.json()).pendingApprovals.length, 1);
  assert.equal(toolCalls.length, 0);

  const approveResponse = await postJson(panelUrl, `/api/actions/${proposal.id}/approve`, { confirm: true });
  assert.equal(approveResponse.status, 200);
  assert.equal((await approveResponse.json()).proposal.status, 'approved');
  const sessionAfterApproval = await fetch(panelUrl + '/api/session');
  assert.equal((await sessionAfterApproval.json()).approvedActions.length, 1);
  assert.equal(toolCalls.length, 0, 'approval must not itself execute the action');

  const executeResponse = await postJson(panelUrl, `/api/actions/${proposal.id}/execute`);
  assert.equal(executeResponse.status, 200);
  const executed = await executeResponse.json();
  assert.equal(executed.action.status, 'executed');
  assert.equal(executed.action.tool, 'mouse_click');
  assert.equal(executed.result.text, 'mock action acknowledged');
  assert.equal(toolCalls.length, 1);
  assert.deepEqual(toolCalls[0], {
    name: 'mouse_click', arguments: { x: 120, y: 80, button: 'left', click_count: 1 }
  });

  const replayResponse = await postJson(panelUrl, `/api/actions/${proposal.id}/execute`);
  assert.equal(replayResponse.status, 500);
  assert.equal(toolCalls.length, 1, 'consumed approval must not be replayed');

  const deniedProposalResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'type_text', args: { text: 'sample text' }
  });
  assert.equal(deniedProposalResponse.status, 201);
  const deniedProposal = (await deniedProposalResponse.json()).proposal;
  const denyResponse = await postJson(panelUrl, `/api/actions/${deniedProposal.id}/deny`);
  assert.equal(denyResponse.status, 200);
  assert.equal((await denyResponse.json()).proposal.status, 'denied');
  const deniedExecuteResponse = await postJson(panelUrl, `/api/actions/${deniedProposal.id}/execute`);
  assert.equal(deniedExecuteResponse.status, 500);
  assert.equal(toolCalls.length, 1, 'denied action must never reach MCP');

  const startAutomationResponse = await postJson(panelUrl, '/api/automation/start');
  assert.equal(startAutomationResponse.status, 200);
  const automationLease = await startAutomationResponse.json();
  assert.equal(automationLease.active, true);
  assert.equal(typeof automationLease.sessionId, 'string');
  const overlappingStartResponse = await postJson(panelUrl, '/api/automation/start');
  assert.equal(overlappingStartResponse.status, 409);
  const activeSession = await fetch(panelUrl + '/api/session');
  assert.equal((await activeSession.json()).automation.active, true);

  const autonomousResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'mouse_click', args: { x: 240, y: 160, button: 'left' }, autonomous: true,
    task: 'Open the network settings',
    automationId: automationLease.sessionId
  });
  assert.equal(autonomousResponse.status, 200);
  const autonomousResult = await autonomousResponse.json();
  assert.equal(autonomousResult.action.status, 'executed');
  assert.equal(autonomousResult.action.mode, 'autonomous');
  assert.equal(toolCalls.length, 2, 'granted autonomous action executes without an approval proposal');

  const stopWithoutSessionResponse = await postJson(panelUrl, '/api/automation/stop');
  assert.equal(stopWithoutSessionResponse.status, 400);
  const stopAutomationResponse = await postJson(panelUrl, '/api/automation/stop', { sessionId: automationLease.sessionId });
  assert.equal(stopAutomationResponse.status, 200);
  assert.equal((await stopAutomationResponse.json()).active, false);
  const inactiveSession = await fetch(panelUrl + '/api/session');
  assert.equal((await inactiveSession.json()).automation.active, false);

  const noGrantAutonomousResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'mouse_click', args: { x: 300, y: 180, button: 'left' }, autonomous: true
  });
  assert.equal(noGrantAutonomousResponse.status, 403);
  assert.equal(toolCalls.length, 2, 'stopped autonomous grants must not execute');
  const secondAutomationResponse = await postJson(panelUrl, '/api/automation/start');
  const secondAutomationLease = await secondAutomationResponse.json();
  assert.notEqual(secondAutomationLease.sessionId, automationLease.sessionId);
  const renewAutomationResponse = await postJson(panelUrl, '/api/automation/renew', { sessionId: secondAutomationLease.sessionId });
  assert.equal(renewAutomationResponse.status, 200);
  assert.equal((await renewAutomationResponse.json()).sessionId, secondAutomationLease.sessionId);
  const staleRenewResponse = await postJson(panelUrl, '/api/automation/renew', { sessionId: automationLease.sessionId });
  assert.equal(staleRenewResponse.status, 403);
  const staleStopResponse = await postJson(panelUrl, '/api/automation/stop', { sessionId: automationLease.sessionId });
  assert.equal(staleStopResponse.status, 200);
  assert.equal((await staleStopResponse.json()).sessionId, secondAutomationLease.sessionId);
  const staleActionResponse = await postJson(panelUrl, '/api/actions/propose', {
    tool: 'mouse_click', args: { x: 12, y: 18 }, autonomous: true,
    task: 'Open network settings', automationId: automationLease.sessionId
  });
  assert.equal(staleActionResponse.status, 403);
  assert.equal(toolCalls.length, 2, 'an action from a stale automation session must not execute');
  await postJson(panelUrl, '/api/automation/stop', { sessionId: secondAutomationLease.sessionId });

  const disconnectLeaseResponse = await postJson(panelUrl, '/api/automation/start');
  const disconnectLease = await disconnectLeaseResponse.json();
  assert.equal(disconnectLease.active, true);
  const disconnectResponse = await postJson(panelUrl, '/api/disconnect');
  assert.equal(disconnectResponse.status, 200);
  const disconnectedState = await disconnectResponse.json();
  assert.equal(disconnectedState.automation.active, false);
  assert.equal((await (await fetch(panelUrl + '/api/session')).json()).automation.active, false);
});
