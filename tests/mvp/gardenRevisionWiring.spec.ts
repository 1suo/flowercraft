import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import mainStoreSource from '../../src/store/index.js?raw';
import appSource from '../../src/App.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import phylogeneticTreeSource from '../../src/components/lab/PhylogeneticTree.vue?raw';
import gardenTabSource from '../../src/components/GardenTab.vue?raw';

describe('Garden placement revision wiring', () => {
  it('returns the accepted revision from every placement-changing lineage response', () => {
    expect(lineageApiSource).toMatch(/saveGarden[\s\S]*item: serverGardenRecord\(record\), placementRevision/);
    expect(lineageApiSource).toMatch(/deleteLocalSubtree[\s\S]*deleted: true, placementRevision/);
    expect(lineageApiSource).toMatch(/deleteGarden[\s\S]*nodeId, contextId, placementDeleted: true, placementRevision/);
  });

  it('observes revisions centrally and rejects a listing against the latest observed value', () => {
    expect(mainStoreSource).toMatch(/gardenPlacementRevision\.value = Math\.max\([\s\S]*data\?\.placementRevision/);
    expect(gardenStoreSource).toMatch(/lineageAction\('listGarden'\)[\s\S]*mainStore\.gardenPlacementRevision[\s\S]*acceptsGardenListing/);
    expect(gardenStoreSource).toMatch(/lineageAction\('saveGarden'[\s\S]*result\.placementRevision/);
  });

  it('applies a spot-purchase user snapshot only at the shared lineage boundary', () => {
    expect(mainStoreSource).toMatch(/const lineageAction[\s\S]*if \(data\?\.user\) applySnapshot\(data\.user\)/);
    expect(gardenStoreSource).toMatch(/const buySpot[\s\S]*lineageAction\('buyGardenSpot'\)[\s\S]*spotCount\.value = result\.spotCount/);
    expect(gardenStoreSource).not.toMatch(/buyGardenSpot'[\s\S]{0,240}applySnapshot/);
  });

  it('migrates retained purchased capacity before validating a tapped slot', () => {
    expect(lineageApiSource).toMatch(/function gardenSpotCapacity[\s\S]*user\.gardenSpotCount === undefined \? 2[\s\S]*state\?\.spotCount/);
    expect(lineageApiSource).toMatch(/action === 'listGarden'[\s\S]*garden, userDoc, stateDoc[\s\S]*gardenSpotCapacity\(userDoc\.data\(\), stateDoc\.data\(\), assignedCount\)/);
    expect(lineageApiSource).toMatch(/action === 'buyGardenSpot'[\s\S]*gardenSpotCapacity\(user, stateDoc\.data\(\)\)[\s\S]*user\.gardenSpotCount = spotCount/);
    expect(lineageApiSource).toMatch(/action === 'setGardenSlot'[\s\S]*userDoc, stateDoc, gardenDoc[\s\S]*gardenSpotCapacity\(userDoc\.data\(\), stateDoc\.data\(\)\)/);
    expect(gardenStoreSource).toMatch(/spotCount\.value = Math\.max\(1, Math\.floor\(Number\(result\?\.spotCount\) \|\| 1\)\)/);
    expect(gardenStoreSource).not.toMatch(/spotCount\.value = Math\.max\(spotCount\.value, Number\(result\?\.spotCount\)/);
  });

  it('opens Garden before background Lab snapshot persistence', () => {
    expect(appSource).toMatch(/const openGarden = \(\) => \{[\s\S]*currentPage\.value = 'garden';[\s\S]*Promise\.resolve\(labRef\.value\?\.prepareGarden/);
    expect(appSource).toMatch(/Garden snapshot failed/);
    expect(phytoLabSource).toMatch(/const openGarden = \(\) => emit\('open-garden'\)/);
  });

  it('initializes every placed Garden record before elapsed growth', () => {
    expect(gardenStoreSource).toMatch(/const initializeGrowth = async[\s\S]*initializeGardenGrowth/);
    expect(gardenStoreSource).toMatch(/const advanceDue = async[\s\S]*if \(!item\.growthInitialized\)[\s\S]*await initializeGrowth\(item\)/);
    expect(gardenStoreSource).toMatch(/syncedItem\.slotIndex != null && !syncedItem\.growthInitialized[\s\S]*initializeGrowth\(syncedItem\)/);
    expect(gardenStoreSource).toMatch(/targetSpecimen = item\.targetSpecimen \|\| item\.specimen[\s\S]*bakedMesh: initialized\.specimen\.bakedMesh \|\| null/);
    expect(gardenTabSource).toMatch(/badge\.growthError[\s\S]*garden-error[\s\S]*selected\.growthError/);
  });

  it('lets an eligible disconnected Mint control open TonConnect', () => {
    expect(phylogeneticTreeSource).toMatch(/status === 'disconnected' && activeGeneration\.canMint/);
    expect(phytoLabSource).toMatch(/mint\.status\) === 'disconnected'[\s\S]*activeNode\.value\?\.canMint[\s\S]*openModal/);
    expect(gardenTabSource).toMatch(/mintState\.status\) === 'disconnected'[\s\S]*node\?\.canMint[\s\S]*openModal/);
  });
});
