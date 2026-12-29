import { clamp, clamp01, DeterministicRng } from './determinism.js';
import {
  finalizeExpressionProgram,
  generateRandomExpressionProgram,
  mutateExpressionProgram,
} from './selectionExpressions.js';

/**
 * Expandable Registry of Atomic Coordinate-Free Botanical Selection Criteria.
 *
 * New leaf criteria can be registered dynamically via `registerSelectionCriterion(id, spec)`
 * and referenced anywhere inside a nested `selectionConfig.criteriaTree` configuration.
 */
export const CRITERION_REGISTRY = new Map();

export function registerSelectionCriterion(id, {
  label = id,
  description = '',
  defaultParams = {},
  evaluate,
}) {
  if (!id || typeof evaluate !== 'function') {
    throw new Error(`Invalid selection criterion registration for "${id}"`);
  }
  const entry = Object.freeze({
    id,
    label,
    description,
    defaultParams: Object.freeze({ ...defaultParams }),
    evaluate,
  });
  CRITERION_REGISTRY.set(id, entry);
  return entry;
}

export function listRegisteredCriteria() {
  return [...CRITERION_REGISTRY.values()].map((c) => ({
    id: c.id,
    label: c.label,
    description: c.description,
    defaultParams: { ...c.defaultParams },
  }));
}

// ---------------------------------------------------------------------------
// 1. FOUNDATION CRITERIA (Macro-Tissue Scale, Curvature Turbulence & Silkiness)
// ---------------------------------------------------------------------------

registerSelectionCriterion('foundation.euclidean_anti_cabbage', {
  label: 'Anti-Cabbage Curvature & 3D Packing Gate',
  description: 'Eliminates hyperbolic cauliflower balls via Gaussian curvature turbulence E[(6-deg)^2] and scale-invariant packing.',
  defaultParams: {
    maxPacking: 1.78,
    maxBandCrowding: 1.35,
    maxLoopScale: 4.45,
    maxCurvDefect: 1.60,
    minRegularRatio: 0.72,
    sharpness: 1.55,
  },
  evaluate(f, p) {
    const over = Math.max(0, f.ballPackingDensity - p.maxPacking) * 1.15
      + Math.max(0, f.maxBandCrowding - p.maxBandCrowding) * 0.88
      + Math.max(0, f.maxLoopNorm - p.maxLoopScale) * 0.55
      + Math.max(0, f.meanSqCurvDefect - p.maxCurvDefect) * 1.05
      + Math.max(0, p.minRegularRatio - f.regularRatio) * 2.35;
    return clamp01(Math.exp(-p.sharpness * over * over));
  },
});

registerSelectionCriterion('foundation.manifold_silkiness', {
  label: 'Manifold Degree-6 Silkiness & Anti-Shred',
  description: 'Rewards smooth degree 5..7 lamina triangulations while penalizing degree-3 pimples, degree-9+ hubs, and ragged finger shredding.',
  defaultParams: {
    maxActiveBranches: 7,
    minTargetVertices: 520,
    idealVertices: 1100,
    maxCleanVertices: 12000,
  },
  evaluate(f, p) {
    const minV = f.targetMinVertices ?? p.minTargetVertices;
    const idealV = f.idealVertices ?? p.idealVertices;
    const maxV = f.maxCleanVertices ?? p.maxCleanVertices;
    const n = f.vertexCount;

    const maturityRamp = n < minV
      ? Math.pow(clamp01((n - 14) / Math.max(1, minV - 14)), 1.48)
      : n <= idealV
        ? 0.85 + 0.15 * clamp01((n - minV) / Math.max(1, idealV - minV))
        : n <= maxV
          ? 1.0
          : clamp01(1 - (n - maxV) / 2500);

    const antiShred = f.maxActiveBranches <= p.maxActiveBranches
      ? 1.0
      : clamp01(1 - (f.maxActiveBranches - p.maxActiveBranches) * 0.10);
    const silkiness = clamp01(0.54 + 0.46 * clamp01((f.regularRatio - 0.64) / 0.27));
    const antiDefect = clamp01(
      1 - f.excessDeg3Ratio * 2.8 - f.pimpleClusterRatio * 2.2 - f.hubRatio * 2.5,
    ) * antiShred * silkiness;

    return clamp01(maturityRamp * antiDefect);
  },
});

registerSelectionCriterion('foundation.macro_lamina_breadth', {
  label: 'Macro-Tissue Body & Lamina Breadth',
  description: 'Prefers lush multi-hundred-cell 2D/3D sheets, hoods, and bells over thread-thin 1D tubes.',
  defaultParams: {
    minBodyGirthScale: 0.82,
    bodyGirthSpan: 1.15,
    minPeakGirthScale: 1.50,
    peakGirthSpan: 1.65,
    minPacking: 0.28,
    packingSpan: 0.56,
  },
  evaluate(f, p) {
    const breadth = clamp01((f.meanBodyGirthNorm - p.minBodyGirthScale) / p.bodyGirthSpan) * 0.44
      + clamp01((f.peakGirthNorm - p.minPeakGirthScale) / p.peakGirthSpan) * 0.28
      + clamp01((f.ballPackingDensity - p.minPacking) / p.packingSpan) * 0.28;
    return clamp01(0.60 + 0.40 * clamp01(breadth));
  },
});

registerSelectionCriterion('topology.degree6_regularity', {
  label: 'Degree-6 Hex-Grid Regularity & Zero Outliers',
  description: 'Maximizes exact degree-6 and smooth degree-5..7 triangulations while strictly penalizing degree <= 4 spikes and degree >= 8 saddles.',
  defaultParams: {
    idealDeg6Fraction: 0.58,
    idealCurvDefect: 0.55,
  },
  evaluate(f, p) {
    const deg6Score = clamp01((f.deg6Ratio - 0.22) / Math.max(0.15, p.idealDeg6Fraction - 0.22));
    const sheet567 = Math.pow(clamp01((f.regularRatio - 0.55) / 0.42), 1.4);
    const lowOutliers = clamp01(1 - f.deg34Ratio * 5.2 - f.deg8PlusRatio * 4.8);
    const curvEnergy = clamp01(1 - Math.max(0, f.meanSqCurvDefect - p.idealCurvDefect) * 0.95);
    return clamp01((deg6Score * 0.30 + sheet567 * 0.34 + curvEnergy * 0.36) * (0.25 + 0.75 * lowOutliers));
  },
});

