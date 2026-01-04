import { Hypergraph } from "./hypergraph.js";
import { Cell } from "./cell.js";
import { Chemical } from "./chemical.js";

export class Flower {
  static currentId = 0;

  constructor(genotype) {
    this.genotype = genotype;
    this.graph = new Hypergraph();
    this.cells = [];
    this.cellsById = new Map();
    this.age = 0;
    this.id = Flower.currentId++;

    // External chemical pool
    this.externalChemicals = new Map();
    for (let i = 0; i < 16; i++) {
      const chem = new Chemical(`ext_chem_${i}`);
      chem.generateRandom(Math.floor(Math.random() * 3) + 1);
      this.externalChemicals.set(chem.id, {
        chemical: chem,
        amount: Math.random() * 5,
      });
    }

    this.initializeRootCell();
  }

  initializeRootCell() {
    const root = new Cell(
      0,
      this.genotype,
      { x: 0, y: 0 },
      { light: 1.0, temperature: 25 },
      this.modifyGraph.bind(this),
      0,
    );
    root.metrics.size = 1.0;
    root.metrics.age = 0;
    root.metrics.organ = "root";
    this.cells.push(root);
    this.cellsById.set(root.id, root);
  }

  getGraphData() {
    const data = this.graph.toGraphData();
    data.nodes.forEach((node) => {
      const cell = this.cells.find((c) => c.id === node.id);
      if (cell) {
        const phys = cell.getPhysicalBody();
        node.mass = phys.mass;
        node.stiffness = phys.stiffness;
        node.radius = phys.radius;
      }
    });
    return data;
  }

  modifyGraph(data) {
    // Hypergraph modification called by cells
    if (data.type === "applyProceduralRule") {
      const result = this.graph.applyProceduralRule(data.args);

      // Handle added cells
      if (result.added && result.added.length > 0) {
        const parentCell = this.cellsById.get(data.args.id);
        if (parentCell) {
          for (const newId of result.added) {
            const daughter = parentCell.divide(newId);
            daughter.position = {
              x: parentCell.position.x + (Math.random() - 0.5) * 0.2,
              y: parentCell.position.y + (Math.random() - 0.5) * 0.2,
            };
            this.cells.push(daughter);
            this.cellsById.set(daughter.id, daughter);
          }
        }
      }

      // Handle removed cells
      if (result.removed && result.removed.length > 0) {
        this.cells = this.cells.filter((c) => !result.removed.includes(c.id));
        result.removed.forEach(id => this.cellsById.delete(id));
      }

      return result;
    }

    return {};
  }

  grow() {
    // Stagger cell updates across 3 frames
    const updateBatchSize = Math.ceil(this.cells.length / 3);
    const batchIndex = this.age % 3;
    const startIdx = batchIndex * updateBatchSize;
    const endIdx = Math.min(startIdx + updateBatchSize, this.cells.length);

    // Phase 1: Absorption (all cells, cheap operation)
    for (const cell of this.cells) {
      cell.absorbChemicals(this.externalChemicals, 0.1);
    }

    // Phase 2 & 3: Only update subset of cells (1/3 per frame)
    // Take a snapshot to handle potential removals during batch
    const currentBatch = this.cells.slice(startIdx, endIdx);

    for (const cell of currentBatch) {
      if (!this.cellsById.has(cell.id)) continue;

      // Signaling
      const neighborIds = this._getNeighborIds(cell.id);
      const neighbors = neighborIds
        .map(id => this.cellsById.get(id))
        .filter(Boolean);
      
      cell.signalNeighbors(neighbors);

      // Update
      cell.update();
    }

    this.age++;
  }

  // Helper: Get neighbor IDs from hypergraph
  _getNeighborIds(cellId) {
    const vertexInfo = this.graph.getVertexInfo(cellId);
    return vertexInfo ? [...vertexInfo.neighbors] : [];
  }
}
