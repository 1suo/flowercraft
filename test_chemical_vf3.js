import { Chemical, ACTIVE_SCHEME, OPCODES } from './src/flower/chemical.js';

// Mock a chemical with a known structure (Triangle/3-cycle)
const chem = new Chemical('test_chem');

// Manually construct a 3-cycle: 0-1, 1-2, 2-0
chem.nodes = [
  { id: 0, type: 0 },
  { id: 1, type: 0 },
  { id: 2, type: 0 }
];
chem.edges = [
  [0, 1, 0],
  [1, 2, 0],
  [2, 0, 0]
];
chem.initTopology();

console.log("Detecting motifs...");
chem._detectMotifs();

console.log("Motifs found:", chem.motifs.length);
chem.motifs.forEach(m => {
  console.log(`- Type: ${m.type}, Size: ${m.size}, Nodes: [${m.nodes.join(',')}]`);
});

const notation = chem.generateRationalNotation();
console.log("Rational Notation:", notation);

if (chem.motifs.some(m => m.cyclomatic === 1 && m.size === 3)) {
  console.log("SUCCESS: Detected 3-cycle ring motif.");
} else {
  console.log("FAILURE: Did not detect 3-cycle ring motif.");
}