registerSelectionCriterion('topology.edge_valence_uniformity', {
  label: 'Smooth Valence Field & Zero Pinch Seams',
  description: 'Rewards uniform neighbor valences (low |deg(u)-deg(v)|), zero steep valence cliffs (>=3), zero adjacent spike/saddle seams, and smooth contour rings.',
  defaultParams: {
    idealMeanJump: 0.62,
  },
  evaluate(f, p) {
    const jumpScore = clamp01(1 - Math.max(0, f.meanEdgeDegJump - p.idealMeanJump) * 0.85);
    const noSteep = clamp01(1 - f.steepValenceEdgeRatio * 6.0);
    const noPinch = clamp01(1 - f.adjacentOutlierEdgeRatio * 7.5 - f.pimpleClusterRatio * 4.0);
    return clamp01((jumpScore * 0.44 + noSteep * 0.32 + f.profileSmoothness * 0.24) * noPinch);
  },
});

// ---------------------------------------------------------------------------
// 2. TERRITORIES, PROTO-ORGANS, DUAL-SURFACE BLADES & HELICAL CHIRALITY
// ---------------------------------------------------------------------------

registerSelectionCriterion('differentiation.proto_organ_coherence', {
  label: 'Contiguous Spatial Proto-Organ Areas',
  description: 'Clusters cells in 11D emergent state (epigenetic, structural mass, turgor, energy, optics) and rewards 3..10 contiguous multi-cell areas with sharp above-chance boundaries and balanced area shares.',
  defaultParams: {
    idealOrganAreas: 5,
    maxSweetOrganAreas: 10,
  },
  evaluate(f, p) {
    if ((f.distinctCellTypes ?? 1) < 2 || (f.protoOrganCount ?? 0) < 2) return 0;
    const areaCountScore = f.protoOrganCount <= p.maxSweetOrganAreas
      ? clamp01((f.protoOrganCount - 1) / Math.max(1, p.idealOrganAreas - 1))
      : clamp01(1 - (f.protoOrganCount - p.maxSweetOrganAreas) * 0.08);
    return clamp01(
      (f.protoOrganCoherence ?? 0) * 0.34
      + (f.protoOrganBalance ?? 0) * 0.28
      + (f.protoOrganCoverage ?? 0) * 0.20
      + areaCountScore * 0.18,
    );
  },
});

registerSelectionCriterion('differentiation.inter_organ_contrast', {
  label: 'Inter-Organ 11D Phenotypic Contrast',
  description: 'Rewards distinct epigenetic, biomechanical, and optical divergence across differentiated proto-organ cell types.',
  defaultParams: {
    targetContrast: 0.42,
    idealTypes: 4,
  },
  evaluate(f, p) {
    if ((f.distinctCellTypes ?? 1) < 2) return 0;
    const contrast = clamp01((f.protoOrganContrast ?? 0) / Math.max(0.1, p.targetContrast));
    const richness = clamp01(((f.distinctCellTypes ?? 1) - 1) / Math.max(1, p.idealTypes - 1));
    return clamp01(contrast * 0.65 + richness * 0.35);
  },
});

registerSelectionCriterion('territories.gene_compartmentalization', {
  label: 'Contiguous Multi-Gene Organ Territories',
  description: 'Combines effective gene-territory diversity (3..6 domains) with Ising edge-boundary sharpness.',
  defaultParams: {
    minEffectiveTerritories: 1.25,
    optimalSpan: 2.15,
    maxSweetTerritories: 6.8,
  },
  evaluate(f, p) {
    const div = f.effectiveTerritories <= p.maxSweetTerritories
      ? clamp01((f.effectiveTerritories - p.minEffectiveTerritories) / p.optimalSpan)
      : clamp01(1 - (f.effectiveTerritories - p.maxSweetTerritories) * 0.12);
    return clamp01(
      div * (0.34 + 0.66 * f.territoryAssortativity) * 0.72
      + f.geneSpatialDivergence * 0.28,
    );
  },
});

registerSelectionCriterion('territories.biomechanic_counterpoise', {
  label: 'Arch-and-Drape Biomechanic Counterpoise',
  description: 'Rewards contrasting upright phototropic/lignified structural domains paired with cascading/draping distal lamina.',
  defaultParams: {
    targetTropismSpan: 0.52,
    targetLigninSpan: 0.16,
  },
  evaluate(f, p) {
    return clamp01(
      clamp01(f.tropSpan / p.targetTropismSpan) * 0.46
      + f.archAndDrapeBonus * 0.30
      + clamp01(f.ligSpan / p.targetLigninSpan) * 0.24,
    );
  },
});

registerSelectionCriterion('blades.dual_surface_anisotropy', {
  label: 'Adaxial/Abaxial Dual-Surface Thin-Blade Ribbon',
  description: 'Rewards flattened double-sided petals/fronds with contiguous upper vs lower epigenetic/optical faces and margin ridges.',
  defaultParams: {
    targetDipoleContiguity: 0.34,
    targetFaceContrast: 0.16,
    targetMarginCrease: 0.22,
  },
  evaluate(f, p) {
    const contiguity = clamp01(f.bladeDipoleAssortativity / p.targetDipoleContiguity);
    const faceDiff = clamp01(f.bladeFaceContrast / p.targetFaceContrast);
    const marginCrease = clamp01(f.bladeMarginCreaseRatio / p.targetMarginCrease);
    const cellAniso = clamp01(f.meanCellAnisotropyDev / 0.10);
    return clamp01(
      contiguity * 0.36
      + faceDiff * 0.28
      + marginCrease * 0.22
      + cellAniso * 0.14,
    );
  },
});

