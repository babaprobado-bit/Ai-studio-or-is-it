const escapeHtml = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const STAGES = Object.freeze([
  { id: 'director', title: 'Görev direktörü', tool: 'AI Studio', description: 'İsteği parçala ve üretim briefini hazırla.' },
  { id: 'strategy', title: 'İçerik stratejisti', tool: 'AI Studio', description: 'Hedef kitle, format ve başarı ölçütlerini belirle.' },
  { id: 'script', title: 'Kısa video senaristi', tool: 'AI Studio', description: 'Hook, sahneler, seslendirme ve açıklama üret.' },
  { id: 'motion', title: 'Motion design', tool: 'HyperFrames', tools: ['HyperFrames', 'Remotion'], description: 'Video sahne yapısını seçilen render aracına göre hazırla.' },
  { id: 'animation', title: 'Animasyon', tool: 'GSAP', tools: ['GSAP', 'Lottie'], description: 'Hareket, geçiş ve animasyon planını hazırla.' },
  { id: 'blender', title: '3D üretim', tool: 'Blender MCP', optional: true, description: 'Masaüstünde bağlıysa Blender sahne/asset adımını hazırla.' },
  { id: 'clips', title: 'Klip üretimi', tool: 'AutoClip', tools: ['AutoClip', 'yt-dlp'], optional: true, description: 'Yalnızca kullanım hakkın olan kaynaklardan klip akışı hazırla.' },
  { id: 'qa', title: 'Video kalite kontrolü', tool: 'AI Studio', description: 'Süre, kadraj, ses, altyazı ve hak kontrollerini yap.' },
  { id: 'publish', title: 'Yayın planlama', tool: 'Postiz', optional: true, description: 'Postiz bağlıysa taslak/zamanlama hazırla; gönderim onay ister.' }
]);

export const SOCIAL_PIPELINE_STAGES = STAGES;

export function socialSkillStage(stageId) {
  if (stageId === 'director' || stageId === 'strategy') return 'plan';
  if (stageId === 'qa' || stageId === 'publish') return 'review';
  return 'code';
}

export function buildSocialPipelinePrompt({ stageId, tool, topic, platform = 'YouTube Shorts', previous = '' }) {
  const stage = STAGES.find((item) => item.id === stageId);
  if (!stage) throw new Error('Bilinmeyen Social Media Studio aşaması.');
  const selectedTool = String(tool || stage.tool).slice(0, 60);
  return [
    'SOCIAL MEDIA STUDIO · SIRALI ÜRETİM İŞ AKIŞI',
    `AŞAMA: ${stage.title}`,
    `SEÇİLEN ARAÇ / SKILL: ${selectedTool}`,
    `GÖREV: ${stage.description}`,
    `KONU: ${String(topic || '').slice(0, 1200)}`,
    `HEDEF PLATFORM: ${String(platform || '').slice(0, 100)}`,
    'ÖNCEKİ AŞAMALARIN ÇIKTISI:',
    String(previous || 'İlk aşama; henüz önceki çıktı yok.').slice(-14000),
    'KURALLAR: Sadece bu aşamanın çıktısını üret. Önceki aşama kararlarını koru; eksik bilgi varsa varsayımını belirt. Seçilen araç gerçekten bağlı/kurulu değilse onu çalıştırdığını iddia etme; onun yerine araca aktarılabilir net bir görev/prompt ve gerekli dosya/çıktı listesini üret. Kaynak video için kullanım hakkı doğrula. Ücretli render, hesap bağlantısı ve herkese açık yayın için ayrı insan/ebeveyn onayı gerekir. Gizli anahtar veya token isteme.'
  ].join('\n\n');
}

