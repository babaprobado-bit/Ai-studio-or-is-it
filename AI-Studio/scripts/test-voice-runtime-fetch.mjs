import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithRetry } from './voice-runtime-fetch.mjs';

function makeResponse(status, headers = {}) {
  let cancelled = false;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] || null },
    body: { cancel: async () => { cancelled = true; } },
    wasCancelled: () => cancelled
  };
}

test('retries transient 503 responses and returns the successful response', async () => {
  const attempts = [];
  const waits = [];
  const unavailable = makeResponse(503);
  const success = makeResponse(200);
  const responses = [unavailable, success];
  const response = await fetchWithRetry('https://example.test/model.json', {
    fetchImpl: async (url, options) => {
      attempts.push({ url, options });
      return responses.shift();
    },
    baseDelayMs: 100,
    sleep: async (ms) => waits.push(ms)
  });
  assert.equal(response.status, 200);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].options.redirect, 'follow');
  assert.equal(unavailable.wasCancelled(), true);
  assert.deepEqual(waits, [100]);
});

test('honours Retry-After while keeping it within the configured ceiling', async () => {
  const waits = [];
  const response = await fetchWithRetry('https://example.test/worker.js', {
    fetchImpl: async () => makeResponse(429, { 'retry-after': '30' }),
    maxAttempts: 2,
    baseDelayMs: 100,
    maxDelayMs: 700,
    sleep: async (ms) => waits.push(ms)
  }).catch((error) => error);
  assert.match(response.message, /429/);
  assert.deepEqual(waits, [700]);
});

test('Retry-After: 0 still observes exponential backoff', async () => {
  const waits = [];
  let attempts = 0;
  const response = await fetchWithRetry('https://example.test/license', {
    fetchImpl: async () => {
      attempts += 1;
      return attempts === 1
        ? makeResponse(503, { 'retry-after': '0' })
        : makeResponse(200);
    },
    baseDelayMs: 125,
    sleep: async (ms) => waits.push(ms)
  });
  assert.equal(response.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [125]);
});

test('does not retry permanent HTTP failures', async () => {
  let attempts = 0;
  await assert.rejects(
    fetchWithRetry('https://example.test/missing.json', {
      fetchImpl: async () => { attempts += 1; return makeResponse(404); },
      sleep: async () => assert.fail('Permanent errors must not wait or retry')
    }),
    /download failed: 404/
  );
  assert.equal(attempts, 1);
});

test('retries transient network TypeErrors but does not retry AbortError', async () => {
  let attempts = 0;
  const waits = [];
  const response = await fetchWithRetry('https://example.test/notice', {
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('temporary network failure');
      return makeResponse(200);
    },
    baseDelayMs: 80,
    sleep: async (ms) => waits.push(ms)
  });
  assert.equal(response.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [80]);

  attempts = 0;
  await assert.rejects(
    fetchWithRetry('https://example.test/aborted', {
      fetchImpl: async () => {
        attempts += 1;
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      },
      sleep: async () => assert.fail('AbortError must not be retried')
    }),
    /aborted/
  );
  assert.equal(attempts, 1);
});

test('stops after the bounded retry count', async () => {
  let attempts = 0;
  const waits = [];
  await assert.rejects(
    fetchWithRetry('https://example.test/unavailable', {
      fetchImpl: async () => { attempts += 1; return makeResponse(503); },
      maxAttempts: 3,
      baseDelayMs: 50,
      sleep: async (ms) => waits.push(ms)
    }),
    /download failed: 503/
  );
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [50, 100]);
});
