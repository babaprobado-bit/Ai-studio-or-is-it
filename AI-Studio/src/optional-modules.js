export const OPTIONAL_MODULES = Object.freeze([
  {
    id: 'social-media-studio',
    title: 'Social Media Studio',
    description: 'Creator Studio, video briefleri, içerik takvimi ve sosyal medya iş akışı',
    screenId: 'social',
    source: 'first-party-lazy-module'
  },
  {
    id: 'automation-center',
    title: 'Automation Center',
    description: 'Tekrarlanan AI görevlerini düzenle, zamanla ve kullanıcı onayıyla çalıştır',
    screenId: 'automationCenter',
    source: 'first-party-lazy-module'
  }
]);

const OPTIONAL_IDS = new Set(OPTIONAL_MODULES.map(item => item.id));

export function normalizeInstalledOptionalModules(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(id => typeof id === 'string' && OPTIONAL_IDS.has(id)))];
}

export function isOptionalModuleInstalled(id, installed = []) {
  return OPTIONAL_IDS.has(id) && normalizeInstalledOptionalModules(installed).includes(id);
}
