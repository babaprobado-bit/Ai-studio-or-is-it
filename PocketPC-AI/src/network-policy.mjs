import { isIP } from 'node:net';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function isLoopbackAddress(address) {
  return LOOPBACK_ADDRESSES.has(address);
}

export function isPrivateIPv4(address) {
  if (typeof address !== 'string' || isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31);
}

export function isRequestAllowed(request, secure, {
  lanMode,
  port,
  localPanelPort,
  localIPv4Addresses = [],
  allowedOrigins = []
}) {
  const address = request?.socket?.remoteAddress || '';
  const loopback = isLoopbackAddress(address);
  const mappedAddress = address.replace(/^::ffff:/, '');

  if (!lanMode) {
    if (!loopback) return false;
  } else if (!loopback && !isPrivateIPv4(mappedAddress)) {
    return false;
  }

  let host;
  try {
    const parsed = new URL((secure ? 'https://' : 'http://') + (request.headers?.host || ''));
    const requestPort = Number(parsed.port || (secure ? 443 : 80));
    const localPanelRequest = !secure && requestPort === localPanelPort;
    const expectedPort = localPanelRequest ? localPanelPort : port;
    if (requestPort !== expectedPort) return false;
    if (localPanelRequest && !loopback) return false;
    host = parsed.hostname;
  } catch {
    return false;
  }

  const validHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', ...localIPv4Addresses]);
  if (!validHosts.has(host)) return false;

  const origin = request.headers?.origin;
  const trustedOrigin = Boolean(origin && allowedOrigins.includes(origin));
  if (origin && !trustedOrigin) {
    try {
      const parsedOrigin = new URL(origin);
      const expectedProtocol = secure ? 'https:' : 'http:';
      const originPort = Number(parsedOrigin.port || (secure ? 443 : 80));
      if (parsedOrigin.protocol !== expectedProtocol ||
          parsedOrigin.hostname !== host ||
          originPort !== expectedPort) return false;
    } catch { return false; }
  }
  const fetchSite = request.headers?.['sec-fetch-site'];
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite) && !trustedOrigin) return false;
  return true;
}
