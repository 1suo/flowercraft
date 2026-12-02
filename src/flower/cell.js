import { config } from "../config.js";
import { GeneVM, evaluatePromoterContract } from "./genevm.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";
import { aggregateChemicalEcology } from "./chemicalEcology.js";
import {
  buildChemicalMotifFingerprint,
  getChemicalMotifFormalFields,
} from "./chemicalMotifFingerprint.js";
import { orderedMapEntries, structuralKeyOf } from "./determinism.js";
import { mixSpectralCoefficients, reflectanceFromCoefficients, spectrumToLinearRgb, VISIBLE_WAVELENGTHS } from "./molecularSpectrum.js";

const MAX_CHEMICALS_BASE = 8; // Visual saturation reference.
const CHEMICAL_CAPACITY = config?.cell?.chemicalCapacity ?? 16;
const PROTECTED_CHEMICAL_SLOTS = config?.cell?.protectedChemicalSlots ?? 6;
const EPIGENETIC_MARKERS = config?.cell?.epigeneticMarkers ?? 8;
const TRANSFER_CHEMICAL_LIMIT = 4;
const CONTEXT_BYTE_COUNT = 16;
const REACTION_MOLECULE_LIMIT = 4;
const REACTION_TRANSITION_LIMIT = 4;
const REACTION_INTERACTION_LIMIT = 3;
const REACTION_COOLDOWN_TICKS = 6;
const EARLY_GROWTH_COOLDOWN_TICKS = 2;
const MATURE_GROWTH_COOLDOWN_TICKS = 3;
const CHEMICAL_TRACE_AMOUNT = 0.001;
const MIN_HOMODIMER_AMOUNT = 0.05;
const MOTIF_PALETTE_FEATURE_LIMIT = 24;
const MAX_SHARED_MOTIF_SIGNALS = 1024;
const SHARED_MOTIF_SIGNAL_CACHE = new Map();
const FORMAL_FIELDS_ID_CACHE = new WeakMap();
const CHEMICAL_TRANSFER_FACTOR_CACHE = new WeakMap();
let nextFormalFieldsId = 1;
const FORMAL_COLOR_BYTE_RANGES = [
  [55, 110],  // rigidity/stiffness produced by formal ecology projection
  [140, 200], // mobility/fluidity
  [30, 105],  // reactivity
  [25, 140],  // energy
  [35, 110],  // field/signal
  [125, 165], // permeability/transport
  [78, 94],   // persistence/stability
];