export async function runSocialPipeline({ steps, topic, platform, generateText, buildSkillContext = () => '', onStep = () => {}, signal }) {
  if (typeof generateText !== 'function') throw new Error('AI metin üreticisi bağlı değil.');
  const selected = STAGES.filter((stage) => steps?.some((step) => step.id === stage.id));
  if (!selected.length) throw new Error('En az bir iş akışı aşaması seç.');
  const results = [];
  for (let index = 0; index < selected.length; index += 1) {
    if (signal?.aborted) throw new Error('İş akışı kullanıcı tarafından durduruldu.');
    const stage = selected[index];
    const selection = steps.find((step) => step.id === stage.id);
    onStep({ stage, index, total: selected.length, status: 'running' });
    const previous = results.map((item) => `### ${item.title}\n${item.output}`).join('\n\n');
    const prompt = buildSocialPipelinePrompt({
      stageId: stage.id, tool: selection.tool || stage.tool, topic, platform, previous
    });
    const skillContext = typeof buildSkillContext === 'function' ? buildSkillContext(socialSkillStage(stage.id), prompt, stage.id) : '';
    const output = await generateText(prompt + (skillContext ? '\n\n' + String(skillContext) : ''));
    const result = { id: stage.id, title: stage.title, tool: selection.tool || stage.tool, output: String(output ?? '') };
    results.push(result);
    onStep({ stage, index, total: selected.length, status: 'complete', result });
  }
  return results;
}