registerSelectionCriterion('blades.helical_chirality', {
  label: 'Helical Torsion & Coiled Trunk Chirality',
  description: 'Rewards consistent right- or left-handed rotational phase progression of cleavage & tropism polarity along geodesic hops.',
  defaultParams: {
    idealCumulativeTwistRad: 1.85,
    minHandednessConsistency: 0.25,
  },
  evaluate(f, p) {
    const twistMag = clamp01(f.cumulativeHelicalTwist / p.idealCumulativeTwistRad);
    const handedness = clamp01((f.chiralConsistency - p.minHandednessConsistency) / (0.82 - p.minHandednessConsistency));
    const lateralBend = clamp01(f.ringLateralDipole / 0.22);
    return clamp01(twistMag * 0.40 + handedness * 0.38 + lateralBend * 0.22);
  },
});

// ---------------------------------------------------------------------------
// 3. MULTI-CHAMBER & SPATULATE MACRO-ORGAN TREE
// ---------------------------------------------------------------------------

registerSelectionCriterion('architecture.multi_chamber_rhythm', {
  label: 'Multi-Chamber Swell–Waist–Flare Rhythm',
  description: 'Detects scale-invariant serial volume chambers separated by constricted waists along the contour tree.',
  defaultParams: {
    targetNeckProminence: 2.25,
    targetChambers: 3,
    targetStalkHops: 9,
  },
  evaluate(f, p) {
    return clamp01(
      clamp01((f.serialNeckProminence - 1.06) / Math.max(0.25, p.targetNeckProminence - 1.06)) * 0.46
      + clamp01((f.chamberCount - 1) / Math.max(1, p.targetChambers - 1)) * 0.32
      + clamp01((f.basalStalkHops - 1) / Math.max(1, p.targetStalkHops - 1)) * 0.22,
    );
  },
});

registerSelectionCriterion('architecture.spatulate_hierarchy', {
  label: 'Spatulate Broad-Blade Organs & Nested Tiers',
  description: 'Scores broad-bladed organs that flare wider after their attachment petiole plus 2..3-tier hierarchical branching.',
  defaultParams: {
    maxSweetOrgans: 6,
    targetBladeFlare: 2.1,
    targetHierarchyDepth: 3,
  },
  evaluate(f, p) {
    const bladeBonus = clamp01((f.meanBladeFlare - 1.02) / Math.max(0.25, p.targetBladeFlare - 1.02));
    const tierBonus = clamp01((f.hierarchyDepth - 1) / Math.max(1, p.targetHierarchyDepth - 1));
    const multPref = f.lobeCount === 0
      ? 0.24 * clamp01((f.serialNeckProminence - 1.15) / 0.85)
      : f.lobeCount === 1
        ? 0.80 + 0.16 * bladeBonus
        : f.lobeCount <= p.maxSweetOrgans
          ? 1.0
          : clamp01(1 - (f.lobeCount - p.maxSweetOrgans) * 0.12);

    const organQ = f.lobeCount === 0
      ? multPref
      : clamp01(
        (clamp01((f.meanOrganIsoperimetric - 1.8) / 4.4) * 0.48 + bladeBonus * 0.32 + tierBonus * 0.20)
        * multPref
        * clamp01(0.42 + f.classifiedRatio * 0.85),
      );

    return clamp01(organQ * 0.68 + f.axialProportionScore * 0.18 + f.profileSmoothness * 0.14);
  },
});

// ---------------------------------------------------------------------------
// 4. GAUSSIAN FOLDING, VENATION RIBS, GEM OCELLI & CHROMATICS
// ---------------------------------------------------------------------------

registerSelectionCriterion('patterning.gaussian_folding', {
  label: '2-Ring Gaussian Dome & Saddle Folding',
  description: 'Measures spatially correlated positive-curvature cupped hoods paired with negative-curvature hyperbolic saddle flares.',
  defaultParams: {
    minRegularGate: 0.58,
  },
  evaluate(f, p) {
    return clamp01(
      (f.saddleDomeBalance * 0.44 + f.macroCurvatureRetention * 0.30 + f.curvatureFieldSmooth * 0.26)
      * clamp01((f.regularRatio - p.minRegularGate) / 0.30),
    );
  },
});

registerSelectionCriterion('patterning.vascular_venation', {
  label: '1D Geodesic Vascular Venation Ribs',
  description: 'Rewards longitudinal base-to-apex ribs with high transverse contrast across hop rings and smooth continuity along hop gradients.',
  defaultParams: {
    idealVeinFraction: 0.16,
    targetAnisotropicContrast: 2.2,
  },
  evaluate(f, p) {
    const fracScore = f.veinCellFraction <= p.idealVeinFraction * 2.2
      ? clamp01(f.veinCellFraction / p.idealVeinFraction)
      : clamp01(1 - (f.veinCellFraction - p.idealVeinFraction * 2.2) * 2.2);
    const anisoRatio = clamp01((f.veinAnisotropyRatio - 1.05) / Math.max(0.25, p.targetAnisotropicContrast - 1.05));
    const chainSpan = clamp01(f.veinLongitudinalContinuity);
    return clamp01(fracScore * 0.38 + anisoRatio * 0.36 + chainSpan * 0.26);
  },
});

registerSelectionCriterion('patterning.focal_gem_ocelli', {
  label: 'Focal Gem Nodes & Nectar-Guide Ocelli',
  description: 'Rewards 1..7 compact multi-cell high-contrast chromophore/luminescent gem islands (like ruby nodes or eyespots) without speckle static.',
  defaultParams: {
    idealGemCountMin: 1,
    idealGemCountMax: 7,
    targetGemContrast: 0.24,
  },
  evaluate(f, p) {
    if (f.gemClusterCount <= 0) {
      return clamp01(0.18 + f.distalLuminescence * 1.4);
    }
    const scaledMax = Math.max(p.idealGemCountMax, Math.round(f.vertexCount / 155));
    const countScore = f.gemClusterCount <= scaledMax
      ? clamp01(0.45 + 0.55 * (f.gemClusterCount / Math.max(1, p.idealGemCountMin + 2)))
      : clamp01(1 - (f.gemClusterCount - scaledMax) * 0.08);
    const contrastScore = clamp01(f.meanGemContrast / p.targetGemContrast);
    const antiSpeckle = clamp01(1 - f.isolatedSingleSpeckleRatio * 8.5);
    return clamp01((countScore * 0.44 + contrastScore * 0.36 + f.gemCoherence * 0.20) * antiSpeckle);
  },
});

