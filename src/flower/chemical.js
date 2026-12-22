import { config } from '../config.js';
import { clamp, clamp01, stableHashString } from './determinism.js';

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

// Flat SoA element lookup tables [0..511] for zero-indirection trait, optics, and energy evaluation.
const ELEM_VALID = new Uint8Array(512);
const ELEM_VALENCE = new Uint8Array(512);
const ELEM_EN = new Float64Array(512);
const ELEM_RADIUS = new Float64Array(512);
const ELEM_MASS = new Float64Array(512);
const ELEM_METAL = new Uint8Array(512);

for (const el of Object.values(ELEMENTS)) {
  const z = el.z;
  if (z >= 0 && z < 512) {
    ELEM_VALID[z] = 1;
    ELEM_VALENCE[z] = el.valence;
    ELEM_EN[z] = el.en;
    ELEM_RADIUS[z] = el.radius ?? 1;
    ELEM_MASS[z] = el.mass;
    ELEM_METAL[z] = el.metal ? 1 : 0;
  }
}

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

const FORMULA_ZS = [6, 1, 7, 8, 15, 16, 12, 26, 29, 14];
const FORMULA_SYMS = ['C', 'H', 'N', 'O', 'P', 'S', 'Mg', 'Fe', 'Cu', 'Si'];
const BYTE_TO_HEX = Array.from({ length: 256 }, (_, b) => b.toString(16).padStart(2, '0'));

function u32ToHex(u) {
  return BYTE_TO_HEX[(u >>> 24) & 0xff]
    + BYTE_TO_HEX[(u >>> 16) & 0xff]
    + BYTE_TO_HEX[(u >>> 8) & 0xff]
    + BYTE_TO_HEX[u & 0xff];
}

export function resolveElementZ(typeOrSymbol) {
  if (typeof typeOrSymbol === 'number') {
    const z = typeOrSymbol | 0;
    if (z === typeOrSymbol && z >= 0 && z < 512 && ELEM_VALID[z]) return z;
    return 6;
  }
  if (typeof typeOrSymbol === 'string') {
    const bySym = SYMBOL_TO_Z[typeOrSymbol];
    if (bySym) return bySym;
    const numeric = Number(typeOrSymbol);
    if (Number.isInteger(numeric) && numeric >= 0 && numeric < 512 && ELEM_VALID[numeric]) return numeric;
  }
  return 6; // Default Carbon
}

export function elementInfo(z) {
  return ELEMENTS[z] || ELEMENTS[6];
}

// Bit-packed atom (Uint16): [bits 0..8: element Z 0..511] [bits 9..11: charge + 2 in 0..4]
function packAtom(type, charge) {
  return (type & 0x1ff) | (((charge + 2) & 7) << 9);
}
function unpackAtomType(packed) {
  return packed & 0x1ff;
}
function unpackAtomCharge(packed) {
  return ((packed >>> 9) & 7) - 2;
}

// Bit-packed bond (Uint32): [bits 15..26: lo 0..4095] [bits 3..14: hi 0..4095] [bits 0..2: order 1..3]
// Sorting Uint32Array of packed bonds sorts in exact lexicographical (lo, hi) order!
function packEdge(lo, hi, order) {
  return (((lo & 0xfff) << 15) | ((hi & 0xfff) << 3) | (order & 7)) >>> 0;
}
function unpackEdgeA(packed) {
  return (packed >>> 15) & 0xfff;
}
function unpackEdgeB(packed) {
  return (packed >>> 3) & 0xfff;
}
function unpackEdgeOrder(packed) {
  return packed & 7;
}

function popcount32(v) {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function normalizeToPacked(rawNodes = [], rawEdges = []) {
  const n = rawNodes.length;
  const atomPacked = new Uint16Array(n);
  let needsRemap = false;
  for (let idx = 0; idx < n; idx++) {
    const raw = rawNodes[idx];
    const type = resolveElementZ(raw?.type ?? raw?.element ?? 6);
    const charge = clamp(Math.round(Number(raw?.charge) || 0), -2, 2);
    atomPacked[idx] = packAtom(type, charge);
    const key = raw?.id ?? idx;
    if (key !== idx) needsRemap = true;
  }

  let idRemap = null;
  if (needsRemap) {
    idRemap = new Map();
    for (let idx = 0; idx < n; idx++) {
      idRemap.set(rawNodes[idx]?.id ?? idx, idx);
    }
  }

  const mRaw = rawEdges.length;
  if (n < 2 || mRaw === 0) {
    return { atomPacked, edgePacked: new Uint32Array(0) };
  }

  const tempEdges = new Uint32Array(mRaw);
  let count = 0;
  for (let i = 0; i < mRaw; i++) {
    const e = rawEdges[i];
    const rawA = e?.a ?? e?.source ?? (Array.isArray(e) ? e[0] : undefined);
    const rawB = e?.b ?? e?.target ?? (Array.isArray(e) ? e[1] : undefined);
    const a = idRemap ? (idRemap.has(rawA) ? idRemap.get(rawA) : Number(rawA)) : Number(rawA);
    const b = idRemap ? (idRemap.has(rawB) ? idRemap.get(rawB) : Number(rawB)) : Number(rawB);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n || a === b) {
      continue;
    }
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const order = clamp(Math.round(Number(e?.order ?? e?.type ?? (Array.isArray(e) ? e[2] : 1)) || 1), 1, 3);
    tempEdges[count++] = packEdge(lo, hi, order);
  }

  if (count === 0) {
    return { atomPacked, edgePacked: new Uint32Array(0) };
  }

  const sub = tempEdges.subarray(0, count);
  sub.sort();

  // Deduplicate identical (lo, hi) pairs keeping the highest order (matching highest bit in sorted run).
  let unique = 0;
  for (let i = 0; i < count; i++) {
    const cur = sub[i];
    if (unique > 0 && (sub[unique - 1] >>> 3) === (cur >>> 3)) {
      if ((cur & 7) > (sub[unique - 1] & 7)) {
        sub[unique - 1] = cur;
      }
    } else {
      sub[unique++] = cur;
    }
  }
  const edgePacked = unique === mRaw ? tempEdges : sub.slice(0, unique);
  return { atomPacked, edgePacked };
}

// --- Zero-Allocation Dual-Lane 32-Bit Integer Weisfeiler-Lehman Hashing ---
let _wlCapN = 64;
let _wlCapM = 256;
let _wlDeg = new Uint16Array(_wlCapN);
let _wlOff = new Uint32Array(_wlCapN + 1);
let _wlCur = new Uint32Array(_wlCapN);
let _wlNbrTo = new Uint16Array(_wlCapM);
let _wlNbrOrd = new Uint8Array(_wlCapM);
let _wlLo = new Uint32Array(_wlCapN);
let _wlHi = new Uint32Array(_wlCapN);
let _wlNextLo = new Uint32Array(_wlCapN);
let _wlNextHi = new Uint32Array(_wlCapN);
let _wlAtomLo = new Uint32Array(_wlCapN);
let _wlAtomHi = new Uint32Array(_wlCapN);
let _wlSortOrd = new Uint8Array(64);
let _wlSortHi = new Uint32Array(64);
let _wlSortLo = new Uint32Array(64);
let _wlOut0 = 0;
let _wlOut1 = 0;
let _wlOut2 = 0;

