import assert from 'node:assert/strict';
import { buildRoutePrompt, parseRouteDecision, fallbackRouteDecision } from '../src/route-llm.js';
const candidates=[
 {id:'groq',name:'Groq',model:'openai/gpt-oss-120b',kind:'openai',capabilities:'Hızlı yanıtlar'},
 {id:'ollama',name:'Ollama',model:'qwen2.5-coder:1.5b',kind:'ollama',capabilities:'Yerel model'},
 {id:'gemini',name:'Gemini',model:'gemini-3.8-flash',kind:'gemini',capabilities:'Genel amaçlı'}
];
const prompt=buildRoutePrompt({task:'Bu JavaScript hatasını düzelt',candidates,preferredProviderId:'groq'});
assert.match(prompt,/providerId/);assert.match(prompt,/JavaScript/);
const valid=parseRouteDecision('{"providerId":"groq","reason":"Hızlı kod görevi","confidence":0.91}',['groq','ollama']);
assert.equal(valid.providerId,'groq');assert.equal(valid.confidence,0.91);
assert.throws(()=>parseRouteDecision('{"providerId":"openai"}',['groq','ollama']));
assert.throws(()=>parseRouteDecision('not JSON',['groq','ollama']));
assert.throws(()=>buildRoutePrompt({task:'x',candidates:[]}));
assert.equal(fallbackRouteDecision('çevrimdışı ve gizli yap',candidates,'groq').providerId,'ollama');
assert.equal(fallbackRouteDecision('JavaScript bug düzelt',candidates,'gemini').providerId,'ollama');
assert.equal(fallbackRouteDecision('Bir hikaye fikri üret',candidates,'groq').providerId,'groq');
console.log('Route LLM tests passed.');
