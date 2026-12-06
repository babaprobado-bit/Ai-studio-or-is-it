import { unzipSync, strFromU8 } from 'fflate';

const REPO = (id, name, repository, kind, group, description, options = {}) => ({
  id, name, repository, branch: options.branch || 'main', kind, group, description,
  community: options.community === true, archived: options.archived === true,
  desktopRequired: options.desktopRequired === true,
  sourceUrl: 'https://github.com/' + repository,
  downloadable: true
});

export const PLUGIN_REPOSITORY_CATALOG = Object.freeze([
  {
    id: 'rea-companion',
    name: 'REA Companion',
    repository: null,
    kind: 'companion',
    group: 'priority',
    description: 'Öncelikli REA entegrasyonu. REA yerel masaüstü MCP süreci olarak çalışır; AI Studio Android uygulamasında gerçek companion bağlantısı henüz tamamlanmadı.',
    docsUrl: 'https://rea.vaked.dev/get-started/',
    packageUrl: 'https://www.npmjs.com/package/rea-agents',
    downloadable: false,
    priority: 0
  },
  REPO('superpowers', 'superpowers', 'obra/superpowers', 'plugin', 'plugin', 'Claude Code için planlama, test ve yazılım geliştirme iş akışları.'),
  REPO('anthropic-skills', 'anthropic-skills', 'anthropics/skills', 'skill', 'skill', 'Anthropic tarafından yayımlanan örnek Agent Skills koleksiyonu.'),
  REPO('karpathy-skills', 'karpathy-skills', 'multica-ai/andrej-karpathy-skills', 'skill', 'skill', 'Karpathy’nin yazılım geliştirme gözlemlerinden esinlenen topluluk talimatları.', { community: true }),
  REPO('everything-claude-code', 'everything-claude-code', 'affaan-m/everything-claude-code', 'plugin', 'plugin', 'Agent, Skill, hook ve geliştirme iş akışlarını bir araya getiren kapsamlı paket.'),
  REPO('gstack', 'gstack', 'garrytan/gstack', 'plugin', 'plugin', 'Claude Code için rol tabanlı yazılım geliştirme ve inceleme iş akışları.'),
  REPO('ponytail', 'ponytail', 'DietrichGebert/ponytail', 'cli', 'cli', 'Bağlam ve token kullanımını yönetmeye yönelik yardımcı araç.', { desktopRequired: true }),
  REPO('caveman', 'caveman', 'JuliusBrussee/caveman', 'skill', 'skill', 'Daha kısa ve doğrudan yanıtlar için Claude Code talimatları.'),
  REPO('graphify', 'graphify', 'Graphify-Labs/graphify', 'plugin', 'plugin', 'Kod tabanını ve ilişkileri grafik temelli keşfetmeye yönelik araç.'),
  REPO('claude-mem', 'claude-mem', 'thedotmack/claude-mem', 'memory', 'memory', 'Claude Code oturumları arasında proje bağlamı ve hafıza yönetimi.', { desktopRequired: true }),
  REPO('planning-with-files', 'planning-with-files', 'OthmanAdi/planning-with-files', 'skill', 'skill', 'Plan, ilerleme ve görev notlarını dosyalar üzerinden düzenleyen Skill.'),
  REPO('taste-skill', 'taste-skill', 'Leonxlnx/taste-skill', 'skill', 'skill', 'Arayüz ve ürün kararlarında tasarım kalitesini destekleyen Skill.'),
  REPO('ui-ux-pro-max', 'ui-ux-pro-max', 'nextlevelbuilder/ui-ux-pro-max-skill', 'skill', 'skill', 'UI/UX ilkeleri, tasarım sistemleri ve arayüz önerileri için Skill.'),
  REPO('mattpocock-skills', 'mattpocock skills', 'mattpocock/skills', 'skill', 'skill', 'Matt Pocock tarafından yayımlanan yazılım mühendisliği Skill paketi.'),
  REPO('wshobson-agents', 'wshobson agents', 'wshobson/agents', 'plugin', 'plugin', 'Claude Code ve diğer agent araçları için agent, Skill ve komut paketleri.'),
  REPO('awesome-claude-skills', 'awesome-claude-skills', 'ComposioHQ/awesome-claude-skills', 'collection', 'collection', 'Topluluk tarafından derlenen Claude Skill kaynakları ve örnekleri.'),
  REPO('awesome-claude-code', 'awesome-claude-code', 'hesreallyhim/awesome-claude-code', 'collection', 'collection', 'Claude Code araçları, eklentileri ve kaynakları için liste.'),
  REPO('claude-plugins', 'claude-plugins', 'anthropics/claude-plugins-official', 'collection', 'collection', 'Anthropic’in resmi Claude Code plugin kataloğu.'),
  REPO('repomix', 'repomix', 'yamadashy/repomix', 'cli', 'cli', 'Kod tabanını AI araçları için paketleyen CLI ve MCP entegrasyonu.', { desktopRequired: true }),
  REPO('context7', 'context7', 'upstash/context7', 'mcp', 'mcp', 'Model yanıtlarında güncel kütüphane dokümantasyonu sağlayan MCP sunucusu.', { desktopRequired: true }),
  REPO('serena', 'serena', 'oraios/serena', 'mcp', 'mcp', 'Kod sembolleri ve proje yapısı üzerinde semantik geliştirme araçları.', { desktopRequired: true }),
  REPO('firecrawl', 'firecrawl', 'firecrawl/firecrawl-mcp-server', 'mcp', 'mcp', 'Web sayfalarını tarama ve içerik çıkarma araçları sağlayan MCP sunucusu.', { desktopRequired: true }),
  REPO('beads', 'beads', 'steveyegge/beads', 'cli', 'cli', 'Ajanlar için Git tabanlı görev ve bağımlılık takibi.', { desktopRequired: true }),
  REPO('vibe-kanban', 'vibe-kanban', 'BloopAI/vibe-kanban', 'desktop', 'cli', 'Kod ajanları için görev panosu ve çalışma alanı yönetimi.', { desktopRequired: true }),
  REPO('github-mcp', 'github-mcp', 'github/github-mcp-server', 'mcp', 'mcp', 'GitHub depoları, issue ve pull request işlemleri için resmi MCP sunucusu.', { desktopRequired: true }),
  REPO('playwright-mcp', 'playwright-mcp', 'microsoft/playwright-mcp', 'mcp', 'mcp', 'Tarayıcı otomasyonu ve web testi için Microsoft Playwright MCP sunucusu.', { desktopRequired: true }),
  REPO('awesome-mcp-servers', 'awesome-mcp-servers', 'punkpeye/awesome-mcp-servers', 'collection', 'collection', 'Farklı kullanım alanları için MCP sunucuları listesi.'),
  REPO('claude-code-router', 'claude-code-router', 'musistudio/claude-code-router', 'router', 'cli', 'Claude Code isteklerini yapılandırılmış model sağlayıcılarına yönlendiren router.', { desktopRequired: true }),
  REPO('cc-switch', 'cc-switch', 'farion1231/cc-switch', 'desktop', 'cli', 'Claude Code ve benzeri araçların sağlayıcı/konfigürasyon profillerini yönetir.', { desktopRequired: true }),
  REPO('claude-hud', 'claude-hud', 'jarrodwatts/claude-hud', 'plugin', 'plugin', 'Claude Code oturum ve bağlam durumunu gösteren HUD eklentisi.'),
  REPO('rtk', 'rtk', 'rtk-ai/rtk', 'cli', 'cli', 'Ajan iş akışlarında komut çıktısı ve token kullanımını azaltmaya yönelik CLI.', { branch: 'develop', desktopRequired: true }),
  REPO('headroom', 'headroom', 'headroomlabs-ai/headroom', 'cli', 'cli', 'LLM bağlamını daha verimli kullanmaya yönelik araç ve örnekler.', { desktopRequired: true }),
  REPO('system-prompts', 'system-prompts-and-models-of-ai-tools', 'x1xhlol/system-prompts-and-models-of-ai-tools', 'collection', 'collection', 'AI araçlarına ait sistem istemleri ve model bilgileri koleksiyonu.'),
  REPO('social-media-studio-pack', 'Social Media Studio Skill Pack', 'babaprobado-bit/social-media-studio-plugin-pack', 'plugin', 'plugin', 'İçerik stratejisi, senaryo, HyperFrames/Remotion/GSAP/Lottie motion design, Blender MCP, AutoClip/yt-dlp, Postiz yayın planlama ve video QA için 8 uzman Skill + 8 prompt. ZIP içe aktarımı yalnızca metin talimatlarını kurar; araçların masaüstü kurulumunu veya hesap bağlantısını otomatik yapmaz.')
]);

