import { config } from '../config.js';

function pairKeyFromVertices(a, b) {
  return `${Math.min(a, b)}-${Math.max(a, b)}`;
}

export class Hypergraph {
  constructor() {
    this.edges = new Set([[0]]);
    this.vertexInfo = new Map();
    this.maxVertexId = 0;
    this.rootFrameVertexIds = [0];
    this._transaction = null;
    this._suspendTransaction = false;
    for (const edge of this.edges) {
      this.updateVertexInfo(edge, 1);
    }
    this.MAX_VERTICES = config.hypergraph.maxVertices;
  }

  edgeArray(edge) {
    return Array.isArray(edge) ? edge : Array.from(edge);
  }

  edgeIncludes(edge, vertex) {
    return Array.isArray(edge) ? edge.includes(vertex) : edge.has(vertex);
  }

  edgeKey(edge) {
    return this.edgeArray(edge).slice().sort((a, b) => a - b).join("-");
  }

  addEdge(edge) {
    const normalized = this.normalizeEdge(edge);
    const key = this.edgeKey(normalized);
    for (const existing of this.edges) {
      if (this.edgeKey(existing) === key) return false;
    }
    this.edges.add(normalized);
    if (this._transaction && !this._suspendTransaction) {
      this._transaction.ops.push({ type: "add", edge: normalized });
    }
    for (const vertex of normalized) {
      this.maxVertexId = Math.max(this.maxVertexId, vertex);
    }
    this.updateVertexInfo(normalized, 1);
    return true;
  }

  removeEdge(edge) {
    const key = this.edgeKey(edge);
    for (const existing of this.edges) {
      if (this.edgeKey(existing) === key) {
        this.edges.delete(existing);
        if (this._transaction && !this._suspendTransaction) {
          this._transaction.ops.push({ type: "remove", edge: this.edgeArray(existing) });
        }
        this.updateVertexInfo(existing, 0);
        return true;
      }
    }
    return false;
  }

  snapshot() {
    return [...this.edges].map((edge) => this.edgeArray(edge));
  }

  restore(snapshot) {
    this.edges = new Set(snapshot.map((edge) => this.normalizeEdge(edge)));
    this.rebuildVertexInfo();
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
    this.rebuildVertexInfo();
  }

  matchVertex(vertex, encodedCondition) {
    if (String(encodedCondition).startsWith("R3M")) {
      return this.matchGraphRewriteVertex(vertex, encodedCondition);
    }
    if (String(encodedCondition).startsWith("R2M")) {
      return this.matchGraphRewriteVertex(vertex, encodedCondition);
    }

    const info = this.getVertexInfo(vertex);
    if (!info) return false;

    let N_low = parseInt(encodedCondition[0]);
    let N_high =
      encodedCondition[1] === "!" ? Infinity : parseInt(encodedCondition[1]);
    let O_low = parseInt(encodedCondition[2]);
    let O_high =
      encodedCondition[3] === "!" ? Infinity : parseInt(encodedCondition[3]);

    let N = info.neighbors.size;
    let O = [...info.edgeTypes.values()].filter((v) => v === 1).length;

    return N_low <= N && N <= N_high && O_low <= O && O <= O_high;
  }

