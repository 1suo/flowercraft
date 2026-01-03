/**
 * VF3 Algorithm for Subgraph Isomorphism
 * Optimized for performance with pruning rules.
 */
export class VF3 {
  constructor(patternGraph, targetGraph, options = {}) {
    this.options = options;
    this.g1 = this.preprocess(patternGraph);
    this.g2 = this.preprocess(targetGraph);
    this.n1 = this.g1.nodes.length;
    this.n2 = this.g2.nodes.length;
    this.nodeCompat = options.nodeCompat || (() => true);
    this.edgeCompat = options.edgeCompat || (() => true);
  }

  preprocess(graph) {
    const nodes = graph.nodes.map(n => n.id);
    const nodeData = new Map(graph.nodes.map(n => [n.id, n]));
    const adj = new Map();
    const revAdj = new Map();
    
    nodes.forEach(id => {
      adj.set(id, new Map());
      revAdj.set(id, new Map());
    });

    graph.links.forEach(link => {
      // Forward direction
      adj.get(link.source).set(link.target, link);
      revAdj.get(link.target).set(link.source, link);

      // Reverse direction (if undirected)
      if (this.options.undirected) {
        adj.get(link.target).set(link.source, link);
        revAdj.get(link.source).set(link.target, link);
      }
    });

    return { nodes, nodeData, adj, revAdj };
  }

  solve(findFirst = false) {
    // console.log(`VF3 Solving: Pattern N=${this.n1}, Target N=${this.n2}`);
    if (this.n1 > this.n2) return [];

    const solutions = [];
    const core1 = new Map(); // g1 node -> g2 node
    const core2 = new Map(); // g2 node -> g1 node

    // Tin/Tout sets for pruning
    const tin1 = new Set(), tout1 = new Set();
    const tin2 = new Set(), tout2 = new Set();

    this.match(core1, core2, tin1, tout1, tin2, tout2, solutions, findFirst);
    // console.log(`VF3 Solutions: ${solutions.length}`);
    return solutions;
  }

  match(core1, core2, tin1, tout1, tin2, tout2, solutions, findFirst) {
    if (findFirst && solutions.length > 0) return;

    if (core1.size === this.n1) {
      solutions.push(new Map(core1));
      return;
    }

    const [u, candidates] = this.getCandidates(core1, core2, tin1, tout1, tin2, tout2);

    for (const v of candidates) {
      if (this.isFeasible(u, v, core1, core2, tin1, tout1, tin2, tout2)) {
        // Update state
        core1.set(u, v);
        core2.set(v, u);
        
        const addedTin1 = this.updateTerminalSet(u, this.g1.revAdj, tin1, core1);
        const addedTout1 = this.updateTerminalSet(u, this.g1.adj, tout1, core1);
        const addedTin2 = this.updateTerminalSet(v, this.g2.revAdj, tin2, core2);
        const addedTout2 = this.updateTerminalSet(v, this.g2.adj, tout2, core2);

        this.match(core1, core2, tin1, tout1, tin2, tout2, solutions, findFirst);

        // Restore state
        core1.delete(u);
        core2.delete(v);
        addedTin1.forEach(n => tin1.delete(n));
        addedTout1.forEach(n => tout1.delete(n));
        addedTin2.forEach(n => tin2.delete(n));
        addedTout2.forEach(n => tout2.delete(n));

        if (findFirst && solutions.length > 0) return;
      }
    }
  }

  getCandidates(core1, core2, tin1, tout1, tin2, tout2) {
    let u = -1;
    if (tout1.size > 0) u = [...tout1][0];
    else if (tin1.size > 0) u = [...tin1][0];
    else {
      u = this.g1.nodes.find(n => !core1.has(n));
    }

    const uData = this.g1.nodeData.get(u);
    let candidates = [];
    if (tout1.has(u)) {
      candidates = [...tout2].filter(v => !core2.has(v));
    } else if (tin1.has(u)) {
      candidates = [...tin2].filter(v => !core2.has(v));
    } else {
      candidates = this.g2.nodes.filter(v => !core2.has(v) && !tin2.has(v) && !tout2.has(v));
    }

    // Filter by node semantic compatibility
    candidates = candidates.filter(v => this.nodeCompat(uData, this.g2.nodeData.get(v)));

    return [u, candidates];
  }

  isFeasible(u, v, core1, core2, tin1, tout1, tin2, tout2) {
    const adj1 = this.g1.adj.get(u), adj2 = this.g2.adj.get(v);
    const rev1 = this.g1.revAdj.get(u), rev2 = this.g2.revAdj.get(v);

    // Rule: Mapped neighbors must map to each other and edges must be compatible
    for (const [n1, link1] of adj1) {
      if (core1.has(n1)) {
        const v_target = core1.get(n1);
        const link2 = adj2.get(v_target);
        if (!link2 || !this.edgeCompat(link1, link2)) return false;
      }
    }
    for (const [n1, link1] of rev1) {
      if (core1.has(n1)) {
        const v_source = core1.get(n1);
        const link2 = rev2.get(v_source);
        if (!link2 || !this.edgeCompat(link1, link2)) return false;
      }
    }

    // Subgraph isomorphism reverse check (only structural, edges handled above)
    for (const [n2, link2] of adj2) {
        if (core2.has(n2)) {
            if (!adj1.has(core2.get(n2))) return false;
        }
    }
    for (const [n2, link2] of rev2) {
        if (core2.has(n2)) {
            if (!rev1.has(core2.get(n2))) return false;
        }
    }

    // Pruning by degrees in terminal sets
    let countTin1 = 0, countTout1 = 0, countNew1 = 0;
    adj1.forEach((_, n) => {
        if (!core1.has(n)) {
            if (tout1.has(n)) countTout1++;
            else if (tin1.has(n)) countTin1++;
            else countNew1++;
        }
    });

    let countTin2 = 0, countTout2 = 0, countNew2 = 0;
    adj2.forEach((_, n) => {
        if (!core2.has(n)) {
            if (tout2.has(n)) countTout2++;
            else if (tin2.has(n)) countTin2++;
            else countNew2++;
        }
    });

    if (countTin1 > countTin2 || countTout1 > countTout2 || countNew1 > countNew2) return false;

    return true;
  }

  updateTerminalSet(node, adjMap, set, core) {
    const added = [];
    adjMap.forEach((_, n) => {
      if (!core.has(n) && !set.has(n)) {
        set.add(n);
        added.push(n);
      }
    });
    return added;
  }

}
