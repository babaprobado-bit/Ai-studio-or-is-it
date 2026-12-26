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
test('explains outdated endpoint and control-engine server failures',()=>{
 assert.match(describePocketPcError(new Error('PocketPC HTTP 404')),/güncel sürüm/);
 assert.match(describePocketPcError(new Error('PocketPC HTTP 500: Request failed safely')),/Windows Skydive\/HopToDesk bağlantısını/);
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

test('native phone-control sharing requires consent and preserves pinned, bounded Android controls',()=>{
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../android-local-runtime');
 const phone=readFileSync(resolve(root,'PhoneControlPlugin.kt'),'utf8');
 const accessibility=readFileSync(resolve(root,'PhoneControlAccessibilityService.kt'),'utf8');

 // Sharing is opt-in at both the Android service and dialog levels.
 assert.ok(phone.includes('if (!PhoneControlAccessibilityService.isRunning())'));
 assert.ok(phone.includes('.setNegativeButton("Cancel")'));
 assert.ok(phone.includes('.setPositiveButton("Start sharing")'));
 assert.ok(phone.includes('The paired Windows computer can view the phone screen'));
 assert.ok(phone.includes('Password fields are excluded.'));

 // The target is restricted to a private IPv4 HTTPS origin on port 8787.
 assert.ok(phone.includes('val target = validateTarget(address, fingerprint)'));
 assert.ok(phone.includes('url.protocol != "https"'));
 assert.ok(phone.includes('!privateIp'));
 assert.ok(phone.includes('url.port != 8787'));
 assert.ok(phone.includes('Regex("^[A-F0-9]{64}$")'));

 // HTTPS and WSS use the same certificate pin and never follow redirects.
 assert.ok(phone.includes('MessageDigest.isEqual(actual, expected)'));
 assert.ok(phone.includes('val actual = MessageDigest.getInstance("SHA-256").digest(cert.encoded)'));
 assert.ok(phone.includes('MessageDigest.isEqual(actual, expected)'));
 assert.ok(phone.includes('.followRedirects(false)'));
 assert.ok(phone.includes('.followSslRedirects(false)'));
 assert.ok(phone.includes('/api/stream/phone-host-ticket'));
 assert.ok(phone.includes('wss://'));
 assert.ok(phone.includes('/api/phone-control/signal?ticket='));

 // The user can stop; failure, peer stop, interruption, and service teardown stop capture.
 assert.ok(phone.includes('fun stopSession(call: PluginCall)'));
 assert.ok(phone.includes('socket?.close(1000, "Phone user stopped sharing")'));
 assert.ok(phone.includes('client?.dispatcher?.executorService?.shutdown()'));
 assert.ok(phone.includes('PhoneControlAccessibilityService.active()?.stopSharing()'));
 assert.ok(accessibility.includes('override fun onInterrupt()'));
 assert.ok(accessibility.includes('override fun onDestroy()'));
 assert.ok(accessibility.includes('stopSharing()'));

 // Only simple bounded UI gestures are accepted. Password and non-editable
 // fields remain excluded, and the service has no shell/intent execution path.
 for (const action of ['"tap" ->', '"swipe" ->', '"back" ->', '"type_text" ->']) {
  assert.ok(accessibility.includes(action), 'Missing expected action: '+action);
 }
 assert.ok(accessibility.includes('if (x in 0.0..1.0 && y in 0.0..1.0)'));
 assert.ok(accessibility.includes('durationMs", 300L).coerceIn(80L, 1000L)'));
 assert.ok(accessibility.includes('text.length > 500'));
 assert.ok(accessibility.includes('if (!node.isEditable || node.isPassword) return'));
 assert.ok(accessibility.includes('ACTION_SET_TEXT'));
 assert.ok(!accessibility.includes('Runtime.getRuntime'));
 assert.ok(!accessibility.includes('ProcessBuilder'));
 assert.ok(!accessibility.includes('startActivity('));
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


test('AI Studio offers Windows Skydive by default and uses the shared provider API',()=>{
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 const html=readFileSync(resolve(root,'index.html'),'utf8');
 const source=readFileSync(resolve(root,'src/computer-control.js'),'utf8');
 assert.match(html,/<select class="input" id="pcProvider"/);
 assert.match(html,/<option value="skydive" selected>Windows Skydive<\/option>/);
 assert.match(html,/<option value="hoptodesk">HopToDesk<\/option>/);
 assert.match(source,/request\('\/api\/connect',\{method:'POST',body:\{provider\}\}\)/);
 assert.match(source,/session\.connection\?\.connected/);
 assert.match(source,/Android, Windows içindeki yerel MCP sunucusunu başlatmaz/);
 assert.doesNotMatch(source,/request\('\/api\/connect\/hoptodesk'/);
});

test('AI computer planner supports bounded Skydive AX read and write decisions only',()=>{
 assert.equal(parseComputerDecision('{"done":false,"action":{"tool":"get_accessibility_tree","args":{"window_ref":"w3"}}}').action.tool,'get_accessibility_tree');
 assert.equal(parseComputerDecision('{"done":false,"action":{"tool":"find_accessibility_control","args":{"window_ref":"w3","role":"button","name_contains":"Save"}}}').action.tool,'find_accessibility_control');
 assert.equal(parseComputerDecision('{"done":false,"action":{"tool":"activate_window","args":{"window_ref":"w3"}}}').action.tool,'activate_window');
 assert.equal(parseComputerDecision('{"done":false,"action":{"tool":"click_accessibility_control","args":{"control_ref":"r18"}}}').action.tool,'click_accessibility_control');
 assert.throws(()=>parseComputerDecision('{"done":false,"action":{"tool":"run_command","args":{"command":"whoami"}}}'));
});

test('native Android bridge allowlists bounded read-only Skydive AX routes',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../android-local-runtime/PocketPcNativePlugin.kt'),'utf8');
 assert.ok(source.includes('"/api/read/accessibility/tree"'));
 assert.ok(source.includes('"/api/read/accessibility/find"'));
});

test('routes Skydive AX reads directly as read-only observations and invalidates stale evidence',()=>{
 const server=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../../PocketPC-AI/src/server.mjs'),'utf8');
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(server,/pathname === '\/api\/read\/accessibility\/tree'/);
 assert.match(server,/callTool\('get_accessibility_tree', \{ window_ref: body\.windowRef \}\)/);
 assert.match(server,/pathname === '\/api\/read\/accessibility\/find'/);
 assert.match(server,/callTool\('find_accessibility_control', args\)/);
 assert.match(source,/if\(decision\.action\.tool==='get_accessibility_tree'\|\|decision\.action\.tool==='find_accessibility_control'\)/);
 assert.match(source,/request\('\/api\/read\/accessibility\/tree'/);
 assert.match(source,/request\('\/api\/read\/accessibility\/find'/);
 assert.match(source,/return \{observed:true\}/);
 assert.match(source,/if\(outcome\?\.observed\)continue/);
 assert.match(source,/accessibilityContext='';/);
 assert.match(source,/sanitizeAccessibilityText/);
});

test('changing the AI Studio control engine reconnects the Windows MCP backend',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(source,/providerSelect\.addEventListener\('change',async\(\)=>/);
 assert.match(source,/request\('\/api\/connect',\{method:'POST',body:\{provider:selectedProvider\(\)\}\}\)/);
 assert.match(source,/await refreshComputer\(\)/);
 assert.match(source,/if\(nativeApp\)return/);
});

test('AI Studio Windows-only Skydive launcher calls the fixed local launch route',()=>{
 const html=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../index.html'),'utf8');
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(html,/id="pcLaunchSkydive"/);
 assert.match(source,/launchSkydiveButton\.hidden=nativeApp/);
 assert.match(source,/request\('\/api\/skydive\/launch',\{method:'POST'\}\)/);
 assert.match(source,/if\(nativeApp\)return/);
});

test('AI computer-control AX text filter excludes English and Turkish credential-labelled lines',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(source,/parola\|şifre\|tek kullanımlık\|doğrulama kodu\|gizli/);
 assert.match(source,/api\[-_ \]\?key/);
 assert.match(source,/bearer\\s\+/);
});

test('AI Studio scans Skydive AX output with AgentShield before model reuse',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(source,/scanPrompt\(accessibilityContext,'computer-control-ax'\)/);
 assert.match(source,/AX metni AI modeline gönderilmedi/);
});

test('AI computer-control AX references expire on task changes and after fifteen seconds',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(source,/task!==accessibilityContextTask/);
 assert.match(source,/Date\.now\(\)-accessibilityContextAt>15000/);
 assert.match(source,/accessibilityContextTask=task/);
 assert.match(source,/accessibilityContextAt=Date\.now\(\)/);
});

test('Skydive refreshes current window references on every autonomous step',()=>{
 const source=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../src/computer-control.js'),'utf8');
 assert.match(source,/includeWindows:!autonomousActive\|\|providerSelect\?\.value==='skydive'/);
});
