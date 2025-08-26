// chemical.js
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
    this.topology = new Map(); // atomId/index -> { slotsFree, adj: Set(index) }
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
    return (type & 0b00000011) + 1; // 2 bits: 1-4 valence
  }

  static extractEN(type) {
    return ((type >> 2) & 0b00001111) / 3.75; // 4 bits: 0-4 electronegativity
  }

  static extractRadius(type) {
    return ((type >> 6) & 0b00000011) * 0.5 + 1; // 2 bits: 1-2.5 radius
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
      (1 / (1 + polarity * 1.2)) * (1 / (1 + steric * 0.3)) * (bondOrder + 1)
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
    // Two-letter deterministic symbol derived from 8-bit type:
    // First char: A-Z (high-part), Second char: a-z (low-part).
    // Covers 26*26 = 676 variants, readable and stable.
    if (!node) return "Xx";
    const t = (node.type ?? 0) & 0xff;
    const high = Math.floor(t / 16) % 26; // 0..15 mapped into first letters A..P (but modulo 26 keeps it safe)
    const low = t % 26; // 0..25 => a..z
    const first = String.fromCharCode(65 + high);
    const second = String.fromCharCode(97 + low);
    return `${first}${second}`;
  }

  static _sym(n) {
    if (
      typeof Chemical.getAtomSymbol === "function" &&
      Chemical.getAtomSymbol !== Chemical.getAtomSymbol
    ) {
      // defensive but fallback
    }
    return String(n.type ?? "X");
  }

  // -----------------------
  // Topology incremental helpers
  // -----------------------
  // Initialize topology structures for all nodes (call after nodes set or fragment created)
  initTopology() {
    this.topology = new Map();
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const val = Chemical.extractValence(node.type);
      // slotsFree = valence (we track as integer)
      this.topology.set(i, { slotsFree: val, adj: new Set() });
    }
    // populate from edges
    for (const [a, b, bt] of this.edges) {
      if (!this.topology.has(a) || !this.topology.has(b)) continue;
      this.topology.get(a).adj.add(b);
      this.topology.get(b).adj.add(a);
      // we don't decrement slotsFree here because we assume edges already reflect used valence,
      // so recompute slotsFree by subtracting weighted degree:
    }
    // Recompute slotsFree from edges (weighted)
    for (let i = 0; i < this.nodes.length; i++) {
      let used = 0;
      for (const nb of this.topology.get(i)?.adj ?? []) {
        const key = Chemical._edgeKey(i, nb);
        // find bond order in edges array
        const e = this.edges.find((ee) => {
          const k = Chemical._edgeKey(ee[0], ee[1]);
          return k === key;
        });
        const bt = e ? e[2] : 0;
        used += bt === 0 ? 1 : bt === 1 ? 2 : 3;
      }
      const val = Chemical.extractValence(this.nodes[i].type);
      const slotsFree = Math.max(0, val - used);
      const topo = this.topology.get(i);
      if (topo) topo.slotsFree = slotsFree;
    }
    this._cache.valid = false;
  }

  // Edge addition: call to add physical edge and update topology incrementally
  // Add a bond using virtual-slot geometry bias. Returns true if bond was created.
  addEdgeIncremental(aIdx, bIdx, bt = 0) {
    if (aIdx === bIdx) return false;
    if (
      aIdx < 0 ||
      bIdx < 0 ||
      aIdx >= this.nodes.length ||
      bIdx >= this.nodes.length
    )
      return false;

    if (
      this.edges.some(
        (e) =>
          (e[0] === aIdx && e[1] === bIdx) || (e[0] === bIdx && e[1] === aIdx),
      )
    )
      return false;

    const aNode = this.nodes[aIdx];
    const bNode = this.nodes[bIdx];

    const valA = Chemical.extractValence(aNode.type);
    const valB = Chemical.extractValence(bNode.type);
    const freeA = (aNode.slots || []).filter((s) => !s.used).length;
    const freeB = (bNode.slots || []).filter((s) => !s.used).length;

    if (!freeA || !freeB) return false;

    // EN filter
    if (
      Math.abs(
        Chemical.extractEN(aNode.type) - Chemical.extractEN(bNode.type),
      ) >= 2
    )
      return false;

    // Geometry: find best anti-parallel slot pair
    let best = null,
      bestAlign = -Infinity;
    for (let i = 0; i < valA; i++) {
      const sa = aNode.slots[i];
      if (sa.used) continue;
      for (let j = 0; j < valB; j++) {
        const sb = bNode.slots[j];
        if (sb.used) continue;
        const dot =
          sa.vec[0] * sb.vec[0] + sa.vec[1] * sb.vec[1] + sa.vec[2] * sb.vec[2];
        const align = (1 - dot) / 2;
        if (align > bestAlign) {
          bestAlign = align;
          best = { ia: i, ib: j, align };
        }
      }
    }

    if (!best) return false;

    const baseEnergy = Chemical.bondEnergy(aNode, bNode, bt);
    const effectiveEnergy =
      baseEnergy * (1 + Math.pow(bestAlign, 1.8) * 1.4) +
      (this.detectCycle(aIdx, bIdx) ? 0.3 : 0);
    if (effectiveEnergy < 0.22) return false;

    // Commit edge
    this.edges.push([aIdx, bIdx, bt]);
    aNode.slots[best.ia].used = true;
    bNode.slots[best.ib].used = true;

    // Update topology incrementally
    if (!this.topology) this.topology = new Map();
    if (!this.topology.has(aIdx))
      this.topology.set(aIdx, { slotsFree: 0, adj: new Set() });
    if (!this.topology.has(bIdx))
      this.topology.set(bIdx, { slotsFree: 0, adj: new Set() });
    this.topology.get(aIdx).adj.add(bIdx);
    this.topology.get(bIdx).adj.add(aIdx);
    this.topology.get(aIdx).slotsFree = Math.max(
      0,
      valA - aNode.slots.filter((s) => s.used).length,
    );
    this.topology.get(bIdx).slotsFree = Math.max(
      0,
      valB - bNode.slots.filter((s) => s.used).length,
    );

    this.adjustCharges(aNode, bNode, bt);
    if (!this._cache) this._cache = { valid: false, value: null };
    this._cache.valid = false;
    return true;
  }

  // Edge removal: remove from edges array and update topology
  removeEdgeIncremental(aIdx, bIdx) {
    const key = Chemical._edgeKey(aIdx, bIdx);
    const i = this.edges.findIndex(
      (e) => Chemical._edgeKey(e[0], e[1]) === key,
    );
    if (i === -1) return false;
    const [aa, bb, bt] = this.edges[i];
    this.edges.splice(i, 1);

    if (this.topology.has(aa)) {
      this.topology.get(aa).adj.delete(bb);
      // restore slots: increment slotsFree by weight but bounded by valence
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      const val = Chemical.extractValence(this.nodes[aa].type);
      this.topology.get(aa).slotsFree = Math.min(
        val,
        this.topology.get(aa).slotsFree + w,
      );
    }
    if (this.topology.has(bb)) {
      this.topology.get(bb).adj.delete(aa);
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      const val = Chemical.extractValence(this.nodes[bb].type);
      this.topology.get(bb).slotsFree = Math.min(
        val,
        this.topology.get(bb).slotsFree + w,
      );
    }

    this._cache.valid = false;
    return true;
  }

  // Bounded BFS to detect whether adding edge (a,b) closes a small cycle <= maxLen
  _detectCycleBounded(aIdx, bIdx, maxLen = 12) {
    // BFS from a to find b without using the direct link (we assume edge already exists in edges array
    // but since we call this after adding, we need to temporarily ignore the direct adjacency between a and b)
    const q = [aIdx];
    const dist = new Int16Array(this.nodes.length).fill(-1);
    dist[aIdx] = 0;
    const parent = new Int32Array(this.nodes.length).fill(-1);
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++];
      const d = dist[v];
      if (d >= maxLen) continue;
      const adjSet = this.topology.get(v)?.adj ?? new Set();
      for (const nb of adjSet) {
        // ignore direct edge if v==aIdx and nb==bIdx (the newly added edge)
        if ((v === aIdx && nb === bIdx) || (v === bIdx && nb === aIdx))
          continue;
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          parent[nb] = v;
          if (nb === bIdx) {
            // found path a..b without the direct edge -> cycle exists
            const path = [];
            let cur = bIdx;
            while (cur !== -1) {
              path.push(cur);
              if (cur === aIdx) break;
              cur = parent[cur];
            }
            // path length = dist[bIdx], cycle length = path length + 1
            return path.length + 0 > 0; // true
          }
          q.push(nb);
        }
      }
    }
    return false;
  }

  detectCycle(arg1, arg2) {
    // Legacy mode: (nodes, edges)
    if (Array.isArray(arg1) && Array.isArray(arg2)) {
      const nodes = arg1;
      const edges = arg2;
      if (!Array.isArray(nodes) || !Array.isArray(edges)) return false;
      // Build adjacency map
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

    // Closure-check mode: (aIdx, bIdx)
    const aIdx = arg1,
      bIdx = arg2;
    if (typeof aIdx !== "number" || typeof bIdx !== "number") return false;
    if (!this.topology || !this.topology.size) {
      // fallback build from edges if topology missing
      this.initTopology();
    }
    if (!this.topology.has(aIdx) || !this.topology.has(bIdx)) return false;

    // BFS limited by maxDepth to avoid pathological searches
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
        if (nb === bIdx) return true; // found path: adding a-b would close a cycle
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          q.push(nb);
        }
      }
    }
    return false;
  }
