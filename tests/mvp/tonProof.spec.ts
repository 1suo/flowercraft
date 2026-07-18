import { describe, expect, it, vi } from 'vitest';
import { keyPairFromSeed, sign } from '@ton/crypto';
import {
  Address,
  beginCell,
  contractAddress,
  storeStateInit,
  WalletContractV1R1,
  WalletContractV1R2,
  WalletContractV1R3,
  WalletContractV2R1,
  WalletContractV2R2,
  WalletContractV3R1,
  WalletContractV3R2,
  WalletContractV4,
  WalletContractV5R1,
} from '@ton/ton';
import type { StateInit } from '@ton/ton';
import {
  TON_PROOF_MAX_AGE_SECONDS,
  createTonProofSecret,
  expectedTonChain,
  expectedTonProofDomain,
  hashTonProofSecret,
  provedWalletFromRecord,
  tonProofDigest,
  tryExtractTonWalletPublicKey,
  verifyTonProof,
} from '../../api/_utils/tonProof.js';
import type { TonProofInput } from '../../api/_utils/tonProof.js';

const nowSeconds = 1_800_000_000;
const domain = 'edenica.example';
const keys = keyPairFromSeed(Buffer.alloc(32, 7));

function stateInitBase64(init: StateInit) {
  return beginCell().store(storeStateInit(init)).endCell().toBoc().toString('base64');
}

function signedProof(
  wallet: { address: Address; init: StateInit },
  timestamp = nowSeconds,
  payload = createTonProofSecret(),
): TonProofInput {
  const proof = {
    timestamp,
    domain: { lengthBytes: Buffer.byteLength(domain), value: domain },
    payload,
    signature: '',
  };
  proof.signature = sign(tonProofDigest(wallet.address, proof), keys.secretKey).toString('base64');
  return {
    address: wallet.address.toRawString(),
    network: '-3',
    walletStateInit: stateInitBase64(wallet.init),
    proof,
  };
}

function verificationOptions(overrides: Record<string, any> = {}) {
  return {
    expectedDomain: domain,
    expectedChain: '-3' as const,
    nowSeconds,
    ...overrides,
  };
}