  matchGraphRewriteVertex(vertex, encodedCondition) {
    const topology = this.localRewriteTopology(vertex);
    if (!topology) return false;
    const chars = String(encodedCondition).slice(3).padEnd(8, "0");
    const value = (char, fallback = 0) => {
      const parsed = parseInt(char, 36);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const ranges = [
      [topology.neighbors, value(chars[0]), value(chars[1], 35)],
      [topology.incidentFaces, value(chars[2]), value(chars[3], 35)],
    ];
    for (const [actual, low, high] of ranges) {
      if (actual < low || actual > high) return false;
    }
    const minPairs = value(chars[4]);
    const minClosedPairs = value(chars[5]);
    const minRegularity = value(chars[6]);
    const maxBoundary = value(chars[7], 35);
    return topology.localPairs >= minPairs
      && topology.closedPairs >= minClosedPairs
      && topology.regularityBand >= minRegularity
      && topology.boundaryBand <= maxBoundary;
  }

  executeAction(vertex, encodedAction) {
    if (this.getLocalTopologyConfig().mode === "closedSurface") {
      return this.executeClosedSurfaceAction(vertex, encodedAction);
    }
    return this.executeRawAction(vertex, encodedAction);
  }

  executeRawAction(vertex, encodedAction) {
    if (!this.vertexInfo.has(vertex)) {
      return { added: [], removed: [] };
    }

    if (this.vertexInfo.size >= this.MAX_VERTICES) {
      return { added: [], removed: [] };
    }

    let added = [];
    let removed = [];
    let A = encodedAction[0] === "1"; // Add 2 or 1 vertex
    let B = encodedAction[1] === "1"; // Connect children to open edges
    let C = encodedAction[2] === "1"; // Connect children to each other
    let D = encodedAction[3] === "1"; // Remove original

    let E = encodedAction[4] === "1";
    let F = Number(encodedAction[5] || 0); // Stitch neighbors

    let vInfo = this.getVertexInfo(vertex);
    let openEdges = [...vInfo.edgeTypes.entries()].filter((e) => e[1] === 1);
    openEdges = openEdges.map((e) => e[0].split("-").map((v) => parseInt(v)));

    if (F === 2 && openEdges.length === 2) {
      // Stitch neighbors with hyperedge
      const neighbor1 =
        openEdges[0][0] === vertex ? openEdges[0][1] : openEdges[0][0];
      const neighbor2 =
        openEdges[1][0] === vertex ? openEdges[1][1] : openEdges[1][0];
      const edge = [neighbor2, neighbor1, vertex];

      this.addEdge(edge);

      return { added, removed };
    } else if (F === 1 && openEdges.length === 2) {
      // Merge neighbors
      const neighbor1 =
        openEdges[0][0] === vertex ? openEdges[0][1] : openEdges[0][0];
      const neighbor2 =
        openEdges[1][0] === vertex ? openEdges[1][1] : openEdges[1][0];

      [...this.edges].forEach((edge) => {
        if (this.edgeIncludes(edge, neighbor2) && !this.edgeIncludes(edge, neighbor1)) {
          const newEdge = this.edgeArray(edge).map((v) => (v === neighbor2 ? neighbor1 : v));
          this.removeEdge(edge);
          this.addEdge(newEdge);
        }
      });
      const removal = this.removeVertex(neighbor2);
      removed.push(...removal.removed);

      return { added, removed };
    }

    if (D) {
      const removal = this.removeVertex(vertex);
      removed.push(...removal.removed);
      if (F && vInfo.neighbors.size === 3) {
        const edge = [...vInfo.neighbors];
        this.addEdge(edge);
      }
      return { added, removed };
    }

    const plannedAddCount = A ? 2 : 1;
    if (this.vertexInfo.size + plannedAddCount > this.MAX_VERTICES) {
      return { added: [], removed: [] };
    }

    let newVertex1 = this.allocateVertex();
    added.push(newVertex1);

    if (A) {
      let newVertex2 = this.allocateVertex();
      added.push(newVertex2);
    }

    if (B) {
      if (added.length === 2 && openEdges.length === 2) {
        const neighbor1 =
          openEdges[0][0] === vertex ? openEdges[0][1] : openEdges[0][0];
        const neighbor2 =
          openEdges[1][0] === vertex ? openEdges[1][1] : openEdges[1][0];
        const edge1 = [added[0], neighbor1, vertex];
        const edge2 = [added[1], neighbor2, vertex];
        this.addEdge(edge1);
        this.addEdge(edge2);
      } else {
        for (let e of openEdges) {
          const neighbor = e[0] === vertex ? e[1] : e[0];
          const edge = [added[0], neighbor, vertex];
          this.addEdge(edge);
        }
      }
    }

    if (C && added.length === 2) {
      const edge = [added[0], added[1], vertex];
      this.addEdge(edge);
    } else {
      for (let newV of added) {
        const edge = [vertex, newV];
        this.addEdge(edge);
      }
    }

    if (E) {
      //Subdivide all connected hyperedges
      [...this.edges].forEach((edge) => {
        const edgeArray = this.edgeArray(edge);
        if (edgeArray.length < 3) return;
        if (this.edgeIncludes(edge, vertex) && this.vertexInfo.size < this.MAX_VERTICES) {
          let newV = this.allocateVertex();
          added.push(newV);
          const newEdge1 = [edgeArray[0], edgeArray[1], newV];
          const newEdge2 = [edgeArray[0], edgeArray[2], newV];
          const newEdge3 = [edgeArray[2], edgeArray[1], newV];
          this.removeEdge(edge);
          this.addEdge(newEdge1);
          this.addEdge(newEdge2);
          this.addEdge(newEdge3);
        }
      });
    }


    return { added, removed };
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

  surfaceFaces() {
    return [...this.edges]
      .map((edge) => this.edgeArray(edge))
      .filter((edge) => edge.length === 3)
      .sort((a, b) => this.edgeKey(a).localeCompare(this.edgeKey(b)));
  }

  edgeExists(edge) {
    const key = this.edgeKey(edge);
    for (const existing of this.edges) {
      if (this.edgeKey(existing) === key) return true;
    }
    return false;
  }

  localRewriteTopology(vertex) {
    if (!this.vertexInfo.has(vertex)) return null;
    const info = this.getVertexInfo(vertex);
    const counts = [...info.edgeTypes.values()];
    return {
      neighbors: info.neighbors.size,
      incidentFaces: this.surfaceFaces().filter((face) => face.includes(vertex)).length,
      localPairs: counts.length,
      openPairs: counts.filter((count) => count === 1).length,
      closedPairs: counts.filter((count) => count === 2).length,
      overboundPairs: counts.filter((count) => count > 2).length,
      regularityBand: Math.max(0, Math.min(7, 7 - Math.abs(info.neighbors.size - 6))),
      boundaryBand: Math.max(0, Math.min(7, counts.filter((count) => count === 1).length)),
    };
  }

  executeClosedSurfaceAction(vertex, encodedAction) {
    if (!this.vertexInfo.has(vertex)) {
      return { added: [], removed: [] };
    }
    if (this.vertexInfo.size >= this.MAX_VERTICES) {
      return { added: [], removed: [] };
    }

    const faces = this.surfaceFaces();
    if (faces.length === 0) {
      return this.seedClosedSurface(vertex);
    }

    if (String(encodedAction).startsWith("R3")) {
      return this.executeGraphRewriteProgram(vertex, encodedAction);
    }

    if (String(encodedAction).startsWith("R2")) {
      return this.executeGraphRewriteBytecode(vertex, encodedAction);
    }

    const addTwo = encodedAction[0] === "1";
    const attachToLocalRing = encodedAction[1] === "1";
    const connectChildren = encodedAction[2] === "1";
    const removeOriginal = encodedAction[3] === "1";
    const subdivideIncidentFaces = encodedAction[4] === "1";
    const stitchMode = Number(encodedAction[5] || 0);

    const moves = [];
    if (removeOriginal) moves.push(() => this.closedSurfaceCollapse3To1(vertex, encodedAction));
    if (subdivideIncidentFaces) moves.push(() => this.closedSurfaceFanSplit(vertex, encodedAction));
    if (addTwo && connectChildren) moves.push(() => this.closedSurfaceTwoVertexFacePatch(vertex, encodedAction));
    if (attachToLocalRing) moves.push(() => this.closedSurfaceEdgeSplit(vertex, encodedAction));
    if (stitchMode === 1) moves.push(() => this.closedSurfaceEdgeFlip(vertex, encodedAction));
    if (stitchMode === 2) moves.push(() => this.closedSurfaceEdgeSplit(vertex, encodedAction));
    if (addTwo) moves.push(() => this.closedSurfaceFanSplit(vertex, encodedAction, 2));
    moves.push(() => this.closedSurfaceFaceSplit(vertex, encodedAction));

    for (const move of moves) {
      const result = move();
      if (this.hasTopologyChange(result)) return result;
    }

    return { added: [], removed: [] };
  }

  executeGraphRewriteBytecode(vertex, encodedAction) {
    const code = String(encodedAction).startsWith("R2")
      ? String(encodedAction).slice(2)
      : String(encodedAction);
    const state = {
      vertex,
      selectedFace: null,
      selectedPairKey: null,
      selectedPairFaces: [],
      selectedVertices: [],
      allocated: null,
      added: [],
      removed: [],
      changed: false,
      atoms: [],
    };

    for (let index = 0; index < code.length; index += 2) {
      const atom = code[index];
      const operand = parseInt(code[index + 1] || "0", 36) || 0;
      state.atoms.push(atom);
      const beforeChange = this.hasTopologyChange(state);
      this.runGraphRewriteAtom(state, atom, operand);
      if (this.vertexInfo.size > this.MAX_VERTICES) return { added: [], removed: [] };
      const atomChanged = !beforeChange && this.hasTopologyChange(state);
      if (atomChanged && state.added.length + state.removed.length > 24) break;
    }

    state.added = [...new Set(state.added)].filter((id) => this.vertexInfo.has(id));
    state.removed = [...new Set(state.removed)];
    return {
      added: state.added,
      removed: state.removed,
      changed: state.changed,
      operation: "graph-bytecode",
      atoms: state.atoms.join(""),
    };
  }

  executeGraphRewriteProgram(vertex, encodedAction) {
    const source = String(encodedAction);
    const code = source.startsWith("R3A") ? source.slice(3) : source.replace(/^R3/, "");
    const bytes = Array.from({ length: 8 }, (_, index) => {
      const parsed = parseInt(code[index] || "0", 36);
      return Number.isFinite(parsed) ? parsed : 0;
    });
    const radius = 1 + (bytes[1] % 3);
    const context = this.buildLocalRewriteContext(vertex, radius);
    const state = {
      vertex,
      context,
      selectedFace: null,
      selectedPairKey: null,
      selectedPairFaces: [],
      selectedVertices: [],
      allocated: null,
      allocatedVertices: [],
      added: [],
      removed: [],
      changed: false,
      atoms: [],
      touchedVertices: new Set([vertex]),
    };

    const lhsMode = bytes[2] % 4;
    if (lhsMode === 0 || lhsMode === 2) {
      state.selectedFace = this.pickByAction(context.faces, source, bytes[0]);
      state.selectedVertices = state.selectedFace ? [...state.selectedFace] : [];
    }
    if (lhsMode === 1 || lhsMode === 3) {
      state.selectedFace = this.pickByAction(context.faces, source, bytes[0]);
      this.selectLocalPair(state, bytes[0] + bytes[2]);
    }

    const atoms = this.compileGraphRewriteProgram(bytes);
    for (const [atom, operand] of atoms) {
      state.atoms.push(atom);
      const beforeChange = this.hasTopologyChange(state);
      this.runGraphRewriteAtom(state, atom, operand);
      if (state.selectedFace) {
        for (const item of state.selectedFace) state.touchedVertices.add(item);
      }
      for (const item of state.selectedVertices) state.touchedVertices.add(item);
      for (const item of state.added) state.touchedVertices.add(item);
      if (this.vertexInfo.size > this.MAX_VERTICES) return { added: [], removed: [] };
      const atomChanged = !beforeChange && this.hasTopologyChange(state);
      if (atomChanged && state.added.length + state.removed.length > 24) break;
    }

    const materialized = this.materializeClosedSurface(state, 1 + (bytes[7] % 6));
    state.added = [...new Set(state.added)].filter((id) => this.vertexInfo.has(id));
    state.removed = [...new Set(state.removed)];
    return {
      added: state.added,
      removed: state.removed,
      changed: state.changed,
      operation: "graph-rewrite",
      atoms: state.atoms.join(""),
      materialized,
    };
  }

  compileGraphRewriteProgram(bytes) {
    const selector = bytes[0];
    const atomCodes = ["N", "D", "T", "Q", "C", "M"];
    const atoms = [["H", selector]];
    if (bytes[2] % 2 === 1) atoms.push(["E", bytes[2]]);

    for (let index = 3; index < bytes.length; index++) {
      const byte = bytes[index];
      const atom = atomCodes[byte % atomCodes.length];
      const operand = Math.floor(byte / atomCodes.length) + index + bytes[1];
      if ((atom === "Q" || atom === "C" || atom === "M") && !atoms.some(([code]) => code === "E")) {
        atoms.push(["E", operand]);
      }
      if ((atom === "Q" || atom === "C") && !atoms.some(([code]) => code === "N")) {
        atoms.push(["N", 0]);
      }
      atoms.push([atom, operand]);
    }

    const hasPairRewrite = atoms.some(([code]) => code === "Q");
    const deletesFace = atoms.some(([code]) => code === "D");
    const triangleAdds = atoms.filter(([code]) => code === "T").length;
    if (deletesFace) {
      if (!atoms.some(([code]) => code === "N")) atoms.push(["N", 0]);
      for (let index = triangleAdds; index < 3; index++) {
        atoms.push(["T", selector + index]);
      }
    }
    if (!hasPairRewrite && !(deletesFace && Math.max(triangleAdds, 3) >= 3)) {
      if (bytes[4] % 2 === 0) {
        atoms.push(["N", 0], ["D", 0], ["T", 0], ["T", 1], ["T", 2]);
      } else {
        if (!atoms.some(([code]) => code === "E")) atoms.push(["E", bytes[4]]);
        atoms.push(["N", 0], ["Q", 0]);
      }
    }
    return atoms.slice(0, 16);
  }

  buildLocalRewriteContext(vertex, radius = 1) {
    const faces = this.surfaceFaces();
    const incident = faces.filter((face) => face.includes(vertex));
    if (!incident.length || radius <= 0) {
      return {
        faces: incident.length ? incident : faces,
        vertices: new Set(incident.flat()),
        pairs: this.surfacePairsWithFaces(vertex),
      };
    }

    const selected = new Map(incident.map((face) => [this.edgeKey(face), face]));
    let frontier = incident;
    for (let depth = 0; depth < radius; depth++) {
      const frontierVertices = new Set(frontier.flat());
      const next = faces.filter((face) => (
        !selected.has(this.edgeKey(face))
        && face.some((item) => frontierVertices.has(item))
      ));
      for (const face of next) selected.set(this.edgeKey(face), face);
      frontier = next;
      if (!frontier.length) break;
    }

    const localFaces = [...selected.values()].sort((a, b) => this.edgeKey(a).localeCompare(this.edgeKey(b)));
    const vertices = new Set(localFaces.flat());
    return {
      faces: localFaces,
      vertices,
      pairs: this.surfacePairsWithFaces(null, localFaces),
    };
  }

  materializeClosedSurface(state, budget = 0) {
    if (!budget || !state.changed) return 0;
    const touched = new Set(state.touchedVertices || [state.vertex]);
    const pairCounts = this.collectSurfacePairCounts([...this.edges].map((edge) => this.edgeArray(edge)));
    let defects = 0;
    for (const [pairKey, count] of pairCounts.entries()) {
      if (count === 2) continue;
      const pair = pairKey.split("-").map(Number);
      if (pair.some((vertex) => touched.has(vertex))) defects++;
    }
    return defects === 0 ? 0 : Math.min(defects, budget);
  }

  runGraphRewriteAtom(state, atom, operand) {
    if (atom === "H") {
      state.selectedFace = this.selectLocalHyperedge(state.vertex, operand, state.context);
      state.selectedVertices = state.selectedFace ? [...state.selectedFace] : [];
      return;
    }
    if (atom === "E") {
      this.selectLocalPair(state, operand);
      return;
    }
    if (atom === "N") {
      if (this.vertexInfo.size + 1 > this.MAX_VERTICES) return;
      state.allocated = this.allocateVertex();
      if (!state.allocatedVertices) state.allocatedVertices = [];
      state.allocatedVertices.push(state.allocated);
      state.added.push(state.allocated);
      return;
    }
    if (atom === "D") {
      if (!state.selectedFace) return;
      if (this.removeEdge(state.selectedFace)) {
        state.changed = true;
      }
      return;
    }
    if (atom === "T") {
      this.addTriangleFromSelectedHyperedge(state, operand);
      return;
    }
    if (atom === "Q") {
      this.replaceSelectedPairIncidence(state);
      return;
    }
    if (atom === "C") {
      this.cloneSelectedIncidence(state, operand);
      return;
    }
    if (atom === "M") {
      this.mergeSelectedVertices(state);
    }
  }

  selectLocalHyperedge(vertex, selector = 0, context = null) {
    const faces = context?.faces?.length ? context.faces : this.surfaceFaces();
    const incident = faces.filter((face) => face.includes(vertex));
    const candidates = incident.length ? incident : faces;
    return this.pickByAction(candidates, `R3${selector}`, selector);
  }

  selectLocalPair(state, selector = 0) {
    const face = state.selectedFace || this.selectLocalHyperedge(state.vertex, selector);
    if (!face) return;
    state.selectedFace = face;
    const pairs = [
      [face[0], face[1]],
      [face[1], face[2]],
      [face[2], face[0]],
    ].map((pair) => pairKeyFromVertices(pair[0], pair[1]));
    const preferred = pairs[selector % pairs.length];
    const localPairs = state.context?.pairs?.length ? state.context.pairs : [];
    const allPairs = this.surfacePairsWithFaces(state.vertex);
    const fallback = localPairs.length ? localPairs : this.surfacePairsWithFaces();
    const selected = allPairs.find(([key]) => key === preferred)
      || fallback.find(([key]) => key === preferred)
      || this.pickByAction(localPairs.length ? localPairs : (allPairs.length ? allPairs : fallback), `R3${selector}`, selector);
    if (!selected) return;
    state.selectedPairKey = selected[0];
    state.selectedPairFaces = selected[1].map((item) => [...item]);
    state.selectedVertices = selected[0].split("-").map(Number);
  }

  addTriangleFromSelectedHyperedge(state, operand = 0) {
    if (!state.selectedFace || state.allocated === null) return;
    const face = state.selectedFace;
    const pairs = [
      [face[0], face[1], state.allocated],
      [face[1], face[2], state.allocated],
      [face[2], face[0], state.allocated],
    ];
    const triangle = pairs[operand % pairs.length];
    if (this.addEdge(triangle)) state.changed = true;
  }

  replaceSelectedPairIncidence(state) {
    if (state.allocated === null) return;
    if (!state.selectedPairKey) this.selectLocalPair(state, 0);
    if (!state.selectedPairKey || state.selectedPairFaces.length !== 2) return;
    if (this.pairFacesAreRootFrameOnly(state.selectedPairKey, state.selectedPairFaces)) return;

    const [a, b] = state.selectedPairKey.split("-").map(Number);
    const c = state.selectedPairFaces[0].find((item) => item !== a && item !== b);
    const d = state.selectedPairFaces[1].find((item) => item !== a && item !== b);
    if (c === undefined || d === undefined || c === d) return;
    for (const face of state.selectedPairFaces) this.removeEdge(face);
    for (const triangle of [[a, state.allocated, c], [state.allocated, b, c], [a, d, state.allocated], [state.allocated, d, b]]) {
      this.addEdge(triangle);
    }
    state.changed = true;
  }

  cloneSelectedIncidence(state, selector = 0) {
    if (state.allocated === null) return;
    const target = state.selectedVertices[selector % Math.max(1, state.selectedVertices.length)] ?? state.vertex;
    if (this.rootFrameVertexIds.includes(target)) return;
    const incident = this.surfaceFaces().filter((face) => face.includes(target));
    const selected = incident.filter((_, index) => index % 2 === selector % 2);
    if (!selected.length || selected.length === incident.length) return;
    for (const face of selected) {
      const next = face.map((item) => item === target ? state.allocated : item);
      if (new Set(next).size !== 3 || this.edgeExists(next)) return;
    }
    for (const face of selected) {
      this.removeEdge(face);
      this.addEdge(face.map((item) => item === target ? state.allocated : item));
    }
    state.changed = true;
  }

  mergeSelectedVertices(state) {
    if (!state.selectedVertices.length) this.selectLocalPair(state, 0);
    const [keep, remove] = state.selectedVertices;
    if (keep === undefined || remove === undefined) return;
    if (this.rootFrameVertexIds.includes(remove)) return;
    const replacements = [];
    for (const edge of this.surfaceFaces()) {
      if (!edge.includes(remove)) continue;
      const next = edge.map((item) => item === remove ? keep : item);
      if (new Set(next).size !== 3 || this.edgeExists(next)) return;
      replacements.push([edge, next]);
    }
    for (const [edge, next] of replacements) {
      this.removeEdge(edge);
      this.addEdge(next);
    }
    if (replacements.length) {
      state.removed.push(remove);
      this.vertexInfo.delete(remove);
      state.changed = true;
    }
  }

  hasTopologyChange(result) {
    return Boolean(
      (result?.added?.length || 0) > 0
      || (result?.removed?.length || 0) > 0
      || result?.changed
    );
  }

  seedClosedSurface(vertex) {
    if (this.vertexInfo.size + 3 > this.MAX_VERTICES) return { added: [], removed: [] };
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

  closedSurfaceFaceSplit(vertex, encodedAction) {
    if (this.vertexInfo.size + 1 > this.MAX_VERTICES) return { added: [], removed: [] };
    const faces = this.surfaceFaces();
    const incident = faces.filter((face) => face.includes(vertex));
    const face = this.pickByAction(incident.length ? incident : faces, encodedAction, 11);
    if (!face) return { added: [], removed: [] };

    const newVertex = this.allocateVertex();
    const [a, b, c] = face;
    this.removeEdge(face);
    this.addEdge([a, b, newVertex]);
    this.addEdge([b, c, newVertex]);
    this.addEdge([c, a, newVertex]);
    return { added: [newVertex], removed: [] };
  }

  selectSurfaceFaces(vertex, encodedAction, salt = 0, limit = 1) {
    const faces = this.surfaceFaces();
    const incident = faces.filter((face) => face.includes(vertex));
    const source = incident.length ? incident : faces;
    if (!source.length || limit <= 0) return [];

    const start = (this.actionSeed(encodedAction) + salt) % source.length;
    const selected = [];
    for (let offset = 0; offset < source.length && selected.length < limit; offset++) {
      selected.push(source[(start + offset) % source.length]);
    }
    return selected;
  }

  closedSurfaceFanSplit(vertex, encodedAction, limit = Infinity) {
    const faces = this.surfaceFaces();
    const incident = faces.filter((face) => face.includes(vertex));
    const maxFaces = Number.isFinite(limit) ? limit : Math.max(1, incident.length || 1);
    const selected = this.selectSurfaceFaces(vertex, encodedAction, 17, maxFaces);
    if (!selected.length || this.vertexInfo.size + selected.length > this.MAX_VERTICES) {
      return { added: [], removed: [] };
    }

    const added = [];
    for (const face of selected) {
      const newVertex = this.allocateVertex();
      const [a, b, c] = face;
      this.removeEdge(face);
      this.addEdge([a, b, newVertex]);
      this.addEdge([b, c, newVertex]);
      this.addEdge([c, a, newVertex]);
      added.push(newVertex);
    }
    return { added, removed: [] };
  }

  closedSurfaceTwoVertexFacePatch(vertex, encodedAction) {
    if (this.vertexInfo.size + 2 > this.MAX_VERTICES) return { added: [], removed: [] };
    const [face] = this.selectSurfaceFaces(vertex, encodedAction, 19, 1);
    if (!face) return { added: [], removed: [] };

    const [a, b, c] = face;
    const x = this.allocateVertex();
    const y = this.allocateVertex();
    this.removeEdge(face);
    this.addEdge([a, b, x]);
    this.addEdge([b, y, x]);
    this.addEdge([b, c, y]);
    this.addEdge([c, a, y]);
    this.addEdge([a, x, y]);
    return { added: [x, y], removed: [] };
  }

  surfacePairsWithFaces(vertex = null, faces = null) {
    const entries = new Map();
    for (const face of faces || this.surfaceFaces()) {
      for (const pairKey of this.edgePairKeys(face)) {
        if (!entries.has(pairKey)) entries.set(pairKey, []);
        entries.get(pairKey).push(face);
      }
    }
    return [...entries.entries()]
      .filter(([pairKey, faces]) => faces.length === 2 && (vertex === null || pairKey.split("-").map(Number).includes(vertex)))
      .sort(([a], [b]) => a.localeCompare(b));
  }

  pairFacesAreRootFrameOnly(pairKey, faces) {
    const vertices = new Set(pairKey.split("-").map(Number));
    for (const face of faces || []) {
      for (const vertex of face) vertices.add(vertex);
    }
    return vertices.size > 0 && [...vertices].every((vertex) => this.rootFrameVertexIds.includes(vertex));
  }

  pairIsRootFramePair(pairKey) {
    const vertices = pairKey.split("-").map(Number);
    return vertices.length === 2 && vertices.every((vertex) => this.rootFrameVertexIds.includes(vertex));
  }

  closedSurfaceEdgeSplit(vertex, encodedAction) {
    if (this.vertexInfo.size + 1 > this.MAX_VERTICES) return { added: [], removed: [] };
    const candidates = this.surfacePairsWithFaces(vertex).filter(([pairKey, faces]) => !this.pairFacesAreRootFrameOnly(pairKey, faces));
    const fallback = this.surfacePairsWithFaces().filter(([pairKey, faces]) => !this.pairFacesAreRootFrameOnly(pairKey, faces));
    const selected = this.pickByAction(candidates.length ? candidates : fallback, encodedAction, 23);
    if (!selected) return { added: [], removed: [] };
    const [pairKey, faces] = selected;
    const [a, b] = pairKey.split("-").map(Number);
    const c = faces[0].find((item) => item !== a && item !== b);
    const d = faces[1].find((item) => item !== a && item !== b);
    if (c === undefined || d === undefined || c === d) return { added: [], removed: [] };

    const newVertex = this.allocateVertex();
    this.removeEdge(faces[0]);
    this.removeEdge(faces[1]);
    this.addEdge([a, newVertex, c]);
    this.addEdge([newVertex, b, c]);
    this.addEdge([a, d, newVertex]);
    this.addEdge([newVertex, d, b]);
    return { added: [newVertex], removed: [] };
  }

  closedSurfaceEdgeFlip(vertex, encodedAction) {
    const candidates = this.surfacePairsWithFaces(vertex).filter(([pairKey]) => !this.pairIsRootFramePair(pairKey));
    const fallback = this.surfacePairsWithFaces().filter(([pairKey]) => !this.pairIsRootFramePair(pairKey));
    const selected = this.pickByAction(candidates.length ? candidates : fallback, encodedAction, 37);
    if (!selected) return { added: [], removed: [] };
    const [pairKey, faces] = selected;
    const [a, b] = pairKey.split("-").map(Number);
    const c = faces[0].find((item) => item !== a && item !== b);
    const d = faces[1].find((item) => item !== a && item !== b);
    if (c === undefined || d === undefined || c === d) return { added: [], removed: [] };
    const nextA = [c, d, a];
    const nextB = [d, c, b];
    if (this.edgeExists(nextA) || this.edgeExists(nextB)) return { added: [], removed: [] };

    this.removeEdge(faces[0]);
    this.removeEdge(faces[1]);
    this.addEdge(nextA);
    this.addEdge(nextB);
    return { added: [], removed: [], changed: true };
  }

  closedSurfaceCollapse3To1(vertex, encodedAction) {
    if (this.getLocalTopologyConfig().allowVertexRemoval === false) return { added: [], removed: [] };
    const candidates = this.getAllVertices()
      .filter((candidate) => !this.rootFrameVertexIds.includes(candidate))
      .map((candidate) => ({
        vertex: candidate,
        faces: this.surfaceFaces().filter((face) => face.includes(candidate)),
        touched: this.getEdgesTouchingVertices(new Set([candidate])),
      }))
      .filter(({ faces, touched }) => faces.length === 3 && touched.length === 3)
      .sort((a, b) => a.vertex - b.vertex);
    const preferred = candidates.filter((candidate) => candidate.vertex === vertex);
    const selected = this.pickByAction(preferred.length ? preferred : candidates, encodedAction, 41);
    if (!selected) return { added: [], removed: [] };

    const neighbors = [...new Set(selected.faces.flatMap((face) => face).filter((item) => item !== selected.vertex))].sort((a, b) => a - b);
    if (neighbors.length !== 3 || this.edgeExists(neighbors)) return { added: [], removed: [] };
    for (const face of selected.faces) this.removeEdge(face);
    this.addEdge(neighbors);
    this.vertexInfo.delete(selected.vertex);
    return { added: [], removed: [selected.vertex] };
  }

  applyProceduralRule({ id, match, action }) {
    if (this.matchVertex(id, match)) {
      this.beginTransaction();
      const affected = this.getAffectedVertices(id);
      const result = this.executeAction(id, action);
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

  getEdgesTouchingVertices(vertices) {
    const vertexSet = vertices instanceof Set ? vertices : new Set(vertices);
    const touched = [];
    for (const edge of this.edges) {
      const edgeArray = this.edgeArray(edge);
      if (edgeArray.some((vertex) => vertexSet.has(vertex))) touched.push(edgeArray);
    }
    return touched;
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
    for (const edge of edgesToCheck) {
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
      const surfacePairCounts = this.collectSurfacePairCounts(
        [...this.edges].map((edge) => this.edgeArray(edge)),
      );
      for (const edge of edgesToCheck) {
        if (edge.length !== 3) continue;
        for (const pairKey of this.edgePairKeys(edge)) {
          const incidence = surfacePairCounts.get(pairKey) || 0;
          if (incidence !== 2) {
            return { valid: false, reason: `surface-pair-incidence!=2:${incidence}` };
          }
        }
      }
    }

    if (requireSingleRootSurface) {
      const surface = this.validateSingleRootSurface();
      if (!surface.valid) return surface;
    }

    for (const vertex of vertices) {
      if (!this.vertexInfo.has(vertex)) continue;
      const info = this.getVertexInfo(vertex);
      const counts = [...info.edgeTypes.values()];
      const openPairs = counts.filter((count) => count === 1).length;
      const closedPairs = counts.filter((count) => count === 2).length;
      const maxIncidence = counts.length ? Math.max(...counts) : 0;

      if (info.neighbors.size > maxVertexNeighbors) {
        return { valid: false, reason: `neighbors>${maxVertexNeighbors}` };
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

    const surfacePairCounts = this.collectSurfacePairCounts(
      [...this.edges].map((edge) => this.edgeArray(edge)),
    );

    for (const edge of touchedEdges) {
      if (edge.length !== 3) continue;
      if (!edge.some((vertex) => addedVertices.has(vertex))) continue;
      const pairKeys = this.edgePairKeys(edge);
      if (!pairKeys.every((pairKey) => surfacePairCounts.get(pairKey) === 1)) continue;
      if (this.vertexInfo.size + 1 > this.MAX_VERTICES) continue;

      const cap = this.allocateVertex();
      result.added = result.added || [];
      result.added.push(cap);
      const [a, b, c] = edge;
      for (const capEdge of [[a, b, cap], [a, c, cap], [b, c, cap]]) {
        if (!this.addEdge(capEdge)) continue;
        for (const pairKey of this.edgePairKeys(capEdge)) {
          surfacePairCounts.set(pairKey, (surfacePairCounts.get(pairKey) || 0) + 1);
        }
      }
      for (const pairKey of pairKeys) {
        surfacePairCounts.set(pairKey, (surfacePairCounts.get(pairKey) || 0) + 1);
      }
    }

    return result;
  }

  edgePairKeys(edge) {
    const vertices = this.edgeArray(edge);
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
    const edgeSet = new Set(edge);

    for (const v1 of edgeSet) {
      if (!this.vertexInfo.has(v1)) {
        this.vertexInfo.set(v1, { neighbors: new Set(), edgeTypes: new Map() });
      }
      const info = this.vertexInfo.get(v1);

      for (const v2 of edgeSet) {
        if (v1 === v2) continue; // Skip self-pairs
        const edgeKey = v1 < v2 ? `${v1}-${v2}` : `${v2}-${v1}`;

        if (delta > 0) {
          // Adding edge
          info.neighbors.add(v2);
          info.edgeTypes.set(edgeKey, (info.edgeTypes.get(edgeKey) || 0) + 1);
        } else {
          // Removing edge
          if (info.edgeTypes.has(edgeKey)) {
            const newCount = info.edgeTypes.get(edgeKey) - 1;
            if (newCount > 0) {
              info.edgeTypes.set(edgeKey, newCount);
            } else {
              info.edgeTypes.delete(edgeKey);
              info.neighbors.delete(v2);
            }
          }
        }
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

  getVertexInfo(vertex) {
    return (
      this.vertexInfo.get(vertex) || {
        neighbors: new Set(),
        edgeTypes: new Map(),
      }
    );
  }

  normalizeEdge(edgeArray) {
    return [...new Set(edgeArray)].sort((a, b) => a - b);
  }

  getAllVertices() {
    return [...new Set([...this.edges].flatMap((edge) => this.edgeArray(edge)))];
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
    for (const edge of [...this.edges]) {
      if (this.edgeIncludes(edge, vertex)) {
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
        for (const edge of [...this.edges]) {
          if (this.edgeIncludes(edge, v)) {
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
      const edgeArray = this.edgeArray(edge).sort((a, b) => a - b); // Ensure consistency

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

      // Create triangles for hypergraph visualization
      if (edgeArray.length >= 3) {
        for (let i = 1; i < edgeArray.length - 1; i++) {
          const index0 = nodeIdToIndex.get(edgeArray[0]);
          const index1 = nodeIdToIndex.get(edgeArray[i]);
          const index2 = nodeIdToIndex.get(edgeArray[i + 1]);

          if (
            index0 !== undefined &&
            index1 !== undefined &&
            index2 !== undefined
          ) {
            indices.push(index0, index1, index2);
          }
        }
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
