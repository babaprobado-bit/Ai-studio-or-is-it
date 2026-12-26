import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {describePocketPcError,parseComputerDecision,parsePocketPcLobbyQr,supportsComputerVisionModel} from '../src/computer-control-contract.js';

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

test('native Android bridge allowlists the PocketPC Live lease lifecycle only',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../android-local-runtime/PocketPcNativePlugin.kt'),'utf8');
 for(const path of ['/api/automation/start','/api/automation/renew','/api/automation/stop']) {
  assert.match(source,new RegExp('"'+path.replaceAll('/','\\/')+'"'));
 }
 assert.match(source,/Only GET and POST are supported/);
 assert.match(source,/path in fixed \|\|/);
 assert.match(source,/\/api\/actions\/\[a-fA-F0-9-\]\{8,64\}\/\(approve\|deny\|execute\)/);
 assert.doesNotMatch(source,/"\/api\/admin|"\/api\/shell|"\/api\/process/);
});

const QR_FINGERPRINT='AB'.repeat(32);
function lobbyQr({address='https://192.168.1.20:8787',fingerprint=QR_FINGERPRINT,code='123456',version='1',extra=''}={}) {
 return 'pocketpc://join?v='+encodeURIComponent(version)+
  '&address='+encodeURIComponent(address)+
  '&fingerprint='+encodeURIComponent(fingerprint)+
  '&code='+encodeURIComponent(code)+extra;
}

test('parses the Windows PocketPC lobby QR payload and normalizes its fingerprint',()=>{
 const parsed=parsePocketPcLobbyQr(lobbyQr());
 assert.deepEqual(parsed,{
  address:'https://192.168.1.20:8787',
  fingerprint:QR_FINGERPRINT,
  code:'123456'
 });
});

test('accepts colon-separated SHA-256 fingerprints from Windows certificate displays',()=>{
 const colonFingerprint=QR_FINGERPRINT.match(/.{2}/g).join(':');
 assert.equal(parsePocketPcLobbyQr(lobbyQr({fingerprint:colonFingerprint})).fingerprint,QR_FINGERPRINT);
});

test('accepts private IPv4 subnet boundaries used by supported Wi-Fi networks',()=>{
 for(const address of [
  'https://10.0.0.1:8787',
  'https://10.255.255.254:8787',
  'https://172.16.0.1:8787',
  'https://172.31.255.254:8787',
  'https://192.168.0.1:8787',
  'https://192.168.255.254:8787'
 ]) assert.equal(parsePocketPcLobbyQr(lobbyQr({address})).address,address);
});

test('accepts the canonical Windows HTTPS origin with an optional trailing slash',()=>{
 assert.equal(parsePocketPcLobbyQr(lobbyQr({address:'https://192.168.1.20:8787/'})).address,
  'https://192.168.1.20:8787');
});

test('rejects non-private, malformed, ambiguous, or non-HTTPS QR endpoints',()=>{
 for(const address of [
  'http://192.168.1.20:8787',
  'https://8.8.8.8:8787',
  'https://172.32.0.1:8787',
  'https://192.167.1.20:8787',
  'https://192.168.1.20:8443',
  'https://192.168.1.20:8787/pair',
  'https://user@192.168.1.20:8787',
  'https://192.168.1.20:8787?redirect=example',
  'https://192.168.1.20:8787#fragment',
  'https://192.168.001.20:8787'
 ]) assert.throws(()=>parsePocketPcLobbyQr(lobbyQr({address})),undefined,address);
});

test('rejects QR payloads with unsupported scheme, version, query fields, or duplicate parameters',()=>{
 assert.throws(()=>parsePocketPcLobbyQr(lobbyQr().replace('pocketpc://','https://')));
 assert.throws(()=>parsePocketPcLobbyQr(lobbyQr().replace('pocketpc://join','pocketpc://other')));
 assert.throws(()=>parsePocketPcLobbyQr(lobbyQr({version:'2'})));
 assert.throws(()=>parsePocketPcLobbyQr(lobbyQr({extra:'&unexpected=1'})));
 assert.throws(()=>parsePocketPcLobbyQr(lobbyQr()+'&code=654321'));
 assert.throws(()=>parsePocketPcLobbyQr('pocketpc://join?v=1&address=https%3A%2F%2F192.168.1.20%3A8787&fingerprint='+QR_FINGERPRINT));
});

test('rejects invalid fingerprints, non-six-digit codes, and oversized QR values',()=>{
 for(const fingerprint of ['','AB','GZ'.repeat(32),'AB'.repeat(31)+'A']) {
  assert.throws(()=>parsePocketPcLobbyQr(lobbyQr({fingerprint})));
 }
 for(const code of ['','12345','1234567','12A456','１２３４５６']) {
  assert.throws(()=>parsePocketPcLobbyQr(lobbyQr({code})));
 }
 assert.throws(()=>parsePocketPcLobbyQr('x'.repeat(1025)));
 assert.throws(()=>parsePocketPcLobbyQr(''));
});
