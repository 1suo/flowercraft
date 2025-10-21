// --- Chemical Property Encoding Configuration ---
// To experiment, uncomment one of the schemes below. The active scheme will be used by all functions.

const SCHEMES = {
  A: { // 4-bit EN, 2-bit Radius, 2-bit Valence (range 1-4)
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1, rarity: { 1: 0.05, 2: 0.25, 3: 0.4, 4: 0.3 } },
    en:      { bits: 4, shift: 2, mask: 0b1111, multiplier: 3.75 },
    radius:  { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  },
  B: { // 3-bit EN, 3-bit Radius, 2-bit Valence (range 1-4)
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1, rarity: { 1: 0.05, 2: 0.25, 3: 0.4, 4: 0.3 } },
    en:      { bits: 3, shift: 2, mask: 0b111, multiplier: 1.75 },
    radius:  { bits: 3, shift: 5, mask: 0b111, multiplier: 0.32, offset: 1 },
  },
  C: { // 3-bit EN, 2-bit Radius, 3-bit Valence (range 1-8)
    valence: { bits: 3, shift: 0, mask: 0b111, offset: 1, rarity: { 1: 0.2, 2: 0.1, 3: 0.05, 4: 0.5, 5: 0.02, 6: 0.01, 7: 0.0, 8: 0.02 } },
    en:      { bits: 3, shift: 3, mask: 0b111, multiplier: 1.75 },
    radius:  { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  }
};

// To experiment, uncomment one of the schemes below.
const SCHEME_NAME = 'A';

export const ACTIVE_SCHEME = SCHEMES[SCHEME_NAME];


let atomCounter = 0;

export const OPCODES = {
  ADD_ATOM: 0x01,
  FORM_BOND: 0x02,
  SET_PROPERTY: 0x03,
};

export class Chemical {
  constructor(id, instructions = []) {
    this.id = id;
    this.nodes = [];
    this.edges = []; // [aIndex, bIndex, bondType]
    this.topology = new Map(); // atomId/index -> { slotsFree, adj: Set(index), angles: Set([i,j]), hybridization: string }
    this._cache = { valid: false, value: null }; // cached derived properties / notation

    if (instructions?.length) {
      this.executeOpcodes(instructions);
    }
  }

  // -----------------------
  // Basic helpers & extractors
  // -----------------------
  static _edgeKey(a, b) {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  static extractValence(type) {
    return ((type >> ACTIVE_SCHEME.valence.shift) & ACTIVE_SCHEME.valence.mask) + (ACTIVE_SCHEME.valence.offset || 0);
  }
  static extractEN(type) {
    return ((type >> ACTIVE_SCHEME.en.shift) & ACTIVE_SCHEME.en.mask) / ACTIVE_SCHEME.en.multiplier;
  }
  static extractRadius(type) {
    return (((type >> ACTIVE_SCHEME.radius.shift) & ACTIVE_SCHEME.radius.mask) * ACTIVE_SCHEME.radius.multiplier) + ACTIVE_SCHEME.radius.offset;
  }

  static _valenceOf(type) {
    return Chemical.extractValence(type);
  }
  static _enOf(type) {
    return Chemical.extractEN(type);
  }
  static _radiusOf(type) {
    return Chemical.extractRadius(type);
  }

  static bondEnergy(a, b, bondOrder = 0) {
    const polarity = Math.abs(
      Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
    );
    const steric =
      Chemical.extractRadius(a.type) + Chemical.extractRadius(b.type);
    return (
      (1 / (1 + polarity * 0.8)) * (1 / (1 + steric * 0.3)) * (bondOrder + 1)
    );
  }

  static getUsedValence(node, edges) {
    return edges
      .filter((e) => e[0] === node.id || e[1] === node.id)
      .reduce((sum, e) => sum + (e[2] + 1), 0);
  }

  static getUnsaturatedSlots(node, edges) {
    return (
      Chemical.extractValence(node.type) - Chemical.getUsedValence(node, edges)
    );
  }

  static getAtomSymbol(node) {
    if (!node) return "Xx";
    const t = (node.type ?? 0) & 0xff;
    const high = Math.floor(t / 16) % 26;
    const low = t % 26;
    const first = String.fromCharCode(65 + high);
    const second = String.fromCharCode(97 + low);
    return `${first}${second}`;
  }

  static _sym(n) {
    return String(n.type ?? "X");
  }

  // -----------------------
  // Topology and angle management
  // -----------------------
  initTopology() {
    this.topology = new Map();
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const val = Chemical.extractValence(node.type);
      const degree = this.edges
        .filter((e) => e[0] === i || e[1] === i)
        .reduce((sum, e) => sum + (e[2] === 0 ? 1 : e[2] === 1 ? 2 : 3), 0);
      const hybridization = this._inferHybridization(val, degree);
      this.topology.set(i, {
        slotsFree: Math.max(0, val - degree),
        adj: new Set(),
        angles: new Set(),
        hybridization,
      });
    }
    for (const [a, b, bt] of this.edges) {
      if (this.topology.has(a) && this.topology.has(b)) {
        this.topology.get(a).adj.add(b);
        this.topology.get(b).adj.add(a);
      }
    }
    this._updateAngles();
    this._cache.valid = false;
  }

  _inferGeometry(valence, usedSlots = 0) {
    // Instead of angle labels, return slot vectors and free count
    const slots = this._valenceSlots(valence);
    const occupied = usedSlots;
    return {
      slots,
      free: Math.max(0, slots.length - occupied),
    };
  }

  _inferHybridization(valence, degree) {
    if (valence === 1) return "s";
    if (valence === 2 && degree <= 2) return "sp";
    if (valence === 3 && degree <= 3) return "sp2";
    if (valence === 4 && degree <= 4) return "sp3";
    return "sp3"; // Default to sp3 for over-coordinated cases
  }

  _updateAngles() {
    for (let i = 0; i < this.nodes.length; i++) {
      const topo = this.topology.get(i);
      topo.angles.clear();
      const neighbors = [...topo.adj];
      for (let j = 0; j < neighbors.length; j++) {
        for (let k = j + 1; k < neighbors.length; k++) {
          const angleKey = Chemical._edgeKey(neighbors[j], neighbors[k]);
          topo.angles.add(angleKey);
        }
      }
    }
  }

  _isPlanar(aIdx, bIdx, topo = this.topology) {
    const adjList = new Map();
    for (let i = 0; i < this.nodes.length; i++) {
      adjList.set(i, new Set(topo.get(i)?.adj || []));
    }
    if (!adjList.has(aIdx)) adjList.set(aIdx, new Set());
    if (!adjList.has(bIdx)) adjList.set(bIdx, new Set());
    adjList.get(aIdx).add(bIdx);
    adjList.get(bIdx).add(aIdx);

    const vertices = [...adjList.keys()];
    const n = vertices.length;
    const stack = [];
    const low = new Array(n).fill(0);
    const num = new Array(n).fill(0);
    const parent = new Array(n).fill(-1);
    let time = 0;
    const components = [];

    function bcc(v) {
      num[v] = low[v] = ++time;
      stack.push(v);
      for (const w of adjList.get(v) || []) {
        if (num[w] === 0) {
          parent[w] = v;
          bcc(w);
          low[v] = Math.min(low[v], low[w]);
          if (low[w] >= num[v]) {
            const component = new Set();
            while (stack.length && stack[stack.length - 1] !== w) {
              component.add(stack.pop());
            }
            component.add(stack.pop());
            component.add(v);
            components.push(component);
          }
        } else if (w !== parent[v]) {
          low[v] = Math.min(low[v], num[w]);
        }
      }
    }

    for (const v of vertices) {
      if (num[v] === 0) bcc(v);
    }

    for (const comp of components) {
      const vCount = comp.size;
      let eCount = 0;
      for (const v of comp) {
        for (const w of adjList.get(v) || []) {
          if (comp.has(w) && v < w) eCount++;
        }
      }
      if (vCount >= 3 && eCount > 3 * vCount - 6) return false;
    }
    return true;
  }

