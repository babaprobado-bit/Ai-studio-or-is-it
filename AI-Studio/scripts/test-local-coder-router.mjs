import assert from 'node:assert/strict';
import { resolveLocalCoderRoute, scoreLocalCoderTask } from '../src/local-coder-router.js';

const simple = 'Bir buton ekle.';
const complex = 'Kullanıcı kimlik doğrulama API entegrasyonunu tasarla, veritabanı migration işlemini uygula, güvenlik kontrollerini ekle, hata durumlarını test et ve performans sorunlarını düzelt. Modüller arası veri akışını belgeleyip regresyon testlerini hazırla.';
assert.ok(scoreLocalCoderTask(complex) > scoreLocalCoderTask(simple), 'complex tasks must receive a higher routing score');

assert.deepEqual(resolveLocalCoderRoute({
  task: simple, localEngines: ['ollama'], apiProviders: ['gemini'], preferredLocal: 'ollama'
}), {
  engine: 'ollama', providerId: '', complexity: scoreLocalCoderTask(simple),
  reason: 'Görev düşük/orta karmaşıklıkta; veri yerelde tutulması için yerel motor seçildi.'
});

const complexRoute = resolveLocalCoderRoute({
  task: complex, localEngines: ['ollama'], apiProviders: ['gemini', 'groq'], preferredLocal: 'ollama', preferredApiProvider: 'groq'
});
assert.equal(complexRoute.engine, 'api');
assert.equal(complexRoute.providerId, 'groq');
assert.match(complexRoute.reason, /karmaşıklığı API motorunu/);

assert.equal(resolveLocalCoderRoute({task: simple, apiProviders: ['gemini']}).engine, 'api',
  'API is the fallback when no local engine is ready');
assert.equal(resolveLocalCoderRoute({task: complex, localEngines: ['device'], apiProviders: []}).engine, 'device',
  'a ready local engine remains usable when no API provider is ready');
assert.equal(resolveLocalCoderRoute({task: simple, localEngines: ['ollama', 'device'], preferredLocal: 'device'}).engine, 'device');
assert.equal(resolveLocalCoderRoute({task: simple}).engine, 'unavailable');
assert.equal(resolveLocalCoderRoute({mode: 'api', task: simple, preferredApiProvider: 'groq'}).providerId, 'groq',
  'manual mode must preserve the user-selected API provider even before readiness is checked');
assert.equal(resolveLocalCoderRoute({mode: 'ollama', task: complex, localEngines: [], apiProviders: ['gemini']}).engine, 'ollama',
  'manual overrides must not be silently replaced by automatic routing');

console.log('Hybrid Local Coder routing tests passed.');
