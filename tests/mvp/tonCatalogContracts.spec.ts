import { describe, expect, it } from 'vitest';
import marketApiSource from '../../api/market.ts?raw';
import tonCatalogSource from '../../api/_utils/tonCatalog.ts?raw';
import tonProtocolApiSource from '../../api/_utils/tonProtocol.ts?raw';
import marketStoreSource from '../../src/store/marketStore.js?raw';
import previewApiSource from '../../api/previews.ts?raw';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';
import lineageApiSource from '../../api/lineages.ts?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import mainStoreSource from '../../src/store/index.js?raw';
import flowerStoreSource from '../../src/store/flowerStore.js?raw';
import previewStoreSource from '../../src/store/previewStore.js?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import lineageGraphSource from '../../src/components/market/LineageGraph.vue?raw';
import {
  catalogRecoveryProgress,
  catalogRefreshPlan,
  CatalogEntryInvalidError,
  isVerifiedTonCatalogRecord,
  scanCatalogRefreshIds,
} from '../../api/_utils/tonCatalog';
import { rawCidV1FromDigest } from '../../api/_utils/ipfs';
import mintPendingSource from '../../api/_utils/mintPending.ts?raw';
import tonProtocolContractSource from '../../src/contracts/tonProtocol.js?raw';
import {
  FLOWER_PREVIEW_SIZE,
  LEGACY_FLOWER_PREVIEW_SIZE,
  MINTED_FLOWER_PREVIEW_BUCKET,
  flowerPreviewStoragePath,
} from '../../src/contracts/preview.js';

