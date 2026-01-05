import { Flower } from './src/flower/flower.js';
import { Genotype } from './src/flower/genotype.js';
import { Cell } from './src/flower/cell.js';
import { Chemical, ChemicalRegistry } from './src/flower/chemical.js';

console.log("=== Bottleneck Analysis ===\n");

// Test 1: Chemical operations
console.log("1. Chemical Operations Benchmark");
const chem1 = new Chemical("test1");
chem1.generateRandom(5);
const chem2 = new Chemical("test2");
chem2.generateRandom(5);

let start = performance.now();
for (let i = 0; i < 100; i++) {
    chem1.reactWith(chem2, { temperature: 25 });
}
console.log(`  100 reactions: ${(performance.now() - start).toFixed(2)}ms (${((performance.now() - start)/100).toFixed(3)}ms each)`);

start = performance.now();
for (let i = 0; i < 100; i++) {
    chem1.getDescriptor();
}
console.log(`  100 descriptor calcs: ${(performance.now() - start).toFixed(2)}ms (${((performance.now() - start)/100).toFixed(3)}ms each)`);

start = performance.now();
for (let i = 0; i < 100; i++) {
    ChemicalRegistry.register(chem1);
}
console.log(`  100 registry operations: ${(performance.now() - start).toFixed(2)}ms (${((performance.now() - start)/100).toFixed(3)}ms each)`);

// Test 2: Cell operations (minimal - just 1 iteration)
console.log("\n2. Cell Lifecycle Benchmark (1 iteration, no graph changes)");
const genotype = new Genotype();
const flower = new Flower(genotype);

console.log(`  Initial cells: ${flower.cells.length}`);

start = performance.now();
flower.grow();
const growTime = performance.now() - start;
console.log(`  Single grow() call: ${growTime.toFixed(2)}ms`);
console.log(`  Final cells: ${flower.cells.length}`);

// Test 3: Hypergraph operations
console.log("\n3. Hypergraph Operations Benchmark");
const testFlower = new Flower(genotype);
start = performance.now();
for (let i = 0; i < 10; i++) {
    testFlower.graph.applyProceduralRule({
        id: 0,
        match: "0909",
        action: "110001"
    });
}
console.log(`  10 rule applications: ${(performance.now() - start).toFixed(2)}ms (${((performance.now() - start)/10).toFixed(3)}ms each)`);

console.log("\n=== Analysis Summary ===");
console.log("Primary bottlenecks to investigate:");
console.log("  1. Chemical.reactWith() - Complex graph operations");
console.log("  2. Chemical.toNotation() - DFS traversal and notation generation");
console.log("  3. Hypergraph rule application - Especially with many cells");
console.log("  4. Cell.update() - Calls reactions, descriptor updates, VM execution");
console.log("\nRecommended optimizations:");
console.log("  - Cache chemical descriptors and notations");
console.log("  - Limit reactions per tick (already gated by reactivity)");
console.log("  - Optimize hypergraph rule matching");
console.log("  - Use object pooling for temporary chemical instances");
