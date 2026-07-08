import { GeneVM } from "./genevm.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";
import { orderedMapEntries, structuralKeyOf } from "./determinism.js";

const MAX_CHEMICALS_BASE = 8; // Visual saturation reference.
const CHEMICAL_CAPACITY = 16;
const TRANSFER_CHEMICAL_LIMIT = 4;
const CONTEXT_BYTE_COUNT = 16;

function clampByte(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeByte(value, low, high) {
  return clamp01((value - low) / (high - low));
}

function smoothRise(value, low, high) {
  const t = normalizeByte(value, low, high);
  return t * t * (3 - 2 * t);
}

function softBand(value, center, radius) {
  return clamp01(1 - Math.abs(value - center) / radius);
}

function colorChannel(value) {
  return clamp01(0.08 + value * 0.84);
}

function descriptorByte(descriptor, index) {
  return Number((descriptor >> BigInt(index * 8)) & 0xFFn);
}

export class Cell {
  static CHEMICAL_CAPACITY = CHEMICAL_CAPACITY;

  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex,
    generation = 0,
    readTopology = null,
  ) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;
    this.expressionCursor = 0;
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
      light: 1.0,
      temperature: 25,
    };
    this.position = position;

    this.graphWriter = modifyGraph;
    this.modifyGraph = this.requestGraphChange.bind(this);
    this.readTopology = readTopology;
    this.descriptor = 0n;
    this.vm = new GeneVM(this);
    this.lastExpressionGeneIndex = null;
    this.lastExecution = null;
    this.synthesisSerial = 0;
    this.pollenAccumulator = 0;
    this.seedAccumulator = 0;
    this.lastSeedAge = -Infinity;
    
    // Neighbor cache
    this._neighborCache = null;
    this._neighborCacheValid = false;
    
    this.updateDescriptor();
    
    this.recordHistorySnapshot();
  }

  _initializeSubstrate() {
    // Cells start empty and must absorb chemicals from the environment or neighbors
  }

  updateDescriptor() {
    let totalAmount = 0;
    // Nomenclature Mappings:
    // wStiffness (Byte 1, inverted for Fluidity)
    // wReactivity (Byte 5)
    // wStability (Byte 7, Anti-Reactivity)
    let wStiffness = 0, wFluidity = 0, wEnergy = 0, wTransfer = 0;
    let wReactivity = 0, wStability = 0;

    // Strict cleanup and weighted sum
    for (const [id, item] of this.chemicalContext.entries()) {
      if (item.amount < 0.01) {
        this.chemicalContext.delete(id);
        continue;
      }
      
      const d = item.chemical.getDescriptor();
      const w = item.amount;
      totalAmount += w;
      
      wStiffness    += (Number((d >> 8n)  & 0xFFn)) * w;
      wFluidity     += (Number((d >> 16n) & 0xFFn)) * w; // This is 1-Stiffness from Chemical
      wEnergy       += (Number((d >> 24n) & 0xFFn)) * w;
      wTransfer     += (Number((d >> 32n) & 0xFFn)) * w;
      wReactivity   += (Number((d >> 40n) & 0xFFn)) * w;
      wStability    += (Number((d >> 56n) & 0xFFn)) * w; // This is 1-Reactivity from Chemical
    }

    this.metrics.mass = totalAmount;

    // Byte 7: Mass (Clamped to 255 for descriptor, physics uses raw mass)
    let d = BigInt(Math.floor(Math.min(255, totalAmount))) << 56n;

    if (totalAmount > 0) {
      // 1. Structural Peak (Stiffness): 
      // Bias towards the stiffest components (e.g. 1 unit of bone makes a soup much stiffer than just its average).
      const stiffnessPeak = Math.pow(wStiffness / totalAmount, 1.2); 
      
      const avgFluidity   = wFluidity / totalAmount; 
      const avgReactivity = wReactivity / totalAmount; 
      
      // 2. Energy Pool: concentration first, with mass as a saturating reserve.
      const avgEnergy = wEnergy / totalAmount;
      const reserve = 1 - Math.exp(-totalAmount / 500);
      const energyPool = avgEnergy * reserve;
      
      const avgTransfer  = wTransfer / totalAmount;
      const avgStability = wStability / totalAmount; 

      // Emergent permeability: fluid membranes are more permeable, stable ones less so.
      const permeabilityRaw = (avgFluidity / 255) * (1.5 - avgStability / 255);
      const permeability = Math.max(0, Math.min(1, permeabilityRaw)) * 255;

      d |= BigInt(clampByte(stiffnessPeak));      // Byte 0: Cell Stiffness
      d |= BigInt(clampByte(avgFluidity)) << 8n;  // Byte 1: Cell Fluidity
      d |= BigInt(clampByte(avgReactivity)) << 16n; // Byte 2: Cell Reactivity
      d |= BigInt(clampByte(energyPool)) << 24n;  // Byte 3: Cell Energy
      d |= BigInt(clampByte(avgTransfer)) << 32n; // Byte 4: Transfer
      d |= BigInt(clampByte(permeability)) << 40n; // Byte 5: Cell Permeability
      d |= BigInt(clampByte(avgStability)) << 48n; // Byte 6: Cell Stability
    } else {
      // Default state for empty "ghost" cells:
      // High permeability (ready to absorb), low stability, zero stiffness.
      d |= 255n << 40n; // Byte 5: Permeability = 255
    }

    this.descriptor = d;
  }

  getDescriptorByte(index) {
    if (this._tickDescriptorCache) {
      return this._tickDescriptorCache[index];
    }
    return Number((this.descriptor >> BigInt(index * 8)) & 0xFFn);
  }

  getContextByteCount() {
    return CONTEXT_BYTE_COUNT;
  }

  getContextByte(index) {
    const normalized = Math.floor(Math.abs(index)) % CONTEXT_BYTE_COUNT;
    if (normalized < 8) return this.getDescriptorByte(normalized);
    return this.getTopologyByte(normalized - 8);
  }

  getTopologyByte(index) {
    const bytes = this.readTopology?.(this.id) || [];
    return clampByte(bytes[index] || 0);
  }

  getColor() {
    const stiffness = normalizeByte(this.getDescriptorByte(0), 90, 215);
    const fluidity = normalizeByte(this.getDescriptorByte(1), 160, 215);
    const reactivity = normalizeByte(this.getDescriptorByte(2), 45, 95);
    const energy = normalizeByte(this.getDescriptorByte(3), 0, 90);
    const signal = normalizeByte(this.getDescriptorByte(4), 150, 220);
    const permeability = normalizeByte(this.getDescriptorByte(5), 115, 175);
    const stability = normalizeByte(this.getDescriptorByte(6), 165, 210);
    const opticalMass = Math.max(this.metrics.mass || 0, this.getDescriptorByte(7));
    const chemicalSaturation = clamp01(this.chemicalContext.size / MAX_CHEMICALS_BASE);
    const maturity = clamp01(1 - Math.exp(-(this.metrics.age || 0) / 10));
    const transport = clamp01(permeability * 0.65 + fluidity * 0.35);
    const activity = clamp01(reactivity * 0.84 + energy * 0.16);
    const field = clamp01(signal * 0.86 + energy * 0.14);
    const porosity = clamp01(transport * 0.62 + fluidity * 0.18 + permeability * 0.20);

    const metabolic = [
      colorChannel(activity),
      colorChannel(field),
      colorChannel(transport),
    ];
    const opticalDensity = clamp01(1 - Math.exp(-opticalMass / 18));
    const structure = clamp01(stiffness * 0.42 + stability * 0.36 + opticalDensity * 0.22);
    const structural = [
      colorChannel(structure * 0.82 + stiffness * 0.18),
      colorChannel(stability * 0.48 + signal * 0.24 + opticalDensity * 0.18 + energy * 0.10),
      colorChannel(porosity * (1 - structure * 0.32) + fluidity * 0.12),
    ];
    const materialOpacity = 0.72 + stiffness * 0.32 + stability * 0.28 + energy * 0.12 + chemicalSaturation * 0.18;
    const maturityFactor = 0.42 + maturity * 0.58;
    const poreScale = 1 + porosity * 1.15;
    const opticalDepth = (opticalMass / 5) * materialOpacity * maturityFactor / poreScale;
    const alpha = clamp01(1 - Math.exp(-opticalDepth));

    return {
      metabolic,
      structural,
      stability: this.getDescriptorByte(6) / 255,
      alpha,
      bloom: this.getPhaseProjection(),
    };
  }

  getPhaseProjection() {
    const stiffness = this.getDescriptorByte(0) / 255;
    const fluidity = this.getDescriptorByte(1) / 255;
    const reactivity = this.getDescriptorByte(2) / 255;
    const energy = this.getDescriptorByte(3) / 255;
    const signal = this.getDescriptorByte(4) / 255;
    const permeability = this.getDescriptorByte(5) / 255;
    const stability = this.getDescriptorByte(6) / 255;
    const descriptorMass = this.getDescriptorByte(7);
    const material = clamp01(1 - Math.exp(-Math.max(this.metrics.mass || 0, descriptorMass) / 95));
    const maturity = clamp01(1 - Math.exp(-(this.metrics.age || 0) / 24));
    const openRatio = this.getTopologyByte(5) / 255;
    const closedRatio = this.getTopologyByte(6) / 255;
    const boundary = clamp01(openRatio * 0.72 + (1 - closedRatio) * 0.28);
    const actionDrive = clamp01(
      (this.lastExecution?.externalActions || 0) * 0.7
      + (this.lastExecution?.contextReads || 0) * 0.06
    );
    const carrierBalance = softBand(reactivity, 0.38, 0.38);
    const signalField = smoothRise(signal * 255, 135, 220);
    const energyField = smoothRise(energy * 255, 6, 90);
    const stableField = smoothRise(stability * 255, 155, 225);
    const transport = clamp01(permeability * 0.62 + fluidity * 0.28 + (1 - stiffness) * 0.10);

    const bloomStrength = clamp01(
      signalField
      * (0.36 + stableField * 0.64)
      * (0.34 + transport * 0.66)
      * (0.28 + material * 0.72)
      * (0.28 + maturity * 0.72)
      * (0.30 + boundary * 0.70)
    );
    const reproductivePotential = clamp01(
      bloomStrength
      * (0.35 + actionDrive * 0.65)
      * (0.35 + energyField * 0.35 + carrierBalance * 0.30)
      * (0.55 + stableField * 0.45)
    );
    const emissionPotential = clamp01(
      bloomStrength
      * (0.30 + permeability * 0.70)
      * (0.35 + openRatio * 0.65)
      * (0.40 + carrierBalance * 0.60)
    );
    const receptivity = clamp01(
      (0.30 + permeability * 0.70)
      * (0.35 + signalField * 0.45 + energyField * 0.20)
      * (1 - stableField * 0.45)
      * (0.45 + material * 0.55)
    );

    return {
      bloomStrength,
      reproductivePotential,
      emissionPotential,
      receptivity,
      color: [
        colorChannel(reproductivePotential * 0.55 + carrierBalance * 0.35 + energyField * 0.10),
        colorChannel(signalField * 0.62 + stableField * 0.25 + energyField * 0.13),
        colorChannel(transport * 0.48 + (1 - stiffness) * 0.34 + permeability * 0.18),
      ],
    };
  }

  getPollenChemicalAffinity(chemical) {
    if (!chemical?.getDescriptor) return 0;
    const descriptor = chemical.getDescriptor();
    const size = descriptorByte(descriptor, 0);
    const stiffness = descriptorByte(descriptor, 1) / 255;
    const fluidity = descriptorByte(descriptor, 2) / 255;
    const signal = descriptorByte(descriptor, 4) / 255;
    const reactivity = descriptorByte(descriptor, 5) / 255;
    const penetrability = descriptorByte(descriptor, 6) / 255;
    const stability = descriptorByte(descriptor, 7) / 255;

    const smallEnough = clamp01(1 - normalizeByte(size, 8, 52));
    const volatility = clamp01(fluidity * (1 - stiffness) * (0.35 + penetrability * 0.65));
    const carrier = clamp01(signal * (0.40 + stability * 0.60));
    const reactiveWindow = softBand(reactivity, 0.34, 0.42);

    return clamp01(volatility * carrier * reactiveWindow * (0.35 + smallEnough * 0.65));
  }

  getPollenCandidate() {
    let best = null;
    for (const [id, item] of orderedMapEntries(this.chemicalContext, ([key, entry]) => `${structuralKeyOf(entry.chemical)}:${key}`)) {
      if (!item?.chemical || item.amount < 1) continue;
      const affinity = this.getPollenChemicalAffinity(item.chemical);
      const reserve = clamp01(item.amount / 24);
      const score = affinity * reserve;
      if (!best || score > best.score || (score === best.score && structuralKeyOf(item.chemical) < structuralKeyOf(best.item.chemical))) {
        best = { id, item, affinity, score };
      }
    }
    return best && best.score > 0 ? best : null;
  }

  getGrowthPotential() {
    const mass = this.getDescriptorByte(7) / 255;
    const energy = this.getDescriptorByte(3) / 255;
    const permeability = this.getDescriptorByte(5) / 255;
    const reactivity = this.getDescriptorByte(2) / 255;
    const stability = this.getDescriptorByte(6) / 255;
    const openRatio = this.getTopologyByte(5) / 255;
    const materiality = 1 - Math.exp(-mass * 6);
    return clamp01(materiality * 0.46 + energy * 0.16 + permeability * 0.13 + reactivity * 0.12 + stability * 0.05 + openRatio * 0.08);
  }

  getTopologyActionCost(action = "") {
    const neighbors = this.getTopologyByte(0) / 24;
    const openRatio = this.getTopologyByte(5) / 255;
    const closedRatio = this.getTopologyByte(6) / 255;
    const overboundPairs = this.getTopologyByte(3) / 64;

    if (String(action).startsWith("R3")) {
      const bytes = String(action).replace(/^R3A?/, "").split("").map((char) => {
        const parsed = parseInt(char || "0", 36);
        return Number.isFinite(parsed) ? parsed : 0;
      });
      const allocCost = 0.08 * (1 + ((bytes[3] || 0) % 2));
      const constructCost = 0.04 * (3 + ((bytes[4] || 0) % 4));
      const incidenceCost = ((bytes[5] || 0) % 4) >= 2 ? 0.12 : 0.06;
      const materializeCost = Math.min(0.16, 0.025 * (1 + ((bytes[7] || 0) % 6)));
      return clamp01(0.14 + allocCost + constructCost + incidenceCost + materializeCost
        + Math.min(0.20, neighbors * 0.018 + closedRatio * 0.04 + overboundPairs * 0.08));
    }

    if (String(action).startsWith("R2")) {
      const atoms = String(action).slice(2).match(/[A-Z][0-9a-z]?/g) || [];
      const atomCost = atoms.reduce((sum, atom) => {
        const code = atom[0];
        if (code === "N") return sum + 0.10;
        if (code === "D" || code === "T") return sum + 0.045;
        if (code === "Q" || code === "C") return sum + 0.16;
        if (code === "M") return sum + 0.12;
        return sum + 0.02;
      }, 0);
      return clamp01(0.12 + atomCost + Math.min(0.20, neighbors * 0.018 + closedRatio * 0.04 + overboundPairs * 0.08));
    }

    if (action[3] === "1") return clamp01(0.06 + closedRatio * 0.08);

    let cost = 0.18;
    cost += action[0] === "1" ? 0.18 : 0.09;
    if (action[1] === "1") cost += Math.max(0.02, 0.08 - openRatio * 0.05);
    if (action[2] === "1") cost += 0.06;
    if (action[4] === "1") cost += 0.1 + closedRatio * 0.08;
    if (Number(action[5] || 0) > 0) cost += 0.04;
    cost += Math.min(0.24, neighbors * 0.025 + closedRatio * 0.06 + overboundPairs * 0.08);
    return clamp01(cost);
  }

  requestGraphChange(data) {
    if (data?.type === "applyProceduralRule") {
      const cost = this.getTopologyActionCost(data.args?.action);
      const potential = this.getGrowthPotential();
      if (potential < cost) {
        return { added: [], removed: [], gated: true, growthPotential: potential, growthCost: cost };
      }
    }
    return this.graphWriter(data);
  }

  getExpressionAddress() {
    const descriptorAddress = Array.from({ length: 8 }, (_, index) =>
      this.getDescriptorByte(index) * (index + 1)
    ).reduce((sum, value) => sum + value, 0);
    const topologyAddress = Array.from({ length: 8 }, (_, index) =>
      this.getTopologyByte(index) * (index + 9)
    ).reduce((sum, value) => sum + value, 0);
    const developmentalAddress = Math.abs(Math.floor(this.activeGeneIndex)) * 17
      + Math.max(0, this.generation) * 31;

    return descriptorAddress + topologyAddress + developmentalAddress;
  }

  selectExpressionGeneIndex() {
    const genes = this.genotype?.genes || [];
    if (genes.length === 0) return null;

    const address = this.getExpressionAddress();
    const geneIndex = Math.abs(Math.floor(address)) % genes.length;
    this.lastRegulation = {
      address,
      geneIndex,
      geneCount: genes.length,
    };
    return geneIndex;
  }

  tick() {
    this.metrics.age++;
    
    // Cache descriptor bytes for this tick
    this._tickDescriptorCache = [
      this.getDescriptorByte(0), this.getDescriptorByte(1), this.getDescriptorByte(2), 
      this.getDescriptorByte(3), this.getDescriptorByte(4), this.getDescriptorByte(5), 
      this.getDescriptorByte(6), this.getDescriptorByte(7)
    ];

    // 1. EXECUTION: GeneVM
    this.lastExpressionGeneIndex = null;
    this.lastExecution = null;
    const geneIndex = this.selectExpressionGeneIndex();
    const gene = Number.isInteger(geneIndex) ? this.genotype.genes[geneIndex] : null;
    if (gene && Number.isInteger(geneIndex)) {
      this.lastExpressionGeneIndex = geneIndex;
      this.lastExecution = this.vm.run(gene);
      this.expressionCursor = geneIndex;
    }

    // 2. REACT: Deterministic background reactions
    const reactivity = this._tickDescriptorCache[2] / 255;
    if (reactivity > 0.1) {
      this.reactInternal();
    }

    // 3. UPDATE: Descriptor
    this.updateDescriptor();
    
    // 4. RECORD HISTORY
    this.recordHistorySnapshot();
    
    this._tickDescriptorCache = null;
  }
  
  recordHistorySnapshot() {
    this.history.length = 0;
  }

  serializeHistorySnapshot(snapshot) {
    return {
      ...snapshot,
      chemSnapshot: (snapshot.chemSnapshot || [])
        .map((item) => this.serializeChemicalSnapshotItem(item)),
    };
  }

  serializeChemicalSnapshotItem(item) {
    const molecule = item.chemical?.serialize();
    return {
      id: item.id,
      molecule,
      notation: molecule?.notation,
      amount: item.amount,
      descriptor: item.descriptor,
    };
  }

  serializeChemicalContextEntry(id, item) {
    const molecule = item.chemical.serialize();
    return [
      id,
      {
        molecule,
        notation: molecule.notation,
        amount: item.amount,
        descriptor: BigInt.asUintN(64, item.chemical.getDescriptor()).toString(16)
      }
    ];
  }

  reactInternal() {
    if (this.chemicalContext.size < 2) return;

    const sorted = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    );
    const [max1Id, max1] = sorted[0] || [];
    const [max2Id, max2] = sorted[1] || [];
    if (!max1 || !max2) return;

    const res = max1.chemical.reactWith(max2.chemical, { temperature: this.environment.temperature });
    
    if (res.bondsFormed > 0 || res.bondsBroken > 0) {
      const totalReactantAmount = max1.amount + max2.amount;
      this.chemicalContext.delete(max1Id);
      this.chemicalContext.delete(max2Id);
      
      const allProducts = [];
      res.products.forEach(p => allProducts.push(...p.splitIntoFragments()));
      allProducts.sort((a, b) => structuralKeyOf(a).localeCompare(structuralKeyOf(b)));
      
      const perProduct = totalReactantAmount / Math.max(1, allProducts.length);

      for (const prod of allProducts) {
        this.storeChemical(prod, perProduct);
      }
      this.enforceChemicalCapacity();
    }
  }

  absorbChemicals(externalChemicals, rate) {
    if (!externalChemicals) return;

    for (const [, externalItem] of orderedMapEntries(externalChemicals, ([id, item]) => `${structuralKeyOf(item.chemical)}:${id}`)) {
      this.absorbChemical(externalItem.chemical, externalItem.amount, rate, externalItem);
    }
  }

  absorbChemical(chemical, availableAmount, rate = 1.0, sourceItem = null) {
    if (!chemical || availableAmount <= 0.000001) return 0;
    const permeability = this.getDescriptorByte(5) / 255;
    if (permeability < 0.01) return 0;

    const rawAmount = availableAmount * permeability * rate;
    return this.storeChemical(chemical, rawAmount, sourceItem);
  }

  storeChemical(chemical, amount, sourceItem = null) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0.000001) return 0;
    const registered = ChemicalRegistry.register(chemical);
    const amountToStore = sourceItem
      ? Math.min(amount, Math.max(0, Number(sourceItem.amount) || 0))
      : amount;
    if (amountToStore <= 0.000001) return 0;

    const existingItem = this.chemicalContext.get(registered.id);

    if (existingItem) {
      existingItem.amount += amountToStore;
      if (sourceItem) sourceItem.amount -= amountToStore;
      return amountToStore;
    }

    if (this.chemicalContext.size >= CHEMICAL_CAPACITY) {
      let minAmount = Infinity;
      let minId = null;
      let minKey = "";
      const incomingKey = structuralKeyOf(registered);
      for (const [cid, item] of this.chemicalContext.entries()) {
        const itemKey = structuralKeyOf(item.chemical);
        if (item.amount < minAmount || (item.amount === minAmount && itemKey > minKey)) {
          minAmount = item.amount;
          minId = cid;
          minKey = itemKey;
        }
      }
      if ((amountToStore > minAmount || (amountToStore === minAmount && incomingKey < minKey)) && minId) {
        this.chemicalContext.delete(minId);
      } else {
        return 0;
      }
    }

    this.chemicalContext.set(registered.id, {
      chemical: registered,
      amount: amountToStore,
    });
    if (sourceItem) sourceItem.amount -= amountToStore;
    return amountToStore;
  }

  enforceChemicalCapacity(limit = CHEMICAL_CAPACITY) {
    while (this.chemicalContext.size > limit) {
      let minAmount = Infinity;
      let minId = null;
      let minKey = "";
      for (const [id, item] of this.chemicalContext.entries()) {
        const itemKey = structuralKeyOf(item.chemical);
        if (item.amount < minAmount || (item.amount === minAmount && itemKey > minKey)) {
          minAmount = item.amount;
          minId = id;
          minKey = itemKey;
        }
      }
      if (!minId) break;
      this.chemicalContext.delete(minId);
    }
  }

  transferChemicalsToNeighbors(neighbors) {
    if (!neighbors || neighbors.length === 0) return [];
    const transferStrength = this.getDescriptorByte(4) / 255;
    if (transferStrength < 0.1) return [];

    const orderedNeighbors = [...neighbors]
      .filter(Boolean)
      .sort((a, b) => a.id - b.id);
    const weightedNeighbors = orderedNeighbors
      .map((neighbor) => ({
        neighbor,
        receptivity: neighbor.getDescriptorByte(5) / 255,
      }))
      .filter((entry) => entry.receptivity >= 0.01);
    const receptivityTotal = weightedNeighbors.reduce((sum, entry) => sum + entry.receptivity, 0);
    if (receptivityTotal <= 0) return [];

    const transferable = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    ).slice(0, TRANSFER_CHEMICAL_LIMIT);

    const events = [];
    for (const [id, item] of transferable) {
      if (item.amount <= 0.000001) continue;

      const totalToTransfer = Math.min(item.amount, item.amount * transferStrength * 0.1);
      if (totalToTransfer <= 0.000001) continue;
      let moved = 0;
      for (const { neighbor, receptivity } of weightedNeighbors) {
        const targetAmount = totalToTransfer * (receptivity / receptivityTotal);
        if (targetAmount <= 0.000001) continue;
        const stored = neighbor.storeChemical(item.chemical, targetAmount);
        if (stored > 0.000001) {
          moved += stored;
          events.push({
            sourceCellId: this.id,
            targetCellId: neighbor.id,
            moleculeId: id,
            amount: stored,
            intensity: clamp01(stored / Math.max(1, totalToTransfer)),
          });
        }
      }
      item.amount -= Math.min(item.amount, moved);
      if (item.amount < 0.000001) this.chemicalContext.delete(id);
    }
    return events;
  }

  executeChemistryAction(action) {
    const sorted = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    );

    if ((action === "bond" || action === "react") && sorted.length >= 2) {
       this.reactInternal();
    } else if (action === "synthesize") {
       const amount = Math.max(1, Math.floor(this.getDescriptorByte(3) / 64));
       const chem = Chemical.fromDeterministicContext({
         action,
         baseChemical: sorted[0]?.[1]?.chemical,
         descriptorBytes: Array.from({ length: 8 }, (_, index) => this.getDescriptorByte(index)),
         topologyBytes: Array.from({ length: 8 }, (_, index) => this.getTopologyByte(index)),
         geneIndex: this.lastExpressionGeneIndex ?? this.activeGeneIndex,
         cellGeneration: this.generation,
         serial: this.synthesisSerial++,
         registerR: this.vm?.reg?.R || 0,
         registerX: this.vm?.reg?.X || 0,
       });
       this.storeChemical(chem, amount);
       this.enforceChemicalCapacity();
    } else if (action === "break") {
       if (sorted.length === 0) return;
       const item = sorted[0][1];
       if (item.chemical.edges.length > 0) {
         const res = item.chemical.reactWith(null, { temperature: 1000 }); // High temp to force break
         if (res.bondsBroken > 0) {
            this.chemicalContext.delete(sorted[0][0]);
            const allProducts = [];
            res.products.forEach(p => allProducts.push(...p.splitIntoFragments()));
            allProducts.sort((a, b) => structuralKeyOf(a).localeCompare(structuralKeyOf(b)));
            const share = Math.floor(item.amount / Math.max(1, allProducts.length));
            for (const prod of allProducts) {
              this.storeChemical(prod, share);
            }
            this.enforceChemicalCapacity();
         }
       }
    }
  }

  divide(newId, totalEntities = 2) {
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      this.environment,
      this.graphWriter,
      this.activeGeneIndex,
      this.generation + 1,
      this.readTopology,
    );

    // Daughters start EMPTY
    daughter.chemicalContext = new Map();
    
    // Split chemicals equally among parent and all siblings (including parent)
    const denominator = Math.max(2, totalEntities);
    if (!this._divisionSession || this._divisionSession.denominator !== denominator || this._divisionSession.created >= denominator - 1) {
      this._divisionSession = {
        denominator,
        created: 0,
        originals: new Map(
          Array.from(this.chemicalContext.entries()).map(([id, item]) => [id, {
            chemical: item.chemical,
            amount: item.amount
          }])
        )
      };
    }
    
    for (const [id, original] of this._divisionSession.originals.entries()) {
      const share = original.amount / denominator;
      if (share > 0.01) {
        const parentItem = this.chemicalContext.get(id);
        if (parentItem) {
          parentItem.amount = share * (denominator - this._divisionSession.created - 1);
        }
        daughter.storeChemical(original.chemical, share);
      }
    }
    this._divisionSession.created++;
    if (this._divisionSession.created >= denominator - 1) {
      this._divisionSession = null;
    }

    daughter.updateDescriptor();
    daughter.enforceChemicalCapacity();
    this.enforceChemicalCapacity();
    daughter.expressionCursor = this.expressionCursor;
    this.updateDescriptor();
    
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
    // Remap stiffness to 0.0-0.5 range to prevent excessive damping
    const rawStiffness = this.getDescriptorByte(0) / 255;
    return {
      mass: this.metrics.mass,
      stiffness: rawStiffness * 0.5,
      radius: 0.1 + (this.metrics.mass * 0.05),
    };
  }

  toJSON() {
    return {
      id: this.id,
      generation: this.generation,
      activeGeneIndex: this.activeGeneIndex,
      expressionCursor: this.expressionCursor,
      lastExpressionGeneIndex: this.lastExpressionGeneIndex,
      descriptor: BigInt.asUintN(64, this.descriptor).toString(16),
      metrics: { ...this.metrics },
      color: this.getColor(),
      history: [],
      chemicalContext: Array.from(this.chemicalContext.entries())
        .map(([id, item]) => this.serializeChemicalContextEntry(id, item))
    };
  }
}
