import test from 'node:test';
import assert from 'node:assert/strict';
import { createLobbyPayload } from '../src/lobby-payload.mjs';

const fingerprint = 'A'.repeat(64);

test('creates a versioned QR payload with the LAN endpoint, TLS pin and one-time code', () => {
  const payload = new URL(createLobbyPayload({ address: 'https://192.168.1.24:8787', fingerprint, code: '482915' }));
  assert.equal(payload.protocol, 'pocketpc:');
  assert.equal(payload.hostname, 'join');
  assert.equal(payload.searchParams.get('v'), '1');
  assert.equal(payload.searchParams.get('address'), 'https://192.168.1.24:8787');
  assert.equal(payload.searchParams.get('fingerprint'), fingerprint);
  assert.equal(payload.searchParams.get('code'), '482915');
  assert.equal([...payload.searchParams.keys()].length, 4);
});

test('rejects public, insecure, malformed and non-canonical private IPv4 lobby data', () => {
  for (const address of [
    'http://192.168.1.24:8787',
    'https://example.com:8787',
    'https://8.8.8.8:8787',
    'https://192.168.1.24:9999',
    'https://192.168.1.999:8787',
    'https://10.0.0.256:8787',
    'https://172.32.0.1:8787',
    'https://192.168.1.1.2:8787'
  ]) {
    assert.throws(() => createLobbyPayload({ address, fingerprint, code: '482915' }), TypeError);
  }
  assert.throws(() => createLobbyPayload({ address: 'https://192.168.1.24:8787', fingerprint: 'bad', code: '482915' }));
  assert.throws(() => createLobbyPayload({ address: 'https://192.168.1.24:8787', fingerprint, code: '123' }));
});
