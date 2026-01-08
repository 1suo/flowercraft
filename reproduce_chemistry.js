import { Chemical, ACTIVE_SCHEME } from './src/flower/chemical.js';

// Mock console.error
console.error = () => {};

// --- Element Definitions based on Scheme A ---
// Scheme A: Val(2b, off 1), EN(4b, mul 3.75), Rad(2b, mul 0.75, off 1)

function makeType(val, en, radIdx) {
    const vBits = (val - 1) & 0b11;
    const enBits = Math.round(en * 3.75) & 0b1111;
    const rBits = radIdx & 0b11;
    return ((rBits << 6) | (enBits << 2) | vBits) & 0xff;
}

const ELEMENTS = {
    "C": { type: makeType(4, 2.5, 1), name: "Carbon-like" },   // Val 4, EN ~2.4, Rad ~1.75
    "H": { type: makeType(1, 2.2, 0), name: "Hydrogen-like" }, // Val 1, EN ~2.1, Rad ~1.0
    "O": { type: makeType(2, 3.5, 0), name: "Oxygen-like" },   // Val 2, EN ~3.5, Rad ~1.0
    "X": { type: makeType(1, 0.5, 3), name: "Bulky-Inert" }    // Val 1, EN ~0.5, Rad ~3.25
};

console.log("--- Element Definitions ---");
for (const [sym, def] of Object.entries(ELEMENTS)) {
    const t = def.type;
    const v = Chemical.extractValence(t);
    const en = Chemical.extractEN(t);
    const r = Chemical.extractRadius(t);
    console.log(`${sym} (${def.name}): Type=${t}, Val=${v}, EN=${en.toFixed(2)}, Rad=${r.toFixed(2)}`);
}

// --- Simulation Helpers ---

function createAtom(elementSym, id) {
    return {
        atomId: id,
        type: ELEMENTS[elementSym].type,
        id: 0, // Will be set by Chemical
        charge: 0,
        x: Math.random()*10, y: Math.random()*10, z: Math.random()*10
    };
}

function createSoup(composition, idPrefix) {
    const chem = new Chemical(idPrefix);
    let nodes = [];
    let atomCount = 0;
    for (const [sym, count] of Object.entries(composition)) {
        for (let i = 0; i < count; i++) {
            const atom = createAtom(sym, atomCount++);
            atom.id = nodes.length;
            nodes.push(atom);
        }
    }
    chem.nodes = nodes;
    chem.initTopology();
    return chem;
}

function runSelfAssembly(chem, steps = 50) {
    const T = 298;
    let bonds = 0;
    
    // Naive n^2 simulation for self-assembly
    for (let s = 0; s < steps; s++) {
        let changed = false;
        const deg = chem._getDegrees();
        const nodes = chem.nodes;
        
        // Find best internal bond
        let best = null;
        let minE = 0;

        for (let i = 0; i < nodes.length; i++) {
            if (deg[i] >= Chemical.extractValence(nodes[i].type)) continue;
            for (let j = i + 1; j < nodes.length; j++) {
                if (deg[j] >= Chemical.extractValence(nodes[j].type)) continue;
                if (chem._hasBond(i, j)) continue;

                const E = Chemical.bondEnergy(nodes[i], nodes[j], 0); 
                // Wait, bondEnergy returns STABILITY (positive is good). 
                // internal function edgeEnergy returns ENERGY (negative is good/stable).
                // Let's look at `_findAllTransitions` logic in chemical.js.
                // It calls `edgeEnergy`. If E <= threshold, it reacts.
                
                // We need to access edgeEnergy logic. But it's not exported.
                // However, `_findAllTransitions` uses it.
                // Let's use `_findAllTransitions` on itself!
            }
        }
        
        // Actually, chemical.js has `generateRandom` which does self-assembly.
        // But we want to simulate it step by step or just force it.
        // Let's use `canReactWith` on itself? No, that's for two chemicals.
        // Let's use `_findAllTransitions` for internal bonds.
        
        const transitions = chem._findAllTransitions(null, T);
        const forms = transitions.filter(t => t.type === 'form');
        
        if (forms.length > 0) {
            // Sort by Energy (lowest/most negative is best)
            forms.sort((a, b) => a.E - b.E);
            const bestMove = forms[0];
            
            // Apply
            chem.addEdgeIncremental(bestMove.i, bestMove.j, 0);
            bonds++;
            changed = true;
        }
        
        if (!changed) break;
    }
    return bonds;
}

// --- Scenarios ---

const SCENARIOS = [
    { name: "Pure Carbon (C10)", comp: { "C": 10 } },
    { name: "Hydrocarbons (C5 H12)", comp: { "C": 5, "H": 12 } },
    { name: "Water (H20 O10)", comp: { "H": 20, "O": 10 } },
    { name: "Chaos (C5 H5 O5 X5)", comp: { "C": 5, "H": 5, "O": 5, "X": 5 } }
];

console.log("\n--- Simulation Start ---");

for (const scen of SCENARIOS) {
    console.log(`\nScenario: ${scen.name}`);
    const chem = createSoup(scen.comp, scen.name);
    
    // Run assembly
    const bonds = runSelfAssembly(chem);
    
    // Analyze
    const fragments = chem.splitIntoFragments();
    console.log(`  -> Formed ${bonds} bonds.`);
    console.log(`  -> Resulted in ${fragments.length} molecules.`);
    
    // Print largest fragments
    fragments.sort((a, b) => b.nodes.length - a.nodes.length);
    
    for (let i = 0; i < Math.min(3, fragments.length); i++) {
        const frag = fragments[i];
        const notation = frag.generateRationalNotation(1); // Lod 1 = motifs
        const formula = frag.generateRationalNotation(0);
        console.log(`    Frag ${i+1} (${frag.nodes.length} atoms): ${formula} | ${notation}`);
        
        // Graph Stats
        const props = frag.deriveMolecularProperties();
        console.log(`      Density: ${props.energyDensity.toFixed(2)}, Stability: ${props.stability.toFixed(2)}, Branching: ${props.branchRatio.toFixed(2)}`);
    }
}