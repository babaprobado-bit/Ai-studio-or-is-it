import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { access, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, resolve, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces, hostname } from 'node:os';
import { Bonjour } from 'bonjour-service';
import QRCode from 'qrcode';
import { createLobbyPayload } from './lobby-payload.mjs';
import { PairingManager } from './pairing.mjs';
import { HopToDeskMcpClient } from './hoptodesk-mcp.mjs';
import { WindowsSkydiveMcpClient } from './windows-skydive-mcp.mjs';
import { PermissionBroker } from './permission-broker.mjs';
import { validateToolArguments } from './protocol.mjs';
import { getProviderCatalog } from './providers.mjs';
import { WebSocketServer } from 'ws';
import { StreamSignaling } from './stream-signaling.mjs';
import { PhoneControlSignaling } from './phone-control-signaling.mjs';
import { isLoopbackAddress, isRequestAllowed } from './network-policy.mjs';
import { createAllowedAiStudioOrigins, isAllowedAiStudioOrigin, applyAiStudioCors } from './ai-studio-origin.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_ROOT = resolve(ROOT, 'web');
const LOCAL_STATE_DIR = process.env.POCKETPC_DATA_DIR
  ? resolve(process.env.POCKETPC_DATA_DIR)
  : resolve(ROOT, '.local');
const PORT = Number(process.env.PORT || 8787);
const LOCAL_PANEL_PORT = Number(process.env.LOCAL_PANEL_PORT || 8788);
const LAN_MODE = process.argv.includes('--lan');
const AI_STUDIO_ORIGINS = createAllowedAiStudioOrigins();

if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1024 and 65535');
}
if (!Number.isInteger(LOCAL_PANEL_PORT) || LOCAL_PANEL_PORT < 1024 ||
    LOCAL_PANEL_PORT > 65535 || LOCAL_PANEL_PORT === PORT) {
  throw new Error('LOCAL_PANEL_PORT must be a different port between 1024 and 65535');
}

const MAX_BODY_BYTES = 32 * 1024;
const mcpClients = Object.freeze({
  hoptodesk: new HopToDeskMcpClient(),
  skydive: new WindowsSkydiveMcpClient()
});
let activeMcpProvider = process.env.POCKETPC_CONTROL_PROVIDER === 'hoptodesk'
  ? 'hoptodesk'
  : 'skydive';
const mcp = {
  getStatus() {
    return { ...mcpClients[activeMcpProvider].getStatus(), provider: activeMcpProvider };
  },
  async connect(provider = activeMcpProvider) {
    if (!Object.hasOwn(mcpClients, provider)) {
      throw new TypeError('Unsupported PocketPC control provider');
    }
    if (provider !== activeMcpProvider) {
      await Promise.all(Object.values(mcpClients).map((client) => client.disconnect()));
      activeMcpProvider = provider;
    }
    const status = await mcpClients[activeMcpProvider].connect();
    return { ...status, provider: activeMcpProvider };
  },
  callTool(name, args = {}) {
    return mcpClients[activeMcpProvider].callTool(name, args);
  },
  async disconnect() {
    await Promise.all(Object.values(mcpClients).map((client) => client.disconnect()));
    return this.getStatus();
  }
};
let skydiveProcess = null;
const permissions = new PermissionBroker();
const pairing = new PairingManager({
  storageFile: resolve(LOCAL_STATE_DIR, 'paired-devices.json')
});
const streamSignaling = new StreamSignaling();
const phoneControlSignaling = new PhoneControlSignaling();
const streamWss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
const phoneControlWss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024, perMessageDeflate: false });
const bonjour = LAN_MODE ? new Bonjour({}, (error) => process.stderr.write('PocketPC discovery unavailable: ' + error.message + '\n')) : null;
let lobbyService = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function localIPv4Addresses() {
  const found = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const item of entries || []) {
      if (item.family === 'IPv4' && !item.internal &&
          /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address)) {
        found.push(item.address);
      }
    }
  }
  return [...new Set(found)];
}

function requestAllowed(request, secure) {
  return isRequestAllowed(request, secure, {
    lanMode: LAN_MODE,
    port: PORT,
    localPanelPort: LOCAL_PANEL_PORT,
    localIPv4Addresses: localIPv4Addresses(),
    allowedOrigins: [...AI_STUDIO_ORIGINS]
  });
}

