const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function backoffDelay(attempt, baseDelayMs, maxDelayMs) {
  return Math.min(baseDelayMs * (2 ** attempt), maxDelayMs);
}

function retryAfterDelay(response, now, maxDelayMs) {
  const value = response?.headers?.get?.('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  const delayMs = Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : Date.parse(value) - now();
  if (!Number.isFinite(delayMs)) return null;
  return Math.min(Math.max(0, delayMs), maxDelayMs);
}

async function cancelResponseBody(response) {
  try {
    await response?.body?.cancel?.();
  } catch {
    // A retry must not be blocked by a failed attempt to release its response body.
  }
}

export async function fetchWithRetry(url, {
  fetchImpl = globalThis.fetch,
  maxAttempts = 4,
  baseDelayMs = 500,
  maxDelayMs = 5_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now()
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 6) {
    throw new RangeError('maxAttempts must be between 1 and 6');
  }
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0 || baseDelayMs > 10_000) {
    throw new RangeError('baseDelayMs must be between 0 and 10000');
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0 || maxDelayMs > 10_000) {
    throw new RangeError('maxDelayMs must be between 0 and 10000');
  }
  if (typeof sleep !== 'function' || typeof now !== 'function') {
    throw new TypeError('sleep and now must be functions');
  }

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, { redirect: 'follow' });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      const isNetworkFailure = error instanceof TypeError;
      if (!isNetworkFailure || attempt === maxAttempts - 1) {
        throw new Error(
          'Voice runtime download failed after ' + (attempt + 1) + ' attempt(s): ' + url,
          { cause: error }
        );
      }
      await sleep(backoffDelay(attempt, baseDelayMs, maxDelayMs));
      continue;
    }

    if (response?.ok) return response;

    const status = Number(response?.status) || 0;
    if (!RETRYABLE_STATUS.has(status) || attempt === maxAttempts - 1) {
      await cancelResponseBody(response);
      throw new Error('Voice runtime download failed: ' + status + ' ' + url);
    }

    const exponentialDelay = backoffDelay(attempt, baseDelayMs, maxDelayMs);
    const serverDelay = retryAfterDelay(response, now, maxDelayMs);
    // Retry-After: 0 must not collapse retries into a rapid-fire request loop.
    const waitMs = Math.max(exponentialDelay, serverDelay ?? 0);
    await cancelResponseBody(response);
    await sleep(waitMs);
  }

  throw new Error('Voice runtime download failed after retry limit: ' + url);
}