function clampByte(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampRange(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeMorphogenesis(morphogenesis = null) {
  const restScale = clampRange(Number.isFinite(morphogenesis?.restScale) ? morphogenesis.restScale : 1, 0.50, 1.90);
  const anisotropy = clampRange(Number.isFinite(morphogenesis?.anisotropy) ? morphogenesis.anisotropy : 0, -0.75, 0.85);
  const curvature = clampRange(Number.isFinite(morphogenesis?.curvature) ? morphogenesis.curvature : 0, -0.90, 0.90);
  const rawAngle = Number(morphogenesis?.divisionAngle);
  const divisionAngle = Number.isFinite(rawAngle)
    ? ((rawAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
    : 0;
  return { restScale, anisotropy, curvature, divisionAngle };
}

function normalizePolarity(vector) {
  const x = Number(vector?.x) || 0;
  const y = Number.isFinite(vector?.y) ? Number(vector.y) : 1;
  const z = Number(vector?.z) || 0;
  const len = Math.hypot(x, y, z);
  if (len <= 1e-6) return { x: 0, y: 1, z: 0 };
  return { x: x / len, y: y / len, z: z / len };
}

function isProtectedBioactiveSpecies(chemical) {
  if (!chemical) return false;
  const atomCount = Array.isArray(chemical.nodes) ? chemical.nodes.length : 0;
  if (atomCount >= 6) return true;
  const projection = chemical.getRenderProjection?.();
  if (projection) {
    const abs = projection.absorption;
    const lightAbsorption = abs
      ? ((abs[0] || 0) + (abs[1] || 0) + (abs[2] || 0)) / 3
      : 0;
    if (
      lightAbsorption >= 0.42
      || (projection.saturation || 0) >= 0.45
      || (projection.specificity || 0) >= 0.55
    ) {
      return true;
    }
  }
  const traits = chemical.getTraitVector?.();
  if (traits) {
    if ((traits[15] || 0) >= 0.55 || (traits[14] || 0) >= 0.55 || (traits[4] || 0) >= 0.55) {
      return true;
    }
  }
  return false;
}

function normalizeByte(value, low, high) {
  return clamp01((value - low) / (high - low));
}

function smoothRise(value, low, high) {
  const t = normalizeByte(value, low, high);
  return t * t * (3 - 2 * t);
}

function softBand(value, center, radius) {
  return clamp01(1 - Math.abs(value - center) / radius);
}

function circularDistance(a, b) {
  const delta = Math.abs(clamp01(a) - clamp01(b));
  return Math.min(delta, 1 - delta);
}

function gaussianAffinity(distanceSquared, bandwidth) {
  const width = Math.max(0.04, bandwidth || 0.2);
  return clamp01(Math.exp(-distanceSquared / (2 * width * width)));
}

function colorChannel(value) {
  return clamp01(0.08 + value * 0.84);
}

function traitRgbToDisplay(rgb, saturation, value) {
  const maxChannel = Math.max(rgb[0] || 0, rgb[1] || 0, rgb[2] || 0);
  if (maxChannel <= 0.000001) return [value, value, value];
  return rgb.map((channel) => {
    const chroma = clamp01(channel / maxChannel);
    return clamp01(value * (1 - saturation + saturation * chroma));
  });
}

function mixRgb(a, b, t) {
  const mix = clamp01(t);
  return [
    clamp01((a[0] || 0) * (1 - mix) + (b[0] || 0) * mix),
    clamp01((a[1] || 0) * (1 - mix) + (b[1] || 0) * mix),
    clamp01((a[2] || 0) * (1 - mix) + (b[2] || 0) * mix),
  ];
}

function contrastRgb(rgb, factor) {
  const mean = ((rgb[0] || 0) + (rgb[1] || 0) + (rgb[2] || 0)) / 3;
  return rgb.map((channel) => clamp01(mean + ((channel || 0) - mean) * factor));
}

function applyPigmentDepth(rgb, depth) {
  const opticalDepth = clamp01(depth);
  const density = 0.62 + opticalDepth * 0.38;
  const residualScatter = 0.04 * (1 - opticalDepth);
  return rgb.map((channel) => clamp01((channel || 0) * density + residualScatter));
}

function descriptorByte(descriptor, index) {
  return Number((descriptor >> BigInt(index * 8)) & 0xFFn);
}

function saturate(value, k = 1) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(value / (value + Math.max(0.000001, k)));
}

function traitVectorFromDescriptor(descriptor) {
  const bytes = Array.from({ length: 8 }, (_, index) => descriptorByte(descriptor, index) / 255);
  return new Float32Array([
    bytes[7],
    bytes[0],
    bytes[1],
    bytes[3],
    bytes[4],
    bytes[2],
    bytes[5],
    bytes[6],
    bytes[2],
    1 - bytes[6],
    0,
    0,
    bytes[4],
    1 - bytes[4],
    bytes[2],
    bytes[6],
  ]);
}

function sharedMotifSignalKey(source) {
  const parts = [];
  for (const item of source) {
    const fields = getChemicalMotifFormalFields(item.chemical);
    if (!fields || typeof fields !== "object") return null;
    let fieldsId = FORMAL_FIELDS_ID_CACHE.get(fields);
    if (fieldsId === undefined) {
      fieldsId = nextFormalFieldsId++;
      FORMAL_FIELDS_ID_CACHE.set(fields, fieldsId);
    }
    parts.push(`${fieldsId}:${item.amount}`);
  }
  return parts.join("|");
}

function sharedMotifSignal(cacheKey) {
  if (!cacheKey) return null;
  const cached = SHARED_MOTIF_SIGNAL_CACHE.get(cacheKey);
  if (!cached) return null;
  SHARED_MOTIF_SIGNAL_CACHE.delete(cacheKey);
  SHARED_MOTIF_SIGNAL_CACHE.set(cacheKey, cached);
  return {
    strength: cached[0],
    focus: cached[1],
    featureCount: cached[2],
  };
}

function retainSharedMotifSignal(cacheKey, signal) {
  if (!cacheKey || !signal) return;
  if (SHARED_MOTIF_SIGNAL_CACHE.size >= MAX_SHARED_MOTIF_SIGNALS) {
    const oldestKey = SHARED_MOTIF_SIGNAL_CACHE.keys().next().value;
    if (oldestKey !== undefined) SHARED_MOTIF_SIGNAL_CACHE.delete(oldestKey);
  }
  SHARED_MOTIF_SIGNAL_CACHE.set(cacheKey, [
    signal.strength,
    signal.focus,
    signal.featureCount,
  ]);
}

function chemicalMassOf(context) {
  if (!context) return 0;
  let total = 0;
  for (const item of context.values()) {
    const amount = Number(item?.amount) || 0;
    if (amount > 0) total += amount;
  }
  return total;
}

function snapshotView(snapshot, fallbackCell) {
  return snapshot?.view || snapshot || fallbackCell?.getChemistryView?.() || {};
}

function snapshotMembrane(snapshot, fallbackCell) {
  return snapshot?.membrane || fallbackCell?.getEffectiveMembraneProperties?.() || { permeability: 0, transfer: 0, field: 0 };
}

function snapshotMass(snapshot, fallbackCell) {
  return Math.max(0.000001, snapshot?.mass ?? fallbackCell?.metrics?.chemicalMass ?? chemicalMassOf(fallbackCell?.chemicalContext));
}

export class Cell {
  static CHEMICAL_CAPACITY = CHEMICAL_CAPACITY;

  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex,
    generation = 0,
    readTopology = null,
  ) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;
    this.expressionCursor = 0;
    this.generation = generation;

    this.chemicalContext = new Map();
    this._chemistryRevision = 0;
    // Initialize with a few basic chemicals (Universal Substrate)
    this._initializeSubstrate();

    this.metrics = {
      age: 0,
      mass: 0,
    };
    this.structuralMass = 0;
    
    this.history = [];

    this.environment = environment
      ? { ...environment }
      : {
        light: 1.0,
        temperature: 25,
      };
    this.position = position;

    this.graphWriter = modifyGraph;
    this.modifyGraph = this.requestGraphChange.bind(this);
    this.readTopology = readTopology;
    this.descriptor = 0n;
    this.epigenetic = new Float32Array(EPIGENETIC_MARKERS);
    this.polarity = { x: 0, y: 1, z: 0 };
    this.membraneGate = 1;
    this.polarTransportBias = 0;
    this.boundaryExposure = { root: 1, canopy: 0.5, surface: 0.5 };
    this.meristemInhibition = 0;
    this.isMeristemPeak = false;
    this.morphogenesis = {
      restScale: 1,
      anisotropy: 0,
      curvature: 0,
      divisionAngle: 0,
    };
    this.vm = new GeneVM(this);
    this.lastExpressionGeneIndex = null;
    this.lastExecution = null;
    this.synthesisSerial = 0;
    this.pollenAccumulator = 0;
    this.seedAccumulator = 0;
    this.lastSeedAge = -Infinity;
    
    // Neighbor cache
    this._neighborCache = null;
    this._neighborCacheValid = false;
    
    this.updateDescriptor();
    
    this.recordHistorySnapshot();
  }

  _initializeSubstrate() {
    // Cells start empty and must absorb chemicals from the environment or neighbors
  }

  updateDescriptor(force = true) {
    const ecology = this.getChemicalEcologyDescriptor(force);
    this.descriptor = this.projectChemicalEcology(ecology);
  }

  markChemistryChanged() {
    this._chemistryRevision++;
  }

  _getOrderedChemicalEntries() {
    if (this._orderedChemicalEntriesCache?.revision === this._chemistryRevision) {
      return this._orderedChemicalEntriesCache.entries;
    }
    const entries = orderedMapEntries(
      this.chemicalContext,
      ([key, entry]) => `${structuralKeyOf(entry.chemical)}:${key}`,
    );
    this._orderedChemicalEntriesCache = { revision: this._chemistryRevision, entries };
    return entries;
  }

  getChemicalEcologyDescriptor(force = false) {
    if (!force && this._ecologyCache?.revision === this._chemistryRevision) return this._ecologyCache.values;
    const signature = `r${this._chemistryRevision}:s${Math.round(this.structuralMass * 1000000)}`;

    const entries = [];
    let totalAmount = 0;
    for (const [id, item] of this.chemicalContext.entries()) {
      if (item.amount < CHEMICAL_TRACE_AMOUNT) {
        this.chemicalContext.delete(id);
        this._orderedChemicalEntriesCache = null;
        continue;
      }
      const amount = Number(item.amount) || 0;
      if (amount <= 0) continue;
      const chemical = item.chemical;
      const traits = chemical?.getTraitVector
        ? chemical.getTraitVector()
        : traitVectorFromDescriptor(chemical?.getDescriptor?.() || 0n);
      entries.push({ id, chemical, amount, traits });
      totalAmount += amount;
    }

    this.metrics.chemicalMass = totalAmount;
    this.metrics.mass = totalAmount + this.structuralMass;
    if (totalAmount <= 0) {
      const ecology = new Float32Array(64);
      this._ecologyCache = { signature, revision: this._chemistryRevision, values: ecology };
      return ecology;
    }

    const ecology = aggregateChemicalEcology(entries);

    this._ecologyCache = { signature, revision: this._chemistryRevision, values: ecology };
    return ecology;
  }

  projectChemicalEcology(ecology) {
    if (!ecology || ecology.length < 64) return 255n << 40n;
    const bytes = [
      clampByte((0.55 * ecology[1] + 0.2 * ecology[43] + 0.15 * ecology[47] + 0.1 * ecology[33]) * 255),
      clampByte((0.45 * ecology[2] + 0.25 * (1 - ecology[1]) + 0.2 * ecology[42] + 0.1 * (1 - ecology[47])) * 255),
      clampByte((0.45 * ecology[5] + 0.25 * ecology[40] + 0.2 * ecology[41] + 0.1 * ecology[48]) * 255),
      clampByte((0.45 * ecology[3] + 0.35 * ecology[41] + 0.2 * ecology[8]) * 255),
      clampByte((0.35 * ecology[4] + 0.25 * ecology[42] + 0.2 * ecology[12] + 0.2 * ecology[60]) * 255),
      clampByte((0.45 * ecology[6] + 0.25 * ecology[2] + 0.2 * ecology[42] + 0.1 * (1 - ecology[46])) * 255),
      clampByte((0.35 * ecology[15] + 0.25 * ecology[43] + 0.2 * ecology[11] + 0.2 * ecology[61]) * 255),
      clampByte((0.5 * ecology[46] + 0.25 * ecology[0] + 0.25 * ecology[45]) * 255),
    ];
    if (this.metrics.mass > 0) bytes[7] = Math.min(255, Math.max(bytes[7], Math.floor(this.metrics.mass)));
    return bytes.reduce((descriptor, byte, index) => descriptor | (BigInt(byte) << BigInt(index * 8)), 0n);
  }

  getChemistryView() {
    const e = this.getChemicalEcologyDescriptor();
    const signature = this._ecologyCache?.signature || "";
    if (this._chemistryViewCache?.signature === signature) return this._chemistryViewCache.value;
    const view = {
      sizeMass: e[0] || 0,
      rigidity: e[1] || 0,
      mobility: e[2] || 0,
      energy: e[3] || 0,
      field: e[4] || 0,
      reactivity: e[5] || 0,
      permeability: e[6] || 0,
      persistence: e[7] || 0,
      freeValence: e[8] || 0,
      strain: e[9] || 0,
      motifEntropy: e[10] || 0,
      motifDominance: e[11] || 0,
      exposedPolar: e[12] || 0,
      inertness: e[13] || 0,
      mutationAffinity: e[14] || 0,
      opticalDensity: e[15] || 0,
      energyPool: e[41] || 0,
      mobilePolarPool: e[42] || 0,
      stabilityDistribution: e[43] || 0,
      saturationPressure: e[47] || 0,
      siteFree: e[48] || 0,
      siteEn: e[49] || 0,
      siteCharge: e[50] || 0,
      siteAccessibility: e[51] || 0,
      siteStrain: e[52] || 0,
      siteMotif: e[53] || 0,
      sitePolarity: e[54] || 0,
      sitePool: e[55] || 0,
      chemicalDiversity: e[56] || 0,
      motifOverflow: e[57] || 0,
      reactiveTail: e[40] || 0,
      reactionAffinity: e[59] || 0,
      transportAffinity: e[60] || 0,
      renderPigment: e[61] || 0,
      reproductionAffinity: e[62] || 0,
      regulatoryTension: e[63] || 0,
      energyTail: e[32] || 0,
      fieldTail: e[33] || 0,
      reactivityTail: e[34] || 0,
      persistenceTail: e[35] || 0,
    };
    this._chemistryViewCache = { signature, value: view };
    return view;
  }

  getDescriptorByte(index) {
    if (this._tickDescriptorCache) {
      return this._tickDescriptorCache[index];
    }
    return Number((this.descriptor >> BigInt(index * 8)) & 0xFFn);
  }

  getContextByteCount() {
    return CONTEXT_BYTE_COUNT;
  }

  getContextByte(index) {
    const normalized = Math.floor(Math.abs(index)) % CONTEXT_BYTE_COUNT;
    if (normalized < 8) return this.getDescriptorByte(normalized);
    return this.getTopologyByte(normalized - 8);
  }

  getPromoterField() {
    const ecology = this.getChemicalEcologyDescriptor();
    return [
      ecology[3] || 0,
      ecology[4] || 0,
      ecology[5] || 0,
      ecology[6] || 0,
      ecology[7] || 0,
      ecology[10] || 0,
      ecology[14] || 0,
      ecology[47] || 0,
      this.getTopologyByte(0) / 255,
      this.getTopologyByte(5) / 255,
      this.getTopologyByte(6) / 255,
      clamp01(this.generation / 64),
    ];
  }

  getPromoterAffinity(contract, field = this.getPromoterField()) {
    if (!contract?.promoterTarget?.length) return 0;
    return evaluatePromoterContract(contract, field, this.getChemistryView(), this.epigenetic);
  }

  evaluateChemicalReceptor(contract, lobeIndex = 0) {
    const lobe = contract?.receptorLobes?.[Math.abs(Math.floor(lobeIndex)) % 4];
    if (!lobe) return 0;
    const signature = this._ecologyCache?.signature || "";
    const cacheKey = `${signature}:${contract.geneIndex}:${Math.abs(Math.floor(lobeIndex)) % 4}`;
    if (this._receptorCache?.has(cacheKey)) return this._receptorCache.get(cacheKey);
    if (!this._receptorCache || this._receptorCacheSignature !== signature) {
      this._receptorCache = new Map();
      this._receptorCacheSignature = signature;
    }

    let responseSignal = 0;
    for (const item of this.chemicalContext.values()) {
      if (!item?.chemical || item.amount <= 0) continue;
      const traits = item.chemical.getTraitVector?.() || traitVectorFromDescriptor(item.chemical.getDescriptor?.() || 0n);
      const vector = [traits[3], traits[4], traits[5], traits[6], traits[7], traits[8], traits[9], traits[12]];
      const traitDistance = vector.reduce((sum, value, index) => {
        const delta = (value || 0) - (lobe.target[index] || 0);
        return sum + delta * delta;
      }, 0) / vector.length;
      const motifs = item.chemical.getMotifSpectrum?.(2, 4) || [];
      const motifAffinity = motifs.length
        ? Math.max(...motifs.map((motif) => 1 - circularDistance(motif.hashUnit || 0, lobe.motifTarget || 0)))
        : 0.5;
      const sites = item.chemical.getSiteDescriptors?.(4) || [];
      const siteAffinity = sites.length
        ? Math.max(...sites.map((site) => clamp01((site.accessibility || 0) * 0.45 + (site.free || 0) * 0.3 + (1 - circularDistance((site.polarity || 0) * 0.5 + 0.5, lobe.motifTarget || 0)) * 0.25)))
        : 0;
      const affinity = gaussianAffinity(traitDistance, contract.receptorBandwidth)
        * (0.48 + motifAffinity * 0.30 + siteAffinity * 0.22);
      responseSignal += affinity * item.amount;
    }
    const response = clamp01(1 - Math.exp(-responseSignal / 2));
    this._receptorCache.set(cacheKey, response);
    return response;
  }

  getChemicalAbsorptionFactor(chemical, membraneOverride = null, traitsOverride = null, profileOverride = null) {
    const membrane = membraneOverride || this.getEffectiveMembraneProperties();
    const permeability = membrane.permeability;
    if (!chemical || permeability < 0.01) return 0;
    const traits = traitsOverride || chemical.getTraitVector?.() || traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const mobility = profileOverride?.mobility ?? (traits[2] || 0);
    const moleculeField = profileOverride?.moleculeField ?? (traits[4] || 0);
    const moleculePermeability = profileOverride?.moleculePermeability ?? (traits[6] || 0);
    const moleculeAccess = profileOverride?.moleculeAccess ?? clamp01(
      0.34 * moleculePermeability
      + 0.24 * mobility
      + 0.16 * (1 - (traits[0] || 0))
      + 0.12 * (1 - (traits[1] || 0))
      + 0.14 * (traits[12] || 0)
    );
    const fieldMatch = 1 - Math.abs(membrane.field - moleculeField);
    const transportMatch = clamp01(0.5 + 0.5 * membrane.transfer * (0.5 * mobility + 0.5 * moleculePermeability));
    const gate = clampRange(this.membraneGate ?? 1, 0.15, 2.0);
    return clamp01(permeability * gate * (0.10 + 0.90 * moleculeAccess) * (0.70 + 0.20 * fieldMatch + 0.10 * transportMatch));
  }

  getEffectiveMembraneProperties(viewOverride = null) {
    const view = viewOverride || this.getChemistryView();
    const signature = viewOverride ? null : `${this._ecologyCache?.signature || ""}:d${this.descriptor.toString(16)}`;
    if (!viewOverride && this._membraneCache?.signature === signature) return this._membraneCache.value;
    const descriptorTransfer = this.getDescriptorByte(4) / 255;
    const descriptorPermeability = this.getDescriptorByte(5) / 255;
    const descriptorField = this.getDescriptorByte(6) / 255;
    const saturationRelief = 1 - (view.saturationPressure || 0);
    const permeability = clamp01(
      descriptorPermeability
      * (
        0.36
        + 0.30 * (view.permeability || 0)
        + 0.18 * (view.mobilePolarPool || 0)
        + 0.14 * (view.mobility || 0)
        + 0.10 * (view.transportAffinity || 0)
        + 0.10 * saturationRelief
      )
    );
    const transfer = clamp01(
      descriptorTransfer
      * (
        0.28
        + 0.32 * (view.transportAffinity || 0)
        + 0.18 * (view.mobilePolarPool || 0)
        + 0.14 * (view.mobility || 0)
        + 0.10 * (view.permeability || 0)
        + 0.08 * saturationRelief
      )
    );
    const field = clamp01(
      0.42 * descriptorField
      + 0.28 * (view.field || 0)
      + 0.16 * (view.sitePolarity || 0)
      + 0.14 * (view.exposedPolar || 0)
    );
    const membrane = { permeability, transfer, field };
    if (!viewOverride) this._membraneCache = { signature, value: membrane };
    return membrane;
  }

  getChemicalTransferFactor(chemical) {
    if (!chemical) return 0;
    const traits = chemical.getTraitVector?.() || traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const mobility = traits[2] || 0;
    const moleculePermeability = traits[6] || 0;
    const sizePass = 1 - (traits[0] || 0);
    const rigidityPass = 1 - (traits[1] || 0);
    const exposedPolar = traits[12] || 0;
    const persistenceRelease = 1 - (traits[7] || 0);
    const fieldCarrier = traits[4] || 0;
    const cached = CHEMICAL_TRANSFER_FACTOR_CACHE.get(chemical);
    if (cached
      && cached.traits === traits
      && cached.mobility === mobility
      && cached.moleculePermeability === moleculePermeability
      && cached.sizePass === sizePass
      && cached.rigidityPass === rigidityPass
      && cached.exposedPolar === exposedPolar
      && cached.persistenceRelease === persistenceRelease
      && cached.fieldCarrier === fieldCarrier) return cached.factor;
    const factor = clamp01(
      0.30 * mobility
      + 0.24 * moleculePermeability
      + 0.16 * sizePass
      + 0.12 * rigidityPass
      + 0.08 * exposedPolar
      + 0.06 * persistenceRelease
      + 0.04 * fieldCarrier
    );
    CHEMICAL_TRANSFER_FACTOR_CACHE.set(chemical, {
      traits,
      mobility,
      moleculePermeability,
      sizePass,
      rigidityPass,
      exposedPolar,
      persistenceRelease,
      fieldCarrier,
      factor,
    });
    return factor;
  }

  getChemicalTransferProjection(viewOverride = null, membraneOverride = null) {
    const view = viewOverride || this.getChemistryView();
    const membrane = membraneOverride || this.getEffectiveMembraneProperties(viewOverride);
    return {
      strength: clamp01(
        0.38 * view.transportAffinity
        + 0.18 * view.permeability
        + 0.15 * view.mobilePolarPool
        + 0.09 * (1 - view.saturationPressure)
        + 0.12 * membrane.transfer
        + 0.08 * membrane.permeability
      ),
      receptivity: clamp01(
        0.34 * view.permeability
        + 0.22 * view.transportAffinity
        + 0.16 * (1 - view.saturationPressure)
        + 0.10 * view.mobilePolarPool
        + 0.12 * membrane.permeability
        + 0.06 * membrane.transfer
      ),
    };
  }

  getTopologyByte(index) {
    const bytes = this.readTopology?.(this.id) || [];
    return clampByte(bytes[index] || 0);
  }

  getColor(viewOverride = null, options = {}) {
    const view = viewOverride || this.getChemistryView();
    const opticalMass = Math.max(this.metrics.mass || 0, this.getDescriptorByte(7));
    const chemicalSaturation = clamp01(this.chemicalContext.size / MAX_CHEMICALS_BASE);
    const moleculeProjection = this.getMoleculeRenderProjection();
    const faceTraits = moleculeProjection.rgb.map(clamp01);
    const faceMin = Math.min(...faceTraits);
    const faceMax = Math.max(...faceTraits);
    const faceSpread = faceMax - faceMin;
    const signalIntensity = clamp01(0.46 * view.field + 0.28 * view.renderPigment + 0.16 * view.sitePolarity + 0.10 * view.exposedPolar);
    const permeability = clamp01(0.54 * view.permeability + 0.30 * view.transportAffinity + 0.16 * view.mobilePolarPool);
    const faceCohesion = clamp01(
      0.26 * view.rigidity
      + 0.24 * view.persistence
      + 0.20 * view.opticalDensity
      + 0.16 * view.sizeMass
      + 0.14 * view.motifDominance
    );
    const faceOpenness = clamp01(
      0.42 * permeability
      + 0.22 * view.mobility
      + 0.18 * view.motifEntropy
      + 0.10 * view.reactiveTail
      + 0.08 * view.strain
    );
    const materialAmount = clamp01(1 - Math.exp(-opticalMass / 48));
    const transparencyPotential = clamp01(
      0.55 * faceOpenness
      + 0.25 * (1 - faceCohesion)
      + 0.20 * (1 - materialAmount)
      - 0.40 * moleculeProjection.opacity
      - 0.08 * chemicalSaturation
    );
    const transparency = clamp01((transparencyPotential - 0.32) / 0.35);
    const hasChemistry = this.chemicalContext.size > 0;
    const secondaryContrastSignal = hasChemistry
      ? clamp01(
        0.30 * (view.motifEntropy || 0)
        + 0.25 * (view.motifDominance || 0)
        + 0.20 * (view.siteMotif || 0)
        + 0.15 * (view.chemicalDiversity || 0)
        + 0.10 * (view.renderPigment || 0)
      )
      : 0;
    const secondaryFocus = hasChemistry
      ? clamp01(
        0.50 * (view.motifDominance || 0)
        + 0.30 * (view.opticalDensity || 0)
        + 0.20 * (view.field || 0)
      )
      : 0;
    const motifInfluence = secondaryContrastSignal > 0
      ? clamp01(
        0.18
        + 0.34 * secondaryContrastSignal
        + 0.14 * (view.motifEntropy || 0)
        + 0.10 * (view.chemicalDiversity || 0)
        + 0.06 * (view.renderPigment || 0)
      )
      : 0;
    const metabolic = motifInfluence > 0
      ? contrastRgb(faceTraits, 1 + motifInfluence * (0.70 + 0.40 * secondaryFocus))
      : faceTraits;
    const rawEdgeRgb = moleculeProjection.edgeRgb.map(clamp01);
    const edgeCohesion = clamp01(0.46 * view.rigidity + 0.34 * view.persistence + 0.20 * view.motifDominance);
    const edgeActivity = clamp01(0.44 * view.reactionAffinity + 0.30 * view.siteStrain + 0.26 * view.transportAffinity);
    const structural = motifInfluence > 0
      ? contrastRgb(rawEdgeRgb, 1 + motifInfluence * (0.46 + 0.24 * secondaryFocus))
      : rawEdgeRgb;
    const alpha = clamp01(1 - 1.20 * transparency * transparency);
    const edgeAlpha = clamp01(
      0.82
      + moleculeProjection.edgeOpacity * 0.28
      + edgeCohesion * 0.22
      + edgeActivity * 0.08
      - permeability * 0.18
    );

    const bloom = this.getPhaseProjection(view);
    if (options.includeRenderTraits === false) {
      return {
        metabolic,
        structural,
        stability: this.getDescriptorByte(6) / 255,
        alpha,
        edgeAlpha,
        bloom,
      };
    }
    return {
      metabolic,
      structural,
      stability: this.getDescriptorByte(6) / 255,
      alpha,
      edgeAlpha,
      renderTraits: {
        faceTraits,
        faceValueTrait: faceMax,
        faceSaturationTrait: faceMax > 0.000001 ? clamp01(faceSpread / faceMax) : 0,
        moleculeProjection,
        motifSignal: {
          strength: secondaryContrastSignal,
          focus: secondaryFocus,
          featureCount: this.chemicalContext.size,
        },
      },
      bloom,
    };
  }

  getMoleculePalette() {
    return this.getMoleculeRenderProjection().rgb;
  }

  getMotifFingerprintSignal() {
    const signature = this._ecologyCache?.signature || "";
    if (this._motifSignalCache?.signature === signature) return this._motifSignalCache.value;

    const source = [];
    for (const [, item] of this._getOrderedChemicalEntries()) {
      const amount = Number(item?.amount) || 0;
      if (!item?.chemical || amount <= CHEMICAL_TRACE_AMOUNT) continue;
      source.push({ chemical: item.chemical, amount });
    }
    if (!source.length) {
      const empty = { strength: 0, focus: 0, featureCount: 0 };
      this._motifSignalCache = { signature, value: empty };
      return empty;
    }

    const sharedCacheKey = sharedMotifSignalKey(source);
    const cachedSignal = sharedMotifSignal(sharedCacheKey);
    if (cachedSignal) {
      this._motifSignalCache = { signature, value: cachedSignal };
      return cachedSignal;
    }

    let fingerprint = null;
    try {
      fingerprint = buildChemicalMotifFingerprint(source, {
        vectorDimensions: 64,
        pairLimit: 64,
        featureRankingOnly: true,
        featureLimit: MOTIF_PALETTE_FEATURE_LIMIT,
      });
    } catch {
      fingerprint = null;
    }

    const ranked = [];
    for (const feature of (fingerprint?.features || []).slice(0, MOTIF_PALETTE_FEATURE_LIMIT)) {
      const rawWeight = Math.max(0, Number(feature.weight) || 0);
      if (rawWeight <= 0) continue;
      const weight = rawWeight * (
        feature.kind === "motif.exact"
          ? 3.40
          : feature.kind === "motif.family"
            ? 1.55
            : feature.kind === "context.scale"
              ? 0.18
              : String(feature.kind || "").startsWith("opportunity.")
                ? 1.25
                : 1
      );
      if (weight <= 0) continue;
      ranked.push({ feature, weight });
    }

    let total = 0;
    let exactWeight = 0;
    let opportunityWeight = 0;
    let squaredWeight = 0;
    for (let rank = 0; rank < ranked.length; rank++) {
      const { feature, weight } = ranked[rank];
      const focusWeight = weight / Math.sqrt(rank + 1);
      total += focusWeight;
      squaredWeight += focusWeight * focusWeight;
      if (feature.kind === "motif.exact") exactWeight += focusWeight;
      if (String(feature.kind || "").startsWith("opportunity.")) opportunityWeight += focusWeight;
    }

    let signal;
    if (total > 0) {
      const featureCount = fingerprint?.featureCount ?? fingerprint?.features?.length ?? 0;
      const featureDiversity = clamp01(Math.log1p(featureCount) / Math.log1p(128));
      const exactShare = clamp01(exactWeight / total);
      const opportunityShare = clamp01(opportunityWeight / total);
      const focus = clamp01(Math.sqrt(squaredWeight) / total);
      signal = {
        strength: clamp01(0.22 + 0.34 * featureDiversity + 0.24 * exactShare + 0.12 * opportunityShare + 0.08 * focus),
        focus,
        featureCount,
      };
    } else {
      signal = { strength: 0, focus: 0, featureCount: 0 };
    }

    this._motifSignalCache = { signature, value: signal };
    retainSharedMotifSignal(sharedCacheKey, signal);
    return signal;
  }

  getMoleculeRenderProjection() {
    const signature = this._ecologyCache?.signature || "";
    if (this._moleculeRenderProjectionCache?.signature === signature) return this._moleculeRenderProjectionCache.value;

    let totalWeight = 0;
    let opacity = 0;
    let edgeOpacity = 0;
    let specificity = 0;
    let edgeDifferentiation = 0;
    let edgeSurfaceWeight = 0;
    let visibleWeightTotal = 0;
    const faceComponents = [];
    const edgeComponents = [];
    const directFaceRgb = [0, 0, 0];
    const directEdgeRgb = [0, 0, 0];
    let directRgbWeight = 0;
    let dominantSurface = null;
    const molecules = [];
    for (const [, item] of this._getOrderedChemicalEntries()) {
      const amount = Number(item?.amount) || 0;
      if (!item?.chemical || amount <= 0) continue;
      molecules.push({ amount, chemical: item.chemical });
    }
    const totalAmount = molecules.reduce((sum, item) => sum + item.amount, 0);
    for (const { amount, chemical } of molecules) {
      const projection = chemical.getRenderProjection?.() || this.getFallbackMoleculeProjection(chemical);
      const visibleWeight = this.getMoleculeOpticalWeight(chemical, amount, projection);
      const chromophoreWeight = Math.pow(
        Math.max(0, visibleWeight)
        * (0.16 + 0.84 * (projection.saturation || 0))
        * (0.32 + 0.68 * (projection.specificity || 0)),
        2.80,
      );
      const weight = amount;
      const moleFraction = amount / totalAmount;
      const surfaceScore = chromophoreWeight * (0.55 + moleFraction * 0.45);
      if (surfaceScore > 0 && (!dominantSurface || surfaceScore > dominantSurface.score)) {
        dominantSurface = { projection, score: surfaceScore };
      }
      faceComponents.push({
        weight: chromophoreWeight,
        absorption: projection.spectralAbsorption,
        scattering: projection.spectralScattering,
      });
      edgeComponents.push({
        weight: chromophoreWeight,
        absorption: projection.edgeSpectralAbsorption,
        scattering: projection.edgeSpectralScattering,
      });
      for (let index = 0; index < 3; index++) {
        directFaceRgb[index] += (projection.rgb?.[index] || 0) * chromophoreWeight;
        directEdgeRgb[index] += (projection.edgeRgb?.[index] || 0) * chromophoreWeight;
      }
      directRgbWeight += chromophoreWeight;
      opacity += (projection.opacity || 0) * weight;
      edgeOpacity += (projection.edgeOpacity || 0) * weight;
      specificity += (projection.specificity || 0) * weight;
      edgeDifferentiation += (projection.edgeDifferentiation || 0) * moleFraction;
      edgeSurfaceWeight += moleFraction;
      totalWeight += weight;
      visibleWeightTotal += chromophoreWeight;
    }

    let projection;
    if (totalWeight > 0 && visibleWeightTotal > 0) {
      const faceCoefficients = mixSpectralCoefficients(faceComponents);
      const edgeCoefficients = mixSpectralCoefficients(edgeComponents);
      const spectrum = reflectanceFromCoefficients(faceCoefficients.absorption, faceCoefficients.scattering);
      const edgeSpectrum = reflectanceFromCoefficients(edgeCoefficients.absorption, edgeCoefficients.scattering);
      const spectralRgb = spectrumToLinearRgb(spectrum).map(clamp01);
      const spectralEdgeRgb = spectrumToLinearRgb(edgeSpectrum).map(clamp01);
      const faceCompetitionRgb = directRgbWeight > 0
        ? directFaceRgb.map((channel) => clamp01(channel / directRgbWeight))
        : spectralRgb;
      const edgeCompetitionRgb = directRgbWeight > 0
        ? directEdgeRgb.map((channel) => clamp01(channel / directRgbWeight))
        : spectralEdgeRgb;
      const opticalDepth = clamp01((Math.log1p(visibleWeightTotal) - Math.log1p(16)) / (Math.log1p(5000) - Math.log1p(16)));
      const displayDepth = visibleWeightTotal > 0 ? clamp01(0.22 + opticalDepth * 0.78) : 1;
      const dominantShare = clamp01((dominantSurface?.score || 0) / Math.max(0.000001, visibleWeightTotal));
      const dominantRgb = dominantSurface?.projection?.rgb?.map(clamp01) || faceCompetitionRgb;
      const dominantEdgeRgb = dominantSurface?.projection?.edgeRgb?.map(clamp01) || edgeCompetitionRgb;
      const blendedFaceRgb = mixRgb(
        applyPigmentDepth(spectralRgb, displayDepth),
        applyPigmentDepth(faceCompetitionRgb, displayDepth),
        0.36,
      );
      const blendedEdgeRgb = mixRgb(
        applyPigmentDepth(spectralEdgeRgb, displayDepth),
        applyPigmentDepth(edgeCompetitionRgb, clamp01(displayDepth * 0.86 + 0.08)),
        0.34,
      );
      const localCompetition = clamp01(0.46 + dominantShare * 0.42);
      const rgb = mixRgb(blendedFaceRgb, applyPigmentDepth(dominantRgb, displayDepth), localCompetition);
      const edgeRgb = mixRgb(blendedEdgeRgb, applyPigmentDepth(dominantEdgeRgb, clamp01(displayDepth * 0.86 + 0.08)), clamp01(localCompetition * 0.88));
      const rgbMax = Math.max(...rgb);
      const rgbMin = Math.min(...rgb);
      projection = {
        rgb,
        absorption: rgb.map((channel) => clamp01(1 - channel)),
        spectrum,
        spectralAbsorption: faceCoefficients.absorption,
        spectralScattering: faceCoefficients.scattering,
        edgeRgb,
        edgeAbsorption: edgeRgb.map((channel) => clamp01(1 - channel)),
        edgeSpectrum,
        edgeSpectralAbsorption: edgeCoefficients.absorption,
        edgeSpectralScattering: edgeCoefficients.scattering,
        edgeDifferentiation: clamp01(edgeDifferentiation / Math.max(1e-9, edgeSurfaceWeight)),
        saturation: rgbMax > 0.000001 ? clamp01((rgbMax - rgbMin) / rgbMax) : 0,
        value: rgbMax,
        opacity: clamp01(opacity / totalWeight),
        edgeOpacity: clamp01(edgeOpacity / totalWeight),
        specificity: clamp01(specificity / totalWeight),
        opticalDepth,
      };
    } else {
      projection = {
        rgb: [0.5, 0.5, 0.5],
        absorption: [0.5, 0.5, 0.5],
        edgeRgb: [0.5, 0.5, 0.5],
        edgeAbsorption: [0.5, 0.5, 0.5],
        saturation: 0.35,
        value: 0.5,
        opacity: 0.4,
        edgeOpacity: 0.4,
        edgeDifferentiation: 0,
        specificity: 0,
      };
    }

    this._moleculeRenderProjectionCache = { signature, value: projection };
    return projection;
  }

  getMoleculeOpticalWeight(chemical, amount, projection = null) {
    if (!chemical || amount <= 0) return 0;
    const traits = chemical.getTraitVector?.() || traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const renderProjection = projection || chemical.getRenderProjection?.() || this.getFallbackMoleculeProjection(chemical);
    const surfaceSignal = clamp01(
      0.20 * (renderProjection.specificity || 0)
      + 0.18 * (renderProjection.opacity || 0)
      + 0.16 * (traits[15] || 0)
      + 0.14 * (traits[14] || 0)
      + 0.12 * (traits[12] || 0)
      + 0.12 * (traits[5] || 0)
      + 0.08 * (traits[10] || 0)
    );
    return Math.sqrt(Math.max(0, amount)) * (0.08 + 0.92 * surfaceSignal);
  }

  getFallbackMoleculeProjection(chemical) {
    const traits = chemical.getTraitVector
      ? chemical.getTraitVector()
      : traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const spectralAbsorption = VISIBLE_WAVELENGTHS.map(() => 0);
    const spectralScattering = VISIBLE_WAVELENGTHS.map(() => 1);
    const spectrum = VISIBLE_WAVELENGTHS.map(() => 1);
    const rgb = [1, 1, 1];
    return {
      rgb,
      absorption: rgb.map((channel) => clamp01(1 - channel)),
      spectrum,
      spectralAbsorption,
      spectralScattering,
      edgeRgb: rgb,
      edgeAbsorption: rgb.map((channel) => clamp01(1 - channel)),
      edgeSpectrum: spectrum,
      edgeSpectralAbsorption: spectralAbsorption,
      edgeSpectralScattering: spectralScattering,
      edgeDifferentiation: 0,
      saturation: 0,
      value: 1,
      opacity: clamp01(0.2 + (traits[15] || 0) * 0.34 + (traits[0] || 0) * 0.24),
      edgeOpacity: clamp01(0.24 + (traits[1] || 0) * 0.28 + (traits[7] || 0) * 0.22),
      activity: traits[14] || 0,
      specificity: clamp01(0.45 * (traits[11] || 0) + 0.30 * (traits[10] || 0) + 0.25 * (traits[14] || 0)),
    };
  }

  getEcologyPalette() {
    const ecology = this.getChemicalEcologyDescriptor();
    const signature = this._ecologyCache?.signature || "";
    if (this._ecologyPaletteCache?.signature === signature) return this._ecologyPaletteCache.value;

    const responseColor = [
      clamp01(0.12 + (ecology[34] || 0) * 0.68 + (ecology[32] || 0) * 0.20),
      clamp01(0.12 + (ecology[35] || 0) * 0.50 + (ecology[36] || 0) * 0.32),
      clamp01(0.12 + (ecology[33] || 0) * 0.62 + (ecology[38] || 0) * 0.26),
    ];
    const siteColor = [
      clamp01(0.18 + (ecology[48] || 0) * 0.44 + (ecology[52] || 0) * 0.38),
      clamp01(0.18 + (ecology[54] || 0) * 0.48 + (ecology[49] || 0) * 0.34),
      clamp01(0.18 + (ecology[50] || 0) * 0.42 + (ecology[51] || 0) * 0.40),
    ];
    const varianceColor = [
      clamp01(0.22 + Math.sqrt(ecology[21] || 0) * 1.35 + (ecology[40] || 0) * 0.25),
      clamp01(0.22 + Math.sqrt(ecology[20] || 0) * 1.35 + (ecology[42] || 0) * 0.18),
      clamp01(0.22 + Math.sqrt(ecology[22] || 0) * 1.35 + (ecology[60] || 0) * 0.18),
    ];
    let rgb = mixRgb(responseColor, siteColor, 0.44);
    rgb = mixRgb(rgb, varianceColor, 0.34);
    const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
    rgb = rgb.map((channel) => clamp01(0.5 + (channel - mean) * 1.45));

    this._ecologyPaletteCache = { signature, value: rgb };
    return rgb;
  }

  getPhaseProjection(viewOverride = null) {
    const view = viewOverride || this.getChemistryView();
    const stiffness = clamp01(0.68 * view.rigidity + 0.20 * view.motifDominance + 0.12 * view.saturationPressure);
    const fluidity = clamp01(0.62 * view.mobility + 0.24 * view.transportAffinity + 0.14 * (1 - stiffness));
    const reactivity = clamp01(0.52 * view.reactivity + 0.24 * view.reactiveTail + 0.24 * view.reactionAffinity);
    const energy = clamp01(0.48 * view.energy + 0.34 * view.energyPool + 0.18 * view.freeValence);
    const signal = clamp01(0.48 * view.field + 0.22 * view.renderPigment + 0.18 * view.exposedPolar + 0.12 * view.sitePolarity);
    const permeability = clamp01(0.52 * view.permeability + 0.30 * view.transportAffinity + 0.18 * view.mobilePolarPool);
    const stability = clamp01(0.48 * view.persistence + 0.24 * view.stabilityDistribution + 0.16 * (1 - view.strain) + 0.12 * view.motifDominance);
    const descriptorMass = this.getDescriptorByte(7);
    const material = clamp01(1 - Math.exp(-Math.max(this.metrics.mass || 0, descriptorMass) / 95));
    const maturity = clamp01(1 - Math.exp(-(this.metrics.age || 0) / 24));
    const openRatio = this.getTopologyByte(5) / 255;
    const closedRatio = this.getTopologyByte(6) / 255;
    const boundary = clamp01(openRatio * 0.72 + (1 - closedRatio) * 0.28);
    const actionDrive = clamp01(
      (this.lastExecution?.externalActions || 0) * 0.7
      + (this.lastExecution?.contextReads || 0) * 0.06
    );
    const carrierBalance = clamp01(0.55 * softBand(reactivity, 0.38, 0.38) + 0.25 * view.transportAffinity + 0.20 * view.siteAccessibility);
    const signalField = clamp01(0.66 * signal + 0.20 * view.renderPigment + 0.14 * view.reproductionAffinity);
    const energyField = clamp01(0.62 * energy + 0.24 * view.energyPool + 0.14 * view.freeValence);
    const stableField = clamp01(0.70 * stability + 0.18 * view.motifDominance + 0.12 * (1 - view.regulatoryTension));
    const transport = clamp01(permeability * 0.62 + fluidity * 0.28 + (1 - stiffness) * 0.10);

    const bloomStrength = clamp01(
      signalField
      * (0.36 + stableField * 0.64)
      * (0.34 + transport * 0.66)
      * (0.28 + material * 0.72)
      * (0.28 + maturity * 0.72)
      * (0.30 + boundary * 0.70)
    );
    const reproductivePotential = clamp01(
      bloomStrength
      * (0.35 + actionDrive * 0.65)
      * (0.30 + energyField * 0.30 + carrierBalance * 0.24 + view.reproductionAffinity * 0.16)
      * (0.55 + stableField * 0.45)
    );
    const emissionPotential = clamp01(
      bloomStrength
      * (0.30 + permeability * 0.70)
      * (0.35 + openRatio * 0.65)
      * (0.40 + carrierBalance * 0.60)
    );
    const receptivity = clamp01(
      (0.30 + permeability * 0.70)
      * (0.35 + signalField * 0.45 + energyField * 0.20)
      * (1 - stableField * 0.45)
      * (0.45 + material * 0.55)
    );

    return {
      bloomStrength,
      reproductivePotential,
      emissionPotential,
      receptivity,
      color: [
        colorChannel(reproductivePotential * 0.55 + carrierBalance * 0.35 + energyField * 0.10),
        colorChannel(signalField * 0.62 + stableField * 0.25 + energyField * 0.13),
        colorChannel(transport * 0.48 + (1 - stiffness) * 0.34 + permeability * 0.18),
      ],
    };
  }

  getPollenChemicalAffinity(chemical) {
    if (!chemical) return 0;
    const traits = chemical.getTraitVector
      ? chemical.getTraitVector()
      : traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);

    const smallEnough = clamp01(1 - traits[0]);
    const volatility = clamp01(traits[2] * (1 - traits[1]) * (0.35 + traits[6] * 0.65));
    const carrier = clamp01((0.45 * traits[4] + 0.25 * traits[12] + 0.15 * traits[10] + 0.15 * traits[15]) * (0.40 + traits[7] * 0.60));
    const reactiveWindow = softBand(traits[5], 0.34, 0.42);

    return clamp01(volatility * carrier * reactiveWindow * (0.35 + smallEnough * 0.65));
  }

  getPollenCandidate() {
    let best = null;
    let bestKey = "";
    let bestId = "";
    for (const [id, item] of this.chemicalContext.entries()) {
      if (!item?.chemical || item.amount < 1) continue;
      const affinity = this.getPollenChemicalAffinity(item.chemical);
      const reserve = clamp01(item.amount / 24);
      const score = affinity * reserve;
      const key = structuralKeyOf(item.chemical);
      const idKey = String(id);
      if (!best
        || score > best.score
        || (score === best.score && (key < bestKey || (key === bestKey && idKey.localeCompare(bestId) < 0)))) {
        best = { id, item, affinity, score };
        bestKey = key;
        bestId = idKey;
      }
    }
    return best && best.score > 0 ? best : null;
  }

  getGrowthPotential(localDegree = null) {
    const mass = this.getDescriptorByte(7) / 255;
    const energy = this.getDescriptorByte(3) / 255;
    const permeability = this.getDescriptorByte(5) / 255;
    const reactivity = this.getDescriptorByte(2) / 255;
    const stability = this.getDescriptorByte(6) / 255;
    const openRatio = this.getTopologyByte(5) / 255;
    const degree = Number.isFinite(localDegree) ? localDegree : (this.getTopologyByte(0) / 24);
    const crowdingPenalty = clamp01(Math.max(0, degree - 6) / 4);
    const energyGate = smoothRise(energy * 255, 4, 32);
    const materiality = 1 - Math.exp(-mass * 6);
    const raw = materiality * 0.44 + energy * 0.18 + permeability * 0.13 + reactivity * 0.12 + stability * 0.05 + openRatio * 0.08;
    return clamp01(raw * (0.30 + 0.70 * energyGate) * (1 - 0.55 * crowdingPenalty));
  }

  getTopologyActionCost(action = "") {
    const neighbors = this.getTopologyByte(0) / 24;
    const openRatio = this.getTopologyByte(5) / 255;
    const closedRatio = this.getTopologyByte(6) / 255;
    const overboundPairs = this.getTopologyByte(3) / 64;

    if (String(action).startsWith("R4R")) {
      const bytes = String(action).slice(3).split("").map((char) => {
        const parsed = parseInt(char || "0", 36);
        return Number.isFinite(parsed) ? parsed : 0;
      });
      const kind = (bytes[1] || 0) % 4;
      const baseAlloc = kind <= 1 ? 1 + ((bytes[3] || 0) % 2) : kind === 2 ? Math.max(3, neighbors) : 1 + Math.min(4, neighbors);
      const allocCost = 0.025 * baseAlloc;
      const constructCost = [0.08, 0.10, 0.13, 0.12][kind] || 0.10;
      const searchCost = Math.min(0.05, 0.008 * (1 + ((bytes[7] || 0) % 6)));
      const materializeCost = Math.min(0.06, 0.01 * (1 + ((bytes[7] || 0) % 6)));
      return clamp01(0.08 + allocCost + constructCost + searchCost + materializeCost
        + Math.min(0.08, neighbors * 0.008 + closedRatio * 0.02 + overboundPairs * 0.04));
    }

    if (action[3] === "1") return clamp01(0.06 + closedRatio * 0.08);

    let cost = 0.18;
    cost += action[0] === "1" ? 0.18 : 0.09;
    if (action[1] === "1") cost += Math.max(0.02, 0.08 - openRatio * 0.05);
    if (action[2] === "1") cost += 0.06;
    if (action[4] === "1") cost += 0.1 + closedRatio * 0.08;
    if (Number(action[5] || 0) > 0) cost += 0.04;
    cost += Math.min(0.24, neighbors * 0.025 + closedRatio * 0.06 + overboundPairs * 0.08);
    return clamp01(cost);
  }

  quoteGrowthPayment(action = "") {
    const cost = this.getTopologyActionCost(action);
    const age = this.metrics.age || 0;
    const inhibition = clamp01(this.meristemInhibition || 0);
    const growthCooldown = this.isMeristemPeak
      ? 3
      : Math.round(4 + inhibition * 10);
    if (age < 2 || age - (this.lastGrowthAge ?? -Infinity) < growthCooldown) {
      return { cost, required: Infinity, entries: [], affordable: false, quotedAtAge: this.metrics.age };
    }
    const encoded = String(action).startsWith("R4R")
      ? String(action).slice(3).split("").map((char) => Number.parseInt(char || "0", 36) || 0)
      : [];
    const allocationHint = 1 + ((encoded[3] || 0) % 3);
    const required = 0.2 + cost * (0.8 + allocationHint * 0.35);
    const resources = [];
    for (const [id, item] of this.chemicalContext.entries()) {
      const traits = item.chemical?.getTraitVector?.() || traitVectorFromDescriptor(item.chemical?.getDescriptor?.() || 0n);
      const quality = clamp01(0.34 * traits[0] + 0.24 * traits[3] + 0.18 * traits[7] + 0.24 * traits[15]);
      const reserve = this.getGrowthReserveAmount(item.chemical, item.amount);
      const spendableAmount = Math.max(0, item.amount - reserve);
      resources.push({ id, item, quality, reserve, spendableAmount, contribution: spendableAmount * Math.max(0.24, quality) });
    }
    resources.sort((a, b) => b.contribution - a.contribution
      || structuralKeyOf(a.item.chemical).localeCompare(structuralKeyOf(b.item.chemical))
      || String(a.id).localeCompare(String(b.id)));
    const entries = [];
    let remaining = required;
    for (const resource of resources) {
      if (remaining <= 0.000001) break;
      const unit = Math.max(0.24, resource.quality);
      const amount = Math.min(resource.spendableAmount, remaining / unit);
      if (amount <= 0) continue;
      entries.push({ id: resource.id, amount, structuralKey: structuralKeyOf(resource.item.chemical) });
      remaining -= amount * unit;
    }
    return {
      cost,
      required,
      entries,
      affordable: remaining <= 0.000001,
      quotedAtAge: this.metrics.age,
    };
  }

  getGrowthReserveAmount(chemical, amount) {
    if (!chemical || amount <= 0) return 0;
    const traits = chemical.getTraitVector?.() || traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const visibleReserve = clamp01(
      0.20 * (traits[15] || 0)
      + 0.18 * (traits[14] || 0)
      + 0.16 * (traits[5] || 0)
      + 0.14 * (traits[12] || 0)
      + 0.12 * (traits[10] || 0)
      + 0.10 * (traits[6] || 0)
      + 0.10 * (traits[2] || 0)
    );
    const fractionalReserve = amount * clamp01(0.08 + visibleReserve * 0.34);
    const traceReserve = Math.min(amount * 0.5, 0.012 + visibleReserve * 0.048);
    return Math.min(amount, Math.max(fractionalReserve, traceReserve));
  }

  commitGrowthPayment(quote) {
    if (!quote?.affordable || quote.quotedAtAge !== this.metrics.age) return 0;
    for (const entry of quote.entries || []) {
      const item = this.chemicalContext.get(entry.id);
      if (!item || structuralKeyOf(item.chemical) !== entry.structuralKey || item.amount + 0.000001 < entry.amount) return 0;
    }
    let consumed = 0;
    for (const entry of quote.entries || []) {
      const item = this.chemicalContext.get(entry.id);
      const amount = Math.min(item.amount, entry.amount);
      item.amount -= amount;
      consumed += amount;
      if (item.amount < 0.000001) this.chemicalContext.delete(entry.id);
    }
    this.structuralMass += consumed;
    this.markChemistryChanged();
    this.lastGrowthAge = this.metrics.age;
    this.updateDescriptor(false);
    return consumed;
  }

  requestGraphChange(data) {
    if (data?.type === "applyProceduralRule") {
      const localDegree = this.getTopologyByte(0) / 24;
      const quote = this.quoteGrowthPayment(data.args?.action);
      const potential = this.getGrowthPotential(localDegree);
      const inhibition = clamp01(this.meristemInhibition || 0);
      const gateFactor = this.isMeristemPeak ? 0.48 : (0.52 + inhibition * 0.22);
      if (!quote.affordable || potential < quote.cost * gateFactor) {
        return { added: [], removed: [], gated: true, growthPotential: potential, growthCost: quote.cost, resourceRequired: quote.required };
      }
      data.args.growthPayment = quote;
    }
    return this.graphWriter(data);
  }

  getExpressionAddress(promoterField = null) {
    const field = promoterField || this.getPromoterField();
    const descriptorAddress = Array.from({ length: 8 }, (_, index) =>
      this.getDescriptorByte(index) * (index + 1)
    ).reduce((sum, value) => sum + value, 0);
    const topologyAddress = Array.from({ length: 8 }, (_, index) =>
      this.getTopologyByte(index) * (index + 9)
    ).reduce((sum, value) => sum + value, 0);
    const chemistryAddress = field.reduce((sum, value, index) => (
      sum + Math.round(clamp01(value) * 4095) * (index * 13 + 17)
    ), 0);
    const developmentalAddress = Math.abs(Math.floor(this.activeGeneIndex)) * 17
      + Math.max(0, this.generation) * 37
      + Math.max(0, this.metrics?.age || 0) * 7;

    return descriptorAddress + topologyAddress + chemistryAddress + developmentalAddress;
  }

  selectExpressionGeneIndex() {
    const genes = this.genotype?.genes || [];
    if (genes.length === 0) return null;
    const field = this.getPromoterField();
    const contracts = this.genotype.getCompiledGeneContracts?.() || [];
    const address = this.getExpressionAddress(field);
    const addressIndex = Math.abs(Math.floor(address)) % genes.length;
    const windowRadius = Math.max(4, Math.min(24, Math.ceil(Math.sqrt(genes.length))));
    const windowedContracts = contracts.filter((contract) => {
      const delta = Math.abs(contract.geneIndex - addressIndex);
      const circularDelta = Math.min(delta, genes.length - delta);
      return circularDelta <= windowRadius;
    });
    const candidates = windowedContracts.length
      ? windowedContracts
      : (this.genotype.getPromoterCandidates?.(field, 48) || []);
    const ranked = candidates
      .map((contract) => {
        const epiBias = this.epigenetic?.length
          ? (this.epigenetic[contract.geneIndex % this.epigenetic.length] || 0)
          : 0;
        return {
          contract,
          affinity: this.getPromoterAffinity(contract, field),
          epiBias,
        };
      })
      .sort((a, b) => {
        const affinityDelta = b.affinity - a.affinity;
        if (Math.abs(affinityDelta) > 0.035) return affinityDelta;
        const epiDelta = b.epiBias - a.epiBias;
        if (Math.abs(epiDelta) > 0.02) return epiDelta;
        const aDelta = Math.min(Math.abs(a.contract.geneIndex - addressIndex), genes.length - Math.abs(a.contract.geneIndex - addressIndex));
        const bDelta = Math.min(Math.abs(b.contract.geneIndex - addressIndex), genes.length - Math.abs(b.contract.geneIndex - addressIndex));
        return aDelta - bDelta || affinityDelta || (a.contract.geneIndex - b.contract.geneIndex);
      });
    const selectedEntry = ranked[0] || null;
    const selected = selectedEntry?.contract || null;
    const bestAffinity = selectedEntry?.affinity ?? -1;
    const geneIndex = selected?.geneIndex ?? (Math.abs(Math.floor(address)) % genes.length);
    this.currentGeneContract = selected || this.genotype.getCompiledGeneContracts?.()[geneIndex] || null;
    this.lastRegulation = {
      address,
      geneIndex,
      geneCount: genes.length,
      promoterAffinity: Math.max(0, bestAffinity),
      promoterBucket: selected?.promoterBucket ?? null,
      addressIndex,
      candidateCount: candidates.length,
    };
    return geneIndex;
  }

  tick() {
    this.metrics.age++;
    
    // Cache descriptor bytes for this tick
    this._tickDescriptorCache = [
      this.getDescriptorByte(0), this.getDescriptorByte(1), this.getDescriptorByte(2), 
      this.getDescriptorByte(3), this.getDescriptorByte(4), this.getDescriptorByte(5), 
      this.getDescriptorByte(6), this.getDescriptorByte(7)
    ];

    // 1. EXECUTION: GeneVM
    this.lastExpressionGeneIndex = null;
    this.lastExecution = null;
    const geneIndex = this.selectExpressionGeneIndex();
    const gene = Number.isInteger(geneIndex) ? this.genotype.genes[geneIndex] : null;
    if (gene && Number.isInteger(geneIndex)) {
      this.lastExpressionGeneIndex = geneIndex;
      this.lastExecution = this.vm.run(gene, this.currentGeneContract);
      this.expressionCursor = geneIndex;
    }
    this.morphogenesis = normalizeMorphogenesis(this.morphogenesis);

    // 2. REACT: Deterministic background reactions
    const reactivity = this._tickDescriptorCache[2] / 255;
    const canopyExposure = clamp01(this.boundaryExposure?.canopy ?? 0.5);
    const reactionPeriod = canopyExposure > 0.55 ? 4 : 8;
    if (reactivity > 0.08 && (this.metrics.age + this.id) % reactionPeriod === 0 && this.lastReactionAge !== this.metrics.age) {
      this.reactInternal();
    }

    // 3. UPDATE: Descriptor
    this.updateDescriptor(false);
    
    // 4. RECORD HISTORY
    this.recordHistorySnapshot();
    
    this._tickDescriptorCache = null;
  }
  
  recordHistorySnapshot() {
    this.history.length = 0;
  }

  serializeHistorySnapshot(snapshot) {
    return {
      ...snapshot,
      chemSnapshot: (snapshot.chemSnapshot || [])
        .map((item) => this.serializeChemicalSnapshotItem(item)),
    };
  }

  serializeChemicalSnapshotItem(item) {
    const molecule = item.chemical?.serialize();
    return {
      id: item.id,
      molecule,
      notation: molecule?.notation,
      amount: item.amount,
      descriptor: item.descriptor,
    };
  }

  serializeChemicalContextEntry(id, item) {
    const molecule = item.chemical.serialize();
    return [
      id,
      {
        molecule,
        notation: molecule.notation,
        amount: item.amount,
        descriptor: BigInt.asUintN(64, item.chemical.getDescriptor()).toString(16)
      }
    ];
  }

  reactInternal() {
    return this.requestReaction(null);
  }

  getReactionEnvironment(request = null) {
    const temperatureC = Number.isFinite(this.environment?.temperature) ? this.environment.temperature : 25;
    const canopy = clamp01(this.boundaryExposure?.canopy ?? 0.5);
    const root = clamp01(this.boundaryExposure?.root ?? 1);
    const lightDrive = clamp01(this.environment?.light ?? (0.25 + 0.75 * canopy));
    const photoDrive = clamp01(0.55 * lightDrive + 0.45 * canopy);
    const basePhotoCatalysis = 0.08 + 0.48 * Math.pow(photoDrive, 1.35) * (1 - 0.45 * root);
    const view = this.getChemistryView();
    return {
      temperatureK: temperatureC + 273.15 + (canopy - 0.5) * 28,
      catalyticDrive: clamp01((request?.catalyticDrive || 0) * (0.65 + 0.35 * lightDrive) + basePhotoCatalysis),
      catalyticHelp: basePhotoCatalysis * 0.6,
      availableEnergy: clamp01(0.28 + 0.52 * photoDrive + (request?.catalyticDrive || 0) * 0.18),
      fieldAlignment: view.field,
      pressure: view.saturationPressure,
      strainTolerance: 0.18 + 0.14 * photoDrive,
    };
  }

  getReactionMoleculeCandidates(request = null) {
    const lobe = request?.contract?.receptorLobes?.[Math.abs(Math.floor(request?.lobeIndex || 0)) % 4];
    const candidates = [];
    for (const [id, item] of this.chemicalContext.entries()) {
      if (!item?.chemical || item.amount <= 0.000001) continue;
      const traits = item.chemical.getTraitVector?.() || traitVectorFromDescriptor(item.chemical.getDescriptor?.() || 0n);
      let affinity = clamp01(0.52 * (traits[5] || 0) + 0.24 * (traits[8] || 0) + 0.24 * (traits[14] || 0));
      if (lobe) {
        const vector = [traits[3], traits[4], traits[5], traits[6], traits[7], traits[8], traits[9], traits[12]];
        const distanceSquared = vector.reduce((sum, value, index) => {
          const delta = (value || 0) - (lobe.target[index] || 0);
          return sum + delta * delta;
        }, 0) / vector.length;
        const motifs = item.chemical.getMotifSpectrum?.(2, 4) || [];
        const motifAffinity = motifs.length
          ? Math.max(...motifs.map((motif) => 1 - circularDistance(motif.hashUnit || 0, lobe.motifTarget || 0)))
          : 0.5;
        affinity = gaussianAffinity(distanceSquared, request.contract.receptorBandwidth) * (0.72 + motifAffinity * 0.28);
      }
      candidates.push({ id, item, affinity, score: affinity * saturate(item.amount, 8) });
    }
    candidates.sort((a, b) => b.score - a.score
      || structuralKeyOf(a.item.chemical).localeCompare(structuralKeyOf(b.item.chemical))
      || String(a.id).localeCompare(String(b.id)));
    if (candidates.length > REACTION_MOLECULE_LIMIT) candidates.length = REACTION_MOLECULE_LIMIT;
    return candidates;
  }

  requestReaction(request = null) {
    if (this.chemicalContext.size === 0) return null;
    const canopy = clamp01(this.boundaryExposure?.canopy ?? 0.5);
    const root = clamp01(this.boundaryExposure?.root ?? 1);
    const lightDrive = clamp01(this.environment?.light ?? (0.25 + 0.75 * canopy));
    const reactionCooldown = canopy > 0.55 ? 3 : REACTION_COOLDOWN_TICKS;
    if ((this.metrics.age || 0) - (this.lastReactionAttemptAge ?? -Infinity) < reactionCooldown) return null;
    if (request?.contract && this.evaluateChemicalReceptor(request.contract, request.lobeIndex) < 0.16) return null;
    this.lastReactionAttemptAge = this.metrics.age;
    const molecules = this.getReactionMoleculeCandidates(request);
    if (molecules.length === 0) return null;
    const env = this.getReactionEnvironment(request);
    const canopyDrive = clamp01((canopy * 0.6 + lightDrive * 0.4 - 0.35) / 0.65);
    const rootDrive = clamp01((root - 0.45) / 0.55);
    const unaryCandidates = [];
    const bimolecularCandidates = [];
    const collect = (left, right = null, targetList, bimolecularOnly = false) => {
      const transitions = left.item.chemical._enumerateInteractionCandidates(right?.item?.chemical || null, env)
        .sort((a, b) => a.barrier - b.barrier || b.compatibility - a.compatibility || a.tieKey.localeCompare(b.tieKey))
        .slice(0, bimolecularOnly ? REACTION_TRANSITION_LIMIT * 2 : REACTION_TRANSITION_LIMIT);
      for (const transition of transitions) {
        if (transition.operator === "NO_OP") continue;
        const isBimolecularOp = transition.operator === "SYNTHESIS"
          || (transition.operator === "EXCHANGE" && (transition.mol === "B" || /^EXCHANGE:[AB]:/.test(transition.tieKey || "")));
        if (bimolecularOnly && !isBimolecularOp) continue;
        const order = (transition.bondType || 0) + 1;
        const direction = transition.operator === "BOND_FORM" || transition.operator === "SYNTHESIS" ? 1
          : transition.operator === "BOND_BREAK" || transition.operator === "FRAGMENTATION" ? -1 : 0;
        const isCyclization = transition.operator === "BOND_FORM";
        const isChargeShift = transition.operator === "CHARGE_TRANSFER";
        const photoBiosynthesisBias = canopyDrive * (
          direction === 1
            ? (0.28 + (isCyclization ? 0.14 : 0) + (order - 1) * 0.16)
            : isChargeShift
              ? 0.14
              : direction === -1
                ? -0.14
                : 0
        );
        const rootCatabolismBias = rootDrive * (
          direction === -1 ? 0.22 : direction === 1 ? -0.08 : 0.04
        );
        const bias = request ? 1 - Math.abs(direction - (request.bondDeltaBias || 0)) * 0.18 : 1;
        const orderBias = request ? 1 - Math.abs(order - (request.bondOrderPreference || 1)) * 0.08 : 1;
        const propensity = right
          ? Math.log1p((left.id === right.id ? 0.5 : 1) * left.item.amount * right.item.amount) * 0.06
          : Math.log1p(left.item.amount) * 0.04;
        targetList.push({
          left,
          right,
          transition,
          score: (1 - transition.activation) * 0.40
            + (transition.compatibility || 0) * 0.26
            + left.affinity * 0.16
            + (right?.affinity || left.affinity) * 0.10
            + bias * 0.08
            + orderBias * 0.04
            + propensity
            + photoBiosynthesisBias
            + rootCatabolismBias,
        });
      }
    };

    // Split reaction budget: unary isomerization/cleavage vs bimolecular synthesis (including homodimers)
    const unaryPairs = molecules.slice(0, 2).map((molecule) => ({
      left: molecule,
      right: null,
      score: molecule.item.amount * (0.25 + 0.75 * molecule.affinity),
    }));
    for (const { left } of unaryPairs) {
      collect(left, null, unaryCandidates, false);
    }

    const bimolecularPairs = [];
    for (let i = 0; i < molecules.length; i++) {
      const amountI = molecules[i].item.amount || 0;
      for (let j = i; j < molecules.length; j++) {
        const amountJ = molecules[j].item.amount || 0;
        if (i === j && amountI < 2 * MIN_HOMODIMER_AMOUNT) continue;
        const massAction = (i === j ? 0.5 : 1) * amountI * amountJ;
        if (massAction <= 0.000001) continue;
        const pairAffinity = 0.25 + 0.75 * Math.sqrt(Math.max(0, molecules[i].affinity * molecules[j].affinity));
        bimolecularPairs.push({
          left: molecules[i],
          right: molecules[j],
          score: massAction * pairAffinity,
        });
      }
    }
    bimolecularPairs
      .sort((a, b) => b.score - a.score || structuralKeyOf(a.left.item.chemical).localeCompare(structuralKeyOf(b.left.item.chemical)))
      .slice(0, REACTION_INTERACTION_LIMIT)
      .forEach(({ left, right }) => collect(left, right, bimolecularCandidates, true));

    unaryCandidates.sort((a, b) => b.score - a.score || a.transition.tieKey.localeCompare(b.transition.tieKey));
    bimolecularCandidates.sort((a, b) => b.score - a.score || a.transition.tieKey.localeCompare(b.transition.tieKey));

    const budgetedCandidates = [
      ...unaryCandidates.slice(0, 2),
      ...bimolecularCandidates.slice(0, 3),
    ];
    const evaluated = [];
    for (const candidate of budgetedCandidates) {
      const transition = candidate.left.item.chemical.evaluateTransitionCandidate(
        candidate.transition,
        candidate.right?.item?.chemical || null,
        env,
      );
      if (!transition) continue;
      evaluated.push({
        ...candidate,
        transition,
        score: candidate.score + (1 - transition.activation) * 0.24 - Math.max(0, transition.deltaE) * 0.18,
      });
    }
    evaluated.sort((a, b) => b.score - a.score || a.transition.tieKey.localeCompare(b.transition.tieKey));
    const selected = evaluated[0];
    if (!selected) return null;
    const isHomodimer = Boolean(selected.right && selected.left.id === selected.right.id);
    const cachedEntry = selected.transition._cachedEntry || null;
    const result = cachedEntry?.materialized
      || selected.left.item.chemical._materializeTransition(selected.transition, selected.right?.item?.chemical || null);
    if (!result || (!result.bondsFormed && !result.bondsBroken && !result.chargeTransferred)) return null;

    const maxExtent = 0.25 + clamp01(request?.catalyticDrive ?? 0.25) * 0.75;
    const extent = isHomodimer
      ? Math.min(selected.left.item.amount * 0.5, maxExtent)
      : Math.min(selected.left.item.amount, selected.right?.item?.amount ?? Infinity, maxExtent);
    if (extent <= 0.000001) return null;
    if (isHomodimer) {
      selected.left.item.amount -= extent * 2;
      if (selected.left.item.amount < 0.000001) this.chemicalContext.delete(selected.left.id);
    } else {
      selected.left.item.amount -= extent;
      if (selected.right) selected.right.item.amount -= extent;
      if (selected.left.item.amount < 0.000001) this.chemicalContext.delete(selected.left.id);
      if (selected.right && selected.right.item.amount < 0.000001) this.chemicalContext.delete(selected.right.id);
    }
    this.markChemistryChanged();
    const cachedProducts = cachedEntry
      ? selected.left.item.chemical.getCachedSplitProducts(cachedEntry)
      : null;
    if (cachedProducts) {
      for (const product of cachedProducts) {
        this.storeChemical(product, extent, null, { deferChange: true, registeredChemical: product });
      }
    } else {
      const products = result.products.flatMap((product) => product.splitIntoFragments())
        .sort((a, b) => structuralKeyOf(a).localeCompare(structuralKeyOf(b)));
      for (const product of products) this.storeChemical(product, extent, null, { deferChange: true });
    }
    this.enforceChemicalCapacity();
    this.lastReaction = {
      operator: selected.transition.operator,
      extent,
      deltaE: selected.transition.deltaE || 0,
      activation: selected.transition.activation || 0,
      homodimer: isHomodimer,
    };
    this.lastReactionAge = this.metrics.age;
    return this.lastReaction;
  }

  absorbChemicals(externalChemicals, rate, options = {}) {
    if (!externalChemicals) return;
    let absorbed = 0;
    const membrane = options.membrane || null;
    const absorptionRate = rate === undefined ? 1.0 : rate;
    const absorbItem = (externalItem, planned = null) => {
      const chemical = externalItem?.chemical;
      const availableAmount = externalItem?.amount;
      if (!chemical || availableAmount <= 0.000001) return;
      const matchingPlan = planned?.chemical === chemical ? planned : null;
      const absorptionFactor = this.getChemicalAbsorptionFactor(
        chemical,
        membrane,
        matchingPlan?.traits,
        matchingPlan?.absorptionProfile,
      );
      if (absorptionFactor <= 0) return;
      const rawAmount = availableAmount * absorptionFactor * absorptionRate;
      absorbed += this.storeChemical(chemical, rawAmount, externalItem, {
        deferChange: true,
        registeredChemical: matchingPlan?.registeredChemical,
      });
    };

    if (options.orderedChemicals) {
      const plannedIds = options.orderedChemicalIds
        || new Set(options.orderedChemicals.map((planned) => planned.id));
      let hasUnplanned = false;
      for (const id of externalChemicals.keys()) {
        if (!plannedIds.has(id)) {
          hasUnplanned = true;
          break;
        }
      }
      if (hasUnplanned) {
        const plannedById = options.orderedChemicalById
          || new Map(options.orderedChemicals.map((planned) => [planned.id, planned]));
        for (const [id, externalItem] of orderedMapEntries(
          externalChemicals,
          ([entryId, item]) => `${structuralKeyOf(item.chemical)}:${entryId}`,
        )) {
          absorbItem(externalItem, plannedById.get(id));
        }
      } else {
        for (const planned of options.orderedChemicals) {
          absorbItem(externalChemicals.get(planned.id), planned);
        }
      }
    } else {
      for (const [, externalItem] of orderedMapEntries(externalChemicals, ([id, item]) => `${structuralKeyOf(item.chemical)}:${id}`)) {
        absorbItem(externalItem);
      }
    }
    if (absorbed > 0) this.markChemistryChanged();
  }

  absorbChemical(chemical, availableAmount, rate = 1.0, sourceItem = null, options = {}) {
    if (!chemical || availableAmount <= 0.000001) return 0;
    const absorptionFactor = this.getChemicalAbsorptionFactor(chemical, options.membrane || null);
    if (absorptionFactor <= 0) return 0;

    const rawAmount = availableAmount * absorptionFactor * rate;
    return this.storeChemical(chemical, rawAmount, sourceItem, { deferChange: options.deferChange === true });
  }

  _partitionChemicalTiers() {
    const protectedEntries = [];
    const bulkEntries = [];
    for (const [id, item] of this.chemicalContext.entries()) {
      const entry = {
        id,
        item,
        key: structuralKeyOf(item.chemical),
        isProtected: isProtectedBioactiveSpecies(item.chemical),
      };
      if (entry.isProtected) protectedEntries.push(entry);
      else bulkEntries.push(entry);
    }
    protectedEntries.sort((a, b) => b.item.amount - a.item.amount || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const reservedProtected = protectedEntries.slice(0, PROTECTED_CHEMICAL_SLOTS);
    const evictablePool = bulkEntries.concat(protectedEntries.slice(PROTECTED_CHEMICAL_SLOTS));
    evictablePool.sort((a, b) => a.item.amount - b.item.amount || (b.key < a.key ? -1 : b.key > a.key ? 1 : 0));
    return { protectedEntries, reservedProtected, evictablePool };
  }

  storeChemical(chemical, amount, sourceItem = null, options = {}) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0.000001) return 0;
    const registered = options.registeredChemical === chemical
      ? chemical
      : ChemicalRegistry.register(chemical);
    const amountToStore = sourceItem
      ? Math.min(amount, Math.max(0, Number(sourceItem.amount) || 0))
      : amount;
    if (amountToStore <= 0.000001) return 0;

    const existingItem = this.chemicalContext.get(registered.id);

    if (existingItem) {
      existingItem.amount += amountToStore;
      if (sourceItem) sourceItem.amount -= amountToStore;
      if (options.deferChange !== true) this.markChemistryChanged();
      return amountToStore;
    }

    if (this.chemicalContext.size >= CHEMICAL_CAPACITY) {
      const incomingKey = structuralKeyOf(registered);
      const incomingProtected = isProtectedBioactiveSpecies(registered);
      const { protectedEntries, reservedProtected, evictablePool } = this._partitionChemicalTiers();

      let victim = null;
      if (incomingProtected && protectedEntries.length < PROTECTED_CHEMICAL_SLOTS && evictablePool.length > 0) {
        victim = evictablePool[0];
      } else {
        const evictCandidate = evictablePool[0] || null;
        const protCandidate = incomingProtected && reservedProtected.length > 0
          ? reservedProtected[reservedProtected.length - 1]
          : null;
        if (evictCandidate && protCandidate) {
          victim = evictCandidate.item.amount <= protCandidate.item.amount ? evictCandidate : protCandidate;
        } else {
          victim = evictCandidate || protCandidate;
        }
        if (
          !victim
          || !(amountToStore > victim.item.amount || (amountToStore === victim.item.amount && incomingKey < victim.key))
        ) {
          return 0;
        }
      }

      if (!victim) return 0;
      this.chemicalContext.delete(victim.id);
    }

    this.chemicalContext.set(registered.id, {
      chemical: registered,
      amount: amountToStore,
    });
    if (options.deferChange !== true) this.markChemistryChanged();
    if (sourceItem) sourceItem.amount -= amountToStore;
    return amountToStore;
  }

  enforceChemicalCapacity(limit = CHEMICAL_CAPACITY) {
    if (this.chemicalContext.size <= limit) return;
    const { reservedProtected, evictablePool } = this._partitionChemicalTiers();
    let idx = 0;
    while (this.chemicalContext.size > limit && idx < evictablePool.length) {
      this.chemicalContext.delete(evictablePool[idx++].id);
      this.markChemistryChanged();
    }
    let pIdx = reservedProtected.length - 1;
    while (this.chemicalContext.size > limit && pIdx >= 0) {
      this.chemicalContext.delete(reservedProtected[pIdx--].id);
      this.markChemistryChanged();
    }
  }

  transferChemicalsToNeighbors(neighbors, chemistryViews = null, eventLimit = Infinity, options = {}) {
    if (!neighbors || neighbors.length === 0) return [];
    const sourceSnapshot = chemistryViews?.get(this.id);
    const view = snapshotView(sourceSnapshot, this);
    const membrane = snapshotMembrane(sourceSnapshot, this);
    const baseStrength = sourceSnapshot?.transferStrength
      ?? this.getChemicalTransferProjection(view, membrane).strength;
    const gate = clampRange(this.membraneGate ?? 1, 0.15, 2.0);
    const transferStrength = clamp01(baseStrength * gate);
    if (transferStrength < 0.1) return [];

    const edgeDirs = options?.edgeDirs || null;
    const polarity = normalizePolarity(this.polarity);
    const polarBias = clampRange(this.polarTransportBias ?? 0, -0.65, 0.65);

    const orderedNeighbors = neighbors === this._neighborCache && this._neighborCacheValid
      ? neighbors
      : [...neighbors].filter(Boolean).sort((a, b) => a.id - b.id);
    const weightedNeighbors = [];
    let orientSumX = 0;
    let orientSumY = 0;
    let orientSumZ = 0;
    let orientCount = 0;

    for (const neighbor of orderedNeighbors) {
      const neighborSnapshot = chemistryViews?.get(neighbor.id);
      const neighborView = snapshotView(neighborSnapshot, neighbor);
      const neighborMembrane = snapshotMembrane(neighborSnapshot, neighbor);
      const rawReceptivity = neighborSnapshot?.transferReceptivity
        ?? neighbor.getChemicalTransferProjection(neighborView, neighborMembrane).receptivity;
      const neighborGate = clampRange(neighbor.membraneGate ?? 1, 0.15, 2.0);
      const receptivity = clamp01(rawReceptivity * Math.min(1.5, 0.5 + 0.5 * neighborGate));
      if (receptivity < 0.01) continue;

      let dir = edgeDirs?.get?.(neighbor.id) || null;
      if (!dir && this.position && neighbor.position) {
        const dx = (Number(neighbor.position.x) || 0) - (Number(this.position.x) || 0);
        const dy = (Number(neighbor.position.y) || 0) - (Number(this.position.y) || 0);
        const dz = (Number(neighbor.position.z) || 0) - (Number(this.position.z) || 0);
        const dLen = Math.hypot(dx, dy, dz);
        if (dLen > 1e-6) dir = { x: dx / dLen, y: dy / dLen, z: dz / dLen };
      }

      let directionalMod = 1;
      if (dir) {
        const alignment = dir.x * polarity.x + dir.y * polarity.y + dir.z * polarity.z;
        const passiveMod = 1 + 0.15 * alignment * Math.abs(polarBias);
        const activeEfflux = Math.max(0.15, 1 + polarBias * alignment);
        directionalMod = Math.max(0.15, passiveMod * activeEfflux);
        orientSumX += dir.x;
        orientSumY += dir.y;
        orientSumZ += dir.z;
        orientCount++;
      }

      weightedNeighbors.push({
        neighbor,
        snapshotMass: neighborSnapshot ? snapshotMass(neighborSnapshot, neighbor) : null,
        receptivity,
        directionalMod,
        dir,
      });
    }
    if (weightedNeighbors.length === 0) return [];

    const sourceMass = snapshotMass(sourceSnapshot, this);
    const transferable = [];
    for (const [id, item] of this.chemicalContext.entries()) {
      const transferability = this.getChemicalTransferFactor(item.chemical);
      const score = (Number(item.amount) || 0) * transferability;
      if (score <= 0.000001 || transferability <= 0.01) continue;
      transferable.push({ id, item, transferability, score });
    }
    transferable.sort((a, b) => b.score - a.score
      || structuralKeyOf(a.item.chemical).localeCompare(structuralKeyOf(b.item.chemical))
      || String(a.id).localeCompare(String(b.id)));
    if (transferable.length > TRANSFER_CHEMICAL_LIMIT) transferable.length = TRANSFER_CHEMICAL_LIMIT;

    const events = [];
    let fluxX = 0;
    let fluxY = 0;
    let fluxZ = 0;
    let totalMovedFlux = 0;

    for (const { id, item, transferability } of transferable) {
      if (item.amount <= 0.000001) continue;

      const sourceConcentration = item.amount / sourceMass;
      const neighborTargets = [];
      let targetTotal = 0;
      for (const { neighbor, receptivity, directionalMod, dir, snapshotMass: cachedMass } of weightedNeighbors) {
        const neighborMass = cachedMass ?? snapshotMass(chemistryViews?.get(neighbor.id), neighbor);
        const neighborAmount = neighbor.chemicalContext.get(id)?.amount || 0;
        const neighborConcentration = neighborAmount / neighborMass;
        const gradient = sourceConcentration - neighborConcentration;
        if (gradient <= 0) continue;
        const gradientDrive = clamp01(gradient / Math.max(sourceConcentration, 0.000001));
        const weight = receptivity * gradientDrive * directionalMod;
        if (weight <= 0.000001) continue;
        neighborTargets.push({ neighbor, weight, dir });
        targetTotal += weight;
      }
      if (targetTotal <= 0) continue;

      const totalToTransfer = Math.min(item.amount, item.amount * transferStrength * transferability * 0.24);
      if (totalToTransfer <= 0.000001) continue;
      const registeredChemical = ChemicalRegistry.isCanonical(item.chemical) ? item.chemical : null;
      let moved = 0;
      const touchedNeighbors = new Set();
      for (const { neighbor, weight, dir } of neighborTargets) {
        const targetAmount = totalToTransfer * (weight / targetTotal);
        if (targetAmount <= 0.000001) continue;
        const stored = neighbor.storeChemical(item.chemical, targetAmount, null, {
          deferChange: true,
          registeredChemical,
        });
        if (stored > 0.000001) {
          moved += stored;
          touchedNeighbors.add(neighbor);
          if (dir) {
            fluxX += dir.x * stored;
            fluxY += dir.y * stored;
            fluxZ += dir.z * stored;
            totalMovedFlux += stored;
          }
          if (events.length < eventLimit) {
            const relativeTransfer = stored / Math.max(0.000001, totalToTransfer);
            events.push({
              sourceCellId: this.id,
              targetCellId: neighbor.id,
              moleculeId: id,
              amount: stored,
              intensity: clamp01(0.18 + relativeTransfer * 0.82),
            });
          }
        }
      }
      item.amount -= Math.min(item.amount, moved);
      if (item.amount < 0.000001) this.chemicalContext.delete(id);
      if (moved > 0) {
        this.markChemistryChanged();
        for (const neighbor of touchedNeighbors) neighbor.markChemistryChanged();
      }
    }

    // Update local polarity from chemical flux + neighbor orientation
    if (totalMovedFlux > 1e-6 || orientCount > 0) {
      let tx = polarity.x * 0.88;
      let ty = polarity.y * 0.88;
      let tz = polarity.z * 0.88;
      if (totalMovedFlux > 1e-6) {
        const fLen = Math.hypot(fluxX, fluxY, fluxZ);
        if (fLen > 1e-6) {
          tx += (fluxX / fLen) * 0.09;
          ty += (fluxY / fLen) * 0.09;
          tz += (fluxZ / fLen) * 0.09;
        }
      }
      if (orientCount > 0) {
        const oLen = Math.hypot(orientSumX, orientSumY, orientSumZ);
        if (oLen > 1e-6) {
          tx += (orientSumX / oLen) * 0.03;
          ty += (orientSumY / oLen) * 0.03;
          tz += (orientSumZ / oLen) * 0.03;
        }
      }
      this.polarity = normalizePolarity({ x: tx, y: ty, z: tz });
    }

    return events;
  }

  executeChemistryAction(action) {
    return this.requestReaction({
      contract: this.currentGeneContract,
      lobeIndex: this.vm?.reg?.X || 0,
      catalyticDrive: this.vm?.reg?.R || (action === "break" ? 1 : 0.5),
      bondDeltaBias: action === "break" ? -1 : 1,
      specificity: this.currentGeneContract?.specificity || 0.5,
      bondOrderPreference: 1,
    });
  }

  divide(newId, totalEntities = 2) {
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      { ...this.environment },
      this.graphWriter,
      this.activeGeneIndex,
      this.generation + 1,
      this.readTopology,
    );

    // Daughters start EMPTY
    daughter.chemicalContext = new Map();
    
    // Split chemicals equally among parent and all siblings (including parent)
    const denominator = Math.max(2, totalEntities);
    if (!this._divisionSession || this._divisionSession.denominator !== denominator || this._divisionSession.created >= denominator - 1) {
      this._divisionSession = {
        denominator,
        created: 0,
        structuralMass: this.structuralMass,
        originals: new Map(
          Array.from(this.chemicalContext.entries()).map(([id, item]) => [id, {
            chemical: item.chemical,
            amount: item.amount
          }])
        )
      };
    }
    const structuralShare = this._divisionSession.structuralMass / denominator;
    this.structuralMass = structuralShare * (denominator - this._divisionSession.created - 1);
    daughter.structuralMass = structuralShare;
    
    for (const [id, original] of this._divisionSession.originals.entries()) {
      const share = original.amount / denominator;
      if (share > 0.01) {
        const parentItem = this.chemicalContext.get(id);
        if (parentItem) {
          parentItem.amount = share * (denominator - this._divisionSession.created - 1);
        }
        daughter.storeChemical(original.chemical, share, null, { deferChange: true });
      }
    }
    this._divisionSession.created++;
    if (this._divisionSession.created >= denominator - 1) {
      this._divisionSession = null;
    }

    this.markChemistryChanged();
    daughter.markChemistryChanged();
    daughter.updateDescriptor();
    daughter.enforceChemicalCapacity();
    this.enforceChemicalCapacity();
    daughter.expressionCursor = this.expressionCursor;
    for (let i = 0; i < daughter.epigenetic.length; i++) {
      daughter.epigenetic[i] = (this.epigenetic[i] || 0) * 0.94;
    }
    daughter.polarity = normalizePolarity(this.polarity);
    daughter.membraneGate = clampRange(this.membraneGate ?? 1, 0.15, 2.0);
    daughter.polarTransportBias = clampRange(this.polarTransportBias ?? 0, -0.65, 0.65);
    daughter.boundaryExposure = { ...(this.boundaryExposure || { root: 1, canopy: 0.5, surface: 0.5 }) };
    daughter.morphogenesis = normalizeMorphogenesis(this.morphogenesis);
    this.updateDescriptor();
    
    daughter._neighborCacheValid = false;
    this._neighborCacheValid = false;

    return daughter;
  }
  
  invalidateNeighborCache() {
    this._neighborCacheValid = false;
  }

  update() {
    this.tick();
  }

  getPhysicalBody() {
    // Remap stiffness to 0.0-0.5 range to prevent excessive damping
    const rawStiffness = this.getDescriptorByte(0) / 255;
    return {
      mass: this.metrics.mass,
      stiffness: rawStiffness * 0.5,
      radius: 0.1 + (this.metrics.mass * 0.05),
    };
  }

  toJSON() {
    const receptorResponses = Array.from(
      { length: 4 },
      (_, index) => this.evaluateChemicalReceptor(this.currentGeneContract, index),
    );
    return {
      id: this.id,
      generation: this.generation,
      activeGeneIndex: this.activeGeneIndex,
      expressionCursor: this.expressionCursor,
      lastExpressionGeneIndex: this.lastExpressionGeneIndex,
      descriptor: BigInt.asUintN(64, this.descriptor).toString(16),
      metrics: { ...this.metrics },
      structuralMass: this.structuralMass,
      topologyBytes: Array.from({ length: 8 }, (_, index) => this.getTopologyByte(index)),
      chemistryView: this.getChemistryView(),
      lastRegulation: this.lastRegulation ? { ...this.lastRegulation } : null,
      lastReaction: this.lastReaction ? { ...this.lastReaction } : null,
      receptorResponses,
      color: this.getColor(),
      history: [],
      chemicalContext: Array.from(this.chemicalContext.entries())
        .map(([id, item]) => this.serializeChemicalContextEntry(id, item))
    };
  }
}