function bearerToken(request) {
  const value = request.headers.authorization;
  if (typeof value !== 'string' || !value.startsWith('Bearer ')) return null;
  return value.slice(7);
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin'
  });
  response.end(JSON.stringify(data));
}

async function readJsonBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new TypeError('JSON request body must be an object');
  }
  return body;
}

function summarizeToolResult(result) {
  const content = Array.isArray(result?.content) ? result.content : [];
  const text = content
    .filter((item) => item?.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('\n')
    .slice(0, 12000);
  const image = content.find((item) =>
    item?.type === 'image' && typeof item.data === 'string' &&
    typeof item.mimeType === 'string' &&
    ['image/png', 'image/jpeg', 'image/webp'].includes(item.mimeType)
  );
  if (image && image.data.length > 18_000_000) {
    throw new Error('Screenshot result exceeded the response limit');
  }
  return {
    text,
    image: image ? { mimeType: image.mimeType, data: image.data } : null
  };
}

function requireLocal(request) {
  if (!isLoopbackAddress(request.socket.remoteAddress)) {
    throw Object.assign(new Error('This endpoint is available only on the Windows computer'), {
      statusCode: 403
    });
  }
}

let LAN_CONFIG = null;

async function handleApi(request, response, url) {
  const method = request.method || 'GET';
  const pathname = url.pathname;
  const remoteAddress = request.socket.remoteAddress || 'unknown';
  const localRequest = isLoopbackAddress(remoteAddress);

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(response, 200, {
      ok: true,
      product: 'PocketPC AI',
      version: '0.2.0',
      mode: LAN_MODE ? 'lan-tls' : 'local'
    });
  }

  if (method === 'POST' && pathname === '/api/pair') {
    if (!LAN_MODE) {
      return sendJson(response, 403, { error: 'Enable the explicit LAN TLS mode on Windows first' });
    }
    const body = await readJsonBody(request);
    const paired = await pairing.pair({
      code: body.code,
      deviceName: body.deviceName,
      remoteAddress
    });
    return sendJson(response, 201, paired);
  }

  if (method === 'GET' && pathname === '/api/lan-info') {
    requireLocal(request);
    const addresses = LAN_MODE ? localIPv4Addresses().map((ip) => 'https://' + ip + ':' + PORT) : [];
    const pairingInfo = LAN_MODE ? pairing.getPairingInfo() : null;
    let qrDataUrl = null;
    if (LAN_MODE && addresses.length && pairingInfo?.code && LAN_CONFIG?.fingerprint) {
      const payload = createLobbyPayload({ address: addresses[0], fingerprint: LAN_CONFIG.fingerprint, code: pairingInfo.code });
      qrDataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 300 });
    }
    return sendJson(response, 200, {
      enabled: LAN_MODE, lobbyName: hostname(), addresses,
      fingerprint: LAN_CONFIG?.fingerprint || null, pairing: pairingInfo, qrDataUrl,
      devices: LAN_MODE ? pairing.listDevices() : []
    });
  }

  if (method === 'POST' && pathname === '/api/device/revoke') {
    requireLocal(request);
    if (!LAN_MODE) {
      return sendJson(response, 403, { error: 'Enable LAN TLS mode first' });
    }
    const body = await readJsonBody(request);
    if (typeof body.deviceId !== 'string' || !body.deviceId) {
      return sendJson(response, 400, { error: 'A device ID is required' });
    }
    const revoked = await pairing.revoke(body.deviceId);
    if (revoked) {
      permissions.stopAutomation(body.deviceId);
      streamSignaling.closeDevice(body.deviceId);
      phoneControlSignaling.closeDevice(body.deviceId);
    }
    return sendJson(response, 200, { revoked });
  }

  if (method === 'POST' && pathname === '/api/stream/phone-viewer-ticket') {
    requireLocal(request);
    if (!LAN_MODE) return sendJson(response, 403, { error: 'Enable HTTPS LAN mode first' });
    const body = await readJsonBody(request);
    if (typeof body.deviceId !== 'string' ||
        !pairing.listDevices().some((device) => device.id === body.deviceId)) {
      return sendJson(response, 404, { error: 'Choose a paired phone first' });
    }
    return sendJson(response, 201, {
      ticket: phoneControlSignaling.issueTicket({ role: 'pc', deviceId: body.deviceId }),
      expiresInMs: 30_000
    });
  }

  if (method === 'POST' && pathname === '/api/stream/host-ticket') {
    requireLocal(request);
    if (!LAN_MODE) return sendJson(response, 403, { error: 'Enable HTTPS LAN mode first' });
    const body = await readJsonBody(request);
    if (typeof body.deviceId !== 'string' ||
        !pairing.listDevices().some((device) => device.id === body.deviceId)) {
      return sendJson(response, 404, { error: 'Choose a paired phone before starting a stream' });
    }
    return sendJson(response, 201, {
      ticket: streamSignaling.issueTicket({ role: 'host', deviceId: body.deviceId }),
      expiresInMs: 30_000
    });
  }

  if (method === 'POST' && pathname === '/api/unpair') {
    const token = bearerToken(request);
    const device = token ? pairing.authenticate(token) : null;
    if (!device || !await pairing.revoke(device.id)) {
      return sendJson(response, 401, { error: 'Device authorization is not valid' });
    }
    permissions.stopAutomation(device.id);
    streamSignaling.closeDevice(device.id);
    phoneControlSignaling.closeDevice(device.id);
    return sendJson(response, 200, { revoked: true });
  }

  const token = bearerToken(request);
  const authenticatedDevice = token ? pairing.authenticate(token) : null;
  if (!localRequest && !authenticatedDevice) {
    return sendJson(response, 401, { error: 'Pair this device with the Windows agent first' });
  }
  const actorId = authenticatedDevice ? authenticatedDevice.id : (localRequest ? 'local' : 'unknown');

  if (method === 'POST' && pathname === '/api/stream/phone-host-ticket') {
    if (!LAN_MODE || localRequest || !authenticatedDevice) {
      return sendJson(response, 403, { error: 'A paired Android phone is required for phone control' });
    }
    return sendJson(response, 201, {
      ticket: phoneControlSignaling.issueTicket({ role: 'phone', deviceId: authenticatedDevice.id }),
      expiresInMs: 30_000
    });
  }

  if (method === 'POST' && pathname === '/api/stream/viewer-ticket') {
    if (!LAN_MODE || localRequest || !authenticatedDevice) {
      return sendJson(response, 403, { error: 'A paired remote phone is required for a live stream' });
    }
    return sendJson(response, 201, {
      ticket: streamSignaling.issueTicket({ role: 'viewer', deviceId: authenticatedDevice.id }),
      expiresInMs: 30_000
    });
  }

  if (method === 'GET' && pathname === '/api/providers') {
    return sendJson(response, 200, { providers: getProviderCatalog().map((provider) => ({ ...provider, active: provider.id === mcp.getStatus().provider })) });
  }
  if (method === 'GET' && pathname === '/api/session') {
    return sendJson(response, 200, {
      connection: mcp.getStatus(),
      pendingApprovals: permissions.listPending(actorId),
      approvedActions: permissions.listApproved(actorId),
      automation: permissions.automationStatus(actorId),
      device: authenticatedDevice
    });
  }
  if (method === 'POST' && pathname === '/api/automation/start') {
    await readJsonBody(request);
    return sendJson(response, 200, permissions.startAutomation(actorId));
  }
  if (method === 'POST' && pathname === '/api/automation/renew') {
    const body = await readJsonBody(request);
    return sendJson(response, 200, permissions.renewAutomation(actorId, body.sessionId));
  }
  if (method === 'POST' && pathname === '/api/automation/stop') {
    const body = await readJsonBody(request);
    if (typeof body.sessionId !== 'string' || !body.sessionId) {
      return sendJson(response, 400, { error: 'An automation session ID is required' });
    }
    return sendJson(response, 200, permissions.stopAutomation(actorId, body.sessionId));
  }
  if (method === 'POST' && pathname === '/api/connect/hoptodesk') {
    const state = await mcp.connect('hoptodesk');
    return sendJson(response, 200, { connection: state });
  }
  if (method === 'POST' && pathname === '/api/connect/skydive') {
    requireLocal(request);
    const state = await mcp.connect('skydive');
    return sendJson(response, 200, { connection: state });
  }
  if (method === 'POST' && pathname === '/api/connect') {
    requireLocal(request);
    const body = await readJsonBody(request);
    const state = await mcp.connect(body.provider);
    return sendJson(response, 200, { connection: state });
  }
  if (method === 'POST' && pathname === '/api/skydive/launch') {
    requireLocal(request);
    if (process.platform !== 'win32') {
      return sendJson(response, 501, { error: 'Windows Skydive can only be launched from the Windows desktop package' });
    }
    const executable = resolve(ROOT, 'third-party', 'Windows-Skydive', 'Windows-Skydive.exe');
    try {
      await access(executable);
    } catch {
      return sendJson(response, 404, { error: 'Windows Skydive is not included in this package' });
    }
    if (skydiveProcess && skydiveProcess.exitCode === null && skydiveProcess.signalCode === null) {
      return sendJson(response, 200, { launched: false, alreadyRunning: true });
    }
    const child = spawn(executable, [], {
      cwd: resolve(ROOT, 'third-party', 'Windows-Skydive'),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    await new Promise((resolveLaunch, rejectLaunch) => {
      const timer = setTimeout(() => rejectLaunch(new Error('Windows Skydive did not start')), 8000);
      child.once('spawn', () => {
        clearTimeout(timer);
        resolveLaunch();
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        rejectLaunch(error);
      });
    });
    child.unref();
    skydiveProcess = child;
    return sendJson(response, 202, { launched: true });
  }
  if (method === 'POST' && pathname === '/api/disconnect') {
    permissions.stopAutomation(actorId);
    await mcp.disconnect();
    return sendJson(response, 200, {
      connection: mcp.getStatus(),
      automation: permissions.automationStatus(actorId)
    });
  }
  if (method === 'POST' && pathname === '/api/read/screenshot') {
    const result = await mcp.callTool('screenshot', {});
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/read/windows') {
    const result = await mcp.callTool('get_window_list', {});
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/read/accessibility/tree') {
    const body = await readJsonBody(request);
    const result = await mcp.callTool('get_accessibility_tree', { window_ref: body.windowRef });
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/read/accessibility/find') {
    const body = await readJsonBody(request);
    const args = {
      window_ref: body.windowRef,
      ...(typeof body.role === 'string' ? { role: body.role } : {}),
      ...(typeof body.nameContains === 'string' ? { name_contains: body.nameContains } : {})
    };
    const result = await mcp.callTool('find_accessibility_control', args);
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/actions/propose') {
    const body = await readJsonBody(request);
    const args = validateToolArguments(body.tool, body.args || {});
    if (body.autonomous === true) {
      const action = permissions.authorizeAutonomousAction(body.tool, args, actorId, body.task, body.automationId);
      const result = await mcp.callTool(action.tool, action.args);
      return sendJson(response, 200, {
        action: { id: action.id, tool: action.tool, status: 'executed', mode: 'autonomous' },
        result: summarizeToolResult(result)
      });
    }
    const proposal = permissions.propose({
      tool: body.tool,
      args,
      requestedBy: authenticatedDevice?.name || 'PocketPC AI UI',
      requestedById: actorId
    });
    return sendJson(response, 201, { proposal });
  }

  const approvalMatch = pathname.match(/^\/api\/actions\/([a-f0-9-]+)\/(approve|deny|cancel|execute)$/i);
  if (method === 'POST' && approvalMatch) {
    const [, id, operation] = approvalMatch;
    if (operation === 'approve') {
      const body = await readJsonBody(request);
      const proposal = permissions.approve(id, body.confirm === true, actorId);
      return sendJson(response, 200, { proposal });
    }
    if (operation === 'deny') {
      const proposal = permissions.deny(id, actorId);
      return sendJson(response, 200, { proposal });
    }
    if (operation === 'cancel') {
      const proposal = permissions.cancel(id, actorId);
      return sendJson(response, 200, { proposal });
    }
    const approvedAction = permissions.consume(id, actorId);
    const result = await mcp.callTool(approvedAction.tool, approvedAction.args);
    return sendJson(response, 200, {
      action: { id: approvedAction.id, tool: approvedAction.tool, status: 'executed' },
      result: summarizeToolResult(result)
    });
  }

  return sendJson(response, 404, { error: 'API endpoint not found' });
}

async function serveStatic(request, response, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400);
    response.end('Bad request');
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (relativePath.includes('\u0000')) {
    response.writeHead(400);
    response.end('Bad request');
    return;
  }

  const filePath = resolve(WEB_ROOT, relativePath);
  const pathFromRoot = relative(WEB_ROOT, filePath);
  if (pathFromRoot.startsWith('..' + sep) || pathFromRoot === '..') {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  try {
    const content = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin'
    });
    response.end(content);
  } catch (error) {
    sendJson(response, error?.code === 'ENOENT' ? 404 : 500, {
      error: error?.code === 'ENOENT' ? 'File not found' : 'Could not serve file'
    });
  }
}

