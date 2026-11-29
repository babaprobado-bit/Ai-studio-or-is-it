import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('the Android WebRTC viewer maps a drag gesture to source and destination desktop coordinates', async () => {
  const script = await readFile(
    new URL('../android/app/src/main/assets/stream-viewer.js', import.meta.url),
    'utf8'
  );
  const listeners = new Map();
  const dragRequests = [];
  const actionRequests = [];
  const video = {
    videoWidth: 1600,
    videoHeight: 900,
    srcObject: {},
    addEventListener(name, callback) {
      listeners.set(name, callback);
    },
    getBoundingClientRect() {
      return { left: 20, top: 30, width: 800, height: 450 };
    },
    setPointerCapture() {},
    pause() {}
  };
  const status = { textContent: '' };
  const window = {
    PocketPCBridge: {
      updateStatus(message) { status.textContent = message; },
      sendSignal() {},
      requestMouseAction(...args) { actionRequests.push(args); },
      requestMouseDrag(...args) { dragRequests.push(args); }
    }
  };

  runInNewContext(script, {
    document: {
      getElementById(id) {
        return id === 'remote-screen' ? video : status;
      }
    },
    window,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON
  });

  listeners.get('pointerdown')({
    pointerId: 7,
    clientX: 120,
    clientY: 130,
    preventDefault() {}
  });
  listeners.get('pointermove')({
    pointerId: 7,
    clientX: 320,
    clientY: 230
  });
  listeners.get('pointerup')({
    pointerId: 7,
    clientX: 320,
    clientY: 230,
    preventDefault() {}
  });

  assert.deepEqual(dragRequests, [[200, 200, 600, 400, 'left']]);
  assert.deepEqual(actionRequests, []);
});
