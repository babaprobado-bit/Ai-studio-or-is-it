import test from 'node:test';
import assert from 'node:assert/strict';
import {parseComputerDecision} from '../src/computer-control-contract.js';
test('parses a supported GUI action',()=>{
 const value=parseComputerDecision('{"done":false,"explanation":"Open the menu","action":{"tool":"mouse_click","args":{"x":20,"y":40}}}');
 assert.equal(value.action.tool,'mouse_click');
 assert.deepEqual(value.action.args,{x:20,y:40});
});
test('accepts a completed task without an action',()=>{
 assert.deepEqual(parseComputerDecision('{"done":true,"explanation":"Done"}'),{done:true,explanation:'Done'});
});
test('rejects unsupported actions and malformed JSON',()=>{
 assert.throws(()=>parseComputerDecision('{"action":{"tool":"run_command","args":{"command":"whoami"}}}'));
 assert.throws(()=>parseComputerDecision('not json'));
});
