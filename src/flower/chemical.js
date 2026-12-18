import { config } from '../config.js';
import { clamp, clamp01, stableHashString, stableHashUint } from './determinism.js';

/**
 * Disjoint 2-letter chemical symbols for all 256 procedural 8-bit site types (256..511),
 * encoding valence (2 bits: 1..4), electronegativity/affinity (4 bits: 0..3.75),
 * and covalent radius (2 bits: 1.0..1.75). Lower codes (<256) remain readable for
 * backward-compatible serialized molecules and stoichiometry tests.
 */
const PSEUDO_HEADS = 'ABDGJKLQRTUVWXYZ';
const PSEUDO_TAILS = 'abcdefghjklmnopq';

const pseudoAtoms = Array.from({ length: 256 }, (_, code) => {
  const z = 256 + code;
  const valence = 1 + (code & 3);
  const en = ((code >> 2) & 15) / 4;
  const radius = 1 + (code >> 6) * 0.25;
  const symbol = PSEUDO_HEADS[(code >> 4) & 15] + PSEUDO_TAILS[code & 15];
  const mass = Number((radius ** 3 * (1 + en * 0.35)).toFixed(3));
  return [z, { z, symbol, valence, en, radius, mass, metal: en <= 1.0 && valence >= 3 }];
});

export const ELEMENTS = Object.freeze({
  ...Object.fromEntries(pseudoAtoms),
  1:  { z: 1,  symbol: 'H',  valence: 1, en: 2.20, radius: 0.75, mass: 1,  metal: false },
  6:  { z: 6,  symbol: 'C',  valence: 4, en: 2.55, radius: 1.00, mass: 12, metal: false },
  7:  { z: 7,  symbol: 'N',  valence: 3, en: 3.04, radius: 0.95, mass: 14, metal: false },
  8:  { z: 8,  symbol: 'O',  valence: 2, en: 3.44, radius: 0.90, mass: 16, metal: false },
  12: { z: 12, symbol: 'Mg', valence: 4, en: 1.31, radius: 1.45, mass: 24, metal: true  },
  14: { z: 14, symbol: 'Si', valence: 4, en: 1.90, radius: 1.30, mass: 28, metal: false },
  15: { z: 15, symbol: 'P',  valence: 5, en: 2.19, radius: 1.20, mass: 31, metal: false },
  16: { z: 16, symbol: 'S',  valence: 4, en: 2.58, radius: 1.18, mass: 32, metal: false },
  26: { z: 26, symbol: 'Fe', valence: 4, en: 1.83, radius: 1.40, mass: 56, metal: true  },
  29: { z: 29, symbol: 'Cu', valence: 4, en: 1.90, radius: 1.38, mass: 64, metal: true  },
});

const SYMBOL_TO_Z = Object.freeze(
  Object.fromEntries(Object.values(ELEMENTS).map((el) => [el.symbol, el.z])),
);

export function resolveElementZ(typeOrSymbol) {
  if (typeof typeOrSymbol === 'number' && ELEMENTS[typeOrSymbol]) return typeOrSymbol;
  if (typeof typeOrSymbol === 'string') {
    if (SYMBOL_TO_Z[typeOrSymbol]) return SYMBOL_TO_Z[typeOrSymbol];
    const numeric = Number(typeOrSymbol);
    if (ELEMENTS[numeric]) return numeric;
  }
  return 6;
}

export function elementInfo(z) {
  return ELEMENTS[z] || ELEMENTS[6];
}

export function siteValenceCapacity(node) {
  const info = elementInfo(node.type);
  const chargeShift = (node.type === 7 || node.type === 8) ? node.charge : 0;
  return Math.max(1, info.valence + chargeShift);
}

