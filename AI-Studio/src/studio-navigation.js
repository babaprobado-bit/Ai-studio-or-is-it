const MAIN_ITEMS = [
  ['chat', 'Sohbet', 'Gerçek model sohbeti', '◉'],
  ['agentCenter', 'Agent Center', 'Görev ve uzman ajanlar', '✳'],
  ['models', 'AI Modelleri', 'Ücretsiz modeller ve bağlantılar', '⌘'],
  ['pluginCenter', 'Plugin Market', 'Eklentiler ve MCP kaynakları', '◇'],
  ['codingCenter', 'Coding Studio', 'Kod ve Local Coder', '</>'],
  ['computerControl', 'PocketPC Kontrol', 'Windows bilgisayar bağlantısı', '▣'],
  ['memoryCenter', 'Memory Center', 'Proje hafızası ve yedek', '▤'],
  ['automationCenter', 'Automation Center', 'Otomatik görevler ve hooks', '⟳'],
  ['shieldCenter', 'AgentShield', 'Ajan güvenlik kontrolleri', '⬡']
];

const EXTRA_ITEMS = [
  ['compare', 'Model karşılaştırma'],
  ['tools', 'Skills ve AI araçları'],
  ['projects', 'Projeler'],
  ['home', 'Çalışma panosu']
];

function featureCard(icon, title, copy, action, label) {
  return `<article class="studio-feature-card"><span class="studio-feature-icon" aria-hidden="true">${icon}</span><div><h2>${title}</h2><p>${copy}</p></div><button class="studio-link-button" type="button" ${action}>${label} <span aria-hidden="true">↗</span></button></article>`;
}

function page(id, eyebrow, title, description, content) {
  return `<section class="screen studio-screen" id="${id}"><header class="studio-page-head"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${description}</p></header>${content}</section>`;
}

