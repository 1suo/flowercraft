import { config } from '../config.js';
import { clamp, clamp01, stableHashString, stableHashUint } from './determinism.js';

/**
 * Compact periodic element basis for procedural plant biochemistry.
 * Every element carries valence capacity, Pauling electronegativity, atomic mass,
 * Hückel frontier orbital site energy (alpha), bond resonance scale (beta),
 * and ligand-field chromophore signature.
 */
// Keep the low numeric codes readable for already serialized gardens.
// The upper bank carries the original 2/4/2 bit valence, affinity and radius fields.
const pseudoAtoms = Array.from({ length: 256 }, (_, code) => {
  const z = 256 + code;
  const en = ((code >> 2) & 15) / 4;
  const radius = 1 + (code >> 6) * 0.25;
  return [z, { z, symbol: code.toString(16).padStart(2, '0').toUpperCase(),
    valence: 1 + (code & 3), en, radius, mass: radius ** 3 * (1 + en), metal: false }];
});
export const ELEMENTS = Object.freeze({
  ...Object.fromEntries(pseudoAtoms),
  1:  { z: 1,  symbol: 'H',  valence: 1, en: 2.20, mass: 1,  alpha:  0.00, beta: 0.70, metal: false },
  6:  { z: 6,  symbol: 'C',  valence: 4, en: 2.55, mass: 12, alpha:  0.00, beta: 1.00, metal: false },
  7:  { z: 7,  symbol: 'N',  valence: 3, en: 3.04, mass: 14, alpha:  0.52, beta: 0.95, metal: false },
  8:  { z: 8,  symbol: 'O',  valence: 2, en: 3.44, mass: 16, alpha:  0.98, beta: 0.85, metal: false },
  12: { z: 12, symbol: 'Mg', valence: 4, en: 1.31, mass: 24, alpha: -0.65, beta: 0.78, metal: true  },
  14: { z: 14, symbol: 'Si', valence: 4, en: 1.90, mass: 28, alpha: -0.25, beta: 0.72, metal: false },
  15: { z: 15, symbol: 'P',  valence: 5, en: 2.19, mass: 31, alpha:  0.22, beta: 0.80, metal: false },
  16: { z: 16, symbol: 'S',  valence: 4, en: 2.58, mass: 32, alpha:  0.34, beta: 0.82, metal: false },
  26: { z: 26, symbol: 'Fe', valence: 4, en: 1.83, mass: 56, alpha: -0.42, beta: 0.84, metal: true  },
  29: { z: 29, symbol: 'Cu', valence: 4, en: 1.90, mass: 64, alpha: -0.55, beta: 0.88, metal: true  },
});

const MODE_TO_CODE = Object.freeze({
  condense: 1,
  cyclize: 2,
  chelate: 3,
  cleave: 4,
  exchange: 5,
  reduce: 6,
  open_ring: 7,
});

const SYMBOL_TO_Z = Object.freeze(
  Object.fromEntries(Object.values(ELEMENTS).filter(el => el.z < 256).map((el) => [el.symbol, el.z])),
);

export function resolveElementZ(typeOrSymbol) {
  if (typeof typeOrSymbol === 'number' && ELEMENTS[typeOrSymbol]) return typeOrSymbol;
  if (typeof typeOrSymbol === 'string') {
    if (SYMBOL_TO_Z[typeOrSymbol]) return SYMBOL_TO_Z[typeOrSymbol];
    const numeric = Number(typeOrSymbol);
    if (ELEMENTS[numeric]) return numeric;
  }
  return 6; // Default Carbon
}

export function elementInfo(z) {
  return ELEMENTS[z] || ELEMENTS[6];
}

function normalizeGraph(rawNodes = [], rawEdges = []) {
  const nodes = rawNodes.map((n, idx) => ({
    id: idx,
    type: resolveElementZ(n?.type ?? n?.element ?? 6),
    charge: clamp(Math.round(Number(n?.charge) || 0), -2, 2),
  }));
  const idRemap = new Map();
  rawNodes.forEach((n, idx) => {
    const key = n?.id ?? idx;
    idRemap.set(key, idx);
  });

  const edgeMap = new Map();
  for (const e of rawEdges) {
    const rawA = e?.a ?? e?.source ?? (Array.isArray(e) ? e[0] : undefined);
    const rawB = e?.b ?? e?.target ?? (Array.isArray(e) ? e[1] : undefined);
    const a = idRemap.has(rawA) ? idRemap.get(rawA) : Number(rawA);
    const b = idRemap.has(rawB) ? idRemap.get(rawB) : Number(rawB);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= nodes.length || b >= nodes.length || a === b) {
      continue;
    }
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const order = clamp(Math.round(Number(e?.order ?? e?.type ?? (Array.isArray(e) ? e[2] : 1)) || 1), 1, 3);
    const key = `${lo}:${hi}`;
    const existing = edgeMap.get(key);
    if (!existing || order > existing.order) {
      edgeMap.set(key, { a: lo, b: hi, order });
    }
  }
  const edges = [...edgeMap.values()].sort((x, y) => (x.a - y.a) || (x.b - y.b));
  return { nodes, edges };
}

/**
 * Permutation-invariant 3-round Weisfeiler-Lehman canonical molecular signature.
 */
function computeStructuralKey(nodes, edges) {
  const n = nodes.length;
  if (n === 0) return 'empty';
  const adj = Array.from({ length: n }, () => []);
  for (const e of edges) {
    adj[e.a].push({ to: e.b, order: e.order });
    adj[e.b].push({ to: e.a, order: e.order });
  }
  let labels = nodes.map((node) => `${node.type}:${node.charge}:${adj[node.id].length}`);
  for (let round = 0; round < 3; round++) {
    const next = new Array(n);
    for (let i = 0; i < n; i++) {
      const nbrs = adj[i]
        .map((nb) => `${nb.order}-${labels[nb.to]}`)
        .sort()
        .join(',');
      next[i] = `${labels[i]}[${nbrs}]`;
    }
    labels = next.map((s) => stableHashUint(s).toString(36));
  }
  return `${n}:${edges.length}:${labels.slice().sort().join('.')}`;
}

