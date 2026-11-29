import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { StreamSignaling } from '../src/stream-signaling.mjs';

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent = [];
  closeCode = null;
  send(value) { this.sent.push(JSON.parse(value)); }
  close(code) {
    this.closeCode = code;
    this.readyState = 3;
    this.emit('close');
  }
  message(value) { this.emit('message', Buffer.from(JSON.stringify(value))); }
}

test('stream tickets are single-use, role-bound and short-lived', () => {
  let now = 1000;
  const signaling = new StreamSignaling({ ticketTtlMs: 5000, now: () => now });
  const ticket = signaling.issueTicket({ role: 'viewer', deviceId: 'device-1234' });
  assert.deepEqual(signaling.consumeTicket(ticket), { role: 'viewer', deviceId: 'device-1234' });
  assert.equal(signaling.consumeTicket(ticket), null);
  const expired = signaling.issueTicket({ role: 'host', deviceId: 'device-1234' });
  now += 5000;
  assert.equal(signaling.consumeTicket(expired), null);
});

test('host and viewer exchange only allowed WebRTC signaling messages', () => {
  const signaling = new StreamSignaling();
  const deviceId = 'device-1234';
  const host = new FakeSocket();
  const viewer = new FakeSocket();
  signaling.attach(host, signaling.consumeTicket(signaling.issueTicket({ role: 'host', deviceId })));
  signaling.attach(viewer, signaling.consumeTicket(signaling.issueTicket({ role: 'viewer', deviceId })));
  assert.ok(host.sent.some((entry) => entry.type === 'peer-ready'));
  assert.ok(viewer.sent.some((entry) => entry.type === 'peer-ready'));
  host.message({ type: 'offer', sdp: 'v=0\\r\\n' });
  assert.ok(viewer.sent.some((entry) => entry.type === 'offer' && entry.sdp === 'v=0\\r\\n'));
  viewer.message({ type: 'answer', sdp: 'v=0\\r\\n' });
  assert.ok(host.sent.some((entry) => entry.type === 'answer' && entry.sdp === 'v=0\\r\\n'));
  const candidate = { candidate: 'candidate:1 1 udp 1 192.168.1.2 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  viewer.message({ type: 'candidate', candidate });
  assert.ok(host.sent.some((entry) => entry.type === 'candidate' && entry.candidate.candidate === candidate.candidate));
  signaling.close();
  assert.equal(host.readyState, 3);
  assert.equal(viewer.readyState, 3);
});

test('viewer cannot send an offer and revoking a device closes its stream', () => {
  const signaling = new StreamSignaling();
  const deviceId = 'device-1234';
  const host = new FakeSocket();
  const viewer = new FakeSocket();
  signaling.attach(host, signaling.consumeTicket(signaling.issueTicket({ role: 'host', deviceId })));
  signaling.attach(viewer, signaling.consumeTicket(signaling.issueTicket({ role: 'viewer', deviceId })));
  viewer.message({ type: 'offer', sdp: 'not allowed from viewer' });
  assert.equal(viewer.closeCode, 1008);
  signaling.closeDevice(deviceId);
  assert.equal(host.readyState, 3);
});