function ensureWlScratch(n, m2) {
  if (n > _wlCapN) {
    while (_wlCapN < n) _wlCapN *= 2;
    _wlDeg = new Uint16Array(_wlCapN);
    _wlOff = new Uint32Array(_wlCapN + 1);
    _wlCur = new Uint32Array(_wlCapN);
    _wlLo = new Uint32Array(_wlCapN);
    _wlHi = new Uint32Array(_wlCapN);
    _wlNextLo = new Uint32Array(_wlCapN);
    _wlNextHi = new Uint32Array(_wlCapN);
    _wlAtomLo = new Uint32Array(_wlCapN);
    _wlAtomHi = new Uint32Array(_wlCapN);
    _wlSortOrd = new Uint8Array(_wlCapN);
    _wlSortHi = new Uint32Array(_wlCapN);
    _wlSortLo = new Uint32Array(_wlCapN);
  }
  if (m2 > _wlCapM) {
    while (_wlCapM < m2) _wlCapM *= 2;
    _wlNbrTo = new Uint16Array(_wlCapM);
    _wlNbrOrd = new Uint8Array(_wlCapM);
  }
}

function mix32A(x) {
  let h = x >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function mix32B(x) {
  let h = x >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0xd168aaad);
  h = Math.imul(h ^ (h >>> 15), 0xaf723597);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Permutation-invariant 3-round 96-bit integer Weisfeiler-Lehman digest.
 * Writes (_wlOut0, _wlOut1, _wlOut2) without allocating a single object or string.
 */
function computePackedWLDigest(atomPacked, edgePacked) {
  const n = atomPacked.length;
  const m = edgePacked.length;
  if (n === 0) {
    _wlOut0 = 0;
    _wlOut1 = 0;
    _wlOut2 = 0;
    return;
  }
  ensureWlScratch(n, m * 2);
  const deg = _wlDeg;
  const off = _wlOff;
  const cur = _wlCur;
  const nbrTo = _wlNbrTo;
  const nbrOrd = _wlNbrOrd;

  deg.fill(0, 0, n);
  for (let k = 0; k < m; k++) {
    const p = edgePacked[k];
    deg[(p >>> 15) & 0xfff]++;
    deg[(p >>> 3) & 0xfff]++;
  }
  off[0] = 0;
  for (let i = 0; i < n; i++) {
    off[i + 1] = off[i] + deg[i];
    cur[i] = off[i];
  }
  for (let k = 0; k < m; k++) {
    const p = edgePacked[k];
    const a = (p >>> 15) & 0xfff;
    const b = (p >>> 3) & 0xfff;
    const ord = p & 7;
    const ca = cur[a]++;
    const cb = cur[b]++;
    nbrTo[ca] = b;
    nbrOrd[ca] = ord;
    nbrTo[cb] = a;
    nbrOrd[cb] = ord;
  }

  let lo = _wlLo;
  let hi = _wlHi;
  let nextLo = _wlNextLo;
  let nextHi = _wlNextHi;

  for (let i = 0; i < n; i++) {
    const seed = ((atomPacked[i] << 10) | (deg[i] & 0x3ff)) >>> 0;
    lo[i] = mix32A(seed ^ 0x9e3779b9);
    hi[i] = mix32B(seed ^ 0x517cc1b7);
  }

  const sOrd = _wlSortOrd;
  const sHi = _wlSortHi;
  const sLo = _wlSortLo;

  for (let round = 0; round < 3; round++) {
    const rSaltA = (0x1f123bb5 + Math.imul(round, 0x9e3779b9)) >>> 0;
    const rSaltB = (0x5f356495 + Math.imul(round, 0x517cc1b7)) >>> 0;
    for (let i = 0; i < n; i++) {
      const start = off[i];
      const d = off[i + 1] - start;
      for (let k = 0; k < d; k++) {
        const to = nbrTo[start + k];
        const ord = nbrOrd[start + k];
        const nh = hi[to];
        const nl = lo[to];
        let pos = k;
        while (pos > 0) {
          const po = sOrd[pos - 1];
          const ph = sHi[pos - 1];
          const pl = sLo[pos - 1];
          if (po < ord || (po === ord && (ph < nh || (ph === nh && pl <= nl)))) break;
          sOrd[pos] = po;
          sHi[pos] = ph;
          sLo[pos] = pl;
          pos--;
        }
        sOrd[pos] = ord;
        sHi[pos] = nh;
        sLo[pos] = nl;
      }

      let accLo = mix32A(lo[i] ^ rSaltA);
      let accHi = mix32B(hi[i] ^ rSaltB);
      for (let k = 0; k < d; k++) {
        const o = sOrd[k];
        const nh = sHi[k];
        const nl = sLo[k];
        accLo = mix32A(accLo ^ Math.imul((nl + Math.imul(o, 0x9e3779b9)) >>> 0, 0x85ebca6b) ^ nh);
        accHi = mix32B(accHi ^ Math.imul((nh + Math.imul(o, 0x517cc1b7)) >>> 0, 0xc2b2ae35) ^ nl);
      }
      nextLo[i] = accLo;
      nextHi[i] = accHi;
    }
    const tmpL = lo; lo = nextLo; nextLo = tmpL;
    const tmpH = hi; hi = nextHi; nextHi = tmpH;
  }

  const aHi = _wlAtomHi;
  const aLo = _wlAtomLo;
  for (let i = 0; i < n; i++) {
    const nh = hi[i];
    const nl = lo[i];
    let pos = i;
    while (pos > 0 && (aHi[pos - 1] > nh || (aHi[pos - 1] === nh && aLo[pos - 1] > nl))) {
      aHi[pos] = aHi[pos - 1];
      aLo[pos] = aLo[pos - 1];
      pos--;
    }
    aHi[pos] = nh;
    aLo[pos] = nl;
  }

  let h0 = mix32A(((n << 16) ^ m ^ 0x243f6a88) >>> 0);
  let h1 = mix32B(((n << 16) ^ m ^ 0x85a308d3) >>> 0);
  let h2 = mix32A(((m << 16) ^ n ^ 0x13198a2e) >>> 0);
  for (let i = 0; i < n; i++) {
    const ah = aHi[i];
    const al = aLo[i];
    h0 = mix32A(h0 ^ al ^ Math.imul(ah, 0x9e3779b9));
    h1 = mix32B(h1 ^ ah ^ Math.imul(al, 0x517cc1b7));
    h2 = mix32A(h2 ^ Math.imul(al ^ ah, 0x7feb352d) ^ (i + 1));
  }
  _wlOut0 = h0;
  _wlOut1 = h1;
  _wlOut2 = h2;
}

function sumPackedAtomZ(atomPacked) {
  let sum = 0;
  for (let i = 0; i < atomPacked.length; i++) sum += atomPacked[i] & 0x1ff;
  return sum;
}

function formatStructuralKey(n, m, zSum, h0, h1, h2) {
  if (n === 0) return 'empty';
  return `${n}:${m}:${zSum}:${u32ToHex(h0)}${u32ToHex(h1)}${u32ToHex(h2)}`;
}

function buildFormulaFromPacked(atomPacked, totalCharge, hasPseudo) {
  const n = atomPacked.length;
  if (hasPseudo) {
    // Count distinct atom Z values via tiny scan (n <= 24)
    let distinct = 0;
    outer: for (let i = 0; i < n; i++) {
      const z = atomPacked[i] & 0x1ff;
      for (let j = 0; j < i; j++) {
        if ((atomPacked[j] & 0x1ff) === z) continue outer;
      }
      distinct++;
    }
    return `${n} sites · ${distinct} types`;
  }
  let out = '';
  for (let s = 0; s < FORMULA_ZS.length; s++) {
    const targetZ = FORMULA_ZS[s];
    let count = 0;
    for (let i = 0; i < n; i++) {
      if ((atomPacked[i] & 0x1ff) === targetZ) count++;
    }
    if (count > 0) {
      out += FORMULA_SYMS[s] + (count > 1 ? String(count) : '');
    }
  }
  if (totalCharge > 0) out += totalCharge === 1 ? '+' : `+${totalCharge}`;
  if (totalCharge < 0) out += totalCharge === -1 ? '-' : String(totalCharge);
  return out || 'C';
}

function countConnectedComponentsPacked(n, adjMask, edgePacked) {
  if (n <= 1) return n;
  if (adjMask !== null) {
    let unvisited = n === 31 ? 0x7fffffff : ((1 << n) - 1);
    let components = 0;
    while (unvisited !== 0) {
      components++;
      const seedBit = unvisited & -unvisited;
      unvisited ^= seedBit;
      let frontier = adjMask[31 - Math.clz32(seedBit)] & unvisited;
      while (frontier !== 0) {
        const bit = frontier & -frontier;
        frontier ^= bit;
        unvisited &= ~bit;
        frontier |= adjMask[31 - Math.clz32(bit)] & unvisited;
      }
    }
    return components;
  }

  const seen = new Uint8Array(n);
  const adj = Array.from({ length: n }, () => []);
  for (let k = 0; k < edgePacked.length; k++) {
    const p = edgePacked[k];
    const a = (p >>> 15) & 0xfff;
    const b = (p >>> 3) & 0xfff;
    adj[a].push(b);
    adj[b].push(a);
  }
  let components = 0;
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    components++;
    seen[i] = 1;
    queue.push(i);
    while (queue.length) {
      const cur = queue.pop();
      const list = adj[cur];
      for (let j = 0; j < list.length; j++) {
        const nb = list[j];
        if (!seen[nb]) {
          seen[nb] = 1;
          queue.push(nb);
        }
      }
    }
  }
  return components;
}

