import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PairingManager } from '../src/pairing.mjs';

async function makeManager(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'pocketpc-pairing-'));
  const manager = new PairingManager({
    storageFile: join(directory, 'paired-devices.json'),
    ...options
  });
  await manager.initialize();
  t.after(() => rm(directory, { recursive: true, force: true }));
  return { manager, directory };
}

test('a one-time code pairs a device and returns a high-entropy token', async (t) => {
  const { manager } = await makeManager(t);
  const { code } = manager.getPairingInfo();
  const result = await manager.pair({
    code,
    deviceName: 'Android phone',
    remoteAddress: '192.168.1.8'
  });
  assert.equal(result.device.name, 'Android phone');
  assert.equal(typeof result.token, 'string');
  assert.ok(result.token.length >= 40);
  assert.deepEqual(manager.authenticate(result.token), {
    id: result.device.id,
    name: 'Android phone'
  });
  const nextCode = manager.getPairingInfo();
  assert.match(nextCode.code, /^\d{6}$/);
  assert.ok(nextCode.expiresAt > Date.now());
});

test('device registry stores token hashes only and survives restart', async (t) => {
  const { manager, directory } = await makeManager(t);
  const result = await manager.pair({
    code: manager.getPairingInfo().code,
    deviceName: 'Tablet',
    remoteAddress: '192.168.1.9'
  });
  const stored = await readFile(join(directory, 'paired-devices.json'), 'utf8');
  assert.equal(stored.includes(result.token), false);

  const restored = new PairingManager({ storageFile: join(directory, 'paired-devices.json') });
  await restored.initialize();
  assert.equal(restored.authenticate(result.token).name, 'Tablet');
});

test('pairing code is single use and an invalid code does not authorize a device', async (t) => {
  const { manager } = await makeManager(t);
  const code = manager.getPairingInfo().code;
  await assert.rejects(
    manager.pair({ code: '000000', deviceName: 'Unknown', remoteAddress: '192.168.1.2' }),
    /incorrect/
  );
  const paired = await manager.pair({
    code,
    deviceName: 'Known',
    remoteAddress: '192.168.1.2'
  });
  await assert.rejects(
    manager.pair({ code, deviceName: 'Second', remoteAddress: '192.168.1.3' }),
    /expired|incorrect/
  );
  assert.ok(manager.authenticate(paired.token));
});

test('pair attempts are rate limited by source address', async (t) => {
  const { manager } = await makeManager(t, { maxAttempts: 2 });
  const code = manager.getPairingInfo().code;
  await assert.rejects(manager.pair({
    code: '111111', deviceName: 'Bad one', remoteAddress: '192.168.1.4'
  }));
  await assert.rejects(manager.pair({
    code: '222222', deviceName: 'Bad two', remoteAddress: '192.168.1.4'
  }));
  await assert.rejects(manager.pair({
    code, deviceName: 'Blocked', remoteAddress: '192.168.1.4'
  }), /locked/);
});

test('a paired device can revoke itself and lose access', async (t) => {
  const { manager } = await makeManager(t);
  const result = await manager.pair({
    code: manager.getPairingInfo().code,
    deviceName: 'Phone',
    remoteAddress: '192.168.1.5'
  });
  assert.equal(await manager.revokeByToken(result.token), true);
  assert.equal(manager.authenticate(result.token), null);
});

test('the local panel can obtain a fresh code after the previous code expires', async (t) => {
  const { manager } = await makeManager(t, { codeTtlMs: 1000 });
  const first = manager.getPairingInfo();
  await new Promise((resolve) => setTimeout(resolve, 1050));
  const second = manager.getPairingInfo();
  assert.equal(typeof second.code, 'string');
  assert.match(second.code, /^\d{6}$/);
  assert.ok(second.expiresAt > Date.now());
  assert.ok(first.expiresAt < second.expiresAt);
});

test('a successful pairing allows the local panel to request another one-time code', async (t) => {
  const { manager } = await makeManager(t);
  const first = manager.getPairingInfo();
  await manager.pair({
    code: first.code,
    deviceName: 'First phone',
    remoteAddress: '192.168.1.20'
  });
  const next = manager.getPairingInfo();
  assert.equal(typeof next.code, 'string');
  assert.match(next.code, /^\d{6}$/);
  assert.ok(next.expiresAt > Date.now());
});


test('the local panel can rotate a code after the attempt limit is reached', async (t) => {
  const { manager } = await makeManager(t, { maxAttempts: 2 });
  const first = manager.getPairingInfo();
  await assert.rejects(manager.pair({
    code: '111111', deviceName: 'Bad one', remoteAddress: '192.168.1.22'
  }));
  await assert.rejects(manager.pair({
    code: '222222', deviceName: 'Bad two', remoteAddress: '192.168.1.22'
  }));
  const refreshed = manager.getPairingInfo();
  assert.match(refreshed.code, /^\d{6}$/);
  assert.ok(refreshed.expiresAt > Date.now());
  assert.equal(refreshed.attemptsRemaining, 2);
});