export function mountSocialPipeline({ screen, generateText, buildSkillContext = () => '', notify = () => {} }) {
  const tabs = screen.querySelector('.creator-mode-tabs');
  const description = screen.querySelector('#creatorModeDescription');
  if (!tabs || !description) return () => {};
  const tab = document.createElement('button');
  tab.type = 'button'; tab.className = 'creator-mode-tab'; tab.dataset.socialPipelineTab = 'true';
  tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', 'false'); tab.textContent = '⚙ İş Akışı';
  tabs.append(tab);

  const panel = document.createElement('section');
  panel.className = 'panel social-panel social-pipeline-panel';
  panel.id = 'socialPipelinePanel'; panel.hidden = true;
  panel.innerHTML = `
    <div class="section-head"><div><div class="eyebrow">SOCIAL MEDIA STUDIO · ORCHESTRATOR</div><h2>Sıralı üretim akışı</h2></div><span class="pill">9 aşama</span></div>
    <p class="muted">Seçtiğin aşamalar sırayla çalışır. Her aşamanın AI çıktısı bir sonrakine aktarılır; istemediğin adımı kapatabilirsin.</p>
    <label class="field-label" for="socialPipelineTopic">İçerik konusu / brief</label>
    <textarea class="input" id="socialPipelineTopic" rows="3" maxlength="1200" placeholder="Örn. Hello Neighbor benzeri korku-bulmaca oyunları için 30 saniyelik video..."></textarea>
    <label class="field-label" for="socialPipelinePlatform">Hedef platform</label>
    <select class="input" id="socialPipelinePlatform"><option>YouTube Shorts</option><option>Instagram Reels</option><option>TikTok</option><option>YouTube</option><option>Çoklu platform</option></select>
    <div class="social-pipeline-stage-list" id="socialPipelineStages"></div>
    <div class="row-actions"><button type="button" class="btn primary" id="socialPipelineRun">Seçilen aşamaları sırayla çalıştır ▶</button><button type="button" class="btn ghost" id="socialPipelineStop" disabled>Durdur</button></div>
    <p class="fineprint" id="socialPipelineStatus" role="status" aria-live="polite">Hazır. Araç seçimi, ilgili Skill talimatını aşamaya ekler.</p>
    <div class="social-pipeline-results" id="socialPipelineResults"></div>
    <p class="social-pipeline-notice">Not: HyperFrames, Remotion, GSAP, Lottie, Blender MCP, AutoClip, yt-dlp ve Postiz seçimi bu aşamaya ilgili Skill talimatını ekler. Masaüstü programı/MCP bağlantısı veya Postiz hesap yetkisi yoksa gerçek araç işlemi yapılmaz. Yayınlama otomatik değildir.</p>`;
  description.insertAdjacentElement('afterend', panel);
  const stageRoot = panel.querySelector('#socialPipelineStages');
  stageRoot.innerHTML = STAGES.map((stage, index) => `<article class="social-pipeline-stage"><label class="social-pipeline-stage-main"><input type="checkbox" data-pipeline-stage="${stage.id}" checked><span><strong>${index + 1}. ${stage.title}</strong><small>${stage.description}${stage.optional ? ' · İsteğe bağlı' : ''}</small></span></label>${stage.tools ? `<select class="input" data-pipeline-tool="${stage.id}" aria-label="${stage.title} aracı">${stage.tools.map((tool) => `<option value="${tool}" ${tool === stage.tool ? 'selected' : ''}>${tool}</option>`).join('')}</select>` : `<span class="social-pipeline-tool">${stage.tool}</span>`}</article>`).join('');

  let active = false;
  let stopRequested = false;
  let results = [];
  const showPanel = () => {
    screen.querySelectorAll('[data-creator-story], [data-creator-clips], #creatorSocialHub, #socialCreatorLibrary, [data-creator-production]').forEach((node) => { node.hidden = true; });
    const publish = screen.querySelector('#socialPublishPanel'); if (publish) publish.hidden = true;
    panel.hidden = false;
    tabs.querySelectorAll('.creator-mode-tab').forEach((node) => { const selected = node === tab; node.classList.toggle('active', selected); node.setAttribute('aria-selected', String(selected)); });
    description.textContent = 'Social Media Studio: seçilen üretim aşamaları sırayla çalışır.';
  };
  const hidePanel = () => { panel.hidden = true; tab.classList.remove('active'); tab.setAttribute('aria-selected', 'false'); };
  const handleTabClick = (event) => { if (event.target !== tab) hidePanel(); };
  tabs.addEventListener('click', handleTabClick, true);
  tab.addEventListener('click', showPanel);

  const renderResults = () => {
    panel.querySelector('#socialPipelineResults').innerHTML = results.map((item) => `<article class="social-pipeline-result"><div><strong>${item.title}</strong><small>${item.tool}</small></div><pre>${escapeHtml(item.output)}</pre></article>`).join('');
  };
  const stopButton = panel.querySelector('#socialPipelineStop');
  const runButton = panel.querySelector('#socialPipelineRun');
  const status = panel.querySelector('#socialPipelineStatus');
  stopButton.addEventListener('click', () => { stopRequested = true; status.textContent = 'Durdurma istendi. Devam eden AI yanıtı tamamlanınca yeni aşamaya geçilmeyecek.'; });
  runButton.addEventListener('click', async () => {
    if (active) return;
    const steps = [...stageRoot.querySelectorAll('[data-pipeline-stage]:checked')].map((input) => {
      const id = input.dataset.pipelineStage;
      return { id, tool: stageRoot.querySelector(`[data-pipeline-tool="${id}"]`)?.value || STAGES.find((stage) => stage.id === id)?.tool };
    });
    const topic = panel.querySelector('#socialPipelineTopic').value.trim();
    if (!topic) { notify('Önce içerik konusunu yaz.'); return; }
    if (!steps.length) { notify('En az bir aşama seç.'); return; }
    active = true; stopRequested = false; results = []; renderResults();
    runButton.disabled = true; stopButton.disabled = false;
    try {
      const selectedCount = steps.length;
      for (let index = 0; index < steps.length; index += 1) {
        if (stopRequested) break;
        const step = steps[index];
        const stage = STAGES.find((item) => item.id === step.id);
        status.textContent = `${index + 1}/${selectedCount} · ${stage.title} çalışıyor…`;
        const previous = results.map((item) => `### ${item.title}\n${item.output}`).join('\n\n');
        const prompt = buildSocialPipelinePrompt({ stageId: step.id, tool: step.tool, topic, platform: panel.querySelector('#socialPipelinePlatform').value, previous });
        const skillContext = typeof buildSkillContext === 'function' ? buildSkillContext(socialSkillStage(step.id), prompt, step.id) : '';
        const output = await generateText(prompt + (skillContext ? '\n\n' + String(skillContext) : ''));
        results.push({ id: step.id, title: stage.title, tool: step.tool, output: String(output ?? '') });
        renderResults();
        status.textContent = `${index + 1}/${selectedCount} · ${stage.title} tamamlandı.`;
      }
      status.textContent = stopRequested ? `Durduruldu. ${results.length}/${selectedCount} aşama tamamlandı.` : `Tamamlandı. ${results.length} aşama sırayla çalıştı.`;
    } catch (error) { status.textContent = `Akış durdu: ${error?.message || 'AI üretim hatası'}`; }
    finally { active = false; runButton.disabled = false; stopButton.disabled = true; }
  });
  return () => { tabs.removeEventListener('click', handleTabClick, true); tab.removeEventListener('click', showPanel); tab.remove(); panel.remove(); };
}
