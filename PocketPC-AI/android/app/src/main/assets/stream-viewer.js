(() => {
  const video = document.getElementById('remote-screen');
  const status = document.getElementById('state');
  let peer = null;
  let pendingCandidates = [];
  let activePointer = null;
  let pendingTapTimer = null;
  let lastTap = null;

  function updateStatus(message) {
    status.textContent = message;
    if (window.PocketPCBridge) window.PocketPCBridge.updateStatus(message);
  }

  function send(message) {
    if (window.PocketPCBridge) window.PocketPCBridge.sendSignal(JSON.stringify(message));
  }

  function ensurePeer() {
    if (peer) return peer;
    peer = new RTCPeerConnection({ iceServers: [] });
    peer.addEventListener('track', async (event) => {
      if (event.streams && event.streams[0]) video.srcObject = event.streams[0];
      else {
        const stream = video.srcObject || new MediaStream();
        stream.addTrack(event.track);
        video.srcObject = stream;
      }
      try { await video.play(); } catch {}
      updateStatus('Live desktop connected.');
    });
    peer.addEventListener('icecandidate', (event) => {
      send({ type: 'candidate', candidate: event.candidate ? event.candidate.toJSON() : null });
    });
    peer.addEventListener('connectionstatechange', () => {
      if (!peer) return;
      if (peer.connectionState === 'connected') updateStatus('Live desktop connected.');
      else if (peer.connectionState === 'failed') updateStatus('Direct Wi-Fi connection failed.');
      else if (peer.connectionState === 'disconnected') updateStatus('Live desktop connection interrupted.');
    });
    return peer;
  }

  async function addCandidate(candidate) {
    if (!peer || !peer.remoteDescription) {
      pendingCandidates.push(candidate);
      return;
    }
    try { await peer.addIceCandidate(candidate); }
    catch { updateStatus('A network candidate could not be added.'); }
  }

  async function flushCandidates() {
    const queued = pendingCandidates.splice(0);
    for (const candidate of queued) await addCandidate(candidate);
  }

  async function handleSignal(message) {
    if (message.type === 'peer-ready') {
      ensurePeer();
      updateStatus('Windows is preparing the live stream…');
    } else if (message.type === 'offer') {
      const connection = ensurePeer();
      await connection.setRemoteDescription({ type: 'offer', sdp: message.sdp });
      await flushCandidates();
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      send({ type: 'answer', sdp: connection.localDescription.sdp });
      updateStatus('Connecting to Windows…');
    } else if (message.type === 'candidate') {
      await addCandidate(message.candidate);
    } else if (message.type === 'stop' || message.type === 'peer-disconnected') {
      stopViewer();
      updateStatus('Windows stopped screen sharing.');
    }
  }

  function mapPoint(event) {
    if (!video.videoWidth || !video.videoHeight) return null;
    const rect = video.getBoundingClientRect();
    const scale = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const renderedWidth = video.videoWidth * scale;
    const renderedHeight = video.videoHeight * scale;
    const left = rect.left + (rect.width - renderedWidth) / 2;
    const top = rect.top + (rect.height - renderedHeight) / 2;
    const x = (event.clientX - left) / scale;
    const y = (event.clientY - top) / scale;
    if (x < 0 || y < 0 || x >= video.videoWidth || y >= video.videoHeight) return null;
    return { x: Math.round(x), y: Math.round(y) };
  }

  function askMouse(tool, point, button, clickCount) {
    if (!window.PocketPCBridge || !point) return;
    if (tool === 'mouse_drag') {
      window.PocketPCBridge.requestMouseDrag(
        point.from_x, point.from_y, point.to_x, point.to_y, button || 'left');
      return;
    }
    window.PocketPCBridge.requestMouseAction(tool, point.x, point.y, button || 'left', clickCount || 1);
  }

  video.addEventListener('contextmenu', (event) => event.preventDefault());
  video.addEventListener('pointerdown', (event) => {
    if (!video.srcObject) return;
    event.preventDefault();
    video.setPointerCapture(event.pointerId);
    activePointer = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      downAt: Date.now(),
      moved: false
    };
  });
  video.addEventListener('pointermove', (event) => {
    if (!activePointer || activePointer.id !== event.pointerId) return;
    const dx = event.clientX - activePointer.startX;
    const dy = event.clientY - activePointer.startY;
    if (Math.hypot(dx, dy) > 10) activePointer.moved = true;
  });
  video.addEventListener('pointerup', (event) => {
    if (!activePointer || activePointer.id !== event.pointerId) return;
    event.preventDefault();
    const gesture = activePointer;
    activePointer = null;
    const point = mapPoint(event);
    if (!point) return;
    if (gesture.moved) {
      clearTimeout(pendingTapTimer);
      pendingTapTimer = null;
      lastTap = null;
      const start = mapPoint({ clientX: gesture.startX, clientY: gesture.startY });
      if (!start) return;
      askMouse('mouse_drag', {
        from_x: start.x,
        from_y: start.y,
        to_x: point.x,
        to_y: point.y
      }, 'left');
      return;
    }
    if (Date.now() - gesture.downAt >= 500) {
      clearTimeout(pendingTapTimer);
      pendingTapTimer = null;
      lastTap = null;
      askMouse('mouse_click', point, 'right', 1);
      return;
    }
    const now = Date.now();
    if (lastTap && now - lastTap.at <= 360 &&
        Math.hypot(point.x - lastTap.x, point.y - lastTap.y) <= 24) {
      clearTimeout(pendingTapTimer);
      pendingTapTimer = null;
      lastTap = null;
      askMouse('mouse_click', point, 'left', 2);
      return;
    }
    lastTap = { at: now, x: point.x, y: point.y };
    clearTimeout(pendingTapTimer);
    pendingTapTimer = setTimeout(() => {
      pendingTapTimer = null;
      lastTap = null;
      askMouse('mouse_click', point, 'left', 1);
    }, 360);
  });
  video.addEventListener('pointercancel', () => { activePointer = null; });

  window.viewerSocketReady = () => updateStatus('Secure signaling connected · waiting for Windows…');
  window.onNativeSignal = (encoded) => {
    try {
      const message = JSON.parse(encoded);
      void handleSignal(message).catch((error) => updateStatus(error.message || 'WebRTC negotiation failed.'));
    } catch {
      updateStatus('Invalid signaling message received.');
    }
  };
  window.stopViewer = () => {
    clearTimeout(pendingTapTimer);
    pendingTapTimer = null;
    lastTap = null;
    activePointer = null;
    if (peer) {
      try { peer.close(); } catch {}
      peer = null;
    }
    pendingCandidates = [];
    video.pause();
    video.srcObject = null;
  };
})();
