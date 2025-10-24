// =====================================================================
// PURE MINIMAL EMERGENT CHEMISTRY — NO TEMPLATES, NO PREFERENCES
// =====================================================================

const SCHEMES = {
  A: {
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1 },
    en:      { bits: 4, shift: 2, mask: 0b1111, multiplier: 3.75 },
    radius:  { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  },
  B: {
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1 },
    en:      { bits: 3, shift: 2, mask: 0b111, multiplier: 1.75 },
    radius:  { bits: 3, shift: 5, mask: 0b111, multiplier: 0.32, offset: 1 },
  },
  C: {
    valence: { bits: 3, shift: 0, mask: 0b111, offset: 1 },
    en:      { bits: 3, shift: 3, mask: 0b111, multiplier: 1.75 },
    radius:  { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  }
};

const SCHEME_NAME = 'A';
export const ACTIVE_SCHEME = SCHEMES[SCHEME_NAME];

export const OPCODES = {
  ADD_ATOM: 0x01,
  FORM_BOND: 0x02,
  SET_PROPERTY: 0x03,
};

const PHYS = {
  kB: 0.001987,
  VALENCE_WEIGHT: 0.4,
  EN_WEIGHT: 0.6,
};

const GENERATION = {
  valenceDist: { 1: 0.35, 2: 0.30, 3: 0.15, 4: 0.20 },
  en: { min: 1.0, max: 3.5, mean: 2.2, stddev: 0.1 },
  radius: { min: 1.0, max: 2.5, mean: 1.5, stddev: 0.1 },
};

class RNG {
  constructor(seed) { this.s = seed >>> 0; }
  next() { this.s = (this.s * 1664525 + 1013904223) >>> 0; return this.s / 0x100000000; }
  gaussian(mean, std) {
    const u1 = Math.max(1e-12, this.next());
    const u2 = this.next();
    const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + std * z0;
  }
  weighted(dist) {
    const r = this.next();
    let acc = 0;
    for (const [k, p] of Object.entries(dist)) {
      acc += p;
      if (r < acc) return parseInt(k);
    }
    return parseInt(Object.keys(dist).pop());
  }
}

let atomCounter = 0;

function edgeEnergy(i, j, nodes, degrees) {
  const vi = Chemical.extractValence(nodes[i].type);
  const vj = Chemical.extractValence(nodes[j].type);
  const di = degrees[i] || 0;
  const dj = degrees[j] || 0;

  const valence = PHYS.VALENCE_WEIGHT * ((di - vi) + (dj - vj));

  const eni = Chemical.extractEN(nodes[i].type);
  const enj = Chemical.extractEN(nodes[j].type);
  const enPenalty = PHYS.EN_WEIGHT * Math.abs(eni - enj);

  return valence + enPenalty;
}

function willTransition(E, T) {
  const kT = PHYS.kB * T;
  return E < 0 || Math.exp(-E / kT) > Math.random();
}

function canonicalSignature(nodesIdx, edges, nodes, degrees) {
  const sigs = nodesIdx.map(i => {
    const v = Chemical.extractValence(nodes[i].type);
    const e = Math.round(Chemical.extractEN(nodes[i].type) * 10);
    const d = degrees[i] || 0;
    return `${v}:${e}:${d}`;
  }).sort().join(',');
  
  const eSigs = edges.map(([a, b]) => {
    const ia = nodesIdx.indexOf(a);
    const ib = nodesIdx.indexOf(b);
    return ia < ib ? `${ia}-${ib}` : `${ib}-${ia}`;
  }).sort().join('|');
  
  return `${sigs}::${eSigs}`;
}

export class Chemical {
  constructor(id, instructions = []) {
    this.id = id;
    this.nodes = [];
    this.edges = [];
    this.topology = new Map();
    this.motifs = [];
    this.functionalGroups = [];
    this._cache = { valid: false, value: null };
    this.position = { x: 0, y: 0, z: 0 };

    if (instructions?.length) this.executeOpcodes(instructions);
  }

  static extractValence(type) {
    return ((type >> ACTIVE_SCHEME.valence.shift) & ACTIVE_SCHEME.valence.mask) +
           (ACTIVE_SCHEME.valence.offset || 0);
  }
  static extractEN(type) {
    return ((type >> ACTIVE_SCHEME.en.shift) & ACTIVE_SCHEME.en.mask) /
           ACTIVE_SCHEME.en.multiplier;
  }
  static extractRadius(type) {
    return (((type >> ACTIVE_SCHEME.radius.shift) & ACTIVE_SCHEME.radius.mask) *
             ACTIVE_SCHEME.radius.multiplier) + ACTIVE_SCHEME.radius.offset;
  }
  static getAtomSymbol(node) {
    if (!node) return "Xx";
    const t = (node.type ?? 0) & 0xff;
    const high = Math.floor(t / 16) % 26;
    const low = t % 26;
    return String.fromCharCode(65 + high) + String.fromCharCode(97 + low);
  }
  static _edgeKey(a, b) { return a < b ? `${a}-${b}` : `${b}-${a}`; }

