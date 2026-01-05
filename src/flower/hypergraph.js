import { config } from '../config.js';

export class Hypergraph {
  constructor() {
    this.edges = new Set([[0]]);
    this.vertexInfo = new Map();
    for (const edge of this.edges) {
      this.updateVertexInfo(edge, 1);
    }
    this.MAX_VERTICES = config.hypergraph.maxVertices;
  }

  matchVertex(vertex, encodedCondition) {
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

  executeAction(vertex, encodedAction) {
    if (Math.max(...this.getAllVertices()) + 1 > this.MAX_VERTICES) {
      return { added: [], removed: [] };
    }

    let added = [];
    let removed = [];
    let A = encodedAction[0] === "1"; // Add 2 or 1 vertex
    let B = encodedAction[1] === "1"; // Connect children to open edges
    let C = encodedAction[2] === "1"; // Connect children to each other
    let D = encodedAction[3] === "1"; // Remove original

    let E = encodedAction[4] === "1";
    let F = encodedAction[5]; // Stich neighbors

    let vInfo = this.getVertexInfo(vertex);
    let openEdges = [...vInfo.edgeTypes.entries()].filter((e) => e[1] === 1);
    openEdges = openEdges.map((e) => e[0].split("-").map((v) => parseInt(v)));

    if (F === 2 && openEdges.length === 2) {
      // Stich neighbors with hyperedge
      const neighbor1 =
        openEdges[0][0] === vertex ? openEdges[0][1] : openEdges[0][0];
      const neighbor2 =
        openEdges[1][0] === vertex ? openEdges[1][1] : openEdges[1][0];
      const edge = [neighbor2, neighbor1, vertex];

      this.edges.add(edge);
      this.updateVertexInfo(edge, 1);

      return { added, removed };
    } else if (F === 1 && openEdges.length === 2) {
      // Merge neighbors
      const neighbor1 =
        openEdges[0][0] === vertex ? openEdges[0][1] : openEdges[0][0];
      const neighbor2 =
        openEdges[1][0] === vertex ? openEdges[1][1] : openEdges[1][0];

      this.edges.forEach((edge) => {
        if (edge.includes(neighbor2) && !edge.includes(neighbor1)) {
          const newEdge = edge.map((v) => (v === neighbor2 ? neighbor1 : v));
          this.edges.delete(edge);
          this.updateVertexInfo(edge, 0);
          this.edges.add(newEdge);
          this.updateVertexInfo(newEdge, 1);
        }
      });
      removed.push(neighbor2);
      this.removeVertex(neighbor2);

      return { added, removed };
    }

    if (D) {
      removed.push(vertex);
      this.removeVertex(vertex);
      if (F && vInfo.neighbors.length === 3) {
        const edge = [...vInfo.neighbors];
        this.edges.add(edge);
        this.updateVertexInfo(edge, 1);
      }
      return { added, removed };
    }

    const allVertices = this.getAllVertices();
    let newVertex1 = (allVertices.length > 0 ? Math.max(...allVertices) : 0) + 1;
    added.push(newVertex1);

    if (A) {
      let newVertex2 = newVertex1 + 1;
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
        this.edges.add(edge1);
        this.edges.add(edge2);
        this.updateVertexInfo(edge1, 1);
        this.updateVertexInfo(edge2, 1);
      } else {
        for (let e of openEdges) {
          const neighbor = e[0] === vertex ? e[1] : e[0];
          const edge = [added[0], neighbor, vertex];
          this.edges.add(edge);
          this.updateVertexInfo(edge, 1);
        }
      }
    }

    if (C && added.length === 2) {
      const edge = [added[0], added[1], vertex];
      this.edges.add(edge);
      this.updateVertexInfo(edge, 1);
    } else {
      for (let newV of added) {
        const edge = [vertex, newV];
        this.edges.add(edge);
        this.updateVertexInfo(edge, 1);
      }
    }

    if (E) {
      //Subdivide all connected hyperedges
      this.edges.forEach((edge) => {
        if (edge.includes(vertex) && Math.max(...this.getAllVertices()) + 1 > this.MAX_VERTICES) {
          let newV = Math.max(...this.getAllVertices()) + 1;
          added.push(newV);
          const newEdge1 = [edge[0], edge[1], newV];
          const newEdge2 = [edge[0], edge[2], newV];
          const newEdge3 = [edge[2], edge[1], newV];
          this.edges.delete(edge);
          this.updateVertexInfo(edge, 0);
          this.edges.add(newEdge1);
          this.updateVertexInfo(newEdge1, 1);
          this.edges.add(newEdge2);
          this.updateVertexInfo(newEdge2, 1);
          this.edges.add(newEdge3);
          this.updateVertexInfo(newEdge3, 1);
        }
      });
    }


    return { added, removed };
  }

  applyProceduralRule({ id, match, action }) {
    if (true) {
    // if (this.matchVertex(id, match)) {
      // console.log("APPLY RULE", id, match, action, this.matchVertex(id, match));
      return this.executeAction(id, action);
    }
    return {};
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

  getVertexInfo(vertex) {
    return (
      this.vertexInfo.get(vertex) || {
        neighbors: new Set(),
        edgeTypes: new Map(),
      }
    );
  }

  normalizeEdge(edgeArray) {
    return new Set([...edgeArray].sort((a, b) => a - b));
  }

  getAllVertices() {
    return [...this.edges].flatMap((edge) => [...edge]);
  }

  removeVertex(vertex) {
    const removedVertices = new Set([vertex]); // Track removed vertices

    // Remove edges that contain the vertex and update vertexInfo
    this.edges = new Set(
      [...this.edges].filter((edge) => {
        if (edge.includes(vertex)) {
          edge.forEach((v) => {
            if (this.vertexInfo[v]) {
              this.vertexInfo[v].neighbors.delete(vertex);
              this.vertexInfo[v].edgeTypes.delete(
                `${Math.min(v, vertex)}-${Math.max(v, vertex)}`
              );
            }
          });
          return false; // Remove this edge
        }
        return true;
      })
    );

    // Find all connected vertices starting from vertex 0
    const connectedVertices = this.getConnectedVertices(0);

    // Get all vertices in the graph
    const allVertices = new Set([...this.edges].flat());

    // Find and remove loose (disconnected) vertices
    for (const v of allVertices) {
      if (!connectedVertices.has(v)) {
        removedVertices.add(v);
        this.edges = new Set(
          [...this.edges].filter((edge) => !edge.includes(v))
        );
        delete this.vertexInfo[v];
      }
    }

    // Finally, remove the deleted vertex from vertexInfo
    delete this.vertexInfo[vertex];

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
