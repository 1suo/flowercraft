// =====================================================================
// PURE MINIMAL EMERGENT CHEMISTRY — NO TEMPLATES, NO PREFERENCES
// =====================================================================

import { stableHashString, stableHashUint } from "./determinism.js";
import {
  projectMolecularGraphSpectrum,
  reflectanceFromCoefficients,
  spectrumToLinearRgb,
  summarizeSpectrumBands,
} from "./molecularSpectrum.js";
import { VF3 } from "./vf3.js";

const SCHEMES = {
  A: {
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1 },
    en: { bits: 4, shift: 2, mask: 0b1111, multiplier: 3.75 },
    radius: { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  },
  B: {
    valence: { bits: 2, shift: 0, mask: 0b11, offset: 1 },
    en: { bits: 3, shift: 2, mask: 0b111, multiplier: 1.75 },
    radius: { bits: 3, shift: 5, mask: 0b111, multiplier: 0.32, offset: 1 },
  },
  C: {
    valence: { bits: 3, shift: 0, mask: 0b111, offset: 1 },
    en: { bits: 3, shift: 3, mask: 0b111, multiplier: 1.75 },
    radius: { bits: 2, shift: 6, mask: 0b11, multiplier: 0.75, offset: 1 },
  },
};

const SCHEME_NAME = "A";
export const ACTIVE_SCHEME = SCHEMES[SCHEME_NAME];

const TRANSITION_CACHE_LIMIT = 4096;
const _ENUMERATE_TRANSITION_CACHE = new Map();
const _MATERIALIZE_TRANSITION_CACHE = new Map();

function _setBoundedCache(cache, key, value) {
  if (cache.size >= TRANSITION_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function _reactionEnvCacheKey(env) {
  const p = Math.round((Number(env?.pressure) || 0) * 100);
  const f = Math.round((Number(env?.fieldAlignment) || 0) * 100);
  const c = Math.round((Number(env?.catalyticHelp) || 0) * 100);
  return `${p}:${f}:${c}`;
}

const PHYS = {
  kB: 0.001987,
  VALENCE_WEIGHT: 0.5,
  EN_WEIGHT: 1.0,
  STERIC_WEIGHT: 0.1, // Stronger coordination pushback
};

const GENERATION = {
  valenceDist: { 1: 0.35, 2: 0.3, 3: 0.15, 4: 0.2 },
  en: { min: 0.0, max: 3.5, mean: 2.0, stddev: 0.8 },
  radius: { min: 1.0, max: 2.5, mean: 1.5, stddev: 0.4 },
};

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampByte(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampSigned(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function saturate(value, k = 1) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(value / (value + Math.max(0.000001, k)));
}

function q8(value) {
  return clampByte(clamp01(value) * 255);
}

function q8Signed(value) {
  return clampByte((clampSigned(value) + 1) * 127.5);
}

function mean(values) {
  if (!values?.length) return 0;
  let total = 0;
  for (const value of values) total += Number.isFinite(value) ? value : 0;
  return total / values.length;
}

function variance(values) {
  if (!values?.length) return 0;
  const m = mean(values);
  let total = 0;
  for (const value of values) {
    const delta = (Number.isFinite(value) ? value : 0) - m;
    total += delta * delta;
  }
  return total / values.length;
}

function quantizedUnitHash(key) {
  return (stableHashUint(String(key)) >>> 0) / 0xffffffff;
}

function rgbToHue(rgb) {
  const [r, g, b] = rgb.map(clamp01);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d <= 0.000001) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return ((h / 6) + 1) % 1;
}

function directRgbProjection(rawChannels) {
  const rgb = rawChannels.map(clamp01);
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  return {
    rgb,
    hue: rgbToHue(rgb),
    saturation: max > 0.000001 ? clamp01((max - min) / max) : 0,
    value: max,
    rawChannels,
  };
}

function projectMolecularGraphRgb(fields, boundary = false) {
  const coefficients = projectMolecularGraphSpectrum(fields, { boundary });
  const spectrum = reflectanceFromCoefficients(coefficients.absorption, coefficients.scattering);
  return { ...directRgbProjection(spectrumToLinearRgb(spectrum)), spectrum, coefficients };
}

const MOTIF_CANONICAL_PERMUTATION_CAP = 64;
const SITE_DESCRIPTOR_LIMIT = 8;
const MOTIF_SPECTRUM_LIMIT = 16;
const INTERACTION_CANDIDATE_LIMIT = 12;
const TRANSITION_OPERATOR_ORDER = {
  BOND_FORM: 0,
  SYNTHESIS: 1,
  EXCHANGE: 2,
  CHARGE_TRANSFER: 3,
  BOND_BREAK: 4,
  FRAGMENTATION: 5,
  NO_OP: 9,
};

// --- Emergent Matrix Utilities ---
const Matrix = {
  create(n) {
    return Array.from({ length: n }, () => new Float32Array(n));
  },
  trace(A) {
    let t = 0;
    for (let i = 0; i < A.length; i++) t += A[i][i];
    return t;
  },
  multiply(A, B) {
    const n = A.length;
    const C = Matrix.create(n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        let s = 0;
        for (let k = 0; k < n; k++) s += A[i][k] * B[k][j];
        C[i][j] = s;
      }
    }
    return C;
  },
  addScalarDiag(A, s) {
    const n = A.length;
    const B = Matrix.create(n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) B[i][j] = A[i][j];
      B[i][i] += s;
    }
    return B;
  },
  characteristicPolynomial(L) {
    const n = L.length;
    if (n === 0) return [1];
    const p = new Float32Array(n + 1);
    p[0] = 1;
    let M = L;
    for (let k = 1; k <= n; k++) {
      const tr = Matrix.trace(M);
      p[k] = -tr / k;
      if (k < n) {
        M = Matrix.multiply(L, Matrix.addScalarDiag(M, p[k]));
      }
    }
    return p;
  },
};

class RNG {
  constructor(seed) {
    this.s = seed >>> 0;
  }
  next() {
    this.s = (this.s * 1664525 + 1013904223) >>> 0;
    return this.s / 0x100000000;
  }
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
let chemicalCounter = 0;

// Flyweight registry for unique chemical structures
export class ChemicalRegistry {
  static registry = new Map(); // invariant structural key -> isomorphism bucket
  static aliases = new Map(); // ids / explicit lookup keys -> Chemical instance
  static ambiguousAliases = new Set(); // ids reused by non-isomorphic molecules

  static clear() {
    this.registry.clear();
    this.aliases.clear();
    this.ambiguousAliases.clear();
    atomCounter = 0;
    chemicalCounter = 0;
  }

  static get(key) {
    if (!key) return null;
    if (this.ambiguousAliases.has(key)) return null;
    if (this.aliases.has(key)) {
      return this.aliases.get(key);
    }
    if (this.registry.has(key)) {
      return this.registry.get(key)[0] || null;
    }
    const chem = Chemical.fromNotation(key);
    const registered = this.register(chem);
    this.aliases.set(key, registered);
    return registered;
  }

  static isCanonical(chemical) {
    return Boolean(chemical?.id && this.aliases.get(chemical.id) === chemical);
  }

  static register(chemical) {
    const aliasIsAmbiguous = this.ambiguousAliases.has(chemical.id);
    const aliased = aliasIsAmbiguous ? null : this.aliases.get(chemical.id);
    if (aliased) {
      if (aliased === chemical || aliased.isIsomorphicTo(chemical)) return aliased;
      this.aliases.delete(chemical.id);
      this.ambiguousAliases.add(chemical.id);
    }
    const key = chemical.getStructuralKey();
    if (this.registry.has(key)) {
      const bucket = this.registry.get(key);
      const existing = bucket.find((candidate) => candidate.isIsomorphicTo(chemical));
      if (existing) {
        if (!this.ambiguousAliases.has(chemical.id)) this.aliases.set(chemical.id, existing);
        return existing;
      }
      bucket.push(chemical);
      if (!this.ambiguousAliases.has(chemical.id)) this.aliases.set(chemical.id, chemical);
      return chemical;
    }
    this.registry.set(key, [chemical]);
    if (!this.ambiguousAliases.has(chemical.id)) this.aliases.set(chemical.id, chemical);
    return chemical;
  }
}

function edgeEnergy(i, j, nodes, degrees) {
  const vi = Chemical.extractValence(nodes[i].type);
  const vj = Chemical.extractValence(nodes[j].type);
  const di = degrees[i] || 0;
  const dj = degrees[j] || 0;

  const ri = Chemical.extractRadius(nodes[i].type);
  const rj = Chemical.extractRadius(nodes[j].type);

  // 1. Valence Mismatch (Core force)
  // Linear hunger penalty.
  const valence = PHYS.VALENCE_WEIGHT * (di - vi + (dj - vj));

  // 2. Polar Attraction / Electronic Compatibility
  // Instead of a simple penalty for difference, we model it as:
  // Similar EN (covalent) is good, High difference (ionic) is ALSO good.
  // Medium difference is "strained".
  const eni = Chemical.extractEN(nodes[i].type);
  const enj = Chemical.extractEN(nodes[j].type);
  const enDiff = Math.abs(eni - enj);
  // Emergent curve: stable at diff ~0 (covalent) and diff > 2 (ionic)
  const enFactor = (enDiff * (2.5 - enDiff)); // Quadratic that peaks (penalty) at 1.25
  const enPenalty = PHYS.EN_WEIGHT * enFactor;

  // 3. Steric Hindrance (Coordination Pressure)
  // Non-linear coordination limit. Small atoms quickly become crowded.
  // We use the ratio of degree to radius cubed to represent volumetric pressure.
  const stericPenalty = PHYS.STERIC_WEIGHT * ( Math.pow(di / ri, 3) + Math.pow(dj / rj, 3) );

  return valence + enPenalty + stericPenalty;
}

function willTransition(E, T, key) {
  // Deterministic Threshold: Reaction happens if energetically favorable (E <= 0)
  // or if thermal energy is sufficient to overcome the barrier.
  // Using a simplified Arrhenius-like threshold for deterministic simulation.
  // We allow a small thermal window where slightly positive E is accepted.
  const thermalThreshold = T * PHYS.kB * 0.5; 
  return E <= thermalThreshold;
}

function canonicalSignature(nodesIdx, edges, nodes, degrees) {
  const sigs = nodesIdx
    .map((i) => {
      const v = Chemical.extractValence(nodes[i].type);
      const e = Math.round(Chemical.extractEN(nodes[i].type) * 10);
      const d = degrees[i] || 0;
      return `${v}:${e}:${d}`;
    })
    .sort()
    .join(",");

  const eSigs = edges
    .map(([a, b]) => {
      const ia = nodesIdx.indexOf(a);
      const ib = nodesIdx.indexOf(b);
      return ia < ib ? `${ia}-${ib}` : `${ib}-${ia}`;
    })
    .sort()
    .join("|");

  return `${sigs}::${eSigs}`;
}

export class Chemical {
  constructor(id) {
    this.id = id;
    this.nodes = [];
    this.edges = [];
    this.topology = [];
    this.motifs = [];
    this._cache = {
      valid: false,
      core: null,
      full: null,
      formalFields: null,
      formalEnergyTerms: null,
      formalChargeTotal: null,
      traitVector: null,
      renderProjection: null,
      siteDescriptors: null,
      siteDescriptorValues: null,
      motifSpectrum: null,
      motifDiagnostics: null,
      siteDescriptorsByLimit: new Map(),
      motifSpectrumByKey: new Map(),
      motifDiagnosticsByKey: new Map(),
      motifHistogramByRadius: new Map(),
      edgeSeparatesByKey: new Map(),
    };
    this._descriptor = null; // BigUint64 bit-packed properties
    this._structuralKey = null;
    this._ecologySummary = null;
    this._serializedCache = null;
    this.position = { x: 0, y: 0, z: 0 };
  }

  getStructuralKey() {
    if (this._structuralKey) return this._structuralKey;

    if (!this.topology || this.topology.length !== this.nodes.length) this.initTopology();
    const edgeByPair = new Map();
    for (const edge of this.edges) {
      const key = Chemical._edgeKey(edge[0], edge[1]);
      if (!edgeByPair.has(key)) edgeByPair.set(key, edge);
    }
    let labels = this.nodes.map((node, index) => [
      node.type ?? 0,
      node.charge || 0,
      node.chirality || 0,
      this.topology[index]?.adj?.size || 0,
    ].join(":"));
    for (let round = 0; round < Math.max(1, this.nodes.length); round++) {
      const next = this.nodes.map((_, index) => {
        const neighborhood = [];
        for (const neighbor of this.topology[index]?.adj || []) {
          const edge = edgeByPair.get(Chemical._edgeKey(index, neighbor));
          neighborhood.push(`${this._edgeOrder(edge)}>${labels[neighbor]}`);
        }
        neighborhood.sort();
        return stableHashString(`${labels[index]}|${neighborhood.join(",")}`);
      });
      if (next.every((label, index) => label === labels[index])) break;
      labels = next;
    }
    const nodeTokens = labels.slice().sort();
    const edgeTokens = this.edges.map((edge) => {
      const left = labels[edge[0]];
      const right = labels[edge[1]];
      return `${left < right ? left : right}:${left < right ? right : left}:${this._edgeOrder(edge)}`;
    }).sort();
    this._structuralKey = `wl2:n${this.nodes.length}[${nodeTokens.join(",")}]e${this.edges.length}[${edgeTokens.join(",")}]`;
    return this._structuralKey;
  }

  isIsomorphicTo(other) {
    if (!other || this.nodes.length !== other.nodes.length || this.edges.length !== other.edges.length) return false;
    if (this.getStructuralKey() !== other.getStructuralKey()) return false;
    const adjacency = (chemical) => {
      const rows = Array.from({ length: chemical.nodes.length }, () => new Map());
      for (const edge of chemical.edges) {
        const order = chemical._edgeOrder(edge);
        rows[edge[0]].set(edge[1], order);
        rows[edge[1]].set(edge[0], order);
      }
      return rows;
    };
    const leftAdj = adjacency(this);
    const rightAdj = adjacency(other);
    const label = (node) => `${node.type ?? 0}:${node.charge || 0}:${node.chirality || 0}`;
    const candidates = this.nodes.map((node, left) => other.nodes
      .map((otherNode, right) => ({ otherNode, right }))
      .filter(({ otherNode, right }) => label(node) === label(otherNode) && leftAdj[left].size === rightAdj[right].size)
      .map(({ right }) => right));
    if (candidates.some((values) => values.length === 0)) return false;
    const order = this.nodes.map((_, index) => index)
      .sort((a, b) => candidates[a].length - candidates[b].length || rightAdj[b]?.size - rightAdj[a]?.size || a - b);
    const mapping = new Map();
    const used = new Set();
    let steps = 0;
    const search = (depth) => {
      if (++steps > 100000) return false;
      if (depth >= order.length) return true;
      const left = order[depth];
      for (const right of candidates[left]) {
        if (used.has(right)) continue;
        let compatible = true;
        for (const [mappedLeft, mappedRight] of mapping.entries()) {
          if ((leftAdj[left].get(mappedLeft) || 0) !== (rightAdj[right].get(mappedRight) || 0)) {
            compatible = false;
            break;
          }
        }
        if (!compatible) continue;
        mapping.set(left, right);
        used.add(right);
        if (search(depth + 1)) return true;
        mapping.delete(left);
        used.delete(right);
      }
      return false;
    };
    return search(0);
  }

