import { createHash, randomBytes } from 'node:crypto';

const OPEN = 1;
const HEX_TICKET = /^[a-f0-9]{64}$/i;

function hash(value) {
  return createHash('sha256').update(value).digest();
}

function send(socket, message) {
  if (socket && socket.readyState === OPEN) socket.send(JSON.stringify(message));
}

function validCandidate(candidate) {
  if (candidate === null) return true;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  if (typeof candidate.candidate !== 'string' || candidate.candidate.length > 4096) return false;
  if (candidate.sdpMid !== undefined && candidate.sdpMid !== null &&
      (typeof candidate.sdpMid !== 'string' || candidate.sdpMid.length > 32)) return false;
  if (candidate.sdpMLineIndex !== undefined && candidate.sdpMLineIndex !== null &&
      (!Number.isInteger(candidate.sdpMLineIndex) || candidate.sdpMLineIndex < 0 || candidate.sdpMLineIndex > 64)) return false;
  if (candidate.usernameFragment !== undefined && candidate.usernameFragment !== null &&
      (typeof candidate.usernameFragment !== 'string' || candidate.usernameFragment.length > 256)) return false;
  return true;
}

export class StreamSignaling {
  #tickets = new Map();
  #sessions = new Map();
  #rates = new WeakMap();

  constructor({ ticketTtlMs = 30_000, maxMessagesPerSecond = 40, now = Date.now } = {}) {
    if (!Number.isInteger(ticketTtlMs) || ticketTtlMs < 1000 || ticketTtlMs > 120_000) {
      throw new RangeError('Ticket lifetime must be between 1 and 120 seconds');
    }
    if (!Number.isInteger(maxMessagesPerSecond) || maxMessagesPerSecond < 5 || maxMessagesPerSecond > 120) {
      throw new RangeError('Invalid signaling rate limit');
    }
    this.ticketTtlMs = ticketTtlMs;
    this.maxMessagesPerSecond = maxMessagesPerSecond;
    this.now = now;
  }

  issueTicket({ role, deviceId }) {
    if (!['host', 'viewer'].includes(role)) throw new TypeError('Invalid stream role');
    if (typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 64) {
      throw new TypeError('A valid paired device ID is required');
    }
    this.#pruneTickets();
    while (this.#tickets.size >= 128) this.#tickets.delete(this.#tickets.keys().next().value);
    const ticket = randomBytes(32).toString('hex');
    this.#tickets.set(hash(ticket).toString('hex'), {
      role, deviceId, expiresAt: this.now() + this.ticketTtlMs
    });
    return ticket;
  }

  consumeTicket(ticket) {
    if (typeof ticket !== 'string' || !HEX_TICKET.test(ticket)) return null;
    const key = hash(ticket).toString('hex');
    const record = this.#tickets.get(key);
    this.#tickets.delete(key);
    if (!record || this.now() >= record.expiresAt) return null;
    return { role: record.role, deviceId: record.deviceId };
  }

  attach(socket, identity) {
    if (!socket || !identity || !['host', 'viewer'].includes(identity.role) ||
        typeof identity.deviceId !== 'string') throw new TypeError('Invalid signaling connection');
    let session = this.#sessions.get(identity.deviceId);
    if (!session) {
      session = { host: null, viewer: null };
      this.#sessions.set(identity.deviceId, session);
    }
    const previous = session[identity.role];
    if (previous && previous !== socket && previous.readyState === OPEN) {
      previous.close(4001, 'A newer connection replaced this one');
    }
    session[identity.role] = socket;
    socket.on('message', (raw) => this.#handleMessage(socket, identity, raw));
    socket.on('close', () => this.#detach(socket, identity));
    socket.on('error', () => this.#detach(socket, identity));
    send(socket, { type: 'connected', role: identity.role });
    if (session.host && session.viewer &&
        session.host.readyState === OPEN && session.viewer.readyState === OPEN) {
      send(session.host, { type: 'peer-ready' });
      send(session.viewer, { type: 'peer-ready' });
    }
  }

  closeDevice(deviceId) {
    const session = this.#sessions.get(deviceId);
    if (session) this.#closeSession(deviceId, session, 4003, 'Device access revoked');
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

  #pruneTickets() {
    const now = this.now();
    for (const [key, ticket] of this.#tickets) {
      if (now >= ticket.expiresAt) this.#tickets.delete(key);
    }
  }

  #handleMessage(socket, identity, raw) {
    const byteLength = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw));
    if (byteLength > 64 * 1024) return socket.close(1009, 'Signaling message too large');
    const now = this.now();
    let rate = this.#rates.get(socket);
    if (!rate || now - rate.startedAt >= 1000) {
      rate = { startedAt: now, count: 0 };
      this.#rates.set(socket, rate);
    }
    rate.count += 1;
    if (rate.count > this.maxMessagesPerSecond) return socket.close(1008, 'Signaling rate limit exceeded');

    let message;
    try {
      message = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
    } catch {
      return socket.close(1007, 'Invalid signaling JSON');
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return socket.close(1008, 'Invalid signaling message');
    }
    const session = this.#sessions.get(identity.deviceId);
    if (!session || session[identity.role] !== socket) return;
    const peer = session[identity.role === 'host' ? 'viewer' : 'host'];

    if (message.type === 'stop') {
      send(peer, { type: 'stop' });
      this.#closeSession(identity.deviceId, session, 4000, 'Stream stopped');
      return;
    }
    if (message.type === 'offer' || message.type === 'answer') {
      const expectedRole = message.type === 'offer' ? 'host' : 'viewer';
      if (identity.role !== expectedRole || typeof message.sdp !== 'string' ||
          message.sdp.length < 1 || message.sdp.length > 48 * 1024) {
        return socket.close(1008, 'Invalid session description');
      }
      send(peer, { type: message.type, sdp: message.sdp });
      return;
    }
    if (message.type === 'candidate') {
      if (!validCandidate(message.candidate)) return socket.close(1008, 'Invalid ICE candidate');
      send(peer, { type: 'candidate', candidate: message.candidate });
      return;
    }
    socket.close(1008, 'Unsupported signaling message');
  }

  #detach(socket, identity) {
    const session = this.#sessions.get(identity.deviceId);
    if (!session || session[identity.role] !== socket) return;
    session[identity.role] = null;
    this.#rates.delete(socket);
    const peer = session[identity.role === 'host' ? 'viewer' : 'host'];
    if (peer && peer.readyState === OPEN) {
      send(peer, { type: 'peer-disconnected' });
      peer.close(4000, 'The other side disconnected');
    }
    if (!session.host && !session.viewer) this.#sessions.delete(identity.deviceId);
  }

  #closeSession(deviceId, session, code, reason) {
    if (this.#sessions.get(deviceId) === session) this.#sessions.delete(deviceId);
    for (const socket of [session.host, session.viewer]) {
      if (socket && socket.readyState === OPEN) {
        try { socket.close(code, reason); } catch {}
      }
    }
    session.host = null;
    session.viewer = null;
  }
}
