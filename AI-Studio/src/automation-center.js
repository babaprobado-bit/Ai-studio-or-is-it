const DAY = 24 * 60 * 60 * 1000;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const makeId = () => globalThis.crypto?.randomUUID?.() || 'workflow-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
const cadenceMs = cadence => cadence === 'daily' ? DAY : cadence === 'weekly' ? DAY * 7 : 0;

export async function mountAutomationCenter({
  generateText, scanPrompt = async () => true, readWorkflows = async () => [],
  saveWorkflows = async () => {}, notify = () => {}, logActivity = async () => {}, getAiMode = () => 'Seçili model'
} = {}) {
  const main = document.querySelector('main');
  if (!main || document.getElementById('automationCenter')) return () => {};
  const screen = document.createElement('section');
  screen.className = 'screen workspace-page automation-center-screen';
  screen.id = 'automationCenter';
  screen.innerHTML = `
    <div class="workspace-page-head"><div class="workspace-eyebrow">OPTIONAL MODULE · AUTOMATION</div><h1>Automation Center</h1><p>Tekrarlanan AI görevlerini oluştur, zamanla ve gerektiğinde çalıştır.</p></div>
    <section class="panel"><div class="section-head"><div><div class="eyebrow">NEW WORKFLOW</div><h2>Yeni iş akışı</h2></div><span class="pill">Kullanıcı denetimli</span></div>
      <form id="automationWorkflowForm">
        <label class="field-label" for="automationWorkflowTitle">İş akışı adı</label><input class="input" id="automationWorkflowTitle" maxlength="80" required placeholder="Örn. Haftalık proje özeti">
        <label class="field-label" for="automationWorkflowPrompt">AI görevi</label><textarea class="input" id="automationWorkflowPrompt" rows="4" maxlength="5000" required placeholder="AI'nın hazırlamasını istediğin raporu veya tekrarlanan metin görevini yaz..."></textarea>
        <div class="row-actions"><label class="field-label" for="automationWorkflowCadence">Tekrar</label><select class="input" id="automationWorkflowCadence"><option value="manual">Elle çalıştır</option><option value="daily">Her gün</option><option value="weekly">Her hafta</option></select><span class="grow"></span><button class="btn primary" type="submit">İş akışını kaydet</button></div>
        <label class="team-check"><input type="checkbox" id="automationWorkflowAutoRun"> Zamanı gelince uygulama açıkken otomatik çalıştır (yalnızca AI metin görevi)</label>
        <p class="fineprint">Otomatik çalıştırma varsayılan olarak kapalıdır. Açarsan seçili ücretsiz/yerel model kota kullanarak zamanı geldiğinde çalışır. Uygulama kapalıyken arka planda çalışmaz. Dosya, terminal veya bilgisayar eylemi yapamaz.</p>
      </form>
    </section>
    <section class="panel"><div class="section-head"><div><div class="eyebrow">WORKFLOW LIBRARY</div><h2>Kayıtlı iş akışları</h2></div><span class="pill" id="automationWorkflowCount">0 iş akışı</span></div>
      <div id="automationWorkflowList" class="stack"></div>
    </section>
  `;
  const tools = document.getElementById('tools');
  const homeGrid = document.querySelector('#home .quick-grid');
  const quickCard = document.createElement('button');
  quickCard.type = 'button';quickCard.className = 'quick-card';quickCard.dataset.go = 'automationCenter';
  quickCard.innerHTML = '<span class="quick-icon">⟳</span><strong>Automation Center</strong><small>Yüklenmiş isteğe bağlı modül</small>';
  homeGrid?.append(quickCard);
  main.insertBefore(screen, tools || null);
  const form = screen.querySelector('#automationWorkflowForm');
  const list = screen.querySelector('#automationWorkflowList');
  const count = screen.querySelector('#automationWorkflowCount');
  const cadenceSelect = screen.querySelector('#automationWorkflowCadence');
  const autoRunCheck = screen.querySelector('#automationWorkflowAutoRun');
  let workflows = [];
  let running = false;
  let disposed = false;
  let timer = null;
  try {
    const saved = await readWorkflows();
    workflows = Array.isArray(saved) ? saved.filter(item => item && typeof item.id === 'string' && typeof item.prompt === 'string').slice(0, 50) : [];
  } catch { workflows = []; }

  const persist = async () => saveWorkflows(workflows.slice(0, 50));
  const render = () => {
    count.textContent = workflows.length + ' iş akışı';
    if (!workflows.length) {
      list.innerHTML = '<div class="composer-plugin-empty">Henüz iş akışı yok. İlk görevi yukarıdan oluştur.</div>';
      return;
    }
    list.innerHTML = workflows.map(item => {
      const due = item.enabled !== false && item.nextRun && Number(item.nextRun) <= Date.now();
      const status = item.enabled === false ? 'Devre dışı' : due ? (item.autoRun ? 'Otomatik çalıştırma sırasını bekliyor' : 'Zamanı geldi · elle başlat') : item.cadence === 'manual' ? 'Elle çalıştırma' : 'Sonraki: ' + (item.nextRun ? new Date(item.nextRun).toLocaleString('tr-TR') : 'İlk çalıştırma bekleniyor');
      return '<article class="workspace-card automation-workflow-card"><div class="workspace-card-icon">⟳</div><h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(status) + '</p><p class="fineprint">' + (item.autoRun ? '<span class="pill">Otomatik · uygulama açıkken</span> ' : '<span class="pill">Elle onay</span> ') + escapeHtml(item.prompt.slice(0, 220)) + (item.prompt.length > 220 ? '…' : '') + '</p>'
        + (item.lastError ? '<p class="fineprint">Son hata: ' + escapeHtml(item.lastError) + '</p>' : '')
        + (item.lastOutput ? '<details><summary>Sonuç / son kayıt</summary><pre class="computer-control-windows">' + escapeHtml(item.lastOutput.slice(0, 5000)) + '</pre></details>' : '')
        + '<div class="row-actions"><button type="button" class="btn primary small" data-automation-run="' + escapeHtml(item.id) + '" ' + (running || item.enabled === false ? 'disabled' : '') + '>Şimdi çalıştır</button><button type="button" class="btn ghost small" data-automation-toggle="' + escapeHtml(item.id) + '">' + (item.enabled === false ? 'Etkinleştir' : 'Duraklat') + '</button><button type="button" class="btn ghost small danger-text" data-automation-delete="' + escapeHtml(item.id) + '">Sil</button></div></article>';
    }).join('');
  };
  const scheduleNext = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (disposed || document.hidden || running) return;
    const next = workflows.filter(item => item.enabled !== false && item.autoRun === true && Number(item.nextRun) > 0).sort((a,b)=>Number(a.nextRun)-Number(b.nextRun))[0];
    if (!next) return;
    const delay = Math.max(250, Math.min(2147483000, Number(next.nextRun) - Date.now()));
    timer = setTimeout(() => {
      timer = null;
      if (document.hidden || disposed) return;
      const due = workflows.filter(item => item.enabled !== false && item.autoRun === true && Number(item.nextRun) > 0 && Number(item.nextRun) <= Date.now()).sort((a,b)=>Number(a.nextRun)-Number(b.nextRun))[0];
      if (due) void runWorkflow(due, true);
      else scheduleNext();
    }, delay);
  };
  const runWorkflow = async (item, automatic = false) => {
    if (running || !item || item.enabled === false || typeof generateText !== 'function') return;
    if (automatic && (document.hidden || item.autoRun !== true || Number(item.nextRun) > Date.now())) return;
    if (!automatic && !globalThis.confirm('“' + item.title + '” iş akışı ' + getAiMode() + ' modeline gönderilecek. Model kotası kullanılabilir. Devam edilsin mi?')) return;
    running = true;render();
    try {
      if (!await scanPrompt(item.prompt, 'automation-workflow')) throw new Error('AgentShield görevi engelledi.');
      const result = await generateText('Bu bir kullanıcı tarafından oluşturulmuş AI iş akışıdır. Yalnızca metin çıktısı üret. Dosya, terminal, ağ aracı veya bilgisayar kontrolü eylemi başlatma.\\n\\nİş akışı: ' + item.title + '\\nGörev: ' + item.prompt);
      item.lastOutput = String(result || '').slice(0, 12000);
      item.lastRun = Date.now();
      item.lastError = '';
      const interval = cadenceMs(item.cadence);
      item.nextRun = interval ? item.lastRun + interval : 0;
      await persist();
      await logActivity('Automation Center', automatic ? 'Otomatik tamamlandı' : 'Tamamlandı', item.title + ' · ' + String(result || '').slice(0, 160));
      if (!automatic) notify('İş akışı tamamlandı. Sonucu karttan incele.');
    } catch (error) {
      item.lastError = String(error?.message || 'İş akışı başarısız.').slice(0, 400);
      item.lastRun = Date.now();
      const interval = cadenceMs(item.cadence);
      item.nextRun = interval ? item.lastRun + interval : 0;
      await persist();
      await logActivity('Automation Center', 'Hata', item.title + ' · ' + item.lastError);
      notify(item.lastError);
    } finally {
      running = false;render();scheduleNext();
    }
  };
  cadenceSelect.addEventListener('change',()=>{if(cadenceSelect.value==='manual')autoRunCheck.checked=false;autoRunCheck.disabled=cadenceSelect.value==='manual';});
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const title = screen.querySelector('#automationWorkflowTitle').value.trim();
    const prompt = screen.querySelector('#automationWorkflowPrompt').value.trim();
    const cadence = cadenceSelect.value;
    if (!title || !prompt || workflows.length >= 50) return;
    const autoRun = autoRunCheck.checked && cadence !== 'manual';
    if(autoRun&&!globalThis.confirm('Bu iş akışı belirlediğin günlük/haftalık zamanda uygulama açıkken otomatik olarak AI modeline gönderilecek. Ücretsiz model kotası kullanılabilir. Terminal, dosya ve bilgisayar eylemi yapılmaz. Otomatik çalıştırmayı etkinleştir?'))return;
    const interval = cadenceMs(cadence);
    const item = { id: makeId(), title: title.slice(0, 80), prompt: prompt.slice(0, 5000), cadence: ['manual','daily','weekly'].includes(cadence) ? cadence : 'manual', autoRun, enabled: true, nextRun: interval ? Date.now() + interval : 0, lastRun: 0, lastOutput: '', lastError: '' };
    workflows.unshift(item);
    await persist();
    form.reset();cadenceSelect.value='manual';autoRunCheck.checked=false;autoRunCheck.disabled=true;
    render();scheduleNext();
    notify(autoRun?'Otomatik iş akışı kaydedildi. Yalnızca uygulama açıkken ve zamanı geldiğinde çalışır.':'İş akışı kaydedildi.');
    await logActivity('Automation Center', 'İş akışı kaydedildi', item.title);
  });
  list.addEventListener('click', async event => {
    const runButton = event.target.closest('[data-automation-run]');
    if (runButton) {const item=workflows.find(row=>row.id===runButton.dataset.automationRun);await runWorkflow(item,false);return;}
    const toggleButton = event.target.closest('[data-automation-toggle]');
    if (toggleButton) {
      const item = workflows.find(row => row.id === toggleButton.dataset.automationToggle);
      if (item) { item.enabled = item.enabled === false; await persist(); render();scheduleNext(); }
      return;
    }
    const deleteButton = event.target.closest('[data-automation-delete]');
    if (deleteButton) {
      if (!globalThis.confirm('Bu iş akışı ve yerel kaydı silinsin mi?')) return;
      workflows = workflows.filter(row => row.id !== deleteButton.dataset.automationDelete);
      await persist(); render();scheduleNext();
    }
  });
  const onVisibilityChange = () => {if(document.hidden){if(timer)clearTimeout(timer);timer=null;}else scheduleNext();};
  document.addEventListener('visibilitychange',onVisibilityChange);
  cadenceSelect.dispatchEvent(new Event('change'));
  render();scheduleNext();
  return () => {disposed=true;if(timer)clearTimeout(timer);timer=null;document.removeEventListener('visibilitychange',onVisibilityChange);screen.remove();quickCard.remove();};
}