function buildFormula(nodes, totalCharge) {
  if (nodes.some(n => n.type >= 256)) {
    return nodes.length + ' sites · ' + new Set(nodes.map(n => n.type)).size + ' types';
  }
  const counts = new Map();
  for (const node of nodes) {
    const sym = elementInfo(node.type).symbol;
    counts.set(sym, (counts.get(sym) || 0) + 1);
  }
  const order = ['C', 'H', 'N', 'O', 'P', 'S', 'Mg', 'Fe', 'Cu', 'Si'];
  let out = '';
  for (const sym of order) {
    const count = counts.get(sym) || 0;
    if (!count) continue;
    out += sym + (count > 1 ? String(count) : '');
  }
  if (totalCharge > 0) out += totalCharge === 1 ? '+' : `+${totalCharge}`;
  if (totalCharge < 0) out += totalCharge === -1 ? '-' : String(totalCharge);
  return out || 'C';
}

function countConnectedComponents(n, adj) {
  if (n <= 1) return n;
  const seen = new Uint8Array(n);
  let components = 0;
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    components++;
    seen[i] = 1;
    queue.push(i);
    while (queue.length) {
      const cur = queue.pop();
      for (const nb of adj[cur]) {
        if (!seen[nb.to]) {
          seen[nb.to] = 1;
          queue.push(nb.to);
        }
      }
    }
  }
  return components;
}

// Each bond absorbs around a frequency determined by local site contrast,
// coordination and bond order. Optical depths add independently of atom order.
function computeMolecularOptics(nodes, edges, adj, ringCount) {
  const depths = [0, 0, 0];
  let excitation = 0;
  let asymmetry = 0;
  for (const { a, b, order } of edges) {
    const left = elementInfo(nodes[a].type);
    const right = elementInfo(nodes[b].type);
    const contrast = Math.abs(left.en - right.en + (nodes[a].charge - nodes[b].charge) * 0.5);
    const span = (left.radius ?? 1) + (right.radius ?? 1);
    const overlap = (adj[a].length + adj[b].length) / (left.valence + right.valence);
    const frequency = (left.en + right.en + contrast * 0.55) * order / span + overlap + ringCount / nodes.length;
    const strength = (0.25 + contrast + order - 1 + overlap) / Math.sqrt(nodes.length);
    excitation += strength;
    asymmetry += contrast * strength;
    for (let i = 0; i < 3; i++) {
      const offset = (frequency - (1.3 + i * 1.15)) / 0.62;
      depths[i] += strength * Math.exp(-offset * offset);
    }
  }
  const rgb = depths.map(x => Math.exp(-1.9 * x));
  const absorption = 1 - (rgb[0] + rgb[1] + rgb[2]) / 3;
  return {
    rgb,
    negLogR: -Math.log(Math.max(0.001, rgb[0])),
    negLogG: -Math.log(Math.max(0.001, rgb[1])),
    negLogB: -Math.log(Math.max(0.001, rgb[2])),
    chromophore: Math.max(...rgb) - Math.min(...rgb),
    photosynthetic: absorption * excitation / (1 + excitation),
    luminescence: absorption * asymmetry / (2 + asymmetry) * (1 - absorption),
  };
}

export class Chemical {
  constructor({ id, name = '', nodes = [], edges = [] } = {}) {
    const normalized = normalizeGraph(nodes, edges);
    this.nodes = normalized.nodes;
    this.edges = normalized.edges;
    this._structuralKey = computeStructuralKey(this.nodes, this.edges);
    this.id = id && /^[A-Za-z0-9_-]+$/.test(String(id))
      ? String(id)
      : `mol_${stableHashString(this._structuralKey)}`;
    this._traits = null;
    this._computeTraits(name);
  }

  _computeTraits(customName = '') {
    const n = this.nodes.length;
    const adj = Array.from({ length: n }, () => []);
    const bondOrderSum = new Int16Array(n);
    for (const e of this.edges) {
      adj[e.a].push({ to: e.b, order: e.order });
      adj[e.b].push({ to: e.a, order: e.order });
      bondOrderSum[e.a] += e.order;
      bondOrderSum[e.b] += e.order;
    }

    let mass = 0;
    let totalCharge = 0;
    let freeValence = 0;
    let enMin = 4;
    let enMax = 0;
    let affinitySum = 0;
    let metalAtoms = 0;
    const freeSites = [];
    const siteProfiles = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      const info = elementInfo(node.type);
      mass += info.mass;
      totalCharge += node.charge;
      enMin = Math.min(enMin, info.en);
      enMax = Math.max(enMax, info.en);
      affinitySum += info.en;
      if (info.metal) metalAtoms++;
      const cap = Math.max(1, info.valence + (node.type === 7 || node.type === 8 ? node.charge : 0));
      const open = Math.max(0, cap - bondOrderSum[i]);
      freeValence += open;
      if (open > 0) freeSites.push(i);
      const o = i * 3;
      siteProfiles[o] = info.en / 3.75;
      siteProfiles[o + 1] = clamp01(((info.radius ?? 1) - 0.75) / 1.25);
      siteProfiles[o + 2] = open / cap;
    }

    const components = countConnectedComponents(n, adj);
    const ringCount = Math.max(0, this.edges.length - n + components);
    const polarity = clamp01((enMax - enMin) / 2.2 + Math.abs(totalCharge) * 0.25);
    const mobility = clamp01(1.08 / (1 + n * 0.14) + polarity * 0.12);
    const rigidity = clamp01(ringCount * 0.32 + (this.edges.length / Math.max(1, n)) * 0.28);
    const energyDensity = clamp01(
      (this.edges.reduce((acc, e) => acc + e.order * 0.12, 0) + ringCount * 0.18) /
      Math.max(1, Math.sqrt(n)),
    );
    const reactivity = clamp01(freeValence / Math.max(2, n * 1.2) + Math.abs(totalCharge) * 0.18 + energyDensity * 0.22);
    const permeability = clamp01(mobility * 0.72 + (1 - Math.abs(polarity - 0.45)) * 0.28);

    this.formula = buildFormula(this.nodes, totalCharge);
    this.name = customName || (this.nodes.some(node => node.type >= 256)
      ? 'Cluster ' + stableHashString(this._structuralKey).slice(-5).toUpperCase() : this.formula);
    this.atomCount = n;
    this.mass = mass;
    this.totalCharge = totalCharge;
    this.ringCount = ringCount;
    this.freeValence = freeValence;
    this.freeSites = freeSites;
    this.siteProfiles = siteProfiles;
    this.bondOrderSum = bondOrderSum;
    this.optics = computeMolecularOptics(this.nodes, this.edges, adj, ringCount);

