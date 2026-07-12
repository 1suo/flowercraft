import { describe, expect, it } from 'vitest';
import rendererSource from '../../src/components/FlowerRenderer.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import bioWorkerSource from '../../src/flower/bioWorker.js?raw';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import specimenRepositorySource from '../../src/store/specimenRepository.js?raw';

describe('non-destructive lineage and Garden persistence', () => {
  it('captures biology and relaxation only at the same topology revision', () => {
    expect(bioWorkerSource).toMatch(/type: 'snapshot'[\s\S]*graphData: flower\.getGraphData\(\)/);
    expect(rendererSource).toMatch(/targetTopology = buildGraphTopologySignature\(captured\.graphData\)[\s\S]*buildGraphTopologySignature\(graphData\.value\) !== targetTopology[\s\S]*throw new Error/);
  });

  it('enumerates local lineage records before merging the server catalog', () => {
    expect(specimenRepositorySource).toMatch(/objectStore\(STORE_NAME\)\.getAll\(\)/);
    expect(lineageStoreSource).toMatch(/localRecords = await listSpecimens[\s\S]*lineageAction\('listUserLineages'\)/);
    expect(specimenRepositorySource).toMatch(/toPlainJson[\s\S]*specimen: toPlainJson\(specimen\)[\s\S]*lineage: toPlainJson\(lineage\)/);
    expect(rendererSource).toMatch(/restoredSnapshot[\s\S]*JSON\.parse\(JSON\.stringify\(props\.flower\.previewSpecimenSnapshot\.biology\)\)/);
  });

  it('never clears retained lineages or replaces the Garden inventory wholesale', () => {
    expect(phytoLabSource).not.toMatch(/lineageStore\.reset\(\)/);
    expect(gardenStoreSource).toMatch(/new Map\(locallyStored[\s\S]*merged\.set\(item\.nodeId/);
    expect(gardenStoreSource).toMatch(/syncState: 'pending'[\s\S]*lineageAction\('saveGarden'/);
  });

  it('keeps branch descendants visible and synchronizes local specimens before placement', () => {
    expect(lineageStoreSource).toMatch(/branchTipNodeId[\s\S]*displayPath = computed/);
    expect(lineageStoreSource).toMatch(/if \(!displayPath\.value\.some[\s\S]*branchTipNodeId\.value = nodeId/);
    expect(gardenStoreSource).toMatch(/const inventory = computed[\s\S]*specimen\?\.bakedMesh[\s\S]*localOnly: true/);
    expect(gardenStoreSource).toMatch(/if \(slotIndex !== null && !serverItem\?\.serverSynced[\s\S]*lineageAction\('saveGarden'[\s\S]*lineageAction\('setGardenSlot'/);
    expect(lineageStoreSource).toMatch(/ensurePersisted = async[\s\S]*primaryParentNodeId\) await ensurePersisted[\s\S]*lineageAction\('claimLocalNode'[\s\S]*not persisted\|not found[\s\S]*lineageAction\('saveNode'/);
    expect(gardenStoreSource).toMatch(/ensurePersisted\(node\.id\)[\s\S]*lineageAction\('saveGarden'/);
  });
});