  getDescriptor() {
    if (this._descriptor !== null && this._cache.valid) return this._descriptor;

    const props = this._computeCoreProperties();

    // Pack 8 re-imagined biological properties (8 bits each) into a BigInt
    // 0-7:   Size
    // 8-15:  Stiffness
    // 16-23: Fluidity
    // 24-31: Energy Density (scaled from ~0-1 range)
    // 32-39: Signal Potential
    // 40-47: Metabolic Reactivity
    // 48-55: Penetrability
    // 56-63: Stability/Persistence

    let d = BigInt(clampByte(props.size));
    d |= BigInt(clampByte(clamp01(props.stiffness) * 255)) << 8n;
    d |= BigInt(clampByte(clamp01(props.fluidity) * 255)) << 16n;
    d |= BigInt(clampByte(clamp01(props.energyDensity) * 255)) << 24n;
    d |= BigInt(clampByte(clamp01(props.signalPotential) * 255)) << 32n;
    d |= BigInt(clampByte(clamp01(props.reactivity) * 255)) << 40n;
    d |= BigInt(clampByte(clamp01(props.penetrability) * 255)) << 48n;
    d |= BigInt(clampByte(clamp01(props.stability) * 255)) << 56n;

    this._descriptor = BigInt.asUintN(64, d);
    return this._descriptor;
  }

  static extractFromDescriptor(descriptor, propertyIndex) {
    // propertyIndex: 0=size, 1=stiffness, 2=fluidity, 3=energyDensity,
    // 4=signalPotential, 5=reactivity, 6=penetrability, 7=stability
    const val = Number((descriptor >> BigInt(propertyIndex * 8)) & 0xffn);
    return propertyIndex === 0 ? val : val / 255;
  }

  static extractValence(type) {
    return (
      ((type >> ACTIVE_SCHEME.valence.shift) & ACTIVE_SCHEME.valence.mask) +
      (ACTIVE_SCHEME.valence.offset || 0)
    );
  }
  static extractEN(type) {
    return (
      ((type >> ACTIVE_SCHEME.en.shift) & ACTIVE_SCHEME.en.mask) /
      ACTIVE_SCHEME.en.multiplier
    );
  }
  static extractRadius(type) {
    return (
      ((type >> ACTIVE_SCHEME.radius.shift) & ACTIVE_SCHEME.radius.mask) *
        ACTIVE_SCHEME.radius.multiplier +
      ACTIVE_SCHEME.radius.offset
    );
  }
  static extractMass(type) {
    // Emergent mass derived from all 3 properties
    const v = Chemical.extractValence(type);
    const en = Chemical.extractEN(type);
    const r = Chemical.extractRadius(type);
    // Bigger radius and more valence usually means a "heavier" atom core
    return (v * 10 + r * 15 + en * 5) / 100; // 0.2 to ~1.2 range
  }
  static getAtomSymbol(node) {
    if (!node) return "Xx";
    const t = (node.type ?? 0) & 0xff;
    const high = (t >> 4) & 0x0f;
    const low = t & 0x0f;
    return String.fromCharCode(65 + high) + String.fromCharCode(97 + low);
  }
  static _edgeKey(a, b) {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  static bondEnergy(a, b, bondOrder = 0) {
    const tempNodes = [{ type: a.type }, { type: b.type }];
    const degs = [1, 1]; // Assume formed
    const E = edgeEnergy(0, 1, tempNodes, degs);
    // Base stability from energy
    const base = Math.max(0, 1.0 - Math.max(0, E * 0.5));
    // Mass influence: heavier atoms form more "sluggish"/stable bonds
    const massA = Chemical.extractMass(a.type);
    const massB = Chemical.extractMass(b.type);
    const massFactor = (massA + massB) / 2;

    const orderMul = bondOrder === 2 ? 2.5 : bondOrder === 1 ? 1.8 : 1.0;
    return base * 0.35 * orderMul * (0.8 + massFactor * 0.2);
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
  static getNodeColor(n) {
    const en = Chemical.extractEN(n.type);
    const valence = Chemical.extractValence(n.type);
    const radius = Chemical.extractRadius(n.type);
    const charge = n.charge || 0;

    const vS = ACTIVE_SCHEME.valence;
    const eS = ACTIVE_SCHEME.en;
    const rS = ACTIVE_SCHEME.radius;

    const maxEN = eS.mask / eS.multiplier;
    const maxVal = Math.pow(2, vS.bits) - 1 + vS.offset;
    const maxRad = rS.mask * rS.multiplier + rS.offset;

    // Normalized R: EN (0 to maxEN)
    const r = Math.min(
      1,
      Math.max(0, en / maxEN + (charge > 0 ? charge * 0.2 : 0)),
    );
    // Normalized G: Valence (offset to maxVal)
    const g = Math.min(
      1,
      Math.max(0, (valence - vS.offset) / (maxVal - vS.offset)),
    );
    // Normalized B: Radius (offset to maxRad)
    const b = Math.min(
      1,
      Math.max(
        0,
        (radius - rS.offset) / (maxRad - rS.offset) +
          (charge < 0 ? -charge * 0.2 : 0),
      ),
    );

    return [r, g, b];
  }

  static composeAtomType({ valence = 2, enByte = 128, radiusByte = 128 } = {}) {
    const v = Math.max(1, Math.min(4, Math.round(valence)));
    const vBits = Math.max(0, Math.min(ACTIVE_SCHEME.valence.mask, v - ACTIVE_SCHEME.valence.offset));
    const enBits = Math.max(
      0,
      Math.min(ACTIVE_SCHEME.en.mask, Math.round((Math.max(0, Math.min(255, enByte)) / 255) * ACTIVE_SCHEME.en.mask)),
    );
    const radiusBits = Math.max(
      0,
      Math.min(ACTIVE_SCHEME.radius.mask, Math.round((Math.max(0, Math.min(255, radiusByte)) / 255) * ACTIVE_SCHEME.radius.mask)),
    );
    return (
      (vBits << ACTIVE_SCHEME.valence.shift)
      | (enBits << ACTIVE_SCHEME.en.shift)
      | (radiusBits << ACTIVE_SCHEME.radius.shift)
    ) & 0xff;
  }

  _invalidateCache() {
    this._cache.valid = false;
    this._cache.core = null;
    this._cache.full = null;
    this._cache.formalFields = null;
    this._cache.formalEnergyTerms = null;
    this._cache.formalChargeTotal = null;
    this._cache.traitVector = null;
    this._cache.renderProjection = null;
    this._cache.siteDescriptors = null;
    this._cache.siteDescriptorValues = null;
    this._cache.motifSpectrum = null;
    this._cache.motifDiagnostics = null;
    this._cache.siteDescriptorsByLimit.clear();
    this._cache.motifSpectrumByKey.clear();
    this._cache.motifDiagnosticsByKey.clear();
    this._cache.motifHistogramByRadius.clear();
    this._cache.edgeSeparatesByKey.clear();
    // this._descriptor stays as is, getDescriptor handles it via valid flag, 
    // but we can clear it to be safe/clean
    this._descriptor = null; 
    this._structuralKey = null;
    this._ecologySummary = null;
    this._serializedCache = null;
  }

  initTopology() {
    this.topology = new Array(this.nodes.length);
    this._motifsComputed = false; // Lazy flag instead of computing

    for (let i = 0; i < this.nodes.length; i++) {
      const val = Chemical.extractValence(this.nodes[i].type);
      this.topology[i] = { adj: new Set(), degree: 0, freeValence: val };
    }

    for (const [a, b, bt] of this.edges) {
      if (this.topology[a] && this.topology[b]) {
        this.topology[a].adj.add(b);
        this.topology[b].adj.add(a);
        const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;
        this.topology[a].degree++;
        this.topology[b].degree++;
        this.topology[a].freeValence = Math.max(
          0,
          this.topology[a].freeValence - w,
        );
        this.topology[b].freeValence = Math.max(
          0,
          this.topology[b].freeValence - w,
        );
      }
    }

    // REMOVED: this._detectMotifs(); - now lazy
    this._invalidateCache();
  }

  _ensureMotifs() {
    if (!this._motifsComputed) {
      this._detectMotifs();
      this._motifsComputed = true;
    }
  }

  _detectMotifs() {
    if (this.nodes.length === 0) return;

    const bccs = this._findBiconnectedComponents();
    const motifs = [];

    for (const bccEdges of bccs) {
      const nodeSet = new Set();
      for (const [u, v] of bccEdges) {
        nodeSet.add(u);
        nodeSet.add(v);
      }
      const nodeIds = [...nodeSet].sort((a, b) => a - b);

      const E = bccEdges.length;
      const V = nodeIds.length;
      const M = E - V + 1;

      const sig = this._computeCanonicalSignature(nodeIds, bccEdges);
      const energy = this._computeGroupEnergy(nodeIds);

      motifs.push({
        nodes: nodeIds,
        signature: sig,
        energy: energy,
        cyclomatic: M,
        size: V,
      });
    }

    this.motifs = this._pruneOverlaps(motifs);
  }

  _findBiconnectedComponents() {
    const n = this.nodes.length;
    const discoveryTime = new Array(n).fill(-1);
    const lowLink = new Array(n).fill(-1);
    const parent = new Array(n).fill(-1);
    const stack = [];
    const bccs = [];
    let time = 0;

    const findBCCs = (u) => {
      discoveryTime[u] = lowLink[u] = time++;

      const neighbors = this.topology[u]?.adj || [];
      for (const v of neighbors) {
        if (v === parent[u]) continue;

        if (discoveryTime[v] !== -1) {
          lowLink[u] = Math.min(lowLink[u], discoveryTime[v]);
          if (discoveryTime[v] < discoveryTime[u]) {
            stack.push([u, v]);
          }
        } else {
          parent[v] = u;
          stack.push([u, v]);
          findBCCs(v);
          lowLink[u] = Math.min(lowLink[u], lowLink[v]);

          if (lowLink[v] >= discoveryTime[u]) {
            const bccEdges = [];
            while (true) {
              const edge = stack.pop();
              bccEdges.push(edge);
              if (edge[0] === u && edge[1] === v) break;
            }
            bccs.push(bccEdges);
          }
        }
      }
    };

    for (let i = 0; i < n; i++) {
      if (discoveryTime[i] === -1) findBCCs(i);
    }
    return bccs;
  }

  _computeCanonicalSignature(nodeIds, bccEdges) {
    const n = nodeIds.length;
    const L = Matrix.create(n);
    const idMap = new Map(nodeIds.map((id, i) => [id, i]));

    // Build local Laplacian
    for (const [u, v] of bccEdges) {
      const i = idMap.get(u);
      const j = idMap.get(v);
      L[i][i]++;
      L[j][j]++;
      L[i][j] = -1;
      L[j][i] = -1;
    }

    const poly = Matrix.characteristicPolynomial(L);
    // Use polynomial coefficients as emergent spectral signature
    const specSig = Array.from(poly.slice(0, -1))
      .map((c) => Math.round(Math.abs(c)).toString(36))
      .join("");

    const E = bccEdges.length;
    const V = nodeIds.length;
    const M = E - V + 1;

    const atoms = {};
    for (const id of nodeIds) {
      const sym = Chemical.getAtomSymbol(this.nodes[id]);
      atoms[sym] = (atoms[sym] || 0) + 1;
    }
    const atomStr = Object.entries(atoms)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([s, n]) => (n > 1 ? `${s}${n}` : s))
      .join("");

    return `τ${M}S${V}[${atomStr}]φ${specSig}`;
  }

  _computeGroupEnergy(nodeIds) {
    let totalE = 0;
    const degrees = this._getDegrees();

    for (const i of nodeIds) {
      const v = Chemical.extractValence(this.nodes[i].type);
      const d = degrees[i];
      totalE += Math.abs(v - d) * 0.1;
    }

    const nodeSet = new Set(nodeIds);
    for (const [a, b, bt] of this.edges) {
      if (nodeSet.has(a) && nodeSet.has(b)) {
        totalE += Math.abs(edgeEnergy(a, b, this.nodes, degrees));
      }
    }

    return +(totalE / Math.max(1, nodeIds.length)).toFixed(3);
  }

  _pruneOverlaps(motifs) {
    const pruned = [];
    // Sort by complexity (cyclomatic number) then size
    motifs.sort((a, b) => {
      if (a.cyclomatic !== b.cyclomatic) return b.cyclomatic - a.cyclomatic;
      return b.size - a.size;
    });

    for (const motif of motifs) {
      let isDuplicate = false;
      for (const existing of pruned) {
        // Since BCCs are edge-disjoint, we only worry about isomorphic motifs
        // that might have been detected separately or are structurally identical.
        if (this._areIsomorphic(motif, existing)) {
          isDuplicate = true;
          break;
        }
      }
      if (!isDuplicate) pruned.push(motif);
    }
    return pruned;
  }

  _toVf3Graph(nodeIds, edges) {
    const idMap = new Map(nodeIds.map((id, i) => [id, i]));
    return {
      nodes: nodeIds.map((id) => ({
        id: idMap.get(id),
        type: this.nodes[id].type,
      })),
      links: edges.map((e) => ({
        source: idMap.get(e[0]),
        target: idMap.get(e[1]),
        type: e[2],
      })),
    };
  }

  _areIsomorphic(m1, m2) {
    if (m1.size !== m2.size || m1.cyclomatic !== m2.cyclomatic) return false;

    // Quick signature check first
    if (m1.signature !== m2.signature) return false;

    const g1 = this._toVf3Graph(m1.nodes, this._getEdgesForNodes(m1.nodes));
    const g2 = this._toVf3Graph(m2.nodes, this._getEdgesForNodes(m2.nodes));

    const vf3 = new VF3(g1, g2, {
      undirected: true,
      nodeCompat: (n1, n2) => n1.type === n2.type,
      edgeCompat: (e1, e2) => e1.type === e2.type,
    });

    return vf3.solve(true).length > 0;
  }

  _getEdgesForNodes(nodeIds) {
    const nodeSet = new Set(nodeIds);
    return this.edges.filter((e) => nodeSet.has(e[0]) && nodeSet.has(e[1]));
  }

  _edgeOrder(edge) {
    return Math.max(1, Math.min(3, 1 + (edge?.[2] || 0)));
  }

  _getSchemeRanges() {
    const enMax = ACTIVE_SCHEME.en.mask / ACTIVE_SCHEME.en.multiplier;
    const rMin = ACTIVE_SCHEME.radius.offset || 0;
    const rMax = ACTIVE_SCHEME.radius.mask * ACTIVE_SCHEME.radius.multiplier + rMin;
    return { enMax: Math.max(0.000001, enMax), rMin, rMax: Math.max(rMin + 0.000001, rMax) };
  }

  _computeFormalFields() {
    if (this._cache.formalFields) return this._cache.formalFields;
    if (!this.nodes?.length) {
      const empty = {
        nodes: [],
        edges: [],
        cycleRank: 0,
        compactness: 0,
        meanCycleStrain: 0,
        components: 0,
      };
      this._cache.formalFields = empty;
      return empty;
    }
    if (!this.topology || this.topology.length !== this.nodes.length) {
      this.initTopology();
    }

    const { enMax, rMin, rMax } = this._getSchemeRanges();
    const components = this._countConnectedComponents();
    const cycleRank = Math.max(0, this.edges.length - this.nodes.length + components);
    const weightedUse = new Array(this.nodes.length).fill(0);
    const degree = new Array(this.nodes.length).fill(0);
    const edgeByPair = new Map();
    for (const edge of this.edges) {
      const [a, b] = edge;
      const edgeKey = Chemical._edgeKey(a, b);
      if (!edgeByPair.has(edgeKey)) edgeByPair.set(edgeKey, edge);
      const order = this._edgeOrder(edge);
      if (weightedUse[a] !== undefined) weightedUse[a] += order;
      if (weightedUse[b] !== undefined) weightedUse[b] += order;
      if (degree[a] !== undefined) degree[a]++;
      if (degree[b] !== undefined) degree[b]++;
    }

    const cycleIncidence = new Array(this.nodes.length).fill(0);
    const cyclicEdgeKeys = new Set();
    const bccs = this._findBiconnectedComponents();
    for (const bccEdges of bccs) {
      const nodeSet = new Set();
      for (const [a, b] of bccEdges) {
        nodeSet.add(a);
        nodeSet.add(b);
      }
      if (bccEdges.length - nodeSet.size + 1 <= 0) continue;
      for (const node of nodeSet) cycleIncidence[node] = Math.min(3, cycleIncidence[node] + 1);
      for (const [a, b] of bccEdges) cyclicEdgeKeys.add(Chemical._edgeKey(a, b));
    }

    const nodeFields = this.nodes.map((node, index) => {
      const valence = Math.max(1, Chemical.extractValence(node.type));
      const en = Chemical.extractEN(node.type);
      const radius = Chemical.extractRadius(node.type);
      const mass = clamp01(Chemical.extractMass(node.type) / 1.2);
      const use = weightedUse[index] || 0;
      const freeRaw = valence - use;
      const free = clamp01(freeRaw / valence);
      const over = clamp01((use - valence) / valence);
      const satVal = clamp01(use / valence);
      const enN = clamp01(en / enMax);
      const rN = clamp01((radius - rMin) / (rMax - rMin));
      let chargeSum = 0;
      for (const nb of this.topology[index]?.adj || []) {
        const edge = edgeByPair.get(Chemical._edgeKey(index, nb));
        const order = this._edgeOrder(edge);
        chargeSum += order * (Chemical.extractEN(this.nodes[nb].type) - en);
      }
      const partialCharge = clampSigned(chargeSum / Math.max(1, valence * enMax));
      const formalCharge = Math.max(-3, Math.min(3, Math.round(node.charge || 0)));
      const charge = clampSigned(partialCharge + formalCharge / 3);
      const steric = clamp01((use / Math.max(0.25, radius)) ** 3 / 8);
      const branch = clamp01(Math.max(0, degree[index] - 2) / 3);
      const cycle = clamp01((cycleIncidence[index] || 0) / 3);
      return {
        index,
        type: node.type || 0,
        valence,
        en,
        radius,
        mass,
        degree: degree[index] || 0,
        use,
        freeRaw,
        free,
        over,
        satVal,
        enN,
        rN,
        partialCharge,
        formalCharge,
        charge,
        steric,
        branch,
        cycle,
      };
    });

    const edgeFields = this.edges.map((edge, index) => {
      const [a, b] = edge;
      const na = nodeFields[a];
      const nb = nodeFields[b];
      const order = this._edgeOrder(edge);
      const orderN = order / 3;
      const enDiff = Math.abs((na?.en || 0) - (nb?.en || 0)) / enMax;
      const ionicFit = clamp01(1 - Math.abs(enDiff - 0.75) / 0.75);
      const covalentFit = clamp01(1 - enDiff);
      const polarity = clampSigned(((nb?.en || 0) - (na?.en || 0)) / enMax);
      const valenceStress = clamp01(((na?.over || 0) + (nb?.over || 0) + (1 - (na?.free || 0)) * (1 - (nb?.free || 0)) * 0.25) / 1.25);
      const stericStress = clamp01(((na?.steric || 0) + (nb?.steric || 0)) / 2);
      const fieldStress = clamp01(enDiff * (1 - ionicFit));
      const bondStrain = clamp01(0.4 * valenceStress + 0.25 * stericStress + 0.2 * fieldStress + 0.15 * Math.abs(orderN - 0.34));
      const bondStability = clamp01(0.35 * (1 - bondStrain) + 0.25 * Math.max(covalentFit, ionicFit) + 0.25 * orderN + 0.15 * mean([na?.mass || 0, nb?.mass || 0]));
      return {
        index,
        a,
        b,
        order,
        orderN,
        enDiff,
        ionicFit,
        covalentFit,
        polarity,
        valenceStress,
        stericStress,
        fieldStress,
        bondStrain,
        bondStability,
        bondEnergy: orderN * bondStability - bondStrain,
        cyclic: cyclicEdgeKeys.has(Chemical._edgeKey(a, b)),
      };
    });

    const localStrain = new Array(this.nodes.length).fill(0);
    const localCounts = new Array(this.nodes.length).fill(0);
    for (const edge of edgeFields) {
      localStrain[edge.a] += edge.bondStrain;
      localStrain[edge.b] += edge.bondStrain;
      localCounts[edge.a]++;
      localCounts[edge.b]++;
    }
    const enMean = mean(nodeFields.map((node) => node.enN));
    for (const node of nodeFields) {
      node.localBondStrain = localCounts[node.index] ? localStrain[node.index] / localCounts[node.index] : 0;
      node.accessibility = clamp01(0.45 * node.free + 0.25 * (1 - node.steric) + 0.2 * (1 - node.branch) + 0.1 * (1 - node.cycle));
      node.motifContext = clamp01(0.6 * node.cycle);
      node.polarityContext = clampSigned(0.7 * node.charge + 0.3 * (node.enN - enMean));
    }

    const fields = {
      nodes: nodeFields,
      edges: edgeFields,
      cycleRank,
      cycleRankNorm: saturate(cycleRank, 4),
      compactness: clamp01(this.edges.length / Math.max(1, this.nodes.length * (this.nodes.length - 1) / 2)),
      meanCycleStrain: mean(edgeFields.filter((edge) => edge.cyclic).map((edge) => edge.bondStrain)),
      components,
    };
    this._cache.formalFields = fields;
    return fields;
  }

  _motifCanonicalToken(rootIndex, radius, fields) {
    const dist = new Int16Array(this.nodes.length).fill(-1);
    const queue = [rootIndex];
    dist[rootIndex] = 0;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      if (dist[cur] >= radius) continue;
      for (const nb of this.topology[cur]?.adj || []) {
        if (dist[nb] !== -1) continue;
        dist[nb] = dist[cur] + 1;
        queue.push(nb);
      }
    }
    const ids = queue.filter((id) => dist[id] >= 0 && dist[id] <= radius);
    const idSet = new Set(ids);
    let colors = new Map();
    for (const id of ids) {
      const field = fields.nodes[id];
      colors.set(id, [
        dist[id],
        this.nodes[id]?.type || 0,
        q8(field?.free || 0),
        q8(Math.abs(field?.charge || 0)),
        q8(field?.steric || 0),
        q8(field?.branch || 0),
        q8(field?.cycle || 0),
      ].join(":"));
    }
    for (let round = 0; round < ids.length; round++) {
      let changed = false;
      const next = new Map();
      for (const id of ids) {
        const neighborColors = [];
        for (const nb of this.topology[id]?.adj || []) {
          if (!idSet.has(nb)) continue;
          const edge = this.edges.find((candidate) => (
            (candidate[0] === id && candidate[1] === nb) ||
            (candidate[1] === id && candidate[0] === nb)
          ));
          neighborColors.push(`${this._edgeOrder(edge)}>${colors.get(nb)}`);
        }
        neighborColors.sort();
        const value = `${colors.get(id)}|${neighborColors.join(",")}`;
        next.set(id, value);
        if (value !== colors.get(id)) changed = true;
      }
      colors = next;
      if (!changed) break;
    }

    const buckets = new Map();
    for (const id of ids) {
      const color = colors.get(id);
      if (!buckets.has(color)) buckets.set(color, []);
      buckets.get(color).push(id);
    }
    const orderedBuckets = [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b));
    let permutations = 1;
    for (const [, bucket] of orderedBuckets) {
      for (let i = 2; i <= bucket.length; i++) permutations *= i;
    }
    const overflow = permutations > MOTIF_CANONICAL_PERMUTATION_CAP;
    const orderedIds = orderedBuckets.flatMap(([, bucket]) => bucket.sort((a, b) => (
      overflow ? a - b : this._lexicalNodeOrder(a, b, idSet, fields)
    )));
    const localId = new Map(orderedIds.map((id, index) => [id, index]));
    const nodeTokens = orderedIds.map((id) => {
      const field = fields.nodes[id];
      return `n:${localId.get(id)}:${this.nodes[id]?.type || 0}:${q8(field.free)}:${q8((field.charge + 1) / 2)}:${q8(field.steric)}:${q8(field.branch)}:${q8(field.cycle)}`;
    });
    const edgeTokens = [];
    for (const edge of fields.edges) {
      if (!idSet.has(edge.a) || !idSet.has(edge.b)) continue;
      const left = Math.min(localId.get(edge.a), localId.get(edge.b));
      const right = Math.max(localId.get(edge.a), localId.get(edge.b));
      edgeTokens.push(`e:${left}:${right}:${edge.order}:${q8(edge.bondStrain)}:${q8(edge.bondStability)}:${q8((edge.polarity + 1) / 2)}`);
    }
    edgeTokens.sort();
    return {
      token: `${radius}|${nodeTokens.join(";")}|${edgeTokens.join(";")}`,
      overflow,
      nodeCount: orderedIds.length,
      edgeCount: edgeTokens.length,
      strainWeight: edgeTokens.length,
      accessibilityWeight: orderedIds.reduce((sum, id) => sum + (fields.nodes[id]?.accessibility || 0), 0),
    };
  }

