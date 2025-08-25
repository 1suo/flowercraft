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

  applyOpcode(vm, r) {
    // Map 'r' to an atomic/bond operation or property modification
    switch (r) {
      case 0:
        // Add a random atom based on VM state
        this.executeOpcodes([
          { code: OPCODES.ADD_ATOM, params: { type: Math.floor(vm.R * 256) } },
        ]);
        break;
      case 1:
        // Form a bond between two existing nodes if possible
        if (this.nodes.length >= 2) {
          const src = 0,
            dst = 1;
          this.executeOpcodes([
            {
              code: OPCODES.FORM_BOND,
              params: { srcId: src, dstId: dst, bondType: 0 },
            },
          ]);
        }
        break;
      case 2:
        // Set property (charge, type, etc.) based on VM.R
        if (this.nodes.length > 0) {
          this.executeOpcodes([
            {
              code: OPCODES.SET_PROPERTY,
              params: { nodeId: 0, prop: "charge", value: vm.R },
            },
          ]);
        }
        break;
      default:
        break;
    }
  }

  readMetric(r, vm) {
    switch (r) {
      case 0:
        return this.nodes.length; // Number of atoms
      case 1:
        return this.edges.length; // Number of bonds
      case 2:
        return this.nodes.reduce((sum, n) => sum + n.charge, 0); // Total charge
      default:
        return 0.0;
    }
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

  generateRandom(nodeCount = 5) {
    nodeCount = Math.max(1, Math.min(8, nodeCount));
    this.nodes = [];
    this.edges = [];

    for (let i = 0; i < nodeCount; i++) {
      // Weighted distribution mimicking organic chemistry
      const rand = Math.random();
      let valence, enValue, radius;

      // Valence: ~50% valence 4 (C), 35% valence 1 (H), 10% valence 2 (O), 5% valence 3 (N)
      if (rand < 0.5) {
        valence = 3; // Valence 4 (C)
      } else if (rand < 0.85) {
        valence = 0; // Valence 1 (H)
      } else if (rand < 0.95) {
        valence = 1; // Valence 2 (O)
      } else {
        valence = 2; // Valence 3 (N)
      }

      // Electronegativity: Favor C, H, O, N (2.0-3.5)
      // ~60% in 2.0-3.0 (C, H), 30% in 3.0-3.5 (O, N), 10% in 3.5-4.0 (halogens)
      const enRand = Math.random();
      if (enRand < 0.6) {
        enValue = 2.0 + Math.random() * 1.0; // 2.0-3.0
      } else if (enRand < 0.9) {
        enValue = 3.0 + Math.random() * 0.5; // 3.0-3.5
      } else {
        enValue = 3.5 + Math.random() * 0.5; // 3.5-4.0
      }

      // Radius: Favor 0.6-1.0 Å (C, H, O, N)
      // ~80% in 0.6-1.0 Å, 15% in 1.0-1.5 Å, 5% in 0.3-0.6 Å
      const radiusRand = Math.random();
      if (radiusRand < 0.8) {
        radius = 0.6 + Math.random() * 0.4; // 0.6-1.0 Å
      } else if (radiusRand < 0.95) {
        radius = 1.0 + Math.random() * 0.5; // 1.0-1.5 Å
      } else {
        radius = 0.3 + Math.random() * 0.3; // 0.3-0.6 Å
      }

      // Encode into 8-bit type
      const valenceBits = valence & 0b11;
      const enBits = Math.floor(enValue * 3.75) & 0b1111;
      const radiusBits = Math.floor((radius - 1) / 0.5) & 0b11;
      const type = ((radiusBits << 6) | (enBits << 2) | valenceBits) % 256;

      this.nodes.push({
        atomId: atomCounter++,
        type,
        id: i,
        charge: 0,
        x: ((i % 3) - 1) * 5,
        y: ((Math.floor(i / 3) % 3) - 1) * 5,
        z: ((Math.floor(i / 9) % 3) - 1) * 5,
      });
    }

    for (let i = 1; i < this.nodes.length; i++) {
      const newAtom = this.nodes[i];
      let bestCandidate = null;
      let bestEnergy = Infinity;

      for (let j = 0; j < i; j++) {
        const candidate = this.nodes[j];
        const candidateUnsat = Chemical.getUnsaturatedSlots(
          candidate,
          this.edges,
        );
        const newAtomUnsat = Chemical.getUnsaturatedSlots(newAtom, this.edges);
        if (candidateUnsat <= 0 || newAtomUnsat <= 0) continue;

        const energy = -Chemical.bondEnergy(newAtom, candidate);
        const enDiff = Math.abs(
          Chemical.extractEN(newAtom.type) - Chemical.extractEN(candidate.type),
        );
        if (energy < bestEnergy && enDiff < 2.0) {
          bestEnergy = energy;
          bestCandidate = candidate;
        }
      }

      if (bestCandidate && -bestEnergy > 0.4) {
        this.edges.push([newAtom.id, bestCandidate.id, 0]);
        this.adjustCharges(newAtom, bestCandidate, 0);
      }
    }

    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const a = this.nodes[i],
          b = this.nodes[j];
        if (
          Chemical.getUnsaturatedSlots(a, this.edges) > 0 &&
          Chemical.getUnsaturatedSlots(b, this.edges) > 0 &&
          !this.edges.some(
            (e) =>
              (e[0] === a.id && e[1] === b.id) ||
              (e[0] === b.id && e[1] === a.id),
          )
        ) {
          const energy = Chemical.bondEnergy(a, b);
          const enDiff = Math.abs(
            Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
          );
          if (energy > 0.4 && enDiff < 2.0) {
            this.edges.push([a.id, b.id, 0]);
            this.adjustCharges(a, b, 0);
          }
        }
      }
    }
  }

  adjustCharges(a, b, bondType) {
    const enA = Chemical.extractEN(a.type);
    const enB = Chemical.extractEN(b.type);
    const enDiff = Math.abs(enA - enB);
    if (enDiff > 0.5) {
      const moreEN = enA > enB ? a : b;
      const lessEN = enA > enB ? b : a;
      moreEN.charge = Math.max(
        moreEN.charge - (bondType + 1),
        -Chemical.extractValence(moreEN.type),
      );
      lessEN.charge = Math.min(
        lessEN.charge + (bondType + 1),
        Chemical.extractValence(lessEN.type),
      );
    }
  }

  executeOpcodes(opcodes) {
    for (const op of opcodes) {
      switch (op.code) {
        case OPCODES.ADD_ATOM:
          this.nodes.push({
            atomId: atomCounter++,
            type: op.params.type,
            id: this.nodes.length,
            charge: 0,
            x: ((this.nodes.length % 3) - 1) * 5,
            y: ((Math.floor(this.nodes.length / 3) % 3) - 1) * 5,
            z: ((Math.floor(this.nodes.length / 9) % 3) - 1) * 5,
          });
          break;
        case OPCODES.FORM_BOND:
          const { srcId, dstId, bondType } = op.params;
          if (
            srcId >= this.nodes.length ||
            dstId >= this.nodes.length ||
            srcId === dstId
          )
            break;
          const a = this.nodes[srcId],
            b = this.nodes[dstId];
          if (
            Chemical.getUnsaturatedSlots(a, this.edges) <= 0 ||
            Chemical.getUnsaturatedSlots(b, this.edges) <= 0
          )
            break;
          if (
            !this.edges.some(
              (e) =>
                (e[0] === srcId && e[1] === dstId) ||
                (e[0] === dstId && e[1] === srcId),
            )
          ) {
            const enDiff = Math.abs(
              Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
            );
            if (enDiff < 2.0 && Chemical.bondEnergy(a, b, bondType) > 0.4) {
              this.edges.push([srcId, dstId, bondType]);
              this.adjustCharges(a, b, bondType);
            }
          }
          break;
        case OPCODES.SET_PROPERTY:
          break;
      }
    }
  }

  canReactWith(other, env = { temperature: 298, light: 50 }) {
    if (!(other instanceof Chemical)) return false;

    const hasReactiveSites = (chem) =>
      chem.nodes.some((n) => Chemical.getUnsaturatedSlots(n, chem.edges) > 0);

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

    for (const a of this.nodes) {
      for (const b of other.nodes) {
        if (
          Chemical.getUnsaturatedSlots(a, this.edges) > 0 &&
          Chemical.getUnsaturatedSlots(b, other.edges) > 0
        ) {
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
      if (other.nodes.length === 0) {
        const threshold =
          0.35 * (env.temperature / 298 + (env.light / 100) * 0.2);
        let bondsBroken = 0;
        const newEdges = [];
        for (const e of this.edges) {
          const a = this.nodes[e[0]],
            b = this.nodes[e[1]];
          const energy = Chemical.bondEnergy(a, b, e[2]);
          if (energy < threshold) {
            bondsBroken++;
          } else {
            newEdges.push(e);
          }
        }
        this.edges = newEdges;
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

    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = 0; j < other.nodes.length; j++) {
        const a = mergedNodes[i],
          b = mergedNodes[j + offset];
        if (
          Chemical.getUnsaturatedSlots(a, mergedEdges) > 0 &&
          Chemical.getUnsaturatedSlots(b, mergedEdges) > 0
        ) {
          const energy = Chemical.bondEnergy(a, b);
          const enDiff = Math.abs(
            Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
          );
          if (energy > 0.3 && enDiff < 2.0) {
            mergedEdges.push([a.id, b.id, 0]);
            this.adjustCharges(a, b, 0);
            bondsFormed++;
          }
        }
      }
    }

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

    const fragments = this.getFragmentsFromGraph(mergedNodes, mergedEdges);
    const products = fragments
      .map((fragNodes, idx) =>
        Chemical.fromFragment(idx, mergedNodes, fragNodes, mergedEdges),
      )
      .filter((c) => c && c.nodes.length >= 1);

    return { products, bondsFormed, bondsBroken };
  }

  getFragmentsFromGraph(nodes, edges) {
    const adj = new Map();
    nodes.forEach((n) => adj.set(n.id, []));
    edges.forEach(([a, b]) => {
      adj.get(a).push(b);
      adj.get(b).push(a);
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
        for (const nb of adj.get(cur)) {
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
    return chem;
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

  setPosition(pos) {
    this.position = { ...pos };
  }
}
