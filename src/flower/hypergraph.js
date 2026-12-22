import { config } from '../config.js';

function undirectedEdgeKey(u, v) {
  return u < v ? `${u}:${v}` : `${v}:${u}`;
}

// Vertex IDs are bounded by maxVertices (30,000 < 65,536). Integer half-edge
// keys avoid string allocation on every local mesh edit and adjacency lookup.
function directedEdgeKey(u, v) {
  return u * 65536 + v;
}

/**
 * Closed, outward-oriented triangular 2-manifold Mesh Hypergraph.
 *
 * Invariants maintained across every rewrite:
 * - Single connected surface rooted at vertex 0 (basal tetrahedron [0, 1, 2, 3]).
 * - Every undirected edge is shared by exactly two triangles with opposite half-edge winding.
 * - Euler characteristic V - E + F === 2 (genus-0 closed botanical tissue manifold).
 * - Vertex valence stays bounded within [3, maxVertexDegree].
 */
export class Hypergraph {
  constructor({ maxVertices = config.hypergraph.maxVertices } = {}) {
    this.maxVertices = maxVertices;
    this.maxDegree = config.hypergraph.maxVertexDegree;
    this.faces = []; // Array of [a, b, c] outward-oriented triangles
    this.vertexSet = new Set();
    this.neighborsByVertex = new Map(); // v -> Set<number>
    this.halfEdgeToFace = new Map(); // (u * 65536 + v) -> faceIndex
    this.faceOpp = new Int32Array(64).fill(-1);
    this.maxVertexId = -1;
    this.rootFrameVertexIds = [0, 1, 2, 3];
    this.topologyRevision = 0;
    this._cachedRootDistances = null;
    this._cachedRootDistArray = new Int16Array(0);
    this._cachedRootDistArrayRev = -1;
    this._cachedRootDistRev = -1;
    this._bfsQueue = new Int32Array(64);
    this._cachedEdgePairs = new Int32Array(0);
    this._cachedDegrees = new Uint16Array(0);
    this._cachedAdjOffsets = new Uint32Array(0);
    this._cachedAdjTargets = new Int32Array(0);
    this._cachedAdjCursor = new Uint32Array(0);
    this._cachedEdgeCount = 0;
    this._cachedEdgeTableRev = -1;
    this._cachedEdgeTable = {
      edgePairs: this._cachedEdgePairs,
      edgeCount: 0,
      degrees: this._cachedDegrees,
      adjOffsets: this._cachedAdjOffsets,
      adjTargets: this._cachedAdjTargets,
    };
    this.seedRootTetrahedron();
  }

  seedRootTetrahedron() {
    this.faces = [
      [1, 3, 2], // Apical crown cap (+Y normal)
      [0, 1, 2], // Basal flank 1
      [0, 2, 3], // Basal flank 2
      [0, 3, 1], // Basal flank 3
    ];
    this.maxVertexId = 3;
    this.rootFrameVertexIds = [0, 1, 2, 3];
    this._rebuildIndexes();
    this.topologyRevision++;
  }

  _ensureFaceOppCapacity(neededSlots) {
    if (this.faceOpp.length >= neededSlots) return;
    let cap = Math.max(64, this.faceOpp.length);
    while (cap < neededSlots) cap *= 2;
    const grown = new Int32Array(cap).fill(-1);
    grown.set(this.faceOpp);
    this.faceOpp = grown;
  }

  _linkFaceHalfEdge(fIdx, k, u, v) {
    const oppIdx = this.halfEdgeToFace.get(directedEdgeKey(v, u));
    const slot = fIdx * 3 + k;
    if (oppIdx !== undefined) {
      this.faceOpp[slot] = oppIdx;
      const f2 = this.faces[oppIdx];
      const oppK = (f2[0] === v && f2[1] === u) ? 0 : (f2[1] === v && f2[2] === u) ? 1 : 2;
      this.faceOpp[oppIdx * 3 + oppK] = fIdx;
    } else {
      this.faceOpp[slot] = -1;
    }
  }

  _attachFace(fIdx) {
    const f = this.faces[fIdx];
    const a = f[0];
    const b = f[1];
    const c = f[2];
    this._ensureVertex(a);
    this._ensureVertex(b);
    this._ensureVertex(c);
    this.neighborsByVertex.get(a).add(b).add(c);
    this.neighborsByVertex.get(b).add(c).add(a);
    this.neighborsByVertex.get(c).add(a).add(b);
    this.halfEdgeToFace.set(directedEdgeKey(a, b), fIdx);
    this.halfEdgeToFace.set(directedEdgeKey(b, c), fIdx);
    this.halfEdgeToFace.set(directedEdgeKey(c, a), fIdx);
    this._ensureFaceOppCapacity((fIdx + 1) * 3);
    this._linkFaceHalfEdge(fIdx, 0, a, b);
    this._linkFaceHalfEdge(fIdx, 1, b, c);
    this._linkFaceHalfEdge(fIdx, 2, c, a);
  }

