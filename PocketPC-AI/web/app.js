const byId = (id) => document.getElementById(id);

const state = {
  connected: false,
  proposal: null,
  toastTimer: null,
  automationId: null,
  automationTimer: null
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
    credentials: 'same-origin'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showToast(message, kind = 'info') {
  const toast = byId('toast');
  toast.textContent = message;
  toast.dataset.kind = kind;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 3800);
}

function setConnected(connected, tools = [], endpoint = null, provider = byId('provider-select').value) {
  state.connected = Boolean(connected);
  const engine = provider === 'hoptodesk' ? 'HopToDesk' : 'Windows Skydive';
  byId('provider-select').value = provider;
  byId('provider-detail').textContent = engine + ' · Local MCP';
  byId('launch-skydive-button').hidden = provider !== 'skydive';
  const statusText = state.connected ? 'Connected' : 'Not connected';
  byId('status-dot').classList.toggle('connected', state.connected);
  byId('sidebar-status-dot').classList.toggle('connected', state.connected);
  byId('connection-status').textContent = statusText;
  byId('device-status-pill').textContent = state.connected ? 'Connected' : 'Disconnected';
  byId('device-status-pill').classList.toggle('connected', state.connected);
  byId('sidebar-session-name').textContent = state.connected ? 'Windows workstation' : 'No active session';
  byId('sidebar-session-detail').textContent = state.connected ? 'Connected · ' + engine : 'This device · Local';
  byId('connection-detail').textContent = state.connected ? 'Established' : 'Not established';
  byId('endpoint-detail').textContent = state.connected ? (endpoint || 'Local MCP') : 'Not detected';
  byId('tools-count').textContent = String(tools.length);
  byId('connect-button').disabled = state.connected;
  byId('disconnect-button').disabled = !state.connected;
  byId('provider-select').disabled = state.connected;
  byId('live-control-button').disabled = !state.connected;
  byId('live-control-button').textContent = state.automationId ? 'Stop live control' : 'Start live control';
  byId('screenshot-button').disabled = !state.connected;
  document.querySelectorAll('#type-form button, .key-button')
    .forEach((button) => { button.disabled = !state.connected; });
}

function showError(error) {
  showToast(error?.message || 'Something went wrong', 'error');
}

function clearApproval() {
  state.proposal = null;
  const area = byId('approval-area');
  area.replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'empty-review';
  const check = document.createElement('span');
  check.textContent = '✓';
  const text = document.createElement('p');
  text.textContent = 'No actions waiting for approval.';
  empty.append(check, text);
  area.append(empty);
  byId('review-count').textContent = '0';
}

function showApproved(proposal) {
  state.proposal = proposal;
  const area = byId('approval-area');
  area.replaceChildren();
  byId('review-count').textContent = '1';
  const label = document.createElement('div');
  label.className = 'approved-label';
  label.textContent = 'APPROVED · NOT YET EXECUTED';
  const title = document.createElement('strong');
  title.className = 'approved-action-title';
  title.textContent = proposal.tool.replaceAll('_', ' ');
  const details = document.createElement('pre');
  details.className = 'approval-details';
  details.textContent = JSON.stringify(proposal.args, null, 2);
  const copy = document.createElement('p');
  copy.className = 'review-hint';
  copy.textContent = 'The approval is saved. Execute only when you are ready.';
  const run = document.createElement('button');
  run.className = 'button button-primary button-full';
  run.type = 'button';
  run.textContent = 'Execute approved action';
  run.addEventListener('click', () => executeProposal(proposal.id));
  const cancel = document.createElement('button');
  cancel.className = 'button button-quiet';
  cancel.type = 'button';
  cancel.textContent = 'Cancel approval';
  cancel.addEventListener('click', () => cancelProposal(proposal.id));
  area.append(label, title, details, copy, run, cancel);
}

function showApproval(proposal) {
  state.proposal = proposal;
  const area = byId('approval-area');
  area.replaceChildren();
  byId('review-count').textContent = '1';
  const header = document.createElement('div');
  header.className = 'review-title-row';
  const title = document.createElement('strong');
  title.textContent = proposal.tool.replaceAll('_', ' ');
  const badge = document.createElement('span');
  badge.className = 'review-pending';
  badge.textContent = 'PENDING';
  header.append(title, badge);
  const args = document.createElement('pre');
  args.className = 'approval-details';
  args.textContent = JSON.stringify(proposal.args, null, 2);
  const hint = document.createElement('p');
  hint.className = 'review-hint';
  hint.textContent = 'This will change something on the connected PC. Check the details before approving.';
  const actions = document.createElement('div');
  actions.className = 'review-actions';
  const approve = document.createElement('button');
  approve.className = 'button button-primary button-full';
  approve.type = 'button';
  approve.textContent = 'Approve action';
  approve.addEventListener('click', () => approveProposal(proposal.id));
  const deny = document.createElement('button');
  deny.className = 'button button-quiet';
  deny.type = 'button';
  deny.textContent = 'Deny';
  deny.addEventListener('click', () => denyProposal(proposal.id));
  actions.append(approve, deny);
  area.append(header, args, hint, actions);
}

