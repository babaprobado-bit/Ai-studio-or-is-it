import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIPv4, isRequestAllowed } from '../src/network-policy.mjs';

const options = {
  lanMode: true,
  port: 8787,
  localPanelPort: 8788,
  localIPv4Addresses: ['192.168.1.20']
};

function request({ remoteAddress = '127.0.0.1', host, origin, fetchSite } = {}) {
  const headers = { host };
  if (origin !== undefined) headers.origin = origin;
  if (fetchSite !== undefined) headers['sec-fetch-site'] = fetchSite;
  return { headers, socket: { remoteAddress } };
}

test('the Windows panel works on its separate loopback port in LAN mode', () => {
  const panelRequest = request({
    host: '127.0.0.1:8788',
    origin: 'http://127.0.0.1:8788',
    fetchSite: 'same-origin'
  });
  assert.equal(isRequestAllowed(panelRequest, false, options), true);
});

test('the Windows panel rejects a mismatched origin port', () => {
  const panelRequest = request({
    host: '127.0.0.1:8788',
    origin: 'http://127.0.0.1:8787',
    fetchSite: 'same-origin'
  });
  assert.equal(isRequestAllowed(panelRequest, false, options), false);
});

test('paired phones may reach only the local HTTPS service port', () => {
  const phoneRequest = request({
    remoteAddress: '192.168.1.44',
    host: '192.168.1.20:8787'
  });
  assert.equal(isRequestAllowed(phoneRequest, true, options), true);
  assert.equal(isRequestAllowed(request({
    remoteAddress: '192.168.1.44',
    host: '192.168.1.20:8788'
  }), true, options), false);
});

test('LAN policy rejects public sources, unknown hosts and cross-site browser requests', () => {
  assert.equal(isRequestAllowed(request({
    remoteAddress: '8.8.8.8',
    host: '192.168.1.20:8787'
  }), true, options), false);
  assert.equal(isRequestAllowed(request({
    remoteAddress: '192.168.1.44',
    host: '192.168.1.99:8787'
  }), true, options), false);
  assert.equal(isRequestAllowed(request({
    host: '127.0.0.1:8788',
    origin: 'https://127.0.0.1:8788'
  }), false, options), false);
  assert.equal(isRequestAllowed(request({
    host: '127.0.0.1:8788',
    fetchSite: 'cross-site'
  }), false, options), false);
});

test('private IPv4 validation accepts RFC1918 ranges only', () => {
  for (const address of ['10.1.2.3', '172.16.0.1', '172.31.255.254', '192.168.1.2']) {
    assert.equal(isPrivateIPv4(address), true);
  }
  for (const address of ['172.15.0.1', '172.32.0.1', '169.254.1.2', '8.8.8.8', 'not-an-ip']) {
    assert.equal(isPrivateIPv4(address), false);
  }
});

test('local-only mode does not accept LAN clients', () => {
  const localOnly = { ...options, lanMode: false };
  assert.equal(isRequestAllowed(request({
    host: '127.0.0.1:8787',
    origin: 'http://127.0.0.1:8787'
  }), false, localOnly), true);
  assert.equal(isRequestAllowed(request({
    remoteAddress: '192.168.1.44',
    host: '192.168.1.20:8787'
  }), true, localOnly), false);
});
