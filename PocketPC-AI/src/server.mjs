import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HopToDeskMcpClient } from './hoptodesk-mcp.mjs';
import { PermissionBroker } from './permission-broker.mjs';
import { validateToolArguments } from './protocol.mjs';
import { getProviderCatalog } from './providers.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8787);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1024 and 65535');
}
const MAX_BODY_BYTES = 32 * 1024;
const mcp = new HopToDeskMcpClient();
const permissions = new PermissionBroker();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  response.end(JSON.stringify(data));
}

function loopbackRequest(request) {
  const address = request.socket.remoteAddress;
  const allowedAddress = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  if (!allowedAddress.includes(address)) return false;

  try {
    const host = new URL('http://' + (request.headers.host || '')).hostname;
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host)) return false;
    const origin = request.headers.origin;
    if (origin) {
      const parsedOrigin = new URL(origin);
      if (!['127.0.0.1', 'localhost', '::1'].includes(parsedOrigin.hostname) ||
          Number(parsedOrigin.port || PORT) !== PORT) return false;
    }
    const fetchSite = request.headers['sec-fetch-site'];
    if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;
    return true;
  } catch {
    return false;
  }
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

async function handleApi(request, response, url) {
  const method = request.method || 'GET';
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(response, 200, { ok: true, product: 'PocketPC AI', version: '0.1.0' });
  }
  if (method === 'GET' && pathname === '/api/providers') {
    return sendJson(response, 200, { providers: getProviderCatalog() });
  }
  if (method === 'GET' && pathname === '/api/session') {
    return sendJson(response, 200, {
      connection: mcp.getStatus(),
      pendingApprovals: permissions.listPending(),
      approvedActions: permissions.listApproved()
    });
  }
  if (method === 'POST' && pathname === '/api/connect/hoptodesk') {
    const state = await mcp.connect();
    return sendJson(response, 200, { connection: state });
  }
  if (method === 'POST' && pathname === '/api/disconnect') {
    await mcp.disconnect();
    return sendJson(response, 200, { connection: mcp.getStatus() });
  }
  if (method === 'POST' && pathname === '/api/read/screenshot') {
    const result = await mcp.callTool('screenshot', {});
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/read/windows') {
    const result = await mcp.callTool('get_window_list', {});
    return sendJson(response, 200, summarizeToolResult(result));
  }
  if (method === 'POST' && pathname === '/api/actions/propose') {
    const body = await readJsonBody(request);
    const args = validateToolArguments(body.tool, body.args || {});
    const proposal = permissions.propose({
      tool: body.tool,
      args,
      requestedBy: 'PocketPC AI UI'
    });
    return sendJson(response, 201, { proposal });
  }

  const approvalMatch = pathname.match(/^\/api\/actions\/([a-f0-9-]+)\/(approve|deny|cancel|execute)$/i);
  if (method === 'POST' && approvalMatch) {
    const [, id, operation] = approvalMatch;
    if (operation === 'approve') {
      const body = await readJsonBody(request);
      const proposal = permissions.approve(id, body.confirm === true);
      return sendJson(response, 200, { proposal });
    }
    if (operation === 'deny') {
      const proposal = permissions.deny(id);
      return sendJson(response, 200, { proposal });
    }
    if (operation === 'cancel') {
      const proposal = permissions.cancel(id);
      return sendJson(response, 200, { proposal });
    }
    const approvedAction = permissions.consume(id);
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
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    });
    response.end(content);
  } catch (error) {
    sendJson(response, error?.code === 'ENOENT' ? 404 : 500, {
      error: error?.code === 'ENOENT' ? 'File not found' : 'Could not serve file'
    });
  }
}

const server = createServer(async (request, response) => {
  if (!loopbackRequest(request)) {
    sendJson(response, 403, { error: 'PocketPC AI local-only endpoint' });
    return;
  }
  try {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      await handleApi(request, response, url);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }
    await serveStatic(request, response, url);
  } catch (error) {
    const status = error.statusCode || (error instanceof TypeError ? 400 : 500);
    sendJson(response, status, {
      error: status === 400 || status === 413 ? error.message : 'Request failed safely'
    });
  }
});

server.listen(PORT, HOST, () => {
  process.stdout.write('PocketPC AI local panel: http://' + HOST + ':' + PORT + '\n');
  process.stdout.write('Remote/LAN access is intentionally disabled until TLS pairing is implemented.\n');
});

async function shutdown() {
  await mcp.disconnect();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);