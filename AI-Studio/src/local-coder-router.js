const LOCAL_ENGINES = new Set(['ollama', 'device']);
const MANUAL_ENGINES = new Set(['ollama', 'device', 'api']);

export function scoreLocalCoderTask(task) {
  const value = String(task || '').toLocaleLowerCase('tr-TR');
  if (!value.trim()) return 0;
  const words = value.match(/[\\p{L}\\p{N}_]+/gu) || [];
  const actions = (value.match(/\\b(olu[sş]tur|geli[sş]tir|uygula|kodla|ekle|d[uü]zelt|refactor|implement|integrate|migrate|debug|optimize|test|tasarla|mimar[iı]|ba[gğ]la|yap[iı]land[iı]r)\\w*/giu) || []).length;
  const technical = (value.match(/\\b(api|database|veritaban[iı]|auth|kimlik|g[uü]venlik|security|architecture|mimari|migration|entegrasyon|integration|performans|performance|concurrency|state|workflow|pipeline|test|regresyon|regression)\\w*/giu) || []).length;
  const steps = (value.match(/[,;\\n]|\\b(ve|ayr[iı]ca|ard[iı]ndan|sonra|then|also|and)\\b/giu) || []).length;
  return Math.min(100, Math.min(25, Math.floor(words.length / 8) * 5)
    + Math.min(32, actions * 8)
    + Math.min(28, technical * 5)
    + Math.min(15, steps * 3));
}

export function resolveLocalCoderRoute({
  mode = 'auto', task = '', localEngines = [], apiProviders = [],
  preferredLocal = 'ollama', preferredApiProvider = '', threshold = 45
} = {}) {
  const complexity = scoreLocalCoderTask(task);
  const locals = [...new Set((Array.isArray(localEngines) ? localEngines : []).filter(id => LOCAL_ENGINES.has(id)))];
  const apis = [...new Set((Array.isArray(apiProviders) ? apiProviders : []).filter(id => typeof id === 'string' && id && id !== 'ollama' && id !== 'device'))];

  if (MANUAL_ENGINES.has(mode)) {
    return {
      engine: mode,
      providerId: mode === 'api' ? (preferredApiProvider || apis[0] || '') : '',
      complexity,
      reason: 'Kullanıcı motoru elle sabitledi.'
    };
  }

  if (!locals.length && !apis.length) {
    return { engine: 'unavailable', providerId: '', complexity, reason: 'Hazır yerel veya API motoru yok.' };
  }

  if (apis.length && (!locals.length || complexity >= Math.max(0, Math.min(100, Number(threshold) || 45)))) {
    const providerId = apis.includes(preferredApiProvider) ? preferredApiProvider : apis[0];
    return {
      engine: 'api', providerId, complexity,
      reason: locals.length ? 'Görev karmaşıklığı API motorunu daha uygun kılıyor; gönderimden önce onay istenir.' : 'Hazır yerel motor yok; bağlı API motoruna yönlendirildi.'
    };
  }

  const engine = locals.includes(preferredLocal) ? preferredLocal : locals[0];
  return {
    engine, providerId: '', complexity,
    reason: complexity < threshold ? 'Görev düşük/orta karmaşıklıkta; veri yerelde tutulması için yerel motor seçildi.' : 'Uygun API motoru hazır değil; kullanılabilir yerel motor seçildi.'
  };
}
