// =====================================================================
// ChemVM: Chemical Virtual Machine
// Executes genotype to synthesize and manipulate chemicals in a cell.
// Context structure: Map<id, { chemical: Chemical, amount: number }>
// =====================================================================

import { Chemical } from './chemical.js';

export const Opcodes = {
  SELECT: 0b000,      // 0: Select chemical by property
  BOND: 0b001,        // 1: Bond C + T
  BREAK: 0b010,       // 2: Break bonds in C
  SYNTHESIZE: 0b011,  // 3: Create new chemical
  CLONE: 0b100,       // 4: Clone C → T
  CONSUME: 0b101,     // 5: Reduce amount of C
  TRANSFER: 0b110,    // 6: Transfer amount C → T
};

const PROPERTY_MAP = [
  'reactivity', 'polarity', 'pHAnalogue', 'size',
  'stability', 'signalStrength', 'viscosity',
  'permeability', 'diffusibility', 'bindingCapacity'
];

let chemicalIdCounter = 0;

export class ChemVM {
  constructor(chemicalContext) {
    this.context = chemicalContext; // Map<id, {chemical, amount}>
    
    this.reg = {
      C: null,  // Current chemical ID
      T: null,  // Target chemical ID
      P: 0,     // Program counter
      F: 0,     // Flag
      S: 0,     // Success count
      A: 0      // Attempt count
    };
    
    this.gene = null;
    this.geneLength = 0;
  }
  
  loadGene(geneSequence) {
    this.gene = Array.isArray(geneSequence) ? geneSequence : [];
    this.geneLength = this.gene.length;
    this.reg.P = 0;
    this.reg.S = 0;
    this.reg.A = 0;
  }
  
  run(maxSteps = 100) {
    let steps = 0;
    
    while (steps < maxSteps && this.reg.P < this.geneLength) {
      const opcode = this.gene[this.reg.P];
      this.reg.P++;
      this.execute(opcode);
      steps++;
    }
    
    return {
      successes: this.reg.S,
      attempts: this.reg.A
    };
  }
  
  execute(opcode) {
    this.reg.A++;
    let success = false;
    
    switch (opcode) {
      case Opcodes.SELECT:
        success = this.opSelect();
        break;
      case Opcodes.BOND:
        success = this.opBond();
        break;
      case Opcodes.BREAK:
        success = this.opBreak();
        break;
      case Opcodes.SYNTHESIZE:
        success = this.opSynthesize();
        break;
      case Opcodes.CLONE:
        success = this.opClone();
        break;
      case Opcodes.CONSUME:
        success = this.opConsume();
        break;
      case Opcodes.TRANSFER:
        success = this.opTransfer();
        break;
      default:
        // Invalid opcode
        break;
    }
    
    if (success) {
      this.reg.S++;
      this.reg.F = 1;
    } else {
      this.reg.F = 0;
    }
  }
  
  // === HELPERS ===
  
  _getEntry(id) {
    // Returns {chemical, amount} or null
    return this.context.get(id) || null;
  }
  
  _getChemical(id) {
    // Returns Chemical instance or null
    const entry = this._getEntry(id);
    return entry ? entry.chemical : null;
  }
  
  _setEntry(id, chemical, amount) {
    this.context.set(id, { chemical, amount });
  }
  
  _deleteEntry(id) {
    this.context.delete(id);
  }
  
  _findByProperty(propertyName, comparison, targetValue, excludeId = null) {
    // comparison: 0 = less than, 1 = greater than
    let bestId = null;
    let bestValue = comparison === 0 ? Infinity : -Infinity;
    
    for (const [id, entry] of this.context.entries()) {
      if (id === excludeId || entry.amount <= 0) continue;
      
      const props = entry.chemical.deriveMolecularProperties();
      const value = props[propertyName];
      
      if (value === undefined) continue;
      
      const matches = comparison === 0 
        ? value < targetValue && value < bestValue
        : value > targetValue && value > bestValue;
      
      if (matches) {
        bestValue = value;
        bestId = id;
      }
    }
    
    return bestId;
  }
  
  // === OPCODES ===
  
  opSelect() {
    // Operands: propertyIndex, comparisonType, targetValueRaw, registerIndex
    const propertyIndex = this.gene[this.reg.P++];
    const comparisonType = this.gene[this.reg.P++];
    const targetValueRaw = this.gene[this.reg.P++];
    const registerIndex = this.gene[this.reg.P++];
    
    if (propertyIndex === undefined || comparisonType === undefined || 
        targetValueRaw === undefined || registerIndex === undefined) {
      return false;
    }
    
    const propertyName = PROPERTY_MAP[propertyIndex % PROPERTY_MAP.length];
    const targetValue = targetValueRaw / 255; // Scale 0-255 → 0-1
    const comparison = comparisonType % 2; // 0 = <, 1 = >
    
    // Exclude currently selected to avoid self-selection
    const excludeId = registerIndex === 0 ? null : this.reg.C;
    const foundId = this._findByProperty(propertyName, comparison, targetValue, excludeId);
    
    if (foundId) {
      if (registerIndex === 0) {
        this.reg.C = foundId;
      } else {
        this.reg.T = foundId;
      }
      return true;
    }
    
    return false;
  }
  
