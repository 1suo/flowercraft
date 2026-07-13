import { describe, expect, it } from 'vitest';
import marketApiSource from '../../api/market.ts?raw';
import previewsApiSource from '../../api/previews.ts?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import dnaMarketSectionSource from '../../src/components/market/DnaMarketSection.vue?raw';

describe('market state contract wiring', () => {
  it('authorizes mutable lineage market actions through lineage ownership evidence', () => {
    expect(previewsApiSource).toMatch(/import \{ lineageOwnership \}[\s\S]*contracts\/lineage/);
    expect(previewsApiSource).toMatch(/lineageOwnership\(node, userId,[\s\S]*localGarden: locallyStored[\s\S]*!ownership\.creator && !ownership\.localOwner/);
    expect(marketApiSource).toMatch(/import \{ lineageOwnership \}[\s\S]*contracts\/lineage/);
    expect(marketApiSource).toMatch(/lineageOwnership\(node\.data\(\), userId,[\s\S]*gardenCopy: gardenDoc\.exists[\s\S]*!ownership\.creator && !ownership\.localOwner/);
    expect(marketApiSource).not.toMatch(/node\.data\(\)\?\.creatorId !== userId && node\.data\(\)\?\.ownerUserId !== userId/);
  });

  it('projects DNA card commerce controls through the shared market action states', () => {
    expect(dnaItemSource).toMatch(/projectMarketActions/);
    expect(dnaItemSource).toMatch(/walletOwnsDna[\s\S]*ownerAddress[\s\S]*walletAddress/);
    expect(dnaItemSource).toMatch(/:disabled="!actions\.list\.enabled"[\s\S]*:disabled="!actions\.buy\.enabled"[\s\S]*:disabled="!actions\.bid\.enabled"/);
    expect(dnaMarketSectionSource).toMatch(/const actionBusy = ref\(false\)/);
    expect(dnaMarketSectionSource).toMatch(/:busy="actionBusy"[\s\S]*:wallet-address="connectedWalletAddress"/);
  });
});