  _detachFace(fIdx) {
    const f = this.faces[fIdx];
    const a = f[0];
    const b = f[1];
    const c = f[2];
    const base = fIdx * 3;
    if (base + 2 < this.faceOpp.length) {
      for (let k = 0; k < 3; k++) {
        const opp = this.faceOpp[base + k];
        if (opp >= 0) {
          const ob = opp * 3;
          if (this.faceOpp[ob] === fIdx) this.faceOpp[ob] = -1;
          else if (this.faceOpp[ob + 1] === fIdx) this.faceOpp[ob + 1] = -1;
          else if (this.faceOpp[ob + 2] === fIdx) this.faceOpp[ob + 2] = -1;
          this.faceOpp[base + k] = -1;
        }
      }
    }
    this.halfEdgeToFace.delete(directedEdgeKey(a, b));
    this.halfEdgeToFace.delete(directedEdgeKey(b, c));
    this.halfEdgeToFace.delete(directedEdgeKey(c, a));
    if (!this.halfEdgeToFace.has(directedEdgeKey(b, a))) {
      this.neighborsByVertex.get(a)?.delete(b);
      this.neighborsByVertex.get(b)?.delete(a);
    }
    if (!this.halfEdgeToFace.has(directedEdgeKey(c, b))) {
      this.neighborsByVertex.get(b)?.delete(c);
      this.neighborsByVertex.get(c)?.delete(b);
    }
    if (!this.halfEdgeToFace.has(directedEdgeKey(a, c))) {
      this.neighborsByVertex.get(c)?.delete(a);
      this.neighborsByVertex.get(a)?.delete(c);
    }
  }

  _rebuildIndexes() {
    this.vertexSet.clear();
    this.neighborsByVertex.clear();
    this.halfEdgeToFace.clear();
    this._ensureFaceOppCapacity(this.faces.length * 3 + 3);
    this.faceOpp.fill(-1, 0, this.faces.length * 3);

    for (let fIdx = 0; fIdx < this.faces.length; fIdx++) {
      this._attachFace(fIdx);
    }
  }

  _ensureVertex(v) {
    if (!this.vertexSet.has(v)) {
      this.vertexSet.add(v);
      this.neighborsByVertex.set(v, new Set());
      if (v > this.maxVertexId) this.maxVertexId = v;
    }
  }

  get vertexCount() {
    return this.vertexSet.size;
  }

  get faceCount() {
    return this.faces.length;
  }

  degree(v) {
    return this.neighborsByVertex.get(v)?.size || 0;
  }

  getNeighbors(v) {
    const set = this.neighborsByVertex.get(v);
    return set ? [...set] : [];
  }

  hasEdge(u, v) {
    return this.neighborsByVertex.get(u)?.has(v) || false;
  }

  getIncidentFaceIndices(v) {
    const nbrs = this.neighborsByVertex.get(v);
    if (!nbrs || nbrs.size === 0) return [];
    const out = [];
    for (const nb of nbrs) {
      const fIdx = this.halfEdgeToFace.get(directedEdgeKey(v, nb));
      if (fIdx !== undefined) out.push(fIdx);
    }
    out.sort((a, b) => a - b);
    return out;
  }

  /**
   * Walks the half-edge fan around vertex `v` in true cyclic angular order
   * such that consecutive pairs [v, ring[m], ring[(m+1)%d]] form outward triangles.
   */
  getOrderedRing(v) {
    const nbrs = this.neighborsByVertex.get(v);
    if (!nbrs || nbrs.size === 0) return [];
    let start = Infinity;
    for (const nb of nbrs) if (nb < start) start = nb;
    const d = nbrs.size;
    const ring = [];
    let cur = start;
    for (let step = 0; step < d; step++) {
      ring.push(cur);
      const fIdx = this.halfEdgeToFace.get(directedEdgeKey(v, cur));
      if (fIdx === undefined) break;
      const f = this.faces[fIdx];
      const next = f[0] === v ? f[2] : f[1] === v ? f[0] : f[1];
      if (next === start) break;
      cur = next;
    }
    return ring.length === d ? ring : [...nbrs];
  }

