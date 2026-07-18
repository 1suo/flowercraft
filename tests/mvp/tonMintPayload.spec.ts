import { describe, expect, it } from 'vitest';
import { beginCell, Dictionary } from '@ton/core';
import packageJson from '../../package.json';
import packageLock from '../../package-lock.json';
import { loadDeployDna, storeDeployDna } from '../../src/store/DnaStore_DnaStore';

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
      dnaData: 'ab'.repeat(4_612),
      parentDnaIds: parents,
      primaryParentDnaId: 0n,
      contextOverrideHash: null,
      contextData: null,
      thumbnailHash: 1n,
    };

    const body = beginCell().store(storeDeployDna(message)).endCell();
    const decoded = loadDeployDna(body.beginParse());

    expect(decoded.dnaData).toBe(message.dnaData);
    expect(decoded.parentDnaIds.keys()).toEqual([0n]);
    expect(decoded.primaryParentDnaId).toBe(0n);
    expect(decoded.contextOverrideHash).toBeNull();
    expect(decoded.contextData).toBeNull();
    expect(decoded.thumbnailHash).toBe(1n);
  });
});
