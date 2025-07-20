import { Hypergraph } from "./hypergraph.js";
import { Cell } from "./cell.js";

export class Flower {
  static currentId = 0

  constructor(genotype) {
    this.genotype = genotype;
    this.graph = new Hypergraph();
    this.cells = [];
    this.age = 0;
    this.id = Flower.currentId++;
    this.initializeRootCell();
  }

  initializeRootCell() {
    let root = new Cell(
      0,
      this.genotype,
      { x: 0, y: 0 },
      { light: 1.0, temperature: 25 },
      this.modifyGraph.bind(this),
      0
    );
    root.metrics.size = 1.0;
    root.metrics.age = 0;
    root.metrics.organ = "root";
    this.cells.push(root);
  }

  getGraphData() {
    return this.graph.toGraphData();
  }

  modifyGraph(data) {
    const newIds = this.graph[data.type](data.args);
    if (newIds.added) {
      const cell = this.cells.find((c) => c.id === data.args.id);
      for (let newId of newIds.added) {
        const newCell = cell.divide(newId);
        this.cells.push(newCell);
      }
    }
    if (newIds.removed) {
      for (let id of newIds.removed) {
        this.cells = this.cells.filter((c) => c.id !== id);
      }
    }
  }

  grow() {
    for (let cell of this.cells) {
      cell.update();
    }
    this.age++;
  }
}
