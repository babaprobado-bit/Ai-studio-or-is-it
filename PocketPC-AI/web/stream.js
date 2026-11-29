(() => {
  const byId = (id) => document.getElementById(id);
  const state = { stream: null, peer: null, socket: null, pendingCandidates: [], started: false };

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

  function setStatus(message, error = false) {
    const status = byId('stream-status');
    if (status) {
      status.textContent = message;
      status.dataset.error = error ? 'true' : 'false';
    }
  }

  function send(message) {
    if (state.socket && state.socket.readyState === WebSocket.OPEN) {
      state.socket.send(JSON.stringify(message));
    }
  }

  async function refreshDevices() {
    const select = byId('stream-device-select');
    if (!select) return;
    try {
      const info = await api('/api/lan-info');
      select.replaceChildren(new Option('Choose a paired phone', ''));
      for (const device of info.devices || []) select.add(new Option(device.name, device.id));
      const enabled = Boolean(info.enabled && (info.devices || []).length);
      byId('start-stream-button').disabled = !enabled;
      if (!info.enabled) setStatus('Start the Windows agent in HTTPS LAN mode first.');
      else if (!enabled) setStatus('Pair an Android phone before sharing the screen.');
      else setStatus('Ready · choose the paired phone and start sharing.');
    } catch (error) {
      select.replaceChildren(new Option('Windows-local panel required', ''));
      byId('start-stream-button').disabled = true;
      setStatus(error.message || 'Device list unavailable.', true);
    }
  }

  async function addRemoteCandidate(candidate) {
    if (!state.peer || !state.peer.remoteDescription) {
      state.pendingCandidates.push(candidate);
      return;
    }
    try { await state.peer.addIceCandidate(candidate); }
    catch { setStatus('A network candidate could not be added.', true); }
  }

  async function flushRemoteCandidates() {
    const queued = state.pendingCandidates.splice(0);
    for (const candidate of queued) await addRemoteCandidate(candidate);
  }

  async function createOffer() {
    if (!state.peer || !state.socket || state.socket.readyState !== WebSocket.OPEN) return;
    const offer = await state.peer.createOffer();
    await state.peer.setLocalDescription(offer);
    send({ type: 'offer', sdp: state.peer.localDescription.sdp });
    setStatus('Offer sent · waiting for the phone to answer.');
  }

  async function handleSignal(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'peer-ready') await createOffer();
    else if (message.type === 'answer' && state.peer) {
      await state.peer.setRemoteDescription({ type: 'answer', sdp: message.sdp });
      await flushRemoteCandidates();
      setStatus('Phone connected · live screen is being sent directly over Wi-Fi.');
    } else if (message.type === 'candidate') await addRemoteCandidate(message.candidate);
    else if (message.type === 'peer-disconnected' || message.type === 'stop') {
      stopStream(false);
      setStatus('Phone disconnected · screen sharing stopped.');
    }
  }

  async function startStream() {
    if (state.started) return;
    const deviceId = byId('stream-device-select').value;
    if (!deviceId) return setStatus('Choose a paired phone first.', true);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      return setStatus('This browser does not support secure screen sharing. Open this panel in a current Chrome or Edge browser.', true);
    }

    // Keep this call directly in the click handler so the browser displays its screen-sharing consent picker.
    let capturePromise;
    try {
      capturePromise = navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 } },
        audio: false
      });
    } catch (error) {
      return setStatus(error.message || 'Screen sharing could not start.', true);
    }

    byId('start-stream-button').disabled = true;
    setStatus('Choose which screen or window to share in the browser prompt.');
    try {
      state.stream = await capturePromise;
      const ticket = await api('/api/stream/host-ticket', { method: 'POST', body: { deviceId } });
      state.peer = new RTCPeerConnection({ iceServers: [] });
      for (const track of state.stream.getTracks()) state.peer.addTrack(track, state.stream);
      state.peer.onicecandidate = (event) => {
        send({ type: 'candidate', candidate: event.candidate ? event.candidate.toJSON() : null });
      };
      state.peer.onconnectionstatechange = () => {
        if (state.peer && state.peer.connectionState === 'failed') {
          setStatus('Direct Wi-Fi connection failed. Check that both devices are on the same network.', true);
          stopStream(false);
        }
      };
      const preview = byId('host-stream-preview');
      preview.srcObject = state.stream;
      preview.hidden = false;
      for (const track of state.stream.getVideoTracks()) {
        track.addEventListener('ended', () => stopStream(true), { once: true });
      }

      const signalUrl = new URL('/api/stream/signal', window.location.href);
      signalUrl.protocol = 'wss:';
      signalUrl.searchParams.set('ticket', ticket.ticket);
      state.socket = new WebSocket(signalUrl);
      state.socket.addEventListener('open', () => setStatus('Secure signaling connected · waiting for the phone…'));
      state.socket.addEventListener('message', async (event) => {
        try { await handleSignal(JSON.parse(event.data)); }
        catch (error) { setStatus(error.message || 'Signaling failed.', true); stopStream(false); }
      });
      state.socket.addEventListener('close', () => {
        if (state.started) stopStream(false);
      });
      state.socket.addEventListener('error', () => setStatus('Signaling connection failed.', true));
      state.started = true;
      byId('stop-stream-button').disabled = false;
      setStatus('Screen sharing is active · the browser shows a sharing indicator.');
    } catch (error) {
      stopStream(false);
      setStatus(error.message || 'Could not start the live stream.', true);
      byId('start-stream-button').disabled = false;
    }
  }

  function stopStream(notifyPeer = true) {
    if (notifyPeer) send({ type: 'stop' });
    if (state.socket) {
      const socket = state.socket;
      state.socket = null;
      try { socket.close(1000, 'Screen sharing stopped'); } catch {}
    }
    if (state.peer) {
      try { state.peer.close(); } catch {}
      state.peer = null;
    }
    if (state.stream) {
      for (const track of state.stream.getTracks()) track.stop();
      state.stream = null;
    }
    const preview = byId('host-stream-preview');
    if (preview) {
      preview.pause();
      preview.srcObject = null;
      preview.hidden = true;
    }
    state.pendingCandidates = [];
    state.started = false;
    byId('stop-stream-button').disabled = true;
    byId('start-stream-button').disabled = !byId('stream-device-select').value;
  }

  byId('start-stream-button')?.addEventListener('click', startStream);
  byId('stop-stream-button')?.addEventListener('click', () => {
    stopStream(true);
    setStatus('Screen sharing stopped.');
  });
  byId('refresh-stream-devices')?.addEventListener('click', refreshDevices);
  refreshDevices();
})();