describe('chain-backed TON catalog and previews', () => {
  it('recovers an empty catalog in bounded batches without starving later ids behind a retryable gap', () => {
    const emptyPlan = catalogRefreshPlan(250, [], 100_000);
    expect(emptyPlan.allIds).toHaveLength(250);
    expect(emptyPlan.refreshIds).toEqual(emptyPlan.allIds.slice(0, 8));

    const record = (tonDnaId: number, refreshedAt = 100_000) => ({
      tonDnaId,
      protocolVersion: 5,
      catalogStatus: 'verified',
      lineageNodeId: `node-${tonDnaId}`,
      compositionId: `composition-${tonDnaId}`,
      effectiveContextId: 'a'.repeat(64),
      thumbnailHash: 'b'.repeat(64),
      preview: {
        thumbnailVerified: true,
        thumbnailVerificationVersion: 3,
        contentHash: 'b'.repeat(64),
        digestHex: 'b'.repeat(64),
        visibility: 'public',
        bucket: MINTED_FLOWER_PREVIEW_BUCKET,
        storagePath: flowerPreviewStoragePath('b'.repeat(64)),
        byteSize: 30,
        width: FLOWER_PREVIEW_SIZE,
        height: FLOWER_PREVIEW_SIZE,
        mimeType: 'image/webp',
      },
      refreshedAt,
    });
    const cached = emptyPlan.allIds.map((tonDnaId) => record(tonDnaId, 0));
    expect(catalogRecoveryProgress(250, emptyPlan.refreshIds.map((tonDnaId) => record(tonDnaId))))
      .toEqual({ complete: false, remaining: 242, total: 250 });
    expect(catalogRecoveryProgress(8, emptyPlan.refreshIds.map((tonDnaId) => record(tonDnaId))))
      .toEqual({ complete: true, remaining: 0, total: 8 });
    const stalePlan = catalogRefreshPlan(250, cached, 100_000);
    expect(stalePlan.allIds).toHaveLength(250);
    expect(stalePlan.refreshIds).toHaveLength(24);
    expect(stalePlan.refreshIds).toEqual(expect.arrayContaining(Array.from({ length: 20 }, (_, offset) => 249 - offset)));

    cached[125] = { ...cached[125], protocolVersion: 4, refreshedAt: 100_000 };
    expect(catalogRefreshPlan(250, cached, 100_000).refreshIds).toContain(125);
    expect(catalogRefreshPlan(250, cached.map((record, index) => (
      index === 125 ? { ...record, protocolVersion: 5 } : record
    )), 100_000, [125]).refreshIds).toContain(125);
    expect(catalogRefreshPlan(1, [{
      ...record(0),
      preview: { ...record(0).preview, thumbnailVerificationVersion: 1 },
    }], 100_000).refreshIds).toEqual([0]);

    const recovered = new Map<number, any>();
    const attempted = new Set<number>();
    for (let request = 0; request < 40 && attempted.size < 249; request += 1) {
      const plan = catalogRefreshPlan(250, [...recovered.values()], 100_000);
      expect(plan.refreshIds.length).toBeLessThanOrEqual(8);
      for (const tonDnaId of plan.refreshIds) {
        attempted.add(tonDnaId);
        if (tonDnaId !== 0) recovered.set(tonDnaId, record(tonDnaId));
      }
    }
    expect(attempted).toEqual(new Set(emptyPlan.allIds));
    expect(recovered.size).toBe(249);
  });

  it('trusts deterministic public previews and retains verified legacy IPFS records', () => {
    const thumbnailHash = 'b'.repeat(64);
    const record = {
      tonDnaId: 0,
      protocolVersion: 5,
      catalogStatus: 'verified',
      lineageNodeId: 'node-0',
      compositionId: 'composition-0',
      effectiveContextId: 'a'.repeat(64),
      thumbnailHash,
      preview: {
        thumbnailVerified: true,
        thumbnailVerificationVersion: 3,
        contentHash: thumbnailHash,
        digestHex: thumbnailHash,
        visibility: 'public',
        bucket: MINTED_FLOWER_PREVIEW_BUCKET,
        storagePath: flowerPreviewStoragePath(thumbnailHash),
        byteSize: 30,
        width: FLOWER_PREVIEW_SIZE,
        height: FLOWER_PREVIEW_SIZE,
        mimeType: 'image/webp',
      },
      refreshedAt: 100_000,
    };
    expect(isVerifiedTonCatalogRecord(record)).toBe(true);

    const forged = {
      ...record,
      preview: { ...record.preview, storagePath: flowerPreviewStoragePath('c'.repeat(64)) },
    };
    expect(isVerifiedTonCatalogRecord(forged)).toBe(false);
    expect(catalogRefreshPlan(1, [forged], 100_000).refreshIds).toEqual([0]);
    const ipfsCid = rawCidV1FromDigest(thumbnailHash);
    const legacyIpfsRecord = {
      ...record,
      ipfsCid,
      preview: {
        ...record.preview,
        visibility: 'ipfs',
        bucket: undefined,
        storagePath: undefined,
        ipfsCid,
        width: LEGACY_FLOWER_PREVIEW_SIZE,
        height: LEGACY_FLOWER_PREVIEW_SIZE,
      },
    };
    expect(isVerifiedTonCatalogRecord(legacyIpfsRecord)).toBe(true);
    expect(isVerifiedTonCatalogRecord({
      ...legacyIpfsRecord,
      preview: {
        ...legacyIpfsRecord.preview,
        width: FLOWER_PREVIEW_SIZE,
        height: FLOWER_PREVIEW_SIZE,
      },
    })).toBe(true);
  });

  it('quarantines deterministic invalid DNA and continues, but aborts on transient failures', async () => {
    const projected: number[] = [];
    const quarantined: number[] = [];
    const records = await scanCatalogRefreshIds(
      [0, 1, 2, 3],
      async (dnaId) => {
        projected.push(dnaId);
        if (dnaId === 1) throw new CatalogEntryInvalidError('ton_projection_conflict', 'preclaimed composition');
        if (dnaId === 2) throw new CatalogEntryInvalidError('immutable_context_conflict', 'conflicting context projection');
        return { tonDnaId: dnaId, catalogStatus: 'verified' };
      },
      async (dnaId, error) => {
        quarantined.push(dnaId);
        return { tonDnaId: dnaId, catalogStatus: 'quarantined', code: error.code };
      },
    );
    expect(projected).toEqual([0, 1, 2, 3]);
    expect(quarantined).toEqual([1, 2]);
    expect(records.map((record) => record.catalogStatus)).toEqual(['verified', 'quarantined', 'quarantined', 'verified']);

    const rpcFailure = new Error('RPC unavailable');
    const attemptedAfterFailure: number[] = [];
    await expect(scanCatalogRefreshIds(
      [0, 1, 2],
      async (dnaId) => {
        attemptedAfterFailure.push(dnaId);
        if (dnaId === 1) throw rpcFailure;
        return dnaId;
      },
      async () => -1,
    )).rejects.toBe(rpcFailure);
    expect(attemptedAfterFailure).toEqual([0, 1, 2]);
  });

  it('keeps bounded concurrent scan output in DNA-id order', async () => {
    let active = 0;
    let peakActive = 0;
    const refreshIds = Array.from({ length: 24 }, (_, tonDnaId) => tonDnaId);
    const records = await scanCatalogRefreshIds(
      refreshIds,
      async (dnaId) => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        try {
          await new Promise((resolve) => setTimeout(resolve, (dnaId % 3) * 2));
          return { tonDnaId: dnaId };
        } finally {
          active -= 1;
        }
      },
      async (dnaId) => ({ tonDnaId: dnaId }),
    );
    expect(peakActive).toBe(8);
    expect(records.map((entry) => entry.tonDnaId)).toEqual(refreshIds);
  });

  it('keeps quarantine out of catalog eligibility, refresh scans, market, and acquisition', () => {
    const quarantined = {
      tonDnaId: 1,
      protocolVersion: 5,
      catalogStatus: 'quarantined',
      quarantine: { code: 'invalid_preview', validationVersion: 3 },
      refreshedAt: 0,
    };
    expect(isVerifiedTonCatalogRecord(quarantined)).toBe(false);
    expect(catalogRefreshPlan(2, [quarantined], 100_000).refreshIds).toEqual([0]);
    expect(tonCatalogSource).toMatch(/records = records\.filter\(isVerifiedTonCatalogRecord\)/);
    expect(tonCatalogSource).toMatch(/ton_dna_quarantined/);
    expect(marketApiSource).toMatch(/nodes = nodes\.filter\(isVerifiedTonCatalogRecord\)/);
    expect(marketApiSource).toMatch(/catalogStatus !== 'verified'/);
  });

  it('discovers DNA from TON instead of requiring an attached lineage projection', () => {
    expect(marketApiSource).toMatch(/tonCatalog\(\)/);
    expect(tonCatalogSource).toMatch(/getGetNextDnaId\(\)/);
    expect(tonCatalogSource).toMatch(/getGetDnaById\(BigInt\(dnaId\)\)/);
    expect(tonCatalogSource).toMatch(/getGetContextByHash\(entry\.effectiveContextHash\)/);
    expect(tonCatalogSource).toMatch(/parseCanonicalContextData\(contextEntry\.contextData, effectiveContextId\)/);
    expect(tonCatalogSource).toMatch(/genotypeHex = parseCanonicalGenotypeData\(entry\.dnaData\)[\s\S]*entry\.parentDnaIds/);
    expect(tonCatalogSource).toMatch(/throw new CatalogEntryInvalidError\('immutable_context_conflict'/);
    expect(tonCatalogSource).toMatch(/throw new CatalogEntryInvalidError\('immutable_genotype_conflict'/);
    expect(tonCatalogSource).toMatch(/throw new CatalogEntryInvalidError\('ton_projection_conflict'/);
    expect(tonCatalogSource).not.toMatch(/throw new ApiError\(409, '(?:immutable_context_conflict|immutable_genotype_conflict|ton_projection_conflict)'/);
    expect(tonCatalogSource).toMatch(/collection\('lineageNodes'\)[\s\S]*collection\('chainCompositions'\)/);
    expect(tonCatalogSource).toMatch(/fetchVerifiedPublicPreview\(thumbnailHash\)/);
    expect(tonCatalogSource).toMatch(/publicError instanceof ApiError && publicError\.code === 'preview_public_invalid'[\s\S]*new CatalogEntryInvalidError/);
    expect(tonCatalogSource).toMatch(/IPFS_GATEWAY_URL[\s\S]*fetchVerifiedIpfsPreview\(thumbnailHash\)/);
    expect(tonCatalogSource).toMatch(/thumbnailVerified: true/);
    expect(tonCatalogSource).toMatch(/collection\('tonDna'\)[\s\S]*\.set\(record\)/);
    expect(tonCatalogSource).toMatch(/catalogRefreshPlan\(nextId,[\s\S]*plan\.allIds\.map/);
    expect(tonCatalogSource).toMatch(/catalogRecoveryProgress\(nextId, records\)/);
    expect(tonCatalogSource).toMatch(/catch \(error\)[\s\S]*orderBy\('tonDnaId', 'desc'\)[\s\S]*progress: null/);
    expect(marketApiSource).toMatch(/catalog = await tonCatalog\(\)[\s\S]*catalogProgress: catalog\.progress/);
    expect(tonCatalogSource).not.toMatch(/nextId - MAX_CATALOG_SCAN|limit\(MAX_CATALOG_SCAN\)/);
  });

  it('loads graph scopes by TON DNA id', () => {
    expect(marketApiSource).toMatch(/tonGraphScope\(tonDnaId\)/);
    expect(marketStoreSource).toMatch(/\/api\/market\?graph=/);
    expect(tonCatalogSource).toMatch(/parentTonDnaIds/);
  });

  it('captures bounded WebP previews and authenticates their upload', () => {
    expect(flowerRendererSource).toMatch(/captureThumbnail/);
    expect(flowerRendererSource).toMatch(/image\/webp/);
    expect(previewApiSource).toMatch(/requireTelegramUser/);
    expect(previewApiSource).toMatch(/storePrivatePreview/);
  });

  it('recovers late mint confirmation before a retry can send a duplicate', () => {
    expect(lineageStoreSource).toMatch(/lineageAction\('recoverTon'/);
    expect(lineageApiSource).toMatch(/entry\.effectiveContextHash !== BigInt\(`0x\$\{contextId\}`\)/);
    expect(lineageApiSource).toMatch(/claimed\.docs\.some/);
    expect(flowerStoreSource).toMatch(/attempts = 60/);
    expect(flowerStoreSource).toMatch(/keep polling/);
    expect(flowerStoreSource).toMatch(/registered\.genotypeHash !== genotypeHash[\s\S]*different immutable genotype/);
    expect(lineageApiSource).toMatch(/recoverTon[\s\S]*pending\.startDnaId[\s\S]*getGetDnaIdByComposition/);
    expect(lineageApiSource).toMatch(/recoverTon[\s\S]*ownsLineageObject\(freshData, userId, nodeId\)[\s\S]*sameMintPending\(freshData\.mintPending, pending\)/);
    expect(lineageApiSource).toMatch(/markMintPending[\s\S]*mintPending:[\s\S]*startDnaId/);
    expect(lineageApiSource).toMatch(/parentTonDnaIds[\s\S]*parentCompositionIds[\s\S]*mint_already_pending/);
    expect(lineageApiSource).toMatch(/clearMintPending[\s\S]*mintPending: pending/);
    expect(flowerStoreSource).toMatch(/onPrepared[\s\S]*sendContractMessage/);
    expect(flowerStoreSource).toMatch(/cancelPending[\s\S]*onCancelled/);
    expect(flowerStoreSource).toMatch(/error instanceof UserRejectsError[\s\S]*cancelPrepared/);
    expect(lineageStoreSource).toMatch(/onPrepared:[\s\S]*markMintPending[\s\S]*onCancelled:[\s\S]*clearMintPending/);
    expect(lineageStoreSource).toMatch(/usingDevelopmentSession[\s\S]*cannot be committed to TON/);
    expect(mintPendingSource).toMatch(/MINT_TRANSACTION_TTL_SECONDS = 360/);
    expect(mintPendingSource).toMatch(/MINT_FINALITY_MARGIN_MS = 2 \* 60_000/);
    expect(lineageApiSource).toMatch(/exactPending = hasExactMintPendingPayload\(pending\)[\s\S]*if \(exactPending\)[\s\S]*tonAncestryFromIds[\s\S]*getGetDnaIdByComposition/);
    expect(lineageApiSource).toMatch(/recoveredAncestry = await tonAncestry\(contract, recoveredEntry\)[\s\S]*Recovered TON DNA ancestry does not match/);
    expect(lineageApiSource).toMatch(/legacyContextMismatch = !exactPending[\s\S]*selectedLink\?\.kind === CONTEXT_LINK_KIND\.EXPLICIT/);
    expect(lineageApiSource).toMatch(/validUntil: existingPending\?\.validUntil[\s\S]*MINT_TRANSACTION_TTL_SECONDS/);
    expect(lineageApiSource).toMatch(/getGetDnaIdByComposition[\s\S]*mintPendingExpiresAt\(pending\)[\s\S]*sameMintPending\(freshData\.mintPending, pending\)[\s\S]*mintPending: null/);
    expect(lineageApiSource).toMatch(/current\.pendingId !== requestedPendingId/);
    expect(mainStoreSource).toMatch(/pendingId: data\.pendingId/);
    expect(lineageApiSource).toMatch(/markerCleared: true/);
    expect(flowerStoreSource).toMatch(/preparedResult\?\.validUntil[\s\S]*sendContractMessage\([\s\S]*transactionValidUntil/);
  });

  it('attaches only one canonical TON node with equivalent genotype and exact ancestry', () => {
    expect(lineageApiSource).toMatch(/parseCanonicalGenotypeData\(entry\.dnaData\) !== comparableGenotypeHex\(bundle\.node\.genotypeHex\)/);
    expect(lineageApiSource).toMatch(/tonParentIds\(entry\)[\s\S]*ton_lineage_mismatch/);
    expect(lineageApiSource).toMatch(/where\('tonDnaId', '==', tonDnaId\)[\s\S]*ton_attachment_conflict/);
    expect(lineageApiSource).toMatch(/chainCompositionRef\(db, nodeId, contextId\)[\s\S]*withChainLink/);
    expect(lineageApiSource).not.toMatch(/tx\.update\(nodeRef,[\s\S]{0,300}tonDnaId/);
  });

  it('validates the wallet network and distinguishes broadcast from contract confirmation', () => {
    expect(flowerStoreSource).toMatch(/expectedWalletChain = tonNetwork === "testnet" \? "-3" : "-239"/);
    expect(flowerStoreSource).not.toMatch(/expectedWalletChain = tonNetwork === "testnet" \? -3 : -239/);
    expect(flowerStoreSource).toMatch(/tonConnectionState[\s\S]*account\.chain[\s\S]*ready: false[\s\S]*requireTon[\s\S]*!connection\.ready/);
    expect(flowerStoreSource).toMatch(/requireTon = \(tonConnectUI, expectedWalletAddress = ''\)[\s\S]*wallet\.equals\(Address\.parse\(expectedWalletAddress\)\)[\s\S]*wallet changed/);
    expect(flowerStoreSource).toMatch(/sendContractMessage[\s\S]*expectedWalletAddress[\s\S]*requireTon\(tonConnectUI, expectedWalletAddress\)/);
    expect(flowerStoreSource.match(/wallet\.toRawString\(\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(flowerStoreSource).toMatch(/Cell\.fromBase64\(signedBoc\)/);
    expect(flowerStoreSource).toMatch(/candidate\.inMessage && messageHash\(candidate\.inMessage\) === signedHash/);
    expect(flowerStoreSource).toMatch(/tryLocateResultTx/);
    expect(flowerStoreSource).toMatch(/DNA contract rejected the mint/);
    expect(flowerStoreSource).not.toMatch(/sendTransaction\(\{[\s\S]{0,180}network:/);
    expect(flowerStoreSource).not.toMatch(/from:/);
    expect(flowerStoreSource).toMatch(/contractMessageAddress = contract \? tonMessageAddress\(contractAddress, tonNetwork === "testnet"\)/);
    expect(flowerStoreSource).toMatch(/messages: \[\{ address: contractMessageAddress/);
    expect(flowerStoreSource).not.toMatch(/messages: \[\{ address: contractAddress/);
    expect(flowerStoreSource).toMatch(/loadDeployDna\(body\.beginParse\(\)\)/);
    expect(flowerStoreSource).toMatch(/getGetProtocolConfig\(\)[\s\S]*!isDnaStoreProtocolV5\(protocol\)/);
    expect(`${lineageApiSource}\n${tonCatalogSource}`).toMatch(/requireDnaStoreV5\(contract\)/);
    expect(tonProtocolApiSource).toMatch(/getGetProtocolConfig\(\)[\s\S]*ton_protocol_unavailable/);
    expect(tonProtocolContractSource).toMatch(/version: 5n[\s\S]*thumbnailCodec: 0x55n[\s\S]*thumbnailHashFunction: 0x12n/);
    expect(flowerStoreSource).toMatch(/getHasContext\(effectiveContextHash\)[\s\S]*getGetMintValue/);
    expect(flowerStoreSource).toMatch(/thumbnailHash === thumbnailHash/);
    expect(flowerStoreSource).toMatch(/getGetDnaById\(parentId\)[\s\S]*does not exist in the configured contract/);
    expect(flowerStoreSource).toMatch(/Parents with different chemical contexts require an explicit context selection/);
    expect(flowerStoreSource).toMatch(/selected inherited chemical context does not match the primary parent/);
  });

  it('keeps captured previews visible across linked in-session listings', () => {
    expect(previewStoreSource).toMatch(/URL\.createObjectURL\(blob\)/);
    expect(previewStoreSource).toMatch(/URL\.revokeObjectURL\(previous\)/);
    expect(dnaItemSource).toMatch(/item\.lineageNodeId \|\| item\.id/);
    expect(lineageGraphSource).toMatch(/node\.lineageNodeId \|\| node\.id/);
  });
});