await pairing.initialize();

let server;
const localPanelServer = createHttpServer(routeRequest);
if (LAN_MODE) {
  const configPath = resolve(LOCAL_STATE_DIR, 'lan-config.json');
  try {
    const rawConfig = await readFile(configPath, 'utf8');
    LAN_CONFIG = JSON.parse(rawConfig.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('LAN configuration is missing or invalid. Run tools/setup-lan.ps1 first.');
  }

  if (typeof LAN_CONFIG.pfxPath !== 'string' ||
      typeof LAN_CONFIG.passphrase !== 'string' ||
      typeof LAN_CONFIG.fingerprint !== 'string' ||
      !/^[a-f0-9:]{64,95}$/i.test(LAN_CONFIG.fingerprint)) {
    throw new Error('LAN certificate configuration is invalid');
  }

  const pfx = await readFile(LAN_CONFIG.pfxPath);
  const options = {
    pfx,
    passphrase: LAN_CONFIG.passphrase,
    minVersion: 'TLSv1.2'
  };
  server = createHttpsServer(options, routeRequest);
} else {
  server = createHttpServer(routeRequest);
}

function routeRequest(request, response) {
  const secure = Boolean(request.socket.encrypted);
  const origin = request.headers?.origin || '';
  const localPanelRequest = Number(request.socket.localPort) === LOCAL_PANEL_PORT &&
    isLoopbackAddress(request.socket.remoteAddress);

  if (request.method === 'OPTIONS') {
    const allowed = localPanelRequest &&
      isAllowedAiStudioOrigin(origin, AI_STUDIO_ORIGINS) &&
      applyAiStudioCors(request, response, AI_STUDIO_ORIGINS);
    if (!allowed) return sendJson(response, 403, { error: 'AI Studio origin is not allowed to access the local PocketPC panel' });
    response.writeHead(204, { 'Content-Length': '0' });
    return response.end();
  }

  if (!requestAllowed(request, secure)) {
    return sendJson(response, 403, { error: 'Request rejected by local network policy' });
  }
  if (localPanelRequest && isAllowedAiStudioOrigin(origin, AI_STUDIO_ORIGINS)) {
    applyAiStudioCors(request, response, AI_STUDIO_ORIGINS);
  }

  void (async () => {
    try {
      const url = new URL(request.url || '/', (secure ? 'https' : 'http') + '://localhost');
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url);
        return;
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return sendJson(response, 405, { error: 'Method not allowed' });
      }
      if (!isLoopbackAddress(request.socket.remoteAddress) && !LAN_MODE) {
        return sendJson(response, 403, { error: 'Local-only mode' });
      }
      await serveStatic(request, response, url);
    } catch (error) {
      const status = error.statusCode || (error instanceof TypeError ? 400 : 500);
      sendJson(response, status, {
        error: status === 400 || status === 413 ? error.message : 'Request failed safely'
      });
    }
  })();
}

