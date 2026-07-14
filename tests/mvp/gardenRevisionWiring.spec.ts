import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import mainStoreSource from '../../src/store/index.js?raw';

describe('Garden placement revision wiring', () => {
  it('returns the accepted revision from every placement-changing lineage response', () => {
    expect(lineageApiSource).toMatch(/saveGarden[\s\S]*item: serverGardenRecord\(record\), placementRevision/);
    expect(lineageApiSource).toMatch(/deleteLocalSubtree[\s\S]*deleted: true, placementRevision/);
    expect(lineageApiSource).toMatch(/deleteGarden[\s\S]*nodeId, deleted: true, placementRevision/);
  });

  it('observes revisions centrally and rejects a listing against the latest observed value', () => {
    expect(mainStoreSource).toMatch(/gardenPlacementRevision\.value = Math\.max\([\s\S]*data\?\.placementRevision/);
    expect(gardenStoreSource).toMatch(/lineageAction\('listGarden'\)[\s\S]*mainStore\.gardenPlacementRevision[\s\S]*acceptsGardenListing/);
    expect(gardenStoreSource).toMatch(/lineageAction\('saveGarden'[\s\S]*result\.placementRevision/);
  });
});
