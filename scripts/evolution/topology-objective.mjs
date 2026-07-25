const DEFAULT_SEGMENTATION = {
  minimumRegionFaces: 24,
  minimumPartFaceRatio: 0.025,
  minimumPartAreaRatio: 0.015,
  maximumPartFaceRatio: 0.30,
  maximumPartAreaRatio: 0.35,
  minimumFacesPerBoundaryEdge: 2.25,
  minimumRootFaceRatio: 0.025,
  minimumRootAreaRatio: 0.03,
  maximumContourLevels: 48,
  contourWindow: 6,
  neckContourWindow: 2,
  minimumAttachmentSteps: 3,
  minimumTipPersistenceLevels: 2,
  minimumTipPersistenceRatio: 0.10,
  minimumTipFaces: 24,
  minimumTipFaceRatio: 0.015,
  minimumTipAreaRatio: 0.015,
  maximumPersistentTips: 12,
  maximumLoopEdgeVariation: 0.60,
  minimumStructuralExpansion: 1.15,
  minimumRootExpansion: 1.35,
  minimumTipBulge: 1.25,
  minimumSerialNeckProminence: 1.25,
  minimumCutConfidence: 0.30,
  maximumParts: 24,
  minimumBands: 6,
  maximumBands: 24,
  minimumBandFaces: 8,
};

const DEFAULT_MATCHING = {
  minimumTopologyFitScore: 0.58,
  defectVertexTolerance: 4,
  pathRatioTolerance: 1.25,
  weights: {
    rings: 0.05,
    keyVertices: 0.55,
    paths: 0.25,
    branches: 0.15,
  },
};

const DEFAULT_FITNESS = {
  minimumPromotionClassifiedAreaRatio: 0.10,
  minimumArchiveClassifiedAreaRatio: 0.75,
  minimumArchiveCanonicality: 0.18,
  branchingHalfScore: 2,
  minimumCutRingDiameter: 0.06,
  targetCutRingDiameter: 0.18,
  weights: {
    partSimilarity: 0.30,
    weakPartRobustness: 0.10,
    classifiedCoverage: 0.10,
    treeMapping: 0.10,
    branchingSimplicity: 0.20,
    cutRingThickness: 0.20,
  },
};

function finite(value, fallback) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function clamp(value, minimum, maximum, fallback) {
  return Math.max(minimum, Math.min(maximum, finite(value, fallback)));
}

function integer(value, minimum, maximum, fallback) {
  return Math.round(clamp(value, minimum, maximum, fallback));
}

function normalizedWeights(source, defaults) {
  let entries = Object.entries(defaults).map(([key, fallback]) => [
    key,
    Math.max(0, finite(source?.[key], fallback)),
  ]);
  let total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (total <= 0) {
    entries = Object.entries(defaults);
    total = entries.reduce((sum, [, value]) => sum + value, 0);
  }
  const divisor = total || 1;
  return Object.freeze(Object.fromEntries(entries.map(([key, value]) => [key, value / divisor])));
}

function frozenRecord(value) {
  return Object.freeze({ ...value });
}

