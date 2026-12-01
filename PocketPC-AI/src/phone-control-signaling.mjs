import { createHash, randomBytes } from 'node:crypto';

const OPEN = 1;
const TICKET_RE = /^[a-f0-9]{64}$/i;

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function send(socket, message) {
  if (socket && socket.readyState === OPEN) socket.send(JSON.stringify(message));
}

function validFrame(message) {
  return Number.isInteger(message.width) && message.width >= 1 && message.width <= 2400 &&
    Number.isInteger(message.height) && message.height >= 1 && message.height <= 4000 &&
    typeof message.data === 'string' && message.data.length > 0 &&
    message.data.length <= 380_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(message.data);
}

function validInput(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return false;
  if (action.action === 'back') return Object.keys(action).length === 1;
  if (action.action === 'tap') {
    return Number.isFinite(action.x) && Number.isFinite(action.y) &&
      action.x >= 0 && action.x <= 1 && action.y >= 0 && action.y <= 1;
  }
  if (action.action === 'swipe') {
    return ['x1', 'y1', 'x2', 'y2'].every((key) =>
      Number.isFinite(action[key]) && action[key] >= 0 && action[key] <= 1) &&
      Number.isInteger(action.durationMs) && action.durationMs >= 80 && action.durationMs <= 1000;
  }
  if (action.action === 'type_text') {
    return typeof action.text === 'string' && action.text.length > 0 &&
      action.text.length <= 500 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(action.text);
  }
  return false;
}

/**
 * Separate, paired-device-bound channel for Windows -> Android interaction.
 * Phone screenshots flow phone -> PC; a small allowlist of input gestures
 * flows PC -> phone. No shell, arbitrary intents, or background command API.
 */
export class PhoneControlSignaling {
  #tickets = new Map();
  #sessions = new Map();
  #rates = new WeakMap();

  constructor({ ticketTtlMs = 30_000, maxMessagesPerSecond = 12, now = Date.now } = {}) {
    this.ticketTtlMs = ticketTtlMs;
    this.maxMessagesPerSecond = maxMessagesPerSecond;
    this.now = now;
  }

  issueTicket({ role, deviceId }) {
    if (!['phone', 'pc'].includes(role)) throw new TypeError('Invalid phone-control role');
    if (typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 64) {
      throw new TypeError('A valid paired device ID is required');
    }
    this.#prune();
    while (this.#tickets.size >= 128) this.#tickets.delete(this.#tickets.keys().next().value);
    const ticket = randomBytes(32).toString('hex');
    this.#tickets.set(digest(ticket), { role, deviceId, expiresAt: this.now() + this.ticketTtlMs });
    return ticket;
  }

  consumeTicket(ticket) {
    if (typeof ticket !== 'string' || !TICKET_RE.test(ticket)) return null;
    const key = digest(ticket);
    const record = this.#tickets.get(key);
    this.#tickets.delete(key);
    if (!record || this.now() >= record.expiresAt) return null;
    return { role: record.role, deviceId: record.deviceId };
  }

  attach(socket, identity) {
    if (!socket || !identity || !['phone', 'pc'].includes(identity.role) ||
        typeof identity.deviceId !== 'string') throw new TypeError('Invalid phone-control identity');
    let session = this.#sessions.get(identity.deviceId);
    if (!session) {
      session = { phone: null, pc: null };
      this.#sessions.set(identity.deviceId, session);
    }
    const old = session[identity.role];
    if (old && old !== socket && old.readyState === OPEN) old.close(4001, 'A newer control session replaced this one');
    session[identity.role] = socket;
    socket.on('message', (raw) => this.#handle(socket, identity, raw));
    socket.on('close', () => this.#detach(socket, identity));
    socket.on('error', () => this.#detach(socket, identity));
    send(socket, { type: 'connected', role: identity.role });
    if (session.phone?.readyState === OPEN && session.pc?.readyState === OPEN) {
      send(session.phone, { type: 'peer-ready' });
      send(session.pc, { type: 'peer-ready' });
    }
  }

  closeDevice(deviceId) {
    const session = this.#sessions.get(deviceId);
    if (session) this.#closeSession(deviceId, session, 4003, 'Paired device access revoked');
    for (const [key, ticket] of this.#tickets) {
      if (ticket.deviceId === deviceId) this.#tickets.delete(key);
    }
  }

  close() {
    for (const [deviceId, session] of this.#sessions) {
      this.#closeSession(deviceId, session, 1001, 'Server shutting down');
    }
    this.#tickets.clear();
  }

  #prune() {
    const now = this.now();
    for (const [key, ticket] of this.#tickets) {
      if (now >= ticket.expiresAt) this.#tickets.delete(key);
    }
  }

  #handle(socket, identity, raw) {
    const size = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw));
    if (size > 512 * 1024) return socket.close(1009, 'Phone-control message too large');

    const now = this.now();
    let rate = this.#rates.get(socket);
    if (!rate || now - rate.startedAt >= 1000) {
      rate = { startedAt: now, count: 0 };
      this.#rates.set(socket, rate);
    }
    rate.count += 1;
    if (rate.count > this.maxMessagesPerSecond) return socket.close(1008, 'Phone-control rate limit exceeded');

    let message;
    try {
      message = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
    } catch {
      return socket.close(1007, 'Invalid JSON');
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return socket.close(1008, 'Invalid message');
    }
    const session = this.#sessions.get(identity.deviceId);
    if (!session || session[identity.role] !== socket) return;
    const peer = session[identity.role === 'phone' ? 'pc' : 'phone'];

    if (message.type === 'stop') {
      send(peer, { type: 'stop' });
      this.#closeSession(identity.deviceId, session, 4000, 'Phone control stopped');
      return;
    }
    if (message.type === 'phone-frame') {
      if (identity.role !== 'phone' || !validFrame(message)) return socket.close(1008, 'Invalid phone frame');
      send(peer, {
        type: 'phone-frame',
        width: message.width,
        height: message.height,
        data: message.data
      });
      return;
    }
    if (message.type === 'phone-input') {
      if (identity.role !== 'pc' || !validInput(message.action)) return socket.close(1008, 'Invalid phone input');
      send(peer, { type: 'phone-input', action: message.action });
      return;
    }
    socket.close(1008, 'Unsupported phone-control message');
  }

  #detach(socket, identity) {
    const session = this.#sessions.get(identity.deviceId);
    if (!session || session[identity.role] !== socket) return;
    session[identity.role] = null;
    this.#rates.delete(socket);
    const peer = session[identity.role === 'phone' ? 'pc' : 'phone'];
    if (peer && peer.readyState === OPEN) {
      send(peer, { type: 'peer-disconnected' });
      peer.close(4000, 'The other device disconnected');
    }
    if (!session.phone && !session.pc) this.#sessions.delete(identity.deviceId);
  }

  #closeSession(deviceId, session, code, reason) {
    if (this.#sessions.get(deviceId) === session) this.#sessions.delete(deviceId);
    for (const socket of [session.phone, session.pc]) {
      if (socket && socket.readyState === OPEN) {
        try { socket.close(code, reason); } catch {}
      }
    }
    session.phone = null;
    session.pc = null;
  }
}