export function mountStudioNavigation({ go }) {
  const nav = document.querySelector('.sidebar-feature-list');
  if (nav) {
    nav.innerHTML = `<div class="studio-nav-caption">ÇALIŞMA ALANLARI</div>${MAIN_ITEMS.map(([id,label,sub,icon]) => `<button type="button" data-go="${id}" class="studio-nav-item"><span class="studio-nav-icon" aria-hidden="true">${icon}</span><span><strong>${label}</strong><small>${sub}</small></span><span class="studio-nav-arrow" aria-hidden="true">›</span></button>`).join('')}<div class="studio-nav-caption studio-nav-caption-extra">DİĞER</div>${EXTRA_ITEMS.map(([id,label]) => `<button type="button" data-go="${id}" class="studio-nav-extra">${label}<span aria-hidden="true">↗</span></button>`).join('')}`;
  }

  const main = document.querySelector('main');
  if (!main) return;
  const screens = [
    page('agentCenter','AI STUDIO · AGENT WORKSPACE','Agent Center','Görevleri analiz et, alt görevlere ayır ve işi uygun uzman ajanlara yönlendir.',
      `<div class="studio-metric-row"><div class="studio-metric"><strong>01</strong><span>Görev analizi</span></div><div class="studio-metric"><strong>02</strong><span>Uzman ataması</span></div><div class="studio-metric"><strong>03</strong><span>Sonuç birleştirme</span></div></div><div class="studio-feature-grid">${featureCard('✳','Agent Orchestrator','Otomatik görev atama, karmaşıklık eşiği ve eşzamanlı ajan sınırları.','data-studio-anchor="agentSystemsPanel"','Ajan ayarlarını aç')}${featureCard('⌘','Agent Swarm','Uzman ajanların paralel çalışması ve görev çıktılarının birleştirilmesi.','data-studio-anchor="agentActivityPanel"','Çalışma geçmişi')}${featureCard('↪','Hooks ve olay akışı','Oturum, görev ve hafıza olaylarının izlenmesi.','data-studio-anchor="agentSystemsPanel"','Hooks ayarları')}</div>`),
    page('pluginCenter','AI STUDIO · EXTENSION LIBRARY','Plugin Market','Eklentileri ayrı bir mağazada keşfet, seç ve yönet. İndirme ve etkinleştirme mevcut izin akışını kullanır.',
      `<div class="studio-feature-grid">${featureCard('◇','Repo mağazası','Skills, plugin, MCP ve CLI kaynaklarını türüne göre keşfet.','data-focus-plugins','Mağazayı aç')}${featureCard('✎','Kişisel prompt eklentileri','Kendi eklentilerini oluştur, düzenle, içe veya dışa aktar.','data-focus-plugins','Eklentilerimi yönet')}${featureCard('⌁','Güvenli kurulum','Kaynak ve lisans bilgilerini kontrol et; desteklenmeyen masaüstü araçları APK içinde çalıştırılmaz.','data-focus-plugins','Kaynakları incele')}</div>`),
    page('codingCenter','AI STUDIO · CODE WORKSPACE','Coding Studio','Kod dosyalarını düzenle, Local Coder görevlerini yönet ve proje bağlamını koru.',
      `<div class="studio-feature-grid">${featureCard('</>','Çok dosyalı kod alanı','Dosyaları ayrı ayrı düzenle, kaydet ve yedekle.','data-studio-anchor="codeWorkspacePanel"','Kod alanını aç')}${featureCard('⌘','Local Coder','Cihaz içi GGUF, Ollama veya izin verilen API motorunu seç.','data-studio-anchor="localCoderPanel"','Local Coder’ı aç')}${featureCard('▤','Proje bağlamı','Aktif projeyi ve paylaşılan bağlamı kullan.','data-go="projects"','Projeleri aç')}</div>`),
    page('memoryCenter','AI STUDIO · PROJECT MEMORY','Memory Center','Proje hafızasını ayrı tut, kayıtları gözden geçir ve cihazında yedekle. Hassas bilgileri kaydetmeden önce içeriği kontrol et.',
      `<div class="studio-feature-grid">${featureCard('▤','Proje hafızası','Başlık, içerik ve etiketlerle proje notları oluştur.','data-studio-anchor="agentMemoryTitle"','Hafıza kaydına git')}${featureCard('↻','Hafıza kayıtları','Aktif projeye ait kayıtları görüntüle ve yönet.','data-studio-anchor="agentMemoryList"','Kayıtları görüntüle')}${featureCard('⇩','Yedek ve geri yükleme','Mevcut hafıza dışa aktarma ve içe aktarma kontrollerini kullan.','data-studio-anchor="agentMemoryExport"','Yedek araçlarını aç')}</div>`),
    page('automationCenter','AI STUDIO · AUTOMATION','Automation Center','Tekrarlanan işleri, ajan görev dağıtımını ve içerik üretim akışlarını tek merkezden yönet.',
      `<div class="studio-feature-grid">${featureCard('⟳','Otomatik ajan atama','Görevin karmaşıklığına göre uzman ajan seçimini ayarla.','data-studio-anchor="autoAgentAssignment"','Görev dağıtımını ayarla')}${featureCard('↪','Olay tetikleyicileri','Öncesi/sonrası hooks ve oturum olaylarını yapılandır.','data-studio-anchor="agentHooksEnabled"','Hooks ayarlarını aç')}${featureCard('▣','İçerik otomasyonu','Social Studio ve video üretim araçlarına mevcut çalışma alanından eriş.','data-go="tools"','Araçlar alanını aç')}</div>`),
    page('shieldCenter','AI STUDIO · SECURITY CENTER','AgentShield','Ajanların görev ve içerik akışını güvenlik taramasından geçir. Güvenlik denetimi kapalıysa koruma varmış gibi davranılmaz.',
      `<div class="studio-security-banner"><span class="studio-security-mark">⬡</span><div><strong>Güvenlik kontrol merkezi</strong><p>AgentShield ayarı ve ajan koruma kontrolleri mevcut güvenlik modülünden yönetilir.</p></div></div><div class="studio-feature-grid">${featureCard('✓','AgentShield etkinliği','Ajan güvenlik taramasının açık/kapalı durumunu ve ilişkili ayarları görüntüle.','data-studio-anchor="agentShieldEnabled"','Güvenlik ayarını aç')}${featureCard('⌁','Ajan olayları','Görev ve ajan etkinlik geçmişini incele.','data-studio-anchor="agentActivityPanel"','Olay geçmişi')}${featureCard('⚙','Koruma yapılandırması','Hafıza paylaşımı, otomatik atama ve hooks ayarlarını gözden geçir.','data-studio-anchor="agentSystemsPanel"','Koruma ayarları')}</div>`)
  ];
  for (const markup of screens) {
    const id = markup.match(/id="([^"]+)"/)[1];
    if (!document.getElementById(id)) main.insertAdjacentHTML('beforeend', markup);
  }

  document.addEventListener('click', event => {
    const jump = event.target.closest('[data-studio-anchor]');
    if (!jump) return;
    const targetId = jump.dataset.studioAnchor;
    go('tools');
    requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target && target.matches('input,textarea,select,button')) target.focus({ preventScroll: true });
    });
  });
}