registerSelectionCriterion('patterning.motif_symmetry', {
  label: 'Subtree Motif Homology & Whorl Balance',
  description: '8-station normalized girth-profile cosine similarity and Reeb split balance across sibling macro-organs.',
  defaultParams: {},
  evaluate(f) {
    return f.lobeCount >= 2
      ? clamp01(f.whorlSymmetry * 0.74 + f.contourBranchBalance * 0.26)
      : clamp01(f.whorlSymmetry * 0.68 + f.contourBranchBalance * 0.32);
  },
});

registerSelectionCriterion('patterning.multi_zone_chromatics', {
  label: 'Cross-Territory & 3-Zone OKLab Chromatics',
  description: 'Scores pigment contrast aligned with organ territory boundaries plus 3-zone axial OKLab color progression.',
  defaultParams: {},
  evaluate(f) {
    return clamp01(
      f.multiZoneContrast * 0.40
      + f.territoryColorCoherence * 0.32
      + f.chromaRichness * 0.28,
    );
  },
});

registerSelectionCriterion('patterning.pollinator_salience', {
  label: 'Distal Pollinator Salience & Secondary Chemistry',
  description: 'Rewards exposed distal pollen attraction paired with diverse synthesized secondary metabolites.',
  defaultParams: {},
  evaluate(f) {
    return f.pollinatorScoreRaw;
  },
});

// ---------------------------------------------------------------------------
// 5. REMODELING, APOPTOTIC SCULPTING & 4-STAGE CLIMAX METAMORPHOSIS
// ---------------------------------------------------------------------------

registerSelectionCriterion('remodeling.apoptotic_and_t1_sculpting', {
  label: 'Apoptotic Cleft Carving & T1 Shear Remodeling',
  description: 'Rewards controlled apoptotic vertex collapse (clefts/fenestrations) and T1 edge-flip convergent extension while keeping smooth sheets.',
  defaultParams: {
    idealCollapseRatio: 0.035,
    maxCollapseRatio: 0.18,
    idealT1FlipRatio: 0.14,
  },
  evaluate(f, p) {
    const colR = f.apoptoticCollapseRatio;
    const collapseScore = colR <= 0
      ? clamp01(f.meanApoptosisReadyRatio * 2.2) * 0.35
      : colR <= p.idealCollapseRatio * 2.4
        ? clamp01(0.35 + 0.65 * (colR / p.idealCollapseRatio))
        : clamp01(1 - (colR - p.idealCollapseRatio * 2.4) / Math.max(0.05, p.maxCollapseRatio));

    const t1Score = clamp01(f.t1EdgeFlipRatio / p.idealT1FlipRatio);
    return clamp01((collapseScore * 0.52 + t1Score * 0.48) * clamp01((f.regularRatio - 0.62) / 0.26));
  },
});

registerSelectionCriterion('ontogeny.vitality_and_metabolism', {
  label: 'Cellular Vitality & Metabolic Richness',
  description: 'Ensures sustainable turgor, photosynthetic energy balance, and multi-gene enzymatic synthesis.',
  defaultParams: {},
  evaluate(f) {
    return f.ontogenyVitalityRaw;
  },
});

registerSelectionCriterion('ontogeny.multi_stage_metamorphosis', {
  label: '4-Stage Ontogenetic Metamorphosis',
  description: 'Rewards emergent chamber multiplication, deeper branching tiers, and late-onset chromophore bloom across juvenile-to-climax checkpoints.',
  defaultParams: {
    targetArchGain: 0.22,
    targetLateMoleculeGain: 8,
  },
  evaluate(f, p) {
    if (!f.ontogenyTrace) {
      // Single-snapshot fallback when evaluating an already-grown flower live on stage
      return clamp01(
        clamp01((f.chamberCount - 1) / 2) * 0.35
        + clamp01((f.hierarchyDepth - 1) / 2) * 0.35
        + clamp01(f.synthesizedMolecules / 24) * 0.30,
      );
    }
    const tr = f.ontogenyTrace;
    const archGain = clamp01(tr.archDelta / p.targetArchGain);
    const tierGain = clamp01((tr.tierGain + tr.chamberGain * 0.8) / 2.0);
    const chemBloom = clamp01(tr.moleculeGain / p.targetLateMoleculeGain);
    const chromaBloom = clamp01(tr.chromaGain / 0.14);
    return clamp01(archGain * 0.34 + tierGain * 0.30 + chemBloom * 0.22 + chromaBloom * 0.14);
  },
});

registerSelectionCriterion('ontogeny.climax_self_arrest', {
  label: 'Determinate Climax Stabilization (Self-Arrest)',
  description: 'Rewards genomes whose meristems naturally decelerate into a stable mature climax form before hitting the hard vertex ceiling.',
  defaultParams: {
    minClimaxVertices: 1150,
    idealDecelerationRatio: 0.42,
  },
  evaluate(f, p) {
    if (!f.ontogenyTrace) {
      const capMargin = f.hypergraphMaxVertices > 0
        ? clamp01((f.hypergraphMaxVertices - f.vertexCount) / Math.max(80, f.hypergraphMaxVertices * 0.08))
        : 1.0;
      return clamp01(0.45 + 0.55 * capMargin * clamp01(f.avgEnergy * 1.4));
    }
    const tr = f.ontogenyTrace;
    if (f.vertexCount < p.minClimaxVertices * 0.55) return 0.15;
    const notCapped = tr.hitHardVertexCap ? 0.38 : 1.0;
    // lateRateRatio = lateGrowthRate / earlyMidGrowthRate: < 0.65 indicates natural meristem deceleration!
    const decel = tr.lateRateRatio <= p.idealDecelerationRatio
      ? 1.0
      : clamp01(1 - (tr.lateRateRatio - p.idealDecelerationRatio) / 0.85);
    const sizeReady = clamp01((f.vertexCount - p.minClimaxVertices * 0.55) / (p.minClimaxVertices * 0.55));
    return clamp01((0.28 + 0.72 * decel) * notCapped * sizeReady);
  },
});

