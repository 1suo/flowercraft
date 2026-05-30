import { Hypergraph } from "./hypergraph.js";
import { Cell } from "./cell.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";

export const CONTEXT_MODES = {
  AUTOINJECT: "autoinject",
  ENDLESS: "endless",
  MANUAL: "manual",
};

const DEFAULT_CONTEXT_MODE = CONTEXT_MODES.AUTOINJECT;
const DEFAULT_CONTEXT_FLUX_RATE = 0.08;
export const DEFAULT_CONTEXT_AMOUNT = 2000;
export const DEFAULT_CONTEXT_COUNT = 12;

function normalizeContextMode(mode) {
  return Object.values(CONTEXT_MODES).includes(mode) ? mode : DEFAULT_CONTEXT_MODE;
}

function normalizeFluxRate(rate) {
  if (!Number.isFinite(rate)) return DEFAULT_CONTEXT_FLUX_RATE;
  return Math.max(0, Math.min(1, rate));
}

function normalizeContextAmount(amount) {
  if (!Number.isFinite(amount)) return DEFAULT_CONTEXT_AMOUNT;
  return Math.max(100, Math.min(50000, amount));
}

function normalizeContextCount(count) {
  if (!Number.isFinite(count)) return DEFAULT_CONTEXT_COUNT;
  return Math.max(1, Math.min(64, Math.round(count)));
}

export class Flower {
  static currentId = 0;

  constructor(genotype, options = {}) {
    this.genotype = genotype;
    this.graph = new Hypergraph();
    this.cells = [];
    this.cellsById = new Map();
    this.age = 0;
    this.id = Flower.currentId++;
    this.contextMode = normalizeContextMode(options.contextMode);
    this.contextFluxRate = normalizeFluxRate(options.contextFluxRate);
    this.defaultContextAmount = normalizeContextAmount(options.defaultContextAmount);
    this.defaultContextCount = normalizeContextCount(options.defaultContextCount);

    // External chemical pool and its maintenance source are separate:
    // the pool is what cells absorb from, source is the target field/reservoir.
    this.externalChemicals = new Map();
    this.contextSource = new Map();
    this.usesGeneratedDefaultContext = false;
    this.expressedGeneIndices = new Set();
    this.topologyContextCache = new Map();
    this._initializeEnvironment(options.contextSource);

    this.initializeRootCell();
  }

  _initializeEnvironment(contextSource) {
    if (contextSource?.length) {
      this.replaceExternalContext(contextSource, false);
      return;
    }

    const defaultItems = [];
    for (let i = 0; i < this.defaultContextCount; i++) {
      defaultItems.push(this._createDefaultContextItem(i));
    }
    this.replaceExternalContext(defaultItems, true);
  }

  _createDefaultContextItem(index) {
    const chemical = new Chemical(`env_${index}`);
    chemical.generateRandom(Math.floor(Math.random() * 8) + 2);
    return { chemical, amount: this.defaultContextAmount };
  }

