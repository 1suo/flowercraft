import { GeneVM } from "./genevm.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";

const MAX_CHEMICALS_BASE = 8; // Maximum chemicals per cell

export class Cell {
  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex,
    generation = 0,
  ) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;
    this.generation = generation;

    this.chemicalContext = new Map();
    // Initialize with a few basic chemicals (Universal Substrate)
    this._initializeSubstrate();

    this.metrics = {
      age: 0,
      mass: 0,
    };
    
    this.history = [];

    this.environment = environment || {
      light: Math.random() + 0.5,
      temperature: Math.random() * 30 + 10,
    };
    this.position = position;

    this.modifyGraph = modifyGraph;
    this.descriptor = 0n;
    this.vm = new GeneVM(this);
    
    // Neighbor cache
    this._neighborCache = null;
    this._neighborCacheValid = false;
    
    this.updateDescriptor();
    
    // Record Birth Snapshot (T0)
    this.recordHistorySnapshot();
  }

  _initializeSubstrate() {
    // 3-5 fundamental chemicals always present
    // ALPHA (Structural), BETA (Energy), GAMMA (Signal)
    const alpha = Chemical.fromNotation("Aa.Aa"); // Simple dimer
    const beta = Chemical.fromNotation("Bb.Bb"); 
    const gamma = Chemical.fromNotation("Cc.Cc");
    
    [alpha, beta, gamma].forEach((chem, i) => {
      const reg = ChemicalRegistry.register(chem);
      this.chemicalContext.set(reg.id, {
        chemical: reg,
        amount: Math.floor(10 + Math.random() * 10), // Integer substrate
      });
    });
  }

  updateDescriptor() {
    let totalAmount = 0;
    let wStiffness = 0, wFluidity = 0, wEnergy = 0, wSignal = 0;
    let wReactivity = 0, wPermeability = 0, wStability = 0;

    // First pass: cleanup and sum
    for (const [id, item] of this.chemicalContext.entries()) {
      if (item.amount <= 0) {
        this.chemicalContext.delete(id);
        continue;
      }
      
      const d = item.chemical.getDescriptor();
      const w = item.amount;
      totalAmount += w;
      
      wStiffness    += (Number((d >> 8n)  & 0xFFn) / 255) * w;
      wFluidity     += (Number((d >> 16n) & 0xFFn) / 255) * w;
      wEnergy       += (Number((d >> 24n) & 0xFFn) / 255) * w;
      wSignal       += (Number((d >> 32n) & 0xFFn) / 255) * w;
      wReactivity   += (Number((d >> 40n) & 0xFFn) / 255) * w;
      wPermeability += (Number((d >> 48n) & 0xFFn) / 255) * w;
      wStability    += (Number((d >> 56n) & 0xFFn) / 255) * w;
    }

    // Mass is purely derived from chemicals now. 
    this.metrics.mass = totalAmount;

    if (totalAmount === 0) totalAmount = 1; // For normalization below

    // BYTE SPEC: 0:Stiffness, 1:Fluidity, 2:Reactivity, 3:Energy, 4:Signal, 5:Permeability, 6:Visual, 7:Mass
    let d = BigInt(Math.round(Math.min(255, wStiffness / totalAmount * 255))); // Byte 0
    d |= BigInt(Math.round(Math.min(255, wFluidity / totalAmount * 255))) << 8n; // Byte 1
    d |= BigInt(Math.round(Math.min(255, wReactivity / totalAmount * 255))) << 16n; // Byte 2
    d |= BigInt(Math.round(Math.min(255, wEnergy / totalAmount * 255))) << 24n; // Byte 3
    d |= BigInt(Math.round(Math.min(255, wSignal / totalAmount * 255))) << 32n; // Byte 4
    d |= BigInt(Math.round(Math.min(255, wPermeability / totalAmount * 255))) << 40n; // Byte 5
    d |= BigInt(Math.round(Math.min(255, wStability / totalAmount * 255))) << 48n; // Byte 6: Visual (using Stability)
    d |= BigInt(Math.round(Math.min(255, this.metrics.mass * 10))) << 56n; // Byte 7: Mass

    this.descriptor = d;
  }

  getDescriptorByte(index) {
    // Use tick cache if available (optimization)
    if (this._tickDescriptorCache) {
      return this._tickDescriptorCache[index];
    }
    return Number((this.descriptor >> BigInt(index * 8)) & 0xFFn);
  }

  getColor() {
    const metabolic = [
      this.getDescriptorByte(2) / 255, // R: Reactivity
      this.getDescriptorByte(3) / 255, // G: Energy
      this.getDescriptorByte(4) / 255  // B: Signal
    ];
    const structural = [
      this.getDescriptorByte(2) / 255, // R: Stiffness
      this.getDescriptorByte(5) / 255, // G: Permeability
      this.getDescriptorByte(4) / 255  // B: Fluidity
      // this.getDescriptorByte(0) / 255, // R: Stiffness
      // this.getDescriptorByte(5) / 255, // G: Permeability
      // this.getDescriptorByte(1) / 255  // B: Fluidity
    ];
    const stability = this.getDescriptorByte(6) / 255;
    const alpha = 0.6 + stability * 0.4;
    // const alpha = 1.0;

    return { metabolic, structural, stability, alpha };
  }

  tick() {
    this.metrics.age++;
    
    // Cache descriptor bytes for this tick (optimization)
    this._tickDescriptorCache = [
      this.getDescriptorByte(0), // stiffness
      this.getDescriptorByte(1), // fluidity
      this.getDescriptorByte(2), // reactivity
      this.getDescriptorByte(3), // energy
      this.getDescriptorByte(4), // signal
      this.getDescriptorByte(5), // permeability
      this.getDescriptorByte(6), // visual
      this.getDescriptorByte(7), // mass
    ];

    // 1. ABSORPTION: Gated by Permeability (Byte 5)
    // Handled by Flower.grow Phase 1 usually, but let's ensure it's gated.

    // 2. SIGNALING: Handshake-based (Handled by Flower/Cell.signal)

    // 3. EXECUTION: GeneVM
    const gene = this.genotype.genes[this.activeGeneIndex % this.genotype.genes.length];
    if (gene) {
      this.vm.run(gene);
    }

    // 4. REACT: Deterministic background reactions
    const reactivity = this._tickDescriptorCache[2] / 255;
    if (reactivity > 0.1) {
      this.reactInternal();
    }

    // 5. UPDATE: Descriptor
    this.updateDescriptor();
    
    // 6. RECORD HISTORY: Every tick for full timeline resolution
    this.recordHistorySnapshot();
    
    // Clear tick cache
    this._tickDescriptorCache = null;
  }
  
  recordHistorySnapshot() {
    // Keep only last 100 snapshots to prevent memory issues
    if (this.history.length >= 100) {
      this.history.shift();
    }
    
    // Snapshot chemical context (serializable list)
    // Only snapshot chemicals that actually exist
    const chemSnapshot = Array.from(this.chemicalContext.entries())
      .filter(([id, item]) => item.amount > 0)
      .map(([id, item]) => ({
        id,
        notation: item.chemical.generateRationalNotation(0),
        amount: item.amount,
        descriptor: item.chemical.getDescriptor().toString(16)
      }));
    
    this.history.push({
      tick: this.metrics.age,
      generation: this.generation,
      activeGeneIndex: this.activeGeneIndex,
      descriptor: this.descriptor.toString(16),
      metrics: { ...this.metrics },
      position: { ...this.position },
      environment: { ...this.environment },
      chemicalCount: chemSnapshot.length,
      chemSnapshot,
    });
  }

  reactInternal() {
    if (this.chemicalContext.size < 2) return;

    // Find two most abundant chemicals without full sort (optimization)
    let max1 = null, max1Id = null;
    let max2 = null, max2Id = null;
    
    for (const [id, item] of this.chemicalContext.entries()) {
      if (!max1 || item.amount > max1.amount) {
        max2 = max1;
        max2Id = max1Id;
        max1 = item;
        max1Id = id;
      } else if (!max2 || item.amount > max2.amount) {
        max2 = item;
        max2Id = id;
      }
    }
    
    if (!max1 || !max2) return;

    const res = max1.chemical.reactWith(max2.chemical, { temperature: this.environment.temperature });
    
    if (res.bondsFormed > 0 || res.bondsBroken > 0) {
      // Apply results
      this.chemicalContext.delete(max1Id);
      this.chemicalContext.delete(max2Id);
      
      for (const prod of res.products) {
        const reg = ChemicalRegistry.register(prod);
        const existing = this.chemicalContext.get(reg.id);
        if (existing) existing.amount += 1;
        else this.chemicalContext.set(reg.id, { chemical: reg, amount: 1 });
      }
    }
  }

  executeChemistryAction(action) {
    // TODO: Implement Bond/Break/Synth based on GeneVM request
    const sorted = Array.from(this.chemicalContext.entries())
      .sort((a, b) => b[1].amount - a[1].amount);
    if (sorted.length === 0) return;

    if (action === "bond" && sorted.length >= 2) {
       this.reactInternal();
    } else if (action === "break") {
       const item = sorted[0][1];
       if (item.chemical.edges.length > 0) {
         const res = item.chemical.reactWith(null, { temperature: 1000 }); // High temp to force break
         if (res.bondsBroken > 0) {
            this.chemicalContext.delete(sorted[0][0]);
            for (const prod of res.products) {
              const reg = ChemicalRegistry.register(prod);
              const existing = this.chemicalContext.get(reg.id);
              if (existing) existing.amount += item.amount / res.products.length;
              else this.chemicalContext.set(reg.id, { chemical: reg, amount: item.amount / res.products.length });
            }
         }
       }
    }
  }

  absorbChemicals(externalChemicals, rate) {
    if (!externalChemicals) return;
    const permeability = this.getDescriptorByte(5) / 255;
    if (permeability < 0.01) return;

    // Calculate capacity from mass descriptor (8-32 range)
    const mass = this.getDescriptorByte(7);
    const capacity = Math.floor(8 + (mass / 255) * 24);

    for (const [id, externalItem] of externalChemicals.entries()) {
      if (externalItem.amount <= 0) continue;
      
      const amountToAbsorb = Math.floor(externalItem.amount * permeability * rate);

      if (amountToAbsorb > 0) {
        const existingItem = this.chemicalContext.get(id);
        if (existingItem) {
          // Already have this chemical, just add amount
          existingItem.amount += amountToAbsorb;
          externalItem.amount -= amountToAbsorb;
        } else {
          // New chemical - check capacity
          if (this.chemicalContext.size >= capacity) {
            // At capacity - find lowest amount to potentially evict
            let minAmount = Infinity;
            let minId = null;
            for (const [cid, item] of this.chemicalContext.entries()) {
              if (item.amount < minAmount) {
                minAmount = item.amount;
                minId = cid;
              }
            }
            
            // Only replace if new chemical is more abundant
            if (amountToAbsorb > minAmount && minId) {
              this.chemicalContext.delete(minId);
            } else {
              continue; // Skip this chemical, at capacity
            }
          }
          
          // Add new chemical
          const registered = ChemicalRegistry.register(externalItem.chemical);
          this.chemicalContext.set(id, {
            chemical: registered,
            amount: amountToAbsorb,
          });
          externalItem.amount -= amountToAbsorb;
        }
      }
    }
  }

  signalNeighbors(neighbors) {
    if (!neighbors || neighbors.length === 0) return;
    const signalStrength = this.getDescriptorByte(4) / 255;
    if (signalStrength < 0.1) return;

    for (const [id, item] of this.chemicalContext.entries()) {
      if (item.amount <= 0) continue;

      const amountToTransfer = Math.floor(item.amount * signalStrength * 0.1);
      if (amountToTransfer > 0) {
        const perNeighbor = Math.floor(amountToTransfer / neighbors.length);
        if (perNeighbor > 0) {
          let totalTransferred = 0;
          for (const neighbor of neighbors) {
            const receptivity = neighbor.getDescriptorByte(5) / 255;
            const actualAmount = Math.floor(perNeighbor * receptivity);
            if (actualAmount > 0) {
              totalTransferred += actualAmount;
              const transferMap = new Map([[id, { chemical: item.chemical, amount: actualAmount }]]);
              neighbor.absorbChemicals(transferMap, 1.0);
            }
          }
          item.amount -= totalTransferred; // Matter conservation
        }
      }
    }
  }

  divide(newId) {
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      this.environment,
      this.modifyGraph,
      this.activeGeneIndex,
      this.generation + 1, // Increment generation
    );

    daughter.chemicalContext = new Map();
    for (const [id, item] of this.chemicalContext.entries()) {
      const half = Math.floor(item.amount / 2);
      const remainder = item.amount - half; // Matter conservation
      item.amount = remainder;
      const reg = ChemicalRegistry.register(item.chemical);
      daughter.chemicalContext.set(reg.id, { chemical: reg, amount: half });
    }

    daughter.updateDescriptor();
    this.updateDescriptor();
    
    // Invalidate neighbor caches after division
    daughter._neighborCacheValid = false;
    this._neighborCacheValid = false;

    return daughter;
  }
  
  invalidateNeighborCache() {
    this._neighborCacheValid = false;
  }

  update() {
    this.tick();
  }

  getPhysicalBody() {
    return {
      mass: this.metrics.mass,
      stiffness: this.getDescriptorByte(0) / 255,
      radius: 0.1 + (this.metrics.mass * 0.05),
    };
  }
  
  toJSON() {
    return {
      id: this.id,
      generation: this.generation,
      activeGeneIndex: this.activeGeneIndex,
      descriptor: this.descriptor.toString(16),
      metrics: { ...this.metrics },
      color: this.getColor(),
      history: [...this.history],
      chemicalContext: Array.from(this.chemicalContext.entries()).map(([id, item]) => [
        id,
        {
          notation: item.chemical.generateRationalNotation(0),
          amount: item.amount,
          descriptor: item.chemical.getDescriptor().toString(16)
        }
      ])
    };
  }
}