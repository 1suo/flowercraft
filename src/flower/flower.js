import { HyperGraph } from './hypergraph.js';
import { Cell } from './cell.js';

export class Flower {
  constructor(genotype) {
    this.genotype = genotype;
    this.graph = new HyperGraph();
    this.initializeRootCell();
  }

  initializeRootCell() {
    const rootCell = new Cell();
    this.graph.addCell(rootCell);
    this.graph.addHyperedge('root', [rootCell]);
  }

  grow() {
    const newCells = [];
    
    this.graph.cells.forEach(cell => {
      if(cell.chemicals.get('cytokinin') > 0.3) {
        const newCell = this.divideCell(cell);
        newCells.push(newCell);
      }
    });

    newCells.forEach(cell => {
      cell.expressGenes(this.genotype);
      this.graph.addHyperedge('adjacent', [cell.parent, cell]);
    });
  }

  divideCell(parent) {
    const newCell = new Cell();
    this.graph.addCell(newCell);
    return newCell;
  }
}
