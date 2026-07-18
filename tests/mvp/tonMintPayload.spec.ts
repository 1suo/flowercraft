import { describe, expect, it } from 'vitest';
import { beginCell, Dictionary } from '@ton/core';
import packageJson from '../../package.json';
import packageLock from '../../package-lock.json';
import { loadDeployDna, storeDeployDna } from '../../src/store/DnaStore_DnaStore';
import flowerStoreSource from '../../src/store/flowerStore.js?raw';
import labPanelSource from '../../src/components/lab/LabPanel.vue?raw';
import { MAX_CHAIN_GENOTYPE_BYTES } from '../../src/contracts/lineage';

describe('TON mint client compatibility', () => {
  it('uses the current official TonConnect client without the legacy Vue wrapper', () => {
    expect(packageJson.dependencies['@tonconnect/ui']).toBe('^3.0.0');
    expect(packageJson.dependencies).not.toHaveProperty('@townsquarelabs/ui-vue');
    expect(packageLock.packages['node_modules/@tonconnect/sdk']?.version).toBe('4.0.0');
  });

  it('round-trips a realistic large inherited DNA payload', () => {
    const parents = Dictionary.empty(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool());
    parents.set(0n, true);
    const message = {
      $$type: 'DeployDna' as const,
      queryId: 1n,
      nodeId: 0x00112233445546778899aabbccddeeffn,
      dnaData: 'ab'.repeat(4_612),
      parentDnaIds: parents,
      primaryParentDnaId: 0n,
      contextOverrideHash: null,
      contextData: null,
      thumbnailHash: 1n,
    };

    const body = beginCell().store(storeDeployDna(message)).endCell();
    const decoded = loadDeployDna(body.beginParse());

    expect(decoded.nodeId).toBe(message.nodeId);
    expect(decoded.dnaData).toBe(message.dnaData);
    expect(decoded.parentDnaIds.keys()).toEqual([0n]);
    expect(decoded.primaryParentDnaId).toBe(0n);
    expect(decoded.contextOverrideHash).toBeNull();
    expect(decoded.contextData).toBeNull();
    expect(decoded.thumbnailHash).toBe(1n);
  });

  it('keeps new lineage controls within the application TON payload ceiling', () => {
    expect(MAX_CHAIN_GENOTYPE_BYTES).toBe(16_000);
    expect(flowerStoreSource).toMatch(/uniformGenotypeBytes[\s\S]*MAX_CHAIN_GENOTYPE_BYTES/);
    expect(flowerStoreSource).toMatch(/genotypeHex[\s\S]*length > MAX_CHAIN_GENOTYPE_BYTES[\s\S]*TON mint limit/);
    expect(flowerStoreSource).toMatch(/setNewLineageGeneCount[\s\S]*maxGeneCountForLength/);
    expect(flowerStoreSource).toMatch(/setNewLineageGeneLength[\s\S]*maxGeneLengthForCount/);
    expect(labPanelSource).toMatch(/:max="flowerStore\.newLineageMaxGeneCount"/);
    expect(labPanelSource).toMatch(/:max="flowerStore\.newLineageMaxGeneLength"/);
  });
});
