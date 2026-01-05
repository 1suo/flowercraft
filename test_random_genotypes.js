
import { Flower } from './src/flower/flower.js';
import { Genotype } from './src/flower/genotype.js';
import { ChemicalRegistry } from './src/flower/chemical.js';

async function runRandomTests() {
    console.log("=== Running Random Genotype Stability Tests ===");
    
    const numTests = 10;
    const iterations = 5;

    for (let t = 0; t < numTests; t++) {
        console.log(`\n--- Test #${t + 1} ---`);
        
        // Generate a truly random genotype
        const gBase = new Genotype();
        const randomGenes = gBase.generateRandomGenes();
        const genotype = new Genotype(randomGenes);
        
        const flower = new Flower(genotype);
        console.log(`Genotype length: ${randomGenes.length} genes`);
        console.log(`Initial Cells: ${flower.cells.length}`);

        let maxCells = 0;
        let deadAt = -1;

        for (let i = 0; i < iterations; i++) {
            // Replenish Environment
            for (const item of flower.externalChemicals.values()) {
                if (item.amount < 10) item.amount += 2.0; 
            }

            try {
                flower.grow();
            } catch (e) {
                console.error(`  [ERROR] Crash at iteration ${i}:`, e.message);
                break;
            }

            maxCells = Math.max(maxCells, flower.cells.length);

            if (flower.cells.length === 0) {
                deadAt = i;
                break;
            }
        }

        if (deadAt !== -1) {
            console.log(`  [STATUS] Flower died at tick ${deadAt}`);
        } else {
            console.log(`  [STATUS] Success. Final Cells: ${flower.cells.length}, Max Peak: ${maxCells}`);
            const rootCell = flower.cells[0];
            if (rootCell) {
                const d = rootCell.descriptor;
                console.log(`  [METRICS] Root Energy: ${rootCell.getDescriptorByte(3)}, Stability: ${rootCell.getDescriptorByte(6)}`);
            }
        }
    }
    
    console.log("\n=== All Tests Completed ===");
    console.log(`Final Registry Size: ${ChemicalRegistry.registry.size} molecules`);
}

runRandomTests().catch(console.error);