  /**
   * Executes a manifold-preserving vertex-local rewrite around `vertexId`.
   * Complete local genus-0 move basis:
   * - 'vertex-split': 1 -> 2 oriented cell cytokinesis across cyclic 1-ring (ΔV = +1)
   * - 'edge-flip':    2 -> 2 T1 neighbor intercalation / shear relaxation (ΔV = 0)
   * - 'collapse':     2 -> 1 link-safe apoptotic resorption into neighbor (ΔV = -1)
   * Plus composite/subdivision modes ('tip-extrude', 'ridge-split', 'petal-fan').
   */
  applyRewrite(vertexId, family = 'tip-extrude', selectorBias = 0.5) {
    if (!this.vertexSet.has(vertexId)) return { applied: false, newVertices: [], parentPairs: [] };
    const bias = Math.max(0, Math.min(0.999999, Number(selectorBias) || 0));

    if (family === 'edge-flip') {
      return this.applyEdgeFlip(vertexId, bias);
    }
    if (family === 'collapse') {
      return this.applyEdgeCollapse(vertexId, bias);
    }

    if (this.vertexCount >= this.maxVertices) return { applied: false, newVertices: [], parentPairs: [] };

    if (family === 'vertex-split') {
      const splitRes = this.applyVertexSplit(vertexId, bias);
      if (splitRes.applied) return splitRes;
    }

    if (family === 'petal-fan') {
      const petalRes = this._applyPetalFan(vertexId, bias);
      if (petalRes.applied) return petalRes;
    }

    if (family === 'ridge-split' || this.degree(vertexId) >= this.maxDegree - 1) {
      const splitRes = this._applyRidgeSplit(vertexId, bias);
      if (splitRes.applied) return splitRes;
    }

    const extrudeRes = this._applyTipExtrude(vertexId, bias);
    if (extrudeRes.applied) return extrudeRes;

    // Fallback to vertex-split or ridge-split when tip faces are degree-saturated
    const vSplit = this.applyVertexSplit(vertexId, bias);
    if (vSplit.applied) return vSplit;
    return this._applyRidgeSplit(vertexId, bias);
  }

  /**
   * True 1 -> 2 vertex-local cytokinesis (ΔV = +1, ΔE = +3, ΔF = +2):
   * Splits `vertexId` along an oriented cleavage plane (ring[i], ring[j]) across its
   * cyclic 1-ring into two adjacent daughter cells sharing edge (vertexId, w),
   * naturally keeping vertex degrees balanced around 5-6 without multi-cell polling.
   */
  applyVertexSplit(vertexId, selectorBias = 0.5) {
    if (vertexId === 0 || this.vertexCount + 1 > this.maxVertices) {
      return { applied: false, newVertices: [], parentPairs: [] };
    }
    const ring = this.getOrderedRing(vertexId);
    const d = ring.length;
    if (d < 5) {
      return this._applyTipExtrude(vertexId, selectorBias);
    }

    const span = d >> 1; // >= 2, partitions ring into balanced halves
    if (span + 2 > this.maxDegree || (d - span) + 2 > this.maxDegree) {
      return { applied: false, newVertices: [], parentPairs: [] };
    }

    const axes = [];
    for (let i = 0; i < d; i++) {
      const j = (i + span) % d;
      const ri = ring[i];
      const rj = ring[j];
      if (this.degree(ri) >= this.maxDegree || this.degree(rj) >= this.maxDegree) continue;
      axes.push({ i, j, ri, rj });
    }
    if (!axes.length) return { applied: false, newVertices: [], parentPairs: [] };

    const pick = axes[Math.min(axes.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * axes.length))];
    const { i, j, ri, rj } = pick;

    // Collect the d ordered face indices [vertexId, ring[m], ring[(m+1)%d]]
    const ringFaces = new Array(d);
    for (let m = 0; m < d; m++) {
      const fIdx = this.halfEdgeToFace.get(directedEdgeKey(vertexId, ring[m]));
      if (fIdx === undefined) return { applied: false, newVertices: [], parentPairs: [] };
      ringFaces[m] = fIdx;
    }

    const w = ++this.maxVertexId;
    for (let m = 0; m < d; m++) {
      this._detachFace(ringFaces[m]);
    }

    // Arc from i -> j-1 stays on vertexId; complementary arc from j -> i-1 moves to w
    for (let step = 0; step < d; step++) {
      const m = (i + step) % d;
      const fIdx = ringFaces[m];
      const a = ring[m];
      const b = ring[(m + 1) % d];
      this.faces[fIdx] = step < span ? [vertexId, a, b] : [w, a, b];
    }

    const fNew1 = this.faces.length;
    this.faces.push([vertexId, rj, w], [w, ri, vertexId]);