const BY_ID = new Map(PLUGIN_REPOSITORY_CATALOG.map(item => [item.id, item]));

export function getPluginRepositoryById(id) {
  return typeof id === 'string' ? (BY_ID.get(id) || null) : null;
}

export function getPluginRepositoryArchiveUrl(id) {
  const item = getPluginRepositoryById(id);
  if (!item || !item.downloadable || !item.repository) return null;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(item.repository)) return null;
  if (!/^[A-Za-z0-9._/-]+$/.test(item.branch) || item.branch.split('/').some(part => !part || part === '.' || part === '..')) return null;
  const encodedBranch = item.branch.split('/').map(encodeURIComponent).join('/');
  return 'https://github.com/' + item.repository + '/archive/refs/heads/' + encodedBranch + '.zip';
}

export function isAllowedPluginRepositoryDownload(id, url) {
  const expected = getPluginRepositoryArchiveUrl(id);
  return Boolean(expected && url === expected);
}


const MAX_MARKETPLACE_ZIP_BYTES = 20 * 1024 * 1024;
const MAX_MARKETPLACE_UNPACKED_BYTES = 40 * 1024 * 1024;
const MAX_MARKETPLACE_SKILLS = 60;
const MAX_MARKETPLACE_PROMPTS = 40;

function readAiStudioPromptManifest(files, expectedRoot) {
  const output = [];
  const manifestEntry = files.find(([path]) => {
    const base = path.split('/').pop().toLowerCase();
    return base === 'ai-studio.plugins.json' || base === 'aistudio.plugins.json';
  });
  if (manifestEntry) {
    let data;
    try { data = JSON.parse(strFromU8(manifestEntry[1])); }
    catch { throw new Error('AI Studio prompt manifest JSON biçiminde değil.'); }
    const entries = Array.isArray(data) ? data : data?.plugins;
    if (!Array.isArray(entries)) throw new Error('Prompt manifest içinde plugins listesi bulunamadı.');
    output.push(...entries.slice(0, MAX_MARKETPLACE_PROMPTS).filter(item =>
      typeof item?.name === 'string' && item.name.trim() &&
      typeof item?.prompt === 'string' && item.prompt.trim()
    ).map(item => ({
      name: item.name.trim().slice(0, 80),
      prompt: item.prompt.trim().slice(0, 6000),
      sourcePath: 'ai-studio.plugins.json'
    })));
  }
  const candidates = files.filter(([path, bytes]) => {
    if (bytes.byteLength > 20000 || !path.toLowerCase().endsWith('.md')) return false;
    const relative = path.slice(expectedRoot.length).toLowerCase();
    const parts = relative.split('/');
    const file = parts.at(-1);
    if (!file || ['readme.md', 'contributing.md', 'changelog.md'].includes(file)) return false;
    return parts.slice(0, -1).some(part => ['commands', 'agents', 'prompts'].includes(part));
  }).slice(0, Math.max(0, MAX_MARKETPLACE_PROMPTS - output.length));
  for (const [path, bytes] of candidates) {
    let prompt = strFromU8(bytes).replace(/^\uFEFF/, '').trim();
    if (prompt.startsWith('---')) {
      const lines = prompt.split(/\r?\n/);
      const closing = lines.indexOf('---', 1);
      if (closing > 0) prompt = lines.slice(closing + 1).join('\n').trim();
    }
    if (!prompt) continue;
    const relative = path.slice(expectedRoot.length);
    const parts = relative.split('/').filter(Boolean);
    const base = parts.pop().replace(/\.md$/i, '');
    const displayName = (parts.length ? parts.slice(-2).join(' / ') + ' / ' : '') + base;
    const heading = prompt.match(/^#\s+(.+)$/m);
    output.push({
      name: (heading?.[1] || displayName).trim().slice(0, 80),
      prompt: prompt.slice(0, 6000),
      sourcePath: relative.slice(0, 240)
    });
  }
  return output.slice(0, MAX_MARKETPLACE_PROMPTS);
}

function preflightMarketplaceZip(bytes, item) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lowerBound = Math.max(0, bytes.byteLength - 22 - 65535);
  let endRecord = -1;
  for (let offset = bytes.byteLength - 22; offset >= lowerBound; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) { endRecord = offset; break; }
  }
  if (endRecord < 0) throw new Error('ZIP merkez dizini bulunamadı.');
  if (view.getUint16(endRecord + 4, true) !== 0 || view.getUint16(endRecord + 6, true) !== 0) {
    throw new Error('Çok diskli ZIP arşivleri desteklenmiyor.');
  }
  const entryCount = view.getUint16(endRecord + 10, true);
  const directorySize = view.getUint32(endRecord + 12, true);
  const directoryOffset = view.getUint32(endRecord + 16, true);
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error('ZIP64 arşivleri desteklenmiyor.');
  }
  if (!entryCount || entryCount > 5000 || directoryOffset + directorySize > endRecord) {
    throw new Error('ZIP merkez dizini geçersiz veya dosya sayısı sınırı aşıldı.');
  }

  const decoder = new TextDecoder();
  const expectedRoot = item.repository.split('/')[1] + '-' + item.branch.replaceAll('/', '-') + '/';
  let offset = directoryOffset;
  let expandedBytes = 0;
  let matchesRepository = false;
  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > directoryOffset + directorySize || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error('ZIP dosya tablosu bozuk.');
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const expanded = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > directoryOffset + directorySize || compressed === 0xffffffff || expanded === 0xffffffff) {
      throw new Error('ZIP dosya boyutu veya başlık bilgisi geçersiz.');
    }
    if (flags & 1) throw new Error('Şifreli ZIP arşivleri desteklenmiyor.');
    if (method !== 0 && method !== 8) throw new Error('ZIP sıkıştırma yöntemi desteklenmiyor.');
    expandedBytes += expanded;
    if (expandedBytes > MAX_MARKETPLACE_UNPACKED_BYTES) {
      throw new Error('ZIP açılmış içerik sınırı 40 MB değerini aşıyor.');
    }
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (name.startsWith(expectedRoot)) matchesRepository = true;
    offset = next;
  }
  if (offset !== directoryOffset + directorySize) throw new Error('ZIP merkez dizini uzunluğu eşleşmiyor.');
  if (!matchesRepository) throw new Error('Bu ZIP seçilen GitHub deposuna/branch’e ait görünmüyor.');
}