  _setContextItem(map, chemical, amount) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0) return null;
    const registered = ChemicalRegistry.register(chemical);
    map.set(registered.id, {
      chemical: registered,
      amount,
    });
    return registered.id;
  }

  replaceExternalContext(items = [], usesGeneratedDefaultContext = false) {
    this.externalChemicals.clear();
    this.contextSource.clear();
    this.usesGeneratedDefaultContext = usesGeneratedDefaultContext;

    for (const item of items) {
      const chemical = item.chemical || item;
      const amount = Number.isFinite(item.amount) ? item.amount : 1;
      const id = this._setContextItem(this.externalChemicals, chemical, amount);
      if (id) {
        this.contextSource.set(id, {
          chemical: this.externalChemicals.get(id).chemical,
          amount,
        });
      }
    }
  }

  addExternalChemical(chemical, amount, updateSource = false) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0) return;
    const registered = ChemicalRegistry.register(chemical);
    const existing = this.externalChemicals.get(registered.id);
    if (existing) existing.amount += amount;
    else this.externalChemicals.set(registered.id, { chemical: registered, amount });

    if (updateSource) {
      const source = this.contextSource.get(registered.id);
      if (source) source.amount += amount;
      else this.contextSource.set(registered.id, { chemical: registered, amount });
    }
  }

  setContextSettings(settings = {}) {
    const previousDefaultAmount = this.defaultContextAmount;
    const previousDefaultCount = this.defaultContextCount;
    this.contextMode = normalizeContextMode(settings.contextMode ?? this.contextMode);
    this.contextFluxRate = normalizeFluxRate(settings.contextFluxRate ?? this.contextFluxRate);
    this.defaultContextAmount = normalizeContextAmount(settings.defaultContextAmount ?? this.defaultContextAmount);
    this.defaultContextCount = normalizeContextCount(settings.defaultContextCount ?? this.defaultContextCount);

    if (!this.usesGeneratedDefaultContext) return;

    if (this.defaultContextCount > previousDefaultCount) {
      for (let i = previousDefaultCount; i < this.defaultContextCount; i++) {
        const item = this._createDefaultContextItem(i);
        const id = this._setContextItem(this.externalChemicals, item.chemical, item.amount);
        if (id) {
          this.contextSource.set(id, {
            chemical: this.externalChemicals.get(id).chemical,
            amount: item.amount,
          });
        }
      }
    } else if (this.defaultContextCount < previousDefaultCount) {
      for (const id of Array.from(this.contextSource.keys()).slice(this.defaultContextCount)) {
        this.contextSource.delete(id);
        this.externalChemicals.delete(id);
      }
    }

    if (this.defaultContextAmount !== previousDefaultAmount || this.defaultContextCount !== previousDefaultCount) {
      for (const [id, sourceItem] of this.contextSource.entries()) {
        sourceItem.amount = this.defaultContextAmount;
        const existing = this.externalChemicals.get(id);
        if (existing && existing.amount < sourceItem.amount) {
          existing.amount = sourceItem.amount;
        }
      }
    }
  }

  maintainExternalContext() {
    if (this.contextMode !== CONTEXT_MODES.AUTOINJECT) return;

    for (const [id, sourceItem] of this.contextSource.entries()) {
      const existing = this.externalChemicals.get(id);
      const currentAmount = existing?.amount || 0;
      const targetAmount = sourceItem.amount;
      const deficit = targetAmount - currentAmount;
      if (deficit <= 0) continue;

      const flux = Math.min(deficit, Math.max(1, targetAmount * this.contextFluxRate));
      if (existing) existing.amount += flux;
      else this.externalChemicals.set(id, { chemical: sourceItem.chemical, amount: flux });
    }
  }

  recordExpressionGene(cell) {
    const geneIndex = cell?.lastExpressionGeneIndex;
    if (!Number.isInteger(geneIndex)) return;
    this.expressedGeneIndices.add(geneIndex);
  }

  getExpressionProgress() {
    const geneCount = this.genotype?.genes?.length || 0;
    if (geneCount <= 0) return 0;
    return Math.min(100, (this.expressedGeneIndices.size / geneCount) * 100);
  }

  initializeRootCell() {
    const root = new Cell(
      0,
      this.genotype,
      { x: 0, y: 0 },
      { light: 1.0, temperature: 25 },
      this.modifyGraph.bind(this),
      0,
      0,
      this.getTopologyContextBytes.bind(this),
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

  getTopologyContextBytes(cellId) {
    if (this.topologyContextCache.has(cellId)) {
      return this.topologyContextCache.get(cellId);
    }

    const info = this.graph.getVertexInfo(cellId);
    const multiplicities = [...info.edgeTypes.values()];
    const open = multiplicities.filter((count) => count === 1).length;
    const closed = multiplicities.filter((count) => count === 2).length;
    const overbound = multiplicities.filter((count) => count > 2).length;
    const localPairs = multiplicities.length;
    const boundaryImbalance = Math.max(0, open - closed);
    const ratio = (value) => localPairs > 0 ? (value / localPairs) * 255 : 0;
    const byte = (value) => Math.max(0, Math.min(255, Math.round(value)));

    const bytes = [
      byte(info.neighbors.size * 24),
      byte(open * 32),
      byte(closed * 32),
      byte(overbound * 64),
      byte(localPairs * 24),
      byte(ratio(open)),
      byte(ratio(closed)),
      byte(boundaryImbalance * 64),
    ];

    this.topologyContextCache.set(cellId, bytes);
    return bytes;
  }

  modifyGraph(data) {
    // Hypergraph modification called by cells
    if (data.type === "applyProceduralRule") {
      const result = this.graph.applyProceduralRule(data.args);

      // Handle added cells
      if (result.added && result.added.length > 0) {
        const parentCell = this.cellsById.get(data.args.id);
        if (parentCell) {
          // Total entities = parent + daughters
          const totalEntities = result.added.length + 1;

          for (const newId of result.added) {
            const daughter = parentCell.divide(newId, totalEntities);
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

      this.topologyContextCache.clear();

      return result;
    }

    return {};
  }

  async grow() {
    this.age++;
    this.maintainExternalContext();

    // Phase 1: Absorption (all cells, cheap operation)
    for (const cell of this.cells) {
      const reservoir = this.contextSource.size ? this.contextSource : this.externalChemicals;
      const context = this.contextMode === CONTEXT_MODES.ENDLESS
        ? new Map(Array.from(reservoir.entries()).map(([id, item]) => [
          id,
          { chemical: item.chemical, amount: item.amount },
        ]))
        : this.externalChemicals;
      cell.absorbChemicals(context, 0.1);
    }
    this.maintainExternalContext();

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
        this.recordExpressionGene(cell);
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
        this.recordExpressionGene(cell);
      }
    }
  }

  // Helper: Get neighbor IDs from hypergraph
  _getNeighborIds(cellId) {
    const vertexInfo = this.graph.getVertexInfo(cellId);
    return vertexInfo ? [...vertexInfo.neighbors] : [];
  }
}
