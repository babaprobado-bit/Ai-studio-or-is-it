import { isIPv4 } from 'node:net';

const PRIVATE_IPV4 = /^(10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.)/;

function isPrivateIPv4(address) {
  return isIPv4(address) && PRIVATE_IPV4.test(address);
}

export function createLobbyPayload({ address, fingerprint, code }) {
  if (typeof address !== 'string' || address.length > 160) throw new TypeError('Lobby address is invalid');
  const endpoint = new URL(address);
  if (endpoint.protocol !== 'https:' || !isPrivateIPv4(endpoint.hostname) ||
      endpoint.port !== '8787' || endpoint.pathname !== '/' ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new TypeError('Lobby address must be a private HTTPS endpoint on port 8787');
  }
  const normalizedFingerprint = String(fingerprint || '').replace(/:/g, '').toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalizedFingerprint)) throw new TypeError('TLS fingerprint is invalid');
  if (typeof code !== 'string' || !/^\\d{6}$/.test(code)) throw new TypeError('Lobby code must contain six digits');
  const payload = new URL('pocketpc://join');
  payload.searchParams.set('v', '1');
  payload.searchParams.set('address', endpoint.origin);
  payload.searchParams.set('fingerprint', normalizedFingerprint);
  payload.searchParams.set('code', code);
  return payload.toString();
}