/**
 * Import only text-only Skill files and the explicit AI Studio prompt manifest.
 * Repository source code, scripts, binaries and MCP/CLI packages are never executed.
 */
export function extractPluginMarketplaceArchive(input, id) {
  const item = getPluginRepositoryById(id);
  if (!item || !item.repository || !item.downloadable || !['skill', 'plugin'].includes(item.kind)) throw new Error('Bu mağaza kaynağı AI Studio içinde kurulum için uygun değil.');
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (!bytes.byteLength) throw new Error('ZIP dosyası boş.');
  if (bytes.byteLength > MAX_MARKETPLACE_ZIP_BYTES) throw new Error('ZIP boyutu 20 MB sınırını aşıyor.');
  preflightMarketplaceZip(bytes, item);
  let archive;
  try { archive = unzipSync(bytes); }
  catch { throw new Error('ZIP arşivi okunamadı veya bozuk.'); }

  const entries = Object.entries(archive);
  if (!entries.length) throw new Error('ZIP arşivinde dosya bulunamadı.');
  if (entries.length > 5000) throw new Error('ZIP arşivinde çok fazla dosya var.');
  const repoName = item.repository.split('/')[1];
  const expectedRoot = repoName + '-' + item.branch.replaceAll('/', '-') + '/';
  const rooted = entries.filter(([path]) => path.startsWith(expectedRoot));
  if (!rooted.length) throw new Error('Bu ZIP seçilen GitHub deposuna/branch’e ait görünmüyor.');

  let unpackedBytes = 0;
  for (const [, data] of rooted) {
    unpackedBytes += data.byteLength;
    if (unpackedBytes > MAX_MARKETPLACE_UNPACKED_BYTES) throw new Error('ZIP açılmış içerik sınırı 40 MB değerini aşıyor.');
  }
  const safeFiles = rooted.filter(([path]) => !path.split('/').some(part => part === '..') && !path.startsWith('/'));
  const skillEntries = safeFiles.filter(([path]) => path.toLowerCase().endsWith('/skill.md')).slice(0, MAX_MARKETPLACE_SKILLS);
  const skills = skillEntries.filter(([, data]) => data.byteLength <= 50000).map(([path, data]) => ({
    path,
    content: strFromU8(data)
  }));
  const prompts = readAiStudioPromptManifest(safeFiles, expectedRoot);
  return {
    skills,
    prompts,
    ignoredFiles: Math.max(0, safeFiles.length - skillEntries.length - (prompts.length ? 1 : 0))
  };
}
