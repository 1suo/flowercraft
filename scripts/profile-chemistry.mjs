import { performance } from 'node:perf_hooks';
import { BABYLON_AQUEDUCT_PRESETS } from '../src/flower/contextChemistry.js';
import { Flower } from '../src/flower/flower.js';
import { Genotype } from '../src/flower/genotype.js';
import { screenDiverseMutationBatch } from '../src/flower/phenotypeSelection.js';
import { EdenicaModularEcosystem } from '../src/world/modularEcosystem.js';

// 1. Single Specimen 30-Step Ontogenesis Benchmark
const t0 = performance.now();
const specimen = new Flower({
  genotype: Genotype.createArchetype('star-lotus', 5150),
  context: BABYLON_AQUEDUCT_PRESETS[2],
});
specimen.grow(30, { terraceLight: 0.95, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
const singleTotalMs = performance.now() - t0;

// 2. 4-Offspring Artificial Selection Screening Funnel Benchmark
const t1 = performance.now();
const batch = screenDiverseMutationBatch({
  primaryParentGenotype: specimen.genotype,
  context: BABYLON_AQUEDUCT_PRESETS[2],
  previewAge: 20,
  batchSize: 4,
  seed: 9001,
});
const breedingBatchMs = performance.now() - t1;

// 3. Full 7x7 Modular WFC Hanging Gardens Season Tick & 60 FPS VBO Frame Benchmark
const eco = new EdenicaModularEcosystem({ seed: 77 });
eco.populateFounderGroves({ initialAge: 18 });
for (let i = 0; i < 8; i++) eco.stepSeason();

const t2 = performance.now();
const seasonRuns = 10;
for (let i = 0; i < seasonRuns; i++) eco.stepSeason();
const avgSeasonMs = (performance.now() - t2) / seasonRuns;

const t3 = performance.now();
const frameRuns = 60;
for (let f = 0; f < frameRuns; f++) {
  for (const slot of eco.specimensByTile.values()) {
    if (slot.flower) {
      slot.flower.tickIdlePhysics();
      slot.flower.toRenderBuffers(1.0);
    }
  }
}
const avgFrameMs = (performance.now() - t3) / frameRuns;

console.log(JSON.stringify({
  singleFlower30Steps: {
    totalMs: Number(singleTotalMs.toFixed(2)),
    msPerStep: Number((singleTotalMs / 30).toFixed(3)),
    cells: specimen.cells.size,
    faces: specimen.hypergraph.faceCount,
  },
  artificialSelectionBatch4: {
    totalMs: Number(breedingBatchMs.toFixed(2)),
    candidatesReturned: batch.length,
  },
  edenicaModularWorld7x7: {
    unlockedParcels: eco.getStats().unlockedCount,
    plantedGroves: eco.getStats().plantedCount,
    flowingWaterTiles: eco.getStats().flowingWaterTiles,
    avgSeasonStepMs: Number(avgSeasonMs.toFixed(2)),
    avg60FpsRenderFrameMs: Number(avgFrameMs.toFixed(3)),
    budget60FpsMs: 16.67,
  },
}, null, 2));
