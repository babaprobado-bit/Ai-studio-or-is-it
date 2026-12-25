import test from 'node:test';
import assert from 'node:assert/strict';
import {describePocketPcError,parseComputerDecision,supportsComputerVisionModel} from '../src/computer-control-contract.js';

test('recognizes only explicit image-capable model families for computer screenshots',()=>{
 assert.equal(supportsComputerVisionModel('gemini','gemini-3.8-flash'),true);
 assert.equal(supportsComputerVisionModel('anthropic','claude-3-7-sonnet'),true);
 assert.equal(supportsComputerVisionModel('openai','gpt-4o-mini'),true);
 assert.equal(supportsComputerVisionModel('ollama','qwen2.5-vl:7b'),true);
 assert.equal(supportsComputerVisionModel('openrouter','meta-llama/llama-4-scout-17b:free'),true);
 assert.equal(supportsComputerVisionModel('device','llava:latest'),false);
 assert.equal(supportsComputerVisionModel('openrouter','openrouter/free'),false);
 assert.equal(supportsComputerVisionModel('groq','openai/gpt-oss-120b'),false);
 assert.equal(supportsComputerVisionModel('deepseek','deepseek-chat'),false);
 assert.equal(supportsComputerVisionModel('custom',''),false);
});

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
test('explains local network failures with practical checks',()=>{
 const message=describePocketPcError(new Error('POCKETPC_NETWORK_ERROR'));
 assert.match(message,/Windows lobisinin açık/);
 assert.match(message,/POCKETPC_AI_STUDIO_ORIGINS/);
});
test('explains expired pairing and blocked origins',()=>{
 assert.match(describePocketPcError(new Error('PocketPC HTTP 401: Device authorization is not valid')),/yeniden eşleştir/);
 assert.match(describePocketPcError(new Error('PocketPC HTTP 403: AI Studio origin is not allowed')),/izin listesinde/);
});
test('explains outdated endpoint and HopToDesk server failures',()=>{
 assert.match(describePocketPcError(new Error('PocketPC HTTP 404')),/güncel sürüm/);
 assert.match(describePocketPcError(new Error('PocketPC HTTP 500: Request failed safely')),/HopToDesk bağlantısını/);
});
test('preserves actionable validation messages',()=>{
 assert.equal(describePocketPcError(new Error('Önce PocketPC lobisine bağlan.')),'Önce PocketPC lobisine bağlan.');
});
