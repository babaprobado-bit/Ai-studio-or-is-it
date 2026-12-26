import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { validateToolArguments } from './protocol.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const REQUIRED_UPSTREAM_TOOLS = ['AX', 'screenshot', 'mouse', 'keyboard'];
const NORMALIZED_TOOLS = Object.freeze([
  'screenshot',
  'get_window_list',
  'get_accessibility_tree',
  'find_accessibility_control',
  'activate_window',
  'click_accessibility_control',
  'mouse_move',
  'mouse_drag',
  'mouse_click',
  'type_text',
  'key_press'
]);
const KEY_TRANSLATIONS = Object.freeze({
  Enter: 'ENTER',
  Return: 'ENTER',
  Tab: 'TAB',
  Space: 'SPACE',
  Backspace: 'BACKSPACE',
  Delete: 'DELETE',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PAGEUP',
  PageDown: 'PAGEDOWN'
});
const MODIFIER_TRANSLATIONS = Object.freeze({
  ctrl: 'CTRL',
  alt: 'ALT',
  shift: 'SHIFT',
  meta: 'WIN'
});

function resolveDiscoveryPaths(env) {
  const localAppData = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  const defaultDirectory = join(localAppData, 'GUI-Owl-MCP');
  return {
    configPath: env.WINDOWS_SKYDIVE_CONFIG_FILE || join(defaultDirectory, 'windows_gui.yaml'),
    tokenPath: env.WINDOWS_SKYDIVE_TOKEN_FILE || join(defaultDirectory, 'hermes-token.txt')
  };
}

export function parseSkydiveEndpoint(configText) {
  if (typeof configText !== 'string' || configText.length > 64 * 1024) {
    throw new TypeError('Windows Skydive configuration is missing or too large');
  }
  const match = configText.match(/^\s*url\s*:\s*["']?([^"' \t\r\n]+)["']?\s*$/m);
  if (!match) throw new Error('Windows Skydive URL was not found in windows_gui.yaml');

  let endpoint;
  try {
    endpoint = new URL(match[1]);
  } catch {
    throw new Error('Windows Skydive URL is invalid');
  }
  const localHosts = new Set(['127.0.0.1']);
  if (
    endpoint.protocol !== 'http:' ||
    !localHosts.has(endpoint.hostname.toLowerCase()) ||
    endpoint.pathname !== '/mcp' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !endpoint.port ||
    Number(endpoint.port) < 1024 ||
    Number(endpoint.port) > 65535
  ) {
    throw new Error('Windows Skydive must use its default local-only HTTP MCP endpoint (127.0.0.1)');
  }
  return endpoint;
}

function normalizeKey(key) {
  if (key === 'Escape') {
    throw new TypeError('Escape is reserved for the Windows Skydive stop control');
  }
  if (Object.hasOwn(KEY_TRANSLATIONS, key)) return KEY_TRANSLATIONS[key];
  if (/^[a-zA-Z0-9]$/.test(key)) return key.toUpperCase();
  if (/^F([1-9]|1[0-2])$/.test(key)) return key;
  throw new TypeError('This key is not supported by Windows Skydive');
}

function mapToolCall(tool, args) {
  const safe = validateToolArguments(tool, args);
  switch (tool) {
    case 'screenshot':
      return { name: 'screenshot', arguments: { monitor: 1 } };
    case 'get_window_list':
      return { name: 'AX', arguments: { mode: 'apps' } };
    case 'get_accessibility_tree':
      return {
        name: 'AX',
        arguments: { mode: 'observe', window_ref: safe.window_ref, observe: 'tree' }
      };
    case 'find_accessibility_control':
      return {
        name: 'AX',
        arguments: { mode: 'find', window_ref: safe.window_ref, query: safe.query }
      };
    case 'activate_window':
      return {
        name: 'AX',
        arguments: { mode: 'act', actions: [{ type: 'activate', ref: safe.window_ref }] }
      };
    case 'click_accessibility_control':
      return {
        name: 'AX',
        arguments: { mode: 'act', actions: [{ type: 'click', ref: safe.control_ref }] }
      };
    case 'mouse_move':
      return {
        name: 'mouse',
        arguments: { monitor: 1, action: 'move', x: safe.x, y: safe.y, observe: 'none' }
      };
    case 'mouse_click':
      if (safe.click_count === 2 && safe.button !== 'left') {
        throw new TypeError('Windows Skydive supports double-click only with the left mouse button');
      }
      return {
        name: 'mouse',
        arguments: {
          monitor: 1,
          action: safe.click_count === 2 ? 'double_click' : 'click',
          x: safe.x,
          y: safe.y,
          ...(safe.click_count === 1 ? { button: safe.button } : {}),
          observe: 'none'
        }
      };
    case 'mouse_drag':
      if (safe.button !== 'left') {
        throw new TypeError('Windows Skydive drag is left-button only');
      }
      return {
        name: 'mouse',
        arguments: {
          monitor: 1,
          action: 'drag',
          path: [
            { x: safe.from_x, y: safe.from_y },
            { x: safe.to_x, y: safe.to_y }
          ],
          observe: 'none'
        }
      };
    case 'type_text':
      return {
        name: 'keyboard',
        arguments: { monitor: 1, action: 'type', text: safe.text, observe: 'none' }
      };
    case 'key_press': {
      const keys = [
        ...safe.modifiers.map((modifier) => MODIFIER_TRANSLATIONS[modifier]),
        normalizeKey(safe.key)
      ];
      if (keys.length > 6) throw new TypeError('Windows Skydive accepts at most six keys per shortcut');
      return {
        name: 'keyboard',
        arguments: { monitor: 1, action: 'keypress', keys, observe: 'none' }
      };
    }
    default:
      throw new TypeError('This MCP tool is not enabled in PocketPC');
  }
}