function rejectUpgrade(socket, status, message) {
  const safeMessage = String(message || 'Upgrade rejected').replace(/[\r\n]/g, ' ');
  socket.write('HTTP/1.1 ' + status + ' ' + safeMessage + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  socket.destroy();
}

function handleStreamUpgrade(request, socket, head) {
  const secure = Boolean(request.socket.encrypted);
  // HTTPS is for paired phones; the HTTP listener is bound only to 127.0.0.1.
  if (!LAN_MODE || !requestAllowed(request, secure)) {
    return rejectUpgrade(socket, 403, 'Forbidden');
  }
  let url;
  try { url = new URL(request.url || '/', (secure ? 'https' : 'http') + '://localhost'); }
  catch { return rejectUpgrade(socket, 400, 'Bad Request'); }
  if (url.pathname === '/api/phone-control/signal') return;
  if (url.pathname !== '/api/stream/signal') return rejectUpgrade(socket, 404, 'Not Found');
  const identity = streamSignaling.consumeTicket(url.searchParams.get('ticket'));
  if (!identity) return rejectUpgrade(socket, 401, 'Invalid or expired stream ticket');
  streamWss.handleUpgrade(request, socket, head, (webSocket) => {
    streamSignaling.attach(webSocket, identity);
  });
}

server.on('upgrade', handleStreamUpgrade);

function handlePhoneControlUpgrade(request, socket, head) {
  const secure = Boolean(request.socket.encrypted);
  if (!LAN_MODE || !requestAllowed(request, secure)) {
    return rejectUpgrade(socket, 403, 'Forbidden');
  }
  let url;
  try { url = new URL(request.url || '/', (secure ? 'https' : 'http') + '://localhost'); }
  catch { return rejectUpgrade(socket, 400, 'Bad Request'); }
  if (url.pathname === '/api/stream/signal') return;
  if (url.pathname !== '/api/phone-control/signal') return rejectUpgrade(socket, 404, 'Not Found');
  const identity = phoneControlSignaling.consumeTicket(url.searchParams.get('ticket'));
  if (!identity) return rejectUpgrade(socket, 401, 'Invalid or expired phone-control ticket');
  phoneControlWss.handleUpgrade(request, socket, head, (webSocket) => {
    phoneControlSignaling.attach(webSocket, identity);
  });
}

server.on('upgrade', handlePhoneControlUpgrade);
localPanelServer?.on('upgrade', handleStreamUpgrade);
localPanelServer?.on('upgrade', handlePhoneControlUpgrade);

const host = LAN_MODE ? '0.0.0.0' : '127.0.0.1';
server.listen(PORT, host, () => {
  process.stdout.write('PocketPC AI panel: ' + (LAN_MODE ? 'HTTPS' : 'HTTP') + ' on port ' + PORT + '\n');
  if (LAN_MODE && bonjour) {
    lobbyService = bonjour.publish({ name: 'PocketPC AI - ' + hostname(), type: 'pocketpcai', port: PORT,
      txt: { version: '1', fingerprint: String(LAN_CONFIG.fingerprint).replace(/:/g, '') } });
    lobbyService.on('error', (error) => process.stderr.write('PocketPC discovery publish failed: ' + error.message + '\n'));
  }
  if (LAN_MODE) {
    process.stdout.write('\nLAN pairing is enabled only for this run.\n');
    for (const address of localIPv4Addresses()) {
      process.stdout.write('Phone address: https://' + address + ':' + PORT + '\n');
    }
    process.stdout.write('TLS certificate SHA-256: ' + LAN_CONFIG.fingerprint + '\n');
    const info = pairing.getPairingInfo();
    process.stdout.write('One-time pairing code: ' + info.code + ' (expires in 5 minutes)\n');
    process.stdout.write('Allow this app through Windows Firewall on Private networks only if prompted.\n');
  } else {
    process.stdout.write('Remote/LAN access is disabled. Use npm run start:lan for TLS pairing.\n');
  }
});

if (localPanelServer) {
  localPanelServer.listen(LOCAL_PANEL_PORT, '127.0.0.1', () => {
    process.stdout.write('Windows desktop panel: http://127.0.0.1:' + LOCAL_PANEL_PORT + '\\n');
  });
}

async function shutdown() {
  streamSignaling.close();
  phoneControlSignaling.close();
  phoneControlWss.close();
  try { lobbyService?.stop(); } catch {}
  try { bonjour?.destroy(); } catch {}
  streamWss.close();
  await mcp.disconnect();
  localPanelServer?.close();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);