// ---------------------------------------------------------------------------
// Recursive Expandable Nested Criteria Tree Evaluator
// ---------------------------------------------------------------------------

/**
 * Evaluates an arbitrary-depth nested selection criteria tree against extracted
 * coordinate-free specimen features.
 *
 * Supported composite `mode` operators:
 * - `'gated-product'`: multiplies enabled `role: 'gate'` children (`score ** gatePower`)
 *   against the weighted mean of enabled `role: 'objective'` children (or multiplies all
 *   children if all are gates).
 * - `'weighted-mean'`: normalized weighted average of enabled children.
 * - `'geometric-mean'`: weighted geometric mean of enabled children.
 * - `'harmonic-mean'`: weighted harmonic mean of enabled children.
 * - `'max'`: maximum over enabled children.
 */
export function evaluateCriteriaTree(node, features) {
  if (!node || node.enabled === false) {
    return {
      id: node?.id || 'disabled',
      label: node?.label || 'Disabled',
      role: node?.role || 'objective',
      enabled: false,
      weight: Number(node?.weight ?? 1),
      score: node?.role === 'gate' ? 1 : 0,
      isGroup: Array.isArray(node?.children),
      children: [],
    };
  }

  // Leaf criterion node
  if (!Array.isArray(node.children)) {
    const criterionId = node.criterion || node.id;
    const reg = CRITERION_REGISTRY.get(criterionId);
    let raw = 0;
    if (typeof node.evaluate === 'function') {
      raw = node.evaluate(features, node.params || {});
    } else if (reg) {
      const mergedParams = node.params ? { ...reg.defaultParams, ...node.params } : reg.defaultParams;
      raw = reg.evaluate(features, mergedParams);
    }
    const score = clamp01(Number.isFinite(raw) ? raw : 0);
    return {
      id: node.id || criterionId,
      criterion: criterionId,
      label: node.label || reg?.label || criterionId,
      description: node.description || reg?.description || '',
      role: node.role || 'objective',
      enabled: true,
      weight: Number(node.weight ?? 1),
      gatePower: Number(node.gatePower ?? 1),
      score: Number(score.toFixed(4)),
      isGroup: false,
    };
  }

  // Composite nested group node
  const evaluatedChildren = node.children.map((ch) => evaluateCriteriaTree(ch, features));
  const active = evaluatedChildren.filter((ch) => ch.enabled && ch.weight > 0);
  const mode = node.mode || 'weighted-mean';

  let groupScore = 0;
  if (active.length === 0) {
    groupScore = node.role === 'gate' ? 1 : 0;
  } else if (mode === 'gated-product') {
    const gates = active.filter((ch) => ch.role === 'gate');
    const objectives = active.filter((ch) => ch.role !== 'gate');

    let gateFactor = 1.0;
    for (const g of gates) {
      const pwr = Number.isFinite(g.gatePower) && g.gatePower > 0 ? g.gatePower : 1.0;
      const floor = Number(node.minGateFloor ?? 0);
      gateFactor *= Math.pow(Math.max(floor, clamp01(g.score)), pwr);
    }

    if (objectives.length === 0) {
      // Pure gate conjunction group
      if (gates.length === 0) {
        gateFactor = 1.0;
        for (const ch of active) gateFactor *= Math.pow(clamp01(ch.score), ch.weight);
      }
      groupScore = clamp01(gateFactor);
    } else {
      let wSum = 0;
      let valSum = 0;
      for (const obj of objectives) {
        wSum += obj.weight;
        valSum += obj.weight * obj.score;
      }
      const objMean = wSum > 0 ? valSum / wSum : 0;
      groupScore = clamp01(gateFactor * objMean);
    }
  } else if (mode === 'geometric-mean') {
    let wSum = 0;
    let logSum = 0;
    for (const ch of active) {
      wSum += ch.weight;
      logSum += ch.weight * Math.log(Math.max(1e-4, ch.score));
    }
    groupScore = wSum > 0 ? clamp01(Math.exp(logSum / wSum)) : 0;
  } else if (mode === 'harmonic-mean') {
    let wSum = 0;
    let invSum = 0;
    for (const ch of active) {
      wSum += ch.weight;
      invSum += ch.weight / Math.max(1e-3, ch.score);
    }
    groupScore = wSum > 0 && invSum > 0 ? clamp01(wSum / invSum) : 0;
  } else if (mode === 'max') {
    for (const ch of active) {
      if (ch.score > groupScore) groupScore = ch.score;
    }
  } else {
    // Default: 'weighted-mean'
    let wSum = 0;
    let valSum = 0;
    for (const ch of active) {
      wSum += ch.weight;
      valSum += ch.weight * ch.score;
    }
    groupScore = wSum > 0 ? clamp01(valSum / wSum) : 0;
  }

  return {
    id: node.id || 'group',
    label: node.label || 'Criteria Group',
    description: node.description || '',
    mode,
    role: node.role || 'objective',
    enabled: true,
    weight: Number(node.weight ?? 1),
    gatePower: Number(node.gatePower ?? 1),
    score: Number(groupScore.toFixed(4)),
    isGroup: true,
    children: evaluatedChildren,
  };
}

