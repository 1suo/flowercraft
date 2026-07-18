import { describe, expect, it } from 'vitest';
import marketApiSource from '../../api/market.ts?raw';
import tonCatalogSource from '../../api/_utils/tonCatalog.ts?raw';
import marketStoreSource from '../../src/store/marketStore.js?raw';
import previewApiSource from '../../api/previews.ts?raw';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';
import lineageApiSource from '../../api/lineages.ts?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import flowerStoreSource from '../../src/store/flowerStore.js?raw';
import previewStoreSource from '../../src/store/previewStore.js?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import lineageGraphSource from '../../src/components/market/LineageGraph.vue?raw';

describe('chain-backed TON catalog and previews', () => {
  it('discovers DNA from TON instead of requiring an attached lineage projection', () => {
    expect(marketApiSource).toMatch(/tonCatalog\(\)/);
    expect(tonCatalogSource).toMatch(/getGetNextDnaId\(\)/);
    expect(tonCatalogSource).toMatch(/getGetDnaById\(BigInt\(dnaId\)\)/);
    expect(tonCatalogSource).toMatch(/getGetContextByHash\(entry\.effectiveContextHash\)/);
    expect(tonCatalogSource).toMatch(/parseCanonicalContextData\(contextEntry\.contextData, effectiveContextId\)/);
    expect(tonCatalogSource).toMatch(/collection\('lineageNodes'\)[\s\S]*collection\('chainCompositions'\)/);
    expect(tonCatalogSource).toMatch(/rawCidV1FromDigest\(thumbnailHash\)/);
    expect(tonCatalogSource).toMatch(/collection\('tonDna'\)[\s\S]*\.set\(record\)/);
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
    expect(lineageApiSource).toMatch(/recoverTon[\s\S]*pending\.startDnaId[\s\S]*getGetNextDnaId/);
    expect(lineageApiSource).toMatch(/markMintPending[\s\S]*mintPending:[\s\S]*startDnaId/);
    expect(lineageApiSource).toMatch(/clearMintPending[\s\S]*mintPending: pending/);
    expect(flowerStoreSource).toMatch(/onPrepared[\s\S]*sendContractMessage[\s\S]*onCancelled/);
    expect(lineageStoreSource).toMatch(/onPrepared:[\s\S]*markMintPending[\s\S]*onCancelled:[\s\S]*clearMintPending/);
  });

  it('attaches only one canonical TON node with equivalent genotype and exact ancestry', () => {
    expect(lineageApiSource).toMatch(/comparableGenotypeHex\(entry\.dnaData\) !== comparableGenotypeHex\(bundle\.node\.genotypeHex\)/);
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
    expect(flowerStoreSource).toMatch(/getGetProtocolConfig\(\)[\s\S]*protocol\.version !== 4n/);
    expect(flowerStoreSource).toMatch(/getHasContext\(effectiveContextHash\)[\s\S]*getGetMintValue/);
    expect(flowerStoreSource).toMatch(/thumbnailHash === thumbnailHash/);
    expect(flowerStoreSource).toMatch(/getGetDnaById\(parentId\)[\s\S]*does not exist in the configured contract/);
  });

  it('keeps captured previews visible across linked in-session listings', () => {
    expect(previewStoreSource).toMatch(/URL\.createObjectURL\(blob\)/);
    expect(previewStoreSource).toMatch(/URL\.revokeObjectURL\(previous\)/);
    expect(dnaItemSource).toMatch(/item\.lineageNodeId \|\| item\.id/);
    expect(lineageGraphSource).toMatch(/node\.lineageNodeId \|\| node\.id/);
  });
});