describe('TON Connect ownership proof', () => {
  it('verifies the official ton-proof-item-v2 digest against address-bound V4 state init', async () => {
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
    const input = signedProof(wallet);

    await expect(verifyTonProof(input, verificationOptions())).resolves.toEqual({
      walletAddress: wallet.address.toRawString(),
      chain: '-3',
      proofTimestamp: nowSeconds,
    });
  });

  it('extracts the public key only from recognized standard V1 through V5 wallet layouts', () => {
    const wallets = [
      WalletContractV1R1.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV1R2.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV1R3.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV2R1.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV2R2.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV3R1.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV3R2.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey }),
      WalletContractV5R1.create({ publicKey: keys.publicKey }),
    ];

    for (const wallet of wallets) {
      expect(tryExtractTonWalletPublicKey(wallet.init)).toEqual(keys.publicKey);
    }
    expect(tryExtractTonWalletPublicKey({
      code: beginCell().storeUint(1, 1).endCell(),
      data: beginCell().storeBuffer(keys.publicKey).endCell(),
    })).toBeNull();
  });

  it('uses a configured address-based resolver only for an unknown wallet contract', async () => {
    const init = {
      code: beginCell().storeUint(0x5a, 8).endCell(),
      data: beginCell().storeBuffer(keys.publicKey).endCell(),
    };
    const wallet = { address: contractAddress(0, init), init };
    const resolver = vi.fn(async (_address: Address) => keys.publicKey);

    await expect(verifyTonProof(signedProof(wallet), verificationOptions({ resolvePublicKey: resolver })))
      .resolves.toMatchObject({ walletAddress: wallet.address.toRawString() });
    expect(resolver).toHaveBeenCalledOnce();
    expect(resolver.mock.calls[0][0].equals(wallet.address)).toBe(true);
  });

  it('rejects state init, signature, domain, network, and timestamp tampering', async () => {
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
    const other = WalletContractV4.create({ workchain: 0, publicKey: keyPairFromSeed(Buffer.alloc(32, 8)).publicKey });

    const wrongInit = signedProof(wallet);
    wrongInit.walletStateInit = stateInitBase64(other.init);
    await expect(verifyTonProof(wrongInit, verificationOptions())).rejects.toMatchObject({
      code: 'ton_wallet_state_init_mismatch',
    });

    const wrongSignature = signedProof(wallet);
    wrongSignature.proof.signature = Buffer.alloc(64).toString('base64');
    await expect(verifyTonProof(wrongSignature, verificationOptions())).rejects.toMatchObject({
      code: 'invalid_ton_proof_signature',
    });

    const wrongDomainLength = signedProof(wallet);
    wrongDomainLength.proof.domain.lengthBytes -= 1;
    await expect(verifyTonProof(wrongDomainLength, verificationOptions())).rejects.toMatchObject({
      code: 'invalid_ton_proof',
    });

    await expect(verifyTonProof(signedProof(wallet), verificationOptions({ expectedDomain: 'other.example' })))
      .rejects.toMatchObject({ code: 'ton_proof_domain_mismatch' });
    await expect(verifyTonProof(signedProof(wallet), verificationOptions({ expectedPayload: createTonProofSecret() })))
      .rejects.toMatchObject({ code: 'ton_proof_challenge_mismatch' });
    await expect(verifyTonProof(signedProof(wallet), verificationOptions({ expectedChain: '-239' })))
      .rejects.toMatchObject({ code: 'ton_proof_network_mismatch' });
    await expect(verifyTonProof(signedProof(wallet, nowSeconds - TON_PROOF_MAX_AGE_SECONDS - 1), verificationOptions()))
      .rejects.toMatchObject({ code: 'ton_proof_expired' });
    await expect(verifyTonProof(signedProof(wallet, nowSeconds + 61), verificationOptions()))
      .rejects.toMatchObject({ code: 'ton_proof_expired' });
  });

  it('binds a hashed session token to one Telegram user, wallet, network, and expiry', () => {
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
    const token = createTonProofSecret();
    const now = nowSeconds * 1_000;
    const record = {
      userId: '42',
      sessionHash: hashTonProofSecret(token),
      walletAddress: wallet.address.toString(),
      chain: '-3',
      verifiedAt: now - 1_000,
      expiresAt: now + 60_000,
    };

    expect(provedWalletFromRecord(record, token, '42', now, '-3')).toEqual({
      walletAddress: wallet.address.toRawString(),
      chain: '-3',
      verifiedAt: now - 1_000,
      expiresAt: now + 60_000,
    });
    expect(() => provedWalletFromRecord(record, createTonProofSecret(), '42', now, '-3'))
      .toThrowError(expect.objectContaining({ code: 'invalid_wallet_session' }));
    expect(() => provedWalletFromRecord(record, token, '43', now, '-3'))
      .toThrowError(expect.objectContaining({ code: 'invalid_wallet_session' }));
    expect(() => provedWalletFromRecord(record, token, '42', now, '-239'))
      .toThrowError(expect.objectContaining({ code: 'wallet_network_mismatch' }));
    expect(() => provedWalletFromRecord({ ...record, expiresAt: now }, token, '42', now, '-3'))
      .toThrowError(expect.objectContaining({ code: 'invalid_wallet_session' }));

    const secondToken = createTonProofSecret();
    const multiSessionRecord = {
      userId: '42',
      sessions: [
        record,
        { ...record, sessionHash: hashTonProofSecret(secondToken), verifiedAt: now, expiresAt: now + 120_000 },
      ],
    };
    expect(provedWalletFromRecord(multiSessionRecord, token, '42', now, '-3').walletAddress)
      .toBe(wallet.address.toRawString());
    expect(provedWalletFromRecord(multiSessionRecord, secondToken, '42', now, '-3').expiresAt)
      .toBe(now + 120_000);
  });

  it('derives network and proof domain only from server configuration', () => {
    expect(expectedTonChain('testnet')).toBe('-3');
    expect(expectedTonChain('mainnet')).toBe('-239');
    expect(expectedTonProofDomain('https://edenica.example/app')).toBe('edenica.example');
    expect(() => expectedTonChain('sandbox')).toThrowError(expect.objectContaining({ code: 'ton_network_unconfigured' }));
    expect(() => expectedTonProofDomain('javascript:alert(1)'))
      .toThrowError(expect.objectContaining({ code: 'ton_proof_unconfigured' }));
    expect(() => expectedTonProofDomain('https://localhost:5173'))
      .toThrowError(expect.objectContaining({ code: 'ton_proof_unconfigured' }));
    expect(() => expectedTonProofDomain('http://edenica.example'))
      .toThrowError(expect.objectContaining({ code: 'ton_proof_unconfigured' }));
  });
});