async function approveProposal(id) {
  try {
    await api('/api/actions/' + id + '/approve', {
      method: 'POST',
      body: { confirm: true }
    });
    showApproved(state.proposal);
    showToast('Approval recorded. The action has not run yet.', 'success');
  } catch (error) {
    showError(error);
  }
}

async function denyProposal(id) {
  try {
    await api('/api/actions/' + id + '/deny', { method: 'POST' });
    clearApproval();
    showToast('Action denied.', 'info');
  } catch (error) {
    showError(error);
  }
}

async function cancelProposal(id) {
  try {
    await api('/api/actions/' + id + '/cancel', { method: 'POST' });
    clearApproval();
    showToast('Approval cancelled. Nothing was sent to the PC.', 'info');
  } catch (error) {
    showError(error);
  }
}

async function executeProposal(id) {
  try {
    const result = await api('/api/actions/' + id + '/execute', { method: 'POST' });
    clearApproval();
    showToast('Action executed: ' + result.action.tool.replaceAll('_', ' '), 'success');
    if (result.result?.text) {
      const output = document.createElement('pre');
      output.className = 'approval-details';
      output.textContent = result.result.text;
      byId('approval-area').replaceChildren(output);
    }
  } catch (error) {
    showError(error);
  }
}

async function connect() {
  byId('connect-button').disabled = true;
  const provider = byId('provider-select').value;
  const engine = provider === 'skydive' ? 'Windows Skydive' : 'HopToDesk';
  showToast('Connecting to ' + engine + ' on this PC…');
  try {
    const result = await api('/api/connect', { method: 'POST', body: { provider } });
    setConnected(true, result.connection.tools, result.connection.endpoint, result.connection.provider);
    showToast(engine + ' connected. Desktop screenshot is ready.', 'success');
  } catch (error) {
    setConnected(false, [], null, provider);
    showError(error);
  } finally {
    byId('connect-button').disabled = state.connected;
  }
}

