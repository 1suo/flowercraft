export class Hypergraph {
  constructor() {
    this.rules = [
      {
        match: [2, 4, 5],
        replace: [5, "new", 1],
      },
    ];
    this.hyperedges = [];
    this.addHyperedge([1, 2, 3]);
    this.nextVertexId = 1;
  }

  // Add a new hyperedge to the hypergraph
  addHyperedge(edge) {
    this.hyperedges.push(edge);
  }

  // Apply a transformation rule to the hypergraph
  applyRule(index) {
    const { match, replace } = this.rules[index];
    let applied = false;

    this.hyperedges = this.hyperedges.flatMap((edge) => {
      const matchIndex = this.findMatch(edge, match);
      if (matchIndex !== -1) {
        applied = true;
        return this.replaceEdge(edge, matchIndex, match, replace);
      }
      return [edge];
    });

    return applied;
  }

  // Find the starting index of a match within an edge
  findMatch(edge, match) {
    for (let i = 0; i <= edge.length - match.length; i++) {
      if (this.isMatch(edge.slice(i, i + match.length), match)) {
        return i;
      }
    }
    return -1;
  }

  // Check if a segment of an edge matches the pattern
  isMatch(segment, match) {
    return JSON.stringify(segment) === JSON.stringify(match);
  }

  // Replace the matched segment within an edge
  replaceEdge(edge, index, match, replace) {
    const newVertex = this.nextVertexId++;
    const newEdge = [
      ...edge.slice(0, index),
      ...replace.map((v) => (v === "new" ? newVertex : v)),
      ...edge.slice(index + match.length),
    ];
    return [newEdge];
  }

  toGraphData() {
    const nodes = Array.from(new Set(this.hyperedges.flat())).map((id) => ({
      id,
    }));
    const links = this.hyperedges.flatMap((edge) =>
      edge
        .map((node, i) =>
          i > 0 ? { source: edge[i - 1], target: node } : null
        )
        .filter(Boolean)
    );
    return { nodes, links };
  }
}
