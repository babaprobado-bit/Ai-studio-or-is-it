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

test('only one action may wait for a decision at a time', () => {
  const broker = new PermissionBroker();
  const first = broker.propose({
    tool: 'mouse_click',
    args: { x: 10, y: 20 }
  });
  assert.throws(() => broker.propose({
    tool: 'key_press',
    args: { key: 'Enter' }
  }), /Resolve the current action/);
  broker.deny(first.id);
  assert.equal(broker.listPending().length, 0);
  assert.doesNotThrow(() => broker.propose({
    tool: 'key_press',
    args: { key: 'Enter' }
  }));
});

test('approved actions survive status reads and can be cancelled before execution', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'mouse_click',
    args: { x: 100, y: 120 }
  });
  broker.approve(proposal.id, true);
  assert.equal(broker.listApproved()[0].id, proposal.id);
  assert.equal(broker.cancel(proposal.id).status, 'cancelled');
  assert.equal(broker.listApproved().length, 0);
  assert.throws(() => broker.consume(proposal.id), /not found or expired/);
});

test('approval expires and cannot be used after timeout', async () => {
  const broker = new PermissionBroker({ ttlMs: 1000 });
  const proposal = broker.propose({
    tool: 'key_press',
    args: { key: 'Enter' }
  });
  await new Promise((resolve) => setTimeout(resolve, 1050));
  assert.throws(() => broker.approve(proposal.id, true), /not found or expired/);
});

test('a paired device can only see and approve its own action', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'mouse_click',
    args: { x: 80, y: 90 },
    requestedBy: 'Phone A',
    requestedById: 'device-a'
  });

  assert.equal(broker.listPending('device-a')[0].id, proposal.id);
  assert.equal(broker.listPending('device-b').length, 0);
  assert.throws(() => broker.approve(proposal.id, true, 'device-b'), /requesting device/);
  assert.throws(() => broker.deny(proposal.id, 'device-b'), /requesting device/);
  assert.throws(() => broker.consume(proposal.id, 'device-b'), /not been approved|requesting device/);

  broker.approve(proposal.id, true, 'device-a');
  assert.equal(broker.listApproved('device-a')[0].id, proposal.id);
  assert.equal(broker.listApproved('device-b').length, 0);
  assert.equal(broker.consume(proposal.id, 'device-a').tool, 'mouse_click');
});

test('the Windows local user can manage actions created by paired devices', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'key_press',
    args: { key: 'Enter' },
    requestedBy: 'Phone A',
    requestedById: 'device-a'
  });
  assert.equal(broker.listPending('local')[0].id, proposal.id);
  broker.approve(proposal.id, true, 'local');
  assert.equal(broker.consume(proposal.id, 'local').tool, 'key_press');
});

test('mouse drag is a write action and cannot execute without explicit approval', () => {
  const broker = new PermissionBroker();
  const proposal = broker.propose({
    tool: 'mouse_drag',
    args: { from_x: 20, from_y: 30, to_x: 200, to_y: 220, button: 'left' },
    requestedBy: 'Android phone',
    requestedById: 'device-drag'
  });
  assert.equal(proposal.status, 'pending');
  assert.throws(() => broker.consume(proposal.id, 'device-drag'), /not been approved/);
  broker.approve(proposal.id, true, 'device-drag');
  const action = broker.consume(proposal.id, 'device-drag');
  assert.equal(action.tool, 'mouse_drag');
  assert.deepEqual(action.args, {
    from_x: 20, from_y: 30, to_x: 200, to_y: 220, button: 'left'
  });
  assert.throws(() => broker.consume(proposal.id, 'device-drag'), /not found or expired/);
});

test('mouse drag rejects out-of-range coordinates and unknown arguments', () => {
  assert.throws(() => validateToolArguments('mouse_drag', {
    from_x: -1, from_y: 30, to_x: 200, to_y: 220
  }), /from_x must be an integer/);
  assert.throws(() => validateToolArguments('mouse_drag', {
    from_x: 1, from_y: 2, to_x: 3, to_y: 4, shell: true
  }), /Unsupported argument/);
});