  static bondEnergy(a, b, bondOrder = 0) {
    const tempNodes = [{type:a.type},{type:b.type}];
    const degs = [0,0];
    const E = edgeEnergy(0,1,tempNodes,degs);
    const base = Math.max(0, 1.0 - Math.max(0, E));
    const orderMul = bondOrder === 2 ? 2.5 : bondOrder === 1 ? 1.8 : 1.0;
    return base * 0.35 * orderMul;
  }
  static getUsedValence(node, edges) {
    return edges.filter(e => e[0] === node.id || e[1] === node.id)
      .reduce((sum, e) => sum + (e[2] + 1), 0);
  }
  static getUnsaturatedSlots(node, edges) {
    return Chemical.extractValence(node.type) - Chemical.getUsedValence(node, edges);
  }
  static getNodeColor(n) {
    const en = Chemical.extractEN(n.type);
    const charge = n.charge || 0;
    const r = Math.min(1, en / 4 + (charge > 0 ? charge * 0.2 : 0));
    const g = Math.min(1, Chemical.extractValence(n.type) / 4);
    const b = Math.min(1, Chemical.extractRadius(n.type) / 2.5 + (charge < 0 ? -charge * 0.2 : 0));
    return [r, g, b];
  }

  initTopology() {
    this.topology.clear();
    this.motifs = [];
    this.functionalGroups = [];

    for (let i = 0; i < this.nodes.length; i++) {
      const val = Chemical.extractValence(this.nodes[i].type);
      this.topology.set(i, { adj: new Set(), degree: 0, freeValence: val });
    }

    for (const [a, b, bt] of this.edges) {
      if (this.topology.has(a) && this.topology.has(b)) {
        this.topology.get(a).adj.add(b);
        this.topology.get(b).adj.add(a);
        const w = (bt === 0 ? 1 : bt === 1 ? 2 : 3);
        this.topology.get(a).degree++;
        this.topology.get(b).degree++;
        this.topology.get(a).freeValence = Math.max(0, this.topology.get(a).freeValence - w);
        this.topology.get(b).freeValence = Math.max(0, this.topology.get(b).freeValence - w);
      }
    }

    this._detectMotifs();
    this._cache.valid = false;
  }

_detectMotifs() {
  if (this.nodes.length === 0) return;
  
  const degrees = this._getDegrees();
  const rings = this._findRingsProcedural(8);
  const motifs = [];
  
  // 1. Ring structures (pure topology)
  for (const ring of rings) {
    const sig = this._computeTopoSignature(ring, degrees);
    const energy = this._computeGroupEnergy(ring);
    motifs.push({ 
      nodes: ring,
      type: 'ring',
      signature: sig,
      energy: energy,
      size: ring.length
    });
  }
  
  // 2. Terminal branches (degree-1 + neighbor)
  for (let i = 0; i < this.nodes.length; i++) {
    if (degrees[i] === 1) {
      const nb = [...this.topology.get(i).adj][0];
      const group = [i, nb];
      const sig = this._computeTopoSignature(group, degrees);
      const energy = this._computeGroupEnergy(group);
      motifs.push({ 
        nodes: group,
        type: 'terminal',
        signature: sig,
        energy: energy
      });
    }
  }
  
  // 3. Junction points (degree >= 3)
  for (let i = 0; i < this.nodes.length; i++) {
    if (degrees[i] >= 3) {
      const group = [i, ...this.topology.get(i).adj];
      const sig = this._computeTopoSignature(group, degrees);
      const energy = this._computeGroupEnergy(group);
      motifs.push({ 
        nodes: group,
        type: 'junction',
        signature: sig,
        energy: energy
      });
    }
  }
  
  this.motifs = this._pruneOverlaps(motifs);
}

_computeTopoSignature(nodeIds, degrees) {
  // Pure topology: (valence, EN*10, degree) sorted
  const atoms = nodeIds.map(i => {
    const v = Chemical.extractValence(this.nodes[i].type);
    const en = Math.round(Chemical.extractEN(this.nodes[i].type) * 10);
    const d = degrees[i];
    const unsat = Math.max(0, v - d);
    return { v, en, d, unsat };
  });
  
  // Canonical sort: EN desc, valence desc, degree desc
  atoms.sort((a, b) => {
    if (a.en !== b.en) return b.en - a.en;
    if (a.v !== b.v) return b.v - a.v;
    return b.d - a.d;
  });
  
  const atomSig = atoms.map(a => `${a.v}:${a.en}:${a.d}`).join(',');
  const bondSig = this._bondPattern(nodeIds);
  
  return `${atomSig}|${bondSig}`;
}

_computeGroupEnergy(nodeIds) {
  // Sum of local energies + bond energies
  let totalE = 0;
  const degrees = this._getDegrees();
  
  for (const i of nodeIds) {
    const v = Chemical.extractValence(this.nodes[i].type);
    const d = degrees[i];
    const strain = Math.abs(v - d);
    totalE += strain * 0.1;
  }
  
  const nodeSet = new Set(nodeIds);
  for (const [a, b, bt] of this.edges) {
    if (nodeSet.has(a) && nodeSet.has(b)) {
      const E = edgeEnergy(a, b, this.nodes, degrees);
      totalE += Math.abs(E);
    }
  }
  
  return +(totalE / nodeIds.length).toFixed(3);
}

_bondPattern(nodeIds) {
  const bonds = [];
  const nodeSet = new Set(nodeIds);
  
  for (const [a, b, bt] of this.edges) {
    if (nodeSet.has(a) && nodeSet.has(b)) {
      const localA = nodeIds.indexOf(a);
      const localB = nodeIds.indexOf(b);
      bonds.push(`${Math.min(localA, localB)}-${Math.max(localA, localB)}:${bt}`);
    }
  }
  
  return bonds.sort().join(',');
}

_findRingsProcedural(maxSize) {
  const rings = [];
  const seen = new Set();
  
  for (let start = 0; start < this.nodes.length; start++) {
    this._dfsRingSearch(start, start, [start], new Set([start]), maxSize, rings, seen);
  }
  
  return rings;
}

_dfsRingSearch(current, target, path, pathSet, maxSize, rings, seen) {
  if (path.length > maxSize) return;
  
  const neighbors = this.topology.get(current)?.adj || [];
  
  for (const nb of neighbors) {
    if (nb === target && path.length >= 3) {
      const canonical = this._canonicalRing(path);
      const key = canonical.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        rings.push([...path]);
      }
    } else if (!pathSet.has(nb) && path.length < maxSize) {
      pathSet.add(nb);
      this._dfsRingSearch(nb, target, [...path, nb], pathSet, maxSize, rings, seen);
      pathSet.delete(nb);
    }
  }
}