// Each bond absorbs around a frequency determined by local site contrast,
// coordination and bond order. Optical depths add independently of atom order.
function computeMolecularOpticsPacked(atomPacked, edgePacked, atomDeg, ringCount) {
  const n = atomPacked.length;
  const m = edgePacked.length;
  if (n === 0 || m === 0) {
    return {
      rgb: [1, 1, 1],
      negLogR: 0,
      negLogG: 0,
      negLogB: 0,
      chromophore: 0,
      photosynthetic: 0,
      luminescence: 0,
    };
  }
  let d0 = 0;
  let d1 = 0;
  let d2 = 0;
  let excitation = 0;
  let asymmetry = 0;
  const invN = 1 / n;
  const invSqrtN = 1 / Math.sqrt(n);
  const ringTerm = ringCount * invN;
  const invBand = 1 / 0.62;

  for (let k = 0; k < m; k++) {
    const p = edgePacked[k];
    const a = (p >>> 15) & 0xfff;
    const b = (p >>> 3) & 0xfff;
    const order = p & 7;
    const pa = atomPacked[a];
    const pb = atomPacked[b];
    const za = pa & 0x1ff;
    const zb = pb & 0x1ff;
    const ca = ((pa >>> 9) & 7) - 2;
    const cb = ((pb >>> 9) & 7) - 2;
    const enA = ELEM_EN[za];
    const enB = ELEM_EN[zb];
    const contrast = Math.abs(enA - enB + (ca - cb) * 0.5);
    const span = ELEM_RADIUS[za] + ELEM_RADIUS[zb];
    const overlap = (atomDeg[a] + atomDeg[b]) / (ELEM_VALENCE[za] + ELEM_VALENCE[zb]);
    const frequency = (enA + enB + contrast * 0.55) * order / span + overlap + ringTerm;
    const strength = (0.25 + contrast + order - 1 + overlap) * invSqrtN;
    excitation += strength;
    asymmetry += contrast * strength;
    const o0 = (frequency - 1.3) * invBand;
    const o1 = (frequency - 2.45) * invBand;
    const o2 = (frequency - 3.6) * invBand;
    d0 += strength * Math.exp(-o0 * o0);
    d1 += strength * Math.exp(-o1 * o1);
    d2 += strength * Math.exp(-o2 * o2);
  }
  const r = Math.exp(-1.9 * d0);
  const g = Math.exp(-1.9 * d1);
  const b = Math.exp(-1.9 * d2);
  const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const absorption = 1 - (r + g + b) / 3;
  return {
    rgb: [r, g, b],
    negLogR: -Math.log(r > 0.001 ? r : 0.001),
    negLogG: -Math.log(g > 0.001 ? g : 0.001),
    negLogB: -Math.log(b > 0.001 ? b : 0.001),
    chromophore: maxC - minC,
    photosynthetic: absorption * excitation / (1 + excitation),
    luminescence: absorption * asymmetry / (2 + asymmetry) * (1 - absorption),
  };
}

let _degScratch = new Uint16Array(64);
let _freeScratch = new Uint16Array(64);
let _swapAdjScratch = new Uint32Array(32);
let _candEdgeScratch = new Uint32Array(128);
let _fragRemapScratch = new Int16Array(64);

export class Chemical {
  constructor({ id, name = '', nodes = [], edges = [] } = {}, _packed = null) {
    let atomPacked;
    let edgePacked;
    if (_packed) {
      atomPacked = _packed.atomPacked;
      edgePacked = _packed.edgePacked;
      if (!_packed.sorted && edgePacked.length > 1) edgePacked.sort();
    } else {
      const normalized = normalizeToPacked(nodes, edges);
      atomPacked = normalized.atomPacked;
      edgePacked = normalized.edgePacked;
    }

    this.atomPacked = atomPacked;
    this.edgePacked = edgePacked;
    this.atomCount = atomPacked.length;
    this.edgeCount = edgePacked.length;

    if (_packed && _packed.wlComputed) {
      this._wl0 = _packed.wl0;
      this._wl1 = _packed.wl1;
      this._wl2 = _packed.wl2;
    } else {
      computePackedWLDigest(atomPacked, edgePacked);
      this._wl0 = _wlOut0;
      this._wl1 = _wlOut1;
      this._wl2 = _wlOut2;
    }
    this._zSum = _packed && _packed.zSum !== undefined ? _packed.zSum : sumPackedAtomZ(atomPacked);
    this._structuralKey = formatStructuralKey(this.atomCount, this.edgeCount, this._zSum, this._wl0, this._wl1, this._wl2);
    this.id = id && /^[A-Za-z0-9_-]+$/.test(String(id))
      ? String(id)
      : `mol_${stableHashString(this._structuralKey)}`;

    this._customName = name || '';
    this._formula = null;
    this._name = null;
    this._nodes = null;
    this._edges = null;
    this._serialized = null;
    this._traits = null;
    this._computeTraits();
  }

  static _fromPacked(atomPacked, edgePacked, opts = {}) {
    return new Chemical(
      { id: opts.id, name: opts.name || '' },
      {
        atomPacked,
        edgePacked,
        sorted: Boolean(opts.sorted),
        zSum: opts.zSum,
        wlComputed: Boolean(opts.wlComputed),
        wl0: opts.wl0 || 0,
        wl1: opts.wl1 || 0,
        wl2: opts.wl2 || 0,
      },
    );
  }

  get nodes() {
    if (this._nodes === null) {
      const ap = this.atomPacked;
      const list = new Array(ap.length);
      for (let i = 0; i < ap.length; i++) {
        const p = ap[i];
        list[i] = Object.freeze({
          id: i,
          type: p & 0x1ff,
          charge: ((p >>> 9) & 7) - 2,
        });
      }
      this._nodes = Object.freeze(list);
    }
    return this._nodes;
  }

  get edges() {
    if (this._edges === null) {
      const ep = this.edgePacked;
      const list = new Array(ep.length);
      for (let i = 0; i < ep.length; i++) {
        const p = ep[i];
        list[i] = Object.freeze({
          a: (p >>> 15) & 0xfff,
          b: (p >>> 3) & 0xfff,
          order: p & 7,
        });
      }
      this._edges = Object.freeze(list);
    }
    return this._edges;
  }