    // Normalized physical axes for membrane binding & gene sensing, independent of graph IDs.
    const meanAffinity = affinitySum / Math.max(1, n);
    let multiBonds = 0;
    for (const e of this.edges) {
      if (e.order > 1) multiBonds += e.order - 1;
    }
    this.binding = [meanAffinity / 3.75, (enMax - enMin) / 3.75, freeValence / Math.max(1, freeValence + this.edges.length), n / (n + 4)];
    this.fingerprint = new Float32Array([
      this.binding[0],
      this.binding[1],
      this.binding[2],
      this.binding[3],
      clamp01((ringCount + multiBonds * 0.5) / Math.max(1, n)),
      this.optics.chromophore,
      this.optics.photosynthetic,
      rigidity,
    ]);
    this._traits = {
      mass,
      polarity,
      mobility,
      permeability,
      rigidity,
      energyDensity,
      reactivity,
      chromophore: this.optics.chromophore,
      luminescence: this.optics.luminescence,
      photosynthetic: this.optics.photosynthetic,
      metalCount: metalAtoms,
    };
  }

  getStructuralKey() {
    return this._structuralKey;
  }

  get traits() {
    return this._traits;
  }

  serialize() {
    if (!this._serialized) {
      this._serialized = Object.freeze({
        id: this.id,
        name: this.name,
        formula: this.formula,
        nodes: Object.freeze(this.nodes.map((n) => Object.freeze({ id: n.id, type: n.type, charge: n.charge }))),
        edges: Object.freeze(this.edges.map((e) => Object.freeze({ a: e.a, b: e.b, order: e.order }))),
      });
    }
    return this._serialized;
  }

  static deserialize(data) {
    return ChemicalRegistry.register(new Chemical({
      id: data?.id,
      name: data?.name || '',
      nodes: Array.isArray(data?.nodes) ? data.nodes : [],
      edges: Array.isArray(data?.edges) ? data.edges : [],
    }));
  }
}

/**
 * Global deduplicating registry & O(1) memoized reaction kernel.
 * All reactions strictly conserve elemental atom counts and total formal charge.
 */
class Registry {
  constructor() {
    this.byStructuralKey = new Map();
    this.byId = new Map();
    this.transitionCache = new Map();
    this.coupleCache = new Map();
    this._nextRegId = 1;
    this._finalizer = typeof FinalizationRegistry === 'function'
      ? new FinalizationRegistry(({ key, id, ref }) => {
        if (this.byStructuralKey.get(key) === ref) this.byStructuralKey.delete(key);
        if (this.byId.get(id) === ref) this.byId.delete(id);
      })
      : null;
  }

  _deref(entry) {
    return typeof WeakRef === 'function' && entry instanceof WeakRef ? entry.deref() : entry;
  }

  register(chemical) {
    const key = chemical.getStructuralKey();
    const existing = this._deref(this.byStructuralKey.get(key));
    if (existing) {
      if (existing.id !== chemical.id) {
        const ref = this.byStructuralKey.get(key);
        this.byId.set(chemical.id, ref);
      }
      return existing;
    }
    if (!chemical._regId) chemical._regId = this._nextRegId++;
    const stored = typeof WeakRef === 'function' ? new WeakRef(chemical) : chemical;
    this.byStructuralKey.set(key, stored);
    this.byId.set(chemical.id, stored);
    if (this._finalizer && typeof WeakRef === 'function') {
      this._finalizer.register(chemical, { key, id: chemical.id, ref: stored });
    }
    return chemical;
  }

  getById(id) {
    return this._deref(this.byId.get(id)) || null;
  }

  _cacheTransition(cacheKey, result) {
    if (this.transitionCache.size >= config.chemistry.transitionCacheLimit) {
      const oldest = this.transitionCache.keys().next().value;
      this.transitionCache.delete(oldest);
    }
    this.transitionCache.set(cacheKey, result);
    return result;
  }

  _siteAffinity(chem, idx, pocket) {
    const prof = chem.siteProfiles;
    const o = idx * 3;
    const d0 = prof[o] - pocket[0];
    const d1 = prof[o + 1] - pocket[1];
    const d2 = prof[o + 2] - pocket[2];
    return 1 - (d0 * d0 + d1 * d1 + d2 * d2) * 0.3333333;
  }

  _pairAffinity(chemA, u, chemB, v, enzyme) {
    const a1b2 = this._siteAffinity(chemA, u, enzyme.s1) + this._siteAffinity(chemB, v, enzyme.s2);
    const a2b1 = this._siteAffinity(chemA, u, enzyme.s2) + this._siteAffinity(chemB, v, enzyme.s1);
    return a1b2 >= a2b1 ? a1b2 : a2b1;
  }

