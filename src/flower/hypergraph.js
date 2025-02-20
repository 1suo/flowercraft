export class Hypergraph {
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
          if (edge.has(sharedVertex)) {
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
          newEdges.add(graph.normalizeEdge([...edge, maxVertex++])); // Expands every edge uniquely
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

          const newHe = [uniqueEdge[0], uniqueEdge[1], newVertex];

          graph.edges.add(newHe.sort());
	  console.log("graph", graph);
        }
      },
    },
  ];

  constructor() {
    this.edges = new Set([
      [1, 2, 3],
      [1, 3, 4],
      [1, 4, 5],
      [1, 5, 2],
    ]);
  }

  // Ensures edges are stored in sorted, unique sets
  normalizeEdge(edgeArray) {
    return new Set([...edgeArray].sort((a, b) => a - b));
  }

  getAllVertices() {
    return [...this.edges].flatMap((edge) => [...edge]);
  }

  applyRule(ruleIndex) {
    if (ruleIndex < 0 || ruleIndex >= Hypergraph.rules.length) return;

    const rule = Hypergraph.rules[ruleIndex];
    const match = rule.patternFunc(this.edges);

    if (!match) return;

    rule.transformFunc(this, match);
  }

  toGraphData() {
    // Step 1: Collect all unique node IDs
    const uniqueNodeIds = new Set();
    this.edges.forEach((edge) =>
      edge.forEach((nodeId) => uniqueNodeIds.add(nodeId))
    );

    // Step 2: Create the nodes array and an ID-to-index map
    const nodes = Array.from(uniqueNodeIds).map((id) => ({ id }));
    const nodeIdToIndex = new Map(nodes.map((node, index) => [node.id, index]));

    // Step 3: Generate both links and indices
    const links = [];
    const indices = [];

    for (const edge of this.edges) {
      const edgeArray = Array.from(edge).sort((a, b) => a - b); // Ensure consistency

      // Create links for graph edges
      for (let i = 1; i <= edgeArray.length; i++) {
        const source = edgeArray[i - 1];
        const target = edgeArray[i]||edgeArray[0];

        links.push({ source, target });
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
}
