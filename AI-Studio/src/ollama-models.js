export function normalizeOllamaModelList(payload) {
  const source = Array.isArray(payload?.models) ? payload.models : [];
  const seen = new Set();
  return source.map((item) => String(item?.name || item?.model || '').trim())
    .filter((name) => name && name.length <= 140 && [...name].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127))
    .filter((name) => { const key = name.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; });
}

export function chooseOllamaModel(models, current = '') {
  const available = Array.isArray(models) ? models : [];
  const selected = String(current || '').trim();
  if (selected && available.includes(selected)) return selected;
  const lower = (name) => String(name).toLowerCase();
  return available.find((name) => lower(name).includes('qwen2.5-coder:1.5b'))
    || available.find((name) => lower(name).includes('qwen2.5:1.5b'))
    || available.find((name) => lower(name).includes('llama3.2:1b'))
    || available[0] || '';
}