_canonicalRing(ring) {
  let minRot = ring;
  let minStr = ring.join(',');
  
  for (let i = 1; i < ring.length; i++) {
    const rot = [...ring.slice(i), ...ring.slice(0, i)];
    const str = rot.join(',');
    if (str < minStr) {
      minStr = str;
      minRot = rot;
    }
  }
  
  const rev = [...ring].reverse();
  for (let i = 0; i < ring.length; i++) {
    const rot = [...rev.slice(i), ...rev.slice(0, i)];
    const str = rot.join(',');
    if (str < minStr) {
      minStr = str;
      minRot = rot;
    }
  }
  
  return minRot;
}

_pruneOverlaps(motifs) {
  const pruned = [];
  motifs.sort((a, b) => {
    // Priority: larger size, lower energy
    if (a.nodes.length !== b.nodes.length) return b.nodes.length - a.nodes.length;
    return a.energy - b.energy;
  });
  
  for (const motif of motifs) {
    const nodeSet = new Set(motif.nodes);
    let overlap = false;
    
    for (const existing of pruned) {
      const shared = motif.nodes.filter(n => existing.nodes.includes(n)).length;
      const ratio = shared / Math.min(motif.nodes.length, existing.nodes.length);
      if (ratio > 0.5) {
        overlap = true;
        break;
      }
    }
    
    if (!overlap) pruned.push(motif);
  }
  
  return pruned;
}

_getDegrees() {
  const d = new Array(this.nodes.length).fill(0);
  for (const [a, b] of this.edges) { d[a]++; d[b]++; }
  return d;
}

  _growSubgraph(seed, globalVisited) {
    const nodes = [];
    const edges = [];
    const localVisited = new Set();
    const queue = [seed];
    while (queue.length) {
      const v = queue.shift();
      if (localVisited.has(v)) continue;
      localVisited.add(v);
      globalVisited.add(v);
      nodes.push(v);
      for (const nb of (this.topology.get(v)?.adj || [])) {
        if (!localVisited.has(nb)) queue.push(nb);
        const key = Chemical._edgeKey(v, nb);
        if (!edges.some(e => Chemical._edgeKey(e[0], e[1]) === key)) {
          const edge = this.edges.find(e => Chemical._edgeKey(e[0], e[1]) === key);
          if (edge) edges.push(edge);
        }
      }
    }
    return { nodes, edges };
  }

generateRationalNotation() {
  if (!this.nodes.length) return "[X]";
  if (this.motifs.length === 0) this.initTopology();
  
  const groups = new Map();
  for (const m of this.motifs) {
    const key = m.signature;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  
  const parts = [];
  for (const [sig, instances] of groups.entries()) {
    const first = instances[0];
    const atoms = {};
    
    for (const idx of first.nodes) {
      const sym = Chemical.getAtomSymbol(this.nodes[idx]); // Procedural 2-letter
      atoms[sym] = (atoms[sym] || 0) + 1;
    }
    
    const atomStr = Object.entries(atoms)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([s, n]) => n > 1 ? `${s}${n}` : s)
      .join('');
    
    // Topology prefix: R(ing), T(erminal), J(unction)
    const prefix = first.type[0].toUpperCase();
    const size = first.nodes.length;
    const energyTag = Math.round(first.energy * 10);
    
    const motifId = `${prefix}${size}${atomStr}e${energyTag}`;
    parts.push(instances.length > 1 ? `(${motifId})${instances.length}` : motifId);
  }
  
  return parts.length > 0 ? parts.join('·') : this._fallbackFormula();
}

_fallbackFormula() {
  const atoms = {};
  for (const node of this.nodes) {
    const sym = Chemical.getAtomSymbol(node);
    atoms[sym] = (atoms[sym] || 0) + 1;
  }
  
  return Object.entries(atoms)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([s, n]) => n > 1 ? `${s}${n}` : s)
    .join('');
}

  toCompactNotation() {
    const atoms = this.nodes.map(n => Chemical.getAtomSymbol(n)).join('');
    const edges = this.edges.map(e => `${e[0]}-${e[1]}:${e[2]}`).join(',');
    const groups = this.functionalGroups.map(g => `${g.type ?? 'M'}:${(g.atoms ?? []).join(',')}`).join(';');
    return `${atoms}|${edges}|${groups}`;
  }