    for (let m = 0; m < d; m++) {
      this._attachFace(ringFaces[m]);
    }
    this._attachFace(fNew1);
    this._attachFace(fNew1 + 1);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'vertex-split',
      newVertices: [w],
      splitAxis: [vertexId, ri, rj],
    };
  }

  /**
   * Genome-driven 2 -> 2 T1 edge flip (ΔV = 0, ΔE = 0, ΔF = 0):
   * Exchanges neighbors across an incident edge (vertexId, b) -> (c, d) for
   * convergent extension and anisotropic shear relaxation without cell division.
   */
  applyEdgeFlip(vertexId, selectorBias = 0.5) {
    if (vertexId === 0 || this.degree(vertexId) < 4) {
      return { applied: false, newVertices: [] };
    }
    const ring = this.getOrderedRing(vertexId);
    const candidates = [];
    for (let k = 0; k < ring.length; k++) {
      const b = ring[k];
      if (b === 0 || this.degree(b) < 4) continue;
      const f1Idx = this.halfEdgeToFace.get(directedEdgeKey(vertexId, b));
      const f2Idx = this.halfEdgeToFace.get(directedEdgeKey(b, vertexId));
      if (f1Idx === undefined || f2Idx === undefined || f1Idx === f2Idx) continue;
      const f1 = this.faces[f1Idx];
      const f2 = this.faces[f2Idx];
      const c = f1[0] !== vertexId && f1[0] !== b ? f1[0] : f1[1] !== vertexId && f1[1] !== b ? f1[1] : f1[2];
      const d = f2[0] !== vertexId && f2[0] !== b ? f2[0] : f2[1] !== vertexId && f2[1] !== b ? f2[1] : f2[2];
      if (c === undefined || d === undefined || c === d) continue;
      if (this.hasEdge(c, d)) continue;
      if (this.degree(c) >= this.maxDegree || this.degree(d) >= this.maxDegree) continue;
      candidates.push({ b, c, d, f1Idx, f2Idx });
    }
    if (!candidates.length) return { applied: false, newVertices: [] };

    const pick = candidates[Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length))];
    const { b, c, d, f1Idx, f2Idx } = pick;
    this._detachFace(f1Idx);
    this._detachFace(f2Idx);
    this.faces[f1Idx] = [c, vertexId, d];
    this.faces[f2Idx] = [d, b, c];
    this._attachFace(f1Idx);
    this._attachFace(f2Idx);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'edge-flip',
      newVertices: [],
      flippedEdge: [c, d],
    };
  }

  /**
   * Link-condition-verified 2 -> 1 apoptotic edge collapse (ΔV = -1, ΔE = -3, ΔF = -2):
   * Resorbs non-root vertex `vertexId` (> 3) into an adjacent cell `u` when and only when
   * |N(v) ∩ N(u)| === 2 and all resulting degrees stay within [3, maxDegree].
   */
  applyEdgeCollapse(vertexId, selectorBias = 0.5) {
    if (vertexId <= 3 || this.vertexCount <= 5) {
      return { applied: false, newVertices: [] };
    }
    const nbrsV = this.neighborsByVertex.get(vertexId);
    if (!nbrsV || nbrsV.size < 3) return { applied: false, newVertices: [] };

    const ring = this.getOrderedRing(vertexId);
    const candidates = [];
    for (let k = 0; k < ring.length; k++) {
      const u = ring[k];
      if (u === 0) continue;
      const f1Idx = this.halfEdgeToFace.get(directedEdgeKey(vertexId, u));
      const f2Idx = this.halfEdgeToFace.get(directedEdgeKey(u, vertexId));
      if (f1Idx === undefined || f2Idx === undefined || f1Idx === f2Idx) continue;
      const f1 = this.faces[f1Idx];
      const f2 = this.faces[f2Idx];
      const c = f1[0] !== vertexId && f1[0] !== u ? f1[0] : f1[1] !== vertexId && f1[1] !== u ? f1[1] : f1[2];
      const d = f2[0] !== vertexId && f2[0] !== u ? f2[0] : f2[1] !== vertexId && f2[1] !== u ? f2[1] : f2[2];
      if (c === undefined || d === undefined || c === d) continue;
      if (this.degree(c) - 1 < 3 || this.degree(d) - 1 < 3) continue;
      if (this.degree(u) + nbrsV.size - 4 > this.maxDegree) continue;

      // Strict PL-manifold link condition: common neighbors of (v, u) must be {c, d} only!
      const nbrsU = this.neighborsByVertex.get(u);
      if (!nbrsU) continue;
      let shared = 0;
      for (const x of nbrsV) {
        if (nbrsU.has(x)) shared++;
      }
      if (shared !== 2) continue;
      candidates.push({ u, f1Idx, f2Idx });
    }
    if (!candidates.length) return { applied: false, newVertices: [] };

    const pick = candidates[Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length))];
    const { u, f1Idx, f2Idx } = pick;

    const incident = this.getIncidentFaceIndices(vertexId);
    for (const idx of incident) {
      this._detachFace(idx);
    }
    for (const idx of incident) {
      if (idx === f1Idx || idx === f2Idx) continue;
      const f = this.faces[idx];
      this.faces[idx] = [
        f[0] === vertexId ? u : f[0],
        f[1] === vertexId ? u : f[1],
        f[2] === vertexId ? u : f[2],
      ];
      this._attachFace(idx);
    }

    const hi = Math.max(f1Idx, f2Idx);
    const lo = Math.min(f1Idx, f2Idx);
    for (const delIdx of [hi, lo]) {
      const lastIdx = this.faces.length - 1;
      if (delIdx !== lastIdx) {
        this._detachFace(lastIdx);
        this.faces[delIdx] = this.faces[lastIdx];
        this._attachFace(delIdx);
      }
      this.faces.pop();
    }

    this.vertexSet.delete(vertexId);
    this.neighborsByVertex.delete(vertexId);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'collapse',
      newVertices: [],
      removedVertex: vertexId,
      mergedInto: u,
    };
  }

  // Replace one oriented face with its daughter face and three triangulated
  // side strips. The perimeter half-edges stay fixed (ΔV=3, ΔE=9, ΔF=6).
  extendPatch(vertexId, score) {
    if (this.vertexCount + 3 > this.maxVertices) return null;
    let selected = -1;
    let best = -Infinity;
    for (const index of this.getIncidentFaceIndices(vertexId)) {
      const face = this.faces[index];
      if (face.some(v => this.degree(v) + 2 > this.maxDegree)) continue;
      const weight = face.reduce((sum,v) => sum + score(v), 0);
      if (weight > best) { best = weight; selected = index; }
    }
    if (selected < 0) return null;
    const sources = this.faces[selected];
    const newVertices = sources.map(() => ++this.maxVertexId);
    this._detachFace(selected);
    this.faces[selected] = newVertices;
    const baseIdx = this.faces.length;
    for (let i=0; i<3; i++) {
      const j = (i+1)%3;
      this.faces.push([sources[i],sources[j],newVertices[j]], [sources[i],newVertices[j],newVertices[i]]);
    }
    this._attachFace(selected);
    for (let k = baseIdx; k < this.faces.length; k++) {
      this._attachFace(k);
    }
    this.topologyRevision++;
    return { applied: true, sources, newVertices };
  }

  _applyTipExtrude(vertexId, selectorBias) {
    if (this.vertexCount + 1 > this.maxVertices) return { applied: false, newVertices: [], parentPairs: [] };
    const candidates = [];
    const incident = this.getIncidentFaceIndices(vertexId);
    for (let k = 0; k < incident.length; k++) {
      const i = incident[k];
      const f = this.faces[i];
      // Avoid subdividing root-anchor triangles directly touching fixed root 0 when upper faces exist
      const touchesRoot = f[0] === 0 || f[1] === 0 || f[2] === 0;
      if (
        this.degree(f[0]) >= this.maxDegree
        || this.degree(f[1]) >= this.maxDegree
        || this.degree(f[2]) >= this.maxDegree
      ) {
        continue;
      }
      const valenceSum = this.degree(f[0]) + this.degree(f[1]) + this.degree(f[2]);
      candidates.push({ idx: i, score: (touchesRoot ? -5 : 5) - valenceSum * 0.3 });
    }

    if (!candidates.length) return { applied: false, newVertices: [], parentPairs: [] };
    candidates.sort((x, y) => y.score - x.score);
    const pickIdx = Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length));
    const targetIdx = candidates[pickIdx].idx;
    const [a, b, c] = this.faces[targetIdx];
    const w = ++this.maxVertexId;

    // Replace [a, b, c] with [a, b, w], [b, c, w], [c, a, w]
    this._detachFace(targetIdx);
    this.faces[targetIdx] = [a, b, w];
    const f2Idx = this.faces.length;
    this.faces.push([b, c, w], [c, a, w]);
    this._attachFace(targetIdx);
    this._attachFace(f2Idx);
    this._attachFace(f2Idx + 1);
    this._regularizeAround(w);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'tip-extrude',
      newVertices: [w],
      anchorTriangles: [[a, b, c]],
    };
  }

  _applyRidgeSplit(vertexId, selectorBias) {
    if (this.vertexCount + 1 > this.maxVertices) return { applied: false, newVertices: [], parentPairs: [] };
    const nbrSet = this.neighborsByVertex.get(vertexId);
    if (!nbrSet || nbrSet.size === 0) return { applied: false, newVertices: [], parentPairs: [] };
    const candidates = [];

    for (const nb of nbrSet) {
      if (vertexId === 0 && nb === 0) continue;
      const f1Idx = this.halfEdgeToFace.get(directedEdgeKey(vertexId, nb));
      const f2Idx = this.halfEdgeToFace.get(directedEdgeKey(nb, vertexId));
      if (f1Idx === undefined || f2Idx === undefined || f1Idx === f2Idx) continue;
      const f1 = this.faces[f1Idx];
      const f2 = this.faces[f2Idx];
      const c = f1[0] !== vertexId && f1[0] !== nb ? f1[0] : f1[1] !== vertexId && f1[1] !== nb ? f1[1] : f1[2];
      const d = f2[0] !== vertexId && f2[0] !== nb ? f2[0] : f2[1] !== vertexId && f2[1] !== nb ? f2[1] : f2[2];
      if (c === undefined || d === undefined || c === d) continue;
      if (this.degree(c) >= this.maxDegree || this.degree(d) >= this.maxDegree) continue;

      const touchesRoot = vertexId === 0 || nb === 0;
      const score = (touchesRoot ? -4 : 4) + (this.degree(vertexId) + this.degree(nb)) * 0.4 - (this.degree(c) + this.degree(d)) * 0.25;
      candidates.push({ a: vertexId, b: nb, c, d, f1Idx, f2Idx, score });
    }

    if (!candidates.length) return { applied: false, newVertices: [], parentPairs: [] };
    candidates.sort((x, y) => y.score - x.score);
    const pickIdx = Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length));
    const { a, b, c, d, f1Idx, f2Idx } = candidates[pickIdx];
    const w = ++this.maxVertexId;

    // f1 had half-edge a -> b (so oriented [a, b, c]); f2 had half-edge b -> a (so oriented [b, a, d])
    this._detachFace(f1Idx);
    this._detachFace(f2Idx);
    this.faces[f1Idx] = [a, w, c];
    this.faces[f2Idx] = [b, w, d];
    const f3Idx = this.faces.length;
    this.faces.push([w, b, c], [w, a, d]);
    this._attachFace(f1Idx);
    this._attachFace(f2Idx);
    this._attachFace(f3Idx);
    this._attachFace(f3Idx + 1);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'ridge-split',
      newVertices: [w],
      anchorEdges: [[a, b, c, d]],
    };
  }

  /**
   * Flared corolla fan: splits up to 2 non-overlapping faces around a crown vertex in one bloom pulse,
   * creating symmetric multi-petal star whorls without violating degree caps.
   */
  _applyPetalFan(vertexId, selectorBias) {
    if (vertexId === 0 || this.vertexCount + 1 > this.maxVertices) {
      return { applied: false, newVertices: [], parentPairs: [] };
    }

    const first = this._applyTipExtrude(vertexId, selectorBias);
    if (!first.applied) return first;

    if (this.vertexCount + 1 <= this.maxVertices && this.degree(vertexId) < this.maxDegree - 1) {
      const second = this._applyRidgeSplit(vertexId, 1 - selectorBias);
      if (second.applied) {
        return {
          applied: true,
          family: 'petal-fan',
          newVertices: [...first.newVertices, ...second.newVertices],
          anchorTriangles: first.anchorTriangles || [],
          anchorEdges: second.anchorEdges || [],
        };
      }
    }

    return {
      ...first,
      family: 'petal-fan',
    };
  }

  /**
   * Optional valence-regularizing diagonal edge flip around newly subdivided neighborhoods.
   * Strictly preserves Euler characteristic, manifoldness, and outward orientation.
   */
  _regularizeAround(centerVertex) {
    const nbrs = this.getOrderedRing(centerVertex);
    for (let i = 0; i < nbrs.length; i++) {
      const a = nbrs[i];
      const b = nbrs[(i + 1) % nbrs.length];
      if (!this.hasEdge(a, b)) continue;
      if (a === 0 || b === 0) continue;
      if (this.degree(a) <= 4 || this.degree(b) <= 4) continue;

      const f1Idx = this.halfEdgeToFace.get(directedEdgeKey(a, b));
      const f2Idx = this.halfEdgeToFace.get(directedEdgeKey(b, a));
      if (f1Idx === undefined || f2Idx === undefined || f1Idx === f2Idx) continue;
      const f1 = this.faces[f1Idx];
      const f2 = this.faces[f2Idx];
      const c = f1[0] !== a && f1[0] !== b ? f1[0] : f1[1] !== a && f1[1] !== b ? f1[1] : f1[2];
      const d = f2[0] !== a && f2[0] !== b ? f2[0] : f2[1] !== a && f2[1] !== b ? f2[1] : f2[2];
      if (c === undefined || d === undefined || c === d) continue;
      if (this.hasEdge(c, d)) continue; // Crucial: never create duplicate edge!
      if (this.degree(c) >= this.maxDegree || this.degree(d) >= this.maxDegree) continue;

      if (this.degree(a) + this.degree(b) > this.degree(c) + this.degree(d) + 3) {
        this._detachFace(f1Idx);
        this._detachFace(f2Idx);
        this.faces[f1Idx] = [c, a, d];
        this.faces[f2Idx] = [d, b, c];
        this._attachFace(f1Idx);
        this._attachFace(f2Idx);
        return true;
      }
    }
    return false;
  }

  /**
   * Revision-cached flat undirected edge table `[u0, v0, u1, v1, ...]` (`u < v`),
   * per-vertex `degrees`, and CSR adjacency built directly from `faces` + `faceOpp`
   * without Map/Set iteration.
   */
  getUndirectedEdgeTable() {
    if (this._cachedEdgeTableRev === this.topologyRevision) {
      return this._cachedEdgeTable;
    }
    const maxV = this.maxVertexId + 2;
    if (this._cachedDegrees.length < maxV) {
      const capV = Math.max(64, maxV * 2);
      this._cachedDegrees = new Uint16Array(capV);
      this._cachedAdjOffsets = new Uint32Array(capV + 1);
      this._cachedAdjCursor = new Uint32Array(capV + 1);
    } else {
      this._cachedDegrees.fill(0, 0, maxV);
    }
    const fCount = this.faces.length;
    const maxEdges = Math.max(16, fCount * 3);
    if (this._cachedEdgePairs.length < maxEdges * 2) {
      this._cachedEdgePairs = new Int32Array(Math.max(128, maxEdges * 2));
      this._cachedAdjTargets = new Int32Array(Math.max(128, maxEdges * 2));
    }
    const degrees = this._cachedDegrees;
    const pairs = this._cachedEdgePairs;
    const faces = this.faces;
    const faceOpp = this.faceOpp;
    let k = 0;
    for (let fIdx = 0; fIdx < fCount; fIdx++) {
      const f = faces[fIdx];
      const v0 = f[0], v1 = f[1], v2 = f[2];
      const base = fIdx * 3;
      if (v0 < v1 || faceOpp[base] < 0) {
        const lo = v0 < v1 ? v0 : v1, hi = v0 < v1 ? v1 : v0;
        pairs[k++] = lo; pairs[k++] = hi;
        degrees[lo]++; degrees[hi]++;
      }
      if (v1 < v2 || faceOpp[base + 1] < 0) {
        const lo = v1 < v2 ? v1 : v2, hi = v1 < v2 ? v2 : v1;
        pairs[k++] = lo; pairs[k++] = hi;
        degrees[lo]++; degrees[hi]++;
      }
      if (v2 < v0 || faceOpp[base + 2] < 0) {
        const lo = v2 < v0 ? v2 : v0, hi = v2 < v0 ? v0 : v2;
        pairs[k++] = lo; pairs[k++] = hi;
        degrees[lo]++; degrees[hi]++;
      }
    }
    const eCount = k >> 1;
    const offsets = this._cachedAdjOffsets;
    const cursor = this._cachedAdjCursor;
    offsets[0] = 0;
    for (let v = 0; v < maxV; v++) {
      offsets[v + 1] = offsets[v] + degrees[v];
      cursor[v] = offsets[v];
    }
    if (this._cachedAdjTargets.length < eCount * 2) {
      this._cachedAdjTargets = new Int32Array(Math.max(128, eCount * 4));
    }
    const targets = this._cachedAdjTargets;
    for (let i = 0; i < k; i += 2) {
      const u = pairs[i];
      const v = pairs[i + 1];
      targets[cursor[u]++] = v;
      targets[cursor[v]++] = u;
    }

    this._cachedEdgeCount = eCount;
    this._cachedEdgeTable.edgePairs = pairs;
    this._cachedEdgeTable.edgeCount = eCount;
    this._cachedEdgeTable.degrees = degrees;
    this._cachedEdgeTable.adjOffsets = offsets;
    this._cachedEdgeTable.adjTargets = targets;
    this._cachedEdgeTableRev = this.topologyRevision;
    return this._cachedEdgeTable;
  }

  /**
   * Zero-alloc BFS topological hop distances over CSR adjacency into a reusable Int16Array.
   */
  computeRootDistanceArray() {
    if (this._cachedRootDistArrayRev === this.topologyRevision) {
      return this._cachedRootDistArray;
    }
    const { adjOffsets, adjTargets } = this.getUndirectedEdgeTable();
    const len = this.maxVertexId + 2;
    if (this._cachedRootDistArray.length < len) {
      this._cachedRootDistArray = new Int16Array(Math.max(64, len * 2));
    }
    if (this._bfsQueue.length < this.vertexCount + 4) {
      this._bfsQueue = new Int32Array(Math.max(64, (this.vertexCount + 4) * 2));
    }
    const arr = this._cachedRootDistArray;
    const queue = this._bfsQueue;
    arr.fill(-1, 0, len);
    arr[0] = 0;

    let head = 0;
    let tail = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const nd = arr[cur] + 1;
      const start = adjOffsets[cur];
      const end = adjOffsets[cur + 1];
      for (let m = start; m < end; m++) {
        const nb = adjTargets[m];
        if (arr[nb] < 0) {
          arr[nb] = nd;
          queue[tail++] = nb;
        }
      }
    }
    this._cachedRootDistArrayRev = this.topologyRevision;
    return arr;
  }

  /**
   * Computes unweighted BFS topological hop distances from root vertex 0 as a Map.
   */
  computeRootDistances() {
    if (this._cachedRootDistances && this._cachedRootDistRev === this.topologyRevision) {
      return this._cachedRootDistances;
    }
    const arr = this.computeRootDistanceArray();
    const dist = new Map();
    for (const v of this.vertexSet) {
      const d = arr[v];
      if (d >= 0) dist.set(v, d);
    }
    this._cachedRootDistances = dist;
    this._cachedRootDistRev = this.topologyRevision;
    return dist;
  }

  /**
   * Extracts unique undirected edge pairs and hinge quads for the XPBD solver.
   */
  extractConstraintTopology() {
    const edges = [];
    const hinges = [];

    for (let f1Idx = 0; f1Idx < this.faces.length; f1Idx++) {
      const f1 = this.faces[f1Idx];
      for (let k = 0; k < 3; k++) {
        const a = f1[k];
        const b = f1[(k + 1) % 3];
        const oppIdx = this.halfEdgeToFace.get(directedEdgeKey(b, a));
        if (a > b && oppIdx !== undefined) continue;
        edges.push([a, b]);
        if (oppIdx !== undefined && oppIdx !== f1Idx) {
          const c = f1[(k + 2) % 3];
          const f2 = this.faces[oppIdx];
          const d = f2[0] !== a && f2[0] !== b ? f2[0] : f2[1] !== a && f2[1] !== b ? f2[1] : f2[2];
          if (c !== d) {
            hinges.push([a, b, c, d]);
          }
        }
      }
    }
    return { edges, hinges };
  }

  /**
   * Verifies closed orientable 2-manifold invariants for diagnostics and tests.
   */
  validateManifold() {
    const V = this.vertexCount;
    const F = this.faces.length;
    const undirectedCounts = new Map();

    for (const [a, b, c] of this.faces) {
      if (a === b || b === c || c === a) {
        return { valid: false, reason: 'degenerate-face' };
      }
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const opp = this.halfEdgeToFace.get(directedEdgeKey(v, u));
        if (opp === undefined) {
          return { valid: false, reason: `open-half-edge:${u}>${v}` };
        }
        const uKey = undirectedEdgeKey(u, v);
        undirectedCounts.set(uKey, (undirectedCounts.get(uKey) || 0) + 1);
      }
    }

    for (const [uKey, count] of undirectedCounts.entries()) {
      if (count !== 2) {
        return { valid: false, reason: `non-manifold-edge:${uKey}:${count}` };
      }
    }

    const E = undirectedCounts.size;
    const euler = V - E + F;
    if (euler !== 2) {
      return { valid: false, reason: `euler-mismatch:${euler}`, V, E, F, euler };
    }

    const distances = this.computeRootDistances();
    if (distances.size !== V) {
      return { valid: false, reason: 'disconnected-component', V, E, F, euler };
    }

    return { valid: true, V, E, F, euler };
  }

  serialize() {
    return {
      maxVertexId: this.maxVertexId,
      rootFrameVertexIds: [...this.rootFrameVertexIds],
      faces: this.faces.map((f) => [f[0], f[1], f[2]]),
    };
  }

  static deserialize(data) {
    const hg = new Hypergraph();
    if (Array.isArray(data?.faces) && data.faces.length >= 4) {
      hg.faces = data.faces.map((f) => [Number(f[0]) || 0, Number(f[1]) || 0, Number(f[2]) || 0]);
      hg.maxVertexId = Math.max(3, Number(data.maxVertexId) || 3);
      hg.rootFrameVertexIds = Array.isArray(data.rootFrameVertexIds) ? [...data.rootFrameVertexIds] : [0, 1, 2, 3];
      hg._rebuildIndexes();
      hg.topologyRevision++;
    }
    return hg;
  }
}
