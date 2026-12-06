export function normalizeOllamaModelList(payload) {
  const source = Array.isArray(payload?.models) ? payload.models : [];
  const seen = new Set();
  return source.map((item) => String(item?.name || item?.model || '').trim())
    .filter((name) => name && name.length <= 140 && !/[\u0000-\u001f/\\]/.test(name))
    .filter((name) => { const key = name.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; });
}

export function chooseOllamaModel(models, current = '') {
  const available = Array.isArray(models) ? models : [];
  const selected = String(current || '').trim();
  if (selected && available.includes(selected)) return selected;
  return available.find((name) => /qwen2\.5-coder:1\.5b|qwen2\.5:1\.5b|llama3\.2:1b/i.test(name)) || available[0] || '';
}