  /**
   * Executes a cached, atom- and valence-conserving reaction step.
   * Accepts legacy string modes ('condense' | 'cyclize' | 'chelate' | 'cleave' | 'exchange')
   * as well as universal enzymatic active-site descriptors ({ key, s1, s2, op }).
   * Returns null if no valid stoichiometry-preserving reaction applies, or:
   * { products: Chemical[], energyDelta: number }
   */
  react(chemA, chemB, mode = 'condense', catalystBias = 0) {
    if (!chemA) return null;
    const enzyme = catalystBias && typeof catalystBias === 'object' && catalystBias.s1 ? catalystBias : null;
    const bias = enzyme ? 0 : ((Number(catalystBias) | 0) & 3);
    const isUnary = mode === 'cyclize' || mode === 'cleave' || mode === 'reduce' || mode === 'open_ring' || !chemB;
    const idA = chemA._regId || (chemA._regId = this._nextRegId++);
    const idB = isUnary ? 0 : (chemB._regId || (chemB._regId = this._nextRegId++));
    const modeCode = MODE_TO_CODE[mode] || 1;
    const catId = enzyme ? (enzyme.id || 0) : bias;
    const useIntKey = idA < 262144 && idB < 262144 && (enzyme ? catId > 0 && catId < 16384 : true);
    const cacheKey = useIntKey
      ? (((modeCode * 16384 + catId) * 262144 + idA) * 262144 + idB)
      : `${modeCode}|${enzyme ? (enzyme.cisSig ?? enzyme.key) : bias}|${idA}|${idB}`;
    const cached = this.transitionCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    let result = null;
    if (mode === 'cyclize') {
      result = this._tryCyclizeOrDesaturate(chemA, bias, enzyme);
    } else if (mode === 'cleave' || mode === 'reduce' || mode === 'open_ring') {
      result = this._tryBondDown(chemA, bias, enzyme, mode);
    } else if (mode === 'exchange') {
      result = this._tryConcertedExchange(chemA, isUnary ? null : chemB, bias, enzyme);
    } else if (mode === 'chelate' && chemB) {
      result = this._tryChelateOrCondense(chemA, chemB, true, bias, enzyme);
    } else if (chemB) {
      result = this._tryChelateOrCondense(chemA, chemB, false, bias, enzyme);
    }

    if (result) {
      // A graph state function makes reverse edits cancel, regardless of catalyst.
      const binding = (molecule) => {
        if (molecule._bindingEnergy !== undefined) return molecule._bindingEnergy;
        let sum = 0;
        const nodes = molecule.nodes;
        const edges = molecule.edges;
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          const left = elementInfo(nodes[e.a].type);
          const right = elementInfo(nodes[e.b].type);
          const separation = (left.radius ?? 1) + (right.radius ?? 1);
          sum += 0.1 * e.order * (1 + Math.abs(left.en - right.en)) / separation;
        }
        molecule._bindingEnergy = sum;
        return sum;
      };
      let prodEnergy = 0;
      for (let i = 0; i < result.products.length; i++) prodEnergy += binding(result.products[i]);
      result.energyDelta = prodEnergy - binding(chemA) - (isUnary ? 0 : binding(chemB));
    }
    return this._cacheTransition(cacheKey, result);
  }

  /**
   * Intramolecular Δb = +1: closes an open ring between non-adjacent open-valence sites
   * or upgrades an adjacent open-valence bond to a conjugated multiple bond, scored by active site (S1, S2).
   */
  _tryCyclizeOrDesaturate(chem, bias = 0, enzyme = null) {
    const n = chem.nodes.length;
    if (n < 2) return null;

    let edgeLookup = chem._edgeIdxByPair;
    if (!edgeLookup) {
      edgeLookup = new Map();
      for (let idx = 0; idx < chem.edges.length; idx++) {
        const e = chem.edges[idx];
        edgeLookup.set((e.a << 8) | e.b, idx);
      }
      chem._edgeIdxByPair = edgeLookup;
    }

    // When an enzymatic active site is supplied, ring closures and pi-upgrades compete uniformly by (S1, S2) affinity!
    if (enzyme && chem.freeSites.length >= 2) {
      let bestScore = -Infinity;
      let bestLo = -1;
      let bestHi = -1;
      let bestEIdx = undefined;
      for (let i = 0; i < chem.freeSites.length; i++) {
        for (let j = i + 1; j < chem.freeSites.length; j++) {
          const u = chem.freeSites[i];
          const v = chem.freeSites[j];
          if (chem.nodes[u].type === 1 || chem.nodes[v].type === 1) continue;
          const lo = u < v ? u : v;
          const hi = u < v ? v : u;
          const eIdx = edgeLookup.get((lo << 8) | hi);
          if (eIdx !== undefined && chem.edges[eIdx].order >= 3) continue;
          if (eIdx === undefined && n < 3) continue;
          const score = this._pairAffinity(chem, lo, chem, hi, enzyme);
          if (score > bestScore) {
            bestScore = score;
            bestLo = lo;
            bestHi = hi;
            bestEIdx = eIdx;
          }
        }
      }
      if (bestLo >= 0) {
        const pairCode = (bestLo << 8) | bestHi;
        let cycCache = chem._cyclizeCache;
        if (!cycCache) cycCache = chem._cyclizeCache = new Map();
        let prod = cycCache.get(pairCode);
        if (!prod) {
          const nextEdges = bestEIdx === undefined
            ? [...chem.edges, { a: bestLo, b: bestHi, order: 1 }]
            : chem.edges.map((e, i) => (i === bestEIdx ? { ...e, order: e.order + 1 } : e));
          prod = this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }));
          cycCache.set(pairCode, prod);
        }
        return { products: [prod] };
      }
    }

    // 1. Direct ring closure between two non-adjacent open-valence atoms (regioselective by catalyst bias)
    if (n >= 3 && chem.freeSites.length >= 2) {
      const ringCandidates = [];
      for (let i = 0; i < chem.freeSites.length; i++) {
        for (let j = i + 1; j < chem.freeSites.length; j++) {
          const u = chem.freeSites[i];
          const v = chem.freeSites[j];
          if (chem.nodes[u].type === 1 || chem.nodes[v].type === 1) continue;
          const lo = Math.min(u, v);
          const hi = Math.max(u, v);
          if (!edgeLookup.has((lo << 8) | hi)) {
            const contrast = Math.abs(elementInfo(chem.nodes[lo].type).en - elementInfo(chem.nodes[hi].type).en);
            ringCandidates.push({ lo, hi, contrast, span: hi - lo });
          }
        }
      }
      if (ringCandidates.length > 0) {
        let pick = ringCandidates[0];
        if (bias === 1) {
          pick = ringCandidates.reduce((best, c) => (c.contrast > best.contrast ? c : best));
        } else if (bias === 2) {
          pick = ringCandidates.reduce((best, c) => (c.contrast < best.contrast ? c : best));
        } else if (bias === 3) {
          pick = ringCandidates.reduce((best, c) => (c.span > best.span ? c : best));
        }
        const product = this.register(new Chemical({
          nodes: chem.nodes,
          edges: [...chem.edges, { a: pick.lo, b: pick.hi, order: 1 }],
        }));
        return { products: [product] };
      }
    }

    // 2. Direct pi-bond order upgrade between two adjacent open-valence heavy atoms (pseudo-atom conjugation)
    if (chem.freeSites.length >= 2) {
      const openSet = new Set(chem.freeSites);
      const upgradeCandidates = [];
      for (let idx = 0; idx < chem.edges.length; idx++) {
        const e = chem.edges[idx];
        if (e.order >= 3) continue;
        if (chem.nodes[e.a].type === 1 || chem.nodes[e.b].type === 1) continue;
        if (openSet.has(e.a) && openSet.has(e.b)) {
          const contrast = Math.abs(elementInfo(chem.nodes[e.a].type).en - elementInfo(chem.nodes[e.b].type).en);
          upgradeCandidates.push({ idx, contrast, order: e.order });
        }
      }
      if (upgradeCandidates.length > 0) {
        let pick = upgradeCandidates[0];
        if (bias === 1) {
          pick = upgradeCandidates.reduce((best, c) => (c.contrast > best.contrast ? c : best));
        } else if (bias === 2) {
          pick = upgradeCandidates.reduce((best, c) => (c.contrast < best.contrast ? c : best));
        } else if (bias === 3) {
          pick = upgradeCandidates[upgradeCandidates.length - 1];
        }
        const nextEdges = chem.edges.map((e, i) => (i === pick.idx ? { ...e, order: e.order + 1 } : e));
        const product = this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }));
        return { products: [product] };
      }
    }

    // 3. Dehydrogenative conjugation: upgrade heavy-atom single bond -> double bond + release H2
    if (n < 3) return null;
    const hNeighborOf = new Int16Array(n).fill(-1);
    for (const e of chem.edges) {
      if (e.order !== 1) continue;
      if (chem.nodes[e.a].type === 1 && chem.nodes[e.b].type !== 1) hNeighborOf[e.b] = e.a;
      else if (chem.nodes[e.b].type === 1 && chem.nodes[e.a].type !== 1) hNeighborOf[e.a] = e.b;
    }

    for (const e of chem.edges) {
      if (e.order !== 1) continue;
      if (chem.nodes[e.a].type === 1 || chem.nodes[e.b].type === 1) continue;
      const hA = hNeighborOf[e.a];
      const hB = hNeighborOf[e.b];
      if (hA >= 0 && hB >= 0 && hA !== hB) {
        const drop = new Set([hA, hB]);
        const keptNodes = chem.nodes.filter((_, idx) => !drop.has(idx));
        const remap = new Map();
        let nextIdx = 0;
        chem.nodes.forEach((_, idx) => {
          if (!drop.has(idx)) remap.set(idx, nextIdx++);
        });
        const keptEdges = [];
        for (const oldEdge of chem.edges) {
          if (drop.has(oldEdge.a) || drop.has(oldEdge.b)) continue;
          const isTarget = oldEdge.a === e.a && oldEdge.b === e.b;
          keptEdges.push({
            a: remap.get(oldEdge.a),
            b: remap.get(oldEdge.b),
            order: isTarget ? 2 : oldEdge.order,
          });
        }
        const unsaturatedProduct = this.register(new Chemical({ nodes: keptNodes, edges: keptEdges }));
        const h2 = this.register(new Chemical({
          nodes: [{ id: 0, type: 1, charge: 0 }, { id: 1, type: 1, charge: 0 }],
          edges: [{ a: 0, b: 1, order: 1 }],
        }));
        return { products: [unsaturatedProduct, h2] };
      }
    }
    return null;
  }

  /**
   * Bimolecular Δb = +1 coupling or active-site-directed chelation:
   * Joins chemA and chemB within maxMoleculeAtoms via active-site (S1, S2) complementarity,
   * free-valence addition, H2-elimination, or saturated terminal metathesis.
   */
  _tryChelateOrCondense(chemA, chemB, preferMetal, bias = 0, enzyme = null) {
    // Exchange terminal groups when neither molecule has an open site.
    if (preferMetal && !chemA.freeValence && !chemB.freeValence) {
      return this._tryConcertedExchange(chemA, chemB, bias, enzyme);
    }
    const totalAtoms = chemA.atomCount + chemB.atomCount;
    if (totalAtoms > config.chemistry.maxMoleculeAtoms) return null;

    // Active-site (S1, S2) joint site selection across open sites of chemA and chemB
    if (enzyme && chemA.freeSites.length && chemB.freeSites.length) {
      let bestU = -1;
      let bestV = -1;
      let bestScore = -Infinity;
      let hasHeavyA = false;
      for (let i = 0; i < chemA.freeSites.length; i++) {
        if (chemA.nodes[chemA.freeSites[i]].type !== 1) { hasHeavyA = true; break; }
      }
      let hasHeavyB = false;
      for (let i = 0; i < chemB.freeSites.length; i++) {
        if (chemB.nodes[chemB.freeSites[i]].type !== 1) { hasHeavyB = true; break; }
      }
      for (let ia = 0; ia < chemA.freeSites.length; ia++) {
        const u = chemA.freeSites[ia];
        if (hasHeavyA && chemA.nodes[u].type === 1) continue;
        for (let ib = 0; ib < chemB.freeSites.length; ib++) {
          const v = chemB.freeSites[ib];
          if (hasHeavyB && chemB.nodes[v].type === 1) continue;
          const score = this._pairAffinity(chemA, u, chemB, v, enzyme);
          if (score > bestScore) {
            bestScore = score;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestU >= 0) {
        const idA = chemA._regId || 0;
        const idB = chemB._regId || 0;
        const canIntCoupleKey = idA > 0 && idA < 262144 && idB > 0 && idB < 262144 && bestU < 32 && bestV < 32;
        const coupleKey = canIntCoupleKey ? ((idA * 262144 + idB) * 1024 + (bestU << 5) + bestV) : null;
        if (coupleKey !== null) {
          const hit = this.coupleCache.get(coupleKey);
          if (hit !== undefined) return { products: [hit] };
        }
        const mergedNodes = [];
        for (let i = 0; i < chemA.nodes.length; i++) {
          const node = chemA.nodes[i];
          mergedNodes.push({ id: mergedNodes.length, type: node.type, charge: node.charge });
        }
        const offsetB = mergedNodes.length;
        for (let i = 0; i < chemB.nodes.length; i++) {
          const node = chemB.nodes[i];
          mergedNodes.push({ id: mergedNodes.length, type: node.type, charge: node.charge });
        }
        const mergedEdges = [
          ...chemA.edges.map(e => ({ a: e.a, b: e.b, order: e.order })),
          ...chemB.edges.map(e => ({ a: e.a + offsetB, b: e.b + offsetB, order: e.order })),
          { a: bestU, b: bestV + offsetB, order: 1 },
        ];
        const prod = this.register(new Chemical({ nodes: mergedNodes, edges: mergedEdges }));
        if (coupleKey !== null) {
          if (this.coupleCache.size >= 8192) {
            this.coupleCache.delete(this.coupleCache.keys().next().value);
          }
          this.coupleCache.set(coupleKey, prod);
        }
        return { products: [prod] };
      }
    }

    const pickSite = (chem, other) => {
      if (chem.freeSites.length && (preferMetal || bias > 0) && chem.nodes.some(n => n.type >= 256)) {
        const mean = other.nodes.reduce((sum, n) => sum + elementInfo(n.type).en, 0) / other.nodes.length;
        const score = (i) => {
          const info = elementInfo(chem.nodes[i].type);
          const diff = Math.abs(info.en - mean);
          if (bias === 2) return -diff; // homophilic coupling
          if (bias === 3) return (info.radius ?? 1) + info.valence * 0.25; // bulky / high-valence anchor
          return diff; // heterophilic / polar coupling (default for chelate & bias 1)
        };
        const site = chem.freeSites.reduce((best, i) => (score(i) > score(best) ? i : best));
        return { site, dropH: -1 };
      }
      if (preferMetal) {
        const metalIdx = chem.freeSites.find((idx) => elementInfo(chem.nodes[idx].type).metal);
        if (metalIdx !== undefined) return { site: metalIdx, dropH: -1 };
        const donorIdx = chem.freeSites.find((idx) => chem.nodes[idx].type === 7 || chem.nodes[idx].type === 8 || chem.nodes[idx].type === 16);
        if (donorIdx !== undefined) return { site: donorIdx, dropH: -1 };
      }
      const openHeavy = chem.freeSites.find((idx) => chem.nodes[idx].type !== 1);
      if (openHeavy !== undefined) return { site: openHeavy, dropH: -1 };

      // Find heavy atom bonded to a terminal H that can be condensed off
      for (const e of chem.edges) {
        if (e.order !== 1) continue;
        if (chem.nodes[e.a].type === 1 && chem.nodes[e.b].type !== 1) return { site: e.b, dropH: e.a };
        if (chem.nodes[e.b].type === 1 && chem.nodes[e.a].type !== 1) return { site: e.a, dropH: e.b };
      }
      if (chem.freeSites.length > 0) return { site: chem.freeSites[0], dropH: -1 };
      return null;
    };

    const sA = pickSite(chemA, chemB);
    const sB = pickSite(chemB, chemA);
    if (!sA || !sB) return null;

    // Only drop H atoms in pairs so eliminated H2 preserves exact stoichiometry
    const eliminateH2 = sA.dropH >= 0 && sB.dropH >= 0;
    if (!eliminateH2 && (sA.dropH >= 0 || sB.dropH >= 0)) return null;

    const mergedNodes = [];
    const mapA = new Map();
    const mapB = new Map();

    chemA.nodes.forEach((node, idx) => {
      if (eliminateH2 && idx === sA.dropH) return;
      mapA.set(idx, mergedNodes.length);
      mergedNodes.push({ id: mergedNodes.length, type: node.type, charge: node.charge });
    });
    chemB.nodes.forEach((node, idx) => {
      if (eliminateH2 && idx === sB.dropH) return;
      mapB.set(idx, mergedNodes.length);
      mergedNodes.push({ id: mergedNodes.length, type: node.type, charge: node.charge });
    });

    const mergedEdges = [];
    for (const e of chemA.edges) {
      if (!mapA.has(e.a) || !mapA.has(e.b)) continue;
      mergedEdges.push({ a: mapA.get(e.a), b: mapA.get(e.b), order: e.order });
    }
    for (const e of chemB.edges) {
      if (!mapB.has(e.a) || !mapB.has(e.b)) continue;
      mergedEdges.push({ a: mapB.get(e.a), b: mapB.get(e.b), order: e.order });
    }

    const linkA = mapA.get(sA.site);
    const linkB = mapB.get(sB.site);
    if (linkA === undefined || linkB === undefined) return null;
    mergedEdges.push({ a: Math.min(linkA, linkB), b: Math.max(linkA, linkB), order: 1 });

    const coupled = this.register(new Chemical({ nodes: mergedNodes, edges: mergedEdges }));
    const products = [coupled];
    if (eliminateH2) {
      products.push(this.register(new Chemical({
        nodes: [{ id: 0, type: 1, charge: 0 }, { id: 1, type: 1, charge: 0 }],
        edges: [{ a: 0, b: 1, order: 1 }],
      })));
    }
    return {
      products,
    };
  }

  /**
   * Universal 2-bond concerted partner exchange (op = 0):
   * - Bimolecular: swaps single-bonded terminal sites/groups between chemA and chemB (metathesis).
   * - Intramolecular (chemB == null): swaps partners across two disjoint single bonds (u-v, x-y) -> (u-y, x-v),
   *   performing valence-conserving skeletal isomerization even on completely saturated graphs.
   */
  _tryConcertedExchange(chemA, chemB = null, bias = 0, enzyme = null) {
    if (chemB) {
      const terminals = (chem) => {
        const degree = new Uint8Array(chem.nodes.length);
        const edges = chem.edges;
        for (let i = 0; i < edges.length; i++) {
          degree[edges[i].a]++;
          degree[edges[i].b]++;
        }
        const out = [];
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e.order !== 1) continue;
          if (degree[e.a] === 1) out.push(e.a);
          if (degree[e.b] === 1) out.push(e.b);
        }
        return out;
      };
      const sitesA = terminals(chemA);
      const sitesB = terminals(chemB);
      if (!sitesA.length || !sitesB.length) return null;

      const substitute = (chem, index, donor) => new Chemical({
        nodes: chem.nodes.map((node, i) => (i === index ? { ...donor, id: i } : node)),
        edges: chem.edges,
      });
      const skA = chemA.getStructuralKey();
      const skB = chemB.getStructuralKey();
      const orig0 = skA <= skB ? skA : skB;
      const orig1 = skA <= skB ? skB : skA;
      const isNonTrivial = (p0, p1) => {
        const k0 = p0.getStructuralKey();
        const k1 = p1.getStructuralKey();
        const lo = k0 <= k1 ? k0 : k1;
        const hi = k0 <= k1 ? k1 : k0;
        return lo !== orig0 || hi !== orig1;
      };

      if (!enzyme && bias === 3) {
        for (let ia = sitesA.length - 1; ia >= 0; ia--) {
          const a = sitesA[ia];
          for (let ib = sitesB.length - 1; ib >= 0; ib--) {
            const b = sitesB[ib];
            if (chemA.nodes[a].type === chemB.nodes[b].type && chemA.nodes[a].charge === chemB.nodes[b].charge) continue;
            const p0 = substitute(chemA, a, chemB.nodes[b]);
            const p1 = substitute(chemB, b, chemA.nodes[a]);
            if (isNonTrivial(p0, p1)) {
              return { products: [this.register(p0), this.register(p1)] };
            }
          }
        }
        return null;
      }

      let bestProducts = null;
      let bestMetric = -Infinity;
      for (let ia = 0; ia < sitesA.length; ia++) {
        const a = sitesA[ia];
        for (let ib = 0; ib < sitesB.length; ib++) {
          const b = sitesB[ib];
          if (chemA.nodes[a].type === chemB.nodes[b].type && chemA.nodes[a].charge === chemB.nodes[b].charge) continue;
          if (!enzyme && bias === 0) {
            const p0 = substitute(chemA, a, chemB.nodes[b]);
            const p1 = substitute(chemB, b, chemA.nodes[a]);
            if (isNonTrivial(p0, p1)) {
              return { products: [this.register(p0), this.register(p1)] };
            }
            continue;
          }
          const metric = enzyme
            ? this._pairAffinity(chemA, a, chemB, b, enzyme)
            : (bias === 1
              ? Math.abs(elementInfo(chemA.nodes[a].type).en - elementInfo(chemB.nodes[b].type).en)
              : -Math.abs(elementInfo(chemA.nodes[a].type).en - elementInfo(chemB.nodes[b].type).en));
          if (metric <= bestMetric) continue;
          const p0 = substitute(chemA, a, chemB.nodes[b]);
          const p1 = substitute(chemB, b, chemA.nodes[a]);
          if (isNonTrivial(p0, p1)) {
            bestMetric = metric;
            bestProducts = [p0, p1];
          }
        }
      }
      return bestProducts ? { products: [this.register(bestProducts[0]), this.register(bestProducts[1])] } : null;
    }

    // Intramolecular 2-bond skeletal isomerization on chemA
    const n = chemA.nodes.length;
    const edges = chemA.edges;
    const m = edges.length;
    if (n < 4 || m < 3) return null;
    const edgeBits = new Set();
    for (let k = 0; k < m; k++) edgeBits.add((edges[k].a << 8) | edges[k].b);
    const origKey = chemA.getStructuralKey();
    let bestProduct = null;
    let bestScore = -Infinity;

    // Fast stack connectivity check without allocating adjacency object arrays per swap
    const checkConnectedWithSwap = (skipI, skipJ, a1, b1, a2, b2) => {
      let visitedMask = 1; // start at node 0 (n <= 24 fits in 31-bit SMI)
      let count = 1;
      const stack = [0];
      while (stack.length > 0) {
        const cur = stack.pop();
        for (let k = 0; k < m; k++) {
          let ea, eb;
          if (k === skipI) { ea = a1; eb = b1; }
          else if (k === skipJ) { ea = a2; eb = b2; }
          else { ea = edges[k].a; eb = edges[k].b; }
          let nb = -1;
          if (ea === cur) nb = eb;
          else if (eb === cur) nb = ea;
          if (nb >= 0 && (visitedMask & (1 << nb)) === 0) {
            visitedMask |= (1 << nb);
            count++;
            if (count === n) return true;
            stack.push(nb);
          }
        }
      }
      return count === n;
    };

    for (let i = 0; i < m; i++) {
      const e1 = edges[i];
      if (e1.order !== 1) continue;
      for (let j = i + 1; j < m; j++) {
        const e2 = edges[j];
        if (e2.order !== 1) continue;
        const u = e1.a, v = e1.b, x = e2.a, y = e2.b;
        if (u === x || u === y || v === x || v === y) continue;

        for (let s = 0; s < 2; s++) {
          const p1a = u, p1b = s === 0 ? x : y;
          const p2a = v, p2b = s === 0 ? y : x;
          const a1 = p1a < p1b ? p1a : p1b, b1 = p1a < p1b ? p1b : p1a;
          const a2 = p2a < p2b ? p2a : p2b, b2 = p2a < p2b ? p2b : p2a;
          if (edgeBits.has((a1 << 8) | b1) || edgeBits.has((a2 << 8) | b2)) continue;

          let preScore = 0;
          if (enzyme) {
            preScore = this._pairAffinity(chemA, a1, chemA, b1, enzyme) + this._pairAffinity(chemA, a2, chemA, b2, enzyme);
            if (preScore <= bestScore) continue;
          }

          if (!checkConnectedWithSwap(i, j, a1, b1, a2, b2)) continue;
          const nextEdges = edges.map((e, k) => {
            if (k === i) return { a: a1, b: b1, order: 1 };
            if (k === j) return { a: a2, b: b2, order: 1 };
            return e;
          });
          const cand = new Chemical({ nodes: chemA.nodes, edges: nextEdges });
          if (cand.getStructuralKey() === origKey) continue;
          if (!enzyme && bias === 0) return { products: [this.register(cand)] };
          const score = enzyme
            ? preScore
            : (bias === 1 ? cand.optics.chromophore : -cand.optics.chromophore);
          if (score > bestScore) {
            bestScore = score;
            bestProduct = cand;
          }
        }
      }
    }
    return bestProduct ? { products: [this.register(bestProduct)] } : null;
  }

  /**
   * Universal Δb = -1 bond reduction, ring opening, and bridge cleavage:
   * - order > 1: reduces multiple bond order -> order - 1 (reverses pi-bond upgrades)
   * - non-bridge single bond: opens ring into a single connected molecule (reverses cyclization)
   * - bridge single bond: cleaves into two fragments of size >= 2 (reverses condensation)
   */
  _tryBondDown(chem, bias = 0, enzyme = null, mode = 'cleave') {
    const n = chem.nodes.length;
    if (n < 2 || chem.edges.length === 0) return null;

    let info = chem._bondDownInfo;
    if (!info) {
      const adj = Array.from({ length: n }, () => []);
      for (let idx = 0; idx < chem.edges.length; idx++) {
        const e = chem.edges[idx];
        adj[e.a].push({ to: e.b, edgeIdx: idx });
        adj[e.b].push({ to: e.a, edgeIdx: idx });
      }

      const bridges = [];
      const ringEdges = [];
      const multiEdges = [];

      for (let idx = 0; idx < chem.edges.length; idx++) {
        const e = chem.edges[idx];
        if (chem.nodes[e.a].type === 1 || chem.nodes[e.b].type === 1) continue;
        const left = elementInfo(chem.nodes[e.a].type);
        const right = elementInfo(chem.nodes[e.b].type);
        const strength = (1 + Math.abs(left.en - right.en)) / ((left.radius ?? 1) + (right.radius ?? 1));

        if (e.order > 1) {
          multiEdges.push({ kind: 'reduce', idx, a: e.a, b: e.b, strength });
          continue;
        }

        // Single heavy bond: test whether removing it disconnects the molecule (bridge) or opens a ring
        const compA = new Set([e.a]);
        const queue = [e.a];
        let isBridge = true;
        while (queue.length) {
          const cur = queue.pop();
          for (const nb of adj[cur]) {
            if (nb.edgeIdx === idx) continue;
            if (nb.to === e.b) {
              isBridge = false;
              break;
            }
            if (!compA.has(nb.to)) {
              compA.add(nb.to);
              queue.push(nb.to);
            }
          }
          if (!isBridge) break;
        }

        if (!isBridge) {
          ringEdges.push({ kind: 'open_ring', idx, a: e.a, b: e.b, strength });
        } else if (n >= 4) {
          const sizeA = compA.size;
          const sizeB = n - sizeA;
          if (sizeA >= 2 && sizeB >= 2) {
            bridges.push({ kind: 'bridge', idx, a: e.a, b: e.b, compA, strength, balance: Math.abs(sizeA - sizeB) });
          }
        }
      }

      info = {
        bridges,
        ringEdges,
        multiEdges,
        all: [...bridges, ...ringEdges, ...multiEdges],
        productsByIdx: new Array(chem.edges.length),
      };
      chem._bondDownInfo = info;
    }

    const { bridges, ringEdges, multiEdges, all } = info;

    if (mode === 'reduce') {
      if (!multiEdges.length) return null;
      return this._executeBondDown(chem, info, enzyme ? this._pickBondByEnzyme(chem, multiEdges, enzyme) : multiEdges[0]);
    }
    if (mode === 'open_ring') {
      if (!ringEdges.length) return null;
      return this._executeBondDown(chem, info, enzyme ? this._pickBondByEnzyme(chem, ringEdges, enzyme) : ringEdges[0]);
    }

    // Universal active-site Δb = -1: all heavy bonds (bridges, rings, multiple bonds) compete by (S1, S2) affinity!
    if (enzyme) {
      if (!all.length) return null;
      return this._executeBondDown(chem, info, this._pickBondByEnzyme(chem, all, enzyme));
    }

    // Default / bias-driven cleave: bridges first, then reversible ring-opening or multiple-bond reduction
    if (bridges.length) {
      let chosen = bridges[0];
      if (bias === 1) chosen = bridges.reduce((best, b) => (b.strength < best.strength ? b : best));
      else if (bias === 2) chosen = bridges.reduce((best, b) => (b.strength > best.strength ? b : best));
      else if (bias === 3) chosen = bridges.reduce((best, b) => (b.balance < best.balance ? b : best));
      return this._executeBondDown(chem, info, chosen);
    }
    if (ringEdges.length) {
      const chosen = bias === 1
        ? ringEdges.reduce((best, b) => (b.strength < best.strength ? b : best))
        : ringEdges[0];
      return this._executeBondDown(chem, info, chosen);
    }
    if (multiEdges.length) {
      return this._executeBondDown(chem, info, multiEdges[0]);
    }
    return null;
  }

  _pickBondByEnzyme(chem, list, enzyme) {
    let best = list[0];
    let bestAff = this._pairAffinity(chem, best.a, chem, best.b, enzyme);
    for (let i = 1; i < list.length; i++) {
      const item = list[i];
      const aff = this._pairAffinity(chem, item.a, chem, item.b, enzyme);
      if (aff > bestAff) {
        bestAff = aff;
        best = item;
      }
    }
    return best;
  }

  _executeBondDown(chem, info, chosen) {
    if (!chosen) return null;
    const productsByIdx = info.productsByIdx;
    const cachedProds = productsByIdx[chosen.idx];
    if (cachedProds !== undefined) return { products: cachedProds };

    const n = chem.nodes.length;
    let prods;
    if (chosen.kind === 'reduce') {
      const nextEdges = chem.edges.map((e, k) => (k === chosen.idx ? { ...e, order: e.order - 1 } : e));
      prods = [this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }))];
    } else if (chosen.kind === 'open_ring') {
      const nextEdges = chem.edges.filter((_, k) => k !== chosen.idx);
      prods = [this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }))];
    } else {
      const { idx, compA } = chosen;
      const buildFragment = (includeSet) => {
        const nodes = [];
        const remap = new Map();
        for (let i = 0; i < n; i++) {
          if (!includeSet.has(i)) continue;
          remap.set(i, nodes.length);
          nodes.push({ id: nodes.length, type: chem.nodes[i].type, charge: chem.nodes[i].charge });
        }
        const edges = [];
        for (let k = 0; k < chem.edges.length; k++) {
          if (k === idx) continue;
          const ce = chem.edges[k];
          if (remap.has(ce.a) && remap.has(ce.b)) {
            edges.push({ a: remap.get(ce.a), b: remap.get(ce.b), order: ce.order });
          }
        }
        return this.register(new Chemical({ nodes, edges }));
      };
      const compB = new Set();
      for (let i = 0; i < n; i++) {
        if (!compA.has(i)) compB.add(i);
      }
      prods = [buildFragment(compA), buildFragment(compB)];
    }
    productsByIdx[chosen.idx] = prods;
    return { products: prods };
  }
}

export const ChemicalRegistry = new Registry();
