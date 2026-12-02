import { config } from '../config.js';

function pairKeyFromVertices(a, b) {
  return `${Math.min(a, b)}-${Math.max(a, b)}`;
}

function fastIdCompare(a, b) {
  if (a === b) return 0;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return a < b ? -1 : 1;
}

export class Hypergraph {
  constructor() {
    this.edges = new Set([[0]]);
    this.vertexInfo = new Map();
    this.edgeByKey = new Map();
    this.faceByKey = new Map();
    this.edgesByVertex = new Map();
    this.facesByVertex = new Map();
    this.facesByPair = new Map();
    this._surfaceFaceKeysSorted = [];
    this._surfaceFaceKeysDirty = true;
    this._orientedSurfaceCache = null;
    this.topologyRevision = 0;
    this.maxVertexId = 0;
    this.rootFrameVertexIds = [0];
    this._transaction = null;
    this._suspendTransaction = false;
    for (const edge of this.edges) {
      this.updateVertexInfo(edge, 1);
      this.indexEdge(edge, 1);
    }
    this.MAX_VERTICES = config.hypergraph.maxVertices;
    this.capacityBlockedRequired = 0;
  }

  edgeArray(edge) {
    return Array.isArray(edge) ? edge : Array.from(edge);
  }

  edgeIncludes(edge, vertex) {
    return Array.isArray(edge) ? edge.includes(vertex) : edge.has(vertex);
  }

  edgeKey(edge) {
    const vertices = this.edgeArray(edge);
    if (vertices.length === 1) return String(vertices[0]);
    if (vertices.length === 2) return pairKeyFromVertices(vertices[0], vertices[1]);
    if (vertices.length === 3) {
      const minimum = Math.min(vertices[0], vertices[1], vertices[2]);
      const maximum = Math.max(vertices[0], vertices[1], vertices[2]);
      return `${minimum}-${vertices[0] + vertices[1] + vertices[2] - minimum - maximum}-${maximum}`;
    }
    return vertices.slice().sort((a, b) => a - b).join("-");
  }

  addEdge(edge) {
    const normalized = this.normalizeEdge(edge);
    const key = this.edgeKey(normalized);
    if (this.edgeByKey.has(key)) return false;
    this.edges.add(normalized);
    if (this._transaction && !this._suspendTransaction) {
      this._transaction.ops.push({ type: "add", edge: normalized });
    }
    for (const vertex of normalized) {
      this.maxVertexId = Math.max(this.maxVertexId, vertex);
    }
    this.updateVertexInfo(normalized, 1);
    this.indexEdge(normalized, 1);
    this.topologyRevision += 1;
    return true;
  }

  removeEdge(edge) {
    const key = this.edgeKey(edge);
    const existing = this.edgeByKey.get(key);
    if (existing) {
      this.edges.delete(existing);
      if (this._transaction && !this._suspendTransaction) {
        this._transaction.ops.push({ type: "remove", edge: this.edgeArray(existing) });
      }
      this.updateVertexInfo(existing, 0);
      this.indexEdge(existing, -1);
      this.topologyRevision += 1;
      return true;
    }
    return false;
  }

  snapshot() {
    return [...this.edges].map((edge) => this.edgeArray(edge));
  }

  restore(snapshot) {
    this.edges = new Set(snapshot.map((edge) => this.normalizeEdge(edge)));
    this.rebuildIndexes();
    this.topologyRevision += 1;
  }

  allocateVertex() {
    this.maxVertexId += 1;
    return this.maxVertexId;
  }

  beginTransaction() {
    this._transaction = {
      maxVertexId: this.maxVertexId,
      rootFrameVertexIds: [...this.rootFrameVertexIds],
      ops: [],
    };
  }

  commitTransaction() {
    this._transaction = null;
  }

  rollbackTransaction() {
    const transaction = this._transaction;
    if (!transaction) return;
    this._transaction = null;
    this._suspendTransaction = true;
    for (let index = transaction.ops.length - 1; index >= 0; index--) {
      const op = transaction.ops[index];
      if (op.type === "add") this.removeEdge(op.edge);
      else if (op.type === "remove") this.addEdge(op.edge);
    }
    this._suspendTransaction = false;
    this.maxVertexId = transaction.maxVertexId;
    this.rootFrameVertexIds = [...transaction.rootFrameVertexIds];
  }

  matchVertex(vertex, encodedCondition) {
    if (!String(encodedCondition).startsWith("R4M")) return false;
    return this.matchRewriteSpecVertex(vertex, encodedCondition);
  }

