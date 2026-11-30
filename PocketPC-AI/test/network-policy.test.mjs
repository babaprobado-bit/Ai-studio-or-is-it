import test from 'node:test';
import assert from 'node:assert/strict';
import { isRequestAllowed } from '../src/network-policy.mjs';

test('desktop AI Studio can call the loopback PocketPC panel without enabling Wi-Fi', () => {
  const request = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:8788', origin: 'https://aistudio.local', 'sec-fetch-site': 'cross-site' }
  };
  assert.equal(isRequestAllowed(request, false, {
    lanMode: false, port: 8787, localPanelPort: 8788, allowedOrigins: ['https://aistudio.local']
  }), true);
});

test('the desktop-only PocketPC panel rejects private Wi-Fi clients', () => {
  const request = {
    socket: { remoteAddress: '192.168.1.40' },
    headers: { host: '192.168.1.20:8788', origin: 'https://aistudio.local' }
  };
  assert.equal(isRequestAllowed(request, false, {
    lanMode: true, port: 8787, localPanelPort: 8788,
    localIPv4Addresses: ['192.168.1.20'], allowedOrigins: ['https://aistudio.local']
  }), false);
});

test('paired Android clients still use the private-network HTTPS endpoint', () => {
  const request = {
    socket: { remoteAddress: '192.168.1.40' },
    headers: { host: '192.168.1.20:8787' }
  };
  assert.equal(isRequestAllowed(request, true, {
    lanMode: true, port: 8787, localPanelPort: 8788, localIPv4Addresses: ['192.168.1.20']
  }), true);
});
