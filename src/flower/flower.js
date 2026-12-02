import { Hypergraph } from "./hypergraph.js";
import { Cell } from "./cell.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";
import {
  CONTEXT_CHEMISTRY_VERSION,
  CONTEXT_MATTER_BASIS,
  MAX_CONTEXT_TOTAL_MATTER,
} from "./contextChemistry.js";
import { DeterministicRng, orderedMapEntries, stableHashString, stableHashUint, structuralKeyOf, topologyPlacement } from "./determinism.js";
import { exportFlowerSnapshot, hydrateFlowerSnapshot } from './specimenSnapshot.js';

export const CONTEXT_MODES = {
  AUTOINJECT: "autoinject",
  ENDLESS: "endless",
  MANUAL: "manual",
};

const DEFAULT_CONTEXT_MODE = CONTEXT_MODES.AUTOINJECT;
const DEFAULT_CONTEXT_FLUX_RATE = 0.08;
export const DEFAULT_CONTEXT_AMOUNT = 2000;
export const DEFAULT_CONTEXT_COUNT = 12;
const LEGACY_CONTEXT_TOTAL_THRESHOLD = 128;
const RUNTIME_CONTEXT_TOTAL_TARGET = 96;
const GENERATED_CONTEXT_TOTAL_TARGET = 48;
const MAX_POLLEN_PARTICLES = 260;
const MAX_SEEDS = 64;
const POLLEN_TTL = 34;
const MAX_TRANSFER_EVENTS = 160;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function descriptorByte(descriptor, index) {
  return Number((descriptor >> BigInt(index * 8)) & 0xFFn);
}

function normalizedDescriptorByte(descriptor, index) {
  return descriptorByte(descriptor, index) / 255;
}

function traitVectorOf(chemical) {
  if (chemical?.getTraitVector) return chemical.getTraitVector();
  const descriptor = chemical?.getDescriptor?.() || 0n;
  return new Float32Array([
    normalizedDescriptorByte(descriptor, 0),
    normalizedDescriptorByte(descriptor, 1),
    normalizedDescriptorByte(descriptor, 2),
    normalizedDescriptorByte(descriptor, 3),
    normalizedDescriptorByte(descriptor, 4),
    normalizedDescriptorByte(descriptor, 5),
    normalizedDescriptorByte(descriptor, 6),
    normalizedDescriptorByte(descriptor, 7),
    normalizedDescriptorByte(descriptor, 5),
    1 - normalizedDescriptorByte(descriptor, 7),
    0,
    0,
    normalizedDescriptorByte(descriptor, 4),
    1 - normalizedDescriptorByte(descriptor, 4),
    normalizedDescriptorByte(descriptor, 5),
    normalizedDescriptorByte(descriptor, 7),
  ]);
}

function particleVector(seed, lift = 0.45) {
  const angle = ((seed * 1103515245 + 12345) >>> 0) / 0xffffffff * Math.PI * 2;
  const spin = (((seed * 1664525 + 1013904223) >>> 0) / 0xffffffff) * Math.PI * 2;
  const radial = 0.16 + (((seed >>> 8) & 0xff) / 255) * 0.46;
  return {
    x: Math.cos(angle) * radial,
    y: lift + (((seed >>> 16) & 0xff) / 255) * 0.36,
    z: Math.sin(spin) * radial,
  };
}

function particleColor(chemical, phase) {
  const traits = traitVectorOf(chemical);
  const motifs = chemical?.getMotifSpectrum?.(2, 4) || [];
  const motifTint = motifs.reduce((sum, motif, index) => sum + (motif.hashUnit || 0) * (motif.weight || 0) / (index + 1), 0);
  const motifNorm = clamp01(motifTint / Math.max(1, motifs.reduce((sum, motif) => sum + (motif.weight || 0), 0)));
  return [
    clamp01(0.28 + traits[5] * 0.34 + traits[14] * 0.16 + phase.reproductivePotential * 0.14 + motifNorm * 0.08),
    clamp01(0.30 + traits[4] * 0.34 + traits[12] * 0.14 + traits[7] * 0.12 + phase.bloomStrength * 0.10),
    clamp01(0.24 + traits[2] * 0.28 + traits[6] * 0.22 + traits[10] * 0.12 + (1 - motifNorm) * 0.06),
  ];
}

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

