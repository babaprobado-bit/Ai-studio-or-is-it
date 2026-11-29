const DEFAULT_AI_STUDIO_ORIGINS = [
  'http://localhost:3000','http://127.0.0.1:3000',
  'http://localhost:4173','http://127.0.0.1:4173',
  'http://localhost:5173','http://127.0.0.1:5173',
  'https://localhost','http://localhost','capacitor://localhost','ionic://localhost'
];
function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value || value === '*') return null;
  try {
    const parsed = new URL(value);
    if (parsed.origin !== value || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    if (!['http:','https:','capacitor:','ionic:'].includes(parsed.protocol)) return null;
    if (parsed.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)) return null;
    if (['capacitor:','ionic:'].includes(parsed.protocol) && parsed.hostname !== 'localhost') return null;
    return value;
  } catch { return null; }
}
export function createAllowedAiStudioOrigins(extra = process.env.POCKETPC_AI_STUDIO_ORIGINS || '') {
  return new Set([...DEFAULT_AI_STUDIO_ORIGINS,...String(extra).split(',').map(item=>item.trim())].map(normalizeOrigin).filter(Boolean));
}
export function isAllowedAiStudioOrigin(origin, allowedOrigins) {
  return typeof origin === 'string' && allowedOrigins instanceof Set && allowedOrigins.has(origin);
}
export function applyAiStudioCors(request,response,allowedOrigins) {
  const origin=request?.headers?.origin;
  if(!isAllowedAiStudioOrigin(origin,allowedOrigins)) return false;
  response.setHeader('Access-Control-Allow-Origin',origin);
  response.setHeader('Vary','Origin');
  response.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, Accept');
  response.setHeader('Access-Control-Allow-Private-Network','true');
  response.setHeader('Cache-Control','no-store');
  return true;
}
