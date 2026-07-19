import { TonClient } from '@ton/ton';
import { paceTonClientGetters } from '../../src/contracts/tonRpc.js';
import { ApiError } from './http.js';

export function serverTonRateLimitError() {
  return new ApiError(503, 'ton_rpc_rate_limited', 'TON RPC is busy; retry in a few seconds');
}

export function createServerTonClient(endpoint: string) {
  const apiKey = process.env.TON_RPC_API_KEY;
  const client = new TonClient({ endpoint, apiKey });
  return paceTonClientGetters(client, {
    apiKey,
    onRateLimitExhausted: serverTonRateLimitError,
  });
}