export class WindowsSkydiveMcpClient {
  #fetch;
  #env;
  #endpoint = null;
  #token = null;
  #connectedAt = null;
  #tools = new Set();
  #nextId = 1;

  constructor({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');
    this.#fetch = fetchImpl;
    this.#env = env;
  }

  getStatus() {
    return {
      connected: Boolean(this.#endpoint && this.#token && this.#connectedAt),
      connectedAt: this.#connectedAt,
      endpoint: this.#endpoint ? this.#endpoint.host + this.#endpoint.pathname : null,
      tools: this.#connectedAt ? [...NORMALIZED_TOOLS] : []
    };
  }

  async #loadConfig() {
    const paths = resolveDiscoveryPaths(this.#env);
    let configText;
    let token;
    try {
      [configText, token] = await Promise.all([
        readFile(paths.configPath, 'utf8'),
        readFile(paths.tokenPath, 'utf8')
      ]);
    } catch {
      throw new Error('Windows Skydive is not configured. Open Skydive, start its server, and keep the local MCP settings enabled.');
    }
    const endpoint = parseSkydiveEndpoint(configText);
    const normalizedToken = token.trim();
    if (
      normalizedToken.length < 32 ||
      normalizedToken.length > 256 ||
      !/^[A-Za-z0-9_-]+$/.test(normalizedToken)
    ) {
      throw new Error('Windows Skydive bearer token is invalid');
    }
    return { endpoint, token: normalizedToken };
  }

  async #post(payload) {
    if (!this.#endpoint || !this.#token) {
      throw new Error('Connect Windows Skydive before calling an MCP tool');
    }
    const response = await this.#fetch(this.#endpoint, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + this.#token,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) {
      throw new Error('Windows Skydive MCP returned HTTP ' + response.status);
    }
    const bodyText = await response.text();
    if (bodyText.length > 24 * 1024 * 1024) {
      throw new Error('Windows Skydive MCP response exceeded the size limit');
    }
    if (!bodyText) return null;
    let message;
    try {
      message = JSON.parse(bodyText);
    } catch {
      throw new Error('Windows Skydive MCP returned invalid JSON');
    }
    if (message?.error) {
      throw new Error(String(message.error.message || 'Windows Skydive MCP request failed').slice(0, 500));
    }
    return message;
  }

  async #request(method, params = {}) {
    const id = this.#nextId++;
    const message = await this.#post({
      jsonrpc: '2.0',
      id,
      method,
      params
    });
    if (!message || message.jsonrpc !== '2.0' || message.id !== id || !Object.hasOwn(message, 'result')) {
      throw new Error('Windows Skydive MCP returned an unexpected JSON-RPC response');
    }
    return message.result;
  }

  async #notify(method, params = {}) {
    const response = await this.#fetch(this.#endpoint, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + this.#token,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) {
      throw new Error('Windows Skydive MCP notification returned HTTP ' + response.status);
    }
    await response.arrayBuffer();
  }

  async connect() {
    if (this.getStatus().connected) return this.getStatus();
    await this.disconnect();
    try {
      const config = await this.#loadConfig();
      this.#endpoint = config.endpoint;
      this.#token = config.token;

      const initialized = await this.#request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'PocketPC', version: '0.2.0' }
      });
      if (typeof initialized?.protocolVersion !== 'string') {
        throw new Error('Windows Skydive MCP initialization was incomplete');
      }
      await this.#notify('notifications/initialized', {});

      const discovery = await this.#request('tools/list', {});
      const names = Array.isArray(discovery?.tools)
        ? discovery.tools.map((tool) => tool?.name).filter((name) => typeof name === 'string')
        : [];
      for (const required of REQUIRED_UPSTREAM_TOOLS) {
        if (!names.includes(required)) {
          throw new Error('Windows Skydive is missing the required MCP tool: ' + required);
        }
      }
      this.#tools = new Set(names);

      // Skydive requires a current screenshot before it accepts GUI input.
      const firstFrame = await this.#request('tools/call', {
        name: 'screenshot',
        arguments: { monitor: 1 }
      });
      if (firstFrame?.isError) {
        throw new Error('Windows Skydive could not capture the primary desktop');
      }
      this.#connectedAt = new Date().toISOString();
      return this.getStatus();
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async callTool(name, args = {}) {
    if (!this.getStatus().connected) {
      throw new Error('Connect Windows Skydive before calling a tool');
    }
    const mapped = mapToolCall(name, args);
    if (!this.#tools.has(mapped.name)) {
      throw new Error('Windows Skydive does not expose the required tool: ' + mapped.name);
    }
    const result = await this.#request('tools/call', mapped);
    if (result?.isError) {
      const text = Array.isArray(result.content)
        ? result.content.filter((item) => item?.type === 'text').map((item) => item.text).join(' ')
        : '';
      throw new Error((text || 'Windows Skydive rejected the requested action').slice(0, 500));
    }
    return result;
  }

  async disconnect() {
    this.#endpoint = null;
    this.#token = null;
    this.#connectedAt = null;
    this.#tools.clear();
  }
}

export { mapToolCall as mapWindowsSkydiveToolCall };