generateRandom(nodeCount = 5, opts = {}) {
  // Deterministic pseudo-random generator (LCG)
  const seedBase = (nodeCount * 9973 + (atomCounter & 0xffff)) >>> 0;
  let lcg = seedBase;
  const rand = () => {
    // Simple 32-bit LCG
    lcg = (lcg * 1664525 + 1013904223) >>> 0;
    return (lcg / 0x100000000);
  };

  const ringBias = typeof opts.ringBias === "number" ? opts.ringBias : 1.0;
  const alignWeight = typeof opts.alignWeight === "number" ? opts.alignWeight : 1.2;

  nodeCount = Math.max(1, Math.min(opts.sizeLimit || 12, nodeCount));

  // clear previous
  this.nodes = [];
  this.edges = [];
  this.topology = new Map();
  this._cache = { valid: false, value: null };

  // templates for virtual slot geometry (based on valence)
  const SLOT_TEMPLATES = {
    1: [[0, 0, 1]],
    2: [
      [1, 0, 0],
      [-1, 0, 0],
    ],
    3: [
      [1, 0, 0],
      [-0.5, 0.8660254037844386, 0],
      [-0.5, -0.8660254037844386, 0],
    ],
    4: [
      [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
      [0.5773502691896258, -0.5773502691896258, -0.5773502691896258],
      [-0.5773502691896258, 0.5773502691896258, -0.5773502691896258],
      [-0.5773502691896258, -0.5773502691896258, 0.5773502691896258],
    ],
  };

  // Deterministic type assignment per node index
  const makeTypeForIndex = (i) => {
    // Use pseudo-rand but deterministic; bias towards common valences
    const r = rand();
    let valenceIndex;
    if (r < 0.5) valenceIndex = 3; // valence 4
    else if (r < 0.85) valenceIndex = 0; // valence 1
    else if (r < 0.95) valenceIndex = 1; // valence 2
    else valenceIndex = 2; // valence 3

    // en deterministic
    const er = rand();
    let enValue;
    if (er < 0.6) enValue = 2.0 + rand() * 1.0;
    else if (er < 0.9) enValue = 3.0 + rand() * 0.5;
    else enValue = 3.5 + rand() * 0.5;

    // radius deterministic
    const rr = rand();
    let radius;
    if (rr < 0.8) radius = 0.6 + rand() * 0.4;
    else if (rr < 0.95) radius = 1.0 + rand() * 0.5;
    else radius = 0.3 + rand() * 0.3;

    const valenceBits = valenceIndex & 0b11;
    const enBits = Math.floor(enValue * 3.75) & 0b1111;
    const radiusBits = Math.floor((radius - 1) / 0.5) & 0b11;
    return ((radiusBits << 6) | (enBits << 2) | valenceBits) & 0xff;
  };

  // create nodes with deterministic encoded types & slots
  for (let i = 0; i < nodeCount; i++) {
    const type = makeTypeForIndex(i);
    const atom = {
      atomId: atomCounter++,
      type,
      id: i,
      charge: 0,
      x: ((i % 3) - 1) * 5,
      y: ((Math.floor(i / 3) % 3) - 1) * 5,
      z: ((Math.floor(i / 9) % 3) - 1) * 5,
      slots: null,
    };
    // init slots template from valence
    const val = Chemical.extractValence(type);
    const vecs = SLOT_TEMPLATES[val] || SLOT_TEMPLATES[4];
    atom.slots = [];
    for (let s = 0; s < val; s++) {
      atom.slots.push({ vec: vecs[s % vecs.length].slice(), used: false });
    }
    this.nodes.push(atom);
    this.topology.set(i, { slotsFree: val, adj: new Set() });
  }

  // helper: compute best alignment score & effective energy for a pair (ia, ib)
  const pairScore = (ia, ib) => {
    // no self or already connected
    if (ia === ib) return -Infinity;
    if (
      this.edges.some(
        (e) => (e[0] === ia && e[1] === ib) || (e[0] === ib && e[1] === ia)
      )
    )
      return -Infinity;

    const A = this.nodes[ia], B = this.nodes[ib];
    if (!A || !B) return -Infinity;

    // EN incompatibility hard fail
    const enDiff = Math.abs(Chemical.extractEN(A.type) - Chemical.extractEN(B.type));
    if (enDiff >= 2.0) return -Infinity;

    // base energy
    const baseE = Chemical.bondEnergy(A, B, 0);
    if (baseE <= 0.0) return -Infinity;

    // free slots
    const aFree = (A.slots || []).filter(s => !s.used);
    const bFree = (B.slots || []).filter(s => !s.used);
    if (!aFree.length || !bFree.length) return -Infinity;

    // best alignment (anti-parallel preferred)
    let bestAlign = -Infinity;
    for (const sa of aFree) {
      for (const sb of bFree) {
        const dot = sa.vec[0]*sb.vec[0] + sa.vec[1]*sb.vec[1] + sa.vec[2]*sb.vec[2];
        // align in 0..1, where 1 means anti-parallel (dot=-1)
        const align = (1 - dot) / 2;
        if (align > bestAlign) bestAlign = align;
      }
    }
    bestAlign = Math.max(0, bestAlign);

    // availability fraction: penalize near-saturated nodes
    const availFracA = aFree.length / Math.max(1, Chemical.extractValence(A.type));
    const availFracB = bFree.length / Math.max(1, Chemical.extractValence(B.type));
    const availFactor = 0.5*(availFracA + availFracB);

    // amplify alignment strongly (geometry-first)
    const alignFactor = (0.35 * Math.pow(bestAlign, 2) + 0.65 * bestAlign) * alignWeight;

    // cycle closure bonus if connecting creates a short cycle (detectCycle uses current topology)
    // Use a bounded path search to determine whether a path exists between ia and ib.
    const closes = this.detectCycle(ia, ib);
    const cycleBonus = closes ? 0.28 * ringBias : 0;

    // effective score value
    const effective = baseE * (1 + alignFactor * (0.6 + 0.4 * availFactor)) + cycleBonus;

    // return numeric score (higher is better)
    return effective;
  };

  // Phase A: sequential attach for each new node i to best earlier node j (deterministic)
  for (let i = 1; i < this.nodes.length; i++) {
    let best = -Infinity, bestIdx = -1;
    for (let j = 0; j < i; j++) {
      const sc = pairScore(i, j);
      if (sc > best || (sc === best && j < bestIdx)) {
        best = sc; bestIdx = j;
      }
    }
    if (bestIdx !== -1 && best > 0.22) {
      this.addEdgeIncremental(i, bestIdx, 0);
    }
  }

  // Phase B: global candidate ranking (deterministic list sorted by score then indices)
  const candidates = [];
  for (let i = 0; i < this.nodes.length; i++) {
    for (let j = i + 1; j < this.nodes.length; j++) {
      const sc = pairScore(i, j);
      if (sc > 0.18) candidates.push({ i, j, sc });
    }
  }
  candidates.sort((A,B) => {
    if (B.sc !== A.sc) return B.sc - A.sc;
    if (A.i !== B.i) return A.i - B.i;
    return A.j - B.j;
  });

  // Phase C: greedily commit best-scored edges while slots exist
  for (const c of candidates) {
    // check current availability
    const A = this.nodes[c.i], B = this.nodes[c.j];
    const aHas = (A.slots || []).some(s => !s.used);
    const bHas = (B.slots || []).some(s => !s.used);
    if (!aHas || !bHas) continue;
    // recompute score at commit-time
    const scNow = pairScore(c.i, c.j);
    const closes = this.detectCycle(c.i, c.j);
    const threshold = closes ? 0.16 : 0.22;
    if (scNow > threshold) {
      this.addEdgeIncremental(c.i, c.j, 0);
    }
  }

  // finalize topology slotsFree counts
  for (let i = 0; i < this.nodes.length; i++) {
    const node = this.nodes[i];
    const used = (node.slots || []).reduce((s,it) => s + (it.used ? 1 : 0), 0);
    const val = Chemical.extractValence(node.type);
    if (!this.topology.has(i)) this.topology.set(i, { slotsFree: Math.max(0, val - used), adj: new Set() });
    else {
      this.topology.get(i).slotsFree = Math.max(0, val - used);
      // make sure adj reflects edges
      this.topology.get(i).adj = new Set([...(this.topology.get(i).adj || new Set())]);
    }
  }

  // ensure topology.adj sets are complete (sometimes addEdgeIncremental already did it)
  for (const e of this.edges) {
    const a = e[0], b = e[1];
    if (!this.topology.has(a)) this.topology.set(a, { slotsFree: Chemical.extractValence(this.nodes[a].type), adj: new Set() });
    if (!this.topology.has(b)) this.topology.set(b, { slotsFree: Chemical.extractValence(this.nodes[b].type), adj: new Set() });
    this.topology.get(a).adj.add(b);
    this.topology.get(b).adj.add(a);
  }

  // invalidate cache
  this._cache.valid = false;
}

  // -----------------------
  // OpCodes
  // -----------------------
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
          // init topology entry for this new index
          const val = Chemical.extractValence(type);
          this.topology.set(id, { slotsFree: val, adj: new Set() });
          this._cache.valid = false;
          break;
        }
        case OPCODES.FORM_BOND: {
          const { srcId, dstId, bondType } = op.params;
          // bounds check
          if (
            srcId >= this.nodes.length ||
            dstId >= this.nodes.length ||
            srcId === dstId
          )
            break;
          // check existing edge
          if (
            this.edges.some(
              (e) =>
                (e[0] === srcId && e[1] === dstId) ||
                (e[0] === dstId && e[1] === srcId),
            )
          )
            break;
          // check slots using topology (if topology missing, build it)
          if (!this.topology || this.topology.size === 0) this.initTopology();
          const topoA = this.topology.get(srcId);
          const topoB = this.topology.get(dstId);
          if (!topoA || !topoB) break;
          const w = bondType === 0 ? 1 : bondType === 1 ? 2 : 3;
          if (topoA.slotsFree < w || topoB.slotsFree < w) break;
          // energy/EN check to preserve earlier semantics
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
          // setting arbitrary property on node
          const { nodeId, prop, value } = op.params;
          if (this.nodes[nodeId]) {
            this.nodes[nodeId][prop] = value;
            // if charge or type changed, topology/ cache may need invalidation
            if (prop === "type") {
              // changing type affects valence -> rebuild topology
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

  // -----------------------
  // Generate random molecule (slot-based incremental)
  // -----------------------
  // --------- Replace generateRandom(...) method with this ---------
  /**
   * Deterministic generator that builds geometry-aware molecules.
   * - No uncontrolled Math.random side-effects: uses a tiny LCG seeded from (nodeCount + atomCounter).
   * - Strong geometry alignment bias via slot templates and dot-product alignment.
   * - Strict EN and bond-energy constraints preserved.
   *
   * Usage: this.generateRandom(nodeCount)
   */
  generateRandom(nodeCount = 5, opts = {}) {
    // Deterministic pseudo-random generator (LCG)
    const seedBase = (nodeCount * 9973 + (atomCounter & 0xffff)) >>> 0;
    let lcg = seedBase;
    const rand = () => {
      // Simple 32-bit LCG
      lcg = (lcg * 1664525 + 1013904223) >>> 0;
      return lcg / 0x100000000;
    };

    const ringBias = typeof opts.ringBias === "number" ? opts.ringBias : 1.0;
    const alignWeight =
      typeof opts.alignWeight === "number" ? opts.alignWeight : 1.2;

    nodeCount = Math.max(1, Math.min(opts.sizeLimit || 12, nodeCount));

    // clear previous
    this.nodes = [];
    this.edges = [];
    this.topology = new Map();
    this._cache = { valid: false, value: null };

    // templates for virtual slot geometry (based on valence)
    const SLOT_TEMPLATES = {
      1: [[0, 0, 1]],
      2: [
        [1, 0, 0],
        [-1, 0, 0],
      ],
      3: [
        [1, 0, 0],
        [-0.5, 0.8660254037844386, 0],
        [-0.5, -0.8660254037844386, 0],
      ],
      4: [
        [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
        [0.5773502691896258, -0.5773502691896258, -0.5773502691896258],
        [-0.5773502691896258, 0.5773502691896258, -0.5773502691896258],
        [-0.5773502691896258, -0.5773502691896258, 0.5773502691896258],
      ],
    };

    // Deterministic type assignment per node index
    const makeTypeForIndex = (i) => {
      // Use pseudo-rand but deterministic; bias towards common valences
      const r = rand();
      let valenceIndex;
      if (r < 0.5) valenceIndex = 3; // valence 4
      else if (r < 0.85) valenceIndex = 0; // valence 1
      else if (r < 0.95) valenceIndex = 1; // valence 2
      else valenceIndex = 2; // valence 3

      // en deterministic
      const er = rand();
      let enValue;
      if (er < 0.6) enValue = 2.0 + rand() * 1.0;
      else if (er < 0.9) enValue = 3.0 + rand() * 0.5;
      else enValue = 3.5 + rand() * 0.5;

      // radius deterministic
      const rr = rand();
      let radius;
      if (rr < 0.8) radius = 0.6 + rand() * 0.4;
      else if (rr < 0.95) radius = 1.0 + rand() * 0.5;
      else radius = 0.3 + rand() * 0.3;

      const valenceBits = valenceIndex & 0b11;
      const enBits = Math.floor(enValue * 3.75) & 0b1111;
      const radiusBits = Math.floor((radius - 1) / 0.5) & 0b11;
      return ((radiusBits << 6) | (enBits << 2) | valenceBits) & 0xff;
    };

    // create nodes with deterministic encoded types & slots
    for (let i = 0; i < nodeCount; i++) {
      const type = makeTypeForIndex(i);
      const atom = {
        atomId: atomCounter++,
        type,
        id: i,
        charge: 0,
        x: ((i % 3) - 1) * 5,
        y: ((Math.floor(i / 3) % 3) - 1) * 5,
        z: ((Math.floor(i / 9) % 3) - 1) * 5,
        slots: null,
      };
      // init slots template from valence
      const val = Chemical.extractValence(type);
      const vecs = SLOT_TEMPLATES[val] || SLOT_TEMPLATES[4];
      atom.slots = [];
      for (let s = 0; s < val; s++) {
        atom.slots.push({ vec: vecs[s % vecs.length].slice(), used: false });
      }
      this.nodes.push(atom);
      this.topology.set(i, { slotsFree: val, adj: new Set() });
    }

    // helper: compute best alignment score & effective energy for a pair (ia, ib)
    const pairScore = (ia, ib) => {
      // no self or already connected
      if (ia === ib) return -Infinity;
      if (
        this.edges.some(
          (e) => (e[0] === ia && e[1] === ib) || (e[0] === ib && e[1] === ia),
        )
      )
        return -Infinity;

      const A = this.nodes[ia],
        B = this.nodes[ib];
      if (!A || !B) return -Infinity;

      // EN incompatibility hard fail
      const enDiff = Math.abs(
        Chemical.extractEN(A.type) - Chemical.extractEN(B.type),
      );
      if (enDiff >= 2.0) return -Infinity;

      // base energy
      const baseE = Chemical.bondEnergy(A, B, 0);
      if (baseE <= 0.0) return -Infinity;

      // free slots
      const aFree = (A.slots || []).filter((s) => !s.used);
      const bFree = (B.slots || []).filter((s) => !s.used);
      if (!aFree.length || !bFree.length) return -Infinity;

      // best alignment (anti-parallel preferred)
      let bestAlign = -Infinity;
      for (const sa of aFree) {
        for (const sb of bFree) {
          const dot =
            sa.vec[0] * sb.vec[0] +
            sa.vec[1] * sb.vec[1] +
            sa.vec[2] * sb.vec[2];
          // align in 0..1, where 1 means anti-parallel (dot=-1)
          const align = (1 - dot) / 2;
          if (align > bestAlign) bestAlign = align;
        }
      }
      bestAlign = Math.max(0, bestAlign);

      // availability fraction: penalize near-saturated nodes
      const availFracA =
        aFree.length / Math.max(1, Chemical.extractValence(A.type));
      const availFracB =
        bFree.length / Math.max(1, Chemical.extractValence(B.type));
      const availFactor = 0.5 * (availFracA + availFracB);

      // amplify alignment strongly (geometry-first)
      const alignFactor =
        (0.35 * Math.pow(bestAlign, 2) + 0.65 * bestAlign) * alignWeight;

      // cycle closure bonus if connecting creates a short cycle (detectCycle uses current topology)
      // Use a bounded path search to determine whether a path exists between ia and ib.
      const closes = this.detectCycle(ia, ib);
      const cycleBonus = closes ? 0.28 * ringBias : 0;

      // effective score value
      const effective =
        baseE * (1 + alignFactor * (0.6 + 0.4 * availFactor)) + cycleBonus;

      // return numeric score (higher is better)
      return effective;
    };

    // Phase A: sequential attach for each new node i to best earlier node j (deterministic)
    for (let i = 1; i < this.nodes.length; i++) {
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

    // Phase B: global candidate ranking (deterministic list sorted by score then indices)
    const candidates = [];
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const sc = pairScore(i, j);
        if (sc > 0.18) candidates.push({ i, j, sc });
      }
    }
    candidates.sort((A, B) => {
      if (B.sc !== A.sc) return B.sc - A.sc;
      if (A.i !== B.i) return A.i - B.i;
      return A.j - B.j;
    });

    // Phase C: greedily commit best-scored edges while slots exist
    for (const c of candidates) {
      // check current availability
      const A = this.nodes[c.i],
        B = this.nodes[c.j];
      const aHas = (A.slots || []).some((s) => !s.used);
      const bHas = (B.slots || []).some((s) => !s.used);
      if (!aHas || !bHas) continue;
      // recompute score at commit-time
      const scNow = pairScore(c.i, c.j);
      const closes = this.detectCycle(c.i, c.j);
      const threshold = closes ? 0.16 : 0.22;
      if (scNow > threshold) {
        this.addEdgeIncremental(c.i, c.j, 0);
      }
    }

    // finalize topology slotsFree counts
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const used = (node.slots || []).reduce(
        (s, it) => s + (it.used ? 1 : 0),
        0,
      );
      const val = Chemical.extractValence(node.type);
      if (!this.topology.has(i))
        this.topology.set(i, {
          slotsFree: Math.max(0, val - used),
          adj: new Set(),
        });
      else {
        this.topology.get(i).slotsFree = Math.max(0, val - used);
        // make sure adj reflects edges
        this.topology.get(i).adj = new Set([
          ...(this.topology.get(i).adj || new Set()),
        ]);
      }
    }

    // ensure topology.adj sets are complete (sometimes addEdgeIncremental already did it)
    for (const e of this.edges) {
      const a = e[0],
        b = e[1];
      if (!this.topology.has(a))
        this.topology.set(a, {
          slotsFree: Chemical.extractValence(this.nodes[a].type),
          adj: new Set(),
        });
      if (!this.topology.has(b))
        this.topology.set(b, {
          slotsFree: Chemical.extractValence(this.nodes[b].type),
          adj: new Set(),
        });
      this.topology.get(a).adj.add(b);
      this.topology.get(b).adj.add(a);
    }

    // invalidate cache
    this._cache.valid = false;
  }

  // Short bounded shortest-path length using adjacency sets
  _shortestPathLengthBounded(start, target, maxLen = 12) {
    if (start === target) return 0;
    const q = [start];
    const dist = new Int16Array(Math.max(1, this.nodes.length)).fill(-1);
    dist[start] = 0;
    let qi = 0;
    while (qi < q.length) {
      const v = q[qi++],
        d = dist[v];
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

  // -----------------------
  // Adjust charges heuristic
  // -----------------------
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

  // -----------------------
  // Adjacency builder (keeps original API)
  // -----------------------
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

  // -----------------------
  // Cycle detection (Johnson's like utility)
  // -----------------------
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

  // -----------------------
  // Notation & representation (kept same semantics but integrated into caching)
  // -----------------------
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

    // compress simple runs: AAAA -> A4 (approx)
    s = s.replace(/([A-Za-z]+)(\1{1,})/g, (m, unit, rest) => {
      const count = 1 + rest.length / unit.length;
      return `${unit}${count}`;
    });
    return s || "[X]";
  }

  // -----------------------
  // Properties derivation (cached)
  // -----------------------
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
    if (this._cache && this._cache.valid) return this._cache.value;

    const { adj, bonds, idxToNode } = this._buildAdj();
    const N = idxToNode.length;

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
      : edgeNum >= N - 1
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

  // -----------------------
  // Reaction logic (uses topology & incremental updates)
  // -----------------------
  canReactWith(other, env = { temperature: 298, light: 50 }) {
    if (!(other instanceof Chemical)) return false;

    const hasReactiveSites = (chem) =>
      chem.nodes.some((n) => {
        // try topology first
        const idx = chem.nodes.indexOf(n);
        if (chem.topology && chem.topology.has(idx)) {
          return chem.topology.get(idx).slotsFree > 0;
        }
        // fallback
        return Chemical.getUnsaturatedSlots(n, chem.edges) > 0;
      });

    const hasWeakBonds = (chem) => {
      const threshold =
        0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
      return chem.edges.some((e) => {
        const a = chem.nodes[e[0]],
          b = chem.nodes[e[1]];
        return Chemical.bondEnergy(a, b, e[2]) < threshold;
      });
    };

    if (hasWeakBonds(this) || (other.nodes.length > 0 && hasWeakBonds(other)))
      return true;
    if (!hasReactiveSites(this) || !hasReactiveSites(other)) return false;

    // pairwise check for feasible bond
    for (const a of this.nodes) {
      for (const b of other.nodes) {
        const ia = this.nodes.indexOf(a);
        const jb = other.nodes.indexOf(b);
        const freeA =
          this.topology?.get(ia)?.slotsFree ??
          Chemical.getUnsaturatedSlots(a, this.edges);
        const freeB =
          other.topology?.get(jb)?.slotsFree ??
          Chemical.getUnsaturatedSlots(b, other.edges);
        if (freeA > 0 && freeB > 0) {
          const energy = Chemical.bondEnergy(a, b);
          if (
            energy > 0.3 &&
            Math.abs(Chemical.extractEN(a.type) - Chemical.extractEN(b.type)) <
              2.0
          )
            return true;
        }
      }
    }
    return false;
  }

  reactWith(other, env = { temperature: 298, light: 50 }) {
    if (!this.canReactWith(other, env)) {
      // allow spontaneous bond breaking if other is empty (as before)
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
        // regenerate topology after removals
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

    // Merge graphs (node indices of other shifted by offset)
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

    // Attempt to form bonds deterministically using slot info where possible
    // Build temp topology for merged graph to evaluate unsaturated slots easily
    const tempTopo = new Map();
    for (let i = 0; i < mergedNodes.length; i++) {
      const n = mergedNodes[i];
      tempTopo.set(i, {
        slotsFree: Chemical.extractValence(n.type),
        adj: new Set(),
      });
    }
    for (const [a, b, bt] of mergedEdges) {
      const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
      if (tempTopo.has(a))
        tempTopo.get(a).adj.add(b),
          (tempTopo.get(a).slotsFree = Math.max(
            0,
            tempTopo.get(a).slotsFree - w,
          ));
      if (tempTopo.has(b))
        tempTopo.get(b).adj.add(a),
          (tempTopo.get(b).slotsFree = Math.max(
            0,
            tempTopo.get(b).slotsFree - w,
          ));
    }

    // pairwise bonding across interface
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = 0; j < other.nodes.length; j++) {
        const a = mergedNodes[i],
          b = mergedNodes[j + offset];
        if (
          tempTopo.get(i).slotsFree > 0 &&
          tempTopo.get(j + offset).slotsFree > 0
        ) {
          const energy = Chemical.bondEnergy(a, b);
          const enDiff = Math.abs(
            Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
          );
          if (energy > 0.3 && enDiff < 2.0) {
            mergedEdges.push([a.id, b.id, 0]);
            tempTopo.get(i).slotsFree = Math.max(
              0,
              tempTopo.get(i).slotsFree - 1,
            );
            tempTopo.get(j + offset).slotsFree = Math.max(
              0,
              tempTopo.get(j + offset).slotsFree - 1,
            );
            tempTopo.get(i).adj.add(j + offset);
            tempTopo.get(j + offset).adj.add(i);
            bondsFormed++;
          }
        }
      }
    }

    // Now apply environment-driven bond breaking
    const threshold = 0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
    for (let k = mergedEdges.length - 1; k >= 0; k--) {
      const e = mergedEdges[k];
      const a = mergedNodes[e[0]],
        b = mergedNodes[e[1]];
      const energy = Chemical.bondEnergy(a, b, e[2]);
      if (energy < threshold) {
        mergedEdges.splice(k, 1);
        bondsBroken++;
      }
    }

    // produce fragments & Chemical instances
    const fragments = this.getFragmentsFromGraph(mergedNodes, mergedEdges);
    const products = fragments
      .map((fragNodes, idx) =>
        Chemical.fromFragment(idx, mergedNodes, fragNodes, mergedEdges),
      )
      .filter((c) => c && c.nodes.length >= 1);

    return { products, bondsFormed, bondsBroken };
  }

  // -----------------------
  // Fragment utilities & graph splits (kept intact)
  // -----------------------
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

  // -----------------------
  // Mesh + UI helpers (unchanged)
  // -----------------------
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

  // -----------------------
  // Approx main chain helper (kept)
  // -----------------------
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
}