  opBond() {
    if (!this.reg.C || !this.reg.T || this.reg.C === this.reg.T) return false;
    
    const entryA = this._getEntry(this.reg.C);
    const entryB = this._getEntry(this.reg.T);
    
    if (!entryA || !entryB || entryA.amount <= 0 || entryB.amount <= 0) return false;
    
    const chemA = entryA.chemical;
    const chemB = entryB.chemical;
    
    // Attempt to bond (merge molecules)
    const propsA = chemA.deriveMolecularProperties();
    const propsB = chemB.deriveMolecularProperties();
    
    const bindingProb = (propsA.bindingCapacity + propsB.bindingCapacity) / 2;
    const reactivityBonus = (propsA.reactivity + propsB.reactivity) * 0.2;
    
    if (Math.random() < (bindingProb + reactivityBonus)) {
      // Merge: concatenate nodes/edges
      const offset = chemA.nodes.length;
      const mergedChem = new Chemical(`merged_${chemicalIdCounter++}`);
      
      mergedChem.nodes = [...chemA.nodes, ...chemB.nodes];
      mergedChem.edges = [
        ...chemA.edges,
        ...chemB.edges.map(([a, b, t]) => [a + offset, b + offset, t])
      ];
      
      // Add random bond between molecules
      if (chemA.nodes.length > 0 && chemB.nodes.length > 0) {
        const nodeA = Math.floor(Math.random() * chemA.nodes.length);
        const nodeB = offset + Math.floor(Math.random() * chemB.nodes.length);
        mergedChem.edges.push([nodeA, nodeB, 1]);
      }
      
      mergedChem.initTopology();
      
      // Consume reactants
      const minAmount = Math.min(entryA.amount, entryB.amount);
      entryA.amount -= minAmount;
      entryB.amount -= minAmount;
      
      if (entryA.amount <= 0) this._deleteEntry(this.reg.C);
      if (entryB.amount <= 0) this._deleteEntry(this.reg.T);
      
      // Add product
      this._setEntry(mergedChem.id, mergedChem, minAmount);
      this.reg.C = mergedChem.id;
      this.reg.T = null;
      
      return true;
    }
    
    return false;
  }
  
  opBreak() {
    if (!this.reg.C) return false;
    
    const entry = this._getEntry(this.reg.C);
    if (!entry || entry.amount <= 0) return false;
    
    const chem = entry.chemical;
    if (chem.edges.length === 0) return false;
    
    // Remove random edge
    const edgeIdx = Math.floor(Math.random() * chem.edges.length);
    chem.edges.splice(edgeIdx, 1);
    chem.initTopology();
    
    return true;
  }
  
  opSynthesize() {
    const sizeRaw = this.gene[this.reg.P++];
    if (sizeRaw === undefined) return false;
    
    const size = Math.max(1, Math.min(10, sizeRaw % 11)); // 1-10 atoms
    const newChem = new Chemical(`synth_${chemicalIdCounter++}`);
    newChem.generateRandom(size);
    
    const amount = 1 + Math.random();
    this._setEntry(newChem.id, newChem, amount);
    this.reg.C = newChem.id;
    
    return true;
  }
  
  opClone() {
    if (!this.reg.C) return false;
    
    const entry = this._getEntry(this.reg.C);
    if (!entry || entry.amount <= 0) return false;
    
    const chem = entry.chemical;
    const clonedChem = new Chemical(`clone_${chemicalIdCounter++}`);
    
    clonedChem.nodes = [...chem.nodes];
    clonedChem.edges = chem.edges.map(e => [...e]);
    clonedChem.initTopology();
    
    const cloneAmount = Math.min(entry.amount, 1);
    entry.amount -= cloneAmount;
    
    if (entry.amount <= 0) this._deleteEntry(this.reg.C);
    
    this._setEntry(clonedChem.id, clonedChem, cloneAmount);
    this.reg.T = clonedChem.id;
    
    return true;
  }
  
  opConsume() {
    if (!this.reg.C) return false;
    
    const entry = this._getEntry(this.reg.C);
    if (!entry || entry.amount <= 0) return false;
    
    const consumeAmount = Math.min(0.5, entry.amount);
    entry.amount -= consumeAmount;
    
    if (entry.amount <= 0) {
      this._deleteEntry(this.reg.C);
      this.reg.C = null;
    }
    
    return true;
  }
  
  opTransfer() {
    if (!this.reg.C || !this.reg.T || this.reg.C === this.reg.T) return false;
    
    const entryC = this._getEntry(this.reg.C);
    const entryT = this._getEntry(this.reg.T);
    
    if (!entryC || entryC.amount <= 0) return false;
    if (!entryT) return false;
    
    const transferAmount = Math.min(0.5, entryC.amount);
    entryC.amount -= transferAmount;
    entryT.amount += transferAmount;
    
    if (entryC.amount <= 0) {
      this._deleteEntry(this.reg.C);
      this.reg.C = null;
    }
    
    return true;
  }
}

