import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionBroker } from '../src/permission-broker.mjs';
import { validateToolArguments } from '../src/protocol.mjs';

test('write actions start pending and cannot be consumed before approval', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'mouse_click',
    args: { x: 120, y: 80, button: 'left' }
  });
  assert.equal(proposal.status, 'pending');
  assert.throws(() => broker.consume(proposal.id), /not been approved/);
});

test('write action requires explicit approval and is one-time', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'type_text',
    args: { text: 'Test message' }
  });
  assert.throws(() => broker.approve(proposal.id, false), /explicit user confirmation/);
  broker.approve(proposal.id, true);
  const consumed = broker.consume(proposal.id);
  assert.equal(consumed.tool, 'type_text');
  assert.deepEqual(consumed.args, { text: 'Test message' });
  assert.throws(() => broker.consume(proposal.id), /not found or expired/);
});

test('read-only tools cannot be submitted as write proposals', () => {
  const broker = new PermissionBroker();
  assert.throws(() => broker.propose({ tool: 'screenshot', args: {} }), /Only write actions/);
});

test('unknown tools and malformed coordinates are rejected', () => {
  assert.throws(() => validateToolArguments('run_command', { command: 'whoami' }), /not enabled/);
  assert.throws(() => validateToolArguments('mouse_click', { x: -1, y: 20 }), /x must be an integer/);
});

test('type_text has a strict size and content limit', () => {
  assert.throws(() => validateToolArguments('type_text', { text: 'x'.repeat(1201) }), /1200 safe characters/);
  assert.throws(() => validateToolArguments('type_text', { text: 'bad\u0000text' }), /1200 safe characters/);
});