export function indexEvaluatedTreeById(treeNode, map = new Map()) {
  if (!treeNode) return map;
  if (treeNode.id) map.set(treeNode.id, treeNode);
  if (treeNode.criterion) map.set(treeNode.criterion, treeNode);
  if (Array.isArray(treeNode.children)) {
    for (const ch of treeNode.children) indexEvaluatedTreeById(ch, map);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Declarative Nested Selection Configurations & Presets
// ---------------------------------------------------------------------------

export function createBaseNestedCriteriaTree() {
  return {
    id: 'root_botanical_beauty',
    label: 'Nested Botanical Selection Landscape',
    mode: 'gated-product',
    enabled: true,
    weight: 1.0,
    children: [
      {
        id: 'group_foundation_gate',
        label: '1. Macro-Tissue Foundation Gate',
        description: 'Gating layer: requires smooth degree-6 macro-tissue sheets and zero hyperbolic cabbage turbulence.',
        role: 'gate',
        gatePower: 1.0,
        mode: 'gated-product',
        enabled: true,
        weight: 1.0,
        children: [
          {
            id: 'gate_anti_cabbage',
            criterion: 'foundation.euclidean_anti_cabbage',
            role: 'gate',
            gatePower: 1.0,
            enabled: true,
            weight: 1.0,
          },
          {
            id: 'gate_silkiness',
            criterion: 'foundation.manifold_silkiness',
            role: 'gate',
            gatePower: 1.0,
            enabled: true,
            weight: 1.0,
          },
          {
            id: 'gate_lamina_breadth',
            criterion: 'foundation.macro_lamina_breadth',
            role: 'gate',
            gatePower: 0.85,
            enabled: true,
            weight: 1.0,
          },
          {
            id: 'gate_vitality',
            criterion: 'ontogeny.vitality_and_metabolism',
            role: 'gate',
            gatePower: 0.38,
            enabled: true,
            weight: 1.0,
          },
        ],
      },
      {
        id: 'group_territories_and_blades',
        label: '2. Territories, Thin Blades & Helical Coiling',
        description: 'Anatomical gene compartments, adaxial/abaxial flat ribbons, and chiral trunk torsion.',
        role: 'objective',
        mode: 'weighted-mean',
        enabled: true,
        weight: 0.28,
        children: [
          {
            id: 'sub_anatomical_territories',
            label: 'Proto-Organ Areas & Anatomical Domains',
            mode: 'weighted-mean',
            enabled: true,
            weight: 0.58,
            children: [
              {
                id: 'crit_proto_organ_areas',
                criterion: 'differentiation.proto_organ_coherence',
                enabled: true,
                weight: 0.34,
              },
              {
                id: 'crit_inter_organ_contrast',
                criterion: 'differentiation.inter_organ_contrast',
                enabled: true,
                weight: 0.22,
              },
              {
                id: 'crit_gene_territories',
                criterion: 'territories.gene_compartmentalization',
                enabled: true,
                weight: 0.24,
              },
              {
                id: 'crit_biomechanic_counterpoise',
                criterion: 'territories.biomechanic_counterpoise',
                enabled: true,
                weight: 0.20,
              },
            ],
          },
          {
            id: 'sub_blades_and_chirality',
            label: 'Dual-Surface Blades & Helical Torsion',
            mode: 'weighted-mean',
            enabled: true,
            weight: 0.42,
            children: [
              {
                id: 'crit_dual_surface_blade',
                criterion: 'blades.dual_surface_anisotropy',
                enabled: true,
                weight: 0.55,
              },
              {
                id: 'crit_helical_chirality',
                criterion: 'blades.helical_chirality',
                enabled: true,
                weight: 0.45,
              },
            ],
          },
        ],
      },
      {
        id: 'group_chamber_organ_tree',
        label: '3. Multi-Chamber & Spatulate Organ Tree',
        description: 'Scale-invariant serial volume chambers, spatulate petal flare, and nested 3-tier branching.',
        role: 'objective',
        mode: 'weighted-mean',
        enabled: true,
        weight: 0.24,
        children: [
          {
            id: 'crit_chamber_rhythm',
            criterion: 'architecture.multi_chamber_rhythm',
            enabled: true,
            weight: 0.44,
          },
          {
            id: 'crit_spatulate_hierarchy',
            criterion: 'architecture.spatulate_hierarchy',
            enabled: true,
            weight: 0.56,
          },
        ],
      },
      {
        id: 'group_folding_venation_gems',
        label: '4. Folding, Venation Ribs & Gem Ocelli',
        description: 'Gaussian dome/saddle folding, longitudinal vascular veins, ruby/gold focal gem nodes, and motif homology.',
        role: 'objective',
        mode: 'weighted-mean',
        enabled: true,
        weight: 0.28,
        children: [
          {
            id: 'sub_surface_geometry',
            label: 'Gaussian Folding & Motif Homology',
            mode: 'weighted-mean',
            enabled: true,
            weight: 0.44,
            children: [
              {
                id: 'crit_gaussian_folding',
                criterion: 'patterning.gaussian_folding',
                enabled: true,
                weight: 0.56,
              },
              {
                id: 'crit_motif_symmetry',
                criterion: 'patterning.motif_symmetry',
                enabled: true,
                weight: 0.44,
              },
            ],
          },
          {
            id: 'sub_venation_gems_chroma',
            label: 'Venation Ribs, Gem Nodes & Chromatics',
            mode: 'weighted-mean',
            enabled: true,
            weight: 0.56,
            children: [
              {
                id: 'crit_vascular_venation',
                criterion: 'patterning.vascular_venation',
                enabled: true,
                weight: 0.30,
              },
              {
                id: 'crit_focal_gem_ocelli',
                criterion: 'patterning.focal_gem_ocelli',
                enabled: true,
                weight: 0.28,
              },
              {
                id: 'crit_multi_zone_chroma',
                criterion: 'patterning.multi_zone_chromatics',
                enabled: true,
                weight: 0.28,
              },
              {
                id: 'crit_pollinator_salience',
                criterion: 'patterning.pollinator_salience',
                enabled: true,
                weight: 0.14,
              },
            ],
          },
        ],
      },
      {
        id: 'group_ontogeny_and_sculpting',
        label: '5. Climax Metamorphosis & Apoptotic Sculpting',
        description: '4-stage developmental metamorphosis, determinate climax self-arrest, and apoptotic/T1 carving.',
        role: 'objective',
        mode: 'weighted-mean',
        enabled: true,
        weight: 0.20,
        children: [
          {
            id: 'crit_phase_metamorphosis',
            criterion: 'ontogeny.multi_stage_metamorphosis',
            enabled: true,
            weight: 0.42,
          },
          {
            id: 'crit_climax_self_arrest',
            criterion: 'ontogeny.climax_self_arrest',
            enabled: true,
            weight: 0.30,
          },
          {
            id: 'crit_apoptotic_t1_sculpting',
            criterion: 'remodeling.apoptotic_and_t1_sculpting',
            enabled: true,
            weight: 0.28,
          },
        ],
      },
    ],
  };
}

export function cloneSelectionConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

function mutateNodeWeights(tree, overridesById) {
  if (!tree) return tree;
  const patch = overridesById[tree.id] || (tree.criterion ? overridesById[tree.criterion] : null);
  if (patch) {
    if (typeof patch.weight === 'number') tree.weight = patch.weight;
    if (typeof patch.enabled === 'boolean') tree.enabled = patch.enabled;
    if (typeof patch.gatePower === 'number') tree.gatePower = patch.gatePower;
    if (patch.params) tree.params = { ...(tree.params || {}), ...patch.params };
  }
  if (Array.isArray(tree.children)) {
    for (const ch of tree.children) mutateNodeWeights(ch, overridesById);
  }
  return tree;
}

export function buildPresetSelectionConfig(presetId = 'balanced-climax-masterpiece') {
  const base = {
    id: presetId,
    version: 'ed-select-v5',
    title: 'Balanced 2000-Cell Climax Masterpiece',
    description: 'Full 5-pillar nested selection across 4 ontogenetic stages up to ~2,000 cells.',
    ontogeny: {
      checkpoints: [120, 270, 420, 560],
      maxVertices: 2150,
      terraceLight: 0.9,
      terraceMoisture: 0.9,
      maxRewritesPerTick: 3,
      physicsStepsPerGrow: 0,
      physicsSubstepAboveVertices: 520,
      physicsSubstepInterval: 4,
      earlyReject: {
        minVertices: 82,
        maxPacking: 2.28,
        maxCurvDefect: 1.88,
        minRegularRatio: 0.71,
        minEuclideanGate: 0.12,
      },
    },
    mapElites: {
      habitThresholds: {
        voluminousPackingMin: 0.88,
        spireReachMin: 0.80,
        corollaMinOrgans: 3,
      },
    },
    criteriaTree: createBaseNestedCriteriaTree(),
  };

  if (presetId === 'coiled-bonsai-gem') {
    base.title = 'Coiled Serpentine Bonsai & Gem Nodes';
    base.description = 'Emphasizes helical trunk torsion, arch-and-drape cascade, 3-tier canopy chambers, and ruby/gold focal gem ocelli.';
    mutateNodeWeights(base.criteriaTree, {
      group_territories_and_blades: { weight: 0.34 },
      crit_helical_chirality: { weight: 0.65 },
      crit_biomechanic_counterpoise: { weight: 0.52 },
      crit_focal_gem_ocelli: { weight: 0.42 },
      crit_chamber_rhythm: { weight: 0.55 },
    });
  } else if (presetId === 'orchid-venation-ribbon') {
    base.title = 'Veined Dual-Surface Orchid & Ruffled Hoods';
    base.description = 'Emphasizes flat adaxial/abaxial blades, spatulate petal flare, longitudinal vascular veins, and Gaussian saddle folding.';
    mutateNodeWeights(base.criteriaTree, {
      crit_dual_surface_blade: { weight: 0.72 },
      crit_spatulate_hierarchy: { weight: 0.68 },
      crit_vascular_venation: { weight: 0.44 },
      crit_gaussian_folding: { weight: 0.66 },
    });
  } else if (presetId === 'fenestrated-apoptotic-crown') {
    base.title = 'Apoptotically Sculpted & Self-Arresting Crown';
    base.description = 'Emphasizes late-stage apoptotic cleft carving, T1 convergent-extension ribbons, whorl motif homology, and determinate self-arrest.';
    mutateNodeWeights(base.criteriaTree, {
      group_ontogeny_and_sculpting: { weight: 0.34 },
      crit_apoptotic_t1_sculpting: { weight: 0.48 },
      crit_climax_self_arrest: { weight: 0.34 },
      crit_motif_symmetry: { weight: 0.62 },
    });
  } else if (presetId === 'clean-regular-topology') {
    base.title = 'Clean & Regular Mesh Topology';
    base.description = 'Strict degree-6 hex-grid regularity, zero valence cliffs or pinch seams, smooth curvature energy, and crisp botanical chambers.';
    mutateNodeWeights(base.criteriaTree, {
      gate_anti_cabbage: {
        params: {
          maxPacking: 1.42,
          maxBandCrowding: 1.22,
          maxLoopScale: 3.95,
          maxCurvDefect: 1.05,
          minRegularRatio: 0.82,
          sharpness: 1.85,
        },
      },
      gate_silkiness: {
        params: {
          maxActiveBranches: 5,
        },
      },
      group_territories_and_blades: { weight: 0.14 },
      group_chamber_organ_tree: { weight: 0.22 },
      group_folding_venation_gems: { weight: 0.12 },
      group_ontogeny_and_sculpting: { weight: 0.08 },
    });
    // Insert dedicated high-weight Clean Mesh Topology branch right after Foundation Gate
    base.criteriaTree.children.splice(1, 0, {
      id: 'group_clean_topology',
      label: '2. Clean & Regular Mesh Topology',
      description: 'Drives near-hexagonal degree-6 regularity, minimal Gaussian curvature turbulence, and zero valence pinch seams.',
      role: 'objective',
      mode: 'weighted-mean',
      enabled: true,
      weight: 0.44,
      children: [
        {
          id: 'crit_deg6_regularity',
          criterion: 'topology.degree6_regularity',
          enabled: true,
          weight: 0.56,
        },
        {
          id: 'crit_valence_uniformity',
          criterion: 'topology.edge_valence_uniformity',
          enabled: true,
          weight: 0.44,
        },
      ],
    });
  } else if (presetId === 'compositional-open-discovery') {
    base.title = 'Compositional Field-Operator AST (Open Discovery)';
    base.description = 'Open-ended compositional field-operator expression tree across 8 observable families with survival-only juvenile gate.';
    base.ontogeny.earlyReject = {
      ...base.ontogeny.earlyReject,
      mode: 'survival-only',
      minVertices: 28,
    };
    base.expressionProgram = generateRandomExpressionProgram(20261229, {
      strategy: 'random-ast',
      allowExtrinsic: true,
    });
  } else if (presetId === 'ungated-diagnostic-reference') {
    base.title = 'Ungated Multi-Domain Diagnostic Reference';
    base.description = 'Continuous ungated weighted-mean diagnostic profile across topology, proto-organ differentiation, branching, optics, and ontogeny (never zeroes exploratory morphologies).';
    base.ontogeny.earlyReject = {
      ...base.ontogeny.earlyReject,
      mode: 'survival-only',
      minVertices: 28,
    };
    base.criteriaTree.mode = 'weighted-mean';
    function stripGates(node) {
      if (!node) return;
      if (node.role === 'gate') node.role = 'objective';
      if (node.mode === 'gated-product') node.mode = 'weighted-mean';
      delete node.gatePower;
      if (Array.isArray(node.children)) {
        for (const ch of node.children) stripGates(ch);
      }
    }
    stripGates(base.criteriaTree);
    mutateNodeWeights(base.criteriaTree, {
      group_foundation_gate: { weight: 0.18 },
      group_territories_and_blades: { weight: 0.26 },
      group_chamber_organ_tree: { weight: 0.22 },
      group_folding_venation_gems: { weight: 0.20 },
      group_ontogeny_and_sculpting: { weight: 0.14 },
    });
  }

  return base;
}

export const DEFAULT_SELECTION_CONFIG = buildPresetSelectionConfig('balanced-climax-masterpiece');

export const SELECTION_PRESET_IDS = Object.freeze([
  'balanced-climax-masterpiece',
  'clean-regular-topology',
  'coiled-bonsai-gem',
  'orchid-venation-ribbon',
  'fenestrated-apoptotic-crown',
  'compositional-open-discovery',
  'ungated-diagnostic-reference',
]);

export function randomizeSelectionConfig(baseConfig = null, seed = Date.now()) {
  const rng = new DeterministicRng(`rand-select-cfg:${seed}`);
  const cfg = cloneSelectionConfig(normalizeSelectionConfig(baseConfig || DEFAULT_SELECTION_CONFIG));

  if (baseConfig?.id === 'compositional-open-discovery' || baseConfig?.expressionProgram) {
    const intSeed = rng.int(1, 0x7fffffff);
    const prog = baseConfig?.expressionProgram && rng.chance(0.42)
      ? mutateExpressionProgram(baseConfig.expressionProgram, intSeed, { strategy: 'mutated-ast', allowExtrinsic: true })
      : generateRandomExpressionProgram(intSeed, { strategy: 'random-ast', allowExtrinsic: true });
    cfg.id = 'compositional-open-discovery';
    cfg.title = `Compositional AST #${String(Math.abs(seed) % 10000).padStart(4, '0')}`;
    cfg.description = prog.summary;
    cfg.ontogeny.earlyReject = {
      ...cfg.ontogeny.earlyReject,
      mode: 'survival-only',
      minVertices: 28,
    };
    cfg.expressionProgram = prog;
    return cfg;
  }

  cfg.id = 'randomized';
  cfg.title = `Randomized Mix #${String(Math.abs(seed) % 10000).padStart(4, '0')}`;
  cfg.description = 'Randomized nested criteria weights, sub-group modes, and enabled leaves with foundation gate preserved.';
  delete cfg.expressionProgram;

  const objectiveModes = ['weighted-mean', 'weighted-mean', 'weighted-mean', 'geometric-mean', 'harmonic-mean'];

  function walk(node, depth) {
    if (!node) return;
    const isGate = node.role === 'gate' || node.id === 'group_foundation_gate';
    if (!isGate && depth >= 1) {
      node.weight = Number(rng.range(0.08, 1.0).toFixed(2));
      if (!Array.isArray(node.children)) {
        node.enabled = rng.chance(0.84);
      } else {
        node.enabled = rng.chance(0.92);
        node.mode = rng.pick(objectiveModes);
      }
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) walk(ch, depth + 1);
      // Guarantee at least one non-gate child remains enabled in every active group
      const nonGates = node.children.filter((c) => c.role !== 'gate');
      if (nonGates.length > 0 && !nonGates.some((c) => c.enabled !== false)) {
        rng.pick(nonGates).enabled = true;
      }
    }
  }

  walk(cfg.criteriaTree, 0);
  return cfg;
}

export function normalizeSelectionConfig(input) {
  if (!input) return DEFAULT_SELECTION_CONFIG;
  if (typeof input === 'string') {
    return SELECTION_PRESET_IDS.includes(input)
      ? buildPresetSelectionConfig(input)
      : DEFAULT_SELECTION_CONFIG;
  }
  const base = buildPresetSelectionConfig(input.id && SELECTION_PRESET_IDS.includes(input.id) ? input.id : 'balanced-climax-masterpiece');
  return {
    ...base,
    ...input,
    ontogeny: {
      ...base.ontogeny,
      ...(input.ontogeny || {}),
      earlyReject: {
        ...base.ontogeny.earlyReject,
        ...(input.expressionProgram ? { mode: 'survival-only', minVertices: 28 } : {}),
        ...(input.ontogeny?.earlyReject || {}),
      },
    },
    mapElites: {
      ...base.mapElites,
      ...(input.mapElites || {}),
      habitThresholds: {
        ...base.mapElites.habitThresholds,
        ...(input.mapElites?.habitThresholds || {}),
      },
    },
    criteriaTree: input.criteriaTree || base.criteriaTree,
    ...(input.expressionProgram ? { expressionProgram: finalizeExpressionProgram(input.expressionProgram) } : {}),
  };
}