async function launchSkydive() {
  const button = byId('launch-skydive-button');
  button.disabled = true;
  try {
    const result = await api('/api/skydive/launch', { method: 'POST' });
    showToast(result.alreadyRunning
      ? 'Windows Skydive is already open. Start its local server, then connect.'
      : 'Windows Skydive opened. Choose “This PC only” and press Start server, then connect.', 'success');
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
}

function clearAutomationRenewal() {
  if (state.automationTimer) clearInterval(state.automationTimer);
  state.automationTimer = null;
}

function armAutomationRenewal() {
  clearAutomationRenewal();
  state.automationTimer = setInterval(async () => {
    if (!state.automationId) return;
    try {
      await api('/api/automation/renew', {
        method: 'POST',
        body: { sessionId: state.automationId }
      });
    } catch (error) {
      state.automationId = null;
      clearAutomationRenewal();
      byId('live-control-button').textContent = 'Start live control';
      showToast('Live control lease expired. Start it again before sending input.', 'error');
    }
  }, 20_000);
}

async function stopLiveControl(showMessage = true) {
  const sessionId = state.automationId;
  state.automationId = null;
  clearAutomationRenewal();
  byId('live-control-button').textContent = 'Start live control';
  if (sessionId) {
    try {
      await api('/api/automation/stop', {
        method: 'POST',
        body: { sessionId }
      });
      if (showMessage) showToast('Live control stopped.', 'success');
    } catch (error) {
      if (showMessage) showError(error);
    }
  }
}

async function toggleLiveControl() {
  if (!state.connected) return;
  if (state.automationId) {
    await stopLiveControl();
    return;
  }
  const button = byId('live-control-button');
  button.disabled = true;
  try {
    const grant = await api('/api/automation/start', { method: 'POST', body: {} });
    state.automationId = grant.sessionId;
    armAutomationRenewal();
    button.textContent = 'Stop live control';
    showToast('Live control active. Input is sent directly until stopped or the session limit is reached.', 'success');
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = !state.connected;
  }
}

async function refreshStatus() {
  try {
    const result = await api('/api/session');
    setConnected(
      result.connection.connected,
      result.connection.tools || [],
      result.connection.endpoint,
      result.connection.provider || byId('provider-select').value
    );
    if (result.automation?.active && result.automation.sessionId) {
      state.automationId = result.automation.sessionId;
      armAutomationRenewal();
      byId('live-control-button').textContent = 'Stop live control';
    } else if (state.automationId) {
      state.automationId = null;
      clearAutomationRenewal();
      byId('live-control-button').textContent = 'Start live control';
    }
    const pending = result.pendingApprovals?.[0];
    const approved = result.approvedActions?.[0];
    if (pending) showApproval(pending);
    else if (approved) showApproved(approved);
    else clearApproval();
  } catch (error) {
    showError(error);
  }
}

async function readScreenshot() {
  byId('screenshot-button').disabled = true;
  try {
    const result = await api('/api/read/screenshot', { method: 'POST' });
    if (result.image) {
      const image = byId('screen-image');
      image.onload = () => {
        byId('screen-resolution').textContent =
          image.naturalWidth + ' × ' + image.naturalHeight;
      };
      image.src = 'data:' + result.image.mimeType + ';base64,' + result.image.data;
      image.hidden = false;
      byId('screen-placeholder').hidden = true;
      byId('screen-overlay-hint').hidden = false;
      showToast('Screen snapshot updated.', 'success');
    } else {
      throw new Error(result.text || 'No screenshot was returned.');
    }
  } catch (error) {
    showError(error);
  } finally {
    byId('screenshot-button').disabled = !state.connected;
  }
}

async function propose(tool, args) {
  try {
    if (state.automationId) {
      const task = tool === 'type_text'
        ? args.text
        : 'User enabled live desktop control for this Windows session.';
      const result = await api('/api/actions/propose', {
        method: 'POST',
        body: {
          tool,
          args,
          autonomous: true,
          task,
          automationId: state.automationId
        }
      });
      showToast(result.action?.status === 'executed'
        ? 'Sent ' + tool.replaceAll('_', ' ') + ' to Windows.'
        : 'Windows Skydive accepted the input.', 'success');
      return;
    }
    const result = await api('/api/actions/propose', {
      method: 'POST',
      body: { tool, args }
    });
    showApproval(result.proposal);
    showToast('Review the action before it is sent.', 'info');
  } catch (error) {
    showError(error);
  }
}

async function loadLanInfo() {
  const code = byId('pairing-code');
  const expiry = byId('pairing-code-expiry');
  const addresses = byId('pairing-addresses');
  const list = byId('paired-device-list');
  try {
    const result = await api('/api/lan-info');
    list.replaceChildren();
    if (!result.enabled) {
      code.textContent = 'LAN mode is off';
      expiry.textContent = 'Start the Windows agent with npm run start:lan to pair a phone.';
      addresses.textContent = '';
      byId('pairing-qr').hidden = true;
      byId('pairing-qr').removeAttribute('src');
    } else {
      code.textContent = result.pairing?.code || 'Code expired';
      expiry.textContent = result.pairing?.expiresAt
        ? 'Expires at ' + new Date(result.pairing.expiresAt).toLocaleTimeString()
        : 'Restart the Windows agent to generate a fresh pairing code.';
      addresses.textContent = (result.addresses || []).join('  ·  ');
      const qr = byId('pairing-qr');
      qr.hidden = !result.qrDataUrl;
      if (result.qrDataUrl) qr.src = result.qrDataUrl;
    }

    const devices = result.devices || [];
    if (!devices.length) {
      const empty = document.createElement('div');
      empty.className = 'device-empty';
      empty.textContent = result.enabled
        ? 'No phones paired yet.'
        : 'Paired-device management becomes available when LAN mode is enabled.';
      list.append(empty);
      return;
    }

    for (const device of devices) {
      const row = document.createElement('div');
      row.className = 'paired-device-row';
      const info = document.createElement('div');
      info.className = 'paired-device-info';
      const name = document.createElement('strong');
      name.textContent = device.name;
      const detail = document.createElement('span');
      detail.textContent = 'Paired ' + new Date(device.createdAt).toLocaleString();
      info.append(name, detail);

      const revoke = document.createElement('button');
      revoke.className = 'button button-quiet';
      revoke.type = 'button';
      revoke.textContent = 'Revoke';
      revoke.addEventListener('click', async () => {
        if (!window.confirm('Revoke access for ' + device.name + '?')) return;
        try {
          await api('/api/device/revoke', {
            method: 'POST',
            body: { deviceId: device.id }
          });
          showToast('Device access revoked.', 'success');
          await loadLanInfo();
        } catch (error) {
          showError(error);
        }
      });
      row.append(info, revoke);
      list.append(row);
    }
  } catch (error) {
    code.textContent = 'Local access only';
    expiry.textContent = 'Open the panel on the Windows computer to manage pairing.';
    addresses.textContent = '';
    list.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'device-empty';
    empty.textContent = 'Device management is restricted to the Windows computer.';
    list.append(empty);
  }
}

async function loadProviders() {
  const result = await api('/api/providers');
  const list = byId('provider-list');
  list.replaceChildren();
  for (const provider of result.providers) {
    const item = document.createElement('article');
    item.className = 'engine-item';
    const info = document.createElement('div');
    info.className = 'engine-info';
    const title = document.createElement('div');
    title.className = 'engine-title-row';
    const name = document.createElement('strong');
    name.textContent = provider.name;
    const role = document.createElement('span');
    role.textContent = provider.role;
    title.append(name, role);
    const description = document.createElement('p');
    description.textContent = provider.description;
    info.append(title, description);
    const right = document.createElement('div');
    right.className = 'engine-right';
    const license = document.createElement('span');
    license.className = 'license-tag';
    license.textContent = provider.license;
    const link = document.createElement('a');
    link.href = provider.webClient || provider.website;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Visit ↗';
    right.append(license, link);
    item.append(info, right);
    list.append(item);
  }
}

function requestScreenClick(event, button = 'left') {
  const image = byId('screen-image');
  if (!state.connected || image.hidden || !image.naturalWidth || !image.naturalHeight) return;
  const rect = image.getBoundingClientRect();
  const x = Math.round((event.clientX - rect.left) / rect.width * image.naturalWidth);
  const y = Math.round((event.clientY - rect.top) / rect.height * image.naturalHeight);
  if (x < 0 || y < 0 || x >= image.naturalWidth || y >= image.naturalHeight) return;
  propose('mouse_click', { x, y, button, click_count: 1 });
}

byId('connect-button').addEventListener('click', connect);
byId('launch-skydive-button').addEventListener('click', launchSkydive);
byId('live-control-button').addEventListener('click', toggleLiveControl);
byId('provider-select').addEventListener('change', async () => {
  const provider = byId('provider-select').value;
  if (state.connected) {
    await stopLiveControl(false);
    try {
      await api('/api/disconnect', { method: 'POST' });
    } catch (error) {
      showError(error);
    }
    setConnected(false, [], null, provider);
    byId('screen-image').hidden = true;
    byId('screen-placeholder').hidden = false;
    byId('screen-overlay-hint').hidden = true;
  } else {
    byId('provider-detail').textContent =
      (provider === 'skydive' ? 'Windows Skydive' : 'HopToDesk') + ' · Local MCP';
    byId('launch-skydive-button').hidden = provider !== 'skydive';
  }
});
byId('disconnect-button').addEventListener('click', async () => {
  try {
    await stopLiveControl(false);
    await api('/api/disconnect', { method: 'POST' });
    setConnected(false);
    byId('screen-image').hidden = true;
    byId('screen-placeholder').hidden = false;
    byId('screen-overlay-hint').hidden = true;
    byId('screen-resolution').textContent = 'Waiting for screen';
    clearApproval();
    showToast('Session disconnected.', 'success');
  } catch (error) {
    showError(error);
  }
});
byId('refresh-button').addEventListener('click', refreshStatus);
byId('screenshot-button').addEventListener('click', readScreenshot);
byId('type-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = byId('type-text').value;
  if (text.trim()) propose('type_text', { text });
});
document.querySelectorAll('.key-button').forEach((button) => {
  button.addEventListener('click', () => propose('key_press', { key: button.dataset.key }));
});
byId('screen-image').addEventListener('click', (event) => requestScreenClick(event, 'left'));
byId('screen-image').addEventListener('contextmenu', (event) => {
  event.preventDefault();
  requestScreenClick(event, 'right');
});
byId('screen-image').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    const rect = byId('screen-image').getBoundingClientRect();
    requestScreenClick({
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    }, 'left');
  }
});

byId('refresh-device-list').addEventListener('click', loadLanInfo);
Promise.all([loadProviders(), refreshStatus(), loadLanInfo()]).catch(showError);