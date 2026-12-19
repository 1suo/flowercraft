export const ANONYMOUS_TON_RPC_INTERVAL_MS = 1_100;
export const ANONYMOUS_TON_RPC_MAX_ATTEMPTS = 3;

export class TonRpcRateLimitError extends Error {
  constructor(message = "TON RPC is busy. Wait a few seconds and retry.") {
    super(message);
    this.name = "TonRpcRateLimitError";
    this.code = "ton_rpc_rate_limited";
  }
}

export function isTonRateLimitError(error) {
  const status = Number(error?.status ?? error?.response?.status ?? error?.response?.data?.status);
  if (status === 429) return true;
  const text = [
    error?.message,
    error?.code,
    error?.response?.statusText,
    error?.response?.data?.error,
    error?.response?.data?.message,
  ].filter(Boolean).join(" ");
  return /(?:\b429\b|too many requests|rate[ _-]?limit|ratelimit|request limit exceeded)/i.test(text);
}

export function createTonRpcGate({
  intervalMs = ANONYMOUS_TON_RPC_INTERVAL_MS,
  maxAttempts = ANONYMOUS_TON_RPC_MAX_ATTEMPTS,
  now = () => Date.now(),
  sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay)),
} = {}) {
  let nextStartAt = 0;

  const reserve = async (retryNumber) => {
    const current = now();
    const backoff = retryNumber * intervalMs;
    const startAt = Math.max(nextStartAt, current + backoff);
    nextStartAt = startAt + intervalMs;
    if (startAt > current) await sleep(startAt - current);
  };

  return async (invoke, onRateLimitExhausted = () => new TonRpcRateLimitError()) => {
    let lastError;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await reserve(attempt);
      try {
        return await invoke();
      } catch (error) {
        if (!isTonRateLimitError(error)) throw error;
        lastError = error;
      }
    }
    throw onRateLimitExhausted(lastError);
  };
}

const anonymousTonRpcGate = createTonRpcGate();

/**
 * @param {any} client
 * @param {Record<string, any>} [options]
 */
export function paceTonClientGetters(client, { apiKey, gate = anonymousTonRpcGate, onRateLimitExhausted } = {}) {
  if (String(apiKey || "").trim()) return client;
  const runMethod = client.runMethod.bind(client);
  client.runMethod = (...args) => gate(
    () => runMethod(...args),
    onRateLimitExhausted,
  );
  return client;
}