  get formula() {
    if (this._formula === null) {
      this._formula = buildFormulaFromPacked(this.atomPacked, this.totalCharge, this._hasPseudoAtom);
    }
    return this._formula;
  }

  get name() {
    if (this._name === null) {
      this._name = this._customName || (this._hasPseudoAtom
        ? 'Cluster ' + stableHashString(this._structuralKey).slice(-5).toUpperCase()
        : this.formula);
    }
    return this._name;
  }

  _computeTraits() {
    const ap = this.atomPacked;
    const ep = this.edgePacked;
    const n = ap.length;
    const m = ep.length;

    if (_degScratch.length < n) {
      let cap = _degScratch.length * 2;
      while (cap < n) cap *= 2;
      _degScratch = new Uint16Array(cap);
      _freeScratch = new Uint16Array(cap);
    }
    const atomDeg = _degScratch;
    atomDeg.fill(0, 0, n);

    const bondOrderSum = new Int16Array(n);
    const adjMask = n <= 31 ? new Uint32Array(n) : null;

    let orderSum = 0;
    let multiBonds = 0;
    let bindingEnergy = 0;

    for (let k = 0; k < m; k++) {
      const p = ep[k];
      const a = (p >>> 15) & 0xfff;
      const b = (p >>> 3) & 0xfff;
      const order = p & 7;
      atomDeg[a]++;
      atomDeg[b]++;
      bondOrderSum[a] += order;
      bondOrderSum[b] += order;
      if (adjMask !== null) {
        adjMask[a] |= (1 << b);
        adjMask[b] |= (1 << a);
      }
      orderSum += order;
      if (order > 1) multiBonds += order - 1;
      const za = ap[a] & 0x1ff;
      const zb = ap[b] & 0x1ff;
      bindingEnergy += 0.1 * order * (1 + Math.abs(ELEM_EN[za] - ELEM_EN[zb])) / (ELEM_RADIUS[za] + ELEM_RADIUS[zb]);
    }

    let mass = 0;
    let totalCharge = 0;
    let freeValence = 0;
    let enMin = 4;
    let enMax = 0;
    let affinitySum = 0;
    let metalAtoms = 0;
    let hasPseudo = false;
    let freeCount = 0;
    let freeMask = 0;
    const siteProfiles = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      const p = ap[i];
      const z = p & 0x1ff;
      const charge = ((p >>> 9) & 7) - 2;
      if (z >= 256) hasPseudo = true;
      const en = ELEM_EN[z];
      const radius = ELEM_RADIUS[z];
      const val = ELEM_VALENCE[z];
      mass += ELEM_MASS[z];
      totalCharge += charge;
      if (en < enMin) enMin = en;
      if (en > enMax) enMax = en;
      affinitySum += en;
      if (ELEM_METAL[z]) metalAtoms++;
      const cap = Math.max(1, val + (z === 7 || z === 8 ? charge : 0));
      const open = Math.max(0, cap - bondOrderSum[i]);
      freeValence += open;
      if (open > 0) {
        _freeScratch[freeCount++] = i;
        if (i < 31) freeMask |= (1 << i);
      }
      const o = i * 3;
      siteProfiles[o] = en / 3.75;
      siteProfiles[o + 1] = clamp01((radius - 0.75) / 1.25);
      siteProfiles[o + 2] = open / cap;
    }

    const components = countConnectedComponentsPacked(n, adjMask, ep);
    const ringCount = Math.max(0, m - n + components);
    const polarity = clamp01((enMax - enMin) / 2.2 + Math.abs(totalCharge) * 0.25);
    const mobility = clamp01(1.08 / (1 + n * 0.14) + polarity * 0.12);
    const rigidity = clamp01(ringCount * 0.32 + (m / Math.max(1, n)) * 0.28);
    const energyDensity = clamp01((orderSum * 0.12 + ringCount * 0.18) / Math.max(1, Math.sqrt(n)));
    const reactivity = clamp01(freeValence / Math.max(2, n * 1.2) + Math.abs(totalCharge) * 0.18 + energyDensity * 0.22);
    const permeability = clamp01(mobility * 0.72 + (1 - Math.abs(polarity - 0.45)) * 0.28);

    this.adjMask = adjMask;
    this._hasPseudoAtom = hasPseudo;
    this._bindingEnergy = bindingEnergy;
    this.mass = mass;
    this.totalCharge = totalCharge;
    this.ringCount = ringCount;
    this.freeValence = freeValence;
    this.freeMask = freeMask;
    this.freeSites = _freeScratch.slice(0, freeCount);
    this.siteProfiles = siteProfiles;
    this.bondOrderSum = bondOrderSum;
    this.atomDegree = atomDeg.slice(0, n);
    this.optics = computeMolecularOpticsPacked(ap, ep, atomDeg, ringCount);