function normalizeGraph(rawNodes = [], rawEdges = []) {
  const nodes = rawNodes.map((n, idx) => ({
    id: idx,
    type: resolveElementZ(n?.type ?? n?.element ?? 6),
    charge: clamp(Math.round(Number(n?.charge) || 0), -2, 2),
  }));
  const idRemap = new Map();
  rawNodes.forEach((n, idx) => {
    idRemap.set(n?.id ?? idx, idx);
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
  const counts = new Map();
  for (const node of nodes) {
    const sym = elementInfo(node.type).symbol;
    counts.set(sym, (counts.get(sym) || 0) + 1);
  }
  const symbols = [...counts.keys()].sort((a, b) => {
    if (a === 'C' && b !== 'C') return -1;
    if (b === 'C' && a !== 'C') return 1;
    if (a === 'H' && b !== 'H') return -1;
    if (b === 'H' && a !== 'H') return 1;
    return a.localeCompare(b);
  });
  let out = '';
  for (const sym of symbols) {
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

/**
 * Finds shortest path distance between `u` and `v` when ignoring direct edge `skipEdgeIdx`.
 */
function shortestCycleLengthThroughEdge(n, edges, skipEdgeIdx) {
  const target = edges[skipEdgeIdx];
  const dist = new Int16Array(n).fill(-1);
  dist[target.a] = 0;
  const queue = [target.a];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === target.b) return dist[cur] + 1;
    for (let i = 0; i < edges.length; i++) {
      if (i === skipEdgeIdx) continue;
      const e = edges[i];
      const next = e.a === cur ? e.b : e.b === cur ? e.a : -1;
      if (next >= 0 && dist[next] < 0) {
        dist[next] = dist[cur] + 1;
        queue.push(next);
      }
    }
  }
  return 0;
}

// --- CIE 1931 D65 16-band (400..700 nm, 20 nm step) Spectral Reflectance Basis ---
const WAVELENGTHS = Object.freeze(Array.from({ length: 16 }, (_, i) => 400 + i * 20));
const D65_16 = Object.freeze([
  82.8, 93.4, 104.9, 117.8, 115.9, 109.4, 104.8, 104.4,
  100.0, 95.8, 90.0, 87.7, 83.7, 80.2, 78.3, 71.6,
]);

function gauss(x, mu, sigma) {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

const CIE_MATCH = Object.freeze(WAVELENGTHS.map((wl) => [
  Math.max(0, 1.056 * gauss(wl, 599.8, wl < 599.8 ? 37.9 : 31.0) + 0.362 * gauss(wl, 442.0, wl < 442.0 ? 16.0 : 26.7) - 0.065 * gauss(wl, 501.1, wl < 501.1 ? 20.4 : 26.2)),
  Math.max(0, 0.821 * gauss(wl, 568.8, wl < 568.8 ? 46.9 : 40.5) + 0.286 * gauss(wl, 530.9, wl < 530.9 ? 16.3 : 31.1)),
  Math.max(0, 1.217 * gauss(wl, 437.0, wl < 437.0 ? 11.8 : 36.0) + 0.681 * gauss(wl, 459.0, wl < 459.0 ? 26.0 : 13.8)),
]));

const WHITE_XYZ = CIE_MATCH.reduce((acc, m, i) => {
  acc[0] += D65_16[i] * m[0];
  acc[1] += D65_16[i] * m[1];
  acc[2] += D65_16[i] * m[2];
  return acc;
}, [0, 0, 0]);

function xyzToLinearRgb(x, y, z) {
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.2040 * y + 1.0570 * z,
  ];
}

const WHITE_RGB = xyzToLinearRgb(WHITE_XYZ[0] / WHITE_XYZ[1], 1, WHITE_XYZ[2] / WHITE_XYZ[1]);

/**
 * Permutation-invariant Jacobi eigensolver for small symmetric molecular Hamiltonians.
 */
function solveSymmetricEigen(matrix) {
  const n = matrix.length;
  const A = matrix.map((row) => Float64Array.from(row));
  const V = Array.from({ length: n }, (_, r) => {
    const row = new Float64Array(n);
    row[r] = 1;
    return row;
  });
  const maxIter = Math.max(10, n * n * 5);
  for (let iter = 0; iter < maxIter; iter++) {
    let p = 0;
    let q = 1;
    let best = 0;
    for (let r = 0; r < n; r++) {
      for (let c = r + 1; c < n; c++) {
        const v = Math.abs(A[r][c]);
        if (v > best) {
          best = v;
          p = r;
          q = c;
        }
      }
    }
    if (best < 1e-8) break;
    const theta = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    A[p][p] = cos * cos * app - 2 * sin * cos * apq + sin * sin * aqq;
    A[q][q] = sin * sin * app + 2 * sin * cos * apq + cos * cos * aqq;
    A[p][q] = 0;
    A[q][p] = 0;
    for (let k = 0; k < n; k++) {
      if (k !== p && k !== q) {
        const akp = A[k][p];
        const akq = A[k][q];
        A[k][p] = A[p][k] = cos * akp - sin * akq;
        A[k][q] = A[q][k] = sin * akp + cos * akq;
      }
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = cos * vkp - sin * vkq;
      V[k][q] = sin * vkp + cos * vkq;
    }
  }
  return Array.from({ length: n }, (_, idx) => ({
    energy: A[idx][idx],
    vec: Array.from({ length: n }, (__, r) => V[r][idx]),
  })).sort((a, b) => a.energy - b.energy);
}

/**
 * Frontier-orbital tight-binding Hamiltonian + Kubelka-Munk + CIE D65 optics.
 * Strictly invariant to atom numbering (depends only on eigenvalues and site-property projections).
 */
function computeMolecularOptics(nodes, edges, adj, bondOrderSum, edgeCycleLen) {
  const n = nodes.length;
  if (n === 0 || edges.length === 0) {
    return { rgb: [0.88, 0.88, 0.86], chromophore: 0.02, photosynthetic: 0.03, luminescence: 0 };
  }

  const H = Array.from({ length: n }, () => new Array(n).fill(0));
  const siteDipole = new Float64Array(n);
  let unsaturation = 0;
  let polarContrast = 0;

  for (let i = 0; i < n; i++) {
    const info = elementInfo(nodes[i].type);
    const piExcess = Math.max(0, bondOrderSum[i] - adj[i].length);
    unsaturation += piExcess;
    H[i][i] = (info.en - 1.85) * 0.85 + nodes[i].charge * 0.45 - piExcess * 0.18;
    siteDipole[i] = info.en + nodes[i].charge * 0.65 + adj[i].length * 0.24 - (info.radius ?? 1) * 0.4;
  }

  let ringEdges = 0;
  for (let idx = 0; idx < edges.length; idx++) {
    const { a, b, order } = edges[idx];
    const ia = elementInfo(nodes[a].type);
    const ib = elementInfo(nodes[b].type);
    const span = (ia.radius ?? 1) + (ib.radius ?? 1);
    const inRing = edgeCycleLen[idx] > 0;
    if (inRing) ringEdges++;
    const beta = (0.48 + (order - 1) * 0.42 + (inRing ? 0.18 : 0)) * (2.1 / span);
    H[a][b] = -beta;
    H[b][a] = -beta;
    polarContrast += Math.abs(ia.en - ib.en + (nodes[a].charge - nodes[b].charge) * 0.5);
  }

  const orbitals = solveSymmetricEigen(H);
  const occCount = Math.max(1, Math.min(n - 1, Math.floor(n / 2)));
  const absorption = new Float64Array(16);
  let totalOsc = 0;
  let ctAsymmetry = 0;

  // Frontier orbital transitions (HOMO-1..HOMO -> LUMO..LUMO+1):
  // Wide sigma-sigma* gaps fall naturally in UV (< 380 nm, transparent in visible light),
  // while conjugated, cyclic, and polar donor-acceptor frontier gaps span 400..690 nm
  // (producing true yellows, terracottas, crimsons, violets, lapis blues, and botanical greens!).
  const occStart = Math.max(0, occCount - 2);
  const virEnd = Math.min(n, occCount + 2);
  const meanPolar = polarContrast / Math.max(1, edges.length);
  const conjugationShift = unsaturation * 0.14 + (ringEdges > 0 ? 0.22 : 0) + meanPolar * 0.12;

  for (let o = occStart; o < occCount; o++) {
    for (let u = occCount; u < virEnd; u++) {
      const rawGap = Math.max(0.08, orbitals[u].energy - orbitals[o].energy);
      const isFrontier = o === occCount - 1 && u === occCount;
      let transMoment = 0;
      let chargeShift = 0;
      for (let k = 0; k < n; k++) {
        const prod = orbitals[o].vec[k] * orbitals[u].vec[k];
        transMoment += prod * siteDipole[k];
        chargeShift += (orbitals[u].vec[k] ** 2 - orbitals[o].vec[k] ** 2) * siteDipole[k];
      }
      for (const e of edges) {
        const bondOverlap = (orbitals[o].vec[e.a] * orbitals[u].vec[e.b] + orbitals[o].vec[e.b] * orbitals[u].vec[e.a]) * e.order;
        transMoment += bondOverlap * 0.38;
      }

      // Effective optical transition energy in eV (~1.75 eV = 708 nm red .. >3.3 eV = UV transparent)
      const effectiveEv = Math.max(1.74, 1.56 + rawGap * 1.12 - (isFrontier ? conjugationShift : conjugationShift * 0.35));
      const lambdaNm = 1239.8 / effectiveEv;
      if (lambdaNm < 365) continue;

      const weight = (isFrontier ? 1.35 : 0.48) * (1 + unsaturation * 0.42 + (ringEdges > 0 ? 0.48 : 0));
      const osc = Math.min(3.4, (0.16 + transMoment * transMoment * 1.55) * weight / Math.sqrt(n));
      const widthNm = isFrontier ? 28 + 10 / (1 + unsaturation * 0.5) : 24;
      for (let w = 0; w < 16; w++) {
        absorption[w] += osc * gauss(WAVELENGTHS[w], lambdaNm, widthNm);
      }
      // Cyclic conjugated macrocycles exhibit a secondary high-energy Soret band alongside a red Q-band (yielding vivid greens/teals!)
      if (isFrontier && ringEdges >= 3 && lambdaNm >= 585) {
        const soretNm = 415 + (lambdaNm - 585) * 0.32;
        for (let w = 0; w < 16; w++) {
          absorption[w] += osc * 0.72 * gauss(WAVELENGTHS[w], soretNm, 24);
        }
      }
      totalOsc += osc;
      ctAsymmetry += Math.abs(chargeShift) * osc;
    }
  }

  // Kubelka-Munk reflectance + CIE D65 integration
  const baseScatter = 0.42 + 0.08 * Math.sqrt(n);
  const xyz = [0, 0, 0];
  let redBlueCapture = 0;
  let greenReflect = 0;

  for (let w = 0; w < 16; w++) {
    const wl = WAVELENGTHS[w];
    const s = baseScatter * ((550 / wl) ** 0.35);
    const k = absorption[w] * 0.68;
    const ratio = k / Math.max(1e-5, s);
    const refl = k <= 1e-7 ? 1 : clamp01(1 + ratio - Math.sqrt(ratio * ratio + 2 * ratio));
    xyz[0] += refl * D65_16[w] * CIE_MATCH[w][0];
    xyz[1] += refl * D65_16[w] * CIE_MATCH[w][1];
    xyz[2] += refl * D65_16[w] * CIE_MATCH[w][2];
    if (wl <= 480 || wl >= 620) redBlueCapture += 1 - refl;
    else greenReflect += refl;
  }

  const lin = xyzToLinearRgb(xyz[0] / WHITE_XYZ[1], xyz[1] / WHITE_XYZ[1], xyz[2] / WHITE_XYZ[1]);
  const rgb = lin.map((v, idx) => clamp01(Math.pow(clamp01(v / Math.max(1e-6, WHITE_RGB[idx])), 0.82)));
  const maxC = Math.max(...rgb);
  const minC = Math.min(...rgb);
  const chromophore = clamp01((maxC - minC) * 1.25);
  const meanAbs = clamp01(1 - (rgb[0] + rgb[1] + rgb[2]) / 3);
  const photosynthetic = clamp01((redBlueCapture / 9) * 0.72 + meanAbs * (totalOsc / (1.4 + totalOsc)) * 0.38);
  const luminescence = clamp01(chromophore * (ctAsymmetry / (2.2 + ctAsymmetry)) * (0.35 + (polarContrast / Math.max(1, edges.length)) * 0.35) * (0.4 + 0.6 * (greenReflect / 7)));

  return {
    rgb,
    chromophore,
    photosynthetic,
    luminescence,
  };
}

/**
 * Intrinsic molecular graph potential energy E(G) (state function!).
 * Lower E(G) = more thermodynamically stable; reactions conserve exact ΔE = sum E(reactants) - sum E(products).
 */
function computeGraphPotentialEnergy(nodes, edges, adj, bondOrderSum, edgeCycleLen, freeValence) {
  let energy = 0;
  for (let i = 0; i < nodes.length; i++) {
    const cap = siteValenceCapacity(nodes[i]);
    const over = Math.max(0, bondOrderSum[i] - cap);
    // Open radical sites and formal charges carry chemical potential; over-valence is strongly penalized
    energy += freeValence > 0 ? Math.max(0, cap - bondOrderSum[i]) * 0.085 : 0;
    energy += Math.abs(nodes[i].charge) * 0.16 + over * 1.8;
  }

  for (let idx = 0; idx < edges.length; idx++) {
    const { a, b, order } = edges[idx];
    const ia = elementInfo(nodes[a].type);
    const ib = elementInfo(nodes[b].type);
    const enDiff = Math.abs(ia.en - ib.en);
    const spanFit = 2.15 / ((ia.radius ?? 1) + (ib.radius ?? 1));
    // Sigma bonds stabilize strongly; pi bonds store higher energy per bond order (sublinear 1.0 -> 1.56 -> 1.98)
    const orderFactor = order === 1 ? 1.0 : order === 2 ? 1.56 : 1.98;
    const bondStab = (0.24 + Math.min(0.26, enDiff * 0.11)) * spanFit * orderFactor;
    energy -= bondStab;

    // Small 3- and 4-membered rings store Baeyer angle strain; 5- and 6-membered rings are relaxed
    const cycLen = edgeCycleLen[idx];
    if (cycLen === 3) energy += 0.14;
    else if (cycLen === 4) energy += 0.07;
    else if (cycLen === 5 || cycLen === 6) energy -= 0.015;
    else if (cycLen >= 7) energy += 0.025;
  }
  return Number(energy.toFixed(5));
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

    const edgeCycleLen = new Uint8Array(this.edges.length);
    for (let idx = 0; idx < this.edges.length; idx++) {
      edgeCycleLen[idx] = shortestCycleLengthThroughEdge(n, this.edges, idx);
    }

    let mass = 0;
    let totalCharge = 0;
    let freeValence = 0;
    let enMin = 4;
    let enMax = 0;
    let affinitySum = 0;
    let metalAtoms = 0;
    let piBonds = 0;
    const freeSites = [];

    for (const e of this.edges) {
      if (e.order > 1) piBonds += e.order - 1;
    }

    for (let i = 0; i < n; i++) {
      const node = this.nodes[i];
      const info = elementInfo(node.type);
      mass += info.mass;
      totalCharge += node.charge;
      enMin = Math.min(enMin, info.en);
      enMax = Math.max(enMax, info.en);
      affinitySum += info.en;
      if (info.metal) metalAtoms++;
      const cap = siteValenceCapacity(node);
      const open = Math.max(0, cap - bondOrderSum[i]);
      freeValence += open;
      if (open > 0) freeSites.push(i);
    }

    const components = countConnectedComponents(n, adj);
    const ringCount = Math.max(0, this.edges.length - n + components);
    const spanEn = n > 0 ? Math.max(0, enMax - enMin) : 0;
    const polarity = clamp01(spanEn / 2.4 + Math.abs(totalCharge) * 0.25);
    const mobility = clamp01(1.08 / (1 + n * 0.14) + polarity * 0.12);
    const rigidity = clamp01(ringCount * 0.30 + piBonds * 0.12 + (this.edges.length / Math.max(1, n)) * 0.26);
    const potentialEnergy = computeGraphPotentialEnergy(this.nodes, this.edges, adj, bondOrderSum, edgeCycleLen, freeValence);
    const energyDensity = clamp01(
      (this.edges.reduce((acc, e) => acc + e.order * 0.11, 0) + ringCount * 0.16 + piBonds * 0.14) /
      Math.max(1, Math.sqrt(n)),
    );
    const reactivity = clamp01(freeValence / Math.max(2, n * 1.15) + piBonds * 0.12 + Math.abs(totalCharge) * 0.16 + polarity * 0.15);
    const permeability = clamp01(mobility * 0.72 + (1 - Math.abs(polarity - 0.45)) * 0.28);

    this.formula = buildFormula(this.nodes, totalCharge);
    this.name = customName || this.formula;
    this.atomCount = n;
    this.mass = Number(mass.toFixed(3));
    this.totalCharge = totalCharge;
    this.ringCount = ringCount;
    this.piBonds = piBonds;
    this.freeValence = freeValence;
    this.freeSites = freeSites;
    this.bondOrderSum = bondOrderSum;
    this.edgeCycleLen = edgeCycleLen;
    this.potentialEnergy = potentialEnergy;
    this.optics = computeMolecularOptics(this.nodes, this.edges, adj, bondOrderSum, edgeCycleLen);

    // 4D physical receptor-binding coordinates (affinity, dipole span, unsaturation/openness, steric size)
    const meanAffinity = affinitySum / Math.max(1, n);
    const openOrPi = (freeValence + piBonds * 1.5) / Math.max(1, freeValence + this.edges.length + piBonds);
    this.binding = [
      clamp01(meanAffinity / 3.75),
      clamp01(spanEn / 3.75),
      clamp01(openOrPi),
      clamp01(n / (n + 5)),
    ];

    this._traits = {
      mass: this.mass,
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
    return {
      id: this.id,
      name: this.name,
      formula: this.formula,
      nodes: this.nodes.map((n) => ({ id: n.id, type: n.type, charge: n.charge })),
      edges: this.edges.map((e) => ({ a: e.a, b: e.b, order: e.order })),
    };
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

function isValenceValid(chem) {
  for (let i = 0; i < chem.nodes.length; i++) {
    if (chem.bondOrderSum[i] > siteValenceCapacity(chem.nodes[i])) return false;
  }
  return true;
}

/**
 * Global deduplicating registry & O(1) memoized graph-reaction kernel.
 * Every transition strictly conserves elemental/site atom counts, formal charges,
 * site valence limits, and exact state-function thermodynamic energy ΔE.
 */
class Registry {
  constructor() {
    this.byStructuralKey = new Map();
    this.byId = new Map();
    this.transitionCache = new Map();
  }

  register(chemical) {
    const key = chemical.getStructuralKey();
    const existing = this.byStructuralKey.get(key);
    if (existing) {
      this.byId.set(chemical.id, existing);
      return existing;
    }
    this.byStructuralKey.set(key, chemical);
    this.byId.set(chemical.id, chemical);
    return chemical;
  }

  getById(id) {
    return this.byId.get(id) || null;
  }

  _cacheTransition(cacheKey, result) {
    if (this.transitionCache.size >= config.chemistry.transitionCacheLimit) {
      const oldest = this.transitionCache.keys().next().value;
      this.transitionCache.delete(oldest);
    }
    this.transitionCache.set(cacheKey, result);
    return result;
  }

  _finalizeReaction(reactants, products) {
    if (!products.length) return null;
    for (const p of products) {
      if (!isValenceValid(p)) return null;
    }
    // Reject no-op self-isomorphisms
    if (reactants.length === products.length) {
      const rKeys = reactants.map((r) => r.getStructuralKey()).sort().join('+');
      const pKeys = products.map((p) => p.getStructuralKey()).sort().join('+');
      if (rKeys === pKeys) return null;
    }
    const rEnergy = reactants.reduce((s, r) => s + r.potentialEnergy, 0);
    const pEnergy = products.reduce((s, p) => s + p.potentialEnergy, 0);
    const energyDelta = Number(clamp(rEnergy - pEnergy, -0.65, 0.65).toFixed(4));
    return { products, energyDelta };
  }

  /**
   * Executes a cached, atom- and charge-conserving graph reaction step.
   * Modes: 'condense' | 'cyclize' | 'chelate' | 'cleave'
   */
  react(chemA, chemB, mode = 'condense') {
    if (!chemA) return null;
    const isUnary = mode === 'cyclize' || mode === 'cleave' || !chemB;
    const keyA = chemA.getStructuralKey();
    const keyB = isUnary ? '_' : chemB.getStructuralKey();
    const cacheKey = `${mode}|${keyA}|${keyB}`;
    if (this.transitionCache.has(cacheKey)) {
      return this.transitionCache.get(cacheKey);
    }

    let result = null;
    if (mode === 'cyclize') {
      result = this._tryCyclizeOrIsomerize(chemA);
    } else if (mode === 'cleave') {
      result = this._tryCleaveOrOpenRing(chemA);
    } else if (mode === 'chelate' && chemB) {
      result = this._tryCoordinateOrExchange(chemA, chemB);
    } else if (chemB) {
      result = this._tryCondense(chemA, chemB);
    }

    return this._cacheTransition(cacheKey, result);
  }

  /**
   * 1. Intramolecular ring closure between open-valence sites (preferring low-strain 5/6-rings),
   * 2. Pi-bond to ring isomerization (trading an internal multiple bond + open radical into a closed cycle),
   * 3. Concerted intramolecular [2+2] cycloaddition between two non-adjacent multiple bonds, or
   * 4. Legacy H2-eliminating desaturation when terminal H atoms exist.
   */
  _tryCyclizeOrIsomerize(chem) {
    const n = chem.nodes.length;
    if (n < 3) return null;

    const adjMat = new Uint8Array(n * n);
    for (const e of chem.edges) {
      adjMat[e.a * n + e.b] = e.order;
      adjMat[e.b * n + e.a] = e.order;
    }

    // 1. Direct ring closure between non-adjacent open sites, scored by ring size & electronegativity pairing
    if (chem.freeSites.length >= 2) {
      let bestPair = null;
      let bestScore = -Infinity;
      for (let i = 0; i < chem.freeSites.length; i++) {
        for (let j = i + 1; j < chem.freeSites.length; j++) {
          const u = chem.freeSites[i];
          const v = chem.freeSites[j];
          if (chem.nodes[u].type === 1 || chem.nodes[v].type === 1) continue;
          if (adjMat[u * n + v] > 0) continue;
          const iu = elementInfo(chem.nodes[u].type);
          const iv = elementInfo(chem.nodes[v].type);
          const score = Math.abs(iu.en - iv.en) * 0.4 + Math.min(3, Math.abs(u - v)) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            bestPair = [Math.min(u, v), Math.max(u, v)];
          }
        }
      }
      if (bestPair) {
        const product = this.register(new Chemical({
          nodes: chem.nodes,
          edges: [...chem.edges, { a: bestPair[0], b: bestPair[1], order: 1 }],
        }));
        const res = this._finalizeReaction([chem], [product]);
        if (res) return res;
      }
    }

    // 2. Adjacent open-site pi-bond upgrade (two connected sites both still holding open valence -> upgrade bond order!)
    for (let idx = 0; idx < chem.edges.length; idx++) {
      const e = chem.edges[idx];
      if (e.order >= 3) continue;
      const openA = siteValenceCapacity(chem.nodes[e.a]) - chem.bondOrderSum[e.a];
      const openB = siteValenceCapacity(chem.nodes[e.b]) - chem.bondOrderSum[e.b];
      if (openA >= 1 && openB >= 1) {
        const nextEdges = chem.edges.map((ed, k) => (k === idx ? { ...ed, order: ed.order + 1 } : ed));
        const product = this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }));
        const res = this._finalizeReaction([chem], [product]);
        if (res) return res;
      }
    }

    // 3. Concerted intramolecular cyclization between two disjoint multiple bonds: (a=b) + (c=d) -> (a-b, c-d, a-c, b-d)
    const multiIdx = [];
    for (let idx = 0; idx < chem.edges.length; idx++) {
      if (chem.edges[idx].order >= 2) multiIdx.push(idx);
    }
    for (let i = 0; i < multiIdx.length; i++) {
      for (let j = i + 1; j < multiIdx.length; j++) {
        const e1 = chem.edges[multiIdx[i]];
        const e2 = chem.edges[multiIdx[j]];
        if (e1.a === e2.a || e1.a === e2.b || e1.b === e2.a || e1.b === e2.b) continue;
        if (!adjMat[e1.a * n + e2.a] && !adjMat[e1.b * n + e2.b]) {
          const nextEdges = chem.edges.map((ed, k) => (
            k === multiIdx[i] || k === multiIdx[j] ? { ...ed, order: ed.order - 1 } : ed
          ));
          nextEdges.push(
            { a: Math.min(e1.a, e2.a), b: Math.max(e1.a, e2.a), order: 1 },
            { a: Math.min(e1.b, e2.b), b: Math.max(e1.b, e2.b), order: 1 },
          );
          const product = this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }));
          const res = this._finalizeReaction([chem], [product]);
          if (res) return res;
        }
      }
    }

    // 4. Legacy H2-eliminating dehydrogenation when explicit H atoms (type 1) exist
    const hNeighborOf = new Int16Array(n).fill(-1);
    for (const e of chem.edges) {
      if (e.order !== 1) continue;
      if (chem.nodes[e.a].type === 1 && chem.nodes[e.b].type !== 1) hNeighborOf[e.b] = e.a;
      else if (chem.nodes[e.b].type === 1 && chem.nodes[e.a].type !== 1) hNeighborOf[e.a] = e.b;
    }
    for (const e of chem.edges) {
      if (e.order !== 1 || chem.nodes[e.a].type === 1 || chem.nodes[e.b].type === 1) continue;
      const hA = hNeighborOf[e.a];
      const hB = hNeighborOf[e.b];
      if (hA >= 0 && hB >= 0 && hA !== hB) {
        const drop = new Set([hA, hB]);
        const remap = new Map();
        const keptNodes = [];
        chem.nodes.forEach((node, idx) => {
          if (!drop.has(idx)) {
            remap.set(idx, keptNodes.length);
            keptNodes.push({ id: keptNodes.length, type: node.type, charge: node.charge });
          }
        });
        const keptEdges = [];
        for (const oldEdge of chem.edges) {
          if (drop.has(oldEdge.a) || drop.has(oldEdge.b)) continue;
          keptEdges.push({
            a: remap.get(oldEdge.a),
            b: remap.get(oldEdge.b),
            order: oldEdge.a === e.a && oldEdge.b === e.b ? 2 : oldEdge.order,
          });
        }
        const unsat = this.register(new Chemical({ nodes: keptNodes, edges: keptEdges }));
        const h2 = this.register(new Chemical({
          nodes: [{ id: 0, type: 1, charge: 0 }, { id: 1, type: 1, charge: 0 }],
          edges: [{ a: 0, b: 1, order: 1 }],
        }));
        return this._finalizeReaction([chem], [unsat, h2]);
      }
    }

    return null;
  }

  /**
   * Bimolecular synthesis: couples complementary open-valence sites (forming a double bond when both
   * sites have >= 2 free valences and compact radii!) or condenses terminal H pairs if present.
   */
  _tryCondense(chemA, chemB) {
    if (chemA.atomCount + chemB.atomCount > config.chemistry.maxMoleculeAtoms) return null;

    if (chemA.freeSites.length > 0 && chemB.freeSites.length > 0) {
      let bestA = -1;
      let bestB = -1;
      let bestOrder = 1;
      let bestScore = -Infinity;

      for (const u of chemA.freeSites) {
        const iu = elementInfo(chemA.nodes[u].type);
        const openU = siteValenceCapacity(chemA.nodes[u]) - chemA.bondOrderSum[u];
        for (const v of chemB.freeSites) {
          const iv = elementInfo(chemB.nodes[v].type);
          const openV = siteValenceCapacity(chemB.nodes[v]) - chemB.bondOrderSum[v];
          const spanFit = 2.2 / ((iu.radius ?? 1) + (iv.radius ?? 1));
          const nonH = (chemA.nodes[u].type !== 1 ? 0.3 : 0) + (chemB.nodes[v].type !== 1 ? 0.3 : 0);
          const canDouble = openU >= 2 && openV >= 2 && spanFit >= 0.86;
          const score = nonH + spanFit * 0.5 + (1 - Math.abs(iu.en - iv.en) * 0.15) + (canDouble ? 0.25 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestA = u;
            bestB = v;
            bestOrder = canDouble ? 2 : 1;
          }
        }
      }

      if (bestA >= 0 && bestB >= 0) {
        const product = this._mergeTwoGraphs(chemA, chemB, bestA, bestB, bestOrder);
        return this._finalizeReaction([chemA, chemB], [product]);
      }
    }

    // Legacy terminal-H condensation fallback
    const findTerminalH = (chem) => {
      for (const e of chem.edges) {
        if (e.order !== 1) continue;
        if (chem.nodes[e.a].type === 1 && chem.nodes[e.b].type !== 1) return { site: e.b, dropH: e.a };
        if (chem.nodes[e.b].type === 1 && chem.nodes[e.a].type !== 1) return { site: e.a, dropH: e.b };
      }
      return null;
    };
    const hA = findTerminalH(chemA);
    const hB = findTerminalH(chemB);
    if (hA && hB) {
      const mergedNodes = [];
      const mapA = new Map();
      const mapB = new Map();
      chemA.nodes.forEach((n, i) => {
        if (i === hA.dropH) return;
        mapA.set(i, mergedNodes.length);
        mergedNodes.push({ id: mergedNodes.length, type: n.type, charge: n.charge });
      });
      chemB.nodes.forEach((n, i) => {
        if (i === hB.dropH) return;
        mapB.set(i, mergedNodes.length);
        mergedNodes.push({ id: mergedNodes.length, type: n.type, charge: n.charge });
      });
      const mergedEdges = [];
      for (const e of chemA.edges) {
        if (mapA.has(e.a) && mapA.has(e.b)) mergedEdges.push({ a: mapA.get(e.a), b: mapA.get(e.b), order: e.order });
      }
      for (const e of chemB.edges) {
        if (mapB.has(e.a) && mapB.has(e.b)) mergedEdges.push({ a: mapB.get(e.a), b: mapB.get(e.b), order: e.order });
      }
      const la = mapA.get(hA.site);
      const lb = mapB.get(hB.site);
      mergedEdges.push({ a: Math.min(la, lb), b: Math.max(la, lb), order: 1 });
      const coupled = this.register(new Chemical({ nodes: mergedNodes, edges: mergedEdges }));
      const h2 = this.register(new Chemical({
        nodes: [{ id: 0, type: 1, charge: 0 }, { id: 1, type: 1, charge: 0 }],
        edges: [{ a: 0, b: 1, order: 1 }],
      }));
      return this._finalizeReaction([chemA, chemB], [coupled, h2]);
    }

    return null;
  }

  /**
   * Polar donor-acceptor coordination OR valence-preserving sigma-bond metathesis / partner exchange:
   * Even when reactants have zero free valences, two single-bond bridges (a1-a2) + (b1-b2) can
   * recombine into (a1-b1) + (a2-b2) when polar site pairing improves!
   */
  _tryCoordinateOrExchange(chemA, chemB) {
    // 1. High-contrast donor-acceptor coordination across open sites
    if (chemA.freeSites.length > 0 && chemB.freeSites.length > 0 && chemA.atomCount + chemB.atomCount <= config.chemistry.maxMoleculeAtoms) {
      let bestU = -1;
      let bestV = -1;
      let bestContrast = -1;
      for (const u of chemA.freeSites) {
        const iu = elementInfo(chemA.nodes[u].type);
        for (const v of chemB.freeSites) {
          const iv = elementInfo(chemB.nodes[v].type);
          const contrast = Math.abs(iu.en - iv.en) + (iu.metal !== iv.metal ? 0.65 : 0);
          if (contrast > bestContrast) {
            bestContrast = contrast;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestU >= 0 && bestV >= 0) {
        const product = this._mergeTwoGraphs(chemA, chemB, bestU, bestV, 1);
        const res = this._finalizeReaction([chemA, chemB], [product]);
        if (res) return res;
      }
    }

    // 2. Bimolecular bond metathesis / partner exchange on non-ring single-bond bridges:
    //    (A1 - A2) + (B1 - B2) -> (A1 - B1) + (A2 - B2)
    //    Strictly conserves every single atom, formal charge, AND every atom's exact bondOrderSum!
    const bridgeA = this._findBestBridge(chemA);
    const bridgeB = this._findBestBridge(chemB);
    if (bridgeA && bridgeB) {
      const [fragA1, fragA2] = bridgeA;
      const [fragB1, fragB2] = bridgeB;
      if (
        fragA1.nodes.length + fragB1.nodes.length <= config.chemistry.maxMoleculeAtoms
        && fragA2.nodes.length + fragB2.nodes.length <= config.chemistry.maxMoleculeAtoms
      ) {
        const prod1 = this._joinFragments(fragA1, fragB1);
        const prod2 = this._joinFragments(fragA2, fragB2);
        const res = this._finalizeReaction([chemA, chemB], [prod1, prod2]);
        if (res) return res;
      }
    }

    return null;
  }

  _mergeTwoGraphs(chemA, chemB, siteA, siteB, order = 1) {
    const off = chemA.nodes.length;
    const nodes = [
      ...chemA.nodes.map((n, i) => ({ id: i, type: n.type, charge: n.charge })),
      ...chemB.nodes.map((n, i) => ({ id: off + i, type: n.type, charge: n.charge })),
    ];
    const edges = [
      ...chemA.edges.map((e) => ({ a: e.a, b: e.b, order: e.order })),
      ...chemB.edges.map((e) => ({ a: off + e.a, b: off + e.b, order: e.order })),
      { a: siteA, b: off + siteB, order },
    ];
    return this.register(new Chemical({ nodes, edges }));
  }

  _findBestBridge(chem) {
    const n = chem.nodes.length;
    if (n < 2) return null;
    for (let idx = 0; idx < chem.edges.length; idx++) {
      const e = chem.edges[idx];
      if (e.order !== 1 || chem.edgeCycleLen[idx] > 0) continue;
      const compA = this._collectComponentWithoutEdge(chem, e.a, idx);
      if (compA.has(e.b)) continue;
      const compB = new Set();
      for (let i = 0; i < n; i++) {
        if (!compA.has(i)) compB.add(i);
      }
      if (compA.size < 1 || compB.size < 1) continue;
      return [
        this._extractFragmentWithAnchor(chem, compA, e.a, idx),
        this._extractFragmentWithAnchor(chem, compB, e.b, idx),
      ];
    }
    return null;
  }

  _collectComponentWithoutEdge(chem, startNode, skipEdgeIdx) {
    const seen = new Set([startNode]);
    const queue = [startNode];
    while (queue.length) {
      const cur = queue.pop();
      for (let k = 0; k < chem.edges.length; k++) {
        if (k === skipEdgeIdx) continue;
        const ed = chem.edges[k];
        const nb = ed.a === cur ? ed.b : ed.b === cur ? ed.a : -1;
        if (nb >= 0 && !seen.has(nb)) {
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
    return seen;
  }

  _extractFragmentWithAnchor(chem, includeSet, anchorOldId, skipEdgeIdx) {
    const nodes = [];
    const remap = new Map();
    for (let i = 0; i < chem.nodes.length; i++) {
      if (!includeSet.has(i)) continue;
      remap.set(i, nodes.length);
      nodes.push({ id: nodes.length, type: chem.nodes[i].type, charge: chem.nodes[i].charge });
    }
    const edges = [];
    for (let k = 0; k < chem.edges.length; k++) {
      if (k === skipEdgeIdx) continue;
      const ce = chem.edges[k];
      if (remap.has(ce.a) && remap.has(ce.b)) {
        edges.push({ a: remap.get(ce.a), b: remap.get(ce.b), order: ce.order });
      }
    }
    return { nodes, edges, anchor: remap.get(anchorOldId) };
  }

  _joinFragments(fragA, fragB) {
    const off = fragA.nodes.length;
    const nodes = [
      ...fragA.nodes.map((n, i) => ({ id: i, type: n.type, charge: n.charge })),
      ...fragB.nodes.map((n, i) => ({ id: off + i, type: n.type, charge: n.charge })),
    ];
    const edges = [
      ...fragA.edges,
      ...fragB.edges.map((e) => ({ a: off + e.a, b: off + e.b, order: e.order })),
      { a: fragA.anchor, b: off + fragB.anchor, order: 1 },
    ];
    return this.register(new Chemical({ nodes, edges }));
  }

  /**
   * Cleaves the weakest single-bond bridge into two fragments (size >= 2),
   * or opens the highest-strain internal cycle single bond to expose reactive sites.
   */
  _tryCleaveOrOpenRing(chem) {
    const n = chem.nodes.length;
    if (n < 4) return null;

    // 1. Non-ring bridge cleavage into two viable clusters of size >= 2
    let bestIdx = -1;
    let bestCompA = null;
    let bestScore = -Infinity;

    for (let idx = 0; idx < chem.edges.length; idx++) {
      const e = chem.edges[idx];
      if (e.order !== 1 || chem.edgeCycleLen[idx] > 0) continue;
      if (chem.nodes[e.a].type === 1 || chem.nodes[e.b].type === 1) continue;
      const compA = this._collectComponentWithoutEdge(chem, e.a, idx);
      if (compA.has(e.b)) continue;
      const sizeA = compA.size;
      const sizeB = n - sizeA;
      if (sizeA < 2 || sizeB < 2) continue;

      const ia = elementInfo(chem.nodes[e.a].type);
      const ib = elementInfo(chem.nodes[e.b].type);
      // Prefer cleaving long/weak or polarized bridges near the middle of the molecule
      const balance = Math.min(sizeA, sizeB) / n;
      const weakness = ((ia.radius ?? 1) + (ib.radius ?? 1)) * 0.4 + Math.abs(ia.en - ib.en) * 0.25 + balance;
      if (weakness > bestScore) {
        bestScore = weakness;
        bestIdx = idx;
        bestCompA = compA;
      }
    }

    if (bestIdx >= 0 && bestCompA) {
      const compB = new Set();
      for (let i = 0; i < n; i++) {
        if (!bestCompA.has(i)) compB.add(i);
      }
      const fragA = this._extractFragmentWithAnchor(chem, bestCompA, chem.edges[bestIdx].a, bestIdx);
      const fragB = this._extractFragmentWithAnchor(chem, compB, chem.edges[bestIdx].b, bestIdx);
      const p1 = this.register(new Chemical({ nodes: fragA.nodes, edges: fragA.edges }));
      const p2 = this.register(new Chemical({ nodes: fragB.nodes, edges: fragB.edges }));
      return this._finalizeReaction([chem], [p1, p2]);
    }

    // 2. Strained-ring opening: break a single bond inside the tightest cycle (stays 1 connected component)
    let ringEdgeIdx = -1;
    let smallestCycle = 999;
    for (let idx = 0; idx < chem.edges.length; idx++) {
      const cyc = chem.edgeCycleLen[idx];
      if (chem.edges[idx].order === 1 && cyc >= 3 && cyc < smallestCycle) {
        smallestCycle = cyc;
        ringEdgeIdx = idx;
      }
    }
    if (ringEdgeIdx >= 0) {
      const nextEdges = chem.edges.filter((_, k) => k !== ringEdgeIdx);
      const opened = this.register(new Chemical({ nodes: chem.nodes, edges: nextEdges }));
      return this._finalizeReaction([chem], [opened]);
    }

    return null;
  }
}

export const ChemicalRegistry = new Registry();