export class TopologyEvolutionObjective {
  constructor(input = {}) {
    const segmentation = input.segmentation || {};
    const matching = input.matching || {};
    const fitness = input.fitness || {};
    const minimumPartFaceRatio = clamp(
      segmentation.minimumPartFaceRatio,
      0,
      0.25,
      DEFAULT_SEGMENTATION.minimumPartFaceRatio,
    );
    const minimumPartAreaRatio = clamp(
      segmentation.minimumPartAreaRatio,
      0,
      0.25,
      DEFAULT_SEGMENTATION.minimumPartAreaRatio,
    );
    const minimumBands = integer(
      segmentation.minimumBands,
      2,
      32,
      DEFAULT_SEGMENTATION.minimumBands,
    );
    const maximumBands = Math.max(
      minimumBands,
      integer(
        segmentation.maximumBands,
        2,
        64,
        DEFAULT_SEGMENTATION.maximumBands,
      ),
    );

    this.version = 4;
    this.segmentation = frozenRecord({
      minimumRegionFaces: integer(
        segmentation.minimumRegionFaces,
        8,
        512,
        DEFAULT_SEGMENTATION.minimumRegionFaces,
      ),
      minimumPartFaceRatio,
      minimumPartAreaRatio,
      maximumPartFaceRatio: Math.max(
        minimumPartFaceRatio,
        clamp(
          segmentation.maximumPartFaceRatio,
          0.10,
          1,
          DEFAULT_SEGMENTATION.maximumPartFaceRatio,
        ),
      ),
      maximumPartAreaRatio: Math.max(
        minimumPartAreaRatio,
        clamp(
          segmentation.maximumPartAreaRatio,
          0.10,
          1,
          DEFAULT_SEGMENTATION.maximumPartAreaRatio,
        ),
      ),
      minimumFacesPerBoundaryEdge: clamp(
        segmentation.minimumFacesPerBoundaryEdge,
        1,
        8,
        DEFAULT_SEGMENTATION.minimumFacesPerBoundaryEdge,
      ),
      minimumRootFaceRatio: clamp(
        segmentation.minimumRootFaceRatio,
        0,
        0.25,
        DEFAULT_SEGMENTATION.minimumRootFaceRatio,
      ),
      minimumRootAreaRatio: clamp(
        segmentation.minimumRootAreaRatio,
        0,
        0.25,
        DEFAULT_SEGMENTATION.minimumRootAreaRatio,
      ),
      maximumContourLevels: integer(
        segmentation.maximumContourLevels,
        12,
        128,
        DEFAULT_SEGMENTATION.maximumContourLevels,
      ),
      contourWindow: integer(
        segmentation.contourWindow,
        2,
        16,
        DEFAULT_SEGMENTATION.contourWindow,
      ),
      neckContourWindow: integer(
        segmentation.neckContourWindow,
        1,
        6,
        DEFAULT_SEGMENTATION.neckContourWindow,
      ),
      minimumAttachmentSteps: integer(
        segmentation.minimumAttachmentSteps,
        1,
        12,
        DEFAULT_SEGMENTATION.minimumAttachmentSteps,
      ),
      minimumTipPersistenceLevels: clamp(
        segmentation.minimumTipPersistenceLevels,
        0,
        24,
        DEFAULT_SEGMENTATION.minimumTipPersistenceLevels,
      ),
      minimumTipPersistenceRatio: clamp(
        segmentation.minimumTipPersistenceRatio,
        0,
        0.5,
        DEFAULT_SEGMENTATION.minimumTipPersistenceRatio,
      ),
      minimumTipFaces: integer(
        segmentation.minimumTipFaces,
        1,
        512,
        DEFAULT_SEGMENTATION.minimumTipFaces,
      ),
      minimumTipFaceRatio: clamp(
        segmentation.minimumTipFaceRatio,
        0,
        0.25,
        DEFAULT_SEGMENTATION.minimumTipFaceRatio,
      ),
      minimumTipAreaRatio: clamp(
        segmentation.minimumTipAreaRatio,
        0,
        0.25,
        DEFAULT_SEGMENTATION.minimumTipAreaRatio,
      ),
      maximumPersistentTips: integer(
        segmentation.maximumPersistentTips,
        1,
        32,
        DEFAULT_SEGMENTATION.maximumPersistentTips,
      ),
      maximumLoopEdgeVariation: clamp(
        segmentation.maximumLoopEdgeVariation,
        0.05,
        2,
        DEFAULT_SEGMENTATION.maximumLoopEdgeVariation,
      ),
      minimumStructuralExpansion: clamp(
        segmentation.minimumStructuralExpansion,
        1,
        4,
        DEFAULT_SEGMENTATION.minimumStructuralExpansion,
      ),
      minimumRootExpansion: clamp(
        segmentation.minimumRootExpansion,
        1,
        4,
        DEFAULT_SEGMENTATION.minimumRootExpansion,
      ),
      minimumTipBulge: clamp(
        segmentation.minimumTipBulge,
        1,
        4,
        DEFAULT_SEGMENTATION.minimumTipBulge,
      ),
      minimumSerialNeckProminence: clamp(
        segmentation.minimumSerialNeckProminence,
        1,
        4,
        DEFAULT_SEGMENTATION.minimumSerialNeckProminence,
      ),
      minimumCutConfidence: clamp(
        segmentation.minimumCutConfidence,
        0,
        1,
        DEFAULT_SEGMENTATION.minimumCutConfidence,
      ),
      maximumParts: integer(
        segmentation.maximumParts,
        1,
        64,
        DEFAULT_SEGMENTATION.maximumParts,
      ),
      minimumBands,
      maximumBands,
      minimumBandFaces: integer(
        segmentation.minimumBandFaces,
        1,
        128,
        DEFAULT_SEGMENTATION.minimumBandFaces,
      ),
    });
    this.matching = Object.freeze({
      minimumTopologyFitScore: clamp(
        matching.minimumTopologyFitScore,
        0,
        1,
        DEFAULT_MATCHING.minimumTopologyFitScore,
      ),
      defectVertexTolerance: clamp(
        matching.defectVertexTolerance,
        1,
        64,
        DEFAULT_MATCHING.defectVertexTolerance,
      ),
      pathRatioTolerance: clamp(
        matching.pathRatioTolerance,
        1,
        2,
        DEFAULT_MATCHING.pathRatioTolerance,
      ),
      weights: normalizedWeights(matching.weights, DEFAULT_MATCHING.weights),
    });
    const minimumCutRingDiameter = clamp(
      fitness.minimumCutRingDiameter,
      0,
      1,
      DEFAULT_FITNESS.minimumCutRingDiameter,
    );
    this.fitness = Object.freeze({
      minimumPromotionClassifiedAreaRatio: clamp(
        fitness.minimumPromotionClassifiedAreaRatio,
        0,
        1,
        DEFAULT_FITNESS.minimumPromotionClassifiedAreaRatio,
      ),
      minimumArchiveClassifiedAreaRatio: clamp(
        fitness.minimumArchiveClassifiedAreaRatio,
        0,
        1,
        DEFAULT_FITNESS.minimumArchiveClassifiedAreaRatio,
      ),
      minimumArchiveCanonicality: clamp(
        fitness.minimumArchiveCanonicality,
        0,
        1,
        DEFAULT_FITNESS.minimumArchiveCanonicality,
      ),
      branchingHalfScore: clamp(
        fitness.branchingHalfScore,
        0.25,
        32,
        DEFAULT_FITNESS.branchingHalfScore,
      ),
      minimumCutRingDiameter,
      targetCutRingDiameter: Math.max(
        minimumCutRingDiameter + 0.05,
        clamp(
          fitness.targetCutRingDiameter,
          0.01,
          1,
          DEFAULT_FITNESS.targetCutRingDiameter,
        ),
      ),
      weights: normalizedWeights(fitness.weights, DEFAULT_FITNESS.weights),
    });

    Object.freeze(this);
  }
}

export function createTopologyEvolutionObjective(input = {}) {
  return input instanceof TopologyEvolutionObjective
    ? input
    : new TopologyEvolutionObjective(input);
}

export const DEFAULT_TOPOLOGY_EVOLUTION_OBJECTIVE = createTopologyEvolutionObjective();