  _lexicalNodeOrder(a, b, idSet, fields) {
    const encode = (id) => {
      const neighbors = [];
      for (const nb of this.topology[id]?.adj || []) {
        if (!idSet.has(nb)) continue;
        const field = fields.nodes[nb];
        neighbors.push(`${this.nodes[nb]?.type || 0}:${q8(field?.free || 0)}:${q8(Math.abs(field?.charge || 0))}`);
      }
      neighbors.sort();
      const field = fields.nodes[id];
      return `${this.nodes[id]?.type || 0}:${q8(field?.free || 0)}:${q8(Math.abs(field?.charge || 0))}:${neighbors.join(",")}:${id}`;
    };
    return encode(a).localeCompare(encode(b));
  }

  getMotifSpectrum(radius = 2, limit = MOTIF_SPECTRUM_LIMIT) {
    const safeRadius = Math.max(1, Math.min(3, Math.round(radius || 2)));
    const safeLimit = Math.max(1, Math.min(MOTIF_SPECTRUM_LIMIT, Math.round(limit || MOTIF_SPECTRUM_LIMIT)));
    const cacheKey = `${safeRadius}:${safeLimit}`;
    const cached = this._cache.motifSpectrumByKey?.get(cacheKey);
    if (cached) {
      this._cache.motifSpectrum = { key: cacheKey, values: cached.values };
      this._cache.motifDiagnostics = cached.diagnostics;
      return cached.values;
    }
    let histogramData = this._cache.motifHistogramByRadius.get(safeRadius);
    if (!histogramData) {
      const fields = this._computeFormalFields();
      const histogram = new Map();
      let canonicalizationOverflowWeight = 0;
      let canonicalizationOverflowCount = 0;
      for (let root = 0; root < this.nodes.length; root++) {
        for (let r = 1; r <= safeRadius; r++) {
          const canonical = this._motifCanonicalToken(root, r, fields);
          const hash = stableHashString(canonical.token);
          const weight = 1 + 0.25 * canonical.edgeCount + 0.25 * canonical.accessibilityWeight;
          const current = histogram.get(hash) || { hash, radius: r, count: 0, weight: 0 };
          current.count += 1;
          current.weight += weight;
          current.radius = Math.min(current.radius, r);
          histogram.set(hash, current);
          if (canonical.overflow) {
            canonicalizationOverflowCount += 1;
            canonicalizationOverflowWeight += weight;
          }
        }
      }
      const orderedEntries = [...histogram.values()]
        .sort((a, b) => b.weight - a.weight || a.radius - b.radius || String(a.hash).localeCompare(String(b.hash)));
      histogramData = {
        orderedEntries,
        canonicalizationOverflowWeight,
        canonicalizationOverflowCount,
      };
      this._cache.motifHistogramByRadius.set(safeRadius, histogramData);
    }
    const { orderedEntries, canonicalizationOverflowWeight, canonicalizationOverflowCount } = histogramData;
    const discardedEntries = orderedEntries.slice(safeLimit);
    const values = orderedEntries.slice(0, safeLimit)
      .map((entry) => ({
        hash: entry.hash,
        hashUnit: quantizedUnitHash(entry.hash),
        radius: entry.radius,
        count: entry.count,
        weight: +entry.weight.toFixed(6),
      }));
    const diagnostics = {
      overflowWeight: discardedEntries.reduce((sum, entry) => sum + entry.weight, 0),
      overflowCount: discardedEntries.length,
      canonicalizationOverflowWeight,
      canonicalizationOverflowCount,
      totalWeight: orderedEntries.reduce((sum, entry) => sum + entry.weight, 0),
    };
    this._cache.motifDiagnostics = diagnostics;
    this._cache.motifSpectrum = { key: cacheKey, values };
    this._cache.motifSpectrumByKey.set(cacheKey, { values, diagnostics });
    this._cache.motifDiagnosticsByKey.set(cacheKey, diagnostics);
    return values;
  }

