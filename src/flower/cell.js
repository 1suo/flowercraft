import { GeneVM } from "./genevm.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";
import { orderedMapEntries, stableHashUint, structuralKeyOf } from "./determinism.js";

const MAX_CHEMICALS_BASE = 8; // Visual saturation reference.
const CHEMICAL_CAPACITY = 16;
const TRANSFER_CHEMICAL_LIMIT = 4;
const CONTEXT_BYTE_COUNT = 16;
const ECOLOGY_DETAIL_LIMIT = 4;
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

function structuralColor(key) {
  const hash = stableHashUint(key);
  const r = 0.18 + ((hash & 0xff) / 255) * 0.82;
  const g = 0.18 + (((hash >>> 8) & 0xff) / 255) * 0.82;
  const b = 0.18 + (((hash >>> 16) & 0xff) / 255) * 0.82;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min >= 0.18) return [r, g, b];
  const accent = hash % 3;
  return [
    accent === 0 ? 0.94 : r * 0.72,
    accent === 1 ? 0.94 : g * 0.72,
    accent === 2 ? 0.94 : b * 0.72,
  ];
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
    // Initialize with a few basic chemicals (Universal Substrate)
    this._initializeSubstrate();

    this.metrics = {
      age: 0,
      mass: 0,
    };
    
    this.history = [];

    this.environment = environment || {
      light: 1.0,
      temperature: 25,
    };
    this.position = position;

    this.graphWriter = modifyGraph;
    this.modifyGraph = this.requestGraphChange.bind(this);
    this.readTopology = readTopology;
    this.descriptor = 0n;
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

  updateDescriptor() {
    const ecology = this.getChemicalEcologyDescriptor();
    this.descriptor = this.projectChemicalEcology(ecology);
  }

  getChemicalEcologyDescriptor(force = false) {
    const signature = Array.from(this.chemicalContext.entries())
      .sort(([a], [b]) => String(a).localeCompare(String(b)))
      .map(([id, item]) => `${id}:${item.chemical?.id || ""}:${Math.round((item.amount || 0) * 1000000)}`)
      .join("|");
    if (!force && this._ecologyCache?.signature === signature) return this._ecologyCache.values;

    const ecology = new Float32Array(64);
    const entries = [];
    let totalAmount = 0;
    for (const [id, item] of this.chemicalContext.entries()) {
      if (item.amount < 0.01) {
        this.chemicalContext.delete(id);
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

    this.metrics.mass = totalAmount;
    if (totalAmount <= 0) {
      this._ecologyCache = { signature, values: ecology };
      return ecology;
    }

    for (const entry of entries) {
      const weight = entry.amount / totalAmount;
      for (let i = 0; i < 16; i++) ecology[i] += (entry.traits[i] || 0) * weight;
    }
    for (const entry of entries) {
      const weight = entry.amount / totalAmount;
      for (let i = 0; i < 16; i++) {
        const delta = (entry.traits[i] || 0) - ecology[i];
        ecology[16 + i] += delta * delta * weight;
      }
    }

    const motifBins = new Map();
    let motifOverflowWeight = 0;
    let motifOverflowCount = 0;
    let siteWeighted = new Float32Array(8);
    let siteWeight = 0;
    const reactiveEntries = entries
      .slice()
      .sort((a, b) => (b.traits[5] || 0) - (a.traits[5] || 0));
    const reactiveTopCount = Math.max(1, Math.ceil(reactiveEntries.length * 0.25));
    ecology[40] = reactiveEntries
      .slice(0, reactiveTopCount)
      .reduce((sum, entry) => sum + (entry.traits[5] || 0) * (entry.amount / totalAmount), 0);

    const detailedEntries = entries
      .slice()
      .sort((a, b) => b.amount - a.amount || String(a.id).localeCompare(String(b.id)))
      .slice(0, ECOLOGY_DETAIL_LIMIT);

    for (const entry of detailedEntries) {
      const amount = entry.amount;
      const traits = entry.traits;
      ecology[41] += amount * (traits[3] || 0) * (traits[8] || 0);
      ecology[42] += amount * (traits[2] || 0) * (traits[4] || 0) * (traits[6] || 0);
      const motifs = entry.chemical?.getMotifSpectrum?.(2, 16) || [];
      for (const motif of motifs) {
        const current = motifBins.get(motif.hash) || { hashUnit: motif.hashUnit || 0, weight: 0 };
        current.weight += amount * (motif.weight || 0);
        motifBins.set(motif.hash, current);
      }
      const diag = entry.chemical?._cache?.motifDiagnostics;
      motifOverflowWeight += amount * (diag?.overflowWeight || 0);
      motifOverflowCount += amount * (diag?.overflowCount || 0);

      const sites = entry.chemical?.getSiteDescriptors?.(8) || [];
      for (const site of sites) {
        const values = site.values || [];
        const w = amount * (site.score || 1);
        siteWeighted[0] += (values[1] || 0) * w;
        siteWeighted[1] += (values[2] || 0) * w;
        siteWeighted[2] += clamp01(((values[3] || 0) + 1) / 2) * w;
        siteWeighted[3] += (values[4] || 0) * w;
        siteWeighted[4] += (values[5] || 0) * w;
        siteWeighted[5] += (values[6] || 0) * w;
        siteWeighted[6] += clamp01(((values[7] || 0) + 1) / 2) * w;
        siteWeighted[7] += 1 * w;
        siteWeight += w;
      }
    }

    const motifs = [...motifBins.values()].sort((a, b) => b.weight - a.weight || a.hashUnit - b.hashUnit).slice(0, 4);
    for (let i = 0; i < 4; i++) {
      ecology[32 + i * 2] = motifs[i]?.hashUnit || 0;
      ecology[33 + i * 2] = saturate(motifs[i]?.weight || 0, 16);
    }

    ecology[41] = saturate(ecology[41], 16);
    ecology[42] = saturate(ecology[42], 16);
    ecology[43] = ecology[7];
    ecology[44] = ecology[23];
    ecology[45] = saturate(totalAmount, 32);
    ecology[46] = saturate(entries.reduce((sum, entry) => sum + entry.amount * (entry.traits[0] || 0), 0), 32);
    ecology[47] = clamp01(ecology[45] * (0.5 + 0.5 * ecology[46]) * (0.5 + 0.5 * ecology[1]));
    if (siteWeight > 0) {
      for (let i = 0; i < 8; i++) ecology[48 + i] = clamp01(siteWeighted[i] / siteWeight);
    }
    ecology[56] = saturate(entries.length, 16);
    ecology[57] = saturate(motifOverflowWeight, 16);
    ecology[58] = saturate(motifOverflowCount, 16);
    ecology[59] = clamp01(0.35 * ecology[5] + 0.25 * ecology[40] + 0.2 * ecology[48] + 0.2 * ecology[52]);
    ecology[60] = clamp01(0.35 * ecology[6] + 0.25 * ecology[2] + 0.2 * ecology[42] + 0.2 * (1 - ecology[47]));
    ecology[61] = clamp01(0.35 * ecology[15] + 0.25 * ecology[4] + 0.2 * ecology[11] + 0.2 * ecology[33]);
    ecology[62] = clamp01(0.25 * ecology[41] + 0.2 * ecology[43] + 0.2 * ecology[14] + 0.2 * ecology[10] + 0.15 * ecology[47]);
    ecology[63] = clamp01(0.3 * ecology[5] + 0.25 * ecology[9] + 0.2 * ecology[10] + 0.15 * ecology[40] + 0.1 * ecology[57]);

    this._ecologyCache = { signature, values: ecology };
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
      motifHueA: e[32] || 0,
      motifWeightA: e[33] || 0,
      motifHueB: e[34] || 0,
      motifWeightB: e[35] || 0,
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

  getTopologyByte(index) {
    const bytes = this.readTopology?.(this.id) || [];
    return clampByte(bytes[index] || 0);
  }

  getColor() {
    const view = this.getChemistryView();
    const opticalMass = Math.max(this.metrics.mass || 0, this.getDescriptorByte(7));
    const chemicalSaturation = clamp01(this.chemicalContext.size / MAX_CHEMICALS_BASE);
    const moleculeProjection = this.getMoleculeRenderProjection();
    const faceTraits = moleculeProjection.rgb.map(clamp01);
    const faceMin = Math.min(...faceTraits);
    const faceMax = Math.max(...faceTraits);
    const faceSpread = faceMax - faceMin;
    const signalIntensity = clamp01(0.46 * view.field + 0.28 * view.renderPigment + 0.16 * view.sitePolarity + 0.10 * view.exposedPolar);
    const permeability = clamp01(0.54 * view.permeability + 0.30 * view.transportAffinity + 0.16 * view.mobilePolarPool);
    const opticalDepth = (0.22 + moleculeProjection.opacity * 2.20)
      * (0.42 + chemicalSaturation * 0.86)
      * (0.82 + Math.log1p(opticalMass) * 0.20)
      * (0.82 + signalIntensity * 0.42)
      * (1.14 - permeability * 0.26);
    const displayValue = clamp01(
      0.48
      + (faceMax - 0.55) * 2.4
      + (moleculeProjection.value - 0.50) * 0.6
      + signalIntensity * 0.14
      - permeability * 0.08
    );
    const baseMetabolic = faceMax > 0.000001
      ? faceTraits.map((channel) => clamp01((channel / faceMax) * displayValue))
      : faceTraits;
    const metabolicMean = (baseMetabolic[0] + baseMetabolic[1] + baseMetabolic[2]) / 3;
    const chromaGain = 1 + signalIntensity * 0.48 + moleculeProjection.specificity * 0.18 - permeability * 0.22;
    const metabolic = baseMetabolic.map((channel) => clamp01(metabolicMean + (channel - metabolicMean) * chromaGain));
    const rawEdgeRgb = moleculeProjection.edgeRgb.map(clamp01);
    const edgeRgb = [
      clamp01(rawEdgeRgb[0] * 0.60 + faceTraits[2] * 0.40),
      clamp01(rawEdgeRgb[1] * 0.60 + faceTraits[0] * 0.40),
      clamp01(rawEdgeRgb[2] * 0.46 + faceTraits[1] * 0.54),
    ];
    const edgeMean = (edgeRgb[0] + edgeRgb[1] + edgeRgb[2]) / 3;
    const edgeChroma = edgeRgb.map((channel) => clamp01(0.5 + (channel - edgeMean) * 1.18));
    const edgeRotation = Math.floor(clamp01(
      (moleculeProjection.absorption[0] * 0.37
      + moleculeProjection.absorption[1] * 0.23
      + moleculeProjection.edgeOpacity * 0.19
      + moleculeProjection.specificity * 0.21) % 1,
    ) * 3) % 3;
    const structural = edgeRotation === 1
      ? [edgeChroma[1], edgeChroma[2], edgeChroma[0]]
      : edgeRotation === 2
        ? [edgeChroma[2], edgeChroma[0], edgeChroma[1]]
        : edgeChroma;
    const alpha = clamp01(1 - Math.exp(-opticalDepth));
    const edgeAlpha = clamp01(0.56 + moleculeProjection.edgeOpacity * 0.34 + signalIntensity * 0.08 + permeability * 0.06);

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
      },
      bloom: this.getPhaseProjection(),
    };
  }

  getMoleculePalette() {
    return this.getMoleculeRenderProjection().rgb;
  }

  getMoleculeRenderProjection() {
    const signature = this._ecologyCache?.signature || "";
    if (this._moleculeRenderProjectionCache?.signature === signature) return this._moleculeRenderProjectionCache.value;

    let totalWeight = 0;
    let absorption = [0, 0, 0];
    let edgeAbsorption = [0, 0, 0];
    let reflectance = [0, 0, 0];
    let edgeReflectance = [0, 0, 0];
    let saturation = 0;
    let value = 0;
    let opacity = 0;
    let edgeOpacity = 0;
    let specificity = 0;
    let dominantWeight = -1;
    let dominantRgb = [0.5, 0.5, 0.5];
    let dominantEdgeRgb = [0.5, 0.5, 0.5];
    let dominantValue = 0.5;
    let dominantSaturation = 0.35;
    for (const [id, item] of orderedMapEntries(this.chemicalContext, ([key, entry]) => `${structuralKeyOf(entry.chemical)}:${key}`)) {
      const amount = Number(item?.amount) || 0;
      const chemical = item?.chemical;
      if (!chemical || amount <= 0) continue;
      const projection = chemical.getRenderProjection?.() || this.getFallbackMoleculeProjection(chemical);
      const activeWeight = clamp01(0.58 + (projection.specificity || 0) * 0.28 + (projection.activity || 0) * 0.14);
      const weight = amount * activeWeight;
      if (weight > dominantWeight) {
        dominantWeight = weight;
        dominantRgb = (projection.rgb || dominantRgb).map(clamp01);
        dominantEdgeRgb = (projection.edgeRgb || projection.rgb || dominantEdgeRgb).map(clamp01);
        dominantValue = clamp01(projection.value || Math.max(...dominantRgb));
        dominantSaturation = clamp01(projection.saturation || 0);
      }
      absorption[0] += (projection.absorption?.[0] ?? (1 - (projection.rgb?.[0] ?? 0.5))) * weight;
      absorption[1] += (projection.absorption?.[1] ?? (1 - (projection.rgb?.[1] ?? 0.5))) * weight;
      absorption[2] += (projection.absorption?.[2] ?? (1 - (projection.rgb?.[2] ?? 0.5))) * weight;
      edgeAbsorption[0] += (projection.edgeAbsorption?.[0] ?? projection.absorption?.[0] ?? (1 - (projection.edgeRgb?.[0] ?? projection.rgb?.[0] ?? 0.5))) * weight;
      edgeAbsorption[1] += (projection.edgeAbsorption?.[1] ?? projection.absorption?.[1] ?? (1 - (projection.edgeRgb?.[1] ?? projection.rgb?.[1] ?? 0.5))) * weight;
      edgeAbsorption[2] += (projection.edgeAbsorption?.[2] ?? projection.absorption?.[2] ?? (1 - (projection.edgeRgb?.[2] ?? projection.rgb?.[2] ?? 0.5))) * weight;
      reflectance[0] += (projection.rgb?.[0] ?? 0.5) * weight;
      reflectance[1] += (projection.rgb?.[1] ?? 0.5) * weight;
      reflectance[2] += (projection.rgb?.[2] ?? 0.5) * weight;
      edgeReflectance[0] += (projection.edgeRgb?.[0] ?? projection.rgb?.[0] ?? 0.5) * weight;
      edgeReflectance[1] += (projection.edgeRgb?.[1] ?? projection.rgb?.[1] ?? 0.5) * weight;
      edgeReflectance[2] += (projection.edgeRgb?.[2] ?? projection.rgb?.[2] ?? 0.5) * weight;
      saturation += (projection.saturation || 0) * weight;
      value += (projection.value || 0) * weight;
      opacity += (projection.opacity || 0) * weight;
      edgeOpacity += (projection.edgeOpacity || 0) * weight;
      specificity += (projection.specificity || 0) * weight;
      totalWeight += weight;
    }

    let projection;
    if (totalWeight > 0) {
      absorption = absorption.map((channel) => clamp01(channel / totalWeight));
      edgeAbsorption = edgeAbsorption.map((channel) => clamp01(channel / totalWeight));
      reflectance = reflectance.map((channel) => clamp01(channel / totalWeight));
      edgeReflectance = edgeReflectance.map((channel) => clamp01(channel / totalWeight));
      const opticalPath = clamp01(opacity / totalWeight) * 0.90 + 1.08;
      const beerRgb = absorption.map((channel) => clamp01(Math.exp(-channel * opticalPath)));
      const beerEdgeRgb = edgeAbsorption.map((channel) => clamp01(Math.exp(-channel * (opticalPath * 0.86 + 0.18))));
      const meanRgb = beerRgb.map((channel, index) => clamp01(channel * 0.18 + reflectance[index] * 0.82));
      const meanEdgeRgb = beerEdgeRgb.map((channel, index) => clamp01(channel * 0.18 + edgeReflectance[index] * 0.82));
      const rgb = meanRgb.map((channel, index) => clamp01(channel * 0.48 + dominantRgb[index] * 0.52));
      const edgeRgb = meanEdgeRgb.map((channel, index) => clamp01(channel * 0.44 + dominantEdgeRgb[index] * 0.56));
      const rgbMax = Math.max(...rgb);
      const rgbMin = Math.min(...rgb);
      projection = {
        rgb,
        absorption,
        edgeRgb,
        edgeAbsorption,
        saturation: rgbMax > 0.000001 ? clamp01((rgbMax - rgbMin) / rgbMax) : clamp01(saturation / totalWeight),
        value: clamp01((value / totalWeight) * 0.48 + dominantValue * 0.52),
        opacity: clamp01(opacity / totalWeight),
        edgeOpacity: clamp01(edgeOpacity / totalWeight),
        specificity: clamp01((specificity / totalWeight) * 0.74 + dominantSaturation * 0.26),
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
        specificity: 0,
      };
    }

    this._moleculeRenderProjectionCache = { signature, value: projection };
    return projection;
  }

  getFallbackMoleculeProjection(chemical) {
    const traits = chemical.getTraitVector
      ? chemical.getTraitVector()
      : traitVectorFromDescriptor(chemical.getDescriptor?.() || 0n);
    const rgb = [
      clamp01(0.18 + (traits[5] || 0) * 0.52 + (traits[3] || 0) * 0.24),
      clamp01(0.18 + (traits[4] || 0) * 0.46 + (traits[12] || 0) * 0.28),
      clamp01(0.18 + (traits[1] || 0) * 0.38 + (traits[10] || 0) * 0.30),
    ];
    return {
      rgb,
      absorption: rgb.map((channel) => clamp01(1 - channel)),
      edgeRgb: rgb,
      edgeAbsorption: rgb.map((channel) => clamp01(1 - channel)),
      saturation: clamp01(0.34 + (traits[5] || 0) * 0.18 + (traits[10] || 0) * 0.18),
      value: clamp01(0.32 + (traits[3] || 0) * 0.20 + (traits[7] || 0) * 0.18),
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

    const motifKey = [
      Math.round((ecology[32] || 0) * 65535),
      Math.round((ecology[34] || 0) * 65535),
      Math.round((ecology[36] || 0) * 65535),
      Math.round((ecology[38] || 0) * 65535),
    ].join(":");
    const motifColor = structuralColor(motifKey);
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
    let rgb = mixRgb(motifColor, siteColor, 0.44);
    rgb = mixRgb(rgb, varianceColor, 0.34);
    rgb = mixRgb(rgb, structuralColor(signature), 0.38);
    const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
    rgb = rgb.map((channel) => clamp01(0.5 + (channel - mean) * 1.45));

    this._ecologyPaletteCache = { signature, value: rgb };
    return rgb;
  }

  getPhaseProjection() {
    const view = this.getChemistryView();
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
    for (const [id, item] of orderedMapEntries(this.chemicalContext, ([key, entry]) => `${structuralKeyOf(entry.chemical)}:${key}`)) {
      if (!item?.chemical || item.amount < 1) continue;
      const affinity = this.getPollenChemicalAffinity(item.chemical);
      const reserve = clamp01(item.amount / 24);
      const score = affinity * reserve;
      if (!best || score > best.score || (score === best.score && structuralKeyOf(item.chemical) < structuralKeyOf(best.item.chemical))) {
        best = { id, item, affinity, score };
      }
    }
    return best && best.score > 0 ? best : null;
  }

  getGrowthPotential() {
    const mass = this.getDescriptorByte(7) / 255;
    const energy = this.getDescriptorByte(3) / 255;
    const permeability = this.getDescriptorByte(5) / 255;
    const reactivity = this.getDescriptorByte(2) / 255;
    const stability = this.getDescriptorByte(6) / 255;
    const openRatio = this.getTopologyByte(5) / 255;
    const materiality = 1 - Math.exp(-mass * 6);
    return clamp01(materiality * 0.46 + energy * 0.16 + permeability * 0.13 + reactivity * 0.12 + stability * 0.05 + openRatio * 0.08);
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

  requestGraphChange(data) {
    if (data?.type === "applyProceduralRule") {
      const cost = this.getTopologyActionCost(data.args?.action);
      const potential = this.getGrowthPotential();
      if (potential < cost) {
        return { added: [], removed: [], gated: true, growthPotential: potential, growthCost: cost };
      }
    }
    return this.graphWriter(data);
  }

  getExpressionAddress() {
    const descriptorAddress = Array.from({ length: 8 }, (_, index) =>
      this.getDescriptorByte(index) * (index + 1)
    ).reduce((sum, value) => sum + value, 0);
    const topologyAddress = Array.from({ length: 8 }, (_, index) =>
      this.getTopologyByte(index) * (index + 9)
    ).reduce((sum, value) => sum + value, 0);
    const developmentalAddress = Math.abs(Math.floor(this.activeGeneIndex)) * 17
      + Math.max(0, this.generation) * 31;

    return descriptorAddress + topologyAddress + developmentalAddress;
  }

  selectExpressionGeneIndex() {
    const genes = this.genotype?.genes || [];
    if (genes.length === 0) return null;

    const address = this.getExpressionAddress();
    const geneIndex = Math.abs(Math.floor(address)) % genes.length;
    this.lastRegulation = {
      address,
      geneIndex,
      geneCount: genes.length,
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
      this.lastExecution = this.vm.run(gene);
      this.expressionCursor = geneIndex;
    }

    // 2. REACT: Deterministic background reactions
    const reactivity = this._tickDescriptorCache[2] / 255;
    if (reactivity > 0.1) {
      this.reactInternal();
    }

    // 3. UPDATE: Descriptor
    this.updateDescriptor();
    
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
    if (this.chemicalContext.size < 2) return;

    const sorted = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    );
    const [max1Id, max1] = sorted[0] || [];
    const [max2Id, max2] = sorted[1] || [];
    if (!max1 || !max2) return;

    const res = max1.chemical.reactWith(max2.chemical, { temperature: this.environment.temperature });
    
    if (res.bondsFormed > 0 || res.bondsBroken > 0) {
      const totalReactantAmount = max1.amount + max2.amount;
      this.chemicalContext.delete(max1Id);
      this.chemicalContext.delete(max2Id);
      
      const allProducts = [];
      res.products.forEach(p => allProducts.push(...p.splitIntoFragments()));
      allProducts.sort((a, b) => structuralKeyOf(a).localeCompare(structuralKeyOf(b)));
      
      const perProduct = totalReactantAmount / Math.max(1, allProducts.length);

      for (const prod of allProducts) {
        this.storeChemical(prod, perProduct);
      }
      this.enforceChemicalCapacity();
    }
  }

  absorbChemicals(externalChemicals, rate) {
    if (!externalChemicals) return;

    for (const [, externalItem] of orderedMapEntries(externalChemicals, ([id, item]) => `${structuralKeyOf(item.chemical)}:${id}`)) {
      this.absorbChemical(externalItem.chemical, externalItem.amount, rate, externalItem);
    }
  }

  absorbChemical(chemical, availableAmount, rate = 1.0, sourceItem = null) {
    if (!chemical || availableAmount <= 0.000001) return 0;
    const permeability = this.getDescriptorByte(5) / 255;
    if (permeability < 0.01) return 0;

    const rawAmount = availableAmount * permeability * rate;
    return this.storeChemical(chemical, rawAmount, sourceItem);
  }

  storeChemical(chemical, amount, sourceItem = null) {
    if (!chemical || !Number.isFinite(amount) || amount <= 0.000001) return 0;
    const registered = ChemicalRegistry.register(chemical);
    const amountToStore = sourceItem
      ? Math.min(amount, Math.max(0, Number(sourceItem.amount) || 0))
      : amount;
    if (amountToStore <= 0.000001) return 0;

    const existingItem = this.chemicalContext.get(registered.id);

    if (existingItem) {
      existingItem.amount += amountToStore;
      if (sourceItem) sourceItem.amount -= amountToStore;
      return amountToStore;
    }

    if (this.chemicalContext.size >= CHEMICAL_CAPACITY) {
      let minAmount = Infinity;
      let minId = null;
      let minKey = "";
      const incomingKey = structuralKeyOf(registered);
      for (const [cid, item] of this.chemicalContext.entries()) {
        const itemKey = structuralKeyOf(item.chemical);
        if (item.amount < minAmount || (item.amount === minAmount && itemKey > minKey)) {
          minAmount = item.amount;
          minId = cid;
          minKey = itemKey;
        }
      }
      if ((amountToStore > minAmount || (amountToStore === minAmount && incomingKey < minKey)) && minId) {
        this.chemicalContext.delete(minId);
      } else {
        return 0;
      }
    }

    this.chemicalContext.set(registered.id, {
      chemical: registered,
      amount: amountToStore,
    });
    if (sourceItem) sourceItem.amount -= amountToStore;
    return amountToStore;
  }

  enforceChemicalCapacity(limit = CHEMICAL_CAPACITY) {
    while (this.chemicalContext.size > limit) {
      let minAmount = Infinity;
      let minId = null;
      let minKey = "";
      for (const [id, item] of this.chemicalContext.entries()) {
        const itemKey = structuralKeyOf(item.chemical);
        if (item.amount < minAmount || (item.amount === minAmount && itemKey > minKey)) {
          minAmount = item.amount;
          minId = id;
          minKey = itemKey;
        }
      }
      if (!minId) break;
      this.chemicalContext.delete(minId);
    }
  }

  transferChemicalsToNeighbors(neighbors) {
    if (!neighbors || neighbors.length === 0) return [];
    const view = this.getChemistryView();
    const transferStrength = clamp01(0.48 * view.transportAffinity + 0.22 * view.permeability + 0.18 * view.mobilePolarPool + 0.12 * (1 - view.saturationPressure));
    if (transferStrength < 0.1) return [];

    const orderedNeighbors = [...neighbors]
      .filter(Boolean)
      .sort((a, b) => a.id - b.id);
    const weightedNeighbors = orderedNeighbors
      .map((neighbor) => {
        const neighborView = neighbor.getChemistryView();
        return {
          neighbor,
          receptivity: clamp01(0.42 * neighborView.permeability + 0.28 * neighborView.transportAffinity + 0.18 * (1 - neighborView.saturationPressure) + 0.12 * neighborView.mobilePolarPool),
        };
      })
      .filter((entry) => entry.receptivity >= 0.01);
    const receptivityTotal = weightedNeighbors.reduce((sum, entry) => sum + entry.receptivity, 0);
    if (receptivityTotal <= 0) return [];

    const transferable = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    ).slice(0, TRANSFER_CHEMICAL_LIMIT);

    const events = [];
    for (const [id, item] of transferable) {
      if (item.amount <= 0.000001) continue;

      const totalToTransfer = Math.min(item.amount, item.amount * transferStrength * 0.1);
      if (totalToTransfer <= 0.000001) continue;
      let moved = 0;
      for (const { neighbor, receptivity } of weightedNeighbors) {
        const targetAmount = totalToTransfer * (receptivity / receptivityTotal);
        if (targetAmount <= 0.000001) continue;
        const stored = neighbor.storeChemical(item.chemical, targetAmount);
        if (stored > 0.000001) {
          moved += stored;
          events.push({
            sourceCellId: this.id,
            targetCellId: neighbor.id,
            moleculeId: id,
            amount: stored,
            intensity: clamp01(stored / Math.max(1, totalToTransfer)),
          });
        }
      }
      item.amount -= Math.min(item.amount, moved);
      if (item.amount < 0.000001) this.chemicalContext.delete(id);
    }
    return events;
  }

  executeChemistryAction(action) {
    const sorted = orderedMapEntries(
      this.chemicalContext,
      ([id, item]) => `${String(999999999 - Math.round((item.amount || 0) * 1000)).padStart(12, "0")}:${structuralKeyOf(item.chemical)}:${id}`,
    );

    if ((action === "bond" || action === "react") && sorted.length >= 2) {
       this.reactInternal();
    } else if (action === "synthesize") {
       const amount = Math.max(1, Math.floor(this.getDescriptorByte(3) / 64));
       const chem = Chemical.fromDeterministicContext({
         action,
         baseChemical: sorted[0]?.[1]?.chemical,
         descriptorBytes: Array.from({ length: 8 }, (_, index) => this.getDescriptorByte(index)),
         topologyBytes: Array.from({ length: 8 }, (_, index) => this.getTopologyByte(index)),
         geneIndex: this.lastExpressionGeneIndex ?? this.activeGeneIndex,
         cellGeneration: this.generation,
         serial: this.synthesisSerial++,
         registerR: this.vm?.reg?.R || 0,
         registerX: this.vm?.reg?.X || 0,
       });
       this.storeChemical(chem, amount);
       this.enforceChemicalCapacity();
    } else if (action === "break") {
       if (sorted.length === 0) return;
       const item = sorted[0][1];
       if (item.chemical.edges.length > 0) {
         const res = item.chemical.reactWith(null, { temperature: 1000 }); // High temp to force break
         if (res.bondsBroken > 0) {
            this.chemicalContext.delete(sorted[0][0]);
            const allProducts = [];
            res.products.forEach(p => allProducts.push(...p.splitIntoFragments()));
            allProducts.sort((a, b) => structuralKeyOf(a).localeCompare(structuralKeyOf(b)));
            const share = Math.floor(item.amount / Math.max(1, allProducts.length));
            for (const prod of allProducts) {
              this.storeChemical(prod, share);
            }
            this.enforceChemicalCapacity();
         }
       }
    }
  }

  divide(newId, totalEntities = 2) {
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      this.environment,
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
        originals: new Map(
          Array.from(this.chemicalContext.entries()).map(([id, item]) => [id, {
            chemical: item.chemical,
            amount: item.amount
          }])
        )
      };
    }
    
    for (const [id, original] of this._divisionSession.originals.entries()) {
      const share = original.amount / denominator;
      if (share > 0.01) {
        const parentItem = this.chemicalContext.get(id);
        if (parentItem) {
          parentItem.amount = share * (denominator - this._divisionSession.created - 1);
        }
        daughter.storeChemical(original.chemical, share);
      }
    }
    this._divisionSession.created++;
    if (this._divisionSession.created >= denominator - 1) {
      this._divisionSession = null;
    }

    daughter.updateDescriptor();
    daughter.enforceChemicalCapacity();
    this.enforceChemicalCapacity();
    daughter.expressionCursor = this.expressionCursor;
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
    return {
      id: this.id,
      generation: this.generation,
      activeGeneIndex: this.activeGeneIndex,
      expressionCursor: this.expressionCursor,
      lastExpressionGeneIndex: this.lastExpressionGeneIndex,
      descriptor: BigInt.asUintN(64, this.descriptor).toString(16),
      metrics: { ...this.metrics },
      color: this.getColor(),
      history: [],
      chemicalContext: Array.from(this.chemicalContext.entries())
        .map(([id, item]) => this.serializeChemicalContextEntry(id, item))
    };
  }
}
