import { Address } from '@ton/core';
import { DnaStore } from '../../src/store/DnaStore_DnaStore.js';
import { dnaStoreProtocolTelemetry, isDnaStoreProtocolV5 } from '../../src/contracts/tonProtocol.js';
import { ApiError } from './http.js';
import { createServerTonClient } from './tonRpc.js';

export type TonRuntimeIdentity = {
  contractAddress: string;
  endpoint: string;
  network: 'mainnet' | 'testnet';
};

export function tonRuntimeIdentity(): TonRuntimeIdentity {
  const contractAddress = String(process.env.DNA_CONTRACT_ADDRESS || '').trim();
  const endpoint = String(process.env.TON_RPC_URL || '').trim();
  if (!contractAddress || !endpoint) {
    throw new ApiError(503, 'ton_unconfigured', 'TON DNA Store is not configured');
  }

  let parsedAddress: Address;
  try {
    parsedAddress = Address.parse(contractAddress);
    const parsedEndpoint = new URL(endpoint);
    if (!['http:', 'https:'].includes(parsedEndpoint.protocol)) throw new Error('Unsupported TON RPC protocol');
  } catch {
    throw new ApiError(503, 'ton_unconfigured', 'TON DNA Store configuration is invalid');
  }

  return {
    contractAddress: parsedAddress.toString(),
    endpoint,
    network: process.env.TON_NETWORK === 'mainnet' ? 'mainnet' : 'testnet',
  };
}

export async function requireDnaStoreV5(contract: any) {
  let protocol: any;
  try {
    protocol = await contract.getGetProtocolConfig();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('TON protocol config lookup failed', error);
    throw new ApiError(502, 'ton_protocol_unavailable', 'TON DNA Store protocol could not be verified');
  }
  if (!isDnaStoreProtocolV5(protocol)) {
    throw new ApiError(409, 'ton_protocol_mismatch', 'The configured DNA contract is not Edenica DNA Store v5');
  }
  return protocol;
}

export async function probeConfiguredDnaStore() {
  const identity = tonRuntimeIdentity();
  const client = createServerTonClient(identity.endpoint);
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  const protocol = await requireDnaStoreV5(contract);
  return {
    network: identity.network,
    protocol: dnaStoreProtocolTelemetry(protocol),
  };
}