deriveMolecularProperties() {
  if (!this.nodes?.length) return this._emptyProps();
  if (this._cache.valid) return this._cache.value;
  if (this.topology.size === 0) this.initTopology();
  
  const N = this.nodes.length;
  const E = this.edges.length;
  const degrees = this._getDegrees();
  
  // === TOPOLOGY ===
  const cycleRank = E - N + 1;
  const maxDeg = Math.max(...degrees, 0);
  const branchRatio = degrees.filter(d => d >= 3).length / N;
  
  // === ENERGETICS ===
  let totalEN = 0, totalValence = 0, totalStrain = 0, totalRadius = 0;
  for (let i = 0; i < N; i++) {
    const v = Chemical.extractValence(this.nodes[i].type);
    const en = Chemical.extractEN(this.nodes[i].type);
    const r = Chemical.extractRadius(this.nodes[i].type);
    totalEN += en;
    totalValence += v;
    totalRadius += r;
    totalStrain += Math.abs(v - degrees[i]);
  }
  
  const avgEN = totalEN / N;
  const avgValence = totalValence / N;
  const avgRadius = totalRadius / N;
  const avgStrain = totalStrain / N;
  
  // === POLARITY [web:49] ===
  // Variance in EN → dipole moment analogue
  const enVariance = this.nodes.reduce((s, n) => {
    const en = Chemical.extractEN(n.type);
    return s + (en - avgEN) ** 2;
  }, 0) / N;
  const enStd = Math.sqrt(enVariance);
  
  // Polarity: EN spread across bonds
  let polaritySum = 0;
  for (const [a, b] of this.edges) {
    const enA = Chemical.extractEN(this.nodes[a].type);
    const enB = Chemical.extractEN(this.nodes[b].type);
    polaritySum += Math.abs(enA - enB);
  }
  const polarity = E > 0 ? polaritySum / E : 0;
  
  // === pH ANALOGUE (Proton Donor/Acceptor Capacity) [web:47][web:50] ===
  // High EN + free valence → proton acceptor (base-like)
  // Low EN + free valence → proton donor (acid-like)
  let donorCapacity = 0, acceptorCapacity = 0;
  for (let i = 0; i < N; i++) {
    const v = Chemical.extractValence(this.nodes[i].type);
    const d = degrees[i];
    const free = Math.max(0, v - d);
    const en = Chemical.extractEN(this.nodes[i].type);
    
    if (free > 0) {
      if (en < 0.4) donorCapacity += free; // Low EN → donor
      if (en > 0.6) acceptorCapacity += free; // High EN → acceptor
    }
  }
  
  // pH scale analogue: 0 (acidic) to 1 (basic), 0.5 neutral
  const acidityBalance = donorCapacity + acceptorCapacity;
  const pHAnalogue = acidityBalance > 0 
    ? 0.5 + 0.5 * (acceptorCapacity - donorCapacity) / acidityBalance
    : 0.5;
  
  // === VISCOSITY ANALOGUE [web:42][web:46][web:49] ===
  // Large molecules + high polarity → high viscosity
  // Factors: size, branching (reduces flow), polarity (intermolecular attraction)
  const sizeContrib = Math.log(N + 1) / 3; // log scale
  const branchContrib = branchRatio * 0.3;
  const polarContrib = polarity * 0.4;
  const viscosity = Math.min(1, sizeContrib + branchContrib + polarContrib);
  
  // === FLUIDITY (inverse viscosity) ===
  const fluidity = 1 - viscosity;
  
  // === MEMBRANE PERMEABILITY [web:48][web:51][web:57] ===
  // Small, non-polar molecules → high permeability
  const sizeBarrier = Math.exp(-N / 10);
  const polarityBarrier = Math.exp(-polarity * 2);
  const permeability = sizeBarrier * polarityBarrier;
  
  // === DIFFUSIBILITY ===
  // Small size + low viscosity → high diffusion
  const diffusibility = N <= 5 ? 0.9 : (N <= 10 ? 0.6 : 0.3 * Math.exp(-(N - 10) / 10));
  
  // === SOLUBILITY [web:49] ===
  // Polar molecules dissolve in polar solvents (like dissolves like)
  // Return affinity for polar vs non-polar environments
  const polarSolubility = polarity * 0.6 + enStd * 0.4;
  const nonpolarSolubility = 1 - polarSolubility;
  
  // === SURFACE TENSION ANALOGUE [web:49] ===
  // High polarity → high surface tension
  const surfaceTension = polarity * 0.7 + enStd * 0.3;
  
  // === BOILING POINT ANALOGUE [web:49] ===
  // Large size + high polarity → high BP
  const bpAnalogue = (N / 20) * 0.5 + polarity * 0.3 + enStd * 0.2;
  
  // === REACTIVITY ===
  let freeSites = 0;
  for (let i = 0; i < N; i++) {
    freeSites += Math.max(0, Chemical.extractValence(this.nodes[i].type) - degrees[i]);
  }
  const bindingCapacity = freeSites / N;
  const reactivity = bindingCapacity * 0.5 + avgStrain * 0.3 + enStd * 0.2;
  
  // === STABILITY ===
  const stability = 1 - avgStrain * 0.3 - enVariance * 0.2;
  
  // === MOTIF PROPERTIES ===
  const polarGroups = this.motifs?.filter(m => 
    m.type === 'terminal' && m.energy > 0.5
  ).length || 0;
  
  const ringGroups = this.motifs?.filter(m => m.type === 'ring').length || 0;
  const junctionGroups = this.motifs?.filter(m => m.type === 'junction').length || 0;
  
  // === CELLULAR SIGNALING ===
  const signalStrength = (polarGroups / Math.max(1, N / 3)) * (1 + enStd);
  const structuralComplexity = (ringGroups * 0.4 + junctionGroups * 0.3 + branchRatio * 0.3);
  
  // === CHARGE DISTRIBUTION ===
  // Asymmetric EN → charge separation
  const chargeSeparation = enStd * polarity;
  
  // === MOLECULAR FLEXIBILITY ===
  // Linear, few rings → flexible; branched/cyclic → rigid
  const flexibility = cycleRank === 0 ? (1 - branchRatio) * 0.8 : 0.2 / (1 + cycleRank);
  
  // === HYDROPHOBICITY / HYDROPHILICITY ===
  const hydrophobicity = 1 - polarity;
  const hydrophilicity = polarity;
  
  // === AGGREGATION TENDENCY ===
  // Large non-polar molecules aggregate; small polar stay dispersed
  const aggregationTendency = (N / 20) * hydrophobicity * (1 - fluidity);
  
  // === CATALYTIC POTENTIAL ===
  // Junctions + free sites + high EN variance
  const catalyticPotential = (junctionGroups / N) * bindingCapacity * enStd;
  
  // === ELECTRON DENSITY ===
  const electronDensity = avgEN * avgValence / 10;
  
  // === COMPRESSIBILITY ===
  // Flexible, few bonds → compressible
  const compressibility = flexibility * (1 - E / (N * avgValence));
  
  const result = {
    notation: this.generateRationalNotation(),
    
    // === BASIC ===
    size: N,
    edges: E,
    connectivity: cycleRank > 0 ? 'cyclic' : (maxDeg >= 3 ? 'branched' : 'linear'),
    
    // === TOPOLOGY ===
    cycleRank: cycleRank,
    branchRatio: +branchRatio.toFixed(3),
    maxDegree: maxDeg,
    avgDegree: +(2 * E / N).toFixed(3),
    
    // === ATOMIC ===
    avgElectronegativity: +avgEN.toFixed(3),
    enStd: +enStd.toFixed(3),
    avgValence: +avgValence.toFixed(3),
    avgRadius: +avgRadius.toFixed(3),
    avgStrain: +avgStrain.toFixed(3),
    
    // === ENERGETICS ===
    stability: +Math.max(0, Math.min(1, stability)).toFixed(3),
    reactivity: +Math.min(1, reactivity).toFixed(3),
    bindingCapacity: +bindingCapacity.toFixed(3),
    
    // === POLARITY & CHARGE ===
    polarity: +polarity.toFixed(3),
    chargeSeparation: +chargeSeparation.toFixed(3),
    
    // === pH ANALOGUE ===
    pHAnalogue: +pHAnalogue.toFixed(3), // 0=acidic, 0.5=neutral, 1=basic
    donorCapacity: +donorCapacity.toFixed(3),
    acceptorCapacity: +acceptorCapacity.toFixed(3),
    
    // === PHYSICAL PROPERTIES ===
    viscosity: +viscosity.toFixed(3),
    fluidity: +fluidity.toFixed(3),
    diffusibility: +diffusibility.toFixed(3),
    permeability: +permeability.toFixed(3),
    surfaceTension: +surfaceTension.toFixed(3),
    boilingPointAnalogue: +bpAnalogue.toFixed(3),
    flexibility: +flexibility.toFixed(3),
    compressibility: +compressibility.toFixed(3),
    
    // === SOLUBILITY ===
    polarSolubility: +polarSolubility.toFixed(3),
    nonpolarSolubility: +nonpolarSolubility.toFixed(3),
    hydrophobicity: +hydrophobicity.toFixed(3),
    hydrophilicity: +hydrophilicity.toFixed(3),
    
    // === CELLULAR BEHAVIOR ===
    signalStrength: +signalStrength.toFixed(3),
    structuralComplexity: +structuralComplexity.toFixed(3),
    aggregationTendency: +aggregationTendency.toFixed(3),
    catalyticPotential: +catalyticPotential.toFixed(3),
    electronDensity: +electronDensity.toFixed(3),
    
    // === MOTIFS ===
    motifs: this.motifs?.map(m => ({
      type: m.type,
      size: m.size,
      energy: m.energy,
      signature: m.signature
    })) || []
  };
  
  this._cache = { valid: true, value: result };
  return result;
}