  matchRewriteSpecVertex(vertex, encodedCondition) {
    const topology = this.localRewriteTopology(vertex);
    if (!topology) return false;
    if (this.faceByKey.size === 0) return true;
    const chars = String(encodedCondition).slice(3).padEnd(8, "0");
    const value = (char, fallback = 0) => {
      const parsed = parseInt(char, 36);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const radius = 1 + (value(chars[0]) % 3);
    const minNeighbors = Math.max(0, value(chars[2]) - radius);
    const minFaces = Math.max(1, value(chars[3]) - radius);
    const minPairs = Math.max(0, value(chars[4]) - radius);
    const minClosedPairs = Math.max(0, value(chars[5]) - radius);
    const maxBoundary = value(chars[6], 35) + radius;
    return topology.neighbors >= minNeighbors
      && topology.incidentFaces >= minFaces
      && topology.localPairs >= minPairs
      && topology.closedPairs >= minClosedPairs
      && topology.boundaryBand <= maxBoundary;
  }

  executeAction(vertex, encodedAction, encodedMatch = "R4M00000000", context = null) {
    if (!String(encodedAction).startsWith("R4R")) return { added: [], removed: [] };
    return this.executeRewriteSpec(vertex, encodedMatch, encodedAction, context);
  }

  actionSeed(encodedAction = "") {
    return String(encodedAction)
      .split("")
      .reduce((seed, char) => seed * 3 + (Number(char) || 0), 0);
  }

  pickByAction(items, encodedAction, salt = 0) {
    if (!items.length) return null;
    return items[(this.actionSeed(encodedAction) + salt) % items.length];
  }

  addToIndex(index, key, value) {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(value);
  }

  removeFromIndex(index, key, value) {
    const set = index.get(key);
    if (!set) return;
    set.delete(value);
    if (set.size === 0) index.delete(key);
  }

  indexEdge(edge, delta) {
    const edgeArray = this.edgeArray(edge);
    const key = this.edgeKey(edgeArray);
    if (delta > 0) {
      this.edgeByKey.set(key, edgeArray);
      for (const vertex of edgeArray) {
        this.addToIndex(this.edgesByVertex, vertex, key);
      }
      if (edgeArray.length === 3) {
        this.faceByKey.set(key, edgeArray);
        for (const vertex of edgeArray) {
          this.addToIndex(this.facesByVertex, vertex, key);
        }
        for (const pairKey of this.edgePairKeys(edgeArray)) {
          this.addToIndex(this.facesByPair, pairKey, key);
        }
        this._surfaceFaceKeysDirty = true;
      }
      return;
    }

    this.edgeByKey.delete(key);
    for (const vertex of edgeArray) {
      this.removeFromIndex(this.edgesByVertex, vertex, key);
    }
    if (edgeArray.length === 3) {
      this.faceByKey.delete(key);
      for (const vertex of edgeArray) {
        this.removeFromIndex(this.facesByVertex, vertex, key);
      }
      for (const pairKey of this.edgePairKeys(edgeArray)) {
        this.removeFromIndex(this.facesByPair, pairKey, key);
      }
      this._surfaceFaceKeysDirty = true;
    }
  }

  surfaceFaceKeys() {
    if (this._surfaceFaceKeysDirty) {
      this._surfaceFaceKeysSorted = [...this.faceByKey.keys()].sort(fastIdCompare);
      this._surfaceFaceKeysDirty = false;
    }
    return this._surfaceFaceKeysSorted;
  }

  faceForKey(key) {
    const face = this.faceByKey.get(key);
    return face ? [...face] : null;
  }

  facesForVertex(vertex) {
    return [...(this.facesByVertex.get(vertex) || [])]
      .sort(fastIdCompare)
      .map((key) => this.faceForKey(key))
      .filter(Boolean);
  }

  facesForPair(pairKey) {
    return [...(this.facesByPair.get(pairKey) || [])]
      .sort(fastIdCompare)
      .map((key) => this.faceForKey(key))
      .filter(Boolean);
  }

  localSurfacePairCount(pairKey) {
    return this.facesByPair.get(pairKey)?.size || 0;
  }

  surfaceFaces() {
    return this.surfaceFaceKeys().map((key) => this.faceForKey(key)).filter(Boolean);
  }

  orientedSurfaceFaces() {
    if (this._orientedSurfaceCache?.revision === this.topologyRevision) {
      return this._orientedSurfaceCache.faces;
    }
    const faces = this.surfaceFaces();
    if (!faces.length) {
      this._orientedSurfaceCache = { revision: this.topologyRevision, faces: [] };
      return this._orientedSurfaceCache.faces;
    }
    const faceByKey = new Map(faces.map((face) => [this.edgeKey(face), [...face]]));
    const pairToFaces = new Map();
    for (const face of faces) {
      const faceKey = this.edgeKey(face);
      for (const pairKey of this.edgePairKeys(face)) {
        let list = pairToFaces.get(pairKey);
        if (!list) {
          list = [];
          pairToFaces.set(pairKey, list);
        }
        list.push(faceKey);
      }
    }

    const oriented = new Map();
    const keys = [...faceByKey.keys()].sort(fastIdCompare);
    for (const startKey of keys) {
      if (oriented.has(startKey)) continue;
      oriented.set(startKey, [...faceByKey.get(startKey)]);
      const queue = [startKey];
      for (let head = 0; head < queue.length; head++) {
        const key = queue[head];
        const face = oriented.get(key);
        for (const pairKey of this.edgePairKeys(face)) {
          const neighbors = pairToFaces.get(pairKey) || [];
          for (const neighborKey of neighbors) {
            if (neighborKey === key || oriented.has(neighborKey)) continue;
            const neighbor = [...faceByKey.get(neighborKey)];
            const dash = pairKey.indexOf("-");
            const a = Number(pairKey.slice(0, dash));
            const b = Number(pairKey.slice(dash + 1));
            const currentDirection = this.directedPairSign(face, a, b);
            const neighborDirection = this.directedPairSign(neighbor, a, b);
            if (currentDirection === neighborDirection) {
              [neighbor[1], neighbor[2]] = [neighbor[2], neighbor[1]];
            }
            oriented.set(neighborKey, neighbor);
            queue.push(neighborKey);
          }
        }
      }
    }

    const rawResult = keys.map((key) => oriented.get(key));
    const result = this.orientedFacesSignedVolume(rawResult) < 0
      ? rawResult.map(([a, b, c]) => [a, c, b])
      : rawResult;
    this._orientedSurfaceCache = { revision: this.topologyRevision, faces: result };
    return result;
  }

  directedPairSign(face, a, b) {
    for (let index = 0; index < face.length; index++) {
      const current = face[index];
      const next = face[(index + 1) % face.length];
      if (current === a && next === b) return 1;
      if (current === b && next === a) return -1;
    }
    return 0;
  }

  orientedFacesSignedVolume(faces) {
    let volume = 0;
    for (const [a, b, c] of faces) {
      volume += (
        a * (b - c)
        + b * (c - a)
        + c * (a - b)
      );
    }
    return volume;
  }

  edgeExists(edge) {
    return this.edgeByKey.has(this.edgeKey(edge));
  }

  localRewriteTopology(vertex) {
    if (!this.vertexInfo.has(vertex)) return null;
    const info = this.getVertexInfo(vertex);
    const counts = [...info.edgeTypes.values()];
    return {
      neighbors: info.neighbors.size,
      incidentFaces: this.facesByVertex.get(vertex)?.size || 0,
      localPairs: counts.length,
      openPairs: counts.filter((count) => count === 1).length,
      closedPairs: counts.filter((count) => count === 2).length,
      overboundPairs: counts.filter((count) => count > 2).length,
      regularityBand: Math.max(0, Math.min(7, 7 - Math.abs(info.neighbors.size - 6))),
      boundaryBand: Math.max(0, Math.min(7, counts.filter((count) => count === 1).length)),
    };
  }

  parseRewriteSpec(encodedMatch = "", encodedAction = "") {
    const decode = (source, prefix, size) => {
      const code = String(source).startsWith(prefix) ? String(source).slice(prefix.length) : "";
      return Array.from({ length: size }, (_, index) => {
        const parsed = parseInt(code[index] || "0", 36);
        return Number.isFinite(parsed) ? parsed : 0;
      });
    };
    const match = decode(encodedMatch, "R4M", 8);
    const action = decode(encodedAction, "R4R", 8);
    const kinds = ["face", "pair", "vertex", "disk"];
    const kind = kinds[action[1] % kinds.length];
    const allocated = kind === "face" || kind === "pair" ? 1 + (action[3] % 2) : 1;
    return {
      bytes: { match, action },
      lhs: {
        radius: 1 + (match[0] % 3),
        kind,
        faceSelector: (match[1] + action[0]) % 36,
        pairSelector: (match[1] + action[2]) % 36,
        diskLimit: 2 + (action[6] % 4),
        minIncidentFaces: Math.max(1, match[3] - (match[0] % 3)),
        maxBoundary: match[6] + (match[0] % 3),
      },
      rhs: {
        allocated,
        variant: action[4] % 4,
        rotation: action[5] % 3,
        searchBudget: 1 + (action[7] % 6),
      },
      constraints: {
        maxAddedVertices: allocated,
        maxRemovedFaces: kind === "face" ? 1 : kind === "pair" ? 2 : 8,
        protectRootFrame: true,
      },
      encoded: {
        match: String(encodedMatch),
        action: String(encodedAction),
      },
    };
  }

  executeRewriteSpec(vertex, encodedMatch, encodedAction, context = null) {
    if (!this.vertexInfo.has(vertex)) return { added: [], removed: [] };
    if (this.vertexInfo.size >= this.MAX_VERTICES) {
      this.capacityBlockedRequired = Math.max(this.capacityBlockedRequired, 1);
      return { added: [], removed: [] };
    }

    if (this.faceByKey.size === 0) return this.seedClosedSurface(vertex);

    const spec = this.parseRewriteSpec(encodedMatch, encodedAction);
    const uniqueKinds = this.orderedRewriteKinds(spec);
    const sharedContext = { incident: null, full: null };
    const evaluated = [];
    let candidateCount = 0;
    for (const kind of uniqueKinds) {
      const resolvedSpec = this.rewriteSpecWithKind(spec, kind);
      const binding = this.bindRewriteSpec(vertex, resolvedSpec, sharedContext);
      if (!binding) continue;
      const candidates = this.materializeRewriteCandidates(resolvedSpec, binding);
      for (const candidate of candidates) {
        candidateCount++;
        const legal = this.evaluateRewriteCandidate(candidate, vertex, resolvedSpec, context, candidateCount);
        if (legal) evaluated.push(legal);
      }
      // If the requested LHS family produced at least one legal candidate,
      // preferred ranking discards all other families anyway — skip binding them.
      if (kind === spec.lhs.kind && evaluated.length > 0) {
        break;
      }
    }
    const preferred = evaluated.filter((item) => String(item.candidate.kind || "").startsWith(spec.lhs.kind));
    const ranked = preferred.length ? preferred : evaluated;
    ranked.sort((a, b) => b.score - a.score || a.order - b.order);
    for (const item of ranked) {
      const result = this.tryRewriteCandidate(item.candidate, vertex);
      if (this.hasTopologyChange(result)) {
        return {
          ...result,
          requestedLhs: spec.lhs.kind,
          candidateCount,
          legalCandidateCount: evaluated.length,
          candidateScore: Number(item.score.toFixed(4)),
        };
      }
    }
    return { added: [], removed: [] };
  }

  orderedRewriteKinds(spec) {
    const kinds = ["face", "pair", "vertex", "disk"];
    const requestedIndex = Math.max(0, kinds.indexOf(spec.lhs.kind));
    const seed = spec.bytes.action[0] + spec.bytes.action[2] + spec.bytes.action[4];
    const orderedKinds = [spec.lhs.kind];
    for (let offset = 1; offset < kinds.length; offset++) {
      const nextKind = kinds[(requestedIndex + offset + seed) % kinds.length];
      if (!orderedKinds.includes(nextKind)) orderedKinds.push(nextKind);
    }
    return orderedKinds;
  }

  bindAvailableRewriteSpecs(vertex, spec) {
    const bindings = [];
    for (const kind of this.orderedRewriteKinds(spec)) {
      const resolvedSpec = this.rewriteSpecWithKind(spec, kind);
      const binding = this.bindRewriteSpec(vertex, resolvedSpec);
      if (binding) bindings.push({ spec: resolvedSpec, binding });
    }
    return bindings;
  }

  rewriteSpecWithKind(spec, kind) {
    return {
      ...spec,
      lhs: { ...spec.lhs, kind },
      constraints: {
        ...spec.constraints,
        maxRemovedFaces: kind === "face" ? 1 : kind === "pair" ? 2 : 8,
      },
    };
  }

  bindRewriteSpec(vertex, spec, sharedContext = null) {
    const incident = sharedContext?.incident || this.facesForVertex(vertex);
    if (sharedContext) sharedContext.incident = incident;
    if (!incident.length || incident.length < spec.lhs.minIncidentFaces) return null;

    if (spec.lhs.kind === "face") {
      const face = this.pickByAction(incident, spec.encoded.action, spec.lhs.faceSelector);
      if (!face) return null;
      const rotated = this.rotateFaceForAnchor(face, vertex, spec.rhs.rotation);
      return {
        kind: "face",
        context: { faces: incident },
        removeFaces: [[...face]],
        slots: { f0: rotated[0], f1: rotated[1], f2: rotated[2], anchor: vertex },
      };
    }

    if (spec.lhs.kind === "vertex") {
      const fan = this.bindVertexFan(vertex, { faces: incident }, spec);
      if (!fan) return null;
      return fan;
    }

    if (spec.lhs.kind === "pair") {
      const incidentPairs = this.surfacePairsWithFaces(vertex);
      const candidates = incidentPairs.filter(([pairKey, faces]) => !this.pairFacesAreRootFrameOnly(pairKey, faces));
      let selected = this.pickByAction(candidates, spec.encoded.action, spec.lhs.pairSelector);
      let context = { faces: incident, pairs: incidentPairs };
      if (!selected) {
        context = sharedContext?.full || this.buildLocalRewriteContext(vertex, spec.lhs.radius);
        if (sharedContext) sharedContext.full = context;
        const fallback = context.pairs.filter(([, faces]) => faces.length === 2);
        selected = this.pickByAction(fallback, spec.encoded.action, spec.lhs.pairSelector);
      }
      if (!selected) return null;
      const [pairKey, pairFaces] = selected;
      const dash = pairKey.indexOf("-");
      const a = Number(pairKey.slice(0, dash));
      const b = Number(pairKey.slice(dash + 1));
      const c = pairFaces[0].find((item) => item !== a && item !== b);
      const d = pairFaces[1].find((item) => item !== a && item !== b);
      if (c === undefined || d === undefined || c === d) return null;
      return {
        kind: "pair",
        context,
        pairKey,
        removeFaces: pairFaces.map((face) => [...face]),
        slots: { p0: a, p1: b, o0: c, o1: d, anchor: vertex },
      };
    }

    const context = sharedContext?.full || this.buildLocalRewriteContext(vertex, spec.lhs.radius);
    if (sharedContext) sharedContext.full = context;
    if (!context.faces.length) return null;
    if (spec.lhs.kind === "disk") {
      const disk = this.bindDiskPatch(vertex, context, spec);
      if (!disk) return null;
      return disk;
    }

    return null;
  }

  rotateFaceForAnchor(face, anchor, rotation = 0) {
    const ordered = [...face];
    const anchorIndex = ordered.indexOf(anchor);
    if (anchorIndex > 0) {
      ordered.push(...ordered.splice(0, anchorIndex));
    }
    for (let index = 0; index < rotation; index++) {
      ordered.push(ordered.shift());
    }
    return ordered;
  }

  bindVertexFan(vertex, context, spec) {
    if (this.rootFrameVertexIds.includes(vertex)) return null;
    const faces = context.faces.filter((face) => face.includes(vertex));
    if (faces.length < 3 || faces.length > 8) return null;
    const cycle = this.orderVertexFan(vertex, faces);
    if (!cycle) return null;
    return {
      kind: "vertex",
      context,
      removeFaces: faces.map((face) => [...face]),
      slots: { anchor: vertex, cycle },
    };
  }

  bindDiskPatch(vertex, context, spec) {
    const incident = context.faces.filter((face) => face.includes(vertex));
    const source = incident.length ? incident : context.faces;
    const start = this.pickByAction(source, spec.encoded.action, spec.lhs.faceSelector);
    if (!start) return null;
    const selected = new Map([[this.edgeKey(start), start]]);
    let frontier = [start];
    while (frontier.length && selected.size < spec.lhs.diskLimit) {
      const frontierPairs = new Set(frontier.flatMap((face) => this.edgePairKeys(face)));
      const next = context.faces.filter((face) => (
        !selected.has(this.edgeKey(face))
        && this.edgePairKeys(face).some((pairKey) => frontierPairs.has(pairKey))
      ));
      for (const face of next) {
        selected.set(this.edgeKey(face), face);
        if (selected.size >= spec.lhs.diskLimit) break;
      }
      frontier = next;
    }
    const faces = [...selected.values()].slice(0, spec.lhs.diskLimit);
    if (!faces.length || faces.length > 8) return null;
    return {
      kind: "disk",
      context,
      removeFaces: faces.map((face) => [...face]),
      slots: { anchor: vertex, faces },
    };
  }

  orderVertexFan(vertex, faces) {
    const adjacency = new Map();
    const faceByDirectedPair = new Map();
    for (const face of faces) {
      const pair = face.filter((item) => item !== vertex);
      if (pair.length !== 2) return null;
      const [a, b] = pair;
      if (!adjacency.has(a)) adjacency.set(a, new Set());
      if (!adjacency.has(b)) adjacency.set(b, new Set());
      adjacency.get(a).add(b);
      adjacency.get(b).add(a);
      faceByDirectedPair.set(`${a}-${b}`, face);
      faceByDirectedPair.set(`${b}-${a}`, face);
    }
    const starts = [...adjacency.keys()].sort((a, b) => a - b);
    if (starts.length !== faces.length || starts.some((item) => adjacency.get(item).size !== 2)) return null;
    const cycle = [starts[0]];
    let previous = null;
    let current = starts[0];
    while (cycle.length < starts.length) {
      const options = [...adjacency.get(current)].sort((a, b) => a - b).filter((item) => item !== previous);
      const next = options.find((item) => !cycle.includes(item)) ?? options[0];
      if (next === undefined || cycle.includes(next)) return null;
      previous = current;
      current = next;
      cycle.push(current);
    }
    if (!adjacency.get(cycle[cycle.length - 1]).has(cycle[0])) return null;
    for (let index = 0; index < cycle.length; index++) {
      const a = cycle[index];
      const b = cycle[(index + 1) % cycle.length];
      if (!faceByDirectedPair.has(`${a}-${b}`)) return null;
    }
    return cycle;
  }

  materializeRewriteCandidates(spec, binding) {
    const generic = this.materializeGenericRewriteCandidates(spec, binding);
    if (binding.kind === "vertex") return [...generic, ...this.materializeVertexRewriteCandidates(spec, binding)];
    if (binding.kind === "disk") return [...generic, ...this.materializeDiskRewriteCandidates(spec, binding)];
    if (binding.kind === "pair") return [...generic, ...this.materializePairRewriteCandidates(spec, binding)];
    return [...generic, ...this.materializeFaceRewriteCandidates(spec, binding)];
  }

  rewriteSlotPool(spec, binding) {
    if (binding.kind === "face") {
      return [binding.slots.f0, binding.slots.f1, binding.slots.f2];
    }
    if (binding.kind === "pair") {
      return [binding.slots.p0, binding.slots.p1, binding.slots.o0, binding.slots.o1];
    }
    if (binding.kind === "vertex") {
      return [binding.slots.anchor, ...binding.slots.cycle];
    }
    return [...new Set(binding.removeFaces.flat())];
  }

  materializeGenericRewriteCandidates(spec, binding) {
    const baseSlots = this.rewriteSlotPool(spec, binding);
    if (baseSlots.length < 3) return [];
    const allocationCount = Math.max(1, Math.min(4, 1 + (spec.bytes.action[3] % 4)));
    const allocations = Array.from({ length: allocationCount }, (_, index) => `x${index}`);
    const pool = [...baseSlots, ...allocations];
    const triangleCount = Math.max(2, Math.min(8, 2 + (spec.bytes.action[6] % 7)));
    const triangles = [];
    for (let index = 0; index < triangleCount; index++) {
      const a = pool[(spec.bytes.action[(index + 0) % spec.bytes.action.length] + index) % pool.length];
      const b = pool[(spec.bytes.action[(index + 2) % spec.bytes.action.length] + index * 2 + 1) % pool.length];
      const c = pool[(spec.bytes.action[(index + 5) % spec.bytes.action.length] + index * 3 + 2) % pool.length];
      triangles.push([a, b, c]);
    }
    const usedSlots = new Set();
    for (const tri of triangles) {
      for (const item of tri) {
        if (typeof item === "string") usedSlots.add(item);
      }
    }
    return [{
      kind: `${binding.kind}:generic`,
      removeFaces: binding.removeFaces,
      allocations: allocations.filter((slot) => usedSlots.has(slot)),
      triangles,
    }];
  }

  materializeFaceRewriteCandidates(spec, binding) {
    const { f0, f1, f2 } = binding.slots;
    const center = {
      kind: "face",
      removeFaces: binding.removeFaces,
      allocations: ["x0"],
      triangles: [
        [f0, f1, "x0"],
        [f1, f2, "x0"],
        [f2, f0, "x0"],
      ],
    };
    const twoVertex = {
      kind: "face",
      removeFaces: binding.removeFaces,
      allocations: ["x0", "x1"],
      triangles: [
        [f0, f1, "x0"],
        [f1, f2, "x0"],
        [f2, f0, "x1"],
        [f0, "x0", "x1"],
        [f2, "x1", "x0"],
      ],
    };
    if (spec.rhs.variant === 3) {
      return [
        {
          kind: "face",
          removeFaces: binding.removeFaces,
          allocations: ["x0"],
          triangles: [
            [f0, f1, "x0"],
            [f1, f2, "x0"],
          ],
        },
        center,
        twoVertex,
      ];
    }
    if (spec.rhs.allocated > 1 || spec.rhs.variant === 1) {
      return [twoVertex, center];
    }
    return [center, twoVertex];
  }

  materializeVertexRewriteCandidates(spec, binding) {
    const { anchor, cycle } = binding.slots;
    const slots = cycle.map((_, index) => `x${index}`);
    const triangles = [];
    for (let index = 0; index < cycle.length; index++) {
      const current = cycle[index];
      const next = cycle[(index + 1) % cycle.length];
      const x0 = slots[index];
      const x1 = slots[(index + 1) % slots.length];
      triangles.push([current, next, x1]);
      triangles.push([current, x1, x0]);
      triangles.push([anchor, x0, x1]);
    }
    return [
      {
        kind: "vertex",
        removeFaces: binding.removeFaces,
        allocations: slots,
        triangles,
      },
    ];
  }

  materializeDiskRewriteCandidates(spec, binding) {
    const split = {
      kind: "disk",
      removeFaces: binding.removeFaces,
      allocations: binding.removeFaces.map((_, index) => `x${index}`),
      triangles: [],
    };
    for (let index = 0; index < binding.removeFaces.length; index++) {
      const [a, b, c] = binding.removeFaces[index];
      const x = `x${index}`;
      split.triangles.push([a, b, x], [b, c, x], [c, a, x]);
    }
    return [split];
  }

  materializePairRewriteCandidates(spec, binding) {
    const { p0, p1, o0, o1 } = binding.slots;
    const flip = {
      kind: "pair",
      removeFaces: binding.removeFaces,
      allocations: [],
      triangles: [
        [o0, o1, p0],
        [o1, o0, p1],
      ],
    };
    const oneVertex = {
      kind: "pair",
      removeFaces: binding.removeFaces,
      allocations: ["x0"],
      triangles: [
        [p0, "x0", o0],
        ["x0", p1, o0],
        [p0, o1, "x0"],
        ["x0", o1, p1],
      ],
    };
    const twoVertex = {
      kind: "pair",
      removeFaces: binding.removeFaces,
      allocations: ["x0", "x1"],
      triangles: [
        [p0, "x0", o0],
        ["x0", p1, o0],
        [p0, o1, "x1"],
        ["x1", o1, p1],
        [p0, "x1", "x0"],
        ["x0", "x1", p1],
      ],
    };
    if (spec.rhs.variant === 2) return [flip, oneVertex, twoVertex];
    return spec.rhs.allocated > 1 && spec.rhs.variant % 2 === 1
      ? [twoVertex, oneVertex, flip]
      : [oneVertex, twoVertex, flip];
  }

  prevalidateRewriteCandidate(candidate) {
    return Boolean(this._analyzeRewriteCandidate(candidate));
  }

  _analyzeRewriteCandidate(candidate) {
    if (!candidate || !Array.isArray(candidate.triangles) || !Array.isArray(candidate.removeFaces)) {
      return null;
    }
    const usedSlots = new Set();
    for (const rawTri of candidate.triangles) {
      for (let i = 0; i < rawTri.length; i++) {
        if (typeof rawTri[i] === "string") usedSlots.add(rawTri[i]);
      }
    }
    const activeAllocations = (candidate.allocations || []).filter((slot) => usedSlots.has(slot));
    if (this.vertexInfo.size + activeAllocations.length > this.MAX_VERTICES) {
      this.capacityBlockedRequired = Math.max(this.capacityBlockedRequired, activeAllocations.length);
      return null;
    }

    const allocated = new Map();
    const addedVertices = [];
    for (let index = 0; index < activeAllocations.length; index++) {
      const id = this.maxVertexId + index + 1;
      allocated.set(activeAllocations[index], id);
      addedVertices.push(id);
    }
    const triangles = [];
    for (const rawTri of candidate.triangles) {
      const a = typeof rawTri[0] === "string" ? allocated.get(rawTri[0]) : rawTri[0];
      const b = typeof rawTri[1] === "string" ? allocated.get(rawTri[1]) : rawTri[1];
      const c = typeof rawTri[2] === "string" ? allocated.get(rawTri[2]) : rawTri[2];
      if (a === b || b === c || a === c || a === undefined || b === undefined || c === undefined) {
        return null;
      }
      triangles.push([a, b, c]);
    }
    if (triangles.length === 0) return null;

    const removeKeys = new Set();
    for (const face of candidate.removeFaces) {
      const key = this.edgeKey(face);
      if (!this.faceByKey.has(key)) return null;
      removeKeys.add(key);
    }

    const nextKeys = new Set();
    for (let i = 0; i < triangles.length; i++) {
      const key = this.edgeKey(triangles[i]);
      if (nextKeys.has(key)) return null;
      if (!removeKeys.has(key) && this.edgeByKey.has(key)) return null;
      nextKeys.add(key);
    }

    if (nextKeys.size === removeKeys.size) {
      let identical = true;
      for (const key of nextKeys) {
        if (!removeKeys.has(key)) {
          identical = false;
          break;
        }
      }
      if (identical) return null;
    }

    const localConfig = this.getLocalTopologyConfig();
    const pairOld = new Map();
    const pairNew = new Map();
    const pairEndpoints = new Map();
    const bumpPair = (u, v, delta) => {
      const a = u < v ? u : v;
      const b = u < v ? v : u;
      const pairKey = `${a}-${b}`;
      let cur = pairNew.get(pairKey);
      if (cur === undefined) {
        cur = this.facesByPair.get(pairKey)?.size || 0;
        pairOld.set(pairKey, cur);
        pairEndpoints.set(pairKey, [a, b]);
      }
      pairNew.set(pairKey, cur + delta);
    };
    for (const face of candidate.removeFaces) {
      bumpPair(face[0], face[1], -1);
      bumpPair(face[0], face[2], -1);
      bumpPair(face[1], face[2], -1);
    }
    for (let i = 0; i < triangles.length; i++) {
      const tri = triangles[i];
      bumpPair(tri[0], tri[1], 1);
      bumpPair(tri[0], tri[2], 1);
      bumpPair(tri[1], tri[2], 1);
    }

    const neighborDelta = new Map();
    const closedDelta = new Map();
    const openDelta = new Map();
    const maxPairIncidence = localConfig.maxPairIncidence ?? 2;
    const maxVertexNeighbors = localConfig.maxVertexNeighbors ?? Infinity;
    const maxOpenPairs = localConfig.maxOpenPairs ?? Infinity;
    const maxClosedPairs = localConfig.maxClosedPairs ?? Infinity;
    const requireClosedSurface = Boolean(localConfig.requireClosedSurface);

    for (const [pairKey, nextCount] of pairNew.entries()) {
      if (localConfig.enabled) {
        if (nextCount < 0 || nextCount > maxPairIncidence) return null;
        if (requireClosedSurface && nextCount !== 0 && nextCount !== 2) return null;
      }
      const prevCount = pairOld.get(pairKey);
      if (prevCount === nextCount) continue;
      const [a, b] = pairEndpoints.get(pairKey);
      const nDelta = (nextCount > 0 ? 1 : 0) - (prevCount > 0 ? 1 : 0);
      if (nDelta !== 0) {
        neighborDelta.set(a, (neighborDelta.get(a) || 0) + nDelta);
        neighborDelta.set(b, (neighborDelta.get(b) || 0) + nDelta);
      }
      const cDelta = (nextCount === 2 ? 1 : 0) - (prevCount === 2 ? 1 : 0);
      if (cDelta !== 0) {
        closedDelta.set(a, (closedDelta.get(a) || 0) + cDelta);
        closedDelta.set(b, (closedDelta.get(b) || 0) + cDelta);
      }
      const oDelta = (nextCount === 1 ? 1 : 0) - (prevCount === 1 ? 1 : 0);
      if (oDelta !== 0) {
        openDelta.set(a, (openDelta.get(a) || 0) + oDelta);
        openDelta.set(b, (openDelta.get(b) || 0) + oDelta);
      }
    }

    if (localConfig.enabled) {
      if ((localConfig.maxHyperedgeSize ?? Infinity) < 3) return null;
      for (const [vertex, dNeighbors] of neighborDelta.entries()) {
        const baseNeighbors = this.vertexInfo.get(vertex)?.neighbors.size || 0;
        if (baseNeighbors + dNeighbors > maxVertexNeighbors) return null;
      }
      if (Number.isFinite(maxClosedPairs)) {
        for (const [vertex, dClosed] of closedDelta.entries()) {
          if (dClosed <= 0) continue;
          const info = this.vertexInfo.get(vertex);
          let baseClosed = 0;
          if (info) {
            for (const c of info.edgeTypes.values()) if (c === 2) baseClosed++;
          }
          if (baseClosed + dClosed > maxClosedPairs) return null;
        }
      }
      if (Number.isFinite(maxOpenPairs)) {
        for (const [vertex, dOpen] of openDelta.entries()) {
          if (dOpen <= 0) continue;
          const info = this.vertexInfo.get(vertex);
          let baseOpen = 0;
          if (info) {
            for (const c of info.edgeTypes.values()) if (c === 1) baseOpen++;
          }
          if (baseOpen + dOpen > maxOpenPairs) return null;
        }
      }
    }

    return {
      added: addedVertices,
      rhsFaces: triangles.length,
      triangles,
      neighborDelta,
      pairNew,
      pairEndpoints,
    };
  }

  evaluateRewriteCandidate(candidate, anchorVertex, spec, context = null, order = 0) {
    const analysis = this._analyzeRewriteCandidate(candidate);
    if (!analysis) return null;

    const affected = new Set([anchorVertex]);
    for (const face of candidate.removeFaces || []) {
      affected.add(face[0]);
      affected.add(face[1]);
      affected.add(face[2]);
    }
    for (const added of analysis.added) affected.add(added);
    const seedAffected = [...affected];
    for (let i = 0; i < seedAffected.length; i++) {
      const info = this.vertexInfo.get(seedAffected[i]);
      if (!info) continue;
      for (const neighbor of info.neighbors) affected.add(neighbor);
    }
    for (const [pairKey, nextCount] of analysis.pairNew.entries()) {
      if (nextCount <= 0) continue;
      const [a, b] = analysis.pairEndpoints.get(pairKey);
      if (affected.has(a)) affected.add(b);
      if (affected.has(b)) affected.add(a);
    }

    const result = {
      added: analysis.added,
      removed: [],
      changed: true,
      rhsFaces: analysis.rhsFaces,
    };
    return {
      candidate,
      order,
      score: this.scoreRewriteCandidate(candidate, result, affected, spec, context, null, analysis.neighborDelta),
    };
  }

  scoreRewriteCandidate(candidate, result, affected, spec, context = null, touchedEdges = null, neighborDelta = null) {
    const descriptor = Array.isArray(context?.descriptorBytes) ? context.descriptorBytes : [];
    const byte = (index) => Math.max(0, Math.min(255, Number(descriptor[index]) || 0)) / 255;
    const reactivity = byte(2);
    const energy = byte(3);
    const transfer = byte(4);
    const permeability = byte(5);
    const stability = byte(6);
    const mass = byte(7);
    const kind = String(candidate.kind || "");
    const added = result.added?.length || 0;
    const removedFaces = candidate.removeFaces?.length || 0;
    const rhsFaces = result.rhsFaces || candidate.triangles?.length || 0;
    const targetCurvature = Number(context?.targetCurvature ?? context?.rewriteDescriptor?.targetCurvature);
    const idealValence = Number.isFinite(targetCurvature) && Math.abs(targetCurvature) > 0.15
      ? Math.max(4.5, Math.min(7.8, 6 - targetCurvature * 2.4))
      : 6;
    let valenceScore = 0;
    let valenceCount = 0;
    let overboundPenalty = 0;
    const localConfig = this.getLocalTopologyConfig();
    const checkOverbound = !localConfig.enabled || (localConfig.maxPairIncidence ?? 2) > 2;
    if (checkOverbound && !neighborDelta) {
      const pairCounts = this.collectSurfacePairCounts(touchedEdges || this.getEdgesTouchingVerticesRaw(affected));
      for (const [pairKey, count] of pairCounts.entries()) {
        if (count <= 2) continue;
        const dash = pairKey.indexOf("-");
        const a = Number(pairKey.slice(0, dash));
        const b = Number(pairKey.slice(dash + 1));
        if (affected.has(a)) overboundPenalty++;
        if (affected.has(b)) overboundPenalty++;
      }
    }
    for (const vertex of affected) {
      const info = this.vertexInfo.get(vertex);
      const baseSize = info ? info.neighbors.size : 0;
      const size = neighborDelta ? baseSize + (neighborDelta.get(vertex) || 0) : baseSize;
      if (size <= 0 && !info) continue;
      valenceScore += Math.max(0, 1 - Math.abs(size - idealValence) / 6);
      valenceCount++;
    }
    valenceScore = valenceCount ? valenceScore / valenceCount : 0;
    const broadGain = Math.max(0, rhsFaces - removedFaces) / Math.max(1, added + 1);
    const broadScore = Math.min(1, broadGain / 3);
    const spikePenalty = added > 0 && rhsFaces <= added + 2 ? 0.22 : 0;
    const rootStress = (candidate.removeFaces || []).some((face) => face.some((vertex) => this.rootFrameVertexIds.includes(vertex))) ? 0.08 : 0;
    const familyBias = (
      (kind.includes("disk") ? (transfer + permeability) * 0.10 : 0)
      + (kind.includes("vertex") ? stability * 0.08 : 0)
      + (kind.includes("generic") ? (reactivity + energy) * 0.05 : 0)
      + (added > 1 ? mass * 0.05 : 0)
    );
    const requestedBias = kind.startsWith(spec?.lhs?.kind || "") ? 0.45 : 0;
    const expectedAdded = spec?.rhs?.variant === 2 ? 0
      : spec?.rhs?.variant === 1 ? Math.max(2, spec?.rhs?.allocated || 0)
        : (spec?.rhs?.allocated || added);
    const allocationPenalty = Math.abs(added - expectedAdded) * 0.45;

    const curvatureSteering = Number.isFinite(targetCurvature) && targetCurvature !== 0
      ? targetCurvature * (added > 0 ? 0.16 : -0.14) * ((kind.includes("face") || kind.includes("disk")) ? 1 : -0.75)
      : 0;
    const anisotropy = Number(context?.anisotropy ?? context?.rewriteDescriptor?.anisotropy);
    const anisoStrength = Number.isFinite(anisotropy) ? Math.min(1, Math.abs(anisotropy)) : 0;
    const isDirectionalSplit = kind.includes("face") || kind.includes("pair");
    const divisionAngle = context?.divisionAngle ?? context?.rewriteDescriptor?.divisionAngle;
    const directionalPhase = (spec?.rhs?.rotation || 0) * 2.0943951
      + (spec?.lhs?.faceSelector || 0) * 0.1745329
      + rhsFaces * 0.5235988
      + removedFaces * 0.3490658;
    const angleCos = Number.isFinite(divisionAngle) ? Math.cos(divisionAngle - directionalPhase) : 0;
    const angleSteering = Number.isFinite(divisionAngle)
      ? (0.05 + (isDirectionalSplit ? anisoStrength * 0.14 : anisoStrength * 0.04)) * angleCos
      : 0;
    const anisotropySplitBoost = isDirectionalSplit && anisoStrength > 0.1
      ? anisoStrength * (0.08 + Math.max(0, angleCos) * 0.10)
      : 0;

    return (
      valenceScore * (0.42 + stability * 0.10)
      + broadScore * (0.28 + mass * 0.10)
      + Math.min(1, rhsFaces / 8) * (0.08 + reactivity * 0.06 + energy * 0.04)
      + familyBias
      + requestedBias
      + curvatureSteering
      + angleSteering
      + anisotropySplitBoost
      - spikePenalty
      - allocationPenalty
      - Math.min(0.25, overboundPenalty * 0.04)
      - rootStress
    );
  }

  tryRewriteCandidate(candidate, anchorVertex) {
    this.beginTransaction();
    const affected = new Set([anchorVertex]);
    for (const face of candidate.removeFaces || []) {
      for (const vertex of face) affected.add(vertex);
    }
    const result = this.applyRewriteCandidate(candidate);
    if (!this.hasTopologyChange(result)) {
      this.rollbackTransaction();
      return { added: [], removed: [] };
    }
    for (const added of result.added || []) affected.add(added);
    const seedAffected = [...affected];
    for (let i = 0; i < seedAffected.length; i++) {
      const info = this.vertexInfo.get(seedAffected[i]);
      if (!info) continue;
      for (const neighbor of info.neighbors) affected.add(neighbor);
    }
    const validation = this.validateLocalTopology(affected, this.getEdgesTouchingVerticesRaw(affected));
    if (!validation.valid) {
      this.rollbackTransaction();
      return { added: [], removed: [] };
    }
    this.commitTransaction();
    return result;
  }

  applyRewriteCandidate(candidate) {
    const usedSlots = new Set();
    for (const tri of candidate.triangles || []) {
      for (const item of tri) {
        if (typeof item === "string") usedSlots.add(item);
      }
    }
    const activeAllocations = (candidate.allocations || []).filter((slot) => usedSlots.has(slot));
    if (this.vertexInfo.size + activeAllocations.length > this.MAX_VERTICES) {
      this.capacityBlockedRequired = Math.max(this.capacityBlockedRequired, activeAllocations.length);
      return { added: [], removed: [] };
    }

    const allocated = new Map(activeAllocations.map((slot, index) => [slot, this.maxVertexId + index + 1]));
    const resolve = (item) => typeof item === "string" ? allocated.get(item) : item;
    const triangles = candidate.triangles.map((triangle) => triangle.map(resolve));
    if (triangles.some((triangle) => new Set(triangle).size !== 3)) return { added: [], removed: [] };

    const removeKeys = new Set(candidate.removeFaces.map((face) => this.edgeKey(face)));
    const nextKeys = new Set();
    for (const triangle of triangles) {
      const key = this.edgeKey(triangle);
      if (nextKeys.has(key)) return { added: [], removed: [] };
      if (!removeKeys.has(key) && this.edgeExists(triangle)) return { added: [], removed: [] };
      nextKeys.add(key);
    }

    for (const face of candidate.removeFaces) this.removeEdge(face);
    for (const triangle of triangles) this.addEdge(triangle);
    return {
      added: [...allocated.values()],
      removed: [],
      changed: true,
      operation: "graph-rewrite-r4",
      lhs: candidate.kind,
      rhsFaces: triangles.length,
    };
  }

  buildLocalRewriteContext(vertex, radius = 1) {
    const incident = this.facesForVertex(vertex);
    if (!incident.length || radius <= 0) {
      return {
        faces: incident,
        vertices: new Set(incident.flat()),
        pairs: this.surfacePairsWithFaces(vertex),
      };
    }

    const selected = new Map(incident.map((face) => [this.edgeKey(face), face]));
    let frontier = incident;
    for (let depth = 0; depth < radius; depth++) {
      const next = [];
      const nextKeys = new Set();
      for (const face of frontier) {
        for (const pairKey of this.edgePairKeys(face)) {
          for (const neighborKey of this.facesByPair.get(pairKey) || []) {
            if (selected.has(neighborKey) || nextKeys.has(neighborKey)) continue;
            const neighbor = this.faceForKey(neighborKey);
            if (!neighbor) continue;
            nextKeys.add(neighborKey);
            next.push(neighbor);
          }
        }
      }
      for (const face of next) selected.set(this.edgeKey(face), face);
      frontier = next;
      if (!frontier.length) break;
    }

    const localFaces = [...selected.entries()]
      .sort(([left], [right]) => fastIdCompare(left, right))
      .map(([, face]) => face);
    const vertices = new Set(localFaces.flat());
    return {
      faces: localFaces,
      vertices,
      pairs: this.surfacePairsWithFaces(null, localFaces),
    };
  }

  hasTopologyChange(result) {
    return Boolean(
      (result?.added?.length || 0) > 0
      || (result?.removed?.length || 0) > 0
      || result?.changed
    );
  }

  seedClosedSurface(vertex) {
    if (this.vertexInfo.size + 3 > this.MAX_VERTICES) {
      this.capacityBlockedRequired = Math.max(this.capacityBlockedRequired, 3);
      return { added: [], removed: [] };
    }
    const a = this.allocateVertex();
    const b = this.allocateVertex();
    const c = this.allocateVertex();
    this.addEdge([vertex, a, b]);
    this.addEdge([vertex, a, c]);
    this.addEdge([vertex, b, c]);
    this.addEdge([a, b, c]);
    if (this.rootFrameVertexIds.length === 1 && this.rootFrameVertexIds[0] === vertex) {
      this.rootFrameVertexIds = [vertex, a, b, c];
    }
    return { added: [a, b, c], removed: [] };
  }

  rootFramePosition(id) {
    const index = this.rootFrameVertexIds.indexOf(id);
    if (index < 0) return null;
    const edgeLength = Math.max(1, Number(this.getLocalTopologyConfig().rootFrameEdgeLength) || 10);
    const positions = [
      { x: 0, y: 0, z: 0 },
      { x: edgeLength, y: 0, z: 0 },
      { x: edgeLength * 0.5, y: edgeLength * Math.sqrt(3) * 0.5, z: 0 },
      { x: edgeLength * 0.5, y: edgeLength * Math.sqrt(3) / 6, z: edgeLength * Math.sqrt(2 / 3) },
    ];
    return positions[index] || null;
  }

  surfacePairsWithFaces(vertex = null, faces = null) {
    const entries = new Map();
    if (!faces && vertex !== null) {
      for (const face of this.facesForVertex(vertex)) {
        for (const pairKey of this.edgePairKeys(face)) {
          if (!entries.has(pairKey)) entries.set(pairKey, this.facesForPair(pairKey));
        }
      }
      return [...entries.entries()]
        .filter(([pairKey, faces]) => faces.length === 2 && pairKey.split("-").map(Number).includes(vertex))
        .sort(([a], [b]) => fastIdCompare(a, b));
    }

    const sourceFaces = faces || this.surfaceFaces();
    for (const face of sourceFaces) {
      for (const pairKey of this.edgePairKeys(face)) {
        if (!entries.has(pairKey)) entries.set(pairKey, []);
        entries.get(pairKey).push(face);
      }
    }
    return [...entries.entries()]
      .filter(([pairKey, faces]) => faces.length === 2 && (vertex === null || pairKey.split("-").map(Number).includes(vertex)))
      .sort(([a], [b]) => fastIdCompare(a, b));
  }

  pairFacesAreRootFrameOnly(pairKey, faces) {
    const vertices = new Set(pairKey.split("-").map(Number));
    for (const face of faces || []) {
      for (const vertex of face) vertices.add(vertex);
    }
    return vertices.size > 0 && [...vertices].every((vertex) => this.rootFrameVertexIds.includes(vertex));
  }

  applyProceduralRule({ id, match, action, context = null }) {
    if (this.matchVertex(id, match)) {
      if (String(action).startsWith("R4R")) {
        return this.executeAction(id, action, match, context);
      }
      this.beginTransaction();
      const affected = this.getAffectedVertices(id);
      const result = this.executeAction(id, action, match, context);
      if (this.getLocalTopologyConfig().mode !== "closedSurface") {
        this.autoCloseSurface(result);
      }
      for (const added of result.added || []) affected.add(added);
      for (const vertex of [...affected]) {
        for (const neighbor of this.getVertexInfo(vertex).neighbors) affected.add(neighbor);
      }

      const validation = this.validateLocalTopology(affected, this.getEdgesTouchingVertices(affected));
      if (!validation.valid) {
        this.rollbackTransaction();
        return {
          added: [],
          removed: [],
          constrained: true,
          constraintReason: validation.reason,
        };
      }
      this.commitTransaction();
      return result;
    }
    return { added: [], removed: [] };
  }

  getAffectedVertices(vertex) {
    const affected = new Set([vertex]);
    const info = this.getVertexInfo(vertex);
    for (const neighbor of info.neighbors) affected.add(neighbor);
    return affected;
  }

  getLocalTopologyConfig() {
    return config.hypergraph?.localTopology || {};
  }

  getEdgesTouchingVerticesRaw(vertices) {
    const seen = new Set();
    const edges = [];
    for (const vertex of vertices) {
      const keys = this.edgesByVertex.get(vertex);
      if (!keys) continue;
      for (const key of keys) {
        if (seen.has(key)) continue;
        seen.add(key);
        const edge = this.edgeByKey.get(key);
        if (edge) edges.push(edge);
      }
    }
    return edges;
  }

  getEdgesTouchingVertices(vertices) {
    const vertexSet = vertices instanceof Set ? vertices : new Set(vertices);
    const keys = new Set();
    for (const vertex of vertexSet) {
      for (const key of this.edgesByVertex.get(vertex) || []) keys.add(key);
    }
    return [...keys].sort(fastIdCompare)
      .map((key) => this.edgeByKey.get(key))
      .filter(Boolean)
      .map((edge) => [...edge]);
  }

  validateLocalTopology(vertices = this.getAllVertices(), touchedEdges = null) {
    const localConfig = this.getLocalTopologyConfig();
    if (!localConfig.enabled) return { valid: true };

    const {
      maxPairIncidence = 2,
      maxVertexNeighbors = Infinity,
      maxOpenPairs = Infinity,
      maxClosedPairs = Infinity,
      maxHyperedgeSize = Infinity,
      allowBinaryEdges = true,
      mode = "raw",
      requireClosedSurface = false,
      autoCloseIsolatedTriangles = false,
      requireSingleRootSurface = false,
    } = localConfig;

    const edgesToCheck = touchedEdges || [...this.edges].map((edge) => this.edgeArray(edge));
    for (let i = 0; i < edgesToCheck.length; i++) {
      const edge = edgesToCheck[i];
      const edgeSize = edge.length;
      if (edgeSize > maxHyperedgeSize) {
        return { valid: false, reason: `hyperedge-size>${maxHyperedgeSize}` };
      }
      if (!allowBinaryEdges && edgeSize < 3) {
        return { valid: false, reason: "binary-edge" };
      }
      if (mode === "closedSurface" && edgeSize === 2) {
        return { valid: false, reason: "binary-edge" };
      }
    }

    if (requireClosedSurface) {
      for (let i = 0; i < edgesToCheck.length; i++) {
        const edge = edgesToCheck[i];
        if (edge.length !== 3) continue;
        const v0 = edge[0];
        const v1 = edge[1];
        const v2 = edge[2];
        const inc01 = this.facesByPair.get(v0 < v1 ? `${v0}-${v1}` : `${v1}-${v0}`)?.size || 0;
        if (inc01 !== 2) return { valid: false, reason: `surface-pair-incidence!=2:${inc01}` };
        const inc02 = this.facesByPair.get(v0 < v2 ? `${v0}-${v2}` : `${v2}-${v0}`)?.size || 0;
        if (inc02 !== 2) return { valid: false, reason: `surface-pair-incidence!=2:${inc02}` };
        const inc12 = this.facesByPair.get(v1 < v2 ? `${v1}-${v2}` : `${v2}-${v1}`)?.size || 0;
        if (inc12 !== 2) return { valid: false, reason: `surface-pair-incidence!=2:${inc12}` };
      }
    }

    if (requireSingleRootSurface && !touchedEdges) {
      const surface = this.validateSingleRootSurface();
      if (!surface.valid) return surface;
    }

    for (const vertex of vertices) {
      const info = this.vertexInfo.get(vertex);
      if (!info) continue;
      if (info.neighbors.size > maxVertexNeighbors) {
        return { valid: false, reason: `neighbors>${maxVertexNeighbors}` };
      }
      let openPairs = 0;
      let closedPairs = 0;
      let maxIncidence = 0;
      for (const count of info.edgeTypes.values()) {
        if (count === 1) openPairs++;
        else if (count === 2) closedPairs++;
        if (count > maxIncidence) maxIncidence = count;
      }
      if (openPairs > maxOpenPairs) {
        return { valid: false, reason: `open-pairs>${maxOpenPairs}` };
      }
      if (closedPairs > maxClosedPairs) {
        return { valid: false, reason: `closed-pairs>${maxClosedPairs}` };
      }
      if (maxIncidence > maxPairIncidence) {
        return { valid: false, reason: `pair-incidence>${maxPairIncidence}` };
      }
    }

    return { valid: true };
  }

  validateSingleRootSurface() {
    const faces = this.surfaceFaces();
    if (faces.length === 0) return { valid: true };
    const rootFaces = faces.filter((face) => face.includes(0));
    if (rootFaces.length === 0) return { valid: false, reason: "surface-without-root" };

    const faceKeys = new Map(faces.map((face) => [this.edgeKey(face), face]));
    const pairToFaces = new Map();
    for (const face of faces) {
      const faceKey = this.edgeKey(face);
      for (const pairKey of this.edgePairKeys(face)) {
        if (!pairToFaces.has(pairKey)) pairToFaces.set(pairKey, []);
        pairToFaces.get(pairKey).push(faceKey);
      }
    }

    const start = this.edgeKey(rootFaces[0]);
    const visited = new Set();
    const stack = [start];
    while (stack.length) {
      const faceKey = stack.pop();
      if (visited.has(faceKey)) continue;
      visited.add(faceKey);
      const face = faceKeys.get(faceKey);
      for (const pairKey of this.edgePairKeys(face)) {
        for (const next of pairToFaces.get(pairKey) || []) {
          if (!visited.has(next)) stack.push(next);
        }
      }
    }

    return visited.size === faces.length
      ? { valid: true }
      : { valid: false, reason: "surface-components>1" };
  }

  autoCloseSurface(result) {
    const localConfig = this.getLocalTopologyConfig();
    if (!localConfig.enabled || !localConfig.requireClosedSurface || !localConfig.autoCloseIsolatedTriangles) {
      return result;
    }

    const addedVertices = new Set(result.added || []);
    const touchedEdges = this.getEdgesTouchingVertices(addedVertices);
    if (touchedEdges.length === 0) return result;

    for (const edge of touchedEdges) {
      if (edge.length !== 3) continue;
      if (!edge.some((vertex) => addedVertices.has(vertex))) continue;
      const pairKeys = this.edgePairKeys(edge);
      if (!pairKeys.every((pairKey) => this.localSurfacePairCount(pairKey) === 1)) continue;
      if (this.vertexInfo.size + 1 > this.MAX_VERTICES) continue;

      const cap = this.allocateVertex();
      result.added = result.added || [];
      result.added.push(cap);
      const [a, b, c] = edge;
      for (const capEdge of [[a, b, cap], [a, c, cap], [b, c, cap]]) {
        if (!this.addEdge(capEdge)) continue;
      }
    }

    return result;
  }

  edgePairKeys(edge) {
    const vertices = this.edgeArray(edge);
    if (vertices.length === 3) {
      return [
        pairKeyFromVertices(vertices[0], vertices[1]),
        pairKeyFromVertices(vertices[0], vertices[2]),
        pairKeyFromVertices(vertices[1], vertices[2]),
      ];
    }
    const pairs = [];
    for (let i = 0; i < vertices.length; i++) {
      for (let j = i + 1; j < vertices.length; j++) {
        const a = Math.min(vertices[i], vertices[j]);
        const b = Math.max(vertices[i], vertices[j]);
        pairs.push(`${a}-${b}`);
      }
    }
    return pairs;
  }

  collectSurfacePairCounts(edges) {
    const counts = new Map();
    for (const edge of edges) {
      if (edge.length !== 3) continue;
      for (const pairKey of this.edgePairKeys(edge)) {
        counts.set(pairKey, (counts.get(pairKey) || 0) + 1);
      }
    }
    return counts;
  }

  updateVertexInfo(edge, delta) {
    const vertices = Array.isArray(edge) ? edge : Array.from(edge);
    const len = vertices.length;

    for (let i = 0; i < len; i++) {
      const v1 = vertices[i];
      let info = this.vertexInfo.get(v1);
      if (!info) {
        info = { neighbors: new Set(), edgeTypes: new Map() };
        this.vertexInfo.set(v1, info);
      }

      for (let j = 0; j < len; j++) {
        if (i === j) continue;
        const v2 = vertices[j];
        if (v1 === v2) continue;
        const edgeKey = v1 < v2 ? `${v1}-${v2}` : `${v2}-${v1}`;

        if (delta > 0) {
          info.neighbors.add(v2);
          info.edgeTypes.set(edgeKey, (info.edgeTypes.get(edgeKey) || 0) + 1);
        } else {
          const prevCount = info.edgeTypes.get(edgeKey);
          if (prevCount !== undefined) {
            const newCount = prevCount - 1;
            if (newCount > 0) {
              info.edgeTypes.set(edgeKey, newCount);
            } else {
              info.edgeTypes.delete(edgeKey);
              info.neighbors.delete(v2);
            }
          }
        }
      }
      if (delta < 0 && info.neighbors.size === 0 && info.edgeTypes.size === 0) {
        this.vertexInfo.delete(v1);
      }
    }
  }

  rebuildVertexInfo() {
    this.vertexInfo = new Map();
    this.maxVertexId = 0;
    for (const edge of this.edges) {
      for (const vertex of this.edgeArray(edge)) {
        this.maxVertexId = Math.max(this.maxVertexId, vertex);
      }
      this.updateVertexInfo(edge, 1);
    }
  }

  rebuildIndexes() {
    this.vertexInfo = new Map();
    this.edgeByKey = new Map();
    this.faceByKey = new Map();
    this.edgesByVertex = new Map();
    this.facesByVertex = new Map();
    this.facesByPair = new Map();
    this._surfaceFaceKeysSorted = [];
    this._surfaceFaceKeysDirty = true;
    this._orientedSurfaceCache = null;
    this.maxVertexId = 0;
    for (const edge of this.edges) {
      const edgeArray = this.edgeArray(edge);
      for (const vertex of edgeArray) {
        this.maxVertexId = Math.max(this.maxVertexId, vertex);
      }
      this.updateVertexInfo(edgeArray, 1);
      this.indexEdge(edgeArray, 1);
    }
  }

  getVertexInfo(vertex) {
    return (
      this.vertexInfo.get(vertex) || {
        neighbors: new Set(),
        edgeTypes: new Map(),
      }
    );
  }

  normalizeEdge(edgeArray) {
    if (Array.isArray(edgeArray)) {
      const len = edgeArray.length;
      if (len === 3) {
        let a = edgeArray[0];
        let b = edgeArray[1];
        let c = edgeArray[2];
        if (a !== b && a !== c && b !== c) {
          if (a > b) { const t = a; a = b; b = t; }
          if (b > c) { const t = b; b = c; c = t; }
          if (a > b) { const t = a; a = b; b = t; }
          return [a, b, c];
        }
      } else if (len === 2) {
        const a = edgeArray[0];
        const b = edgeArray[1];
        if (a !== b) return a < b ? [a, b] : [b, a];
        return [a];
      } else if (len === 1) {
        return [edgeArray[0]];
      }
    }
    return [...new Set(edgeArray)].sort((a, b) => a - b);
  }

  getAllVertices() {
    return [...this.vertexInfo.keys()].sort((a, b) => a - b);
  }

  removeVertex(vertex) {
    if (this.getLocalTopologyConfig().allowVertexRemoval === false) {
      return { removed: [] };
    }
    if (vertex === 0) {
      return { removed: [] };
    }

    const removedVertices = new Set([vertex]); // Track removed vertices

    // Remove edges that contain the vertex and update vertexInfo
    for (const key of [...(this.edgesByVertex.get(vertex) || [])]) {
      const edge = this.edgeByKey.get(key);
      if (edge) {
        this.removeEdge(edge);
      }
    }

    // Find all connected vertices starting from vertex 0
    const connectedVertices = this.vertexInfo.has(0)
      ? this.getConnectedVertices(0)
      : new Set();

    // Get all vertices in the graph
    const allVertices = new Set(this.getAllVertices());

    // Find and remove loose (disconnected) vertices
    for (const v of allVertices) {
      if (!connectedVertices.has(v)) {
        removedVertices.add(v);
        for (const key of [...(this.edgesByVertex.get(v) || [])]) {
          const edge = this.edgeByKey.get(key);
          if (edge) {
            this.removeEdge(edge);
          }
        }
        this.vertexInfo.delete(v);
      }
    }

    // Finally, remove the deleted vertex from vertexInfo
    this.vertexInfo.delete(vertex);

    return { removed: Array.from(removedVertices) };
  }

  getConnectedVertices(startVertex) {
    const visited = new Set();
    const stack = [startVertex];

    while (stack.length > 0) {
      const vertex = stack.pop();
      if (!visited.has(vertex)) {
        visited.add(vertex);
        for (const neighbor of this.getVertexInfo(vertex).neighbors) {
          if (!visited.has(neighbor)) stack.push(neighbor);
        }
      }
    }

    return visited;
  }

  applyRule(ruleIndex) {
    if (ruleIndex < 0 || ruleIndex >= Hypergraph.rules.length) return;

    const rule = Hypergraph.rules[ruleIndex];
    const match = rule.patternFunc(this.edges);

    if (!match) return;

    rule.transformFunc(this, match);
    this.rebuildVertexInfo();
  }

  toGraphData() {
    // Step 1: Collect all unique node IDs
    const uniqueNodeIds = new Set();
    this.edges.forEach((edge) =>
      edge.forEach((nodeId) => uniqueNodeIds.add(nodeId))
    );

    // Step 2: Create the nodes array and an ID-to-index map
    const nodes = Array.from(uniqueNodeIds)
      .sort((a, b) => a - b)
      .map((id) => ({ id }));
    for (const node of nodes) {
      const fixed = this.rootFramePosition(node.id);
      if (!fixed) continue;
      const fixedCount = Math.max(1, Number(this.getLocalTopologyConfig().rootFrameFixedVertexCount) || 1);
      const shouldFix = this.rootFrameVertexIds.indexOf(node.id) >= 0
        && this.rootFrameVertexIds.indexOf(node.id) < fixedCount;
      node.x = fixed.x;
      node.y = fixed.y;
      node.z = fixed.z;
      node.rootFrame = true;
      if (shouldFix) {
        node.fx = fixed.x;
        node.fy = fixed.y;
        node.fz = fixed.z;
      }
    }
    const nodeIdToIndex = new Map(nodes.map((node, index) => [node.id, index]));

    // Step 3: Generate both links and indices
    const links = [];
    const linkKeys = new Set();
    const indices = [];

    for (const edge of this.edges) {
      const edgeArray = this.edgeArray(edge).sort((a, b) => a - b);

      // Create links for graph edges
      for (let i = 0; i < edgeArray.length; i++) {
        for (let j = i + 1; j < edgeArray.length; j++) {
          const source = edgeArray[i];
          const target = edgeArray[j];
          const key = `${source}-${target}`;
          if (!linkKeys.has(key)) {
            linkKeys.add(key);
            links.push({ source, target });
          }
        }
      }

    }

    for (const face of this.orientedSurfaceFaces()) {
      const index0 = nodeIdToIndex.get(face[0]);
      const index1 = nodeIdToIndex.get(face[1]);
      const index2 = nodeIdToIndex.get(face[2]);
      if (
        index0 !== undefined &&
        index1 !== undefined &&
        index2 !== undefined
      ) {
        indices.push(index0, index1, index2);
      }
    }

    return { nodes, links, indices };
  }

  static rules = [
    // Shared Vertex Rule: Finds a common vertex and expands it
    {
      patternFunc: (edges) => {
        const vertices = new Map();
        for (const edge of edges) {
          for (const v of edge) {
            vertices.set(v, (vertices.get(v) || 0) + 1);
          }
        }
        return (
          [...vertices.entries()].find(([_, count]) => count > 1)?.[0] || null
        );
      },
      transformFunc: (graph, sharedVertex) => {
        if (!sharedVertex) return;

        let newVertex = Math.max(...graph.getAllVertices()) + 1;
        const newEdges = new Set([...graph.edges]);

        for (const edge of graph.edges) {
          if (graph.edgeIncludes(edge, sharedVertex)) {
            newEdges.add(graph.normalizeEdge([...edge, newVertex])); // Expanding edge with new vertex
          }
        }
        graph.edges = newEdges;
      },
    },

    // Edge Expansion Rule: Adds a new vertex to every edge
    {
      patternFunc: () => true, // Always applicable
      transformFunc: (graph) => {
        let newEdges = new Set();
        let maxVertex = Math.max(...graph.getAllVertices()) + 1;

        for (const edge of graph.edges) {
          newEdges.add(graph.normalizeEdge([...graph.edgeArray(edge), maxVertex++])); // Expands every edge uniquely
        }
        graph.edges = newEdges;
      },
    },

    // Hyperedge with one open (unique) edge split into two connected hyperedges
    {
      patternFunc: (hyperedges) => {
        const getEdges = (he) => {
          const edges = [];
          for (let i = 0; i < he.length; i++) {
            edges.push([he[i], he[i + 1] || he[0]].sort());
          }
          return edges;
        };

        const selectedHyperedges = [];

        for (const he of hyperedges) {
          const edges = getEdges(he);
          let uniqueCount = 0;
          let uniqueEdge = null;

          // Check uniqueness of each edge
          edgeLoop: for (const [a, b] of edges) {
            for (const otherHe of hyperedges) {
              if (otherHe === he) continue;

              for (let i = 0; i < otherHe.length; i++) {
                for (let j = i + 1; j < otherHe.length; j++) {
                  const [oa, ob] = [otherHe[i], otherHe[j]].sort(
                    (x, y) => x - y
                  );
                  if (oa === a && ob === b) continue edgeLoop;
                }
              }
            }
            uniqueCount++;
            uniqueEdge = [a, b];
          }

          if (uniqueCount === 1) {
            // Find the third vertex not in the unique edge
            const third = he.find(
              (v) => v !== uniqueEdge[0] && v !== uniqueEdge[1]
            );
            selectedHyperedges.push({ hyperedge: he, uniqueEdge, third });
          }
        }
        return selectedHyperedges;
      },

      transformFunc: (graph, hyperedges) => {
        for (const he of hyperedges) {
          const { hyperedge, uniqueEdge, third } = he;
          const newVertex = Math.max(...graph.getAllVertices()) + 1;

          // Create new hyperedges preserving original structure
          const newHe1 = [uniqueEdge[0], third, newVertex];
          const newHe2 = [uniqueEdge[1], third, newVertex];

          graph.edges.delete(hyperedge);
          graph.edges.add(newHe1.sort());
          graph.edges.add(newHe2.sort());
        }
      },
    },
    // Hyperedge with one open (unique) edge split into two disconnected hyperedges
    {
      patternFunc: (hyperedges) => {
        const getEdges = (he) => {
          const edges = [];
          for (let i = 0; i < he.length; i++) {
            edges.push([he[i], he[i + 1] || he[0]].sort());
          }
          return edges;
        };

        const selectedHyperedges = [];

        for (const he of hyperedges) {
          const edges = getEdges(he);
          let uniqueCount = 0;
          let uniqueEdge = null;

          // Check uniqueness of each edge
          edgeLoop: for (const [a, b] of edges) {
            for (const otherHe of hyperedges) {
              if (otherHe === he) continue;

              for (let i = 0; i < otherHe.length; i++) {
                for (let j = i + 1; j < otherHe.length; j++) {
                  const [oa, ob] = [otherHe[i], otherHe[j]].sort(
                    (x, y) => x - y
                  );
                  if (oa === a && ob === b) continue edgeLoop;
                }
              }
            }
            uniqueCount++;
            uniqueEdge = [a, b];
          }

          if (uniqueCount === 1) {
            // Find the third vertex not in the unique edge
            const third = he.find(
              (v) => v !== uniqueEdge[0] && v !== uniqueEdge[1]
            );
            selectedHyperedges.push({ hyperedge: he, uniqueEdge, third });
          }
        }
        return selectedHyperedges;
      },

      transformFunc: (graph, hyperedges) => {
        for (const he of hyperedges) {
          const { hyperedge, uniqueEdge, third } = he;
          const newVertex1 = Math.max(...graph.getAllVertices()) + 1;
          const newVertex2 = Math.max(...graph.getAllVertices()) + 2;

          // Create new hyperedges preserving original structure
          const newHe1 = [uniqueEdge[0], third, newVertex1];
          const newHe2 = [uniqueEdge[1], third, newVertex2];

          graph.edges.delete(hyperedge);
          graph.edges.add(newHe1.sort());
          graph.edges.add(newHe2.sort());
        }
      },
    },
    // Hyperedge with one open (unique) edge grows with adding new HE connected to it
    {
      patternFunc: (hyperedges) => {
        const getEdges = (he) => {
          const edges = [];
          for (let i = 0; i < he.length; i++) {
            edges.push([he[i], he[i + 1] || he[0]].sort());
          }
          return edges;
        };

        const selectedHyperedges = [];

        for (const he of hyperedges) {
          const edges = getEdges(he);
          let uniqueEdges = [];

          // Check uniqueness of each edge
          edgeLoop: for (const [a, b] of edges) {
            for (const otherHe of hyperedges) {
              if (otherHe === he) continue;

              for (let i = 0; i < otherHe.length; i++) {
                for (let j = i + 1; j < otherHe.length; j++) {
                  const [oa, ob] = [otherHe[i], otherHe[j]].sort(
                    (x, y) => x - y
                  );
                  if (oa === a && ob === b) continue edgeLoop;
                }
              }
            }
            uniqueEdges.push([a, b]);
          }

          if (uniqueEdges.length > 0) {
            selectedHyperedges.push(uniqueEdges);
          }
        }
        return selectedHyperedges;
      },

      transformFunc: (graph, hyperedges) => {
        for (const he of hyperedges) {
          for (const edge of he) {
            const newVertex = Math.max(...graph.getAllVertices()) + 1;
            const newHe = [edge[0], edge[1], newVertex];
            graph.edges.add(newHe.sort());
          }
        }
      },
    },
  ];
}
