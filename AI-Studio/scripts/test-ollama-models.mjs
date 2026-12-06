import assert from 'node:assert/strict';
import { normalizeOllamaModelList, chooseOllamaModel } from '../src/ollama-models.js';
const models = normalizeOllamaModelList({ models: [
  { name: 'qwen2.5-coder:1.5b', size: 100 }, { model: 'llama3.2:1b' },
  { name: 'QWEN2.5-CODER:1.5B' }, { name: '' }, null, { name: 'bad\u0000name' }
] });
assert.deepEqual(models, ['qwen2.5-coder:1.5b', 'llama3.2:1b']);
assert.equal(chooseOllamaModel(models), 'qwen2.5-coder:1.5b');
assert.equal(chooseOllamaModel(models, 'llama3.2:1b'), 'llama3.2:1b');
assert.equal(chooseOllamaModel([], ''), '');
assert.deepEqual(normalizeOllamaModelList({ models: 'invalid' }), []);
console.log('Ollama local model discovery tests passed.');