_emptyProps() {
  return {
    notation: '[X]',
    size: 0,
    connectivity: 'none',
    cycleRank: 0,
    branchRatio: 0,
    maxDegree: 0,
    avgElectronegativity: 0,
    avgStrain: 0,
    motifEnergy: 0,
    stability: 0,
    bindingCapacity: 0,
    reactivity: 0,
    diffusibility: 1,
    membraneAffinity: 0,
    signalStrength: 0,
    structuralComplexity: 0,
    motifs: []
  };
}

  addEdgeIncremental(aIdx, bIdx, bt = 0) {
    if (aIdx === bIdx || aIdx < 0 || bIdx < 0 || aIdx >= this.nodes.length || bIdx >= this.nodes.length) return false;
    if (this.edges.some(e => Chemical._edgeKey(e[0], e[1]) === Chemical._edgeKey(aIdx, bIdx))) return false;

    const aNode = this.nodes[aIdx];
    const bNode = this.nodes[bIdx];

    if (!this.topology.has(aIdx)) this.topology.set(aIdx, { adj: new Set(), degree: 0, freeValence: Chemical.extractValence(aNode.type) });
    if (!this.topology.has(bIdx)) this.topology.set(bIdx, { adj: new Set(), degree: 0, freeValence: Chemical.extractValence(bNode.type) });

    const topoA = this.topology.get(aIdx);
    const topoB = this.topology.get(bIdx);
    const w = (bt === 0 ? 1 : bt === 1 ? 2 : 3);

    if (topoA.freeValence < w || topoB.freeValence < w) return false;

    this.edges.push([aIdx, bIdx, bt]);
    topoA.adj.add(bIdx); topoB.adj.add(aIdx);
    topoA.degree++; topoB.degree++;
    topoA.freeValence = Math.max(0, topoA.freeValence - w);
    topoB.freeValence = Math.max(0, topoB.freeValence - w);
    this._cache.valid = false;
    return true;
  }

  removeEdgeIncremental(aIdx, bIdx) {
    const key = Chemical._edgeKey(aIdx, bIdx);
    const i = this.edges.findIndex(e => Chemical._edgeKey(e[0], e[1]) === key);
    if (i === -1) return false;

    const [aa, bb, bt] = this.edges[i];
    this.edges.splice(i, 1);

    const topoA = this.topology.get(aa);
    const topoB = this.topology.get(bb);
    const w = (bt === 0 ? 1 : bt === 1 ? 2 : 3);

    if (topoA) { topoA.adj.delete(bb); topoA.degree--; topoA.freeValence += w; }
    if (topoB) { topoB.adj.delete(aa); topoB.degree--; topoB.freeValence += w; }

    this._cache.valid = false;
    return true;
  }

  canReactWith(other, env = { temperature: 298 }) {
    return this._findAllTransitions(other, env.temperature).length > 0;
  }

  reactWith(other, env = { temperature: 298 }) {
    const T = env.temperature;
    const initialAtoms = this.nodes.length + (other ? other.nodes.length : 0);
    
    const transitions = this._findAllTransitions(other, T);
    if (transitions.length === 0) {
      return { products: [this, other].filter(Boolean), bondsFormed: 0, bondsBroken: 0, changes: [] };
    }

    const result = this._applyTransitions(transitions, other);
    
    const finalAtoms = result.products.reduce((s, p) => s + p.nodes.length, 0);
    if (finalAtoms !== initialAtoms) {
      console.error(`Atom conservation violated: ${initialAtoms} → ${finalAtoms}`);
      return { products: [this, other].filter(Boolean), bondsFormed: 0, bondsBroken: 0, changes: [] };
    }
    
    return result;
  }

  _findAllTransitions(other, T) {
    const transitions = [];
    
    const degA = this._getDegrees();
    for (let k = 0; k < this.edges.length; k++) {
      const [i, j, bt] = this.edges[k];
      const E = edgeEnergy(i, j, this.nodes, degA);
      if (willTransition(E, T) && E > 0) {
        transitions.push({ type: 'break', mol: 'A', idx: k, i, j, E });
      }
    }
    
    if (other) {
      const degB = other._getDegrees();
      for (let k = 0; k < other.edges.length; k++) {
        const [i, j, bt] = other.edges[k];
        const E = edgeEnergy(i, j, other.nodes, degB);
        if (willTransition(E, T) && E > 0) {
          transitions.push({ type: 'break', mol: 'B', idx: k, i, j, E });
        }
      }
    }
    
    for (let i = 0; i < this.nodes.length; i++) {
      if (degA[i] >= Chemical.extractValence(this.nodes[i].type)) continue;
      for (let j = i + 1; j < this.nodes.length; j++) {
        if (degA[j] >= Chemical.extractValence(this.nodes[j].type)) continue;
        if (this._hasBond(i, j)) continue;
        const E = edgeEnergy(i, j, this.nodes, degA);
        if (willTransition(E, T)) {
          transitions.push({ type: 'form', mol: 'A', i, j, E });
        }
      }
    }
    
    if (other) {
      const degB = other._getDegrees();
      for (let i = 0; i < this.nodes.length; i++) {
        if (degA[i] >= Chemical.extractValence(this.nodes[i].type)) continue;
        for (let j = 0; j < other.nodes.length; j++) {
          if (degB[j] >= Chemical.extractValence(other.nodes[j].type)) continue;
          const mergedNodes = [...this.nodes, ...other.nodes];
          const mergedDegs = [...degA, ...degB];
          const E = edgeEnergy(i, this.nodes.length + j, mergedNodes, mergedDegs);
          if (willTransition(E, T)) {
            transitions.push({ type: 'cross', i, j, E });
          }
        }
      }
    }
    
    return transitions;
  }

  _applyTransitions(transitions, other) {
    // Separate transitions by type
    const breaks = transitions.filter(t => t.type === 'break');
    const formations = transitions.filter(t => t.type === 'form' || t.type === 'cross');
    
    // If there are breaks, handle fragmentation
    if (breaks.length > 0) {
      return this._handleBreaking(breaks, other);
    }
    
    // Otherwise handle formations
    if (formations.length > 0) {
      return this._handleFormations(formations, other);
    }
    
    return { products: [this, other].filter(Boolean), bondsFormed: 0, bondsBroken: 0, changes: [] };
  }

  _handleBreaking(breaks, other) {
    const molA = this._deepClone();
    const molB = other ? other._deepClone() : null;
    let broken = 0;
    
    for (const b of breaks) {
      if (b.mol === 'A') {
        molA.removeEdgeIncremental(b.i, b.j);
        broken++;
      } else if (b.mol === 'B' && molB) {
        molB.removeEdgeIncremental(b.i, b.j);
        broken++;
      }
    }
    
    const products = [];
    const fragsA = molA.getFragmentsFromGraph(molA.nodes, molA.edges);
    for (let k = 0; k < fragsA.length; k++) {
      const frag = Chemical.fromFragment(this.id + '_fA' + k, molA.nodes, fragsA[k], molA.edges);
      if (frag) products.push(frag);
    }
    
    if (molB) {
      const fragsB = molB.getFragmentsFromGraph(molB.nodes, molB.edges);
      for (let k = 0; k < fragsB.length; k++) {
        const frag = Chemical.fromFragment(other.id + '_fB' + k, molB.nodes, fragsB[k], molB.edges);
        if (frag) products.push(frag);
      }
    }
    
    return { products, bondsFormed: 0, bondsBroken: broken, changes: breaks };
  }

  _handleFormations(formations, other) {
    const selfForms = formations.filter(f => f.type === 'form');
    const crossForms = formations.filter(f => f.type === 'cross');
    
    // Handle self-formations
    if (selfForms.length > 0 && crossForms.length === 0) {
      const clone = this._deepClone();
      const deg = clone._getDegrees();
      let formed = 0;
      
      for (const f of selfForms) {
        if (deg[f.i] < Chemical.extractValence(clone.nodes[f.i].type) &&
            deg[f.j] < Chemical.extractValence(clone.nodes[f.j].type)) {
          if (clone.addEdgeIncremental(f.i, f.j, 0)) {
            deg[f.i]++;
            deg[f.j]++;
            formed++;
          }
        }
      }
      
      clone.initTopology();
      return { products: [clone, other].filter(Boolean), bondsFormed: formed, bondsBroken: 0, changes: selfForms };
    }
    
    // Handle cross-formations (merge molecules)
    if (crossForms.length > 0 && other) {
      const offset = this.nodes.length;
      const merged = new Chemical(this.id + '_merged');
      merged.nodes = [
        ...this.nodes.map(n => ({ ...n })),
        ...other.nodes.map(n => ({ ...n, id: n.id + offset })),
      ];
      merged.edges = [
        ...this.edges.map(e => [...e]),
        ...other.edges.map(e => [e[0] + offset, e[1] + offset, e[2]]),
      ];
      
      const deg = merged._getDegrees();
      let formed = 0;
      
      for (const f of crossForms) {
        const ia = f.i;
        const ib = f.j + offset;
        if (deg[ia] < Chemical.extractValence(merged.nodes[ia].type) &&
            deg[ib] < Chemical.extractValence(merged.nodes[ib].type)) {
          if (merged.addEdgeIncremental(ia, ib, 0)) {
            deg[ia]++;
            deg[ib]++;
            formed++;
          }
        }
      }
      
      merged.initTopology();
      return { products: [merged], bondsFormed: formed, bondsBroken: 0, changes: crossForms };
    }
    
    return { products: [this, other].filter(Boolean), bondsFormed: 0, bondsBroken: 0, changes: [] };
  }

  findReactivePairs(other, T) {
    const transitions = this._findAllTransitions(other, T);
    return transitions
      .filter(t => t.type === 'cross')
      .map(t => ({ src: t.i, dst: t.j, score: -t.E }))
      .sort((a, b) => b.score - a.score);
  }

  generateRandom(nodeCount = 5, opts = {}) {
    const seed = (nodeCount * 9973 + (atomCounter & 0xffff)) >>> 0;
    const rng = new RNG(seed);

    nodeCount = Math.max(1, Math.min(opts.sizeLimit || 32, nodeCount));
    this.nodes = [];
    this.edges = [];
    this.topology.clear();

    for (let i = 0; i < nodeCount; i++) {
      const v = rng.weighted(GENERATION.valenceDist);
      const vBits = (v - 1) & 0b11;
      const enVal = Math.max(GENERATION.en.min, Math.min(GENERATION.en.max, rng.gaussian(GENERATION.en.mean, GENERATION.en.stddev)));
      const enBits = Math.floor(enVal * ACTIVE_SCHEME.en.multiplier) & ACTIVE_SCHEME.en.mask;
      const rVal = Math.max(GENERATION.radius.min, Math.min(GENERATION.radius.max, rng.gaussian(GENERATION.radius.mean, GENERATION.radius.stddev)));
      const rBits = Math.floor((rVal - ACTIVE_SCHEME.radius.offset) / ACTIVE_SCHEME.radius.multiplier) & ACTIVE_SCHEME.radius.mask;
      const type = ((rBits << ACTIVE_SCHEME.radius.shift) | (enBits << ACTIVE_SCHEME.en.shift) | vBits) & 0xff;

      this.nodes.push({ atomId: atomCounter++, type, id: i, charge: 0, x: 0, y: 0, z: 0 });
    }
    this.initTopology();

    const T = 298;
    let maxIterations = 100;
    let iteration = 0;
    
    while (iteration < maxIterations) {
      const deg = this._getDegrees();
      const candidates = [];
      
      for (let i = 0; i < nodeCount; i++) {
        if (deg[i] >= Chemical.extractValence(this.nodes[i].type)) continue;
        for (let j = i + 1; j < nodeCount; j++) {
          if (deg[j] >= Chemical.extractValence(this.nodes[j].type)) continue;
          if (this._hasBond(i, j)) continue;
          const E = edgeEnergy(i, j, this.nodes, deg);
          if (willTransition(E, T)) {
            candidates.push({ i, j, E });
          }
        }
      }
      
      if (candidates.length === 0) break;
      
      candidates.sort((a, b) => a.E - b.E);
      
      const added = new Set();
      for (const { i, j } of candidates) {
        if (added.has(i) || added.has(j)) continue;
        if (deg[i] >= Chemical.extractValence(this.nodes[i].type)) continue;
        if (deg[j] >= Chemical.extractValence(this.nodes[j].type)) continue;
        
        if (this.addEdgeIncremental(i, j, 0)) {
          deg[i]++;
          deg[j]++;
          added.add(i);
          added.add(j);
        }
      }
      
      if (added.size === 0) break;
      iteration++;
    }
    
    this._cache.valid = false;
  }

  _getDegrees() {
    const d = new Array(this.nodes.length).fill(0);
    for (const [a, b] of this.edges) { d[a]++; d[b]++; }
    return d;
  }
  _hasBond(i, j) {
    return this.edges.some(([a, b]) => (a === i && b === j) || (a === j && b === i));
  }
  detectCycle(a, b) {
    if (typeof a === 'number' && typeof b === 'number') {
      return this._detectCycleBounded(a, b, 32) > 0;
    }
    return false;
  }
  _detectCycleBounded(aIdx, bIdx, maxLen = 32) {
    const q = [aIdx];
    const dist = new Int16Array(this.nodes.length).fill(-1);
    dist[aIdx] = 0;
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++], d = dist[v];
      if (d >= maxLen) continue;
      for (const nb of (this.topology.get(v)?.adj || [])) {
        if ((v === aIdx && nb === bIdx) || (v === bIdx && nb === aIdx)) continue;
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          if (nb === bIdx) return dist[nb] + 1;
          q.push(nb);
        }
      }
    }
    return 0;
  }
  _deepClone() {
    const c = new Chemical(this.id + '_clone');
    c.nodes = this.nodes.map(n => ({ ...n }));
    c.edges = this.edges.map(e => [...e]);
    c.initTopology();
    return c;
  }
  getFragmentsFromGraph(nodes, edges) {
    const adj = new Map();
    nodes.forEach(n => adj.set(n.id, []));
    edges.forEach(([a, b]) => { if (adj.has(a)) adj.get(a).push(b); if (adj.has(b)) adj.get(b).push(a); });
    const visited = new Set();
    const frags = [];
    for (const n of nodes) {
      if (visited.has(n.id)) continue;
      const comp = [];
      const stack = [n.id]; visited.add(n.id);
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        for (const nb of adj.get(cur) || []) {
          if (!visited.has(nb)) { visited.add(nb); stack.push(nb); }
        }
      }
      if (comp.length) frags.push(comp);
    }
    return frags;
  }
  static fromFragment(id, allNodes, nodeIds, allEdges) {
    const idMap = new Map(nodeIds.map((nid, i) => [nid, i]));
    const nodes = nodeIds.map(nid => allNodes.find(n => n.id === nid)).filter(Boolean);
    if (!nodes.length) return null;
    const edges = allEdges.filter(([a, b]) => idMap.has(a) && idMap.has(b))
                          .map(([a, b, t]) => [idMap.get(a), idMap.get(b), t]);
    const chem = new Chemical(id);
    chem.nodes = nodes.map((n, i) => ({ ...n, id: i }));
    chem.edges = edges;
    chem.initTopology();
    return chem;
  }

  executeOpcodes(opcodes) {
    for (const op of opcodes) {
      switch (op.code) {
        case OPCODES.ADD_ATOM: {
          const type = op.params.type;
          const id = this.nodes.length;
          this.nodes.push({ atomId: atomCounter++, type, id, charge: 0, x: 0, y: 0, z: 0 });
          const val = Chemical.extractValence(type);
          this.topology.set(id, { adj: new Set(), degree: 0, freeValence: val });
          this._cache.valid = false;
          break;
        }
        case OPCODES.FORM_BOND: {
          const { srcId, dstId, bondType } = op.params;
          if (srcId < this.nodes.length && dstId < this.nodes.length && srcId !== dstId) {
            this.addEdgeIncremental(srcId, dstId, bondType || 0);
          }
          break;
        }
        case OPCODES.SET_PROPERTY: {
          const { nodeId, prop, value } = op.params;
          if (this.nodes[nodeId]) {
            this.nodes[nodeId][prop] = value;
            if (prop === "type") this.initTopology();
            else this._cache.valid = false;
          }
          break;
        }
      }
    }
  }

  getMeshData() {
    return {
      nodes: this.nodes.map(n => ({ id: n.id, type: n.type, x: n.x || 0, y: n.y || 0, z: n.z || 0, charge: n.charge || 0 })),
      edges: this.edges.map(e => ({ a: e[0], b: e[1], type: e[2] })),
    };
  }
  setPosition(pos) { this.position = { ...pos }; }
  getAtomLabel(node) {
    const usedValence = Chemical.getUsedValence(node, this.edges);
    return {
      type: Chemical.getAtomSymbol(node),
      valence: Chemical.extractValence(node.type),
      usedValence,
      charge: node.charge || 0,
    };
  }
}
