const byId = (id) => document.getElementById(id);

const state = {
  connected: false,
  proposal: null
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'İstek başarısız');
  return data;
}

function setConnected(connected, tools = []) {
  state.connected = connected;
  byId('status-dot').classList.toggle('online', connected);
  byId('connection-status').textContent = connected
    ? 'Bağlı · ' + tools.length + ' araç'
    : 'Bağlı değil';
  byId('connect-button').disabled = connected;
  byId('disconnect-button').disabled = !connected;
  byId('screenshot-button').disabled = !connected;
  byId('windows-button').disabled = !connected;
  document.querySelectorAll('#type-form button, #click-form button')
    .forEach((button) => { button.disabled = !connected; });
}

function showNotice(message, kind = 'info') {
  const node = byId('connection-help');
  node.textContent = message;
  node.dataset.kind = kind;
}

function showApproval(proposal) {
  state.proposal = proposal;
  const area = byId('approval-area');
  area.replaceChildren();
  const title = document.createElement('strong');
  title.textContent = 'Onay bekliyor: ' + proposal.tool;
  const description = document.createElement('pre');
  description.className = 'approval-details';
  description.textContent = JSON.stringify(proposal.args, null, 2);
  const message = document.createElement('p');
  message.className = 'helper';
  message.textContent = 'Bu işlem bilgisayarda değişiklik yapabilir. Onaylamadan çalıştırılmaz.';
  const controls = document.createElement('div');
  controls.className = 'button-row';
  const approve = document.createElement('button');
  approve.className = 'primary';
  approve.textContent = 'Onayla ve hazırla';
  approve.addEventListener('click', () => approveProposal(proposal.id));
  const deny = document.createElement('button');
  deny.className = 'ghost';
  deny.textContent = 'Reddet';
  deny.addEventListener('click', () => denyProposal(proposal.id));
  controls.append(approve, deny);
  area.append(title, description, message, controls);
}

async function approveProposal(id) {
  try {
    await api('/api/actions/' + id + '/approve', {
      method: 'POST',
      body: { confirm: true }
    });
    const area = byId('approval-area');
    area.replaceChildren();
    const message = document.createElement('p');
    message.textContent = 'Onay verildi. Çalıştırma için ikinci onay düğmesine bas.';
    const run = document.createElement('button');
    run.className = 'primary';
    run.textContent = 'İşlemi şimdi çalıştır';
    run.addEventListener('click', () => executeProposal(id));
    area.append(message, run);
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function denyProposal(id) {
  try {
    await api('/api/actions/' + id + '/deny', { method: 'POST' });
    state.proposal = null;
    byId('approval-area').textContent = 'İşlem reddedildi.';
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function executeProposal(id) {
  try {
    const result = await api('/api/actions/' + id + '/execute', { method: 'POST' });
    state.proposal = null;
    byId('approval-area').textContent = 'İşlem tamamlandı: ' + result.action.tool;
    if (result.result?.text) byId('window-output').textContent = result.result.text;
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function connect() {
  byId('connect-button').disabled = true;
  showNotice('HopToDesk MCP bağlantısı deneniyor...');
  try {
    const result = await api('/api/connect/hoptodesk', { method: 'POST' });
    setConnected(true, result.connection.tools);
    showNotice('HopToDesk MCP bağlandı. Yazma ve fare işlemleri ayrı ayrı onay ister.', 'success');
  } catch (error) {
    setConnected(false);
    showNotice(error.message, 'error');
  } finally {
    byId('connect-button').disabled = state.connected;
  }
}

async function refreshStatus() {
  try {
    const result = await api('/api/session');
    setConnected(result.connection.connected, result.connection.tools || []);
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function readScreenshot() {
  try {
    const result = await api('/api/read/screenshot', { method: 'POST' });
    if (result.image) {
      byId('screen-image').src = 'data:' + result.image.mimeType + ';base64,' + result.image.data;
      byId('screen-image').hidden = false;
      byId('screen-placeholder').hidden = true;
    } else {
      showNotice(result.text || 'HopToDesk ekran görüntüsü döndürmedi.', 'error');
    }
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function readWindows() {
  try {
    const result = await api('/api/read/windows', { method: 'POST' });
    const output = byId('window-output');
    output.hidden = false;
    output.textContent = result.text || 'Açık pencere bilgisi alınamadı.';
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function propose(tool, args) {
  try {
    const result = await api('/api/actions/propose', {
      method: 'POST',
      body: { tool, args }
    });
    showApproval(result.proposal);
  } catch (error) {
    showNotice(error.message, 'error');
  }
}

async function loadProviders() {
  const result = await api('/api/providers');
  const list = byId('provider-list');
  list.replaceChildren();
  for (const provider of result.providers) {
    const item = document.createElement('article');
    item.className = 'provider-item';
    const copy = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = provider.name + ' · ' + provider.role;
    const description = document.createElement('p');
    description.textContent = provider.description;
    const meta = document.createElement('span');
    meta.className = 'provider-meta';
    meta.textContent = provider.license + ' · ' + provider.integration;
    copy.append(name, description, meta);
    const link = document.createElement('a');
    link.href = provider.webClient || provider.website;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = provider.webClient ? 'Web bağlantısı' : 'Projeyi incele';
    item.append(copy, link);
    list.append(item);
  }
}

byId('connect-button').addEventListener('click', connect);
byId('disconnect-button').addEventListener('click', async () => {
  await api('/api/disconnect', { method: 'POST' }).catch((error) => showNotice(error.message, 'error'));
  setConnected(false);
});
byId('refresh-button').addEventListener('click', refreshStatus);
byId('screenshot-button').addEventListener('click', readScreenshot);
byId('windows-button').addEventListener('click', readWindows);

byId('type-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = byId('type-text').value;
  if (text.trim()) propose('type_text', { text });
});
byId('click-form').addEventListener('submit', (event) => {
  event.preventDefault();
  propose('mouse_click', {
    x: Number(byId('click-x').value),
    y: Number(byId('click-y').value),
    button: byId('click-button').value,
    click_count: 1
  });
});

Promise.all([loadProviders(), refreshStatus()]).catch((error) => showNotice(error.message, 'error'));