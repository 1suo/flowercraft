import { Flower } from './src/flower/flower.js';
import { Genotype } from './src/flower/genotype.js';
import { ChemicalRegistry } from './src/flower/chemical.js';

async function profilePerformance() {
    console.log("=== Performance Profiling ===\n");
    
    const testConfigs = [
        { iterations: 3, label: "Small (3 iterations)" },
        { iterations: 10, label: "Medium (10 iterations)" }
    ];

    for (const config of testConfigs) {
        console.log(`\n--- ${config.label} ---`);
        
        const gBase = new Genotype();
        const randomGenes = gBase.generateRandomGenes();
        const genotype = new Genotype(randomGenes);
        
        const initStart = performance.now();
        const flower = new Flower(genotype);
        const initTime = performance.now() - initStart;
        
        console.log(`Initialization: ${initTime.toFixed(2)}ms`);
        console.log(`Initial cells: ${flower.cells.length}`);
        
        let totalGrowTime = 0;
        let totalAbsorbTime = 0;
        let totalSignalUpdateTime = 0;
        
        for (let i = 0; i < config.iterations; i++) {
            // Replenish environment
            for (const item of flower.externalChemicals.values()) {
                if (item.amount < 10) item.amount += 2.0;
            }
            
            const growStart = performance.now();
            
            // Phase 1: Absorption
            const absorbStart = performance.now();
            for (const cell of flower.cells) {
                cell.absorbChemicals(flower.externalChemicals, 0.1);
            }
            const absorbTime = performance.now() - absorbStart;
            totalAbsorbTime += absorbTime;
            
            // Phase 2: Signal and update
            const signalStart = performance.now();
            const currentCells = [...flower.cells];
            for (const cell of currentCells) {
                if (!flower.cellsById.has(cell.id)) continue;
                
                const neighborIds = flower._getNeighborIds(cell.id);
                const neighbors = neighborIds
                    .map(id => flower.cellsById.get(id))
                    .filter(Boolean);
                
                cell.signalNeighbors(neighbors);
                cell.update();
            }
            flower.age++;
            const signalUpdateTime = performance.now() - signalStart;
            totalSignalUpdateTime += signalUpdateTime;
            
            const growTime = performance.now() - growStart;
            totalGrowTime += growTime;
            
            if (flower.cells.length === 0) {
                console.log(`  Flower died at iteration ${i}`);
                break;
            }
        }
        
        const avgGrow = totalGrowTime / config.iterations;
        const avgAbsorb = totalAbsorbTime / config.iterations;
        const avgSignalUpdate = totalSignalUpdateTime / config.iterations;
        
        console.log(`\nTiming Breakdown (avg per iteration):`);
        console.log(`  Total grow(): ${avgGrow.toFixed(2)}ms`);
        console.log(`  - Absorption: ${avgAbsorb.toFixed(2)}ms (${(avgAbsorb/avgGrow*100).toFixed(1)}%)`);
        console.log(`  - Signal+Update: ${avgSignalUpdate.toFixed(2)}ms (${(avgSignalUpdate/avgGrow*100).toFixed(1)}%)`);
        
        console.log(`\nFinal state:`);
        console.log(`  Cells: ${flower.cells.length}`);
        console.log(`  Avg cells/iter: ${(flower.cells.length / config.iterations).toFixed(1)}`);
        console.log(`  Registry size: ${ChemicalRegistry.registry.size} molecules`);
        
        // Estimate bottlenecks
        console.log(`\nBottleneck indicators:`);
        console.log(`  Per-cell avg update time: ${(avgSignalUpdate / flower.cells.length).toFixed(3)}ms`);
        console.log(`  Per-cell avg absorption time: ${(avgAbsorb / flower.cells.length).toFixed(3)}ms`);
    }
}

profilePerformance().catch(console.error);
