import { Hypergraph } from "./hypergraph.js";
import { Cell } from "./cell.js";
import { Chemical } from "./chemical.js";
import { ChemistryGPU } from "./chemistryGPU.js";

export class Flower {
  static currentId = 0;

  constructor(genotype, gpuDevice = null) {
    this.genotype = genotype;
    this.graph = new Hypergraph();
    this.cells = [];
    this.cellsById = new Map();
    this.age = 0;
    this.id = Flower.currentId++;
    
    // GPU chemistry processor (optional)
    this.chemistryGPU = null;
    if (gpuDevice) {
      this.chemistryGPU = new ChemistryGPU();
      this.chemistryGPU.init(gpuDevice);
    }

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
      
      // Invalidate neighbor caches after graph changes
      if ((result.added && result.added.length > 0) || (result.removed && result.removed.length > 0)) {
        this.cells.forEach(c => c.invalidateNeighborCache());
      }

      return result;
    }

    return {};
  }

  async grow() {
    this.age++;

    // Phase 1: Absorption (all cells, cheap operation)
    for (const cell of this.cells) {
      cell.absorbChemicals(this.externalChemicals, 0.1);
    }

    // Phase 2 & 3: Full Update
    const currentCells = [...this.cells];
    
    // If GPU available, batch reactions
    if (this.chemistryGPU) {
      // GPU path: batch all reactions
      const reactions = await this.chemistryGPU.processReactions(currentCells);
      
      // Apply GPU results (simplified - just marks cells as reacted)
      const reactedCells = new Set(reactions.map(r => r.cellId));
      
      for (const cell of currentCells) {
        if (!this.cellsById.has(cell.id)) continue;
        
        // Signaling
        if (!cell._neighborCacheValid) {
          const neighborIds = this._getNeighborIds(cell.id);
          cell._neighborCache = neighborIds
            .map(id => this.cellsById.get(id))
            .filter(Boolean);
          cell._neighborCacheValid = true;
        }
        cell.signalNeighbors(cell._neighborCache);
        
        // Update - skip reaction if GPU handled it
        if (reactedCells.has(cell.id)) {
          cell.tick(); // VM + descriptor update only
        } else {
          cell.update(); // Full update
        }
      }
    } else {
      // CPU path: original behavior
      for (const cell of currentCells) {
        if (!this.cellsById.has(cell.id)) continue;

        // Signaling - use cached neighbors
        if (!cell._neighborCacheValid) {
          const neighborIds = this._getNeighborIds(cell.id);
          cell._neighborCache = neighborIds
            .map(id => this.cellsById.get(id))
            .filter(Boolean);
          cell._neighborCacheValid = true;
        }
        
        cell.signalNeighbors(cell._neighborCache);

        // Update (Logic + Reactions + Descriptor Sync)
        cell.update();
      }
    }
  }

  // Helper: Get neighbor IDs from hypergraph
  _getNeighborIds(cellId) {
    const vertexInfo = this.graph.getVertexInfo(cellId);
    return vertexInfo ? [...vertexInfo.neighbors] : [];
  }
}
