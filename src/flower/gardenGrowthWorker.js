import { createGardenSeedSnapshot, exportFlowerSnapshot, hydrateFlowerSnapshot } from './specimenSnapshot.js';
import { relaxSpecimenRecord } from './specimenRelaxationWorker.js';

export async function growGardenSpecimen(biology, steps = 1, initialize = false) {
  const source = initialize ? createGardenSeedSnapshot(biology) : biology;
  const flower = hydrateFlowerSnapshot(source);
  const startPollen = flower.nextParticleId;
  const startSeeds = flower.nextSeedId;
  const count = Math.max(0, Math.floor(Number(steps) || 0));
  for (let index = 0; index < count; index++) await flower.grow();
  const grown = exportFlowerSnapshot(flower);
  let specimen;
  try {
    specimen = relaxSpecimenRecord(grown);
  } catch {
    // Age-zero and other pre-surface states have valid biology but no triangles
    // to bake yet. They remain coordinate-free until a later step forms a skin.
    specimen = { version: 1, biology: grown };
  }
  return {
    specimen,
    steps: count,
    pollen: Math.max(0, flower.nextParticleId - startPollen),
    seeds: Math.max(0, flower.nextSeedId - startSeeds),
  };
}

if (typeof self !== 'undefined') {
  self.onmessage = async (event) => {
    const { requestId, nodeId, contextId, biology, steps, initialize } = event.data || {};
    try {
      self.postMessage({ requestId, nodeId, contextId, ...await growGardenSpecimen(biology, steps, initialize) });
    } catch (error) {
      self.postMessage({ requestId, nodeId, contextId, error: error instanceof Error ? error.message : 'Garden growth failed.' });
    }
  };
}
