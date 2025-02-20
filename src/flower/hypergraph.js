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

    {
      patternFunc: (hyperedges) => {
        // Helper to get all edges in a hyperedge (sorted pairs)
        const getEdges = (he) => {
          const edges = [];
          for (let i = 0; i < he.length; i++) {
	    edges.push([he[i], he[i+1]||he[0]].sort());
          }
	  console.log("edges", edges);
          return edges;
        };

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
	    console.log("third",third);
            return { hyperedge: he, uniqueEdge, third };
          }
        }
        return null;
      },

      transformFunc: (graph, { hyperedge, uniqueEdge, third }) => {
        const newVertex = Math.max(...graph.getAllVertices()) + 1;

        // Create new hyperedges preserving original structure
        const newHe1 = [uniqueEdge[0], third, newVertex];
        const newHe2 = [uniqueEdge[0], third, newVertex];

        graph.edges.delete(hyperedge);
        graph.edges.add(newHe1.sort());
        graph.edges.add(newHe2.sort());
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

    if (!match) return; // No match, do nothing

    rule.transformFunc(this, match); // Apply the transformation
  }

  toGraphData() {
    const nodes = Array.from(
      new Set([...this.edges].flatMap((edge) => [...edge]))
    ).map((id) => ({ id }));

    const links = new Set();
    const indices = [];

    for (const edge of this.edges) {
      const edgeArray = [...edge].sort((a, b) => a - b); // Ensure order consistency

      for (let i = 1; i < edgeArray.length; i++) {
        const link = JSON.stringify({
          source: edgeArray[i - 1],
          target: edgeArray[i],
        });

        if (!links.has(link)) {
          links.add(link);
        }

        indices.push(edgeArray[i]);
      }
    }

    return {
      nodes,
      links: [...links].map((link) => JSON.parse(link)),
      indices,
    };
  }
}