  getSiteDescriptors(limit = SITE_DESCRIPTOR_LIMIT) {
    const safeLimit = Math.max(1, Math.min(SITE_DESCRIPTOR_LIMIT, Math.round(limit || SITE_DESCRIPTOR_LIMIT)));
    const cached = this._cache.siteDescriptorsByLimit?.get(safeLimit);
    if (cached) {
      this._cache.siteDescriptors = { limit: safeLimit, values: cached };
      return cached;
    }
    if (!this._cache.siteDescriptorValues) {
      const fields = this._computeFormalFields();
      this._cache.siteDescriptorValues = fields.nodes
        .map((node) => ({
          atomIndex: node.index,
          values: [
            node.index,
            node.free,
            node.enN,
            node.charge,
            node.accessibility,
            node.localBondStrain,
            node.motifContext,
            node.polarityContext,
          ],
          score: 0.4 * node.free + 0.25 * node.accessibility + 0.2 * node.localBondStrain + 0.15 * Math.abs(node.polarityContext),
          free: node.free,
          strain: node.localBondStrain,
          accessibility: node.accessibility,
          polarity: node.polarityContext,
        }))
        .sort((a, b) => b.score - a.score || b.free - a.free || b.strain - a.strain || a.atomIndex - b.atomIndex);
    }
    const values = this._cache.siteDescriptorValues.slice(0, safeLimit).map((entry) => ({
      ...entry,
      values: [...entry.values],
    }));
    this._cache.siteDescriptors = { limit: safeLimit, values };
    this._cache.siteDescriptorsByLimit.set(safeLimit, values);
    return values;
  }

  getTraitVector() {
    if (this._cache.traitVector) return this._cache.traitVector;
    const fields = this._computeFormalFields();
    const motifs = this.getMotifSpectrum(2, MOTIF_SPECTRUM_LIMIT);
    const motifTotal = motifs.reduce((sum, entry) => sum + entry.weight, 0) + (this._cache.motifDiagnostics?.overflowWeight || 0);
    let exactMotifEntropy = 0;
    if (motifTotal > 0) {
      for (const entry of motifs) {
        const p = entry.weight / motifTotal;
        if (p > 0) exactMotifEntropy -= p * Math.log2(p);
      }
      const overflow = this._cache.motifDiagnostics?.overflowWeight || 0;
      if (overflow > 0) {
        const p = overflow / motifTotal;
        exactMotifEntropy -= p * Math.log2(p);
      }
      exactMotifEntropy = clamp01(exactMotifEntropy / Math.log2(Math.max(2, motifs.length + (this._cache.motifDiagnostics?.overflowWeight ? 1 : 0))));
    }
    const coarseMotifBins = new Map();
    for (const node of fields.nodes) {
      const polarityBand = node.charge < -0.2 ? -1 : node.charge > 0.2 ? 1 : 0;
      const key = [
        Math.min(3, node.degree),
        Math.min(3, Math.floor(node.free * 4)),
        Math.min(3, Math.floor(node.localBondStrain * 4)),
        polarityBand,
        node.cycle > 0 ? 1 : 0,
      ].join(':');
      coarseMotifBins.set(key, (coarseMotifBins.get(key) || 0) + 1);
    }
    let coarseMotifEntropy = 0;
    for (const count of coarseMotifBins.values()) {
      const p = count / Math.max(1, fields.nodes.length);
      if (p > 0) coarseMotifEntropy -= p * Math.log2(p);
    }
    coarseMotifEntropy = clamp01(coarseMotifEntropy / Math.log2(12));
    const motifEntropy = clamp01(0.15 * exactMotifEntropy + 0.85 * coarseMotifEntropy);
    const dominantMotifStrength = motifTotal > 0 ? clamp01((motifs[0]?.weight || 0) / motifTotal) : 0;
    const exposedPolar = saturate(fields.nodes.filter((node) => node.accessibility > 0.35 && Math.abs(node.charge) > 0.25).length, 6);
    const unstableExposed = saturate(fields.nodes.filter((node) => node.accessibility > 0.35 && (node.free > 0.25 || node.localBondStrain > 0.35)).length, 6);
    const exposedShell = saturate(fields.nodes.filter((node) => node.accessibility > 0.35).length, 8);
    const sizeMass = saturate(fields.nodes.reduce((sum, node) => sum + node.mass, 0), 8);
    const meanOrder = mean(fields.edges.map((edge) => edge.orderN));
    const meanBranch = mean(fields.nodes.map((node) => node.branch));
    const meanCharge = mean(fields.nodes.map((node) => Math.abs(node.charge)));
    const netChargeDensity = Math.abs(fields.nodes.reduce((sum, node) => sum + node.charge, 0)) / Math.max(1, fields.nodes.length);
    const meanBondEnergy = mean(fields.edges.map((edge) => Math.max(0, edge.bondEnergy)));
    const meanStrain = mean(fields.edges.map((edge) => edge.bondStrain));
    const meanFree = mean(fields.nodes.map((node) => node.free));
    const enVariance = variance(fields.nodes.map((node) => node.enN));
    const meanBondStability = mean(fields.edges.map((edge) => edge.bondStability));
    const mobility = clamp01(0.45 * (1 - sizeMass) + 0.25 * (1 - clamp01(0.35 * meanOrder + 0.25 * fields.cycleRankNorm + 0.2 * meanBranch + 0.2 * sizeMass)) + 0.2 * meanCharge + 0.1 * fields.compactness);
    const fieldStrength = clamp01(0.45 * Math.sqrt(enVariance) + 0.35 * meanCharge + 0.2 * exposedPolar);
    const reactivity = clamp01(0.4 * meanFree + 0.35 * meanStrain + 0.25 * unstableExposed);
    const rigidity = clamp01(0.35 * meanOrder + 0.25 * fields.cycleRankNorm + 0.2 * meanBranch + 0.2 * sizeMass);
    const vector = new Float32Array([
      sizeMass,
      rigidity,
      mobility,
      clamp01(0.45 * meanBondEnergy + 0.35 * meanStrain + 0.2 * meanFree),
      fieldStrength,
      reactivity,
      clamp01(0.3 * mobility + 0.25 * (1 - sizeMass) + 0.2 * fieldStrength + 0.15 * (1 - rigidity) + 0.1 * exposedShell),
      clamp01(0.4 * (1 - reactivity) + 0.35 * meanBondStability + 0.25 * (1 - meanStrain)),
      meanFree,
      meanStrain,
      motifEntropy,
      dominantMotifStrength,
      exposedPolar,
      clamp01(1 - 0.55 * meanCharge - 0.45 * netChargeDensity),
      clamp01(0.35 * meanFree + 0.25 * meanStrain + 0.2 * motifEntropy + 0.2 * exposedPolar),
      clamp01(0.45 * sizeMass + 0.25 * rigidity + 0.2 * fieldStrength + 0.1 * dominantMotifStrength),
    ]);
    this._cache.traitVector = vector;
    return vector;
  }

