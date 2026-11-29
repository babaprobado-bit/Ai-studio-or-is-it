import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('every JavaScript element lookup exists in the UI document', async () => {
  const [html, script] = await Promise.all([
    readFile(new URL('../web/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../web/app.js', import.meta.url), 'utf8')
  ]);
  const ids = new Set([...script.matchAll(/byId\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]));
  const missing = [...ids].filter((id) => !new RegExp('id=["\\x27]' + id + '["\\x27]').test(html));
  assert.deepEqual(missing, []);
  assert.match(html, /name=["']viewport["']/);
  assert.match(html, /id=["']screen-image["'][^>]*role=["']button["']/);
});