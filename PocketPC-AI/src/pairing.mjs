import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual
} from 'node:crypto';
import { mkdir, readFile, rename, writeFile, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_PAIR_ATTEMPTS = 5;

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function safeEqual(left, right) {
  const a = digest(left);
  const b = digest(right);
  return timingSafeEqual(a, b);
}

function normalizeDeviceName(value) {
  if (typeof value !== 'string') throw new TypeError('Device name is required');
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 48);
  if (!name) throw new TypeError('Device name is required');
  return name;
}

export class PairingManager {
  #storageFile;
  #devices = [];
  #pairCode = null;
  #expiresAt = 0;
  #attempts = 0;
  #ipAttempts = new Map();

  constructor({ storageFile, codeTtlMs = CODE_TTL_MS, maxAttempts = MAX_PAIR_ATTEMPTS }) {
    if (typeof storageFile !== 'string' || !storageFile) {
      throw new TypeError('A private device storage path is required');
    }
    this.#storageFile = storageFile;
    this.codeTtlMs = codeTtlMs;
    this.maxAttempts = maxAttempts;
  }

  async initialize() {
    await mkdir(dirname(this.#storageFile), { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(this.#storageFile, 'utf8'));
      if (parsed?.version === 1 && Array.isArray(parsed.devices)) {
        this.#devices = parsed.devices.filter((device) =>
          typeof device?.id === 'string' &&
          typeof device?.tokenHash === 'string' &&
          /^[a-f0-9]{64}$/i.test(device.tokenHash) &&
          typeof device?.name === 'string'
        );
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new Error('Device registry could not be read safely');
    }
    this.#rotateCode();
    return this.getPairingInfo();
  }

  getPairingInfo() {
    this.#pruneAttempts();
    if (!this.#pairCode || Date.now() >= this.#expiresAt || this.#attempts >= this.maxAttempts) {
      this.#rotateCode();
    }
    return {
      code: this.#pairCode,
      expiresAt: this.#expiresAt,
      attemptsRemaining: Math.max(0, this.maxAttempts - this.#attempts)
    };
  }

  async pair({ code, deviceName, remoteAddress }) {
    this.#pruneAttempts();
    const address = String(remoteAddress || 'unknown');
    const count = this.#ipAttempts.get(address) || 0;
    if (this.#attempts >= this.maxAttempts || count >= 3) {
      throw Object.assign(new Error('Pairing temporarily locked. Restart the Windows agent to create a new code.'), {
        statusCode: 429
      });
    }
    this.#attempts += 1;
    this.#ipAttempts.set(address, count + 1);

    if (!this.#pairCode || Date.now() >= this.#expiresAt) {
      this.#pairCode = null;
      throw Object.assign(new Error('Pairing code expired. Restart the Windows agent to create a new code.'), {
        statusCode: 410
      });
    }
    if (typeof code !== 'string' || !safeEqual(code, this.#pairCode)) {
      throw Object.assign(new Error('Pairing code is incorrect'), { statusCode: 401 });
    }
    if (this.#devices.length >= 8) {
      throw Object.assign(new Error('Device limit reached. Revoke an old device first.'), {
        statusCode: 409
      });
    }

    const name = normalizeDeviceName(deviceName);
    const token = randomBytes(32).toString('base64url');
    const device = {
      id: randomUUID(),
      name,
      tokenHash: digest(token).toString('hex'),
      createdAt: new Date().toISOString()
    };

    this.#devices.push(device);
    await this.#save();
    this.#pairCode = null;
    this.#expiresAt = 0;
    return {
      token,
      device: {
        id: device.id,
        name: device.name,
        createdAt: device.createdAt
      }
    };
  }

  authenticate(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
    const candidate = digest(token);
    let match = null;
    for (const device of this.#devices) {
      const stored = Buffer.from(device.tokenHash, 'hex');
      if (stored.length === candidate.length && timingSafeEqual(stored, candidate)) {
        match = { id: device.id, name: device.name };
      }
    }
    return match;
  }

  async revoke(deviceId) {
    const before = this.#devices.length;
    this.#devices = this.#devices.filter((device) => device.id !== deviceId);
    if (this.#devices.length === before) return false;
    await this.#save();
    return true;
  }

  async revokeByToken(token) {
    const device = this.authenticate(token);
    if (!device) return false;
    return this.revoke(device.id);
  }

  listDevices() {
    return this.#devices.map(({ id, name, createdAt }) => ({ id, name, createdAt }));
  }

  #rotateCode() {
    this.#pairCode = String(randomInt(100000, 1000000));
    this.#expiresAt = Date.now() + this.codeTtlMs;
    this.#attempts = 0;
    this.#ipAttempts.clear();
  }

  #pruneAttempts() {
    if (Date.now() >= this.#expiresAt) {
      this.#pairCode = null;
      this.#ipAttempts.clear();
    }
  }

  async #save() {
    const temporary = this.#storageFile + '.tmp';
    const payload = JSON.stringify({ version: 1, devices: this.#devices }, null, 2);
    await writeFile(temporary, payload, { encoding: 'utf8', mode: 0o600 });
    try { await chmod(temporary, 0o600); } catch {}
    await rename(temporary, this.#storageFile);
  }
}