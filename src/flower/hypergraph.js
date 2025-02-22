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
        console.log("selectedHyperedges", selectedHyperedges);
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

  constructor() {
    this.edges = new Set([[0, 1]]);
  }

  // Ensures edges are stored in sorted, unique sets
  normalizeEdge(edgeArray) {
    return new Set([...edgeArray].sort((a, b) => a - b));
  }

  getAllVertices() {
    return [...this.edges].flatMap((edge) => [...edge]);
  }

  extendVertex(vertex) {
    const newVertex = Math.max(...this.getAllVertices()) + 1;
    this.edges.add([vertex, newVertex]);
    return { added: [newVertex] };
  }

  extendVertexToTriangle(vertex) {
    const newVertex1 = Math.max(...this.getAllVertices()) + 1;
    const newVertex2 = Math.max(...this.getAllVertices()) + 2;

    this.edges.add([vertex, newVertex1, newVertex2]);
    return { added: [newVertex1, newVertex2] };
  }

  growVertexFromOpenEdge(vertex) {
    const connectedEdges = [...this.edges].filter((edge) =>
      edge.includes(vertex)
    );
    const uniquePairs = new Set();

    // Collect unique 2-element edges
    for (const edge of connectedEdges) {
      for (let i = 0; i < edge.length; i++) {
        for (let j = i + 1; j < edge.length; j++) {
          uniquePairs.add(JSON.stringify([edge[i], edge[j]].sort()));
        }
      }
    }

    // If only two unique pairs, perform the split
    if (uniquePairs.size === 2) {
      const newVertex = Math.max(...this.getAllVertices()) + 1;

      for (const edge of connectedEdges) {
        this.edges.delete(edge);
        this.edges.add([...edge, newVertex]); // Extend hyperedges
      }
      return { added: [newVertex] };
    }

    return {};
  }

  removeVertex(vertex) {
    const removedVertices = new Set([vertex]); // Start with the initial vertex

    // Remove the vertex from edges
    this.edges = new Set(
      [...this.edges]
        .map((edge) => edge.filter((v) => v !== vertex)) // Remove occurrences
        .filter((edge) => edge.length > 1) // Remove single-vertex edges
    );

    // Find all connected vertices starting from vertex 0
    const connectedVertices = this.getConnectedVertices(0);

    // Get all vertices in the graph
    const allVertices = new Set([...this.edges].flat());

    // Find and remove loose vertices
    for (const v of allVertices) {
      if (!connectedVertices.has(v)) {
        removedVertices.add(v);
        this.edges = new Set(
          [...this.edges].filter((edge) => !edge.includes(v))
        );
      }
    }

    return { removed: Array.from(removedVertices) };
  }

  getConnectedVertices(startVertex) {
    const visited = new Set();
    const stack = [startVertex];

    while (stack.length > 0) {
      const vertex = stack.pop();
      if (!visited.has(vertex)) {
        visited.add(vertex);
        for (const edge of this.edges) {
          if (edge.includes(vertex)) {
            stack.push(...edge.filter((v) => !visited.has(v)));
          }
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
  }

  toGraphData() {
    // Step 1: Collect all unique node IDs
    const uniqueNodeIds = new Set();
    this.edges.forEach((edge) =>
      edge.forEach((nodeId) => uniqueNodeIds.add(nodeId))
    );

    // Step 2: Create the nodes array and an ID-to-index map
    const nodes = Array.from(uniqueNodeIds).map((id) => ({ id }));
    //Add fx fy fz =0 to node 0
    nodes[0].fx = 0;
    nodes[0].fy = 0;
    nodes[0].fz = 0;
    const nodeIdToIndex = new Map(nodes.map((node, index) => [node.id, index]));

    // Step 3: Generate both links and indices
    const links = [];
    const indices = [];

    for (const edge of this.edges) {
      const edgeArray = Array.from(edge).sort((a, b) => a - b); // Ensure consistency

      // Create links for graph edges
      for (let i = 1; i <= edgeArray.length; i++) {
        const source = edgeArray[i - 1];
        const target = edgeArray[i] || edgeArray[0];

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
