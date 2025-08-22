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
    this.edges = [];
    if (instructions?.length) {
      this.executeOpcodes(instructions);
    }
  }

  generateRandom(nodeCount = 5) {
    this.nodes = [];
    this.edges = [];
    const degree = new Map();
    nodeCount = Math.max(6, Math.min(9, nodeCount));
    for (let i = 0; i < nodeCount; i++) {
      const type = Math.floor((i / (nodeCount - 1)) * 255); // Deterministic type spread
      const valence = Math.max(1, Math.min(4, type % 4 + 1));
      const newAtomId = atomCounter++;
      this.nodes.push({
        atomId: newAtomId,
        type,
        id: i,
        valence,
        charge: 0,
        x: (i % 3 - 1) * 3, // Deterministic initial positions
        y: (Math.floor(i / 3) - 1) * 3,
        z: (i % 2 - 0.5) * 3,
      });
      degree.set(i, 0);
    }
    // Spanning tree for connectivity
    for (let i = 1; i < nodeCount; i++) {
      const src = Math.floor(i * 0.618) % i; // Golden ratio for deterministic connections
      if (degree.get(src) < this.nodes[src].valence && degree.get(i) < this.nodes[i].valence) {
        this.edges.push([src, i, 0]);
        degree.set(src, degree.get(src) + 1);
        degree.set(i, degree.get(i) + 1);
      }
    }
    // Additional bonds (3-8)
    for (let i = 0; i < nodeCount * 3; i++) {
      const src = Math.floor(i * 0.618) % nodeCount;
      const dst = Math.floor((i + 1) * 0.618) % nodeCount;
      const bondType = Math.abs(this.nodes[src].type - this.nodes[dst].type) > 64 ? 1 : 0; // Double bond if type diff > 1.0
      if (
        src !== dst &&
        degree.get(src) < this.nodes[src].valence &&
        degree.get(dst) < this.nodes[dst].valence &&
        !this.edges.some((e) => (e[0] === src && e[1] === dst) || (e[0] === dst && e[1] === src))
      ) {
        this.edges.push([src, dst, bondType]);
        degree.set(src, degree.get(src) + (bondType + 1));
        degree.set(dst, degree.get(dst) + (bondType + 1));
        const srcAtom = this.nodes[src];
        const dstAtom = this.nodes[dst];
        const srcEN = srcAtom.type / 255 * 4;
        const dstEN = dstAtom.type / 255 * 4;
        const enDiff = Math.abs(srcEN - dstEN);
        if (enDiff > 0.3) { // Realistic threshold
          const moreEN = srcEN > dstEN ? srcAtom : dstAtom;
          const lessEN = moreEN === srcAtom ? dstAtom : srcAtom;
          moreEN.charge = Math.min(moreEN.charge - 1, -1);
          lessEN.charge = Math.max(lessEN.charge + 1, 1);
        }
      }
    }
    while (this.edges.length < 3 && nodeCount > 1) {
      const src = Math.floor(nodeCount * 0.618) % nodeCount;
      const dst = Math.floor((nodeCount + 1) * 0.618) % nodeCount;
      if (
        src !== dst &&
        degree.get(src) < this.nodes[src].valence &&
        degree.get(dst) < this.nodes[dst].valence &&
        !this.edges.some((e) => (e[0] === src && e[1] === dst) || (e[0] === dst && e[1] === src))
      ) {
        this.edges.push([src, dst, 0]);
        degree.set(src, degree.get(src) + 1);
        degree.set(dst, degree.get(dst) + 1);
      }
    }
  }

  static fromFragment(id, allNodes, nodeIds, allEdges) {
    const idMap = new Map();
    nodeIds.forEach((nid, i) => idMap.set(nid, i));
    const nodes = nodeIds.map((nid, i) => {
      const src = allNodes.find((n) => n.id === nid);
      if (!src) return null;
      return {
        atomId: src.atomId,
        type: src.type,
        id: i,
        valence: src.valence,
        charge: src.charge,
        x: src.x || 0,
        y: src.y || 0,
        z: src.z || 0,
      };
    }).filter(n => n !== null);
    if (nodes.length < 2) return null;
    const edges = allEdges
      .filter((e) => idMap.has(e[0]) && idMap.has(e[1]))
      .map((e) => [idMap.get(e[0]), idMap.get(e[1]), e[2]]);
    if (edges.length === 0) return null;
    const chem = new Chemical(id, []);
    chem.nodes = nodes;
    chem.edges = edges;
    return chem;
  }

  executeOpcodes(opcodes) {
    const degree = new Map();
    this.nodes.forEach((n) => degree.set(n.id, 0));
    for (const op of opcodes) {
      switch (op.code) {
        case OPCODES.ADD_ATOM:
          const type = op.params.type;
          const valence = Math.max(1, Math.min(4, type % 4 + 1));
          const newAtomId = atomCounter++;
          this.nodes.push({
            atomId: newAtomId,
            type,
            id: this.nodes.length,
            valence,
            charge: 0,
            x: 0,
            y: 0,
            z: 0,
          });
          degree.set(this.nodes.length - 1, 0);
          break;
        case OPCODES.FORM_BOND:
          const { srcId, dstId, bondType } = op.params;
          if (
            srcId >= this.nodes.length ||
            dstId >= this.nodes.length ||
            srcId === dstId ||
            degree.get(srcId) >= this.nodes[srcId].valence ||
            degree.get(dstId) >= this.nodes[dstId].valence ||
            this.edges.some(
              (e) => (e[0] === srcId && e[1] === dstId) || (e[0] === dstId && e[1] === srcId)
            )
          )
            break;
          this.edges.push([srcId, dstId, bondType]);
          degree.set(srcId, degree.get(srcId) + (bondType + 1));
          degree.set(dstId, degree.get(dstId) + (bondType + 1));
          const srcAtom = this.nodes[srcId];
          const dstAtom = this.nodes[dstId];
          const srcEN = srcAtom.type / 255 * 4;
          const dstEN = dstAtom.type / 255 * 4;
          const enDiff = Math.abs(srcEN - dstEN);
          if (enDiff > 0.3) {
            const moreEN = srcEN > dstEN ? srcAtom : dstAtom;
            const lessEN = moreEN === srcAtom ? dstAtom : srcAtom;
            moreEN.charge = Math.min(moreEN.charge - 1, -1);
            lessEN.charge = Math.max(lessEN.charge + 1, 1);
          }
          break;
        case OPCODES.SET_PROPERTY:
          const { atomId, property, value } = op.params;
          if (this.nodes[atomId]) this.nodes[atomId][property] = value;
          break;
      }
    }
  }

  getMeshData() {
    const positions = new Float32Array(this.nodes.length * 3);
    const colors = new Float32Array(this.nodes.length * 3);
    const indices = [];
    this.nodes.forEach((n, i) => {
      positions[i * 3] = isNaN(n.x) ? 0 : n.x;
      positions[i * 3 + 1] = isNaN(n.y) ? 0 : n.y;
      positions[i * 3 + 2] = isNaN(n.z) ? 0 : n.z;
      const [r, g, b] = this.getNodeColor(n);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    });
    this.edges.forEach(([src, dst]) => {
      if (src < this.nodes.length && dst < this.nodes.length) {
        indices.push(src, dst);
      }
    });
    return { positions, colors, indices };
  }

  getNodeColor(n) {
    const r = (n.type % 8) / 7;
    const g = Math.min(1, n.valence / 4);
    const b = (n.charge + 2) / 4;
    return [r, g, b];
  }

  getLabel(n) {
    const usedValence = this.edges
      .filter((e) => e[0] === n.id || e[1] === n.id)
      .reduce((sum, e) => sum + (e[2] + 1), 0);
    return {
      type: String.fromCharCode(65 + (n.type % 26)),
      valence: n.valence,
      usedValence,
      charge: n.charge,
    };
  }

  getFragments() {
    const adj = new Map();
    this.nodes.forEach((n) => adj.set(n.id, []));
    this.edges.forEach((e) => {
      if (e[0] < this.nodes.length && e[1] < this.nodes.length) {
        adj.get(e[0]).push(e[1]);
        adj.get(e[1]).push(e[0]);
      }
    });
    const visited = new Set();
    const frags = [];
    for (const n of this.nodes) {
      if (visited.has(n.id)) continue;
      const stack = [n.id];
      const comp = [];
      visited.add(n.id);
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        for (const nb of adj.get(cur)) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
      if (comp.length >= 2) frags.push(comp);
    }
    return frags.length > 0 ? frags : [this.nodes.map(n => n.id)];
  }

  canReactWith(other, env = { temperature: 298, light: 0 }) {
    if (!(other instanceof Chemical) || other.nodes.length < 2 || other.edges.length === 0) return false;
    const tempFactor = env.temperature / 298; // Scales bond energy
    const lightFactor = env.light / 100; // Influences polar reactions
    const hasReactiveAtoms = (chem) =>
      chem.nodes.some((n) => {
        const en = n.type / 255 * 4;
        const usedValence = chem.edges
          .filter((e) => e[0] === n.id || e[1] === n.id)
          .reduce((sum, e) => sum + (e[2] + 1), 0);
        return en >= 1.5 && en <= 3.5 && usedValence < n.valence && Math.abs(n.charge) <= 1;
      });
    if (!hasReactiveAtoms(this) || !hasReactiveAtoms(other)) return false;
    // Calculate average electronegativity and charge
    const avgEN1 = this.nodes.reduce((sum, n) => sum + (n.type / 255 * 4), 0) / this.nodes.length;
    const avgEN2 = other.nodes.reduce((sum, n) => sum + (n.type / 255 * 4), 0) / other.nodes.length;
    const enDiff = Math.abs(avgEN1 - avgEN2);
    const totalCharge1 = this.nodes.reduce((sum, n) => sum + n.charge, 0);
    const totalCharge2 = other.nodes.reduce((sum, n) => sum + n.charge, 0);
    const chargeDiff = Math.abs(totalCharge1 - totalCharge2);
    // Bond energy: favors reactions with moderate EN difference and compatible charges
    const bondEnergy = (1 / (1 + enDiff)) * (1 / (1 + chargeDiff * 0.5)) * tempFactor * (1 + lightFactor * 0.3);
    // Deterministic threshold: reaction occurs if bond energy is favorable
    return bondEnergy > 0.5; // Threshold mimics chemical stability
  }

  reactWith(other, env = { temperature: 298, light: 0 }, instructions = []) {
    if (!(other instanceof Chemical) || other.nodes.length < 2 || other.edges.length === 0 || !this.canReactWith(other, env)) {
      return { products: [], bondsFormed: 0, bondsBroken: 0, energy: 0 };
    }
    const mergedNodes = [
      ...this.nodes.map((n) => ({ ...n, id: n.id })),
      ...other.nodes.map((n) => ({ ...n, id: n.id + this.nodes.length })),
    ];
    const mergedEdges = [
      ...this.edges.map(([a, b, t]) => [a, b, t]),
      ...other.edges.map(([a, b, t]) => [
        a + this.nodes.length,
        b + this.nodes.length,
        t,
      ]),
    ];
    const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const initialSet = new Set(mergedEdges.map(([a, b]) => edgeKey(a, b)));
    const degree = new Map(mergedNodes.map((n) => [n.id, 0]));
    mergedEdges.forEach(([a, b, t]) => {
      if (a < mergedNodes.length && b < mergedNodes.length) {
        degree.set(a, (degree.get(a) ?? 0) + (t + 1));
        degree.set(b, (degree.get(b) ?? 0) + (t + 1));
      }
    });
    let bondsFormed = 0, bondsBroken = 0;
    if (instructions.length) {
      const tempChem = new Chemical(-1, []);
      tempChem.nodes = mergedNodes;
      tempChem.edges = mergedEdges;
      tempChem.executeOpcodes(instructions);
      mergedNodes.forEach((n, i) => (n.id = i));
      const validEdges = tempChem.edges.filter(
        (e) => e[0] < mergedNodes.length && e[1] < mergedNodes.length
      );
      bondsFormed = [...new Set(validEdges.map(([a, b]) => edgeKey(a, b)))].filter(
        (k) => !initialSet.has(k)
      ).length;
      bondsBroken = [...initialSet].filter(
        (k) => !new Set(validEdges.map(([a, b]) => edgeKey(a, b))).has(k)
      ).length;
      mergedEdges.splice(0, mergedEdges.length, ...validEdges);
    }
    const tempMerged = new Chemical(-1, []);
    tempMerged.nodes = mergedNodes.map((n, i) => ({ ...n, id: i }));
    tempMerged.edges = mergedEdges;
    const fragments = tempMerged.getFragments();
    const products = fragments
      .map((frag, idx) => Chemical.fromFragment(idx, tempMerged.nodes, frag, tempMerged.edges))
      .filter((chem) => chem instanceof Chemical && chem.nodes.length >= 2 && chem.edges.length > 0);
    const energy = Math.max(0, bondsFormed * 0.4 - bondsBroken * 0.2);
    return { products, bondsFormed, bondsBroken, energy };
  }
}