  _valenceSlots(valence) {
    // Return canonical 3D vectors for given valence
    switch (valence) {
      case 1:
        return [[1, 0, 0]];
      case 2:
        return [
          [1, 0, 0],
          [-1, 0, 0],
        ];
      case 3:
        return [
          [1, 0, 0],
          [-0.5, Math.sqrt(3) / 2, 0],
          [-0.5, -Math.sqrt(3) / 2, 0],
        ];
      case 4: // tetrahedron corners
        return [
          [1, 1, 1],
          [1, -1, -1],
          [-1, 1, -1],
          [-1, -1, 1],
        ].map((v) => {
          const n = Math.hypot(...v);
          return [v[0] / n, v[1] / n, v[2] / n];
        });
      case 5: // trigonal bipyramid: axial ±z, equatorial 120°
        return [
          [0, 0, 1],
          [0, 0, -1],
          [1, 0, 0],
          [-0.5, Math.sqrt(3) / 2, 0],
          [-0.5, -Math.sqrt(3) / 2, 0],
        ];
      case 6: // octahedron
        return [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ];
      default:
        // fallback: just put valence vectors around a circle in XY plane
        return Array.from({ length: valence }, (_, i) => {
          const a = (2 * Math.PI * i) / valence;
          return [Math.cos(a), Math.sin(a), 0];
        });
    }
  }

  addEdgeIncremental(aIdx, bIdx, bt = 0) {
    if (
      aIdx === bIdx ||
      aIdx < 0 ||
      bIdx < 0 ||
      aIdx >= this.nodes.length ||
      bIdx >= this.nodes.length
    )
      return false;
    if (
      this.edges.some(
        (e) => Chemical._edgeKey(e[0], e[1]) === Chemical._edgeKey(aIdx, bIdx),
      )
    )
      return false;

    const aNode = this.nodes[aIdx];
    const bNode = this.nodes[bIdx];
    const topoA = this.topology.get(aIdx) || {
      slotsFree: Chemical.extractValence(aNode.type),
      adj: new Set(),
      angles: new Set(),
      hybridization: this._inferHybridization(
        Chemical.extractValence(aNode.type),
        0,
      ),
    };
    const topoB = this.topology.get(bIdx) || {
      slotsFree: Chemical.extractValence(bNode.type),
      adj: new Set(),
      angles: new Set(),
      hybridization: this._inferHybridization(
        Chemical.extractValence(bNode.type),
        0,
      ),
    };
    const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;

    if (topoA.slotsFree < w || topoB.slotsFree < w) return false;
    if (
      Math.abs(
        Chemical.extractEN(aNode.type) - Chemical.extractEN(bNode.type),
      ) >= 2
    )
      return false;

    if (!this._checkAngleConstraints(aIdx, bIdx, bt)) return false;

    const energy = Chemical.bondEnergy(aNode, bNode, bt);
    if (energy < 0.22) return false;

    this.edges.push([aIdx, bIdx, bt]);
    topoA.adj.add(bIdx);
    topoB.adj.add(aIdx);
    topoA.slotsFree = Math.max(0, topoA.slotsFree - w);
    topoB.slotsFree = Math.max(0, topoB.slotsFree - w);
    topoA.hybridization = this._inferHybridization(
      Chemical.extractValence(aNode.type),
      topoA.adj.size,
    );
    topoB.hybridization = this._inferHybridization(
      Chemical.extractValence(bNode.type),
      topoB.adj.size,
    );

    if (!this.topology.has(aIdx)) this.topology.set(aIdx, topoA);
    if (!this.topology.has(bIdx)) this.topology.set(bIdx, topoB);

    this._updateAngles();
    this.adjustCharges(aNode, bNode, bt);
    this._cache.valid = false;
    return true;
  }

  removeEdgeIncremental(aIdx, bIdx) {
    const key = Chemical._edgeKey(aIdx, bIdx);
    const i = this.edges.findIndex(
      (e) => Chemical._edgeKey(e[0], e[1]) === key,
    );
    if (i === -1) return false;
    const [aa, bb, bt] = this.edges[i];
    this.edges.splice(i, 1);

    const topoA = this.topology.get(aa);
    const topoB = this.topology.get(bb);
    if (topoA) {
      topoA.adj.delete(bb);
      topoA.slotsFree += bt === 0 ? 1 : bt === 1 ? 2 : 3;
      topoA.hybridization = this._inferHybridization(
        Chemical.extractValence(this.nodes[aa].type),
        topoA.adj.size,
      );
    }
    if (topoB) {
      topoB.adj.delete(aa);
      topoB.slotsFree += bt === 0 ? 1 : bt === 1 ? 2 : 3;
      topoB.hybridization = this._inferHybridization(
        Chemical.extractValence(this.nodes[bb].type),
        topoB.adj.size,
      );
    }

    this._updateAngles();
    this._cache.valid = false;
    return true;
  }

  _checkAngleConstraints(
    aIdx,
    bIdx,
    bondType = 0,
    nodes = this.nodes,
    topo = this.topology,
  ) {
    // Defensive: nodes/topo may be merged copies from reactWith
    const nodeA = nodes[aIdx];
    const nodeB = nodes[bIdx];
    if (!nodeA || !nodeB) return false; // invalid indices -> reject

    const aVal = Chemical.extractValence(nodeA.type);
    const bVal = Chemical.extractValence(nodeB.type);

    const topoA = topo.get(aIdx) || { adj: new Set() };
    const topoB = topo.get(bIdx) || { adj: new Set() };

    // bond order contribution (0=>1, 1=>2, 2=>3)
    const w = bondType === 0 ? 1 : bondType === 1 ? 2 : 3;
    const aDeg = (topoA.adj?.size ?? 0) + w;
    const bDeg = (topoB.adj?.size ?? 0) + w;

    // Strict valence check: can't exceed valence
    if (aDeg > aVal || bDeg > bVal) return false;

    // no self-edge / duplicate
    if (aIdx === bIdx) return false;
    if (
      (topoA.adj && topoA.adj.has(bIdx)) ||
      (topoB.adj && topoB.adj.has(aIdx))
    )
      return false;

    // forbid trivial cycles (2-cycles)
    const cycleLen = this._detectCycleBounded(aIdx, bIdx, 12, topo);
    if (cycleLen > 0 && cycleLen < 3) return false;

    // local fused-triangle / crowding proxy
    const badLocal = (centerIdx, centerVal) => {
      const neighbors = [...(topo.get(centerIdx)?.adj ?? new Set())].filter(
        (n) => n !== (centerIdx === aIdx ? bIdx : aIdx),
      );
      if (neighbors.length < 2) return false;
      let pairConn = 0;
      for (let i = 0; i < neighbors.length; i++) {
        for (let j = i + 1; j < neighbors.length; j++) {
          if (topo.get(neighbors[i])?.adj?.has(neighbors[j])) pairConn++;
        }
      }
      // small-valence centers shouldn't be in many fused triangles
      return centerVal <= 3 && pairConn >= 2;
    };

    if (badLocal(aIdx, aVal) || badLocal(bIdx, bVal)) return false;

    // use torsion/steric check if available (pass nodes through)
    if (this._checkTorsionStrain(aIdx, bIdx, topo, nodes)) return false;

    return true;
  }

  _estimateAngle(center, n1, n2) {
    const valence = Chemical.extractValence(this.nodes[center].type);
    const degree = this.topology.get(center).adj.size + (n1 !== n2 ? 1 : 0);
    const hyb = this._inferHybridization(valence, degree);
    return hyb === "sp"
      ? 180
      : hyb === "sp2"
      ? 120
      : hyb === "sp3"
      ? 109.5
      : 180;
  }

