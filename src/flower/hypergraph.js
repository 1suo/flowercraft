import { config } from '../config.js';

function heNext(h) {
  return h % 3 === 2 ? h - 2 : h + 1;
}

function hePrev(h) {
  return h % 3 === 0 ? h + 2 : h - 1;
}

/**
 * Closed, outward-oriented triangular 2-manifold Mesh Hypergraph backed by
 * flat half-edge typed arrays (`heVert`, `heTwin`, `vertOutHe`, `vertOutCount`).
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
    this._outStride = Math.max(16, this.maxDegree + 4);

    this._faceCap = 64;
    this._faceCount = 0;
    this.heVert = new Uint16Array(this._faceCap * 3);
    this.heTwin = new Int32Array(this._faceCap * 3).fill(-1);

    this._vertCap = 64;
    this.vertOutHe = new Int32Array(this._vertCap * this._outStride).fill(-1);
    this.vertOutCount = new Uint8Array(this._vertCap);
    this.vertexSet = new Set();

    this.maxVertexId = -1;
    this.rootFrameVertexIds = [0, 1, 2, 3];
    this.topologyRevision = 0;

    this._facesView = null;
    this._facesViewRev = -1;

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

  get faces() {
    if (this._facesView === null || this._facesViewRev !== this.topologyRevision) {
      const fCount = this._faceCount;
      const hv = this.heVert;
      const out = new Array(fCount);
      for (let f = 0; f < fCount; f++) {
        const b = f * 3;
        out[f] = [hv[b], hv[b + 1], hv[b + 2]];
      }
      this._facesView = out;
      this._facesViewRev = this.topologyRevision;
    }
    return this._facesView;
  }

  set faces(faceList) {
    const fCount = Array.isArray(faceList) ? faceList.length : 0;
    this._ensureFaceCapacity(fCount);
    this._faceCount = fCount;
    const hv = this.heVert;
    let maxV = 3;
    for (let f = 0; f < fCount; f++) {
      const tri = faceList[f];
      const a = Number(tri[0]) || 0;
      const b = Number(tri[1]) || 0;
      const c = Number(tri[2]) || 0;
      const base = f * 3;
      hv[base] = a;
      hv[base + 1] = b;
      hv[base + 2] = c;
      if (a > maxV) maxV = a;
      if (b > maxV) maxV = b;
      if (c > maxV) maxV = c;
    }
    if (maxV > this.maxVertexId) this.maxVertexId = maxV;
    this._rebuildIndexes();
  }

  getFaceVertices(fIdx) {
    const b = fIdx * 3;
    return [this.heVert[b], this.heVert[b + 1], this.heVert[b + 2]];
  }

  seedRootTetrahedron() {
    this._faceCount = 4;
    this._ensureFaceCapacity(4);
    // [1, 3, 2], [0, 1, 2], [0, 2, 3], [0, 3, 1]
    this.heVert.set([
      1, 3, 2,
      0, 1, 2,
      0, 2, 3,
      0, 3, 1,
    ], 0);
    this.maxVertexId = 3;
    this.rootFrameVertexIds = [0, 1, 2, 3];
    this._rebuildIndexes();
    this.topologyRevision++;
  }

  _ensureFaceCapacity(neededFaces) {
    if (neededFaces <= this._faceCap) return;
    let cap = this._faceCap * 2;
    while (cap < neededFaces) cap *= 2;
    const grownVert = new Uint16Array(cap * 3);
    grownVert.set(this.heVert);
    const grownTwin = new Int32Array(cap * 3).fill(-1);
    grownTwin.set(this.heTwin);
    this.heVert = grownVert;
    this.heTwin = grownTwin;
    this._faceCap = cap;
  }

  _ensureVertCapacity(vertexId) {
    if (vertexId < this._vertCap) return;
    let cap = this._vertCap * 2;
    while (cap <= vertexId) cap *= 2;
    const stride = this._outStride;
    const grownOut = new Int32Array(cap * stride).fill(-1);
    grownOut.set(this.vertOutHe);
    const grownCnt = new Uint8Array(cap);
    grownCnt.set(this.vertOutCount);
    this.vertOutHe = grownOut;
    this.vertOutCount = grownCnt;
    this._vertCap = cap;
  }

  _ensureVertex(v) {
    this._ensureVertCapacity(v);
    if (!this.vertexSet.has(v)) {
      this.vertexSet.add(v);
      this.vertOutCount[v] = 0;
      if (v > this.maxVertexId) this.maxVertexId = v;
    }
  }

  _setFaceVertices(fIdx, a, b, c) {
    const base = fIdx * 3;
    this.heVert[base] = a;
    this.heVert[base + 1] = b;
    this.heVert[base + 2] = c;
  }

  _pushFace(a, b, c) {
    const fIdx = this._faceCount++;
    this._ensureFaceCapacity(this._faceCount);
    const base = fIdx * 3;
    this.heVert[base] = a;
    this.heVert[base + 1] = b;
    this.heVert[base + 2] = c;
    this.heTwin[base] = -1;
    this.heTwin[base + 1] = -1;
    this.heTwin[base + 2] = -1;
    return fIdx;
  }

  _attachHalfEdge(h, u, v) {
    const stride = this._outStride;
    const uBase = u * stride;
    let uCnt = this.vertOutCount[u];
    if (uCnt >= stride) {
      this._growOutStride(uCnt + 8);
      return this._attachHalfEdge(h, u, v);
    }
    this.vertOutHe[uBase + uCnt] = h;
    this.vertOutCount[u] = uCnt + 1;

    // Pair with twin half-edge (v -> u) if already attached
    const vBase = v * stride;
    const vCnt = this.vertOutCount[v];
    const hv = this.heVert;
    for (let i = 0; i < vCnt; i++) {
      const cand = this.vertOutHe[vBase + i];
      if (hv[heNext(cand)] === u) {
        this.heTwin[h] = cand;
        this.heTwin[cand] = h;
        return;
      }
    }
    this.heTwin[h] = -1;
  }

  _growOutStride(minStride) {
    let nextStride = this._outStride * 2;
    while (nextStride < minStride) nextStride *= 2;
    const oldStride = this._outStride;
    const nextOut = new Int32Array(this._vertCap * nextStride).fill(-1);
    for (let v = 0; v <= this.maxVertexId && v < this._vertCap; v++) {
      const cnt = this.vertOutCount[v];
      for (let i = 0; i < cnt; i++) {
        nextOut[v * nextStride + i] = this.vertOutHe[v * oldStride + i];
      }
    }
    this.vertOutHe = nextOut;
    this._outStride = nextStride;
  }

  _attachFace(fIdx) {
    const base = fIdx * 3;
    const a = this.heVert[base];
    const b = this.heVert[base + 1];
    const c = this.heVert[base + 2];
    this._ensureVertex(a);
    this._ensureVertex(b);
    this._ensureVertex(c);
    this._attachHalfEdge(base, a, b);
    this._attachHalfEdge(base + 1, b, c);
    this._attachHalfEdge(base + 2, c, a);
  }

  _detachHalfEdge(h, u) {
    const twin = this.heTwin[h];
    if (twin >= 0) {
      this.heTwin[twin] = -1;
      this.heTwin[h] = -1;
    }
    const stride = this._outStride;
    const uBase = u * stride;
    const cnt = this.vertOutCount[u];
    for (let i = 0; i < cnt; i++) {
      if (this.vertOutHe[uBase + i] === h) {
        const last = cnt - 1;
        for (let j = i; j < last; j++) {
          this.vertOutHe[uBase + j] = this.vertOutHe[uBase + j + 1];
        }
        this.vertOutHe[uBase + last] = -1;
        this.vertOutCount[u] = last;
        return;
      }
    }
  }

  _detachFace(fIdx) {
    const base = fIdx * 3;
    const a = this.heVert[base];
    const b = this.heVert[base + 1];
    const c = this.heVert[base + 2];
    this._detachHalfEdge(base, a);
    this._detachHalfEdge(base + 1, b);
    this._detachHalfEdge(base + 2, c);
  }

  _rebuildIndexes() {
    this.vertexSet.clear();
    this._ensureVertCapacity(Math.max(4, this.maxVertexId + 1));
    this.vertOutCount.fill(0, 0, Math.min(this._vertCap, this.maxVertexId + 2));
    this.heTwin.fill(-1, 0, this._faceCount * 3);
    for (let fIdx = 0; fIdx < this._faceCount; fIdx++) {
      this._attachFace(fIdx);
    }
  }

  findHalfEdge(u, v) {
    if (u < 0 || u >= this._vertCap) return -1;
    const cnt = this.vertOutCount[u];
    if (cnt === 0) return -1;
    const uBase = u * this._outStride;
    const hv = this.heVert;
    for (let i = 0; i < cnt; i++) {
      const h = this.vertOutHe[uBase + i];
      if (hv[heNext(h)] === v) return h;
    }
    return -1;
  }

  get vertexCount() {
    return this.vertexSet.size;
  }

  get faceCount() {
    return this._faceCount;
  }

  degree(v) {
    return (v >= 0 && v < this._vertCap) ? this.vertOutCount[v] : 0;
  }

  getNeighbors(v) {
    if (v < 0 || v >= this._vertCap) return [];
    const cnt = this.vertOutCount[v];
    if (cnt === 0) return [];
    const vBase = v * this._outStride;
    const hv = this.heVert;
    const out = new Array(cnt);
    for (let i = 0; i < cnt; i++) {
      out[i] = hv[heNext(this.vertOutHe[vBase + i])];
    }
    return out;
  }

  markVertexAndNeighbors(v, stampArray, stampValue) {
    if (v < 0 || v >= this._vertCap) return;
    stampArray[v] = stampValue;
    const cnt = this.vertOutCount[v];
    const vBase = v * this._outStride;
    const hv = this.heVert;
    for (let i = 0; i < cnt; i++) {
      stampArray[hv[heNext(this.vertOutHe[vBase + i])]] = stampValue;
    }
  }

  hasEdge(u, v) {
    return this.findHalfEdge(u, v) >= 0;
  }

  getIncidentFaceIndices(v) {
    if (v < 0 || v >= this._vertCap) return [];
    const cnt = this.vertOutCount[v];
    if (cnt === 0) return [];
    const vBase = v * this._outStride;
    const out = new Array(cnt);
    for (let i = 0; i < cnt; i++) {
      out[i] = (this.vertOutHe[vBase + i] / 3) | 0;
    }
    out.sort((a, b) => a - b);
    return out;
  }

  /**
   * Walks the half-edge fan around vertex `v` in true cyclic angular order
   * directly via `heTwin[hePrev(h)]` without Map or Set lookups.
   */
  getOrderedRing(v) {
    if (v < 0 || v >= this._vertCap) return [];
    const d = this.vertOutCount[v];
    if (d === 0) return [];
    const vBase = v * this._outStride;
    const hv = this.heVert;
    const ht = this.heTwin;

    let start = 0x7fffffff;
    let hStart = -1;
    for (let i = 0; i < d; i++) {
      const h = this.vertOutHe[vBase + i];
      const nb = hv[heNext(h)];
      if (nb < start) {
        start = nb;
        hStart = h;
      }
    }

    const ring = [];
    let h = hStart;
    for (let step = 0; step < d; step++) {
      const cur = hv[heNext(h)];
      ring.push(cur);
      const prev = hePrev(h);
      const nextVert = hv[prev];
      if (nextVert === start) break;
      h = ht[prev];
      if (h < 0) break;
    }
    return ring.length === d ? ring : this.getNeighbors(v);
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
   * cyclic 1-ring into two adjacent daughter cells sharing edge (vertexId, w).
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

    const span = d >> 1;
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
    const { i, ri, rj } = pick;

    const ringFaces = new Int32Array(d);
    for (let m = 0; m < d; m++) {
      const h = this.findHalfEdge(vertexId, ring[m]);
      if (h < 0) return { applied: false, newVertices: [], parentPairs: [] };
      ringFaces[m] = (h / 3) | 0;
    }

    const w = ++this.maxVertexId;
    for (let m = 0; m < d; m++) {
      this._detachFace(ringFaces[m]);
    }

    for (let step = 0; step < d; step++) {
      const m = (i + step) % d;
      const fIdx = ringFaces[m];
      const a = ring[m];
      const b = ring[(m + 1) % d];
      this._setFaceVertices(fIdx, step < span ? vertexId : w, a, b);
    }

    const fNew1 = this._pushFace(vertexId, rj, w);
    const fNew2 = this._pushFace(w, ri, vertexId);

    for (let m = 0; m < d; m++) {
      this._attachFace(ringFaces[m]);
    }
    this._attachFace(fNew1);
    this._attachFace(fNew2);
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
   * Exchanges neighbors across an incident edge (vertexId, b) -> (c, d).
   */
  applyEdgeFlip(vertexId, selectorBias = 0.5) {
    if (vertexId === 0 || this.degree(vertexId) < 4) {
      return { applied: false, newVertices: [] };
    }
    const ring = this.getOrderedRing(vertexId);
    const hv = this.heVert;
    const ht = this.heTwin;
    const candidates = [];

    for (let k = 0; k < ring.length; k++) {
      const b = ring[k];
      if (b === 0 || this.degree(b) < 4) continue;
      const h1 = this.findHalfEdge(vertexId, b);
      if (h1 < 0) continue;
      const h2 = ht[h1];
      if (h2 < 0) continue;
      const f1Idx = (h1 / 3) | 0;
      const f2Idx = (h2 / 3) | 0;
      if (f1Idx === f2Idx) continue;
      const c = hv[hePrev(h1)];
      const d = hv[hePrev(h2)];
      if (c === d || this.hasEdge(c, d)) continue;
      if (this.degree(c) >= this.maxDegree || this.degree(d) >= this.maxDegree) continue;
      candidates.push({ b, c, d, f1Idx, f2Idx });
    }
    if (!candidates.length) return { applied: false, newVertices: [] };

    const pick = candidates[Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length))];
    const { b, c, d, f1Idx, f2Idx } = pick;
    this._detachFace(f1Idx);
    this._detachFace(f2Idx);
    this._setFaceVertices(f1Idx, c, vertexId, d);
    this._setFaceVertices(f2Idx, d, b, c);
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
    const degV = this.degree(vertexId);
    if (degV < 3) return { applied: false, newVertices: [] };

    const ring = this.getOrderedRing(vertexId);
    const hv = this.heVert;
    const ht = this.heTwin;
    const candidates = [];

    for (let k = 0; k < ring.length; k++) {
      const u = ring[k];
      if (u === 0) continue;
      const h1 = this.findHalfEdge(vertexId, u);
      if (h1 < 0) continue;
      const h2 = ht[h1];
      if (h2 < 0) continue;
      const f1Idx = (h1 / 3) | 0;
      const f2Idx = (h2 / 3) | 0;
      if (f1Idx === f2Idx) continue;
      const c = hv[hePrev(h1)];
      const d = hv[hePrev(h2)];
      if (c === d) continue;
      if (this.degree(c) - 1 < 3 || this.degree(d) - 1 < 3) continue;
      if (this.degree(u) + degV - 4 > this.maxDegree) continue;

      // Strict PL-manifold link condition: common neighbors of (v, u) must be {c, d} only!
      let shared = 0;
      for (let m = 0; m < ring.length; m++) {
        if (this.hasEdge(u, ring[m])) shared++;
      }
      if (shared !== 2) continue;
      candidates.push({ u, f1Idx, f2Idx });
    }
    if (!candidates.length) return { applied: false, newVertices: [] };

    const pick = candidates[Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length))];
    const { u, f1Idx, f2Idx } = pick;

    const incident = this.getIncidentFaceIndices(vertexId);
    for (let k = 0; k < incident.length; k++) {
      this._detachFace(incident[k]);
    }
    for (let k = 0; k < incident.length; k++) {
      const idx = incident[k];
      if (idx === f1Idx || idx === f2Idx) continue;
      const base = idx * 3;
      const f0 = hv[base] === vertexId ? u : hv[base];
      const f1 = hv[base + 1] === vertexId ? u : hv[base + 1];
      const f2 = hv[base + 2] === vertexId ? u : hv[base + 2];
      this._setFaceVertices(idx, f0, f1, f2);
      this._attachFace(idx);
    }

    const hi = f1Idx > f2Idx ? f1Idx : f2Idx;
    const lo = f1Idx > f2Idx ? f2Idx : f1Idx;
    for (let pass = 0; pass < 2; pass++) {
      const delIdx = pass === 0 ? hi : lo;
      const lastIdx = this._faceCount - 1;
      if (delIdx !== lastIdx) {
        this._detachFace(lastIdx);
        const lb = lastIdx * 3;
        this._setFaceVertices(delIdx, hv[lb], hv[lb + 1], hv[lb + 2]);
        this._attachFace(delIdx);
      }
      this._faceCount--;
    }

    this.vertOutCount[vertexId] = 0;
    this.vertexSet.delete(vertexId);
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
    const hv = this.heVert;
    for (const index of this.getIncidentFaceIndices(vertexId)) {
      const b = index * 3;
      const v0 = hv[b], v1 = hv[b + 1], v2 = hv[b + 2];
      if (
        this.degree(v0) + 2 > this.maxDegree
        || this.degree(v1) + 2 > this.maxDegree
        || this.degree(v2) + 2 > this.maxDegree
      ) {
        continue;
      }
      const weight = score(v0) + score(v1) + score(v2);
      if (weight > best) { best = weight; selected = index; }
    }
    if (selected < 0) return null;
    const sb = selected * 3;
    const sources = [hv[sb], hv[sb + 1], hv[sb + 2]];
    const newVertices = [++this.maxVertexId, ++this.maxVertexId, ++this.maxVertexId];
    this._detachFace(selected);
    this._setFaceVertices(selected, newVertices[0], newVertices[1], newVertices[2]);
    const baseIdx = this._faceCount;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      this._pushFace(sources[i], sources[j], newVertices[j]);
      this._pushFace(sources[i], newVertices[j], newVertices[i]);
    }
    this._attachFace(selected);
    for (let k = baseIdx; k < this._faceCount; k++) {
      this._attachFace(k);
    }
    this.topologyRevision++;
    return { applied: true, sources, newVertices };
  }

  _applyTipExtrude(vertexId, selectorBias) {
    if (this.vertexCount + 1 > this.maxVertices) return { applied: false, newVertices: [], parentPairs: [] };
    const candidates = [];
    const incident = this.getIncidentFaceIndices(vertexId);
    const hv = this.heVert;
    for (let k = 0; k < incident.length; k++) {
      const i = incident[k];
      const base = i * 3;
      const f0 = hv[base], f1 = hv[base + 1], f2 = hv[base + 2];
      const touchesRoot = f0 === 0 || f1 === 0 || f2 === 0;
      const d0 = this.degree(f0), d1 = this.degree(f1), d2 = this.degree(f2);
      if (d0 >= this.maxDegree || d1 >= this.maxDegree || d2 >= this.maxDegree) {
        continue;
      }
      candidates.push({ idx: i, score: (touchesRoot ? -5 : 5) - (d0 + d1 + d2) * 0.3 });
    }

    if (!candidates.length) return { applied: false, newVertices: [], parentPairs: [] };
    candidates.sort((x, y) => y.score - x.score);
    const pickIdx = Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length));
    const targetIdx = candidates[pickIdx].idx;
    const tb = targetIdx * 3;
    const a = hv[tb], b = hv[tb + 1], c = hv[tb + 2];
    const w = ++this.maxVertexId;

    // Replace [a, b, c] with [a, b, w], [b, c, w], [c, a, w]
    this._detachFace(targetIdx);
    this._setFaceVertices(targetIdx, a, b, w);
    const f2Idx = this._pushFace(b, c, w);
    const f3Idx = this._pushFace(c, a, w);
    this._attachFace(targetIdx);
    this._attachFace(f2Idx);
    this._attachFace(f3Idx);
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
    if (vertexId < 0 || vertexId >= this._vertCap) return { applied: false, newVertices: [], parentPairs: [] };
    const cnt = this.vertOutCount[vertexId];
    if (cnt === 0) return { applied: false, newVertices: [], parentPairs: [] };

    const vBase = vertexId * this._outStride;
    const hv = this.heVert;
    const ht = this.heTwin;
    const candidates = [];

    for (let i = 0; i < cnt; i++) {
      const h1 = this.vertOutHe[vBase + i];
      const nb = hv[heNext(h1)];
      if (vertexId === 0 && nb === 0) continue;
      const h2 = ht[h1];
      if (h2 < 0) continue;
      const f1Idx = (h1 / 3) | 0;
      const f2Idx = (h2 / 3) | 0;
      if (f1Idx === f2Idx) continue;
      const c = hv[hePrev(h1)];
      const d = hv[hePrev(h2)];
      if (c === d) continue;
      const dc = this.degree(c);
      const dd = this.degree(d);
      if (dc >= this.maxDegree || dd >= this.maxDegree) continue;

      const touchesRoot = vertexId === 0 || nb === 0;
      const score = (touchesRoot ? -4 : 4) + (cnt + this.degree(nb)) * 0.4 - (dc + dd) * 0.25;
      candidates.push({ a: vertexId, b: nb, c, d, f1Idx, f2Idx, score });
    }

    if (!candidates.length) return { applied: false, newVertices: [], parentPairs: [] };
    candidates.sort((x, y) => y.score - x.score);
    const pickIdx = Math.min(candidates.length - 1, Math.floor(Math.max(0, Math.min(0.999999, selectorBias)) * candidates.length));
    const { a, b, c, d, f1Idx, f2Idx } = candidates[pickIdx];
    const w = ++this.maxVertexId;

    this._detachFace(f1Idx);
    this._detachFace(f2Idx);
    this._setFaceVertices(f1Idx, a, w, c);
    this._setFaceVertices(f2Idx, b, w, d);
    const f3Idx = this._pushFace(w, b, c);
    const f4Idx = this._pushFace(w, a, d);
    this._attachFace(f1Idx);
    this._attachFace(f2Idx);
    this._attachFace(f3Idx);
    this._attachFace(f4Idx);
    this.topologyRevision++;

    return {
      applied: true,
      family: 'ridge-split',
      newVertices: [w],
      anchorEdges: [[a, b, c, d]],
    };
  }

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

  _regularizeAround(centerVertex) {
    const nbrs = this.getOrderedRing(centerVertex);
    const hv = this.heVert;
    const ht = this.heTwin;
    for (let i = 0; i < nbrs.length; i++) {
      const a = nbrs[i];
      const b = nbrs[(i + 1) % nbrs.length];
      if (a === 0 || b === 0) continue;
      const da = this.degree(a);
      const db = this.degree(b);
      if (da <= 4 || db <= 4) continue;

      const h1 = this.findHalfEdge(a, b);
      if (h1 < 0) continue;
      const h2 = ht[h1];
      if (h2 < 0) continue;
      const f1Idx = (h1 / 3) | 0;
      const f2Idx = (h2 / 3) | 0;
      if (f1Idx === f2Idx) continue;
      const c = hv[hePrev(h1)];
      const d = hv[hePrev(h2)];
      if (c === d || this.hasEdge(c, d)) continue;
      const dc = this.degree(c);
      const dd = this.degree(d);
      if (dc >= this.maxDegree || dd >= this.maxDegree) continue;

      if (da + db > dc + dd + 3) {
        this._detachFace(f1Idx);
        this._detachFace(f2Idx);
        this._setFaceVertices(f1Idx, c, a, d);
        this._setFaceVertices(f2Idx, d, b, c);
        this._attachFace(f1Idx);
        this._attachFace(f2Idx);
        return true;
      }
    }
    return false;
  }

  /**
   * Revision-cached flat undirected edge table `[u0, v0, u1, v1, ...]` (`u < v`),
   * per-vertex `degrees`, and CSR adjacency built directly from `heVert` + `heTwin`
   * without materializing `[a, b, c]` triangle arrays or Maps/Sets.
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
    const fCount = this._faceCount;
    const maxEdges = Math.max(16, fCount * 3);
    if (this._cachedEdgePairs.length < maxEdges * 2) {
      this._cachedEdgePairs = new Int32Array(Math.max(128, maxEdges * 2));
      this._cachedAdjTargets = new Int32Array(Math.max(128, maxEdges * 2));
    }
    const degrees = this._cachedDegrees;
    const pairs = this._cachedEdgePairs;
    const hv = this.heVert;
    const ht = this.heTwin;
    let k = 0;
    for (let fIdx = 0; fIdx < fCount; fIdx++) {
      const base = fIdx * 3;
      const v0 = hv[base], v1 = hv[base + 1], v2 = hv[base + 2];
      if (v0 < v1 || ht[base] < 0) {
        const lo = v0 < v1 ? v0 : v1, hi = v0 < v1 ? v1 : v0;
        pairs[k++] = lo; pairs[k++] = hi;
        degrees[lo]++; degrees[hi]++;
      }
      if (v1 < v2 || ht[base + 1] < 0) {
        const lo = v1 < v2 ? v1 : v2, hi = v1 < v2 ? v2 : v1;
        pairs[k++] = lo; pairs[k++] = hi;
        degrees[lo]++; degrees[hi]++;
      }
      if (v2 < v0 || ht[base + 2] < 0) {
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

  extractConstraintTopology() {
    const edges = [];
    const hinges = [];
    const hv = this.heVert;
    const ht = this.heTwin;
    const fCount = this._faceCount;

    for (let f1Idx = 0; f1Idx < fCount; f1Idx++) {
      const base = f1Idx * 3;
      const v0 = hv[base], v1 = hv[base + 1], v2 = hv[base + 2];
      for (let k = 0; k < 3; k++) {
        const a = k === 0 ? v0 : k === 1 ? v1 : v2;
        const b = k === 0 ? v1 : k === 1 ? v2 : v0;
        const twin = ht[base + k];
        if (a > b && twin >= 0) continue;
        edges.push([a, b]);
        if (twin >= 0) {
          const oppIdx = (twin / 3) | 0;
          if (oppIdx !== f1Idx) {
            const c = k === 0 ? v2 : k === 1 ? v0 : v1;
            const d = hv[hePrev(twin)];
            if (c !== d) hinges.push([a, b, c, d]);
          }
        }
      }
    }
    return { edges, hinges };
  }

  validateManifold() {
    const V = this.vertexCount;
    const F = this._faceCount;
    const hv = this.heVert;
    const ht = this.heTwin;
    const undirectedCounts = new Map();

    for (let f = 0; f < F; f++) {
      const base = f * 3;
      const a = hv[base], b = hv[base + 1], c = hv[base + 2];
      if (a === b || b === c || c === a) {
        return { valid: false, reason: 'degenerate-face' };
      }
      for (let k = 0; k < 3; k++) {
        const u = k === 0 ? a : k === 1 ? b : c;
        const v = k === 0 ? b : k === 1 ? c : a;
        const twin = ht[base + k];
        if (twin < 0 || hv[twin] !== v || hv[heNext(twin)] !== u) {
          return { valid: false, reason: `open-half-edge:${u}>${v}` };
        }
        const uKey = u < v ? u * 65536 + v : v * 65536 + u;
        undirectedCounts.set(uKey, (undirectedCounts.get(uKey) || 0) + 1);
      }
    }

    for (const [uKey, count] of undirectedCounts.entries()) {
      if (count !== 2) {
        const u = (uKey / 65536) | 0;
        const v = uKey & 65535;
        return { valid: false, reason: `non-manifold-edge:${u}:${v}:${count}` };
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
    const fCount = this._faceCount;
    const hv = this.heVert;
    const faces = new Array(fCount);
    for (let f = 0; f < fCount; f++) {
      const b = f * 3;
      faces[f] = [hv[b], hv[b + 1], hv[b + 2]];
    }
    return {
      maxVertexId: this.maxVertexId,
      rootFrameVertexIds: [...this.rootFrameVertexIds],
      faces,
    };
  }

  static deserialize(data) {
    const hg = new Hypergraph();
    if (Array.isArray(data?.faces) && data.faces.length >= 4) {
      hg.maxVertexId = Math.max(3, Number(data.maxVertexId) || 3);
      hg.rootFrameVertexIds = Array.isArray(data.rootFrameVertexIds) ? [...data.rootFrameVertexIds] : [0, 1, 2, 3];
      hg.faces = data.faces;
      hg.topologyRevision++;
    }
    return hg;
  }
}