  getEcologySummary() {
    const nodeCount = this.nodes?.length || 0;
    const edgeCount = this.edges?.length || 0;
    if (
      this._ecologySummary
      && this._ecologySummary.nodeCount === nodeCount
      && this._ecologySummary.edgeCount === edgeCount
    ) {
      return this._ecologySummary;
    }
    const key = this.getStructuralKey();
    const traits = this.getTraitVector();
    const sites = this.getSiteDescriptors(SITE_DESCRIPTOR_LIMIT);
    const siteWeighted = new Float32Array(7);
    let siteWeight = 0;
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i];
      const values = site.values || [];
      const weight = site.score || 1;
      siteWeighted[0] += (values[1] || 0) * weight;
      siteWeighted[1] += (values[2] || 0) * weight;
      siteWeighted[2] += clamp01(((values[3] || 0) + 1) / 2) * weight;
      siteWeighted[3] += (values[4] || 0) * weight;
      siteWeighted[4] += (values[5] || 0) * weight;
      siteWeighted[5] += (values[6] || 0) * weight;
      siteWeighted[6] += clamp01(((values[7] || 0) + 1) / 2) * weight;
      siteWeight += weight;
    }
    this._ecologySummary = Object.freeze({
      key,
      traits,
      atomCount: nodeCount,
      nodeCount,
      edgeCount,
      energyFluxFactor: (traits[3] || 0) * (traits[8] || 0),
      transportFluxFactor: (traits[2] || 0) * (traits[4] || 0) * (traits[6] || 0),
      sizeMassFactor: traits[0] || 0,
      siteWeighted,
      siteWeight,
    });
    return this._ecologySummary;
  }

  getFormalSummary() {
    const traits = this.getTraitVector();
    const traitColor = this.getRenderProjection();
    const motifs = this.getMotifSpectrum(2, 4);
    const sites = this.getSiteDescriptors(4);
    const legacy = this.deriveMolecularProperties();
    const dominantMotif = motifs[0] || null;
    const summary = {
      traits,
      motifs,
      sites,
      legacy,
      label: dominantMotif
        ? `M${Math.round((dominantMotif.hashUnit || 0) * 255).toString(16).padStart(2, "0")}`
        : '',
      hue: traitColor.hue,
      saturation: traitColor.saturation,
      value: traitColor.value,
      mass: traits[0],
      rigidity: traits[1],
      mobility: traits[2],
      energy: traits[3],
      field: traits[4],
      reactivity: traits[5],
      permeability: traits[6],
      persistence: traits[7],
      motifEntropy: traits[10],
      motifDominance: traits[11],
      reactiveSites: traits[14],
      opticalDensity: traits[15],
    };
    summary.semanticColor = traitColor.rgb;
    return summary;
  }

  getRenderProjection() {
    if (this._cache.renderProjection) return this._cache.renderProjection;
    const traits = this.getTraitVector();
    const fields = this._computeFormalFields();
    const traitColor = projectMolecularGraphRgb(fields);
    const sites = this.getSiteDescriptors(4);
    const motifWeight = clamp01(traits[11]);
    const siteActivity = sites.length
      ? clamp01(mean(sites.map((site) => 0.45 * (site.free || 0) + 0.35 * (site.strain || 0) + 0.20 * (site.accessibility || 0))))
      : traits[14];
    const edgeProjection = projectMolecularGraphRgb(fields, true);
    const coefficientDifference = traitColor.coefficients.absorption.reduce((sum, value, index) => (
      sum
      + Math.abs(value - (edgeProjection.coefficients.absorption[index] || 0))
      + Math.abs((traitColor.coefficients.scattering[index] || 0) - (edgeProjection.coefficients.scattering[index] || 0))
    ), 0);
    const coefficientMagnitude = traitColor.coefficients.absorption.reduce((sum, value, index) => (
      sum
      + Math.abs(value)
      + Math.abs(edgeProjection.coefficients.absorption[index] || 0)
      + Math.abs(traitColor.coefficients.scattering[index] || 0)
      + Math.abs(edgeProjection.coefficients.scattering[index] || 0)
    ), 0);
    const edgeDifferentiation = coefficientMagnitude > 1e-9
      ? clamp01(coefficientDifference / coefficientMagnitude)
      : 0;
    const absorptionBands = summarizeSpectrumBands(traitColor.coefficients.absorption);
    const edgeAbsorptionBands = summarizeSpectrumBands(edgeProjection.coefficients.absorption);
    const absorption = [
      clamp01(absorptionBands[4] * 0.35 + absorptionBands[5] * 0.65),
      clamp01(absorptionBands[2] * 0.45 + absorptionBands[3] * 0.55),
      clamp01(absorptionBands[0] * 0.60 + absorptionBands[1] * 0.40),
    ];
    const edgeAbsorption = [
      clamp01(edgeAbsorptionBands[4] * 0.35 + edgeAbsorptionBands[5] * 0.65),
      clamp01(edgeAbsorptionBands[2] * 0.45 + edgeAbsorptionBands[3] * 0.55),
      clamp01(edgeAbsorptionBands[0] * 0.60 + edgeAbsorptionBands[1] * 0.40),
    ];
    const rgb = traitColor.rgb;
    const edgeRgb = edgeProjection.rgb;
    const rgbMax = Math.max(...rgb);
    const rgbMin = Math.min(...rgb);
    const projection = {
      rgb,
      absorption,
      absorptionBands,
      spectrum: traitColor.spectrum,
      spectralAbsorption: traitColor.coefficients.absorption,
      spectralScattering: traitColor.coefficients.scattering,
      spectralParameters: {
        orbitalEnergies: traitColor.coefficients.orbitalEnergies,
        occupiedCount: traitColor.coefficients.occupiedCount,
        transitions: traitColor.coefficients.transitions,
        broadening: traitColor.coefficients.broadening,
      },
      hue: rgbToHue(rgb),
      saturation: rgbMax > 0.000001 ? clamp01((rgbMax - rgbMin) / rgbMax) : 0,
      value: rgbMax,
      opacity: clamp01(0.05 + traits[15] * 0.38 + traits[0] * 0.26 + traits[1] * 0.16 + traits[7] * 0.08),
      edgeRgb,
      edgeAbsorption,
      edgeSpectrum: edgeProjection.spectrum,
      edgeSpectralAbsorption: edgeProjection.coefficients.absorption,
      edgeSpectralScattering: edgeProjection.coefficients.scattering,
      edgeDifferentiation,
      edgeOpacity: clamp01(0.10 + traits[1] * 0.24 + traits[7] * 0.18 + traits[15] * 0.20 + edgeDifferentiation * 0.16),
      activity: siteActivity,
      specificity: clamp01(0.44 * motifWeight + 0.30 * traits[10] + 0.26 * siteActivity),
    };
    this._cache.renderProjection = projection;
    return projection;
  }

  _formalEnergy(env = {}) {
    if (!this._cache.formalEnergyTerms) {
      const fields = this._computeFormalFields();
      const meanAbsoluteCharge = mean(fields.nodes.map((node) => Math.abs(node.charge)));
      const eAtom = mean(fields.nodes.map((node) => 0.35 * node.over + 0.2 * node.steric + 0.15 * Math.abs(node.charge) + 0.15 * node.branch + 0.15 * (1 - node.free) * node.cycle));
      const eBond = mean(fields.edges.map((edge) => 0.55 * (1 - edge.bondStability) + 0.45 * edge.bondStrain));
      const eField = variance(fields.nodes.map((node) => node.enN)) * (0.5 + 0.5 * meanAbsoluteCharge);
      const eMotif = clamp01(
        0.38 * fields.cycleRankNorm
        + 0.32 * fields.meanCycleStrain
        + 0.20 * fields.compactness
        + 0.10 * saturate(Math.max(0, fields.components - 1), 3)
      );
      this._cache.formalEnergyTerms = {
        intrinsic: clamp01(0.3 * eAtom + 0.3 * eBond + 0.2 * eField + 0.2 * eMotif),
        meanSteric: mean(fields.nodes.map((node) => node.steric)),
        meanAbsoluteCharge,
      };
    }
    const { intrinsic, meanSteric, meanAbsoluteCharge } = this._cache.formalEnergyTerms;
    return clamp01(intrinsic + 0.1 * (env.pressure || 0) * meanSteric - 0.1 * (env.fieldAlignment || 0) * meanAbsoluteCharge);
  }

  _formalChargeTotal() {
    if (this._cache.formalChargeTotal === null) {
      this._cache.formalChargeTotal = this.nodes.reduce((sum, node) => sum + Math.max(-3, Math.min(3, Math.round(node.charge || 0))), 0);
    }
    return this._cache.formalChargeTotal;
  }

  _normalizeReactionEnvironment(env = {}) {
    const temperatureK = Number.isFinite(env.temperatureK)
      ? env.temperatureK
      : Number.isFinite(env.temperature)
        ? (env.temperature < 170 ? env.temperature + 273.15 : env.temperature)
        : 298.15;
    return {
      ...env,
      temperatureK,
      availableEnergy: Number.isFinite(env.availableEnergy)
        ? env.availableEnergy
        : clamp01((temperatureK * PHYS.kB) / 2),
    };
  }

  _getCachedMaterializedTransition(candidate, other) {
    const canCache = Boolean(candidate?.tieKey && this.nodes?.length);
    const cacheKey = canCache
      ? `${this.getStructuralKey()}|${other ? other.getStructuralKey() : ""}|${candidate.tieKey}`
      : null;
    if (cacheKey && _MATERIALIZE_TRANSITION_CACHE.has(cacheKey)) {
      return _MATERIALIZE_TRANSITION_CACHE.get(cacheKey);
    }
    const materialized = this._materializeTransition(candidate, other);
    if (!materialized) {
      if (cacheKey) _setBoundedCache(_MATERIALIZE_TRANSITION_CACHE, cacheKey, null);
      return null;
    }
    const productAtoms = materialized.products.reduce((sum, product) => sum + product.nodes.length, 0);
    const productCharge = materialized.products.reduce((sum, product) => sum + product._formalChargeTotal(), 0);
    const entry = {
      materialized,
      productAtoms,
      productCharge,
      splitProducts: null,
    };
    if (cacheKey) _setBoundedCache(_MATERIALIZE_TRANSITION_CACHE, cacheKey, entry);
    return entry;
  }

  getCachedSplitProducts(entry) {
    if (!entry?.materialized) return null;
    if (!entry.splitProducts) {
      const fragments = entry.materialized.products
        .flatMap((product) => product.splitIntoFragments())
        .map((product) => ChemicalRegistry.register(product));
      fragments.sort((a, b) => a.getStructuralKey().localeCompare(b.getStructuralKey()));
      entry.splitProducts = fragments;
    }
    return entry.splitProducts;
  }

  evaluateTransitionCandidate(candidate, other, env = {}) {
    const reactionEnv = this._normalizeReactionEnvironment(env);
    const entry = this._getCachedMaterializedTransition(candidate, other);
    if (!entry) return null;
    const materialized = entry.materialized;
    const initialAtoms = this.nodes.length + (other?.nodes?.length || 0);
    const initialCharge = this._formalChargeTotal() + (other?._formalChargeTotal?.() || 0);
    if (entry.productAtoms !== initialAtoms || entry.productCharge !== initialCharge) return null;
    const reactantEnergy = this._formalEnergy(reactionEnv) + (other?._formalEnergy?.(reactionEnv) || 0);
    const productEnergy = materialized.products.reduce((sum, product) => sum + product._formalEnergy(reactionEnv), 0);
    const deltaE = clampSigned(productEnergy - reactantEnergy);
    const activation = clamp01(candidate.barrier + Math.max(0, deltaE) - (reactionEnv.catalyticDrive || reactionEnv.catalyticHelp || 0));
    if (activation > reactionEnv.availableEnergy) return null;
    return { ...candidate, deltaE, activation, _cachedEntry: entry };
  }

  interactionWith(other, env = {}) {
    const reactionEnv = this._normalizeReactionEnvironment(env);
    const candidates = this._enumerateInteractionCandidates(other, reactionEnv)
      .sort((a, b) => (
        q8(a.barrier) - q8(b.barrier) ||
        q8(b.compatibility) - q8(a.compatibility) ||
        (TRANSITION_OPERATOR_ORDER[a.operator] ?? 8) - (TRANSITION_OPERATOR_ORDER[b.operator] ?? 8) ||
        a.tieKey.localeCompare(b.tieKey)
      ));
    const legal = [];
    for (const candidate of candidates.slice(0, INTERACTION_CANDIDATE_LIMIT)) {
      const evaluated = this.evaluateTransitionCandidate(candidate, other, reactionEnv);
      if (evaluated) legal.push(evaluated);
    }
    legal.sort((a, b) => (
      q8(a.activation) - q8(b.activation) ||
      q8Signed(a.deltaE) - q8Signed(b.deltaE) ||
      q8(b.compatibility) - q8(a.compatibility) ||
      (TRANSITION_OPERATOR_ORDER[a.operator] ?? 8) - (TRANSITION_OPERATOR_ORDER[b.operator] ?? 8) ||
      a.tieKey.localeCompare(b.tieKey)
    ));
    const ordered = legal.length ? legal : [{
      operator: "NO_OP",
      type: "noop",
      compatibility: 0,
      deltaE: 0,
      activation: 1,
      tieKey: "NO_OP",
    }];
    return {
      bestSitePairs: ordered.filter((item) => item.i !== undefined || item.j !== undefined).slice(0, 4),
      compatibility: ordered[0]?.compatibility || 0,
      deltaE: ordered[0]?.deltaE || 0,
      barrier: ordered[0]?.barrier || 0,
      transitionKind: ordered[0]?.operator || "NO_OP",
      transitions: ordered.slice(0, INTERACTION_CANDIDATE_LIMIT),
    };
  }

  _enumerateInteractionCandidates(other, env) {
    const canCache = Boolean(this.nodes?.length);
    const cacheKey = canCache
      ? `${this.getStructuralKey()}|${other ? other.getStructuralKey() : ""}|${_reactionEnvCacheKey(env)}`
      : null;
    if (cacheKey && _ENUMERATE_TRANSITION_CACHE.has(cacheKey)) {
      return _ENUMERATE_TRANSITION_CACHE.get(cacheKey).slice();
    }

    const candidates = [];
    const selfFields = this._computeFormalFields();
    const selfSites = this.getSiteDescriptors(SITE_DESCRIPTOR_LIMIT);
    const selfEnergy = this._formalEnergy(env);
    const pushCandidate = (candidate) => {
      candidate.compatibility = clamp01(candidate.compatibility || 0);
      candidate.deltaE = clampSigned(candidate.deltaE || 0);
      candidate.barrier = clamp01(candidate.barrier || 0);
      candidate.activation = candidate.barrier;
      candidate.tieKey = candidate.tieKey || `${candidate.operator}:${candidate.i ?? ""}:${candidate.j ?? ""}:${candidate.idx ?? ""}`;
      candidates.push(candidate);
    };

    for (const edge of selfFields.edges) {
      const deltaE = edge.bondStability - edge.bondStrain - selfEnergy;
      const barrier = clamp01(0.25 + 0.35 * edge.bondStability + 0.2 * (1 - edge.bondStrain));
      const separates = this._edgeSeparates(edge.a, edge.b);
      pushCandidate({
        operator: separates ? "FRAGMENTATION" : "BOND_BREAK",
        type: "break",
        mol: "A",
        idx: edge.index,
        i: edge.a,
        j: edge.b,
        E: barrier + Math.max(0, deltaE),
        compatibility: 1 - barrier,
        deltaE,
        barrier,
      });
    }

    const selfPairs = [];
    for (let a = 0; a < selfSites.length; a++) {
      for (let b = a + 1; b < selfSites.length; b++) {
        const i = selfSites[a].atomIndex;
        const j = selfSites[b].atomIndex;
        if (this._hasBond(i, j)) continue;
        if ((selfFields.nodes[i]?.freeRaw || 0) < 1 || (selfFields.nodes[j]?.freeRaw || 0) < 1) continue;
        selfPairs.push([selfSites[a], selfSites[b]]);
      }
    }
    const boundedSelfPairs = selfPairs.slice(0, INTERACTION_CANDIDATE_LIMIT);
    for (const [left, right] of boundedSelfPairs) {
      const compatibility = this._siteCompatibility(left, right, env);
      const maxOrder = Math.max(1, Math.min(3, Math.floor(Math.min(
        selfFields.nodes[left.atomIndex]?.freeRaw || 0,
        selfFields.nodes[right.atomIndex]?.freeRaw || 0,
      ))));
      for (let order = 1; order <= maxOrder; order++) {
        const barrier = clamp01(0.35 * (1 - Math.min(left.accessibility, right.accessibility)) + 0.25 * mean([left.strain, right.strain]) + 0.2 * (1 - compatibility) + (order - 1) * 0.06);
        pushCandidate({
          operator: "BOND_FORM",
          type: "form",
          mol: "A",
          i: left.atomIndex,
          j: right.atomIndex,
          bondType: order - 1,
          E: barrier - compatibility,
          compatibility,
          deltaE: barrier - compatibility,
          barrier,
          tieKey: `BOND_FORM:A:${left.atomIndex}-${right.atomIndex}:${order}`,
        });
      }
    }

    for (const edge of selfFields.edges.slice(0, INTERACTION_CANDIDATE_LIMIT)) {
      const left = selfFields.nodes[edge.a];
      const right = selfFields.nodes[edge.b];
      const negative = left.en >= right.en ? edge.a : edge.b;
      const positive = negative === edge.a ? edge.b : edge.a;
      if ((this.nodes[negative].charge || 0) > -3 && (this.nodes[positive].charge || 0) < 3) {
        const compatibility = clamp01(edge.enDiff * 0.65 + (1 - edge.bondStrain) * 0.35);
        pushCandidate({
          operator: "CHARGE_TRANSFER",
          type: "charge",
          mol: "A",
          negative,
          positive,
          compatibility,
          barrier: clamp01(0.18 + (1 - compatibility) * 0.34),
          tieKey: `CHARGE_TRANSFER:A:${positive}>${negative}`,
        });
      }
    }

    for (const edge of selfFields.edges.slice(0, INTERACTION_CANDIDATE_LIMIT)) {
      const breakNodes = new Set([edge.a, edge.b]);
      for (const [left, right] of boundedSelfPairs) {
        if (breakNodes.has(left.atomIndex) && breakNodes.has(right.atomIndex)) continue;
        const compatibility = this._siteCompatibility(left, right, env);
        const strainRelief = edge.bondStrain * 0.45 + (1 - edge.bondStability) * 0.25;
        const barrier = clamp01(0.28 + 0.28 * edge.bondStability + 0.22 * (1 - compatibility));
        pushCandidate({
          operator: "EXCHANGE",
          type: "exchange",
          mol: "A",
          idx: edge.index,
          breakI: edge.a,
          breakJ: edge.b,
          i: left.atomIndex,
          j: right.atomIndex,
          E: barrier - compatibility - strainRelief,
          compatibility,
          deltaE: barrier - compatibility - strainRelief,
          barrier,
        });
      }
    }

    if (other) {
      const otherFields = other._computeFormalFields();
      const otherSites = other.getSiteDescriptors(SITE_DESCRIPTOR_LIMIT);
      const crossCandidates = [];
      for (const left of selfSites) {
        if ((selfFields.nodes[left.atomIndex]?.freeRaw || 0) < 1) continue;
        for (const right of otherSites) {
          if ((otherFields.nodes[right.atomIndex]?.freeRaw || 0) < 1) continue;
          const compatibility = this._siteCompatibility(left, right, env);
          const maxOrder = Math.max(1, Math.min(3, Math.floor(Math.min(
            selfFields.nodes[left.atomIndex]?.freeRaw || 0,
            otherFields.nodes[right.atomIndex]?.freeRaw || 0,
          ))));
          for (let order = 1; order <= maxOrder; order++) {
            const barrier = clamp01(0.35 * (1 - Math.min(left.accessibility, right.accessibility)) + 0.25 * mean([left.strain, right.strain]) + 0.2 * (1 - compatibility) + (order - 1) * 0.06);
            const candidate = {
              operator: "SYNTHESIS",
              type: "cross",
              i: left.atomIndex,
              j: right.atomIndex,
              bondType: order - 1,
              E: barrier - compatibility,
              compatibility,
              deltaE: barrier - compatibility,
              barrier,
              tieKey: `SYNTHESIS:${left.atomIndex}-${right.atomIndex}:${order}`,
            };
            crossCandidates.push(candidate);
            pushCandidate(candidate);
          }
        }
      }
      const breakEdges = [
        ...selfFields.edges.map((edge) => ({ edge, mol: "A" })),
        ...otherFields.edges.map((edge) => ({ edge, mol: "B" })),
      ].sort((a, b) => (
        q8(a.edge.bondStability) - q8(b.edge.bondStability) ||
        q8(b.edge.bondStrain) - q8(a.edge.bondStrain) ||
        a.mol.localeCompare(b.mol) ||
        a.edge.index - b.edge.index
      )).slice(0, Math.min(4, INTERACTION_CANDIDATE_LIMIT));
      for (const cross of crossCandidates.slice(0, INTERACTION_CANDIDATE_LIMIT)) {
        for (const { edge, mol } of breakEdges) {
          const strainRelief = edge.bondStrain * 0.45 + (1 - edge.bondStability) * 0.25;
          pushCandidate({
            ...cross,
            operator: "EXCHANGE",
            type: "exchange",
            mol,
            idx: edge.index,
            breakI: edge.a,
            breakJ: edge.b,
            deltaE: clampSigned((cross.deltaE || 0) - strainRelief),
            barrier: clamp01((cross.barrier || 0) + 0.12 * edge.bondStability),
            tieKey: `EXCHANGE:${mol}:${edge.a}-${edge.b}:${cross.i}-${cross.j}`,
          });
        }
      }
    }

    if (cacheKey) {
      _setBoundedCache(_ENUMERATE_TRANSITION_CACHE, cacheKey, candidates);
      return candidates.slice();
    }
    return candidates;
  }

  _siteCompatibility(left, right, env = {}) {
    const valenceFit = Math.min(left.free || 0, right.free || 0);
    const polarityAffinity = clamp01(1 - Math.abs(Math.abs(left.polarity || 0) - Math.abs(right.polarity || 0)));
    const chargeAffinity = clamp01(((left.values[3] || 0) * -(right.values[3] || 0) + 1) / 2);
    const motifAffinity = clamp01(1 - Math.abs((left.values[6] || 0) - (right.values[6] || 0)));
    const catalyticAffinity = clamp01((left.strain || 0) * 0.5 + (right.strain || 0) * 0.5 + (env.catalyticHelp || 0));
    const stericPenalty = 1 - Math.min(left.accessibility || 0, right.accessibility || 0);
    const strainPenalty = mean([left.strain || 0, right.strain || 0]);
    return clamp01(0.3 * valenceFit + 0.2 * polarityAffinity + 0.15 * chargeAffinity + 0.2 * motifAffinity + 0.15 * catalyticAffinity - 0.2 * stericPenalty - 0.2 * strainPenalty);
  }

  generateRationalNotation(lod = 2) {
    if (
      this._notationCache &&
      this._notationCacheLod === lod &&
      this._cache.valid
    ) {
      return this._notationCache;
    }
    if (!this.nodes.length) return "[X]";

    let notation;
    if (lod === 0) notation = this._fallbackFormula();
    else if (lod === 1) {
      this._ensureMotifs();
      const counts = new Map();
      for (const m of this.motifs) {
        counts.set(m.signature, (counts.get(m.signature) || 0) + 1);
      }
      notation = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([sig, count]) => (count > 1 ? `(${sig})${count}` : sig))
        .join("·");
    } else {
      const n = this.nodes.length;
      const ranks = this._getMorganRanks();
      const visited = new Set();
      const components = [];

      while (visited.size < n) {
        let root = -1;
        let maxRank = -1;
        for (let i = 0; i < n; i++) {
          if (!visited.has(i) && ranks[i] > maxRank) {
            maxRank = ranks[i];
            root = i;
          }
        }
        if (root === -1) break;
        components.push(this._generateCanonicalTraversal(root, visited, ranks));
      }
      notation = components.join(".");
    }

    this._notationCache = notation;
    this._notationCacheLod = lod;
    return notation;
  }

  _generateCanonicalTraversal(root, visited, ranks) {
    const cycleEdges = new Map(); // edgeKey -> label
    let cycleCounter = 0;

    const traverse = (u, p = -1) => {
      let res = Chemical.getAtomSymbol(this.nodes[u]);

      const chirality = this._getChirality(u);
      if (chirality === 1) res += "@";
      else if (chirality === -1) res += "@@";

      const adj = this.topology[u]?.adj || new Set();
      const neighbors = [...adj].sort((a, b) => {
        if (ranks[b] !== ranks[a]) return ranks[b] - ranks[a];
        // Tie-breaker for canonical stability
        return Chemical.getAtomSymbol(this.nodes[b]).localeCompare(
          Chemical.getAtomSymbol(this.nodes[a]),
        );
      });

      const children = [];
      const ringNeighbors = [];

      for (const v of neighbors) {
        if (v === p) continue;
        if (visited.has(v)) {
          ringNeighbors.push(v);
        } else {
          visited.add(v);
          children.push(v);
        }
      }

      // 1. Ring Closures
      for (const v of ringNeighbors) {
        const edgeKey = Chemical._edgeKey(u, v);
        if (!cycleEdges.has(edgeKey)) {
          const label = ++cycleCounter;
          cycleEdges.set(edgeKey, label);
          res += `[${label}]`;
        } else {
          res += `[${cycleEdges.get(edgeKey)}]`;
        }
      }

      // 2. Branches
      for (let j = 0; j < children.length; j++) {
        const branch = traverse(children[j], u);
        if (j < children.length - 1) {
          res += `(${branch})`;
        } else {
          res += branch;
        }
      }
      return res;
    };

    visited.add(root);
    return traverse(root);
  }

  _getMorganRanks(iterations = 4) {
    const n = this.nodes.length;
    let ranks = this.nodes.map((node) => {
      const v = Chemical.extractValence(node.type);
      const en = Math.round(Chemical.extractEN(node.type) * 10);
      return v * 100 + en;
    });

    for (let it = 0; it < iterations; it++) {
      const nextRanks = new Array(n);
      for (let i = 0; i < n; i++) {
        const nbSum = [...(this.topology[i]?.adj || [])].reduce(
          (sum, nb) => sum + ranks[nb],
          0,
        );
        nextRanks[i] = ranks[i] + nbSum;
      }
      ranks = nextRanks;
    }
    return ranks;
  }

  _fallbackFormula() {
    const atoms = {};
    for (const node of this.nodes) {
      const sym = Chemical.getAtomSymbol(node);
      atoms[sym] = (atoms[sym] || 0) + 1;
    }
    return Object.entries(atoms)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([s, n]) => (n > 1 ? `${s}${n}` : s))
      .join("");
  }

  _calculateWienerIndex() {
    const N = this.nodes.length;
    if (N < 2) return 0;

    let totalDist = 0;
    for (let i = 0; i < N; i++) {
      const dists = new Int16Array(N).fill(-1);
      const q = [i];
      dists[i] = 0;
      let head = 0;

      while (head < q.length) {
        const u = q[head++];
        const d = dists[u];
        const neighbors = this.topology[u]?.adj || [];
        for (const v of neighbors) {
          if (dists[v] === -1) {
            dists[v] = d + 1;
            totalDist += dists[v];
            q.push(v);
          }
        }
      }
    }
    return totalDist / 2; // Undirected edges
  }

  _countConnectedComponents() {
    const N = this.nodes.length;
    if (N === 0) return 0;

    const visited = new Set();
    let components = 0;

    for (let i = 0; i < N; i++) {
      if (visited.has(i)) continue;
      components++;
      const stack = [i];
      visited.add(i);

      while (stack.length) {
        const cur = stack.pop();
        const neighbors = this.topology[cur]?.adj || [];
        for (const nb of neighbors) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
    }

    return components;
  }

  _computeCoreProperties() {
    if (this._cache.valid && this._cache.core) return this._cache.core;
    if (!this.nodes?.length) return this._emptyProps();
    if (!this.topology || this.topology.length !== this.nodes.length) {
      this.initTopology();
    }

    const N = this.nodes.length;
    const E = this.edges.length;
    const degrees = this._getDegrees();

    // === TOPOLOGY (cheap) ===
    const cycleRank = Math.max(0, E - N + this._countConnectedComponents());
    const maxDeg = Math.max(...degrees, 0);
    const branchRatio = degrees.filter((d) => d >= 3).length / N;

    // === ENERGETICS (vectorized) ===
    let totalEN = 0,
      totalValence = 0,
      totalStrain = 0,
      totalRadius = 0,
      totalMass = 0;
    for (let i = 0; i < N; i++) {
      const t = this.nodes[i].type;
      const v = Chemical.extractValence(t);
      const en = Chemical.extractEN(t);
      const r = Chemical.extractRadius(t);
      const m = Chemical.extractMass(t);
      totalEN += en;
      totalValence += v;
      totalRadius += r;
      totalMass += m;
      totalStrain += Math.abs(v - degrees[i]);
    }

    const avgEN = totalEN / N;
    const avgValence = totalValence / N;
    const avgRadius = totalRadius / N;
    const avgStrain = totalStrain / N;
    const avgMass = totalMass / N;

    // === POLARITY (simplified) ===
    const enVariance =
      this.nodes.reduce((s, n) => {
        const en = Chemical.extractEN(n.type);
        return s + (en - avgEN) ** 2;
      }, 0) / N;
    const enStd = Math.sqrt(enVariance);

    let polaritySum = 0;
    for (const [a, b] of this.edges) {
      const enA = Chemical.extractEN(this.nodes[a].type);
      const enB = Chemical.extractEN(this.nodes[b].type);
      polaritySum += Math.abs(enA - enB);
    }
    const polarityRaw = E > 0 ? polaritySum / E : 0;

    // === 3 ORTHOGONAL MASTER AXES ===

    // 1. REACTIVITY (Ψ) - Chemical Potential
    // Combines "Hunger" (Open Slots) and "Tension" (Strain)
    // 0.0 = Inert/Dead, 1.0 = Explosive/Aggressive
    let freeSites = 0;
    for (let i = 0; i < N; i++) {
      freeSites += Math.max(0, Chemical.extractValence(this.nodes[i].type) - degrees[i]);
    }
    const hunger = totalValence > 0 ? freeSites / totalValence : 0;
    const tension = Math.min(1, (avgStrain / Math.max(1, avgValence)) * 0.7 + (enStd / 2.5) * 0.3);
    const reactivity = clamp01(hunger * 0.65 + tension * 0.35);

    // 2. STIFFNESS (Φ) - Structure / Phase
    // Combines Cycles, Connectivity, and Mass
    // 0.0 = Gas/Fluid, 1.0 = Solid/Crystal
    const cycleContrib = Math.min(1, cycleRank * 0.3);
    const branchContrib = Math.min(1, branchRatio * 0.5);
    const massContrib = Math.min(1, avgMass * 0.4); // Heavier atoms = more solid
    // Size also contributes to stiffness (intertia)
    const sizeContrib = Math.min(1, Math.log(N + 1) / 4);
    
    const stiffness = Math.min(1, 
        cycleContrib * 0.4 + 
        branchContrib * 0.2 + 
        massContrib * 0.2 + 
        sizeContrib * 0.2
    );

    // 3. POLARITY (Ξ) - Field Strength
    // Combines electronegativity differences and variance
    // 0.0 = Oily/Neutral, 1.0 = Water/Salt/Ionic
    const polarity = Math.min(1, polarityRaw * 0.6 + enStd * 0.4);


    // === DERIVED PROPERTIES (Views of the 3 Axes) ===
    
    const fluidity = 1.0 - stiffness;
    const stability = 1.0 - reactivity;
    const energyDensity = (this.edges.reduce((s, e) => s + Chemical.bondEnergy(this.nodes[e[0]], this.nodes[e[1]], e[2]), 0) / Math.max(1, N)) * (1 + reactivity);
    
    const penetrability = (1 - stiffness) * (1 - polarity); // Fluid + Non-polar passes membranes best
    const signalPotential = polarity * (1 + reactivity); // Polar + Reactive sends signals

    // === ACIDITY (formerly pH Analogue) ===
    // (Kept as specific chemical view, but driven by EN stats)
    let donorCapacity = 0, acceptorCapacity = 0;
    for (let i = 0; i < N; i++) {
      const v = Chemical.extractValence(this.nodes[i].type);
      const d = degrees[i];
      const free = Math.max(0, v - d);
      const en = Chemical.extractEN(this.nodes[i].type);
      if (free > 0) {
        if (en < 1.8) donorCapacity += free;
        if (en > 2.2) acceptorCapacity += free;
      }
    }
    const acidityBalance = donorCapacity + acceptorCapacity;
    const acidity = acidityBalance > 0
        ? 0.5 + (0.5 * (acceptorCapacity - donorCapacity)) / acidityBalance
        : 0.5;

    const core = {
      // The 3 Masters
      reactivity: +reactivity.toFixed(3),
      stiffness: +stiffness.toFixed(3),
      polarity: +polarity.toFixed(3),

      // Legacy/Biological Mappings
      size: N,
      fluidity: +fluidity.toFixed(3),
      stability: +stability.toFixed(3),
      energyDensity: +energyDensity.toFixed(3),
      signalPotential: +signalPotential.toFixed(3),
      penetrability: +penetrability.toFixed(3),
      mass: +avgMass.toFixed(3),

      // === INTERMEDIATES ===
      _intermediates: {
        N, E, degrees, cycleRank, maxDeg, branchRatio,
        avgEN, avgValence, avgRadius, avgStrain, avgMass,
        enVariance, enStd, polarity: polarityRaw,
        bindingCapacity: hunger,
        acidity
      }
    };

    this._cache.core = core;
    if (!this._cache.full) this._cache.valid = true; 
    return core;
  }

  deriveMolecularProperties() {
    if (this._cache.valid && this._cache.full) return this._cache.full;
    
    const core = this._computeCoreProperties();
    if (!core._intermediates) return this._emptyProps();

    const {
        N, E, degrees, cycleRank, maxDeg, branchRatio,
        avgEN, avgValence, avgRadius, avgStrain,
        enVariance, enStd,
        bindingCapacity
    } = core._intermediates;

    const wienerIndex = this._calculateWienerIndex();
    const avgPathLength = N > 1 ? wienerIndex / ((N * (N - 1)) / 2) : 0;

    // === CLASSIFICATION (The 8 Archetypes) ===
    // Strictly driven by the 3 master axes
    const isReactive = core.reactivity > 0.35; // Threshold for "Active"
    const isStiff = core.stiffness > 0.4;       // Threshold for "Solid"
    const isPolar = core.polarity > 0.3;       // Threshold for "Polar"

    let archetype = "Unknown";
    let archetypeDesc = "";

    // Binary logic: Reactivity | Stiffness | Polarity
    const typeIndex = (isReactive ? 4 : 0) | (isStiff ? 2 : 0) | (isPolar ? 1 : 0);

    switch (typeIndex) {
        case 0: archetype = "Vayu";   archetypeDesc = "Inert Gas"; break;      // 000
        case 1: archetype = "Ambu";   archetypeDesc = "Solvent"; break;        // 001
        case 2: archetype = "Katin";  archetypeDesc = "Solid"; break;          // 010
        case 3: archetype = "Kacha";  archetypeDesc = "Crystal"; break;        // 011
        case 4: archetype = "Dahan";  archetypeDesc = "Volatile Fuel"; break;  // 100
        case 5: archetype = "Rasa";   archetypeDesc = "Reagent"; break;        // 101
        case 6: archetype = "Vajra";  archetypeDesc = "Explosive"; break;      // 110
        case 7: archetype = "Lavana"; archetypeDesc = "Salt"; break;           // 111
    }

    // === DERIVED SECONDARY STATS ===
    const diffusibility = (1 - core.stiffness) * (N < 10 ? 1 : 0.5);
    const boilingPointAnalogue = core.stiffness * 0.6 + core.polarity * 0.4;
    const solubilityPolar = core.polarity;
    const solubilityNonPolar = 1 - core.polarity;

    // Biological Helper
    const aggregationTendency = core.stiffness * (1 - core.polarity); 

    const full = {
      notation0: this.generateRationalNotation(0),
      notation1: this.generateRationalNotation(1),
      notation2: this.generateRationalNotation(2),

      ...core, 

      // === CLASSIFICATION ===
      archetype,
      archetypeDesc,
      axes: {
        reactive: isReactive,
        stiff: isStiff,
        polar: isPolar
      },

      // === DETAILED METRICS ===
      cycleRank,
      branchRatio: +branchRatio.toFixed(3),
      wienerIndex: +wienerIndex.toFixed(1),
      avgElectronegativity: +avgEN.toFixed(3),
      enStd: +enStd.toFixed(3),
      acidity: +core._intermediates.acidity.toFixed(3),
      
      // Recalculated donor/acceptor for UI if needed
      donorCapacity: 0,
      acceptorCapacity: 0,
    
      viscosity: +core.stiffness.toFixed(3),
      diffusibility: +diffusibility.toFixed(3),
      boilingPoint: +boilingPointAnalogue.toFixed(3),
      
      solubility: {
          polar: +solubilityPolar.toFixed(3),
          nonPolar: +solubilityNonPolar.toFixed(3)
      },

      aggregationTendency: +aggregationTendency.toFixed(3),

      motifs: this.motifs.map((m) => ({
        sig: m.signature,
        size: m.size,
        cyclomatic: m.cyclomatic,
        energy: m.energy,
      })),
      
      chirality: this.nodes
        .map((n, idx) => ({ id: idx, p: this._getChirality(idx) }))
        .filter((c) => c.p !== 0),
    };

    // Recalc precise acidity details
    let dCap = 0, aCap = 0;
    for (let i = 0; i < N; i++) {
        const v = Chemical.extractValence(this.nodes[i].type);
        const free = Math.max(0, v - degrees[i]);
        const en = Chemical.extractEN(this.nodes[i].type);
        if (free > 0) {
            if (en < 1.8) dCap += free;
            if (en > 2.2) aCap += free;
        }
    }
    full.donorCapacity = dCap;
    full.acceptorCapacity = aCap;

    delete full._intermediates;
    
    this._cache.full = full;
    this._cache.valid = true;
    return full;
  }

  _emptyProps() {
    return {
      notation: "[X]",
      size: 0,
      reactivity: 0, stiffness: 0, polarity: 0, // Master Axes
      archetype: "Vayu",
      archetypeDesc: "Empty",
      motifs: []
    };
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

    if (!this.topology[aIdx])
      this.topology[aIdx] = {
        adj: new Set(),
        degree: 0,
        freeValence: Chemical.extractValence(aNode.type),
      };
    if (!this.topology[bIdx])
      this.topology[bIdx] = {
        adj: new Set(),
        degree: 0,
        freeValence: Chemical.extractValence(bNode.type),
      };

    const topoA = this.topology[aIdx];
    const topoB = this.topology[bIdx];
    const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;

    if (topoA.freeValence < w || topoB.freeValence < w) return false;

    this.edges.push([aIdx, bIdx, bt]);
    topoA.adj.add(bIdx);
    topoB.adj.add(aIdx);
    topoA.degree++;
    topoB.degree++;
    topoA.freeValence = Math.max(0, topoA.freeValence - w);
    topoB.freeValence = Math.max(0, topoB.freeValence - w);
    
    this._invalidateCache();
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

    const topoA = this.topology[aa];
    const topoB = this.topology[bb];
    const w = bt === 0 ? 1 : bt === 1 ? 2 : 3;

    if (topoA) {
      topoA.adj.delete(bb);
      topoA.degree--;
      topoA.freeValence += w;
    }
    if (topoB) {
      topoB.adj.delete(aa);
      topoB.degree--;
      topoB.freeValence += w;
    }

    this._invalidateCache();
    return true;
  }

  canReactWith(other, env = { temperatureK: 298.15 }) {
    return this.interactionWith(other, env).transitions.some((transition) => transition.type !== "noop");
  }

  reactWith(other, env = { temperatureK: 298.15 }) {
    const initialAtoms = this.nodes.length + (other ? other.nodes.length : 0);
    
    // Pre-calculate stats for insight
    const preA = this._computeCoreProperties();
    const preB = other ? other._computeCoreProperties() : null;
    const preStability = (preA.stability + (preB ? preB.stability : 0)) / (preB ? 2 : 1);
    const preEnergy = (preA.energyDensity + (preB ? preB.energyDensity : 0)) / (preB ? 2 : 1);

    const transitions = this.interactionWith(other, env).transitions.filter((transition) => transition.type !== "noop");
    if (transitions.length === 0) {
      return {
        products: [this, other].filter(Boolean),
        bondsFormed: 0,
        bondsBroken: 0,
        changes: [],
        insight: "No favorable transitions at current temperature."
      };
    }

    let result = null;
    for (const transition of transitions) {
      result = this._materializeTransition(transition, other);
      if (result && (result.bondsFormed > 0 || result.bondsBroken > 0 || result.chargeTransferred > 0 || transition.operator === "NO_OP")) break;
    }
    if (!result) {
      result = {
        products: [this, other].filter(Boolean),
        bondsFormed: 0,
        bondsBroken: 0,
        changes: [],
        insight: "No legal materialized transition."
      };
    }

    const finalAtoms = result.products.reduce((s, p) => s + p.nodes.length, 0);
    if (finalAtoms !== initialAtoms) {
      console.error(
        `Atom conservation violated: ${initialAtoms} → ${finalAtoms}`,
      );
      return {
        products: [this, other].filter(Boolean),
        bondsFormed: 0,
        bondsBroken: 0,
        changes: [],
        insight: "Reaction failed: Conservation error."
      };
    }

    // Post-calculate stats for insight
    let postStability = 0;
    let postEnergy = 0;
    for (const product of result.products) {
      const props = product._computeCoreProperties();
      postStability += props.stability;
      postEnergy += props.energyDensity;
    }
    postStability /= result.products.length;
    postEnergy /= result.products.length;

    // Determine reaction archetype
    let type = "Unknown";
    if (result.bondsFormed > 0 && result.products.length < (other ? 2 : 1)) type = "Synthesis (Merge)";
    else if (result.bondsBroken > 0 && result.products.length > (other ? 2 : 1)) type = "Decomposition (Fragmentation)";
    else if (result.bondsFormed > 0 && result.bondsBroken > 0) type = "Metathesis (Exchange)";
    else if (result.bondsFormed > 0 && !other) type = "Cyclization (Ring Closure)";

    result.thermodynamics = {
        stabilityDelta: +(postStability - preStability).toFixed(3),
        energyDelta: +(postEnergy - preEnergy).toFixed(3),
        type: type,
        isExothermic: postStability > preStability
    };

    return result;
  }

  _findAllTransitions(other, temperatureK) {
    return this.interactionWith(other, {
      temperatureK,
      availableEnergy: clamp01((temperatureK * PHYS.kB) / 2),
    }).transitions.filter((transition) => transition.type !== "noop");
  }

  _applyTransitions(transitions, other) {
    // Separate transitions by type
    const breaks = transitions.filter((t) => t.type === "break");
    const formations = transitions.filter(
      (t) => t.type === "form" || t.type === "cross",
    );

    // If there are breaks, handle fragmentation
    if (breaks.length > 0) {
      return this._handleBreaking(breaks, other);
    }

    // Otherwise handle formations
    if (formations.length > 0) {
      return this._handleFormations(formations, other);
    }

    return {
      products: [this, other].filter(Boolean),
      bondsFormed: 0,
      bondsBroken: 0,
      changes: [],
    };
  }

  _materializeTransition(transition, other) {
    switch (transition.operator) {
      case "BOND_FORM":
        return this._materializeBondForm(transition, other);
      case "SYNTHESIS":
        return this._materializeSynthesis(transition, other);
      case "BOND_BREAK":
      case "FRAGMENTATION":
        return this._materializeBondBreak(transition, other);
      case "EXCHANGE":
        return this._materializeExchange(transition, other);
      case "CHARGE_TRANSFER":
        return this._materializeChargeTransfer(transition, other);
      default:
        return {
          products: [this, other].filter(Boolean),
          bondsFormed: 0,
          bondsBroken: 0,
          changes: [],
        };
    }
  }

  _materializeBondForm(transition, other) {
    if (!Number.isInteger(transition.i) || !Number.isInteger(transition.j)) return null;
    const clone = this._deepClone();
    if (!clone.addEdgeIncremental(transition.i, transition.j, transition.bondType || 0)) return null;
    clone.initTopology();
    return {
      products: [clone, other].filter(Boolean),
      bondsFormed: 1,
      bondsBroken: 0,
      changes: [transition],
      transition,
    };
  }

  _materializeSynthesis(transition, other) {
    if (!other || !Number.isInteger(transition.i) || !Number.isInteger(transition.j)) return null;
    const merged = this._mergedWith(other);
    const offset = this.nodes.length;
    if (!merged.addEdgeIncremental(transition.i, transition.j + offset, transition.bondType || 0)) return null;
    merged.initTopology();
    return {
      products: [merged],
      bondsFormed: 1,
      bondsBroken: 0,
      changes: [transition],
      transition,
    };
  }

  _materializeBondBreak(transition, other) {
    const molA = this._deepClone();
    const molB = other ? other._deepClone() : null;
    const target = transition.mol === "B" ? molB : molA;
    if (!target || !target.removeEdgeIncremental(transition.breakI ?? transition.i, transition.breakJ ?? transition.j)) return null;
    target.initTopology();
    const products = [];
    products.push(...molA.splitIntoFragments());
    if (molB) products.push(...molB.splitIntoFragments());
    return {
      products,
      bondsFormed: 0,
      bondsBroken: 1,
      changes: [transition],
      transition,
    };
  }

  _materializeExchange(transition, other) {
    if (!Number.isInteger(transition.breakI) || !Number.isInteger(transition.breakJ)) return null;
    if (other && transition.type === "exchange") {
      const sourceA = this._deepClone();
      const sourceB = other._deepClone();
      const breakTarget = transition.mol === "B" ? sourceB : sourceA;
      const brokenEdge = breakTarget.edges.find((edge) => Chemical._edgeKey(edge[0], edge[1]) === Chemical._edgeKey(transition.breakI, transition.breakJ));
      const bondType = brokenEdge?.[2] || 0;
      if (!breakTarget.removeEdgeIncremental(transition.breakI, transition.breakJ)) return null;
      breakTarget.initTopology();
      const merged = sourceA._mergedWith(sourceB);
      const offset = sourceA.nodes.length;
      const left = transition.i;
      const right = transition.j + offset;
      if (!merged.addEdgeIncremental(left, right, transition.bondType ?? bondType)) return null;
      merged.initTopology();
      return {
        products: [merged],
        bondsFormed: 1,
        bondsBroken: 1,
        changes: [transition],
        transition,
      };
    }

    const clone = this._deepClone();
    const brokenEdge = clone.edges.find((edge) => Chemical._edgeKey(edge[0], edge[1]) === Chemical._edgeKey(transition.breakI, transition.breakJ));
    const bondType = brokenEdge?.[2] || 0;
    if (!clone.removeEdgeIncremental(transition.breakI, transition.breakJ)) return null;
    if (!clone.addEdgeIncremental(transition.i, transition.j, transition.bondType ?? bondType)) return null;
    clone.initTopology();
    return {
      products: [clone],
      bondsFormed: 1,
      bondsBroken: 1,
      changes: [transition],
      transition,
    };
  }

  _materializeChargeTransfer(transition, other) {
    const molA = this._deepClone();
    const molB = other ? other._deepClone() : null;
    const target = transition.mol === "B" ? molB : molA;
    if (!target || !Number.isInteger(transition.negative) || !Number.isInteger(transition.positive)) return null;
    const negative = target.nodes[transition.negative];
    const positive = target.nodes[transition.positive];
    if (!negative || !positive) return null;
    if ((negative.charge || 0) <= -3 || (positive.charge || 0) >= 3) return null;
    negative.charge = Math.max(-3, Math.round(negative.charge || 0) - 1);
    positive.charge = Math.min(3, Math.round(positive.charge || 0) + 1);
    target.initTopology();
    return {
      products: [molA, molB].filter(Boolean),
      bondsFormed: 0,
      bondsBroken: 0,
      chargeTransferred: 1,
      changes: [transition],
      transition,
    };
  }

  _mergedWith(other) {
    const offset = this.nodes.length;
    const merged = new Chemical(`${this.id}_${other.id}_merged`);
    merged.nodes = [
      ...this.nodes.map((n, index) => ({ ...n, id: index, atomId: index })),
      ...other.nodes.map((n, index) => ({ ...n, id: index + offset, atomId: index + offset })),
    ];
    merged.edges = [
      ...this.edges.map((e) => [...e]),
      ...other.edges.map((e) => [e[0] + offset, e[1] + offset, e[2]]),
    ];
    merged.initTopology();
    return merged;
  }

  _handleBreaking(breaks, other) {
    const molA = this._deepClone();
    const molB = other ? other._deepClone() : null;
    let broken = 0;

    for (const b of breaks) {
      if (b.mol === "A") {
        molA.removeEdgeIncremental(b.i, b.j);
        broken++;
      } else if (b.mol === "B" && molB) {
        molB.removeEdgeIncremental(b.i, b.j);
        broken++;
      }
    }

    const products = [];
    const fragsA = molA.splitIntoFragments();
    products.push(...fragsA);

    if (molB) {
      const fragsB = molB.splitIntoFragments();
      products.push(...fragsB);
    }

    return { products, bondsFormed: 0, bondsBroken: broken, changes: breaks };
  }

  _handleFormations(formations, other) {
    // Preserve chemistry-first interaction ranking before selecting formation groups.
    formations.sort((a, b) => (
      q8(a.activation || 0) - q8(b.activation || 0) ||
      q8Signed(a.deltaE || 0) - q8Signed(b.deltaE || 0) ||
      q8(b.compatibility || 0) - q8(a.compatibility || 0) ||
      String(a.tieKey || "").localeCompare(String(b.tieKey || ""))
    ));

    const selfForms = formations.filter((f) => f.type === "form");
    const crossForms = formations.filter((f) => f.type === "cross");

    // Handle self-formations
    if (selfForms.length > 0 && crossForms.length === 0) {
      const clone = this._deepClone();
      const deg = clone._getDegrees();
      let formed = 0;

      for (const f of selfForms) {
        if (
          deg[f.i] < Chemical.extractValence(clone.nodes[f.i].type) &&
          deg[f.j] < Chemical.extractValence(clone.nodes[f.j].type)
        ) {
          if (clone.addEdgeIncremental(f.i, f.j, 0)) {
            deg[f.i]++;
            deg[f.j]++;
            formed++;
          }
        }
      }

      clone.initTopology();
      return {
        products: [clone, other].filter(Boolean),
        bondsFormed: formed,
        bondsBroken: 0,
        changes: selfForms,
      };
    }

    // Handle cross-formations (merge molecules)
    if (crossForms.length > 0 && other) {
      const offset = this.nodes.length;
      const merged = new Chemical(this.id + "_merged");
      merged.nodes = [
        ...this.nodes.map((n) => ({ ...n })),
        ...other.nodes.map((n) => ({ ...n, id: n.id + offset })),
      ];
      merged.edges = [
        ...this.edges.map((e) => [...e]),
        ...other.edges.map((e) => [e[0] + offset, e[1] + offset, e[2]]),
      ];

      const deg = merged._getDegrees();
      let formed = 0;

      for (const f of crossForms) {
        const ia = f.i;
        const ib = f.j + offset;
        if (
          deg[ia] < Chemical.extractValence(merged.nodes[ia].type) &&
          deg[ib] < Chemical.extractValence(merged.nodes[ib].type)
        ) {
          if (merged.addEdgeIncremental(ia, ib, 0)) {
            deg[ia]++;
            deg[ib]++;
            formed++;
          }
        }
      }

      merged.initTopology();
      return {
        products: [merged],
        bondsFormed: formed,
        bondsBroken: 0,
        changes: crossForms,
      };
    }

    return {
      products: [this, other].filter(Boolean),
      bondsFormed: 0,
      bondsBroken: 0,
      changes: [],
    };
  }

  findReactivePairs(other, T) {
    const transitions = this._findAllTransitions(other, T);
    return transitions
      .filter((t) => t.type === "cross")
      .map((t) => ({ src: t.i, dst: t.j, score: -t.E }))
      .sort((a, b) => b.score - a.score);
  }

  generateRandom(nodeCount = 5, opts = {}) {
    const seed = Number.isInteger(opts.seed)
      ? opts.seed >>> 0
      : (nodeCount * 9973 + (atomCounter & 0xffff)) >>> 0;
    const rng = new RNG(seed);

    nodeCount = Math.max(1, Math.min(opts.sizeLimit || 256, nodeCount));
    this.nodes = [];
    this.edges = [];
    this.topology = [];

    for (let i = 0; i < nodeCount; i++) {
      const v = rng.weighted(GENERATION.valenceDist);
      const vBits = (v - 1) & 0b11;
      const enVal = Math.max(
        GENERATION.en.min,
        Math.min(
          GENERATION.en.max,
          rng.gaussian(GENERATION.en.mean, GENERATION.en.stddev),
        ),
      );
      const enBits = rng.next() < 0.14
        ? Math.floor(rng.next() * (ACTIVE_SCHEME.en.mask + 1))
        : Math.floor(enVal * ACTIVE_SCHEME.en.multiplier) & ACTIVE_SCHEME.en.mask;
      const rVal = Math.max(
        GENERATION.radius.min,
        Math.min(
          GENERATION.radius.max,
          rng.gaussian(GENERATION.radius.mean, GENERATION.radius.stddev),
        ),
      );
      const rBits = rng.next() < 0.18
        ? Math.floor(rng.next() * (ACTIVE_SCHEME.radius.mask + 1))
        : Math.floor(
          (rVal - ACTIVE_SCHEME.radius.offset) /
            ACTIVE_SCHEME.radius.multiplier,
        ) & ACTIVE_SCHEME.radius.mask;
      const type =
        ((rBits << ACTIVE_SCHEME.radius.shift) |
          (enBits << ACTIVE_SCHEME.en.shift) |
          vBits) &
        0xff;

      this.nodes.push({
        atomId: atomCounter++,
        type,
        id: i,
        charge: 0,
        x: 0,
        y: 0,
        z: 0,
      });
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
          if (willTransition(E, T, `gen_${i}_${j}_${iteration}`)) {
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

        const freeOrder = Math.min(
          this.topology[i]?.freeValence || 0,
          this.topology[j]?.freeValence || 0,
          3,
        );
        const bondType = Math.max(0, Math.min(2, Math.floor(rng.next() * Math.max(1, freeOrder))));
        if (this.addEdgeIncremental(i, j, bondType)) {
          deg[i] += bondType + 1;
          deg[j] += bondType + 1;
          added.add(i);
          added.add(j);
        }
      }

      if (added.size === 0) break;
      iteration++;
    }

    if (this.nodes.length > 1 && rng.next() < 0.35) {
      const ordered = this.nodes
        .map((node, index) => ({ index, en: Chemical.extractEN(node.type) }))
        .sort((a, b) => a.en - b.en || a.index - b.index);
      const positive = ordered[0]?.index;
      const negative = ordered[ordered.length - 1]?.index;
      if (positive !== negative && positive !== undefined && negative !== undefined) {
        this.nodes[positive].charge = 1;
        this.nodes[negative].charge = -1;
      }
    }

    this._invalidateCache();
  }

  static fromDeterministicContext(context = {}) {
    const descriptorBytes = Array.isArray(context.descriptorBytes) ? context.descriptorBytes : [];
    const topologyBytes = Array.isArray(context.topologyBytes) ? context.topologyBytes : [];
    const base = context.baseChemical;
    const serial = Number(context.serial) || 0;
    const action = context.action || "synthesize";
    const id = `det_${stableHashString([
      action,
      descriptorBytes.join(","),
      topologyBytes.join(","),
      base?.getStructuralKey?.() || "",
      context.geneIndex ?? 0,
      context.cellGeneration ?? 0,
      serial,
    ].join("|"))}`;

    const targetValence = 1 + ((descriptorBytes[7] || 0) + (topologyBytes[0] || 0) + serial) % 4;
    const atomType = Chemical.composeAtomType({
      valence: targetValence,
      enByte: Math.round(((descriptorBytes[4] || 0) + (descriptorBytes[5] || 0)) / 2),
      radiusByte: Math.round(((descriptorBytes[0] || 0) + (descriptorBytes[7] || 0)) / 2),
    });

    if (base?.nodes?.length) {
      const chem = new Chemical(id);
      chem.nodes = base.nodes.map((node, index) => ({
        ...node,
        id: index,
        atomId: index,
      }));
      chem.edges = base.edges.map((edge) => [...edge]);
      chem.initTopology();

      const degrees = chem._getDegrees();
      const candidates = chem.nodes
        .map((node, index) => {
          const free = Chemical.extractValence(node.type) - (degrees[index] || 0);
          const enGap = Math.abs(Chemical.extractEN(node.type) - ((descriptorBytes[4] || 0) / 255) * 4);
          const valenceGap = Math.abs(Chemical.extractValence(node.type) - targetValence);
          return { index, free, score: free * 16 - enGap * 3 - valenceGap };
        })
        .filter((candidate) => candidate.free > 0)
        .sort((a, b) => (
          b.score - a.score
          || a.index - b.index
        ));

      if (candidates.length) {
        const anchor = candidates[0].index;
        const newIndex = chem.nodes.length;
        chem.nodes.push({
          atomId: newIndex,
          type: atomType,
          id: newIndex,
          charge: 0,
          x: 0,
          y: 0,
          z: 0,
        });
        chem.edges.push([anchor, newIndex, 0]);
        chem.initTopology();
        return chem;
      }
    }

    const chem = new Chemical(id);
    const nodeCount = 1
      + ((descriptorBytes[3] || 0) > 96 ? 1 : 0)
      + ((descriptorBytes[4] || 0) > 128 || (topologyBytes[1] || 0) > 64 ? 1 : 0);

    for (let i = 0; i < nodeCount; i++) {
      chem.nodes.push({
        atomId: i,
        type: Chemical.composeAtomType({
          valence: 1 + (((descriptorBytes[2] || 0) + i + serial) % 4),
          enByte: (descriptorBytes[(i + 4) % 8] || 96) + i * 17,
          radiusByte: (descriptorBytes[(i + 7) % 8] || 128) - i * 11,
        }),
        id: i,
        charge: 0,
        x: 0,
        y: 0,
        z: 0,
      });
    }

    for (let i = 1; i < chem.nodes.length; i++) {
      chem.edges.push([i - 1, i, 0]);
    }
    chem.initTopology();
    return chem;
  }

  _getDegrees() {
    const d = new Array(this.nodes.length).fill(0);
    for (const [a, b] of this.edges) {
      d[a]++;
      d[b]++;
    }
    return d;
  }
  _hasBond(i, j) {
    return this.edges.some(
      ([a, b]) => (a === i && b === j) || (a === j && b === i),
    );
  }
  _edgeSeparates(aIdx, bIdx) {
    if (!this._hasBond(aIdx, bIdx)) return false;
    const edgeKey = Chemical._edgeKey(aIdx, bIdx);
    if (this._cache.edgeSeparatesByKey.has(edgeKey)) {
      return this._cache.edgeSeparatesByKey.get(edgeKey);
    }
    const visited = new Set([aIdx]);
    const stack = [aIdx];
    while (stack.length) {
      const cur = stack.pop();
      for (const nb of this.topology[cur]?.adj || []) {
        if ((cur === aIdx && nb === bIdx) || (cur === bIdx && nb === aIdx)) continue;
        if (nb === bIdx) {
          this._cache.edgeSeparatesByKey.set(edgeKey, false);
          return false;
        }
        if (visited.has(nb)) continue;
        visited.add(nb);
        stack.push(nb);
      }
    }
    this._cache.edgeSeparatesByKey.set(edgeKey, true);
    return true;
  }
  detectCycle(a, b) {
    if (typeof a === "number" && typeof b === "number") {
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
      const v = q[qi++],
        d = dist[v];
      if (d >= maxLen) continue;
      for (const nb of this.topology[v]?.adj || []) {
        if ((v === aIdx && nb === bIdx) || (v === bIdx && nb === aIdx))
          continue;
        if (dist[nb] === -1) {
          dist[nb] = d + 1;
          if (nb === bIdx) return dist[nb] + 1;
          q.push(nb);
        }
      }
    }
    return 0;
  }
  clone() {
    const newId = `chem_${chemicalCounter++}`;
    const c = new Chemical(newId);
    c.nodes = this.nodes.map((n) => ({ ...n }));
    c.edges = this.edges.map((e) => [...e]);
    c.initTopology();
    return c;
  }

  _deepClone() {
    const c = new Chemical(this.id + "_clone");
    c.nodes = this.nodes.map((n) => ({ ...n }));
    c.edges = this.edges.map((e) => [...e]);
    c.initTopology();
    return c;
  }
  splitIntoFragments() {
    if (this.nodes.length === 0) return [];
    
    const adj = new Map();
    this.nodes.forEach((n) => adj.set(n.id, []));
    this.edges.forEach(([a, b]) => {
      if (adj.has(a)) adj.get(a).push(b);
      if (adj.has(b)) adj.get(b).push(a);
    });
    
    const visited = new Set();
    const fragments = [];
    
    for (const n of this.nodes) {
      if (visited.has(n.id)) continue;
      const comp = [];
      const stack = [n.id];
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
      
      if (comp.length) {
        const frag = Chemical.fromFragment(
          `${this.id}_f${fragments.length}`,
          this.nodes,
          comp,
          this.edges
        );
        if (frag) fragments.push(frag);
      }
    }
    
    return fragments.length === 1 ? [this] : fragments;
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
      const comp = [];
      const stack = [n.id];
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
      if (comp.length) frags.push(comp);
    }
    return frags;
  }
  static fromFragment(id, allNodes, nodeIds, allEdges) {
    const idMap = new Map(nodeIds.map((nid, i) => [nid, i]));
    const nodes = nodeIds
      .map((nid) => allNodes.find((n) => n.id === nid))
      .filter(Boolean);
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

  static fromNotation(notation) {
    if (!notation || notation === "[X]")
      return new Chemical(`chem_${chemicalCounter++}`);

    const chem = new Chemical(`chem_${chemicalCounter++}`);
    const stack = [];
    const rings = new Map();
    let current = null;
    let i = 0;

    while (i < notation.length) {
      const char = notation[i];

      if (char === "(") {
        stack.push(current);
        i++;
      } else if (char === ")") {
        current = stack.pop();
        i++;
      } else if (char === ".") {
        current = null; // Start new component
        i++;
      } else if (char === "[") {
        let j = i + 1;
        while (notation[j] !== "]" && j < notation.length) j++;
        const label = notation.substring(i + 1, j);
        const nodeIdx = current.id;
        if (rings.has(label)) {
          const otherIdx = rings.get(label);
          chem.addEdgeIncremental(nodeIdx, otherIdx, 0);
          rings.delete(label);
        } else {
          rings.set(label, nodeIdx);
        }
        i = j + 1;
      } else if (/[A-Z]/.test(char)) {
        const symbol = notation.substring(i, i + 2);
        const high = symbol.charCodeAt(0) - 65;
        const low = symbol.charCodeAt(1) - 97;
        const type = ((high << 4) | low) & 0xff;

        const newNode = {
          atomId: atomCounter++,
          type,
          id: chem.nodes.length,
          charge: 0,
          x: 0,
          y: 0,
          z: 0,
        };
        chem.nodes.push(newNode);
        const prev = current;
        current = newNode;

        if (prev !== null) {
          chem.addEdgeIncremental(prev.id, current.id, 0);
        }
        i += 2;
      } else if (char === "@") {
        if (notation[i + 1] === "@") {
          if (current) current.chirality = -1;
          i += 2;
        } else {
          if (current) current.chirality = 1;
          i += 1;
        }
      } else {
        i++; // Skip unknown
      }
    }

    chem.initTopology();
    return chem;
  }

  static fromSerialized(data) {
    if (!data) return new Chemical(`chem_${chemicalCounter++}`);
    if (typeof data === "string") return Chemical.fromNotation(data);
    if (!Array.isArray(data.nodes)) {
      return Chemical.fromNotation(data.notation);
    }

    const chem = new Chemical(data.id || `chem_${chemicalCounter++}`);
    chem.name = data.name;
    chem.position = data.position ? { ...data.position } : { x: 0, y: 0, z: 0 };
    chem.nodes = data.nodes.map((node, index) => ({
      atomId: node.atomId ?? atomCounter++,
      type: node.type ?? 0,
      id: index,
      charge: node.charge || 0,
      x: node.x || 0,
      y: node.y || 0,
      z: node.z || 0,
      chirality: node.chirality || 0,
    }));

    const edges = Array.isArray(data.edges) ? data.edges : [];
    chem.edges = edges
      .map((edge) => {
        if (Array.isArray(edge)) return [edge[0], edge[1], edge[2] || 0];
        return [edge.a, edge.b, edge.type || 0];
      })
      .filter(([a, b]) => (
        Number.isInteger(a) &&
        Number.isInteger(b) &&
        a >= 0 &&
        b >= 0 &&
        a < chem.nodes.length &&
        b < chem.nodes.length &&
        a !== b
      ));

    chem.initTopology();
    return chem;
  }

  _getChirality(nodeIdx) {
    const node = this.nodes[nodeIdx];
    const neighbors = Array.from(this.topology[nodeIdx]?.adj || []);
    if (neighbors.length < 3) return 0; // Need at least 3 neighbors for chirality in 3D (with 4th implicit or explicit)

    // For 4 neighbors (e.g. Carbon-like):
    if (neighbors.length === 4) {
      const p = neighbors.map((ni) => this.nodes[ni]);
      const v1 = { x: p[0].x - node.x, y: p[0].y - node.y, z: p[0].z - node.z };
      const v2 = { x: p[1].x - node.x, y: p[1].y - node.y, z: p[1].z - node.z };
      const v3 = { x: p[2].x - node.x, y: p[2].y - node.y, z: p[2].z - node.z };

      // Scalar triple product (v1 x v2) . v3
      const cp = {
        x: v1.y * v2.z - v1.z * v2.y,
        y: v1.z * v2.x - v1.x * v2.z,
        z: v1.x * v2.y - v1.y * v2.x,
      };
      const det = cp.x * v3.x + cp.y * v3.y + cp.z * v3.z;
      return det > 0.001 ? 1 : det < -0.001 ? -1 : 0;
    }
    return 0;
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
  serialize() {
    if (!this._serializedCache) {
      this._serializedCache = {
        notation: this.generateRationalNotation(2),
        nodes: this.nodes.map((n) => ({
          atomId: n.atomId,
          id: n.id,
          type: n.type,
          charge: n.charge || 0,
          x: n.x || 0,
          y: n.y || 0,
          z: n.z || 0,
          chirality: n.chirality || 0,
        })),
        edges: this.edges.map((e) => ({ a: e[0], b: e[1], type: e[2] || 0 })),
      };
    }
    const cached = this._serializedCache;
    return {
      id: this.id,
      name: this.name,
      notation: cached.notation,
      position: { ...this.position },
      nodes: cached.nodes.map((n) => ({ ...n })),
      edges: cached.edges.map((e) => ({ ...e })),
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
}