function runtimeContextAmountScale(items = []) {
  const list = Array.from(items || []);
  const hasExactMatterEnvelope = list.some((item) => (
    item?.context?.version === CONTEXT_CHEMISTRY_VERSION
    && item?.context?.matterBasis === CONTEXT_MATTER_BASIS
  ));
  if (hasExactMatterEnvelope) {
    const totalMatter = list.reduce((sum, item) => {
      const amount = Number(item?.quantity ?? item?.amount);
      const chemical = item?.chemical || item?.molecule || item;
      const atomCount = Array.isArray(chemical?.nodes) ? chemical.nodes.length : 0;
      return sum + (Number.isFinite(amount) && amount > 0 ? amount * atomCount : 0);
    }, 0);
    if (totalMatter > MAX_CONTEXT_TOTAL_MATTER) {
      throw new RangeError(
        `${CONTEXT_CHEMISTRY_VERSION} context atom matter exceeds the ${MAX_CONTEXT_TOTAL_MATTER}-unit limit`,
      );
    }
    return 1;
  }
  const total = list.reduce((sum, item) => {
    const amount = Number(item?.quantity ?? item?.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
  if (total <= 0) return 1;
  if (total > LEGACY_CONTEXT_TOTAL_THRESHOLD) return RUNTIME_CONTEXT_TOTAL_TARGET / total;
  const hasGeneratedEnvelope = list.some((item) => item?.context?.version === 'fc-context-2');
  return hasGeneratedEnvelope && total < GENERATED_CONTEXT_TOTAL_TARGET
    ? GENERATED_CONTEXT_TOTAL_TARGET / total
    : 1;
}

function contextItemsSignature(items = []) {
  return Array.from(items || [])
    .map((item) => {
      const chemical = item.chemical || item;
      return `${structuralKeyOf(chemical)}:${Math.round((Number(item.amount) || 0) * 1000000)}`;
    })
    .sort()
    .join("|");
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
    this.preserveContextAmounts = Boolean(options.preserveContextAmounts);
    this.identityKey = "";
    this.identitySeed = 0;

    // Each cell samples its own exterior surface reservoir. `externalChemicals`
    // remains a compact average view for UI and legacy snapshots.
    this.externalChemicals = new Map();
    this.contextSource = new Map();
    this.exteriorChemicalsByCellId = new Map();
    this.usesGeneratedDefaultContext = false;
    this.expressedGeneIndices = new Set();
    this.topologyContextCache = new Map();
    this.topologyContextRevision = this.graph.topologyRevision;
    this._rootDistanceMap = null;
    this._rootDistanceRevision = -1;
    this.particles = [];
    this.seeds = [];
    this.transferEvents = [];
    this.nextParticleId = 0;
    this.nextSeedId = 0;
    this._initializeEnvironment(options.contextSource);
    this._refreshIdentity();

    this.initializeRootCell();
  }

  exportSnapshot() {
    return exportFlowerSnapshot(this);
  }

  static fromSnapshot(snapshot) {
    return hydrateFlowerSnapshot(snapshot);
  }

  _refreshIdentity() {
    const sourceSignature = this.contextSource.size
      ? contextItemsSignature(this.contextSource.values())
      : `default:${this.defaultContextAmount}:${this.defaultContextCount}`;
    this.identityKey = stableHashString(`${this.genotype?.toHexString?.() || ""}|${sourceSignature}`);
    this.identitySeed = stableHashUint(this.identityKey);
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
    const chemical = Chemical.fromDeterministicContext({
      action: "default-context",
      descriptorBytes: [
        index * 31,
        this.defaultContextCount * 17,
        this.defaultContextAmount / 250,
        this.defaultContextAmount / 125,
        index * 47,
        192,
        96 + index * 11,
        128 + this.defaultContextCount * 3,
      ],
      topologyBytes: [index * 23, this.defaultContextCount * 19, 0, 0, 0, 128, 64, 0],
      serial: index,
    });
    chemical.id = `env_${index}_${chemical.id}`;
    return { chemical, amount: this.defaultContextAmount };
  }

  _setContextItem(map, chemical, amount) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0) return null;
    const registered = ChemicalRegistry.register(chemical);
    const existing = map.get(registered.id);
    if (existing) {
      existing.amount += amount;
      return registered.id;
    }
    map.set(registered.id, {
      chemical: registered,
      amount,
    });
    return registered.id;
  }

  _cloneChemicalMap(source, scale = 1) {
    const amountScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
    return new Map(Array.from(source.entries()).map(([id, item]) => [
      id,
      { chemical: item.chemical, amount: item.amount * amountScale },
    ]).filter(([, item]) => item.amount > 0));
  }

  _sourceReservoir() {
    return this.contextSource.size ? this.contextSource : this.externalChemicals;
  }

  _orderedExteriorChemicals() {
    const chemicals = new Map(this.contextSource);
    for (const [id, item] of this.externalChemicals.entries()) {
      if (!chemicals.has(id)) chemicals.set(id, item);
    }
    const entries = orderedMapEntries(chemicals, ([id, item]) => `${structuralKeyOf(item.chemical)}:${id}`)
      .map(([id, item]) => {
        const canPrecomputeTraits = typeof item.chemical?.getTraitVector === 'function';
        const traits = canPrecomputeTraits ? item.chemical.getTraitVector() : null;
        const mobility = traits?.[2] || 0;
        const moleculePermeability = traits?.[6] || 0;
        return {
          id,
          chemical: item.chemical,
          traits,
          absorptionProfile: canPrecomputeTraits ? {
            mobility,
            moleculeField: traits[4] || 0,
            moleculePermeability,
            moleculeAccess: clamp01(
              0.34 * moleculePermeability
              + 0.24 * mobility
              + 0.16 * (1 - (traits[0] || 0))
              + 0.12 * (1 - (traits[1] || 0))
              + 0.14 * (traits[12] || 0)
            ),
          } : null,
          registeredChemical: ChemicalRegistry.isCanonical(item.chemical) ? item.chemical : null,
        };
      });
    return {
      entries,
      ids: new Set(entries.map((entry) => entry.id)),
      byId: new Map(entries.map((entry) => [entry.id, entry])),
    };
  }

  createChemistrySnapshots(cells = this.cells) {
    const snapshots = new Map();
    for (const cell of cells) {
      const view = cell.getChemistryView();
      const membrane = cell.getEffectiveMembraneProperties();
      const transfer = cell.getChemicalTransferProjection(view, membrane);
      snapshots.set(cell.id, {
        view,
        membrane,
        mass: Math.max(0.000001, cell.metrics?.chemicalMass || 0),
        transferStrength: transfer.strength,
        transferReceptivity: transfer.receptivity,
      });
    }
    return snapshots;
  }

  _getRootDistances() {
    if (this._rootDistanceMap && this._rootDistanceRevision === this.graph.topologyRevision) {
      return this._rootDistanceMap;
    }
    const distances = new Map();
    const queue = [];
    const rootIds = Array.isArray(this.graph.rootFrameVertexIds) && this.graph.rootFrameVertexIds.length
      ? this.graph.rootFrameVertexIds
      : [0];
    for (const id of rootIds) {
      if (!this.graph.vertexInfo.has(id) && this.cellsById.has(id)) {
        distances.set(id, 0);
        queue.push(id);
      } else if (this.graph.vertexInfo.has(id)) {
        distances.set(id, 0);
        queue.push(id);
      }
    }
    let maxDist = 0;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      const currentDist = distances.get(current) || 0;
      const info = this.graph.getVertexInfo(current);
      if (!info) continue;
      for (const neighbor of info.neighbors) {
        if (distances.has(neighbor)) continue;
        const nextDist = currentDist + 1;
        distances.set(neighbor, nextDist);
        if (nextDist > maxDist) maxDist = nextDist;
        queue.push(neighbor);
      }
    }
    this._rootDistanceMax = Math.max(1, maxDist);
    this._rootDistanceMap = distances;
    this._rootDistanceRevision = this.graph.topologyRevision;
    return distances;
  }

  getEnvironmentExposure(cell, chemistrySnapshot = null) {
    if (!cell) return 1;
    const membrane = chemistrySnapshot?.membrane || cell.getEffectiveMembraneProperties?.() || {};
    const permeability = membrane.permeability || 0;
    const transfer = membrane.transfer || 0;
    const view = chemistrySnapshot?.view || cell.getChemistryView?.() || {};
    const topology = this.getTopologyContextBytes(cell.id);
    const localConnectivity = clamp01(
      0.42 * (topology[0] / 255)
      + 0.30 * (topology[4] / 255)
      + 0.28 * (1 - topology[6] / 255)
    );

    const rootDistances = this._getRootDistances();
    const topoDist = rootDistances.has(cell.id)
      ? rootDistances.get(cell.id)
      : (this._rootDistanceMax || 0);
    const rootProximity = 1 / (1 + topoDist * 0.95);

    const neighborCount = topology[0] / 24;
    const lowNeighborSurface = clamp01(1 - Math.max(0, neighborCount - 3) / 6);
    const openSurface = clamp01(0.55 * (topology[5] / 255) + 0.45 * (1 - topology[6] / 255));
    const surface = clamp01(0.55 * lowNeighborSurface + 0.45 * openSurface);

    const normalYFactor = clamp01(((cell.polarity?.y ?? 1) + 1) * 0.5);
    const distalFactor = clamp01(1 - rootProximity * 0.75);
    const canopy = clamp01(0.40 * distalFactor + 0.35 * surface + 0.25 * normalYFactor);

    cell.boundaryExposure = {
      root: rootProximity,
      canopy,
      surface,
    };
    if (cell.environment && typeof cell.environment === 'object') {
      cell.environment.light = clamp01(0.25 + 0.75 * canopy);
    }

    return clamp01(
      (0.06 + 0.94 * rootProximity) * (
        0.04
        + 0.36 * permeability
        + 0.16 * transfer
        + 0.16 * (view.transportAffinity || 0)
        + 0.14 * localConnectivity
        + 0.14 * rootProximity
      )
    );
  }

  _seedExteriorReservoir(cellId, source = this._sourceReservoir(), scale = null) {
    const cell = this.cellsById.get(cellId);
    const reservoirScale = scale === null ? this.getEnvironmentExposure(cell) : scale;
    const reservoir = this._cloneChemicalMap(source, reservoirScale);
    this.exteriorChemicalsByCellId.set(cellId, reservoir);
    return reservoir;
  }

  _ensureExteriorReservoir(cellId) {
    const existing = this.exteriorChemicalsByCellId.get(cellId);
    if (existing) return existing;
    return this._seedExteriorReservoir(cellId);
  }

  _resetExteriorReservoirsFromSource() {
    this.exteriorChemicalsByCellId.clear();
    for (const cell of this.cells) {
      this._seedExteriorReservoir(cell.id, this._sourceReservoir(), this.getEnvironmentExposure(cell));
    }
    this._syncExternalChemicalsFromExterior();
  }

  _splitExteriorReservoir(parentId, daughterIds = []) {
    const participantIds = [parentId, ...daughterIds].filter((id) => this.cellsById.has(id));
    if (participantIds.length <= 1) return;
    const parentReservoir = this._ensureExteriorReservoir(parentId);
    const divisor = participantIds.length;
    const split = new Map();
    for (const [id, item] of parentReservoir.entries()) {
      const share = (Number(item.amount) || 0) / divisor;
      if (share > 0.000001) split.set(id, { chemical: item.chemical, amount: share });
    }
    for (const id of participantIds) {
      this.exteriorChemicalsByCellId.set(id, this._cloneChemicalMap(split));
    }
  }

  _syncExternalChemicalsFromExterior() {
    const currentIds = new Set();
    for (const cell of this.cells) {
      currentIds.add(cell.id);
      if (!this.exteriorChemicalsByCellId.has(cell.id)) this._seedExteriorReservoir(cell.id);
    }
    for (const id of Array.from(this.exteriorChemicalsByCellId.keys())) {
      if (!currentIds.has(id)) this.exteriorChemicalsByCellId.delete(id);
    }

    const totals = new Map();
    let reservoirCount = 0;
    for (const cell of this.cells) {
      const reservoir = this.exteriorChemicalsByCellId.get(cell.id);
      if (!reservoir) continue;
      reservoirCount += 1;
      for (const [id, item] of reservoir.entries()) {
        if (!item?.chemical || !Number.isFinite(item.amount) || item.amount <= 0) continue;
        const total = totals.get(id);
        if (total) total.amount += item.amount;
        else totals.set(id, { chemical: item.chemical, amount: item.amount });
      }
    }

    this.externalChemicals.clear();
    if (reservoirCount > 0) {
      for (const [id, item] of totals.entries()) {
        this.externalChemicals.set(id, {
          chemical: item.chemical,
          amount: item.amount / reservoirCount,
        });
      }
      return;
    }

    for (const [id, item] of this.contextSource.entries()) {
      this.externalChemicals.set(id, { chemical: item.chemical, amount: item.amount });
    }
  }

  replaceExternalContext(items = [], usesGeneratedDefaultContext = false) {
    this.externalChemicals.clear();
    this.contextSource.clear();
    this.exteriorChemicalsByCellId.clear();
    this.usesGeneratedDefaultContext = usesGeneratedDefaultContext;
    const runtimeScale = usesGeneratedDefaultContext || this.preserveContextAmounts
      ? 1
      : runtimeContextAmountScale(items);

    for (const item of items) {
      const chemical = item.chemical || item;
      const rawAmount = Number(item.quantity ?? item.amount);
      const amount = (Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 1) * runtimeScale;
      const id = this._setContextItem(this.contextSource, chemical, amount);
      if (id) {
        const sourceItem = this.contextSource.get(id);
        this.externalChemicals.set(id, { chemical: sourceItem.chemical, amount: sourceItem.amount });
      }
    }
    this._resetExteriorReservoirsFromSource();
    this._refreshIdentity();
  }

  addExternalChemical(chemical, amount, updateSource = false) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0) return;
    const registered = ChemicalRegistry.register(chemical);
    if (this.cells.length === 0) {
      const existing = this.externalChemicals.get(registered.id);
      if (existing) existing.amount += amount;
      else this.externalChemicals.set(registered.id, { chemical: registered, amount });
    } else {
      for (const cell of this.cells) {
        const reservoir = this._ensureExteriorReservoir(cell.id);
        const existing = reservoir.get(registered.id);
        if (existing) existing.amount += amount;
        else reservoir.set(registered.id, { chemical: registered, amount });
      }
      this._syncExternalChemicalsFromExterior();
    }

    if (updateSource) {
      const source = this.contextSource.get(registered.id);
      if (source) source.amount += amount;
      else this.contextSource.set(registered.id, { chemical: registered, amount });
      this._refreshIdentity();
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
        this._setContextItem(this.contextSource, item.chemical, item.amount);
      }
    } else if (this.defaultContextCount < previousDefaultCount) {
      for (const id of Array.from(this.contextSource.keys()).slice(this.defaultContextCount)) {
        this.contextSource.delete(id);
      }
    }

    if (this.defaultContextAmount !== previousDefaultAmount || this.defaultContextCount !== previousDefaultCount) {
      for (const [id, sourceItem] of this.contextSource.entries()) {
        sourceItem.amount = this.defaultContextAmount;
      }
      this._resetExteriorReservoirsFromSource();
      this._refreshIdentity();
    }
  }

  maintainExternalContext(chemistrySnapshots = null, options = {}) {
    if (this.contextMode !== CONTEXT_MODES.AUTOINJECT) {
      if (options.deferSync !== true) this._syncExternalChemicalsFromExterior();
      return;
    }

    for (const cell of this.cells) {
      const reservoir = this._ensureExteriorReservoir(cell.id);
      const exposure = this.getEnvironmentExposure(cell, chemistrySnapshots?.get(cell.id));
      if (exposure <= 0) continue;
      for (const [id, sourceItem] of this.contextSource.entries()) {
        const existing = reservoir.get(id);
        const currentAmount = existing?.amount || 0;
        const targetAmount = sourceItem.amount * exposure;
        const deficit = targetAmount - currentAmount;
        if (deficit <= 0) continue;

        const flux = Math.min(deficit, sourceItem.amount * this.contextFluxRate * exposure);
        if (flux <= 0) continue;
        if (existing) existing.amount += flux;
        else reservoir.set(id, { chemical: sourceItem.chemical, amount: flux });
      }
    }
    if (options.deferSync !== true) this._syncExternalChemicalsFromExterior();
  }

  absorbExternalChemistry(rate = 0.1, chemistrySnapshots = null, options = {}) {
    for (const cell of this.cells) {
      const context = this.contextMode === CONTEXT_MODES.ENDLESS
        ? this._cloneChemicalMap(this._sourceReservoir())
        : this._ensureExteriorReservoir(cell.id);
      cell.absorbChemicals(context, rate, {
        membrane: chemistrySnapshots?.get(cell.id)?.membrane,
        orderedChemicals: options.orderedChemicals,
        orderedChemicalIds: options.orderedChemicalIds,
        orderedChemicalById: options.orderedChemicalById,
      });
    }

    if (options.deferSync !== true) this._syncExternalChemicalsFromExterior();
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

  recordTransferEvents(events = []) {
    if (!Array.isArray(events) || events.length === 0) return;
    this.transferEvents.push(...events);
    if (this.transferEvents.length > MAX_TRANSFER_EVENTS * 4) {
      this.transferEvents.sort((a, b) => (b.intensity || 0) - (a.intensity || 0));
      this.transferEvents.length = MAX_TRANSFER_EVENTS * 2;
    }
  }

  finalizeTransferEvents() {
    if (this.transferEvents.length <= MAX_TRANSFER_EVENTS) return;
    this.transferEvents.sort((a, b) => (b.intensity || 0) - (a.intensity || 0));
    this.transferEvents.length = MAX_TRANSFER_EVENTS;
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
    this._seedExteriorReservoir(root.id);
    this._syncExternalChemicalsFromExterior();
  }

  getGraphData() {
    const data = this.graph.toGraphData();
    data.nodes.forEach((node) => {
      const cell = this.cellsById.get(node.id);
      if (cell) {
        const phys = cell.getPhysicalBody();
        node.mass = phys.mass;
        node.stiffness = phys.stiffness;
        node.radius = phys.radius;
        node.morphogenesis = { ...(cell.morphogenesis || { restScale: 1, anisotropy: 0, curvature: 0, divisionAngle: 0 }) };
        node.polarity = { ...(cell.polarity || { x: 0, y: 1, z: 0 }) };
      }
    });
    return data;
  }

  getTopologyContextBytes(cellId) {
    if (this.topologyContextRevision !== this.graph.topologyRevision) {
      this.topologyContextCache.clear();
      this.topologyContextRevision = this.graph.topologyRevision;
    }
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
          result.growthPayment = parentCell.commitGrowthPayment(data.args.growthPayment);
          // Total entities = parent + daughters
          const totalEntities = result.added.length + 1;

          const topologyBytes = this.getTopologyContextBytes(parentCell.id);
          const neighborPositions = [...this.graph.getVertexInfo(parentCell.id).neighbors]
            .map((id) => this.cellsById.get(id)?.position)
            .filter(Boolean);

          const daughterIds = [];
          for (const [index, newId] of result.added.entries()) {
            const daughter = parentCell.divide(newId, totalEntities);
            daughter.position = topologyPlacement({
              parentPosition: parentCell.position,
              neighborPositions,
              topologyBytes,
              siblingIndex: index,
              siblingCount: result.added.length,
              tieKey: `${this.identityKey}:${parentCell.id}:${newId}:${data.args.action}`,
            });
            const dx = (Number(daughter.position?.x) || 0) - (Number(parentCell.position?.x) || 0);
            const dy = (Number(daughter.position?.y) || 0) - (Number(parentCell.position?.y) || 0);
            const dz = (Number(daughter.position?.z) || 0) - (Number(parentCell.position?.z) || 0);
            const dLen = Math.hypot(dx, dy, dz);
            if (dLen > 1e-6) {
              const px = (parentCell.polarity?.x ?? 0) * 0.65 + (dx / dLen) * 0.35;
              const py = (parentCell.polarity?.y ?? 1) * 0.65 + (dy / dLen) * 0.35;
              const pz = (parentCell.polarity?.z ?? 0) * 0.65 + (dz / dLen) * 0.35;
              const pLen = Math.hypot(px, py, pz);
              if (pLen > 1e-6) {
                daughter.polarity = { x: px / pLen, y: py / pLen, z: pz / pLen };
              }
            }
            this.cells.push(daughter);
            this.cellsById.set(daughter.id, daughter);
            daughterIds.push(daughter.id);
          }
          this._splitExteriorReservoir(parentCell.id, daughterIds);
        }
      }

      // Handle removed cells
      if (result.removed && result.removed.length > 0) {
        this.cells = this.cells.filter((c) => !result.removed.includes(c.id));
        result.removed.forEach((id) => {
          this.cellsById.delete(id);
          this.exteriorChemicalsByCellId.delete(id);
        });
        this._syncExternalChemicalsFromExterior();
      }
      
      // Invalidate neighbor caches after graph changes
      if ((result.added && result.added.length > 0) || (result.removed && result.removed.length > 0)) {
        this.cells.forEach(c => c.invalidateNeighborCache());
        this._syncExternalChemicalsFromExterior();
      }

      this.topologyContextCache.clear();
      this.topologyContextRevision = this.graph.topologyRevision;

      return result;
    }

    return {};
  }

  stepPollenParticles() {
    if (this.particles.length === 0) return;
    const kept = [];

    for (const particle of this.particles) {
      particle.age += 1;
      particle.ttl -= 1;
      particle.offset.x += particle.velocity.x;
      particle.offset.y += particle.velocity.y;
      particle.offset.z += particle.velocity.z;
      particle.velocity.x *= 0.92;
      particle.velocity.y *= 0.88;
      particle.velocity.z *= 0.92;
      particle.amount *= 0.992;

      if (particle.ttl <= 0 || particle.amount < 0.05) {
        this.depositPollenParticle(particle);
        continue;
      }

      kept.push(particle);
    }

    this.particles = kept;
  }

  depositPollenParticle(particle) {
    const sourceInfo = this.graph.getVertexInfo(particle.sourceCellId);
    const candidateIds = sourceInfo ? [...sourceInfo.neighbors].sort((a, b) => a - b) : [];
    let target = null;
    let targetScore = 0;

    for (const id of candidateIds) {
      const cell = this.cellsById.get(id);
      if (!cell) continue;
      const score = cell.getPhaseProjection().receptivity;
      if (score > targetScore || (score === targetScore && (!target || cell.id < target.id))) {
        target = cell;
        targetScore = score;
      }
    }

    if (!target || targetScore < 0.08) return;
    target.absorbChemical(particle.chemical, particle.amount, 1.0);
    target.updateDescriptor();
  }

  resolveReproductiveFlux(cell) {
    if (!cell || !this.cellsById.has(cell.id)) return;
    const phase = cell.getPhaseProjection();
    this.emitPollen(cell, phase);
    this.condenseSeed(cell, phase);
  }

  emitPollen(cell, phase) {
    if (this.particles.length >= MAX_POLLEN_PARTICLES) return;
    if (phase.emissionPotential <= 0) return;

    const candidate = cell.getPollenCandidate();
    if (!candidate || candidate.affinity <= 0) return;

    const reserve = clamp01(candidate.item.amount / 20);
    const flux = phase.emissionPotential * candidate.affinity * reserve * 3.2;
    if (flux < 0.006) return;

    cell.pollenAccumulator = Math.min(3, (cell.pollenAccumulator || 0) + flux);
    const emitCount = Math.min(
      Math.floor(cell.pollenAccumulator),
      MAX_POLLEN_PARTICLES - this.particles.length,
    );
    if (emitCount <= 0) return;

    cell.pollenAccumulator -= emitCount;
    for (let i = 0; i < emitCount; i++) {
      const amount = Math.min(candidate.item.amount * 0.055, 0.55 + candidate.affinity * 1.65);
      if (amount < 0.1) break;
      candidate.item.amount -= amount;
      if (candidate.item.amount < 0.01) {
        cell.chemicalContext.delete(candidate.id);
      }

      const id = this.nextParticleId++;
      const velocity = particleVector((this.identitySeed + 1) * 4099 + (cell.id + 1) * 131 + id, 0.32 + phase.bloomStrength * 0.42);
      this.particles.push({
        id,
        sourceCellId: cell.id,
        moleculeId: candidate.id,
        chemical: candidate.item.chemical,
        amount,
        affinity: candidate.affinity,
        age: 0,
        ttl: Math.max(10, Math.round(POLLEN_TTL * (0.65 + candidate.affinity * 0.55))),
        offset: { x: 0, y: 0, z: 0 },
        velocity,
        color: particleColor(candidate.item.chemical, phase),
      });
    }

    cell.markChemistryChanged();
    cell.updateDescriptor();
  }

  condenseSeed(cell, phase) {
    if (this.seeds.length >= MAX_SEEDS) return;
    if ((cell.metrics.age || 0) - (cell.lastSeedAge || -Infinity) < 24) return;

    const actionDrive = cell.lastExecution?.externalActions > 0 ? 1 : 0;
    const view = cell.getChemistryView();
    const diversity = clamp01(0.34 * (cell.chemicalContext.size / 8) + 0.28 * view.chemicalDiversity + 0.22 * view.reproductionAffinity + 0.16 * view.motifEntropy);
    const seedFlux = phase.reproductivePotential * actionDrive * (0.45 + diversity * 0.55);
    if (seedFlux < 0.045) return;

    cell.seedAccumulator = Math.min(2, (cell.seedAccumulator || 0) + seedFlux);
    if (cell.seedAccumulator < 1) return;

    const condensate = this.collectSeedCondensate(cell, phase);
    if (condensate.length === 0) return;
    cell.markChemistryChanged();

    cell.seedAccumulator -= 1;
    cell.lastSeedAge = cell.metrics.age || 0;
    const seedGenotype = this.deriveSeedGenotype(cell, phase, condensate);
    const offset = particleVector((this.identitySeed + 1) * 8191 + (cell.id + 1) * 97 + this.nextSeedId, 0.2);

    this.seeds.push({
      id: `${this.identityKey}:${this.nextSeedId++}`,
      parentFlowerId: this.id,
      sourceCellId: cell.id,
      ageCreated: this.age,
      genotypeHex: seedGenotype.toHexString(),
      descriptor: BigInt.asUintN(64, cell.descriptor).toString(16),
      bloomStrength: phase.bloomStrength,
      reproductivePotential: phase.reproductivePotential,
      offset: {
        x: offset.x * 0.55,
        y: offset.y * 0.55,
        z: offset.z * 0.55,
      },
      color: phase.color,
      chemicalContext: condensate.map(({ id, chemical, amount }) => {
        const molecule = chemical.serialize();
        return {
          id,
          molecule,
          notation: molecule.notation,
          amount,
          descriptor: BigInt.asUintN(64, chemical.getDescriptor()).toString(16),
        };
      }),
    });

    cell.updateDescriptor();
  }

  collectSeedCondensate(cell, phase) {
    const cellView = cell.getChemistryView();
    const sorted = [];
    for (const [id, item] of cell.chemicalContext.entries()) {
      if (item.amount < 1 || !item.chemical) continue;
      const traits = traitVectorOf(item.chemical);
      const motifs = item.chemical.getMotifSpectrum?.(2, 4) || [];
      const motifWeight = clamp01(motifs.reduce((sum, motif) => sum + (motif.weight || 0), 0) / 16);
      const energy = clamp01(0.58 * traits[3] + 0.24 * traits[8] + 0.18 * cellView.energyPool);
      const signal = clamp01(0.44 * traits[4] + 0.24 * traits[12] + 0.18 * cellView.reproductionAffinity + 0.14 * motifWeight);
      const stability = clamp01(0.52 * traits[7] + 0.24 * traits[15] + 0.14 * cellView.stabilityDistribution + 0.10 * traits[11]);
      sorted.push({
        id,
        item,
        score: item.amount * (0.30 + energy * 0.24 + signal * 0.22 + stability * 0.24),
      });
    }
    sorted.sort((a, b) => b.score - a.score
      || structuralKeyOf(a.item.chemical).localeCompare(structuralKeyOf(b.item.chemical))
      || String(a.id).localeCompare(String(b.id)));
    if (sorted.length > 6) sorted.length = 6;

    const condensate = [];
    for (const entry of sorted) {
      const amount = Math.min(entry.item.amount * 0.14, 2.5 + phase.reproductivePotential * 4.5);
      if (amount < 0.25) continue;
      entry.item.amount -= amount;
      if (entry.item.amount < 0.01) {
        cell.chemicalContext.delete(entry.id);
      }
      condensate.push({
        id: entry.id,
        chemical: entry.item.chemical,
        amount,
      });
    }

    return condensate;
  }

  deriveSeedGenotype(cell, phase, condensate) {
    const totalLength = this.genotype.getLinearLength();
    const geneCount = this.genotype.genes.length;
    if (totalLength <= 0 || geneCount <= 0) return this.genotype;

    const chemicalBias = condensate.reduce((sum, item) => {
      const traits = traitVectorOf(item.chemical);
      const motifs = item.chemical.getMotifSpectrum?.(2, 4) || [];
      const motifWeight = clamp01(motifs.reduce((total, motif) => total + (motif.weight || 0), 0) / 16);
      return sum
        + traits[3] * 0.24
        + traits[5] * 0.24
        + traits[7] * 0.18
        + traits[10] * 0.14
        + traits[14] * 0.12
        + motifWeight * 0.08;
    }, 0) / Math.max(1, condensate.length);
    const focusGene = Math.max(0, Math.min(
      geneCount - 1,
      cell.lastExpressionGeneIndex ?? (cell.activeGeneIndex % geneCount),
    ));
    const geneSpan = totalLength / geneCount;
    const radius = 1 + Math.floor(phase.reproductivePotential * 2 + chemicalBias * 2);
    const rangeStart = Math.max(0, Math.floor((focusGene - radius) * geneSpan));
    const rangeEnd = Math.min(totalLength, Math.ceil((focusGene + radius + 1) * geneSpan));
    const geneRate = clamp01(0.035 + phase.reproductivePotential * 0.13 + chemicalBias * 0.07);
    const opcodeRate = clamp01(0.018 + phase.bloomStrength * 0.08 + chemicalBias * 0.12);

    const mutationKey = [
      this.identityKey,
      cell.id,
      cell.metrics.age,
      cell.lastExpressionGeneIndex ?? cell.activeGeneIndex,
      phase.bloomStrength.toFixed(6),
      phase.reproductivePotential.toFixed(6),
      condensate.map((item) => `${structuralKeyOf(item.chemical)}:${Math.round(item.amount * 1000)}`).join("|"),
    ].join(":");

    return this.genotype.mutate(geneRate, opcodeRate, {
      rangeStart,
      rangeEnd,
      rng: new DeterministicRng(mutationKey),
    });
  }

  async grow(options = {}) {
    const originalMaxVertices = this.graph.MAX_VERTICES;
    this.graph.capacityBlockedRequired = 0;
    const hasMaxNewCells = options?.maxNewCells !== null
      && options?.maxNewCells !== undefined
      && options?.maxNewCells !== '';
    const requestedNewCells = hasMaxNewCells ? Number(options.maxNewCells) : NaN;
    if (hasMaxNewCells && Number.isFinite(requestedNewCells)) {
      this.graph.MAX_VERTICES = Math.min(
        originalMaxVertices,
        this.cells.length + Math.max(0, Math.floor(requestedNewCells)),
      );
    }
    try {
    this.age++;
    this.transferEvents = [];
    this.stepPollenParticles();
    const preAbsorptionChemistry = this.createChemistrySnapshots();
    const deferExteriorSync = this.contextSource.size > 0;
    this.maintainExternalContext(preAbsorptionChemistry, { deferSync: deferExteriorSync });

    // Phase 1: Absorption (all cells, cheap operation)
    const absorptionPlan = this._orderedExteriorChemicals();
    this.absorbExternalChemistry(0.22, preAbsorptionChemistry, {
      deferSync: deferExteriorSync,
      orderedChemicals: absorptionPlan.entries,
      orderedChemicalIds: absorptionPlan.ids,
      orderedChemicalById: absorptionPlan.byId,
    });
    const transferChemistryViews = this.createChemistrySnapshots();
    this.maintainExternalContext(transferChemistryViews);

    // Phase 2: Diffusion (synchronous transport phase with polar pin-like efflux)
    const currentCells = [...this.cells];
    // Transport is a synchronous phase: every flux decision reads the same
    // post-absorption chemistry snapshot, independent of cell iteration order.
    const transferEventStride = Math.max(1, Math.ceil(currentCells.length / (MAX_TRANSFER_EVENTS * 2)));
    const transferEventPhase = this.age % transferEventStride;
    const transferEventLimit = (cell) => cell.id % transferEventStride === transferEventPhase ? 2 : 0;
    this.diffuseChemicals(currentCells, transferChemistryViews, transferEventLimit);
    this.updateMeristemField(currentCells);

    // Phase 3: Full Update (VM + Reactions + Descriptor Sync)
    if (this.chemistryGPU) {
      const reactions = await this.chemistryGPU.processReactions(currentCells);
      const reactedCells = new Set(reactions.map(r => r.cellId));

      for (const cell of currentCells) {
        if (!this.cellsById.has(cell.id)) continue;
        if (reactedCells.has(cell.id)) {
          cell.tick(); // VM + descriptor update only
        } else {
          cell.update(); // Full update
        }
        this.recordExpressionGene(cell);
        this.resolveReproductiveFlux(cell);
      }
    } else {
      for (const cell of currentCells) {
        if (!this.cellsById.has(cell.id)) continue;
        cell.update();
        this.recordExpressionGene(cell);
        this.resolveReproductiveFlux(cell);
      }
    }
    this.finalizeTransferEvents();
    } finally {
      this.graph.MAX_VERTICES = originalMaxVertices;
    }
    return { capacityBlockedRequired: this.graph.capacityBlockedRequired };
  }

  updateMeristemField(currentCells = this.cells) {
    const count = currentCells.length;
    if (count < 10) {
      for (let i = 0; i < count; i++) {
        currentCells[i].meristemInhibition = 0;
        currentCells[i].isMeristemPeak = false;
      }
      return;
    }

    const ramp = clamp01((count - 8) / 14);
    const drives = new Map();
    for (let i = 0; i < count; i++) {
      const cell = currentCells[i];
      const epi = cell.epigenetic;
      const epiAct = epi ? (epi[0] || 0) : 0;
      const epiInh = epi ? (epi[1] || 0) : 0;
      const epiApex = epi ? (epi[2] || 0) : 0;
      const canopy = cell.boundaryExposure?.canopy ?? 0.5;
      const morph = cell.morphogenesis;
      const morphDrive = morph
        ? Math.abs(morph.curvature || 0) * 0.45
          + Math.abs(morph.anisotropy || 0) * 0.35
          + ((morph.restScale ?? 1) - 1) * 0.40
        : 0;
      const spatialCue = (canopy - 0.5) * (0.45 + epiApex * 0.75);
      const energy = cell.getDescriptorByte(3) / 255;
      drives.set(cell.id, epiAct * 0.55 - epiInh * 0.30 + spatialCue + morphDrive * 0.50 + energy * 0.25);
    }

    const max1HopDrive = new Map();
    for (let i = 0; i < count; i++) {
      const cell = currentCells[i];
      let best = drives.get(cell.id) || 0;
      const neighbors = cell._neighborCache || [];
      for (let j = 0; j < neighbors.length; j++) {
        const nd = drives.get(neighbors[j].id);
        if (nd !== undefined && nd > best) best = nd;
      }
      max1HopDrive.set(cell.id, best);
    }

    for (let i = 0; i < count; i++) {
      const cell = currentCells[i];
      const selfDrive = drives.get(cell.id) || 0;
      const neighbors = cell._neighborCache || [];
      let strongerNeighbors = 0;
      let stronger2Hop = 0;
      let recentDividerNeighbors = 0;
      for (let j = 0; j < neighbors.length; j++) {
        const neighbor = neighbors[j];
        const neighborDrive = drives.get(neighbor.id);
        if (neighborDrive !== undefined && neighborDrive > selfDrive + 0.03) {
          strongerNeighbors++;
        }
        const hop2Drive = max1HopDrive.get(neighbor.id);
        if (hop2Drive !== undefined && hop2Drive > selfDrive + 0.08) {
          stronger2Hop++;
        }
        const nAge = neighbor.metrics?.age || 0;
        if (nAge - (neighbor.lastGrowthAge ?? -Infinity) <= 3) {
          recentDividerNeighbors++;
        }
      }

      const epiInh = cell.epigenetic ? (cell.epigenetic[1] || 0) : 0;
      const longRangeInhibition = clamp01(0.35 + epiInh * 0.65);
      const suppressedBy2Hop = stronger2Hop > 0 && longRangeInhibition > 0.42;

      if (strongerNeighbors === 0 && !suppressedBy2Hop) {
        cell.isMeristemPeak = true;
        cell.meristemInhibition = 0;
      } else {
        cell.isMeristemPeak = false;
        const inhibitionStrength = clamp01(0.50 + epiInh * 0.35);
        cell.meristemInhibition = clamp01(
          ramp * inhibitionStrength * (
            0.36
            + 0.24 * Math.min(3, strongerNeighbors)
            + 0.16 * longRangeInhibition * Math.min(2, stronger2Hop)
            + 0.20 * Math.min(2, recentDividerNeighbors)
          ),
        );
      }
    }
  }

  diffuseChemicals(currentCells = this.cells, chemistryViews = null, transferEventLimit = null) {
    const views = chemistryViews || this.createChemistrySnapshots(currentCells);
    const limitFn = typeof transferEventLimit === 'function' ? transferEventLimit : () => 2;
    for (const cell of currentCells) {
      if (!this.cellsById.has(cell.id)) continue;
      if (!cell._neighborCacheValid) {
        const neighborIds = this._getNeighborIds(cell.id);
        cell._neighborCache = neighborIds
          .map((id) => this.cellsById.get(id))
          .filter(Boolean)
          .sort((a, b) => a.id - b.id);
        cell._neighborCacheValid = true;
      }
      const edgeDirs = new Map();
      const cx = Number(cell.position?.x) || 0;
      const cy = Number(cell.position?.y) || 0;
      const cz = Number(cell.position?.z) || 0;
      for (const neighbor of cell._neighborCache) {
        const dx = (Number(neighbor.position?.x) || 0) - cx;
        const dy = (Number(neighbor.position?.y) || 0) - cy;
        const dz = (Number(neighbor.position?.z) || 0) - cz;
        const len = Math.hypot(dx, dy, dz);
        if (len > 1e-6) {
          edgeDirs.set(neighbor.id, { x: dx / len, y: dy / len, z: dz / len });
        }
      }
      this.recordTransferEvents(cell.transferChemicalsToNeighbors(
        cell._neighborCache,
        views,
        limitFn(cell),
        { edgeDirs },
      ));
    }
  }

  // Helper: Get neighbor IDs from hypergraph
  _getNeighborIds(cellId) {
    const vertexInfo = this.graph.getVertexInfo(cellId);
    return vertexInfo ? [...vertexInfo.neighbors] : [];
  }
}
