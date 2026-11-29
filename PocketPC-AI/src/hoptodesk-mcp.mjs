import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

const PROTOCOL_VERSION = '2024-11-05';
const SUPPORTED_TOOLS = new Set([
  'screenshot', 'get_window_list', 'mouse_move', 'mouse_drag',
  'mouse_click', 'type_text', 'key_press'
]);

function adaptMouseDragArguments(args, schema) {
  const properties = schema?.properties;
  if (!properties || typeof properties !== 'object') return { ...args };
  const groups = [
    ['from_x', ['from_x', 'start_x', 'x1', 'startX']],
    ['from_y', ['from_y', 'start_y', 'y1', 'startY']],
    ['to_x', ['to_x', 'end_x', 'x2', 'endX']],
    ['to_y', ['to_y', 'end_y', 'y2', 'endY']]
  ];
  const mapped = {};
  for (const [sourceName, candidates] of groups) {
    const targetName = candidates.find((candidate) => Object.hasOwn(properties, candidate));
    if (!targetName) {
      throw new Error('The installed HopToDesk mouse_drag schema has no compatible ' + sourceName + ' field');
    }
    mapped[targetName] = args[sourceName];
  }
  const buttonName = ['button', 'mouse_button'].find((candidate) =>
    Object.hasOwn(properties, candidate));
  if (buttonName) mapped[buttonName] = args.button || 'left';
  const durationName = ['duration_ms', 'durationMs', 'duration'].find((candidate) =>
    Object.hasOwn(properties, candidate));
  if (durationName) mapped[durationName] = 250;
  for (const requiredName of schema.required || []) {
    if (!Object.hasOwn(mapped, requiredName)) {
      throw new Error('The installed HopToDesk mouse_drag schema requires unsupported field: ' + requiredName);
    }
  }
  return mapped;
}

function candidateConfigPaths() {
  const paths = [];
  if (process.env.HOPTODESK_MCP_CONFIG) paths.push(process.env.HOPTODESK_MCP_CONFIG);
  const appData = process.env.APPDATA;
  const localAppData = process.env.LOCALAPPDATA;
  if (appData) {
    paths.push(join(appData, 'HopToDesk', 'config', 'mcp.json'));
    paths.push(join(appData, 'HopToDesk', 'mcp.json'));
  }
  if (localAppData) paths.push(join(localAppData, 'HopToDesk', 'config', 'mcp.json'));
  paths.push(join(homedir(), '.config', 'hoptodesk', 'mcp.json'));
  return [...new Set(paths)];
}

async function readDiscoveryConfig() {
  for (const path of candidateConfigPaths()) {
    try {
      const config = JSON.parse(await readFile(path, 'utf8'));
      const endpoint = new URL(config.url);
      const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(endpoint.hostname);
      if (!loopback || endpoint.protocol !== 'ws:' ||
          typeof config.token !== 'string' || config.token.length < 16 ||
          config.token.length > 256 || config.mcp_version !== PROTOCOL_VERSION) {
        throw new Error('HopToDesk MCP discovery file has an unsupported or unsafe configuration');
      }
      return { url: endpoint.toString(), token: config.token };
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      if (error instanceof SyntaxError) {
        throw new Error('HopToDesk MCP discovery file is not valid JSON');
      }
      throw error;
    }
  }
  throw new Error('HopToDesk MCP config not found. Set HOPTODESK_MCP_CONFIG to its mcp.json path.');
}

export class HopToDeskMcpClient {
  #socket = null;
  #pending = new Map();
  #nextId = 1;
  #tools = new Set();
  #toolSchemas = new Map();
  #connectedAt = null;
  #endpoint = null;

  getStatus() {
    return {
      connected: Boolean(this.#socket && this.#socket.readyState === WebSocket.OPEN && this.#connectedAt),
      connectedAt: this.#connectedAt,
      endpoint: this.#endpoint,
      tools: [...this.#tools]
    };
  }

  async connect() {
    if (this.getStatus().connected) return this.getStatus();
    await this.disconnect();

    try {
      const config = await readDiscoveryConfig();
      const socket = new WebSocket(config.url, { handshakeTimeout: 8000 });
      this.#socket = socket;
      this.#endpoint = new URL(config.url).host;

      socket.on('message', (buffer) => this.#handleMessage(buffer));
      socket.on('close', () => {
        this.#connectedAt = null;
        this.#endpoint = null;
        this.#tools.clear();
        this.#rejectPending(new Error('HopToDesk MCP connection closed'));
      });
      socket.on('error', () => {
        this.#rejectPending(new Error('HopToDesk MCP connection error'));
      });

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('HopToDesk MCP connection timed out')), 9000);
        socket.once('open', () => {
          clearTimeout(timer);
          resolve();
        });
        socket.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });

      socket.send(JSON.stringify({ auth: config.token }));
      await this.#request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'PocketPC AI', version: '0.1.0' }
      });
      socket.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
      const result = await this.#request('tools/list', {});
      const supportedTools = Array.isArray(result?.tools)
        ? result.tools.filter((tool) => SUPPORTED_TOOLS.has(tool?.name))
        : [];
      this.#tools = new Set(supportedTools.map((tool) => tool.name));
      this.#toolSchemas = new Map(supportedTools.map((tool) => [
        tool.name,
        tool.inputSchema || tool.input_schema || null
      ]));
      this.#connectedAt = new Date().toISOString();
      return this.getStatus();
    } catch (error) {
      await this.disconnect().catch(() => {});
      throw error;
    }
  }

  async callTool(name, args = {}) {
    if (!SUPPORTED_TOOLS.has(name)) throw new Error('This MCP tool is not enabled in PocketPC AI');
    if (!this.getStatus().connected) throw new Error('Connect HopToDesk MCP before calling a tool');
    if (!this.#tools.has(name)) throw new Error('HopToDesk does not expose the required tool: ' + name);
    const toolArguments = name === 'mouse_drag'
      ? adaptMouseDragArguments(args, this.#toolSchemas.get(name))
      : args;
    const result = await this.#request('tools/call', { name, arguments: toolArguments });
    if (result?.isError) throw new Error('HopToDesk reported that the requested action failed');
    return result;
  }

  async disconnect() {
    const socket = this.#socket;
    this.#socket = null;
    this.#connectedAt = null;
    this.#endpoint = null;
    this.#tools.clear();
    this.#toolSchemas.clear();
    this.#rejectPending(new Error('HopToDesk MCP disconnected'));
    if (socket && socket.readyState < WebSocket.CLOSING) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 500);
        socket.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
        socket.close();
      });
    }
  }

  #request(method, params) {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('HopToDesk MCP socket is not open'));
    }
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(String(id));
        reject(new Error('HopToDesk MCP request timed out: ' + method));
      }, 15000);
      this.#pending.set(String(id), {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  #handleMessage(buffer) {
    let message;
    try { message = JSON.parse(buffer.toString('utf8')); } catch { return; }
    if (message?.id === undefined || message?.id === null) return;
    const pending = this.#pending.get(String(message.id));
    if (!pending) return;
    this.#pending.delete(String(message.id));
    if (message.error) pending.reject(new Error(message.error.message || 'HopToDesk MCP request failed'));
    else pending.resolve(message.result);
  }

  #rejectPending(error) {
    for (const [id, pending] of this.#pending) {
      this.#pending.delete(id);
      pending.reject(error);
    }
  }
}