  _detectCycleBounded(aIdx, bIdx, maxLen = 12, topo = this.topology) {
    const q = [aIdx];
    const dist = new Int16Array(this.nodes.length).fill(-1);
    dist[aIdx] = 0;
    const parent = new Int32Array(this.nodes.length).fill(-1);
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++];
      const d = dist[v];
      if (d >= maxLen) continue;
      const adjSet = topo.get(v)?.adj ?? new Set();
      for (const nb of adjSet) {
        if ((v === aIdx && nb === bIdx) || (v === bIdx && nb === aIdx))
          continue;
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          parent[nb] = v;
          if (nb === bIdx) {
            return dist[nb] + 1;
          }
          q.push(nb);
        }
      }
    }
    return 0;
  }

  detectCycle(arg1, arg2) {
    if (Array.isArray(arg1) && Array.isArray(arg2)) {
      const nodes = arg1;
      const edges = arg2;
      if (!Array.isArray(nodes) || !Array.isArray(edges)) return false;
      const adj = new Map();
      for (const n of nodes) adj.set(n.id, []);
      for (const e of edges) {
        const a = e[0],
          b = e[1];
        if (!adj.has(a) || !adj.has(b)) continue;
        adj.get(a).push(b);
        adj.get(b).push(a);
      }
      const visited = new Set();
      const stack = new Set();
      const dfs = (v, parent) => {
        visited.add(v);
        stack.add(v);
        for (const nb of adj.get(v) || []) {
          if (nb === parent) continue;
          if (!visited.has(nb)) {
            if (dfs(nb, v)) return true;
          } else if (stack.has(nb)) {
            return true;
          }
        }
        stack.delete(v);
        return false;
      };
      for (const n of nodes) {
        if (!visited.has(n.id)) {
          if (dfs(n.id, -1)) return true;
        }
      }
      return false;
    }

    const aIdx = arg1,
      bIdx = arg2;
    if (typeof aIdx !== "number" || typeof bIdx !== "number") return false;
    if (!this.topology || !this.topology.size) {
      this.initTopology();
    }
    if (!this.topology.has(aIdx) || !this.topology.has(bIdx)) return false;

    const maxDepth = Math.max(12, Math.ceil((this.nodes.length || 1) * 1.5));
    const q = [aIdx];
    const dist = new Int16Array(Math.max(1, this.nodes.length)).fill(-1);
    dist[aIdx] = 0;
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++];
      const d = dist[v];
      if (d >= maxDepth) continue;
      const adjSet = this.topology.get(v)?.adj ?? new Set();
      for (const nb of adjSet) {
        if (nb === bIdx) return true;
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          q.push(nb);
        }
      }
    }
    return false;
  }

  generateRandom(nodeCount = 5, opts = {}) {
    const seedBase = (nodeCount * 9973 + (atomCounter & 0xffff)) >>> 0;
    let lcg = seedBase;
    const rand = () => {
      lcg = (lcg * 1664525 + 1013904223) >>> 0;
      return lcg / 0x100000000;
    };

    const ringBias = opts.ringBias ?? 1.5;
    const valenceRarity = opts.valenceRarity ?? {
      // 0: 0.05, // Inert, rare
      // 1: 0.15, // Halogen-like, terminal
      // 2: 0.2, // Oxygen-like, chains/rings
      // 3: 0.25, // Nitrogen-like, branching
      // 4: 0.3, // Carbon-like, complex networks
      // 5: 0.03, // Exotic, rare
      // 6: 0.02, // Hypervalent, very rare
      // 7: 0.0, // Disabled
      0: 0.02, // Inert, rare
      1: 0.2, // Halogen-like, terminal
      2: 0.1, // Oxygen-like, chains/rings
      3: 0.05, // Nitrogen-like, branching
      4: 0.5, // Carbon-like, complex networks
      5: 0.02, // Exotic, rare
      6: 0.01, // Hypervalent, very rare
      7: 0.0, // Disabled
    };
    const enRarity = opts.enRarity ?? {
      // low: 0.4, // [1.0, 2.0]
      // medium: 0.35, // [2.0, 3.0]
      // high: 0.2, // [3.0, 3.5]
      // veryHigh: 0.05, // [3.5, 4.0]
      low: 0.7, // [1.0, 2.0]
      medium: 0.1, // [2.0, 3.0]
      high: 0.07, // [3.0, 3.5]
      veryHigh: 0.03, // [3.5, 4.0]
    };
    const radiusRarity = opts.radiusRarity ?? {
      // small: 0.5, // [0.5, 1.0]
      // medium: 0.3, // [1.0, 1.5]
      // large: 0.15, // [1.5, 2.0]
      // veryLarge: 0.05, // [2.0, 3.25]
      small: 0.7, // [0.5, 1.0]
      medium: 0.1, // [1.0, 1.5]
      large: 0.07, // [1.5, 2.0]
      veryLarge: 0.03, // [2.0, 3.25]
    };
    nodeCount = Math.max(1, Math.min(opts.sizeLimit || 12, nodeCount));

    this.nodes = [];
    this.edges = [];
    this.topology = new Map();
    this._cache = { valid: false, value: null };

    const makeTypeForIndex = (i) => {
      // Valence
      const r = rand();
      let valenceIndex;
      let cumulative = 0;
      const valenceThresholds = [0, 1, 2, 3, 4, 5, 6, 7].map(
        (v) => (cumulative += valenceRarity[v] || 0),
      );
      for (let v = 0; v < 8; v++) {
        if (r < valenceThresholds[v]) {
          valenceIndex = v;
          break;
        }
      }

      // Electronegativity
      const er = rand();
      let enValue;
      cumulative = 0;
      const enThresholds = {
        low: (cumulative += enRarity.low),
        medium: (cumulative += enRarity.medium),
        high: (cumulative += enRarity.high),
        veryHigh: (cumulative += enRarity.veryHigh),
      };
      if (er < enThresholds.low) enValue = 1.0 + rand() * 1.0;
      else if (er < enThresholds.medium) enValue = 2.0 + rand() * 1.0;
      else if (er < enThresholds.high) enValue = 3.0 + rand() * 0.5;
      else enValue = 3.5 + rand() * 0.5;

      // Radius
      const rr = rand();
      let radius;
      cumulative = 0;
      const radiusThresholds = {
        small: (cumulative += radiusRarity.small),
        medium: (cumulative += radiusRarity.medium),
        large: (cumulative += radiusRarity.large),
        veryLarge: (cumulative += radiusRarity.veryLarge),
      };
      if (rr < radiusThresholds.small) radius = 0.5 + rand() * 0.5;
      else if (rr < radiusThresholds.medium) radius = 1.0 + rand() * 0.5;
      else if (rr < radiusThresholds.large) radius = 1.5 + rand() * 0.5;
      else radius = 2.0 + rand() * 1.25;

      // --- Type Generation Schemes ---
      // Uncomment the scheme that corresponds to the active extraction scheme above.

      // -- Scheme A (Active): 4-bit EN, 2-bit Radius, 2-bit Valence --
      const valenceBits = valenceIndex & 0b11;
      const enBits = Math.floor(enValue * 3.75) & 0b1111;
      const radiusBits = Math.floor((radius - 1) / 0.75) & 0b11;
      return ((radiusBits << 6) | (enBits << 2) | valenceBits) & 0xff;

      /*
      // -- Scheme B: 3-bit EN, 3-bit Radius, 2-bit Valence --
      const valenceBits = valenceIndex & 0b11;
      const enBits = Math.floor(enValue * 1.75) & 0b111;
      const radiusBits = Math.floor((radius - 1) / 0.32) & 0b111;
      return ((radiusBits << 5) | (enBits << 2) | valenceBits) & 0xff;
      */

      /*
      // -- Scheme C: 3-bit EN, 2-bit Radius, 3-bit Valence --
      // Note: You will need to update `valenceRarity` to include values for valences 0-7.
      const valenceBits = valenceIndex & 0b111;
      const enBits = Math.floor(enValue * 1.75) & 0b111;
      const radiusBits = Math.floor((radius - 1) / 0.75) & 0b11;
      return ((radiusBits << 6) | (enBits << 3) | valenceBits) & 0xff;
      */
    };

    for (let i = 0; i < nodeCount; i++) {
      const type = makeTypeForIndex(i);
      const val = Chemical.extractValence(type);
      const hybridization = this._inferHybridization(val, 0);
      this.nodes.push({
        atomId: atomCounter++,
        type,
        id: i,
        charge: 0,
        x: ((i % 3) - 1) * 5,
        y: ((Math.floor(i / 3) % 3) - 1) * 5,
        z: ((Math.floor(i / 9) % 3) - 1) * 5,
      });
      this.topology.set(i, {
        slotsFree: val,
        adj: new Set(),
        angles: new Set(),
        torsions: new Set(),
        hybridization,
      });
    }

    const pairScore = (ia, ib) => {
      if (
        ia === ib ||
        this.edges.some(
          (e) => Chemical._edgeKey(e[0], e[1]) === Chemical._edgeKey(ia, ib),
        )
      )
        return -Infinity;

      const a = this.nodes[ia],
        b = this.nodes[ib];
      if (!a || !b) return -Infinity;

      const topoA = this.topology.get(ia);
      const topoB = this.topology.get(ib);
      if (!topoA || !topoB || topoA.slotsFree < 1 || topoB.slotsFree < 1)
        return -Infinity;

      const enDiff = Math.abs(
        Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
      );
      if (enDiff >= 2.0) return -Infinity;

      const energy = Chemical.bondEnergy(a, b, 0);
      if (energy <= 0.0) return -Infinity;

      if (!this._checkAngleConstraints(ia, ib, 0)) return -Infinity;

      const availFracA =
        topoA.slotsFree / Math.max(1, Chemical.extractValence(a.type));
      const availFracB =
        topoB.slotsFree / Math.max(1, Chemical.extractValence(b.type));
      const cycleLen = this._detectCycleBounded(ia, ib, 12);
      const closes = cycleLen > 0;
      const strainPenalty = closes && cycleLen < 6 ? 0.2 * (6 - cycleLen) : 0;
      const score =
        energy * (0.6 + (0.4 * (availFracA + availFracB)) / 2) +
        (closes ? 0.28 * ringBias : 0) -
        strainPenalty;

      return score;
    };

    // Phase A: Chain formation
    for (let i = 1; i < nodeCount; i++) {
      let best = -Infinity,
        bestIdx = -1;
      for (let j = 0; j < i; j++) {
        const sc = pairScore(i, j);
        if (sc > best || (sc === best && j < bestIdx)) {
          best = sc;
          bestIdx = j;
        }
      }
      if (bestIdx !== -1 && best > 0.22) {
        this.addEdgeIncremental(i, bestIdx, 0);
      }
    }

    // Phase B: Additional bonds
    const candidates = [];
    for (let i = 0; i < nodeCount; i++) {
      for (let j = i + 1; j < nodeCount; j++) {
        const sc = pairScore(i, j);
        if (sc > 0.18) candidates.push({ i, j, sc });
      }
    }
    candidates.sort((a, b) => b.sc - a.sc || a.i - b.i || a.j - b.j);

    for (const { i, j, sc } of candidates) {
      const topoA = this.topology.get(i);
      const topoB = this.topology.get(j);
      if (
        topoA.slotsFree > 0 &&
        topoB.slotsFree > 0 &&
        sc > (this._detectCycleBounded(i, j, 12) ? 0.16 : 0.22)
      ) {
        this.addEdgeIncremental(i, j, 0);
      }
    }

    // Prune high-degree nodes
    for (let i = 0; i < this.nodes.length; i++) {
      const topo = this.topology.get(i);
      if (topo.adj.size > 4) {
        const toRemove = [...topo.adj].slice(4);
        for (const j of toRemove) {
          this.removeEdgeIncremental(i, j);
        }
      }
    }

    this._updateAngles();
    this._cache.valid = false;
  }

  executeOpcodes(opcodes) {
    for (const op of opcodes) {
      switch (op.code) {
        case OPCODES.ADD_ATOM: {
          const type = op.params.type;
          const newAtomId = atomCounter++;
          const id = this.nodes.length;
          this.nodes.push({
            atomId: newAtomId,
            type,
            id,
            charge: 0,
            x: 0,
            y: 0,
            z: 0,
          });
          const val = Chemical.extractValence(type);
          this.topology.set(id, {
            slotsFree: val,
            adj: new Set(),
            angles: new Set(),
            hybridization: this._inferHybridization(val, 0),
          });
          this._cache.valid = false;
          break;
        }
        case OPCODES.FORM_BOND: {
          const { srcId, dstId, bondType } = op.params;
          if (
            srcId >= this.nodes.length ||
            dstId >= this.nodes.length ||
            srcId === dstId
          )
            break;
          if (
            this.edges.some(
              (e) =>
                (e[0] === srcId && e[1] === dstId) ||
                (e[0] === dstId && e[1] === srcId),
            )
          )
            break;
          const topoA = this.topology.get(srcId);
          const topoB = this.topology.get(dstId);
          if (!topoA || !topoB) break;
          const w = bondType === 0 ? 1 : bondType === 1 ? 2 : 3;
          if (topoA.slotsFree < w || topoB.slotsFree < w) break;
          const a = this.nodes[srcId],
            b = this.nodes[dstId];
          const enDiff = Math.abs(
            Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
          );
          if (enDiff < 2.0 && Chemical.bondEnergy(a, b, bondType) > 0.4) {
            this.addEdgeIncremental(srcId, dstId, bondType);
          }
          break;
        }
        case OPCODES.SET_PROPERTY: {
          const { nodeId, prop, value } = op.params;
          if (this.nodes[nodeId]) {
            this.nodes[nodeId][prop] = value;
            if (prop === "type") {
              this.initTopology();
            } else {
              this._cache.valid = false;
            }
          }
          break;
        }
      }
    }
  }

  _shortestPathLengthBounded(start, target, maxLen = 12) {
    if (start === target) return 0;
    const q = [start];
    const dist = new Int16Array(Math.max(1, this.nodes.length)).fill(-1);
    dist[start] = 0;
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++];
      const d = dist[v];
      if (d >= maxLen) continue;
      const adjSet = this.topology.get(v)?.adj ?? new Set();
      for (const nb of adjSet) {
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          if (nb === target) return dist[nb];
          q.push(nb);
        }
      }
    }
    return Infinity;
  }

  adjustCharges(a, b, bondType) {
    const enA = Chemical.extractEN(a.type);
    const enB = Chemical.extractEN(b.type);
    const enDiff = enA - enB;
    if (Math.abs(enDiff) > 0.5) {
      if (enDiff > 0) {
        a.charge = Math.max(
          a.charge - (bondType + 1),
          -Chemical.extractValence(a.type),
        );
        b.charge = Math.min(
          b.charge + (bondType + 1),
          Chemical.extractValence(b.type),
        );
      } else {
        b.charge = Math.max(
          b.charge - (bondType + 1),
          -Chemical.extractValence(b.type),
        );
        a.charge = Math.min(
          a.charge + (bondType + 1),
          Chemical.extractValence(a.type),
        );
      }
    }
    this._cache.valid = false;
  }

  _buildAdj() {
    const N = this.nodes.length;
    const idToIdx = new Map();
    const idxToNode = new Array(N);
    for (let i = 0; i < N; i++) {
      const n = this.nodes[i];
      const id = n?.id ?? n?.atomId ?? i;
      idToIdx.set(id, i);
      idxToNode[i] = n;
    }
    const adj = Array.from({ length: N }, () => []);
    const bonds = new Map();
    for (const e of this.edges) {
      const a = e[0],
        b = e[1],
        bt = e[2] ?? 0;
      if (a == null || b == null) continue;
      if (a === b || a < 0 || b < 0 || a >= N || b >= N) continue;
      adj[a].push({ to: b, bt });
      adj[b].push({ to: a, bt });
      bonds.set(Chemical._edgeKey(a, b), bt);
    }
    return { adj, bonds, idxToNode };
  }

  static _cyclesJohnson(adj) {
    const N = adj.length;
    const blocked = new Array(N).fill(false);
    const blockMap = Array.from({ length: N }, () => new Set());
    const stack = [];
    const cycles = [];
    const neighbors = (v) => adj[v].map((e) => e.to);

    function unblock(u) {
      blocked[u] = false;
      for (const w of blockMap[u]) {
        blockMap[u].delete(w);
        if (blocked[w]) unblock(w);
      }
    }

    const vertexList = [...Array(N).keys()];
    for (let sIdx = 0; sIdx < vertexList.length; sIdx++) {
      const s = vertexList[sIdx];
      const V = new Set(vertexList.slice(sIdx));
      const next = (v) => neighbors(v).filter((w) => V.has(w));
      blocked.fill(false);
      for (const set of blockMap) set.clear();
      stack.length = 0;

      function circuit(v, s) {
        let closed = false;
        stack.push(v);
        blocked[v] = true;
        for (const w of next(v)) {
          if (w === s) {
            cycles.push([...stack]);
            closed = true;
          } else if (!blocked[w]) {
            if (circuit(w, s)) closed = true;
          }
        }
        if (closed) {
          unblock(v);
        } else {
          for (const w of next(v)) {
            blockMap[w].add(v);
          }
        }
        stack.pop();
        return closed;
      }

      circuit(s, s);
    }

    const canon = [];
    for (const cyc of cycles) {
      if (cyc.length < 3) continue;
      const minPos = cyc.reduce((p, i, idx) => (i < cyc[p] ? idx : p), 0);
      const rot = [...cyc.slice(minPos), ...cyc.slice(0, minPos)];
      const rrev = [rot[0], ...rot.slice(1).reverse()];
      const best = JSON.stringify(rot) < JSON.stringify(rrev) ? rot : rrev;
      const key = best.join("-");
      canon.push({ key, nodes: best });
    }
    const seen = new Set();
    const out = [];
    for (const c of canon) {
      if (!seen.has(c.key)) {
        seen.add(c.key);
        out.push(c.nodes);
      }
    }
    return out;
  }

  static _conjugationScore(cycle, bonds, enOf) {
    const m = cycle.length;
    if (m < 3) return 0;
    let altMatches = 0;
    for (let i = 0; i < m; i++) {
      const a = cycle[i],
        b = cycle[(i + 1) % m];
      const bt = bonds.get(Chemical._edgeKey(a, b)) ?? 0;
      const par = bt > 0 ? 1 : 0;
      const prevA = cycle[(i - 1 + m) % m];
      const prevBt = bonds.get(Chemical._edgeKey(prevA, a)) ?? 0;
      const prevPar = prevBt > 0 ? 1 : 0;
      if (par !== prevPar) altMatches++;
    }
    const alternation = altMatches / m;
    const ens = cycle.map((i) => enOf(i));
    const mean = ens.reduce((s, x) => s + x, 0) / m;
    const varv = ens.reduce((s, x) => s + (x - mean) * (x - mean), 0) / m;
    const enVar = Math.min(1, varv * 4);
    const sizeBoost = m >= 5 && m <= 7 ? 1.0 : m === 6 ? 1.1 : 0.8;
    return sizeBoost * alternation * (1 - 0.6 * enVar);
  }

  generateRationalNotation() {
    if (!this?.nodes?.length) return "[X]";
    const { adj, bonds, idxToNode } = this._buildAdj();
    const N = idxToNode.length;
    if (N === 1) return Chemical._sym(idxToNode[0]);

    const main = Chemical._approxMainChain(adj, bonds);
    const inMain = new Set(main);

    const ringDigits = new Map();
    let nextDigit = 1;
    function markRing(a, b) {
      const k = Chemical._edgeKey(a, b);
      if (!ringDigits.has(k)) ringDigits.set(k, nextDigit++);
    }

    const seen = new Set();
    function dfsTree(v, p) {
      seen.add(v);
      for (const { to } of adj[v]) {
        const key = Chemical._edgeKey(v, to);
        if (to === p) continue;
        if (!seen.has(to)) dfsTree(to, v);
        else if (!ringDigits.has(key)) markRing(v, to);
      }
    }
    dfsTree(main.length ? main[0] : 0, -1);

    const used = new Set();
    const bondPref = (bt) => (bt === 1 ? "=" : bt === 2 ? "≡" : "");
    const emitBranch = (start, parent) => {
      const out = [];
      let cur = start,
        prev = parent;
      while (true) {
        if (used.has(cur)) break;
        used.add(cur);
        const sym = Chemical._sym(idxToNode[cur]);
        out.push(sym);

        for (const { to } of adj[cur]) {
          const k = Chemical._edgeKey(cur, to);
          if (!ringDigits.has(k)) continue;
          if (used.has(to)) {
            const bt = bonds.get(k) ?? 0;
            out.push(bondPref(bt) + String(ringDigits.get(k)));
          }
        }

        const nexts = adj[cur]
          .map((e) => ({
            to: e.to,
            bt: bonds.get(Chemical._edgeKey(cur, e.to)) ?? 0,
          }))
          .filter(
            (e) =>
              e.to !== prev &&
              !inMain.has(e.to) &&
              !used.has(e.to) &&
              e.bt === 0 &&
              Chemical._sym(idxToNode[e.to]) === sym,
          );

        if (nexts.length !== 1) break;
        prev = cur;
        cur = nexts[0].to;
      }
      return out.join("");
    };

    let s = "";
    for (let i = 0; i < main.length; i++) {
      const v = main[i];
      used.add(v);
      const sym = Chemical._sym(idxToNode[v]);
      s += sym;

      for (const { to } of adj[v]) {
        const k = Chemical._edgeKey(v, to);
        if (!ringDigits.has(k)) continue;
        if (used.has(to)) {
          const bt = bonds.get(k) ?? 0;
          s += bondPref(bt) + String(ringDigits.get(k));
        }
      }

      const branches = adj[v]
        .map((e) => ({
          to: e.to,
          bt: bonds.get(Chemical._edgeKey(v, e.to)) ?? 0,
        }))
        .filter((e) => !inMain.has(e.to) && !used.has(e.to));

      branches.sort((a, b) => {
        const A = Chemical._sym(idxToNode[a.to]);
        const B = Chemical._sym(idxToNode[b.to]);
        return A.localeCompare(B) || a.to - b.to;
      });

      for (const br of branches) {
        const body = emitBranch(br.to, v);
        const prefix = bondPref(br.bt);
        if (body && !/[=\(\)0-9]/.test(body) && prefix === "") {
          s += body;
        } else {
          s += `(${prefix}${body})`;
        }
      }

      if (i < main.length - 1) {
        const k = Chemical._edgeKey(v, main[i + 1]);
        const bt = bonds.get(k) ?? 0;
        s += bondPref(bt);
      }
    }

    for (let i = 0; i < N; i++) {
      if (!used.has(i)) {
        const frag = emitBranch(i, -1);
        s += `[${frag}]`;
      }
    }

    s = s.replace(/([A-Za-z]+)(\1{1,})/g, (m, unit, rest) => {
      const count = 1 + rest.length / unit.length;
      return `${unit}${count}`;
    });
    return s || "[X]";
  }

  deriveMolecularProperties() {
    if (!this?.nodes?.length) {
      return {
        notation: "[X]",
        connectivity: "none",
        motifs: [],
        resonance: 0,
        phaseAffinity: 0,
        dispersibility: 0,
        bindingSites: 0,
        fieldCoupling: 0,
        selfAssembly: 0,
        fluidity: 0,
        compatibility: 0,
        stability: 0,
        topology: "isolated",
      };
    }
    const { adj, bonds, idxToNode } = this._buildAdj();
    const N = idxToNode.length;

    if (N === 1) {
      const valence = Chemical._valenceOf(idxToNode[0]?.type ?? 0);
      return {
        notation: this.generateRationalNotation(),
        connectivity: "isolated",
        motifs: [{ type: "isolated_atom", node: 0 }],
        resonance: 0,
        phaseAffinity: 0,
        dispersibility: 1,
        bindingSites: +(valence || 0).toFixed(3),
        fieldCoupling: 0,
        selfAssembly: 0,
        fluidity: 0.8,
        compatibility: 1,
        stability: 0.3,
        topology: "isolated",
      };
    }

    if (this._cache && this._cache.valid) return this._cache.value;

    const valence = new Array(N),
      en = new Array(N),
      radius = new Array(N);
    for (let i = 0; i < N; i++) {
      const t = idxToNode[i]?.type ?? 0;
      valence[i] = Chemical._valenceOf(t);
      en[i] = Chemical._enOf(t);
      radius[i] = Chemical._radiusOf(t);
    }

    const cycles = Chemical._cyclesJohnson(adj);
    const resonance = cycles.reduce((sum, cyc) => {
      const score = Chemical._conjugationScore(cyc, bonds, (i) => en[i]);
      return sum + score;
    }, 0);

    const degreeWeighted = new Array(N).fill(0);
    const degreeSimple = new Array(N).fill(0);
    for (let v = 0; v < N; v++) {
      for (const { to } of adj[v]) {
        const bt = bonds.get(Chemical._edgeKey(v, to)) ?? 0;
        degreeWeighted[v] += bt === 0 ? 1 : bt === 1 ? 2 : 3;
        degreeSimple[v] += 1;
      }
    }

    let stability = 0;
    for (let i = 0; i < N; i++) {
      const mismatch = Math.abs(valence[i] - degreeWeighted[i]);
      stability += mismatch === 0 ? 1 : 0.3;
    }
    for (const cyc of cycles) {
      const L = cyc.length;
      if (L === 3) stability -= 0.5;
      if (L >= 8) stability -= 0.2;
    }
    stability = Math.max(0, Math.min(1, stability / N));

    let bindingSites = 0;
    for (let i = 0; i < N; i++) {
      bindingSites += Math.max(0, valence[i] - degreeWeighted[i]);
    }
    bindingSites /= Math.max(1, N);

    let enContrast = 0;
    let edgeCount = 0;
    for (let v = 0; v < N; v++) {
      for (const { to } of adj[v])
        if (v < to) {
          enContrast += Math.abs(en[v] - en[to]);
          edgeCount++;
        }
    }
    enContrast = edgeCount ? enContrast / edgeCount : 0;
    const exposure =
      (1 / N) *
      degreeWeighted.reduce(
        (s, deg, i) => s + Math.max(0, valence[i] - deg),
        0,
      );
    const fieldCoupling = Math.max(
      0,
      Math.min(1, 0.6 * enContrast + 0.4 * exposure),
    );

    const phaseAffinity = fieldCoupling;

    const sizePenalty = Math.min(1, N / 16);
    const branchiness = Math.min(1, Math.max(...degreeSimple) / 4);
    const dispersibility = Math.max(
      0,
      Math.min(
        1,
        0.5 * phaseAffinity + 0.3 * branchiness + 0.2 * (1 - sizePenalty),
      ),
    );

    let compat = 0;
    if (edgeCount) {
      let score = 0;
      for (let v = 0; v < N; v++) {
        for (const { to } of adj[v])
          if (v < to) {
            const diff = Math.abs(en[v] - en[to]);
            score += diff < 0.15 ? 1 : diff < 0.35 ? 0.6 : 0.2;
          }
      }
      compat = score / edgeCount;
    }

    const hasCycles = cycles.length > 0;
    const maxDegree = Math.max(...degreeSimple, 0);
    const fluidity = Math.max(
      0,
      Math.min(
        1,
        (N <= 6 ? 0.5 : 0.2) +
          (!hasCycles ? 0.3 : 0.0) +
          (maxDegree <= 2 ? 0.2 : 0.05) -
          (phaseAffinity > 0.7 ? 0.2 : 0),
      ),
    );

    const hubness = Math.max(0, (maxDegree - 2) / 3);
    const conj = Math.min(1, resonance);
    const selfAssembly = Math.max(0, Math.min(1, 0.5 * conj + 0.5 * hubness));

    const edgeNum = bonds.size;
    const topology = hasCycles
      ? "cyclic"
      : maxDegree >= 3
      ? "branched"
      : N > 1 && edgeNum >= N - 1
      ? "linear"
      : "isolated";
    const connectivity = topology;

    const motifs = [];
    for (let i = 0; i < N; i++)
      if (degreeSimple[i] === 1) motifs.push({ type: "terminal", node: i });
    for (let i = 0; i < N; i++)
      if (degreeSimple[i] >= 4)
        motifs.push({ type: "hub", node: i, deg: degreeSimple[i] });
    for (const cyc of cycles) {
      const cScore = Chemical._conjugationScore(cyc, bonds, (i) => en[i]);
      motifs.push({
        type: cScore > 0.5 ? "conjugated_cycle" : "cycle",
        nodes: [...cyc],
        score: +cScore.toFixed(3),
      });
    }

    const notation = this.generateRationalNotation();

    const result = {
      notation,
      connectivity,
      motifs,
      resonance: +resonance.toFixed(3),
      phaseAffinity: +phaseAffinity.toFixed(3),
      dispersibility: +dispersibility.toFixed(3),
      bindingSites: +bindingSites.toFixed(3),
      fieldCoupling: +fieldCoupling.toFixed(3),
      selfAssembly: +selfAssembly.toFixed(3),
      fluidity: +fluidity.toFixed(3),
      compatibility: +compat.toFixed(3),
      stability: +stability.toFixed(3),
      topology,
    };

    this._cache = { valid: true, value: result };
    return result;
  }

  canReactWith(other, env = { temperature: 298, light: 50 }) {
    if (!(other instanceof Chemical)) return false;

    // Quick early-exit: if either has obvious reactive sites
    const hasReactiveSites = (chem) =>
      chem.nodes.some((n, idx) => {
        const topo = chem.topology?.get(idx);
        if (topo) return topo.slotsFree > 0;
        return Chemical.getUnsaturatedSlots(n, chem.edges) > 0;
      });

    // If no reactive sites on either, but some bonds are weak -> allow fragmentation path
    const hasWeakBonds = (chem) => {
      const threshold =
        0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
      return chem.edges.some((e) => {
        const a = chem.nodes[e[0]],
          b = chem.nodes[e[1]];
        return Chemical.bondEnergy(a, b, e[2]) < threshold;
      });
    };

    if (!hasReactiveSites(this) && !hasReactiveSites(other)) {
      // allow reaction only if there are weak bonds (so fragmentation can happen)
      return (
        hasWeakBonds(this) || (other.nodes.length > 0 && hasWeakBonds(other))
      );
    }

    // Build merged temporary topology (like reactWith) but only to test feasibility
    const offset = this.nodes.length;
    const mergedNodes = [
      ...this.nodes.map((n) => ({ ...n })),
      ...other.nodes.map((n) => ({ ...n, id: n.id + offset })),
    ];
    const tempTopo = new Map();
    for (let i = 0; i < mergedNodes.length; i++) {
      const n = mergedNodes[i];
      tempTopo.set(i, {
        slotsFree: Chemical.extractValence(n.type),
        adj: new Set(),
        angles: new Set(),
      });
    }
    for (const [a, b, bt] of this.edges) {
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      if (tempTopo.has(a)) {
        tempTopo.get(a).adj.add(b);
        tempTopo.get(a).slotsFree = Math.max(0, tempTopo.get(a).slotsFree - w);
      }
      if (tempTopo.has(b)) {
        tempTopo.get(b).adj.add(a);
        tempTopo.get(b).slotsFree = Math.max(0, tempTopo.get(b).slotsFree - w);
      }
    }
    for (const [a, b, bt] of other.edges) {
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      const aa = a + offset,
        bb = b + offset;
      if (tempTopo.has(aa)) {
        tempTopo.get(aa).adj.add(bb);
        tempTopo.get(aa).slotsFree = Math.max(
          0,
          tempTopo.get(aa).slotsFree - w,
        );
      }
      if (tempTopo.has(bb)) {
        tempTopo.get(bb).adj.add(aa);
        tempTopo.get(bb).slotsFree = Math.max(
          0,
          tempTopo.get(bb).slotsFree - w,
        );
      }
    }

    // Scan candidate cross-molecule pairs
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = 0; j < other.nodes.length; j++) {
        const aIdx = i;
        const bIdx = j + offset;
        if ((tempTopo.get(aIdx)?.slotsFree ?? 0) <= 0) continue;
        if ((tempTopo.get(bIdx)?.slotsFree ?? 0) <= 0) continue;

        const a = mergedNodes[aIdx],
          b = mergedNodes[bIdx];
        if (!a || !b) continue;

        const energy = Chemical.bondEnergy(a, b, 0);
        const enDiff = Math.abs(
          Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
        );

        // looser thresholds than previously (lets feasible pairs through)
        if (energy < 0.05) continue;
        if (enDiff >= 3.0) continue;

        // geometry/topology checks using merged arrays
        if (!this._checkAngleConstraints(aIdx, bIdx, 0, mergedNodes, tempTopo))
          continue;
        if (this._checkTorsionStrain(aIdx, bIdx, tempTopo, mergedNodes))
          continue;

        // Found at least one feasible bond -> molecules can react
        return true;
      }
    }

    return false;
  }

  _checkTorsionStrain(aIdx, bIdx, topo = this.topology, nodes = this.nodes) {
    // nodes may be mergedNodes (from reactWith); topo is the companion Map
    const nodeA = nodes[aIdx];
    const nodeB = nodes[bIdx];
    if (!nodeA || !nodeB) return true; // cannot confirm safety -> assume strained (conservative)

    const aVal = Math.max(1, Chemical.extractValence(nodeA.type));
    const bVal = Math.max(1, Chemical.extractValence(nodeB.type));

    const neighA = [...(topo.get(aIdx)?.adj || [])].filter((n) => n !== bIdx);
    const neighB = [...(topo.get(bIdx)?.adj || [])].filter((n) => n !== aIdx);

    // crowding proxy: if combined neighbor count is too high relative to valences
    if (neighA.length + neighB.length > aVal + bVal - 2) return true;

    // fused small-ring/tight motif check: neighbor-to-neighbor cross-connection
    for (const na of neighA) {
      for (const nb of neighB) {
        if (topo.get(na)?.adj?.has(nb)) return true;
      }
    }

    // adjacent triangles on one center (2+ neighbor-neighbor connections) with low valence -> strained
    const checkAdjacentTriangles = (centerIdx, neighbors, val) => {
      if (neighbors.length < 2) return false;
      let pairConn = 0;
      for (let i = 0; i < neighbors.length; i++) {
        for (let j = i + 1; j < neighbors.length; j++) {
          if (topo.get(neighbors[i])?.adj?.has(neighbors[j])) pairConn++;
        }
      }
      return val <= 3 && pairConn >= 2;
    };
    if (
      checkAdjacentTriangles(aIdx, neighA, aVal) ||
      checkAdjacentTriangles(bIdx, neighB, bVal)
    )
      return true;

    return false; // no obvious torsion/steric problem
  }

  reactWith(other, env = { temperature: 298, light: 50 }) {
    if (!this.canReactWith(other, env)) {
      if (other.nodes.length === 0) {
        const threshold =
          0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
        let bondsBroken = 0;
        const newEdges = [];
        for (const e of this.edges) {
          const a = this.nodes[e[0]],
            b = this.nodes[e[1]];
          const energy = Chemical.bondEnergy(a, b, e[2]);
          if (energy < threshold) bondsBroken++;
          else newEdges.push(e);
        }
        this.edges = newEdges;
        this.initTopology();
        const fragments = this.getFragmentsFromGraph(this.nodes, this.edges);
        const products = fragments
          .map((fragNodes, idx) =>
            Chemical.fromFragment(idx, this.nodes, fragNodes, this.edges),
          )
          .filter((c) => c && c.nodes.length >= 1);
        return { products, bondsFormed: 0, bondsBroken };
      }
      return { products: [], bondsFormed: 0, bondsBroken: 0 };
    }

    const offset = this.nodes.length;
    const mergedNodes = [
      ...this.nodes.map((n) => ({ ...n })),
      ...other.nodes.map((n) => ({ ...n, id: n.id + offset })),
    ];
    const mergedEdges = [
      ...this.edges.map((e) => [...e]),
      ...other.edges.map((e) => [e[0] + offset, e[1] + offset, e[2]]),
    ];

    let bondsFormed = 0;
    let bondsBroken = 0;

    const tempTopo = new Map();
    for (let i = 0; i < mergedNodes.length; i++) {
      const n = mergedNodes[i];
      tempTopo.set(i, {
        slotsFree: Chemical.extractValence(n.type),
        adj: new Set(),
        angles: new Set(),
        hybridization: this._inferHybridization(
          Chemical.extractValence(n.type),
          0,
        ),
      });
    }
    for (const [a, b, bt] of mergedEdges) {
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      if (tempTopo.has(a)) {
        tempTopo.get(a).adj.add(b);
        tempTopo.get(a).slotsFree = Math.max(0, tempTopo.get(a).slotsFree - w);
      }
      if (tempTopo.has(b)) {
        tempTopo.get(b).adj.add(a);
        tempTopo.get(b).slotsFree = Math.max(0, tempTopo.get(b).slotsFree - w);
      }
    }

    const bondCandidates = [];
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = 0; j < other.nodes.length; j++) {
        const aIdx = i,
          bIdx = j + offset;
        const a = mergedNodes[aIdx],
          b = mergedNodes[bIdx];
        if (
          tempTopo.get(aIdx)?.slotsFree > 0 &&
          tempTopo.get(bIdx)?.slotsFree > 0
        ) {
          const energy = Chemical.bondEnergy(a, b, 0);
          const enDiff = Math.abs(
            Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
          );
          if (
            energy > 0.05 &&
            enDiff < 2.5 &&
            this._checkAngleConstraints(aIdx, bIdx, 0, mergedNodes, tempTopo)
          ) {
            const cycleLen = this._detectCycleBounded(aIdx, bIdx, 12, tempTopo);
            const torsionStrain = this._checkTorsionStrain(
              aIdx,
              bIdx,
              tempTopo,
            );
            // if (!torsionStrain && (!cycleLen || cycleLen >= 3)) {
            if ( (!cycleLen || cycleLen >= 3)) {
              // Entropy penalty based on molecule size
              const sizePenalty =
                Math.min(1, (this.nodes.length + other.nodes.length) / 12) *
                0.00;
              // Kinetic proxy: penalize based on local crowding (degree and radius)
              const topoA = tempTopo.get(aIdx),
                topoB = tempTopo.get(bIdx);
              const crowdingPenalty =
                (topoA.adj.size + topoB.adj.size) * 0.1 +
                (Chemical.extractRadius(a.type) +
                  Chemical.extractRadius(b.type)) *
                  0.05;
              // Cycle penalty to avoid strained rings
              const cyclePenalty =
                cycleLen > 0 && cycleLen < 6 ? 0.1 * (6 - cycleLen) : 0;
              bondCandidates.push({
                aIdx,
                bIdx,
                energy: energy - sizePenalty - crowdingPenalty - cyclePenalty,
              });
            }
          }
        }
      }
    }

    bondCandidates.sort((a, b) => b.energy - a.energy);
    const energyThreshold =
      0.05 * (env.temperature / 298) * (1 + env.light / 200);

    for (const candidate of bondCandidates) {
      if (candidate.energy < energyThreshold) break; // Stop if energy falls below threshold
      const { aIdx, bIdx } = candidate;
      mergedEdges.push([aIdx, bIdx, 0]);
      tempTopo.get(aIdx).adj.add(bIdx);
      tempTopo.get(bIdx).adj.add(aIdx);
      tempTopo.get(aIdx).slotsFree = Math.max(
        0,
        tempTopo.get(aIdx).slotsFree - 1,
      );
      tempTopo.get(bIdx).slotsFree = Math.max(
        0,
        tempTopo.get(bIdx).slotsFree - 1,
      );
      bondsFormed++;
      this.adjustCharges(mergedNodes[aIdx], mergedNodes[bIdx], 0);
      // Update topology for next candidate to reflect crowding
      for (const [i, topo] of tempTopo) {
        topo.hybridization = this._inferHybridization(
          Chemical.extractValence(mergedNodes[i].type),
          topo.adj.size,
        );
      }
    }

    const threshold = 0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
    for (let k = mergedEdges.length - 1; k >= 0; k--) {
      const e = mergedEdges[k];
      const a = mergedNodes[e[0]],
        b = mergedNodes[e[1]];
      const energy = Chemical.bondEnergy(a, b, e[2]);
      if (energy < threshold && bondsFormed > 0) {
        mergedEdges.splice(k, 1);
        bondsBroken++;
        tempTopo.get(e[0]).adj.delete(e[1]);
        tempTopo.get(e[1]).adj.delete(e[0]);
        tempTopo.get(e[0]).slotsFree = Math.max(
          0,
          tempTopo.get(e[0]).slotsFree + (e[2] === 0 ? 1 : e[2] === 1 ? 2 : 3),
        );
        tempTopo.get(e[1]).slotsFree = Math.max(
          0,
          tempTopo.get(e[1]).slotsFree + (e[2] === 0 ? 1 : e[2] === 1 ? 2 : 3),
        );
      }
    }

    for (let i = 0; i < mergedNodes.length; i++) {
      const topo = tempTopo.get(i);
      if (topo.adj.size > 4) {
        const toRemove = [...topo.adj].slice(4);
        for (const j of toRemove) {
          const edgeIdx = mergedEdges.findIndex(
            (e) => Chemical._edgeKey(e[0], e[1]) === Chemical._edgeKey(i, j),
          );
          if (edgeIdx !== -1) {
            const bt = mergedEdges[edgeIdx][2];
            mergedEdges.splice(edgeIdx, 1);
            bondsBroken++;
            topo.adj.delete(j);
            tempTopo.get(j).adj.delete(i);
            topo.slotsFree = Math.max(
              0,
              topo.slotsFree + (bt === 0 ? 1 : bt === 1 ? 2 : 3),
            );
            tempTopo.get(j).slotsFree = Math.max(
              0,
              tempTopo.get(j).slotsFree + (bt === 0 ? 1 : bt === 1 ? 2 : 3),
            );
          }
        }
      }
    }

    const fragments = this.getFragmentsFromGraph(mergedNodes, mergedEdges);
    const products = fragments
      .map((fragNodes, idx) =>
        Chemical.fromFragment(idx, mergedNodes, fragNodes, mergedEdges),
      )
      .filter((c) => c && c.nodes.length >= 1);
    console.log("results", products, bondsFormed, bondsBroken);

    return { products, bondsFormed, bondsBroken };
  }

  getFragmentsFromGraph(nodes, edges) {
    const adj = new Map();
    nodes.forEach((n) => adj.set(n.id, []));
    edges.forEach(([a, b]) => {
      if (adj.has(a)) adj.get(a).push(b);
      if (adj.has(b)) adj.get(b).push(a);
    });
    const visited = new Set();
    const frags = [];
    for (const n of nodes) {
      if (visited.has(n.id)) continue;
      const stack = [n.id],
        comp = [];
      visited.add(n.id);
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        for (const nb of adj.get(cur) || []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
      if (comp.length >= 1) frags.push(comp);
    }
    return frags;
  }

  static fromFragment(id, allNodes, nodeIds, allEdges) {
    const idMap = new Map();
    nodeIds.forEach((nid, i) => idMap.set(nid, i));
    const nodes = nodeIds
      .map((nid) => allNodes.find((n) => n.id === nid))
      .filter((n) => n);
    if (!nodes.length) return null;
    const edges = allEdges
      .filter(([a, b]) => idMap.has(a) && idMap.has(b))
      .map(([a, b, t]) => [idMap.get(a), idMap.get(b), t]);
    const chem = new Chemical(id);
    chem.nodes = nodes.map((n, i) => ({ ...n, id: i }));
    chem.edges = edges;
    chem.initTopology();
    return chem;
  }

  getMeshData() {
    return {
      nodes: this.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        x: n.x || 0,
        y: n.y || 0,
        z: n.z || 0,
        charge: n.charge || 0,
      })),
      edges: this.edges.map((e) => ({ a: e[0], b: e[1], type: e[2] })),
    };
  }

  setPosition(pos) {
    this.position = { ...pos };
  }

  getAtomLabel(node) {
    const usedValence = Chemical.getUsedValence(node, this.edges);
    return {
      type: Chemical.getAtomSymbol(node),
      valence: Chemical.extractValence(node.type),
      usedValence,
      charge: node.charge || 0,
    };
  }

  static getNodeColor(n) {
    const en = Chemical.extractEN(n.type);
    const charge = n.charge || 0;
    const r = Math.min(1, en / 4 + (charge > 0 ? charge * 0.2 : 0));
    const g = Math.min(1, Chemical.extractValence(n.type) / 4);
    const b = Math.min(
      1,
      Chemical.extractRadius(n.type) / 2.5 + (charge < 0 ? -charge * 0.2 : 0),
    );
    return [r, g, b];
  }

  static _approxMainChain(adj, bonds) {
    const N = adj.length;
    if (N === 0) return [];
    const singles = (v) =>
      adj[v]
        .filter((e) => (bonds.get(Chemical._edgeKey(v, e.to)) ?? 0) === 0)
        .map((e) => e.to);
    function bfs(start) {
      const q = [start];
      const dist = new Array(N).fill(-1);
      const parent = new Array(N).fill(-1);
      dist[start] = 0;
      let last = start;
      while (q.length) {
        const v = q.shift();
        last = v;
        for (const w of singles(v))
          if (dist[w] === -1) {
            dist[w] = dist[v] + 1;
            parent[w] = v;
            q.push(w);
          }
      }
      return { last, dist, parent };
    }
    const anyStart = 0;
    const a = bfs(anyStart).last;
    const b = bfs(a);
    const chain = [];
    let cur = b.last;
    if (b.dist[cur] === -1) return [];
    while (cur !== -1) {
      chain.push(cur);
      cur = b.parent[cur];
    }
    return chain.reverse();
  }

  findReactivePairs(other, env = {}) {
    const pairs = [];
    const reactiveNodes1 = this.nodes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => Chemical.getUnsaturatedSlots(n, this.edges) > 0);
    const reactiveNodes2 = other.nodes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => Chemical.getUnsaturatedSlots(n, other.edges) > 0);

    for (const n1 of reactiveNodes1) {
      for (const n2 of reactiveNodes2) {
        const energy = Chemical.bondEnergy(n1.n, n2.n);
        const enDiff = Math.abs(
          Chemical.extractEN(n1.n.type) - Chemical.extractEN(n2.n.type),
        );
        if (energy > 0.01 && enDiff < 5.0) {
          pairs.push({ src: n1.i, dst: n2.i, score: energy });
        }
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    return pairs;
  }
}