    // Normalized physical axes for membrane binding & gene sensing, independent of graph IDs.
    const meanAffinity = affinitySum / Math.max(1, n);
    const b0 = meanAffinity / 3.75;
    const b1 = (enMax - enMin) / 3.75;
    const b2 = freeValence / Math.max(1, freeValence + m);
    const b3 = n / (n + 4);
    this.binding = [b0, b1, b2, b3];
    this.fingerprint = new Float32Array([
      b0,
      b1,
      b2,
      b3,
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

  hasEdgeBetween(lo, hi) {
    if (this.adjMask !== null) {
      return (this.adjMask[lo] & (1 << hi)) !== 0;
    }
    return this._findEdgeIndex(lo, hi) >= 0;
  }

  _findEdgeIndex(lo, hi) {
    // Binary search over sorted edgePacked by (lo << 12) | hi
    const target = ((lo & 0xfff) << 12) | (hi & 0xfff);
    const ep = this.edgePacked;
    let l = 0;
    let r = ep.length - 1;
    while (l <= r) {
      const mid = (l + r) >>> 1;
      const key = ep[mid] >>> 3;
      if (key === target) return mid;
      if (key < target) l = mid + 1;
      else r = mid - 1;
    }
    return -1;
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
        nodes: this.nodes,
        edges: this.edges,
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
    this._h2 = null;
    this._finalizer = typeof FinalizationRegistry === 'function'
      ? new FinalizationRegistry(({ key, id, ref }) => {
        if (this.byStructuralKey.get(key) === ref) this.byStructuralKey.delete(key);
        if (this.byId.get(id) === ref) this.byId.delete(id);
      })
      : null;
  }

  _getH2() {
    if (!this._h2 || !this.byStructuralKey.has(this._h2._structuralKey)) {
      this._h2 = this.register(Chemical._fromPacked(
        Uint16Array.from([packAtom(1, 0), packAtom(1, 0)]),
        Uint32Array.from([packEdge(0, 1, 1)]),
        { sorted: true },
      ));
    }
    return this._h2;
  }

  _deref(entry) {
    return typeof WeakRef === 'function' && entry instanceof WeakRef ? entry.deref() : entry;
  }

  register(chemical) {
    if (chemical._registered && chemical._regId) return chemical;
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
    chemical._registered = true;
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
      let prodEnergy = 0;
      for (let i = 0; i < result.products.length; i++) {
        prodEnergy += result.products[i]._bindingEnergy;
      }
      result.energyDelta = prodEnergy - chemA._bindingEnergy - (isUnary ? 0 : chemB._bindingEnergy);
    }
    return this._cacheTransition(cacheKey, result);
  }

  _addOrUpgradeEdgeProduct(chem, lo, hi, eIdx) {
    const ep = chem.edgePacked;
    const m = ep.length;
    if (eIdx >= 0) {
      const nextEdges = ep.slice();
      nextEdges[eIdx] = ep[eIdx] + 1;
      return this.register(Chemical._fromPacked(chem.atomPacked, nextEdges, { sorted: true }));
    }
    const newPacked = packEdge(lo, hi, 1);
    const nextEdges = new Uint32Array(m + 1);
    let ins = 0;
    while (ins < m && ep[ins] < newPacked) {
      nextEdges[ins] = ep[ins];
      ins++;
    }
    nextEdges[ins] = newPacked;
    for (let k = ins; k < m; k++) nextEdges[k + 1] = ep[k];
    return this.register(Chemical._fromPacked(chem.atomPacked, nextEdges, { sorted: true }));
  }

  /**
   * Intramolecular Δb = +1: closes an open ring between non-adjacent open-valence sites
   * or upgrades an adjacent open-valence bond to a conjugated multiple bond, scored by active site (S1, S2).
   */
  _tryCyclizeOrDesaturate(chem, bias = 0, enzyme = null) {
    const n = chem.atomCount;
    if (n < 2) return null;
    const ap = chem.atomPacked;
    const ep = chem.edgePacked;
    const freeSites = chem.freeSites;
    const nFree = freeSites.length;

    // When an enzymatic active site is supplied, ring closures and pi-upgrades compete uniformly by (S1, S2) affinity!
    if (enzyme && nFree >= 2) {
      let bestScore = -Infinity;
      let bestLo = -1;
      let bestHi = -1;
      let bestEIdx = -1;
      for (let i = 0; i < nFree; i++) {
        const u = freeSites[i];
        if ((ap[u] & 0x1ff) === 1) continue;
        for (let j = i + 1; j < nFree; j++) {
          const v = freeSites[j];
          if ((ap[v] & 0x1ff) === 1) continue;
          const lo = u < v ? u : v;
          const hi = u < v ? v : u;
          const hasEdge = chem.hasEdgeBetween(lo, hi);
          const eIdx = hasEdge ? chem._findEdgeIndex(lo, hi) : -1;
          if (eIdx >= 0 && (ep[eIdx] & 7) >= 3) continue;
          if (eIdx < 0 && n < 3) continue;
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
          prod = this._addOrUpgradeEdgeProduct(chem, bestLo, bestHi, bestEIdx);
          cycCache.set(pairCode, prod);
        }
        return { products: [prod] };
      }
    }

    // 1. Direct ring closure between two non-adjacent open-valence atoms (regioselective by catalyst bias)
    if (n >= 3 && nFree >= 2) {
      let bestLo = -1;
      let bestHi = -1;
      let bestContrast = 0;
      let bestSpan = -1;
      for (let i = 0; i < nFree; i++) {
        const u = freeSites[i];
        if ((ap[u] & 0x1ff) === 1) continue;
        for (let j = i + 1; j < nFree; j++) {
          const v = freeSites[j];
          if ((ap[v] & 0x1ff) === 1) continue;
          const lo = u < v ? u : v;
          const hi = u < v ? v : u;
          if (chem.hasEdgeBetween(lo, hi)) continue;
          const contrast = Math.abs(ELEM_EN[ap[lo] & 0x1ff] - ELEM_EN[ap[hi] & 0x1ff]);
          const span = hi - lo;
          if (bestLo < 0) {
            bestLo = lo; bestHi = hi; bestContrast = contrast; bestSpan = span;
          } else if (
            (bias === 1 && contrast >= bestContrast)
            || (bias === 2 && contrast <= bestContrast)
            || (bias === 3 && span >= bestSpan)
          ) {
            bestLo = lo; bestHi = hi; bestContrast = contrast; bestSpan = span;
          }
        }
      }
      if (bestLo >= 0) {
        return { products: [this._addOrUpgradeEdgeProduct(chem, bestLo, bestHi, -1)] };
      }
    }

    // 2. Direct pi-bond order upgrade between two adjacent open-valence heavy atoms (pseudo-atom conjugation)
    if (nFree >= 2) {
      const freeMask = chem.freeMask;
      const useMask = n <= 31;
      let openSet = null;
      if (!useMask) openSet = new Set(freeSites);
      let pickIdx = -1;
      let pickContrast = 0;
      for (let idx = 0; idx < ep.length; idx++) {
        const p = ep[idx];
        const ord = p & 7;
        if (ord >= 3) continue;
        const a = (p >>> 15) & 0xfff;
        const b = (p >>> 3) & 0xfff;
        const za = ap[a] & 0x1ff;
        const zb = ap[b] & 0x1ff;
        if (za === 1 || zb === 1) continue;
        const bothOpen = useMask
          ? (((freeMask >>> a) & (freeMask >>> b) & 1) !== 0)
          : (openSet.has(a) && openSet.has(b));
        if (!bothOpen) continue;
        const contrast = Math.abs(ELEM_EN[za] - ELEM_EN[zb]);
        if (pickIdx < 0) {
          pickIdx = idx;
          pickContrast = contrast;
        } else if (
          (bias === 1 && contrast >= pickContrast)
          || (bias === 2 && contrast <= pickContrast)
          || bias === 3
        ) {
          pickIdx = idx;
          pickContrast = contrast;
        }
      }
      if (pickIdx >= 0) {
        return { products: [this._addOrUpgradeEdgeProduct(chem, 0, 0, pickIdx)] };
      }
    }

    // 3. Dehydrogenative conjugation: upgrade heavy-atom single bond -> double bond + release H2
    if (n < 3) return null;
    const hNeighborOf = new Int16Array(n).fill(-1);
    for (let k = 0; k < ep.length; k++) {
      const p = ep[k];
      if ((p & 7) !== 1) continue;
      const a = (p >>> 15) & 0xfff;
      const b = (p >>> 3) & 0xfff;
      const za = ap[a] & 0x1ff;
      const zb = ap[b] & 0x1ff;
      if (za === 1 && zb !== 1) hNeighborOf[b] = a;
      else if (zb === 1 && za !== 1) hNeighborOf[a] = b;
    }

    for (let k = 0; k < ep.length; k++) {
      const p = ep[k];
      if ((p & 7) !== 1) continue;
      const ea = (p >>> 15) & 0xfff;
      const eb = (p >>> 3) & 0xfff;
      if ((ap[ea] & 0x1ff) === 1 || (ap[eb] & 0x1ff) === 1) continue;
      const hA = hNeighborOf[ea];
      const hB = hNeighborOf[eb];
      if (hA >= 0 && hB >= 0 && hA !== hB) {
        const keptAtoms = new Uint16Array(n - 2);
        if (_fragRemapScratch.length < n) _fragRemapScratch = new Int16Array(n * 2);
        const remap = _fragRemapScratch;
        let nextIdx = 0;
        for (let i = 0; i < n; i++) {
          if (i === hA || i === hB) {
            remap[i] = -1;
          } else {
            remap[i] = nextIdx;
            keptAtoms[nextIdx++] = ap[i];
          }
        }
        const keptEdges = new Uint32Array(ep.length - 2);
        let eOut = 0;
        for (let j = 0; j < ep.length; j++) {
          const op = ep[j];
          const oa = (op >>> 15) & 0xfff;
          const ob = (op >>> 3) & 0xfff;
          const ra = remap[oa];
          const rb = remap[ob];
          if (ra < 0 || rb < 0) continue;
          keptEdges[eOut++] = packEdge(ra, rb, j === k ? 2 : (op & 7));
        }
        const unsaturatedProduct = this.register(
          Chemical._fromPacked(keptAtoms, eOut === keptEdges.length ? keptEdges : keptEdges.subarray(0, eOut), { sorted: true }),
        );
        return { products: [unsaturatedProduct, this._getH2()] };
      }
    }
    return null;
  }

  _couplePacked(chemA, chemB, u, v, dropHA = -1, dropHB = -1) {
    const apA = chemA.atomPacked;
    const apB = chemB.atomPacked;
    const epA = chemA.edgePacked;
    const epB = chemB.edgePacked;
    const nA = apA.length;
    const nB = apB.length;

    if (dropHA < 0 && dropHB < 0) {
      const mergedAtoms = new Uint16Array(nA + nB);
      mergedAtoms.set(apA, 0);
      mergedAtoms.set(apB, nA);
      const mA = epA.length;
      const mB = epB.length;
      const mergedEdges = new Uint32Array(mA + mB + 1);
      mergedEdges.set(epA, 0);
      const newBridge = packEdge(u, v + nA, 1);
      // Since u < nA <= aB + nA, newBridge sits strictly between epA (where a < nA, b < nA, or wait: b in epA < nA < v + nA!)
      // Wait: if epA has an edge (u2, b2) with u2 > u, then packEdge(u2, b2) > packEdge(u, v + nA)!
      // Insert newBridge into epA's sorted run, then append shifted epB (all with a >= nA)!
      let ins = mA;
      while (ins > 0 && mergedEdges[ins - 1] > newBridge) {
        mergedEdges[ins] = mergedEdges[ins - 1];
        ins--;
      }
      mergedEdges[ins] = newBridge;
      const shiftBits = (nA << 15) + (nA << 3);
      for (let k = 0; k < mB; k++) {
        mergedEdges[mA + 1 + k] = (epB[k] + shiftBits) >>> 0;
      }
      return this.register(Chemical._fromPacked(mergedAtoms, mergedEdges, { sorted: true }));
    }

    const totalLen = nA + nB - 2;
    const mergedAtoms = new Uint16Array(totalLen);
    const needRemap = Math.max(nA, nB);
    if (_fragRemapScratch.length < needRemap * 2) _fragRemapScratch = new Int16Array(needRemap * 4);
    const mapA = _fragRemapScratch;
    const mapB = _fragRemapScratch.subarray(needRemap);
    let idxOut = 0;
    for (let i = 0; i < nA; i++) {
      if (i === dropHA) mapA[i] = -1;
      else { mapA[i] = idxOut; mergedAtoms[idxOut++] = apA[i]; }
    }
    for (let i = 0; i < nB; i++) {
      if (i === dropHB) mapB[i] = -1;
      else { mapB[i] = idxOut; mergedAtoms[idxOut++] = apB[i]; }
    }
    const linkA = mapA[u];
    const linkB = mapB[v];
    if (linkA < 0 || linkB < 0) return null;

    const maxE = epA.length + epB.length + 1;
    const tempEdges = new Uint32Array(maxE);
    let eOut = 0;
    for (let k = 0; k < epA.length; k++) {
      const p = epA[k];
      const ra = mapA[(p >>> 15) & 0xfff];
      const rb = mapA[(p >>> 3) & 0xfff];
      if (ra >= 0 && rb >= 0) tempEdges[eOut++] = packEdge(ra, rb, p & 7);
    }
    for (let k = 0; k < epB.length; k++) {
      const p = epB[k];
      const ra = mapB[(p >>> 15) & 0xfff];
      const rb = mapB[(p >>> 3) & 0xfff];
      if (ra >= 0 && rb >= 0) tempEdges[eOut++] = packEdge(ra, rb, p & 7);
    }
    tempEdges[eOut++] = packEdge(linkA < linkB ? linkA : linkB, linkA < linkB ? linkB : linkA, 1);
    const finalEdges = eOut === tempEdges.length ? tempEdges : tempEdges.slice(0, eOut);
    finalEdges.sort();
    return this.register(Chemical._fromPacked(mergedAtoms, finalEdges, { sorted: true }));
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

    const apA = chemA.atomPacked;
    const apB = chemB.atomPacked;
    const freeA = chemA.freeSites;
    const freeB = chemB.freeSites;

    // Active-site (S1, S2) joint site selection across open sites of chemA and chemB
    if (enzyme && freeA.length && freeB.length) {
      let bestU = -1;
      let bestV = -1;
      let bestScore = -Infinity;
      let hasHeavyA = false;
      for (let i = 0; i < freeA.length; i++) {
        if ((apA[freeA[i]] & 0x1ff) !== 1) { hasHeavyA = true; break; }
      }
      let hasHeavyB = false;
      for (let i = 0; i < freeB.length; i++) {
        if ((apB[freeB[i]] & 0x1ff) !== 1) { hasHeavyB = true; break; }
      }
      for (let ia = 0; ia < freeA.length; ia++) {
        const u = freeA[ia];
        if (hasHeavyA && (apA[u] & 0x1ff) === 1) continue;
        for (let ib = 0; ib < freeB.length; ib++) {
          const v = freeB[ib];
          if (hasHeavyB && (apB[v] & 0x1ff) === 1) continue;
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
        const prod = this._couplePacked(chemA, chemB, bestU, bestV);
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
      const ap = chem.atomPacked;
      const fs = chem.freeSites;
      if (fs.length && (preferMetal || bias > 0) && chem._hasPseudoAtom) {
        const oAp = other.atomPacked;
        let sumEn = 0;
        for (let i = 0; i < oAp.length; i++) sumEn += ELEM_EN[oAp[i] & 0x1ff];
        const mean = sumEn / oAp.length;
        let bestSite = fs[0];
        let bestScore = -Infinity;
        for (let k = 0; k < fs.length; k++) {
          const idx = fs[k];
          const z = ap[idx] & 0x1ff;
          const diff = Math.abs(ELEM_EN[z] - mean);
          const sc = bias === 2
            ? -diff
            : bias === 3
              ? ELEM_RADIUS[z] + ELEM_VALENCE[z] * 0.25
              : diff;
          if (sc > bestScore) {
            bestScore = sc;
            bestSite = idx;
          }
        }
        return { site: bestSite, dropH: -1 };
      }
      if (preferMetal) {
        for (let k = 0; k < fs.length; k++) {
          const idx = fs[k];
          if (ELEM_METAL[ap[idx] & 0x1ff]) return { site: idx, dropH: -1 };
        }
        for (let k = 0; k < fs.length; k++) {
          const idx = fs[k];
          const z = ap[idx] & 0x1ff;
          if (z === 7 || z === 8 || z === 16) return { site: idx, dropH: -1 };
        }
      }
      for (let k = 0; k < fs.length; k++) {
        const idx = fs[k];
        if ((ap[idx] & 0x1ff) !== 1) return { site: idx, dropH: -1 };
      }

      // Find heavy atom bonded to a terminal H that can be condensed off
      const ep = chem.edgePacked;
      for (let k = 0; k < ep.length; k++) {
        const p = ep[k];
        if ((p & 7) !== 1) continue;
        const a = (p >>> 15) & 0xfff;
        const b = (p >>> 3) & 0xfff;
        const za = ap[a] & 0x1ff;
        const zb = ap[b] & 0x1ff;
        if (za === 1 && zb !== 1) return { site: b, dropH: a };
        if (zb === 1 && za !== 1) return { site: a, dropH: b };
      }
      if (fs.length > 0) return { site: fs[0], dropH: -1 };
      return null;
    };

    const sA = pickSite(chemA, chemB);
    const sB = pickSite(chemB, chemA);
    if (!sA || !sB) return null;

    // Only drop H atoms in pairs so eliminated H2 preserves exact stoichiometry
    const eliminateH2 = sA.dropH >= 0 && sB.dropH >= 0;
    if (!eliminateH2 && (sA.dropH >= 0 || sB.dropH >= 0)) return null;

    const coupled = this._couplePacked(
      chemA,
      chemB,
      sA.site,
      sB.site,
      eliminateH2 ? sA.dropH : -1,
      eliminateH2 ? sB.dropH : -1,
    );
    if (!coupled) return null;
    return {
      products: eliminateH2 ? [coupled, this._getH2()] : [coupled],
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
        const deg = chem.atomDegree;
        const ep = chem.edgePacked;
        const out = [];
        for (let i = 0; i < ep.length; i++) {
          const p = ep[i];
          if ((p & 7) !== 1) continue;
          const a = (p >>> 15) & 0xfff;
          const b = (p >>> 3) & 0xfff;
          if (deg[a] === 1) out.push(a);
          if (deg[b] === 1) out.push(b);
        }
        return out;
      };
      const sitesA = terminals(chemA);
      const sitesB = terminals(chemB);
      if (!sitesA.length || !sitesB.length) return null;

      const apA = chemA.atomPacked;
      const apB = chemB.atomPacked;
      const epA = chemA.edgePacked;
      const epB = chemB.edgePacked;
      const skA = chemA._structuralKey;
      const skB = chemB._structuralKey;
      const orig0 = skA <= skB ? skA : skB;
      const orig1 = skA <= skB ? skB : skA;

      const trySwapPair = (a, b) => {
        const subA = apA.slice();
        subA[a] = apB[b];
        const zSum0 = chemA._zSum - (apA[a] & 0x1ff) + (apB[b] & 0x1ff);
        computePackedWLDigest(subA, epA);
        const w0A = _wlOut0, w1A = _wlOut1, w2A = _wlOut2;
        const k0 = formatStructuralKey(subA.length, epA.length, zSum0, w0A, w1A, w2A);

        const subB = apB.slice();
        subB[b] = apA[a];
        const zSum1 = chemB._zSum - (apB[b] & 0x1ff) + (apA[a] & 0x1ff);
        computePackedWLDigest(subB, epB);
        const w0B = _wlOut0, w1B = _wlOut1, w2B = _wlOut2;
        const k1 = formatStructuralKey(subB.length, epB.length, zSum1, w0B, w1B, w2B);

        const lo = k0 <= k1 ? k0 : k1;
        const hi = k0 <= k1 ? k1 : k0;
        if (lo === orig0 && hi === orig1) return null;

        const p0 = Chemical._fromPacked(subA, epA, { sorted: true, zSum: zSum0, wlComputed: true, wl0: w0A, wl1: w1A, wl2: w2A });
        const p1 = Chemical._fromPacked(subB, epB, { sorted: true, zSum: zSum1, wlComputed: true, wl0: w0B, wl1: w1B, wl2: w2B });
        return [p0, p1];
      };

      if (!enzyme && bias === 3) {
        for (let ia = sitesA.length - 1; ia >= 0; ia--) {
          const a = sitesA[ia];
          for (let ib = sitesB.length - 1; ib >= 0; ib--) {
            const b = sitesB[ib];
            if (apA[a] === apB[b]) continue;
            const pair = trySwapPair(a, b);
            if (pair) return { products: [this.register(pair[0]), this.register(pair[1])] };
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
          if (apA[a] === apB[b]) continue;
          if (!enzyme && bias === 0) {
            const pair = trySwapPair(a, b);
            if (pair) return { products: [this.register(pair[0]), this.register(pair[1])] };
            continue;
          }
          const metric = enzyme
            ? this._pairAffinity(chemA, a, chemB, b, enzyme)
            : (bias === 1
              ? Math.abs(ELEM_EN[apA[a] & 0x1ff] - ELEM_EN[apB[b] & 0x1ff])
              : -Math.abs(ELEM_EN[apA[a] & 0x1ff] - ELEM_EN[apB[b] & 0x1ff]));
          if (metric <= bestMetric) continue;
          const pair = trySwapPair(a, b);
          if (pair) {
            bestMetric = metric;
            bestProducts = pair;
          }
        }
      }
      return bestProducts ? { products: [this.register(bestProducts[0]), this.register(bestProducts[1])] } : null;
    }

    // Intramolecular 2-bond skeletal isomerization on chemA
    const n = chemA.atomCount;
    const ap = chemA.atomPacked;
    const ep = chemA.edgePacked;
    const m = ep.length;
    if (n < 4 || m < 3) return null;

    const adjMask = chemA.adjMask;
    const orig0 = chemA._wl0;
    const orig1 = chemA._wl1;
    const orig2 = chemA._wl2;
    if (_candEdgeScratch.length < m) _candEdgeScratch = new Uint32Array(m * 2);

    let bestProduct = null;
    let bestScore = -Infinity;

    // Fast O(n) bitwise BFS connectivity check for n <= 31 (fallback stack scan for n > 31)
    const checkConnectedWithSwap = (skipI, skipJ, u, v, x, y, a1, b1, a2, b2) => {
      if (adjMask !== null) {
        const mask = _swapAdjScratch;
        for (let k = 0; k < n; k++) mask[k] = adjMask[k];
        mask[u] ^= (1 << v); mask[v] ^= (1 << u);
        mask[x] ^= (1 << y); mask[y] ^= (1 << x);
        mask[a1] |= (1 << b1); mask[b1] |= (1 << a1);
        mask[a2] |= (1 << b2); mask[b2] |= (1 << a2);

        const targetAll = n === 31 ? 0x7fffffff : ((1 << n) - 1);
        let visited = 1;
        let frontier = mask[0] & ~1;
        while (frontier !== 0) {
          const bit = frontier & -frontier;
          frontier ^= bit;
          visited |= bit;
          if (visited === targetAll) return true;
          frontier |= mask[31 - Math.clz32(bit)] & ~visited;
        }
        return visited === targetAll;
      }

      const seen = new Uint8Array(n);
      seen[0] = 1;
      let count = 1;
      const stack = [0];
      while (stack.length > 0) {
        const cur = stack.pop();
        for (let k = 0; k < m; k++) {
          let ea, eb;
          if (k === skipI) { ea = a1; eb = b1; }
          else if (k === skipJ) { ea = a2; eb = b2; }
          else { ea = (ep[k] >>> 15) & 0xfff; eb = (ep[k] >>> 3) & 0xfff; }
          const nb = ea === cur ? eb : eb === cur ? ea : -1;
          if (nb >= 0 && !seen[nb]) {
            seen[nb] = 1;
            if (++count === n) return true;
            stack.push(nb);
          }
        }
      }
      return count === n;
    };

    for (let i = 0; i < m; i++) {
      const p1 = ep[i];
      if ((p1 & 7) !== 1) continue;
      const u = (p1 >>> 15) & 0xfff;
      const v = (p1 >>> 3) & 0xfff;
      for (let j = i + 1; j < m; j++) {
        const p2 = ep[j];
        if ((p2 & 7) !== 1) continue;
        const x = (p2 >>> 15) & 0xfff;
        const y = (p2 >>> 3) & 0xfff;
        if (u === x || u === y || v === x || v === y) continue;

        for (let s = 0; s < 2; s++) {
          const p1b = s === 0 ? x : y;
          const p2b = s === 0 ? y : x;
          const a1 = u < p1b ? u : p1b, b1 = u < p1b ? p1b : u;
          const a2 = v < p2b ? v : p2b, b2 = v < p2b ? p2b : v;
          if (chemA.hasEdgeBetween(a1, b1) || chemA.hasEdgeBetween(a2, b2)) continue;

          let preScore = 0;
          if (enzyme) {
            preScore = this._pairAffinity(chemA, a1, chemA, b1, enzyme) + this._pairAffinity(chemA, a2, chemA, b2, enzyme);
            if (preScore <= bestScore) continue;
          }

          if (!checkConnectedWithSwap(i, j, u, v, x, y, a1, b1, a2, b2)) continue;

          const scratch = _candEdgeScratch.subarray(0, m);
          for (let k = 0; k < m; k++) scratch[k] = ep[k];
          scratch[i] = packEdge(a1, b1, 1);
          scratch[j] = packEdge(a2, b2, 1);
          scratch.sort();

          // Check 96-bit integer WL isomorphism BEFORE allocating a Chemical object!
          computePackedWLDigest(ap, scratch);
          if (_wlOut0 === orig0 && _wlOut1 === orig1 && _wlOut2 === orig2) continue;

          const cand = Chemical._fromPacked(ap, scratch.slice(), {
            sorted: true,
            wlComputed: true,
            wl0: _wlOut0,
            wl1: _wlOut1,
            wl2: _wlOut2,
          });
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
    const n = chem.atomCount;
    const ep = chem.edgePacked;
    const m = ep.length;
    if (n < 2 || m === 0) return null;

    let info = chem._bondDownInfo;
    if (!info) {
      const ap = chem.atomPacked;
      const adjMask = chem.adjMask;
      let adjFallback = null;
      if (adjMask === null) {
        adjFallback = Array.from({ length: n }, () => []);
        for (let idx = 0; idx < m; idx++) {
          const p = ep[idx];
          const a = (p >>> 15) & 0xfff;
          const b = (p >>> 3) & 0xfff;
          adjFallback[a].push({ to: b, edgeIdx: idx });
          adjFallback[b].push({ to: a, edgeIdx: idx });
        }
      }

      const bridges = [];
      const ringEdges = [];
      const multiEdges = [];

      for (let idx = 0; idx < m; idx++) {
        const p = ep[idx];
        const a = (p >>> 15) & 0xfff;
        const b = (p >>> 3) & 0xfff;
        const order = p & 7;
        const za = ap[a] & 0x1ff;
        const zb = ap[b] & 0x1ff;
        if (za === 1 || zb === 1) continue;
        const strength = (1 + Math.abs(ELEM_EN[za] - ELEM_EN[zb])) / (ELEM_RADIUS[za] + ELEM_RADIUS[zb]);

        if (order > 1) {
          multiEdges.push({ kind: 'reduce', idx, a, b, strength });
          continue;
        }

        // Single heavy bond: test whether removing it disconnects the molecule (bridge) or opens a ring
        if (adjMask !== null) {
          let compMask = 1 << a;
          const bBit = 1 << b;
          let frontier = adjMask[a] & ~bBit & ~compMask;
          let isBridge = true;
          while (frontier !== 0) {
            if ((frontier & bBit) !== 0) {
              isBridge = false;
              break;
            }
            const bit = frontier & -frontier;
            frontier ^= bit;
            compMask |= bit;
            frontier |= adjMask[31 - Math.clz32(bit)] & ~compMask;
          }
          if (!isBridge) {
            ringEdges.push({ kind: 'open_ring', idx, a, b, strength });
          } else if (n >= 4) {
            const sizeA = popcount32(compMask);
            const sizeB = n - sizeA;
            if (sizeA >= 2 && sizeB >= 2) {
              bridges.push({ kind: 'bridge', idx, a, b, compMask, strength, balance: Math.abs(sizeA - sizeB) });
            }
          }
        } else {
          const compA = new Set([a]);
          const queue = [a];
          let isBridge = true;
          while (queue.length) {
            const cur = queue.pop();
            for (const nb of adjFallback[cur]) {
              if (nb.edgeIdx === idx) continue;
              if (nb.to === b) { isBridge = false; break; }
              if (!compA.has(nb.to)) { compA.add(nb.to); queue.push(nb.to); }
            }
            if (!isBridge) break;
          }
          if (!isBridge) {
            ringEdges.push({ kind: 'open_ring', idx, a, b, strength });
          } else if (n >= 4) {
            const sizeA = compA.size;
            const sizeB = n - sizeA;
            if (sizeA >= 2 && sizeB >= 2) {
              bridges.push({ kind: 'bridge', idx, a, b, compA, strength, balance: Math.abs(sizeA - sizeB) });
            }
          }
        }
      }

      info = {
        bridges,
        ringEdges,
        multiEdges,
        all: [...bridges, ...ringEdges, ...multiEdges],
        productsByIdx: new Array(m),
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

    const n = chem.atomCount;
    const ap = chem.atomPacked;
    const ep = chem.edgePacked;
    const m = ep.length;
    let prods;

    if (chosen.kind === 'reduce') {
      const nextEdges = ep.slice();
      nextEdges[chosen.idx] = ep[chosen.idx] - 1;
      prods = [this.register(Chemical._fromPacked(ap, nextEdges, { sorted: true }))];
    } else if (chosen.kind === 'open_ring') {
      const nextEdges = new Uint32Array(m - 1);
      if (chosen.idx > 0) nextEdges.set(ep.subarray(0, chosen.idx), 0);
      if (chosen.idx + 1 < m) nextEdges.set(ep.subarray(chosen.idx + 1), chosen.idx);
      prods = [this.register(Chemical._fromPacked(ap, nextEdges, { sorted: true }))];
    } else if (chosen.compMask !== undefined) {
      const allMask = n === 31 ? 0x7fffffff : ((1 << n) - 1);
      const maskA = chosen.compMask;
      const maskB = allMask ^ maskA;
      const buildFromMask = (mask) => {
        const fragN = popcount32(mask);
        const fragAtoms = new Uint16Array(fragN);
        if (_fragRemapScratch.length < n) _fragRemapScratch = new Int16Array(n * 2);
        const remap = _fragRemapScratch;
        let outIdx = 0;
        for (let i = 0; i < n; i++) {
          if ((mask & (1 << i)) !== 0) {
            remap[i] = outIdx;
            fragAtoms[outIdx++] = ap[i];
          } else {
            remap[i] = -1;
          }
        }
        const tempE = new Uint32Array(m);
        let eOut = 0;
        for (let k = 0; k < m; k++) {
          if (k === chosen.idx) continue;
          const p = ep[k];
          const ra = remap[(p >>> 15) & 0xfff];
          const rb = remap[(p >>> 3) & 0xfff];
          if (ra >= 0 && rb >= 0) tempE[eOut++] = packEdge(ra, rb, p & 7);
        }
        return this.register(Chemical._fromPacked(fragAtoms, tempE.slice(0, eOut), { sorted: true }));
      };
      prods = [buildFromMask(maskA), buildFromMask(maskB)];
    } else {
      const { idx, compA } = chosen;
      const buildFragment = (includeA) => {
        const fragAtomsList = [];
        if (_fragRemapScratch.length < n) _fragRemapScratch = new Int16Array(n * 2);
        const remap = _fragRemapScratch;
        for (let i = 0; i < n; i++) {
          if (compA.has(i) !== includeA) { remap[i] = -1; continue; }
          remap[i] = fragAtomsList.length;
          fragAtomsList.push(ap[i]);
        }
        const tempE = [];
        for (let k = 0; k < m; k++) {
          if (k === idx) continue;
          const p = ep[k];
          const ra = remap[(p >>> 15) & 0xfff];
          const rb = remap[(p >>> 3) & 0xfff];
          if (ra >= 0 && rb >= 0) tempE.push(packEdge(ra, rb, p & 7));
        }
        return this.register(Chemical._fromPacked(Uint16Array.from(fragAtomsList), Uint32Array.from(tempE), { sorted: true }));
      };
      prods = [buildFragment(true), buildFragment(false)];
    }
    productsByIdx[chosen.idx] = prods;
    return { products: prods };
  }
}

export const ChemicalRegistry = new Registry();
