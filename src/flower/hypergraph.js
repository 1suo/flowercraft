export class HyperGraph {
  constructor() {
    this.cells = new Map(); // Map<cellId, Cell>
    this.hyperedges = new Map(); // Map<edgeType, Set<Cell[]>>
  }

  addCell(cell) {
    this.cells.set(cell.id, cell);
  }

  addHyperedge(edgeType, cells) {
    if(!this.hyperedges.has(edgeType)) {
      this.hyperedges.set(edgeType, new Set());
    }
    this.hyperedges.get(edgeType).add(new Set(cells));
  }

  getNeighbors(cell, edgeType = 'adjacent') {
    const neighbors = new Set();
    this.hyperedges.get(edgeType)?.forEach(edge => {
      if(edge.has(cell)) {
        edge.forEach(c => {
          if(c !== cell) neighbors.add(c);
        });
      }
    });
    return Array.from(neighbors);
  }
}
