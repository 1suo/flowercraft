import { clamp, clamp01, DeterministicRng } from './determinism.js';

function createRng(seed) {
  const drng = new DeterministicRng(`comp-expr:${seed >>> 0}`);
  return () => drng.next();
}
import { OBSERVABLE_FIELD_SPECS, OBSERVABLE_FIELD_NAMES } from './observableFields.js';
import {
  evalScalarOperator,
  formatScalarOperator,
  astNeedsExtrinsicGeometry,
  collectReferencedFields,
} from './fieldOperators.js';

const FIELD_FAMILIES = Object.freeze(
  Array.from(new Set(Object.values(OBSERVABLE_FIELD_SPECS).map((s) => s.family))),
);

const FIELDS_BY_FAMILY = Object.freeze(
  FIELD_FAMILIES.reduce((acc, fam) => {
    acc[fam] = OBSERVABLE_FIELD_NAMES.filter((n) => OBSERVABLE_FIELD_SPECS[n].family === fam);
    return acc;
  }, {}),
);

const DYNAMIC_TEMPORAL_FIELDS = Object.freeze([
  'structuralMass',
  'lignification',
  'turgor',
  'oklabL',
  'oklabChroma',
  'luminescence',
  'epigenetic0',
  'epigenetic1',
  'polarPump',
  'energy',
  'novelChemLoad',
  'valenceDefect',
]);

const CONDITION_FIELDS = Object.freeze([
  'geodesicHeight',
  'distToTip',
  'branchOrder',
  'cellAgeNorm',
  'structuralMass',
  'turgor',
  'oklabChroma',
  'epigenetic0',
  'valenceDefect',
  'meanCurvature',
]);

function fieldStats(arr) {
  const n = arr?.length || 0;
  if (n === 0) return { mean: 0, std: 0, max: 0 };
  let sum = 0;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = arr[i];
    sum += v;
    if (v > max) max = v;
  }
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - mean;
    sq += d * d;
  }
  return { mean, std: Math.sqrt(sq / n), max: Number.isFinite(max) ? max : 0 };
}

function countDistinctNonZeroGroups(groupArr, minSize = 4) {
  const counts = new Map();
  for (let i = 0; i < groupArr.length; i++) {
    const g = groupArr[i];
    if (g < 0) continue;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  let valid = 0;
  for (const c of counts.values()) {
    if (c >= minSize) valid++;
  }
  return valid;
}

/**
 * Extracts a 16-dimensional normalized phenotypic signature vector in [0, 1]^16
 * spanning intrinsic/extrinsic geometry, topology, tissue differentiation,
 * material biomechanics, OKLab optics, luminescence, regulation, and metabolism.
 */
export function extractPhenotypeSignatureVector(ctx) {
  const f = ctx.fields;
  const V = Math.max(1, ctx.V);
  const absDef = fieldStats(f.absValenceDefect);
  const signedDef = fieldStats(f.valenceDefect);
  const fold = fieldStats(f.absDihedralFold);
  const brOrd = fieldStats(f.branchOrder);
  const neck = fieldStats(f.neckPinch);
  const mass = fieldStats(f.structuralMass);
  const chroma = fieldStats(f.oklabChroma);
  const light = fieldStats(f.oklabL);
  const lum = fieldStats(f.luminescence);
  const epi0 = fieldStats(f.epigenetic0);
  const chem = fieldStats(f.novelChemLoad);

  const branchGroups = countDistinctNonZeroGroups(ctx.partitions.branch, Math.max(4, Math.floor(V * 0.015)));
  const tissueGroups = countDistinctNonZeroGroups(ctx.partitions.tissue, Math.max(4, Math.floor(V * 0.02)));
  const foldProxy = fold.mean > 1e-5 ? fold.mean * 1.4 : absDef.mean * 0.55;

  return [
    Number(clamp01(Math.log2(Math.max(4, V)) / 12).toFixed(4)),
    Number(clamp01(ctx.maxHop / Math.max(8, 2.4 * Math.sqrt(V))).toFixed(4)),
    Number(clamp01(absDef.mean / 1.1).toFixed(4)),
    Number(clamp01(signedDef.std / 1.25).toFixed(4)),
    Number(clamp01(foldProxy).toFixed(4)),
    Number(clamp01(brOrd.max / 5).toFixed(4)),
    Number(clamp01(neck.mean / 1.6).toFixed(4)),
    Number(clamp01((branchGroups - 1) / 7).toFixed(4)),
    Number(clamp01((tissueGroups - 1) / 5).toFixed(4)),
    Number(clamp01(mass.mean * 1.25).toFixed(4)),
    Number(clamp01(mass.std * 3.2).toFixed(4)),
    Number(clamp01(chroma.mean * 2.8).toFixed(4)),
    Number(clamp01(light.std * 3.6).toFixed(4)),
    Number(clamp01(lum.mean * 2.2).toFixed(4)),
    Number(clamp01(epi0.std * 2.2).toFixed(4)),
    Number(clamp01(chem.mean * 1.35).toFixed(4)),
  ];
}

export function signatureDistance(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0) return 0;
  const len = Math.min(vecA.length, vecB.length);
  let sq = 0;
  for (let i = 0; i < len; i++) {
    const d = (Number(vecA[i]) || 0) - (Number(vecB[i]) || 0);
    sq += d * d;
  }
  return Math.sqrt(sq / len);
}

/**
 * Layer D k-NN Novelty score in [0, 1] relative to an archive of 16D phenotype signatures.
 */
export function computeArchiveNovelty(sigVec, archiveSignatures = [], k = 5) {
  if (!Array.isArray(archiveSignatures) || archiveSignatures.length === 0) return 0.5;
  const dists = [];
  let skippedExactSelf = false;
  for (let i = 0; i < archiveSignatures.length; i++) {
    const other = archiveSignatures[i];
    if (!Array.isArray(other)) continue;
    const d = signatureDistance(sigVec, other);
    if (!skippedExactSelf && d < 1e-5 && archiveSignatures.length > 1) {
      skippedExactSelf = true;
      continue;
    }
    dists.push(d);
  }
  if (dists.length === 0) return 0.5;
  dists.sort((a, b) => a - b);
  const count = Math.min(k, dists.length);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += dists[i];
  const meanDist = sum / count;
  return clamp01(1 - Math.exp(-meanDist / 0.13));
}

/**
 * Layer D Kernel-Density Underrepresented-Region bonus in [0, 1].
 * Rewards phenotypes in sparse regions of the archive morphospace.
 */
export function computeUnderrepresentedBonus(sigVec, archiveSignatures = [], bandwidth = 0.11) {
  if (!Array.isArray(archiveSignatures) || archiveSignatures.length === 0) return 0.5;
  const denom = 2 * bandwidth * bandwidth;
  let kSum = 0;
  let count = 0;
  let skippedExactSelf = false;
  for (let i = 0; i < archiveSignatures.length; i++) {
    const other = archiveSignatures[i];
    if (!Array.isArray(other)) continue;
    const d = signatureDistance(sigVec, other);
    if (!skippedExactSelf && d < 1e-5 && archiveSignatures.length > 1) {
      skippedExactSelf = true;
      continue;
    }
    kSum += Math.exp(-(d * d) / denom);
    count++;
  }
  if (count === 0) return 0.5;
  const density = kSum / count;
  return clamp01(1 - density);
}

function evalIntervalScore(val, low, high, margin = 0.12) {
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  if (val >= lo && val <= hi) return 1;
  const dist = val < lo ? lo - val : val - hi;
  const w = Math.max(0.04, margin);
  return Math.exp(-(dist * dist) / (w * w));
}

/**
 * Layer D — Maps a scalar measurement onto [0, 1] via a configurable preference function.
 */
export function applyPreferenceResponse(rawVal, pref = { mode: 'maximize' }) {
  if (!Number.isFinite(rawVal)) return 0;
  const mode = pref?.mode || 'maximize';
  switch (mode) {
    case 'maximize': {
      const floor = pref.floor ?? 0.0;
      const ceiling = pref.ceiling ?? 0.72;
      return clamp01((rawVal - floor) / Math.max(0.06, ceiling - floor));
    }
    case 'minimize': {
      const floor = pref.floor ?? 0.04;
      const ceiling = pref.ceiling ?? 0.75;
      return clamp01(1 - (rawVal - floor) / Math.max(0.06, ceiling - floor));
    }
    case 'target': {
      const target = pref.target ?? 0.35;
      const sigma = Math.max(0.04, pref.sigma ?? 0.16);
      return clamp01(Math.exp(-Math.pow((rawVal - target) / sigma, 2)));
    }
    case 'interval':
      return clamp01(evalIntervalScore(rawVal, pref.low ?? 0.2, pref.high ?? 0.65, pref.margin ?? 0.12));
    case 'avoid':
      return clamp01(1 - evalIntervalScore(rawVal, pref.low ?? -0.1, pref.high ?? 0.1, pref.margin ?? 0.10));
    case 'identity01':
    default:
      return clamp01(rawVal);
  }
}

export function formatPreferenceSpec(pref) {
  if (!pref) return 'max';
  const fmt = (n) => Number(n ?? 0).toFixed(2);
  switch (pref.mode) {
    case 'maximize':
      return `max[${fmt(pref.floor ?? 0)}..${fmt(pref.ceiling ?? 0.72)}]`;
    case 'minimize':
      return `min[${fmt(pref.floor ?? 0.04)}..${fmt(pref.ceiling ?? 0.75)}]`;
    case 'target':
      return `target(${fmt(pref.target)}±${fmt(pref.sigma ?? 0.16)})`;
    case 'interval':
      return `in[${fmt(pref.low)}..${fmt(pref.high)}]`;
    case 'avoid':
      return `avoid[${fmt(pref.low)}..${fmt(pref.high)}]`;
    default:
      return pref.mode || 'id';
  }
}

export function formatExpressionClause(clause) {
  if (!clause) return '?';
  return `${formatPreferenceSpec(clause.preference)}: ${formatScalarOperator(clause.operator)}`;
}

export function summarizeExpressionProgram(program) {
  if (!program || !Array.isArray(program.clauses)) return 'ast(empty)';
  const tag = program.strategy || 'ast';
  const shortClauses = program.clauses.slice(0, 2).map((c) => {
    const op = c.operator || {};
    if (op.kind === 'correlation') {
      const fA = [...collectReferencedFields(op.exprA)][0] || 'A';
      const fB = [...collectReferencedFields(op.exprB)][0] || 'B';
      return `${fA}×${fB}`;
    }
    const f = [...collectReferencedFields(op)][0] || op.kind;
    if (op.kind === 'reduce' && op.per && op.per !== 'global') return `${op.per}(${f})`;
    return `${op.kind}(${f})`;
  });
  return `${tag}[${shortClauses.join(' + ')}${program.clauses.length > 2 ? ` +${program.clauses.length - 2}` : ''}]`;
}

/**
 * Recomputes `noveltyScore`, `diversityScore`, and total blended `score` for a
 * previously evaluated expression result against an updated archive of 16D
 * phenotype signatures without re-running mesh field operators.
 */
export function rescoreExpressionEvaluation(program, exprEval, archiveSignatures = []) {
  if (!exprEval || !Array.isArray(exprEval.signatureVector)) return exprEval;
  const signatureVector = exprEval.signatureVector;
  const objectiveScore = Number(exprEval.objectiveScore) || 0;
  const survivalFactor = Number(exprEval.survivalFactor ?? 1);

  const noveltyWeight = clamp(Number(program?.noveltyWeight) || 0, 0, 0.85);
  const diversityWeight = clamp(Number(program?.diversityWeight) || 0, 0, 0.85);
  const noveltyScore = (noveltyWeight > 0 || archiveSignatures.length > 0)
    ? computeArchiveNovelty(signatureVector, archiveSignatures)
    : 0;
  const diversityScore = (diversityWeight > 0 || archiveSignatures.length > 0)
    ? computeUnderrepresentedBonus(signatureVector, archiveSignatures)
    : 0;

  // Gate novelty/diversity softly by minimum objective satisfaction so zero-objective
  // gravel failures cannot win purely on extreme 16D outlier distance.
  const novEligibility = clamp01(objectiveScore / 0.18);
  const objWeight = Math.max(0.12, 1 - noveltyWeight - diversityWeight);
  const totalWeight = objWeight + noveltyWeight + diversityWeight;
  const blended = (
    objWeight * objectiveScore
    + novEligibility * (noveltyWeight * noveltyScore + diversityWeight * diversityScore)
  ) / totalWeight;

  // Apply once after the complete blend, including when novelty is refreshed.
  const weight = clamp01(Number(program?.organizationWeight) || 0);
  const organization = exprEval.organizationScore ?? 1;
  const organizationFactor = 1 - weight * (1 - organization);
  const score = Number((clamp01(blended) * survivalFactor * organizationFactor).toFixed(4));
  return {
    ...exprEval,
    organizationFactor,
    score,
    objectiveScore: Number(objectiveScore.toFixed(4)),
    noveltyScore: Number(noveltyScore.toFixed(4)),
    diversityScore: Number(diversityScore.toFixed(4)),
    survivalFactor: Number(survivalFactor.toFixed(4)),
  };
}

/**
 * Evaluates a Compositional Selection Expression Program on an extracted field context.
 */
export function evaluateExpressionProgram(program, fieldCtx, {
  archiveSignatures = [],
} = {}) {
  const signatureVector = extractPhenotypeSignatureVector(fieldCtx);
  const minV = program?.minSurvivalVertices ?? 28;
  const survivalFactor = fieldCtx.V >= minV ? 1 : clamp01(fieldCtx.V / Math.max(1, minV));

  const clauses = Array.isArray(program?.clauses) ? program.clauses : [];
  const memo = new Map();
  const clauseResults = [];
  let weightSum = 0;
  let arithSum = 0;
  let logSum = 0;

  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const weight = Math.max(0.05, Number(clause.weight) || 1);
    const rawRes = evalScalarOperator(clause.operator, fieldCtx, memo);
    const clauseScore = rawRes.valid ? applyPreferenceResponse(rawRes.value, clause.preference) : 0;

    weightSum += weight;
    arithSum += weight * clauseScore;
    logSum += weight * Math.log(Math.max(0.015, clauseScore));

    clauseResults.push({
      id: clause.id || `c${i + 1}`,
      weight: Number(weight.toFixed(3)),
      valid: rawRes.valid,
      rawValue: Number((rawRes.value || 0).toFixed(4)),
      score: Number(clauseScore.toFixed(4)),
      formula: clause.formula || formatExpressionClause(clause),
    });
  }

  let objectiveScore = 0;
  if (weightSum > 0) {
    const arith = arithSum / weightSum;
    const geom = Math.exp(logSum / weightSum);
    // Conjunctive multi-trait blend: candidates must satisfy all clauses simultaneously
    // rather than maxing two easy clauses while scoring 0 on their structural clause,
    // while retaining smooth arithmetic gradient for early evolutionary climb.
    objectiveScore = clamp01(0.42 * arith + 0.58 * geom);
  }

  const { shellOpenness, surfaceSeparation } = fieldCtx;
  const organizationScore = shellOpenness == null || surfaceSeparation == null
    ? null : 0.65 * shellOpenness + 0.35 * surfaceSeparation;
  return rescoreExpressionEvaluation(program, {
    shellOpenness, surfaceSeparation, organizationScore,
    score: 0,
    objectiveScore,
    noveltyScore: 0,
    diversityScore: 0,
    survivalFactor,
    clauseResults,
    signatureVector,
  }, archiveSignatures);
}

// ---------------------------------------------------------------------------
// Typed Non-Degenerate Compositional AST Generator, Mutator & Recombinator
// ---------------------------------------------------------------------------

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function randRange(rng, lo, hi, decimals = 2) {
  return Number((lo + rng() * (hi - lo)).toFixed(decimals));
}

function randomScaleSpec(rng, { minHops = 1, maxHops = 7, minDiam = 0.05, maxDiam = 0.32 } = {}) {
  if (rng() < 0.52) {
    return {
      unit: 'diameter',
      value: randRange(rng, minDiam, maxDiam, 2),
    };
  }
  return {
    unit: 'hops',
    value: Math.round(minHops + rng() * (maxHops - minHops)),
  };
}

function pickFieldFromFamily(rng, family, allowExtrinsic = true) {
  const fam = (!allowExtrinsic && family === 'extrinsic') ? 'intrinsic' : family;
  const pool = FIELDS_BY_FAMILY[fam] || OBSERVABLE_FIELD_NAMES;
  return pick(rng, pool);
}

function generateRandomFieldExpr(rng, {
  depth = 0,
  maxDepth = 2,
  family = null,
  allowExtrinsic = true,
  allowTemporal = true,
} = {}) {
  const chosenFamily = family || pick(
    rng,
    allowExtrinsic ? FIELD_FAMILIES : FIELD_FAMILIES.filter((f) => f !== 'extrinsic'),
  );
  const fieldName = pickFieldFromFamily(rng, chosenFamily, allowExtrinsic);

  let baseNode;
  if (allowTemporal && depth === 0 && DYNAMIC_TEMPORAL_FIELDS.includes(fieldName) && rng() < 0.14) {
    baseNode = { op: 'temporal_delta', name: fieldName };
  } else {
    baseNode = { op: 'field', name: fieldName };
  }

  if (depth >= maxDepth || rng() < 0.36) {
    return baseNode;
  }

  const roll = rng();
  if (roll < 0.22) {
    return { op: 'diffuse', expr: baseNode, scale: randomScaleSpec(rng, { minHops: 1, maxHops: 6 }) };
  }
  if (roll < 0.44) {
    return { op: 'highpass', expr: baseNode, scale: randomScaleSpec(rng, { minHops: 1, maxHops: 5, minDiam: 0.04, maxDiam: 0.22 }) };
  }
  if (roll < 0.58) {
    const small = rng() < 0.5 ? { unit: 'hops', value: 1 + Math.floor(rng() * 2) } : { unit: 'diameter', value: randRange(rng, 0.04, 0.10) };
    const large = small.unit === 'hops'
      ? { unit: 'hops', value: small.value + 2 + Math.floor(rng() * 5) }
      : { unit: 'diameter', value: randRange(rng, 0.18, 0.38) };
    return { op: 'bandpass', expr: baseNode, smallScale: small, largeScale: large };
  }
  if (roll < 0.73) {
    return { op: 'gradient', expr: baseNode };
  }
  if (roll < 0.85) {
    return { op: 'anisotropy', expr: baseNode };
  }
  if (
    ['valenceDefect', 'meanCurvature', 'shellExpansion', 'oklabA', 'oklabB', 'epigenetic0', 'epigenetic1', 'epigenetic2', 'polarPump', 'anisotropy'].includes(fieldName)
    || baseNode.op === 'temporal_delta'
  ) {
    return { op: pick(rng, ['positive', 'negative', 'abs']), expr: baseNode };
  }
  return { op: 'gradient', expr: baseNode };
}

const SPARSE_FOCAL_FIELDS = Object.freeze([
  'mitoticReadiness',
  'luminescence',
  'surfaceExport',
  'novelChemLoad',
  'neckPinch',
]);

const CONTINUOUS_MULTIMODAL_FIELDS = Object.freeze([
  'epigenetic0',
  'epigenetic1',
  'epigenetic2',
  'oklabL',
  'oklabA',
  'oklabB',
  'oklabChroma',
  'structuralMass',
  'lignification',
  'turgor',
  'energy',
  'geodesicHeight',
  'distToTip',
  'shellExpansion',
  'valenceDefect',
  'meanCurvature',
  'normalUp',
]);

const MACRO_COORDINATE_FIELDS = Object.freeze([
  'geodesicHeight',
  'distToTip',
  'branchOrder',
  'normalUp',
]);

function generateRandomWhereSpec(rng, allowExtrinsic = true) {
  const pool = allowExtrinsic
    ? CONDITION_FIELDS
    : CONDITION_FIELDS.filter((f) => !OBSERVABLE_FIELD_SPECS[f]?.extrinsic);
  const fieldName = pick(rng, pool);
  const cmpRoll = rng();
  // Keep regional masks statistically well-powered (35%–65% of vertices) so conditional
  // correlations and reductions never collapse on tiny noisy <=Q20 slivers.
  if (cmpRoll < 0.44) {
    return {
      expr: { op: 'field', name: fieldName },
      cmp: 'gt_q',
      q: randRange(rng, 0.45, 0.68),
    };
  }
  if (cmpRoll < 0.84) {
    return {
      expr: { op: 'field', name: fieldName },
      cmp: 'lt_q',
      q: randRange(rng, 0.32, 0.55),
    };
  }
  return {
    expr: { op: 'field', name: fieldName },
    cmp: 'between_q',
    qLow: 0.22,
    qHigh: 0.78,
  };
}

function estimateExprScaleBounds(expr) {
  if (!expr || typeof expr !== 'object') return { signed: false, scale: 0.65 };
  const op = expr.op;
  if (op === 'gradient' || op === 'highpass' || op === 'bandpass' || op === 'temporal_delta') {
    const inner = estimateExprScaleBounds(expr.expr || { op: 'field', name: expr.name });
    return {
      signed: op === 'highpass' || op === 'bandpass' || op === 'temporal_delta',
      scale: Math.max(0.10, inner.scale * 0.34),
    };
  }
  if (op === 'abs' || op === 'positive' || op === 'negative') {
    const inner = estimateExprScaleBounds(expr.expr);
    return { signed: false, scale: inner.scale };
  }
  if (op === 'diffuse' || op === 'anisotropy') {
    if (op === 'anisotropy') return { signed: true, scale: 0.45 };
    return estimateExprScaleBounds(expr.expr);
  }
  const name = expr.name || '';
  if (name === 'ringCrowding' || name === 'branchOrder') return { signed: false, scale: 2.4 };
  if (name === 'absValenceDefect' || name === 'absDihedralFold') return { signed: false, scale: 1.35 };
  if (name === 'valenceDefect' || name === 'angleDefect' || name === 'meanCurvature' || name === 'shellExpansion') {
    return { signed: true, scale: 1.15 };
  }
  if (name === 'oklabA' || name === 'oklabB') return { signed: true, scale: 0.22 };
  if (name === 'oklabChroma') return { signed: false, scale: 0.26 };
  if (['epigenetic0', 'epigenetic1', 'epigenetic2', 'polarPump', 'anisotropy', 'normalUp'].includes(name)) {
    return { signed: true, scale: 0.72 };
  }
  if (SPARSE_FOCAL_FIELDS.includes(name)) return { signed: false, scale: 0.32 };
  return { signed: false, scale: 0.72 };
}

function generatePreferenceForOperator(rng, operator) {
  const kind = operator.kind;
  if (kind === 'correlation') {
    const roll = rng();
    if (roll < 0.54) {
      return { mode: 'maximize', floor: randRange(rng, 0.02, 0.14), ceiling: randRange(rng, 0.42, 0.72) };
    }
    if (roll < 0.80) {
      // Achievable anti-correlation range (r ~ -0.50 .. -0.28 scores near 1.0)
      return { mode: 'minimize', floor: randRange(rng, -0.52, -0.28), ceiling: randRange(rng, 0.02, 0.18) };
    }
    if (roll < 0.90) {
      return { mode: 'avoid', low: -0.14, high: 0.14, margin: 0.12 };
    }
    return { mode: 'target', target: randRange(rng, 0.28, 0.58), sigma: randRange(rng, 0.14, 0.22) };
  }

  if (kind === 'spectral' || kind === 'domains' || kind === 'persistence' || kind === 'distribution_match') {
    const roll = rng();
    if (roll < 0.48) {
      return { mode: 'maximize', floor: randRange(rng, 0.06, 0.18), ceiling: randRange(rng, 0.48, 0.80) };
    }
    if (roll < 0.80) {
      return { mode: 'target', target: randRange(rng, 0.26, 0.66), sigma: randRange(rng, 0.13, 0.22) };
    }
    return {
      mode: 'interval',
      low: randRange(rng, 0.20, 0.36),
      high: randRange(rng, 0.52, 0.80),
      margin: 0.12,
    };
  }

  // `reduce` operator: scale thresholds to the physical domain of the inner expression
  const stat = operator.stat || 'mean';
  const { signed, scale } = estimateExprScaleBounds(operator.expr);
  const s = Math.max(0.08, scale);

  if (operator.per && operator.per !== 'global') {
    const hi = Number((s * randRange(rng, 0.28, 0.65)).toFixed(2));
    const lo = Number((s * 0.04).toFixed(2));
    return rng() < 0.62
      ? { mode: 'maximize', floor: lo, ceiling: Math.max(lo + 0.06, hi) }
      : { mode: 'target', target: Number((s * randRange(rng, 0.18, 0.45)).toFixed(2)), sigma: Number(Math.max(0.06, s * 0.18).toFixed(2)) };
  }
  if (stat === 'skew') {
    return rng() < 0.5
      ? { mode: 'maximize', floor: 0.0, ceiling: randRange(rng, 0.8, 1.8) }
      : { mode: 'target', target: randRange(rng, -0.5, 0.8), sigma: 0.42 };
  }
  if (stat === 'std' || stat === 'iqr' || stat === 'abs_mean') {
    const roll = rng();
    const lo = Number((s * 0.05).toFixed(2));
    const hi = Number(Math.max(lo + 0.06, s * randRange(rng, 0.32, 0.72)).toFixed(2));
    if (roll < 0.46) return { mode: 'maximize', floor: lo, ceiling: hi };
    if (roll < 0.76) {
      return {
        mode: 'target',
        target: Number((s * randRange(rng, 0.18, 0.48)).toFixed(2)),
        sigma: Number(Math.max(0.05, s * 0.18).toFixed(2)),
      };
    }
    return { mode: 'minimize', floor: lo, ceiling: hi };
  }

  // `mean` / `top_decile`
  const roll = rng();
  if (signed) {
    if (roll < 0.42) {
      return { mode: 'maximize', floor: Number((-0.1 * s).toFixed(2)), ceiling: Number((0.65 * s).toFixed(2)) };
    }
    return {
      mode: 'target',
      target: Number((randRange(rng, -0.35, 0.45) * s).toFixed(2)),
      sigma: Number(Math.max(0.06, 0.25 * s).toFixed(2)),
    };
  }
  const lo = Number((s * 0.06).toFixed(2));
  const hi = Number(Math.max(lo + 0.08, s * randRange(rng, 0.48, 0.88)).toFixed(2));
  if (roll < 0.44) return { mode: 'maximize', floor: lo, ceiling: hi };
  if (roll < 0.76) {
    return {
      mode: 'target',
      target: Number((s * randRange(rng, 0.26, 0.68)).toFixed(2)),
      sigma: Number(Math.max(0.05, s * 0.20).toFixed(2)),
    };
  }
  return {
    mode: 'interval',
    low: Number((s * randRange(rng, 0.18, 0.36)).toFixed(2)),
    high: Number(Math.max(s * 0.45, s * randRange(rng, 0.54, 0.82)).toFixed(2)),
    margin: Number(Math.max(0.05, s * 0.15).toFixed(2)),
  };
}

/**
 * Generates scale-matched, biologically interpretable cross-family trait couplings
 * instead of uncoupled double-transformed noise (`r ~ 0`).
 */
function buildCoherentCorrelationOperator(rng, allowExtrinsic = true) {
  const availFams = allowExtrinsic ? FIELD_FAMILIES : FIELD_FAMILIES.filter((f) => f !== 'extrinsic');
  const modeRoll = rng();

  // Mode 1 (38%): Macro Co-Localization — smooth(A, s) × smooth(B, s) at a shared spatial scale
  if (modeRoll < 0.38) {
    let famA = pick(rng, availFams);
    let otherFams = availFams.filter((f) => f !== famA);
    // Avoid trivial developmental-age vs intrinsic-height tautology
    if (famA === 'developmental') otherFams = otherFams.filter((f) => f !== 'intrinsic' && f !== 'metabolic');
    if (famA === 'intrinsic') otherFams = otherFams.filter((f) => f !== 'developmental');
    const famB = pick(rng, otherFams);
    const fA = pickFieldFromFamily(rng, famA, allowExtrinsic);
    const fB = pickFieldFromFamily(rng, famB, allowExtrinsic);
    const sharedScale = rng() < 0.55
      ? { unit: 'hops', value: 2 + Math.floor(rng() * 3) }
      : { unit: 'diameter', value: randRange(rng, 0.08, 0.18) };
    const useSmooth = rng() < 0.72;
    return {
      kind: 'correlation',
      exprA: useSmooth ? { op: 'diffuse', expr: { op: 'field', name: fA }, scale: sharedScale } : { op: 'field', name: fA },
      exprB: useSmooth ? { op: 'diffuse', expr: { op: 'field', name: fB }, scale: sharedScale } : { op: 'field', name: fB },
      ...(rng() < 0.22 ? { where: generateRandomWhereSpec(rng, allowExtrinsic) } : {}),
    };
  }

  // Mode 2 (24%): Boundary Alignment — grad(smooth(A, 2h)) × grad(smooth(B, 2h))
  if (modeRoll < 0.62) {
    const denseFams = availFams.filter((f) => f !== 'developmental');
    const famA = pick(rng, denseFams);
    const famB = pick(rng, denseFams.filter((f) => f !== famA));
    const pickNonSparse = (fam) => {
      const candidates = (FIELDS_BY_FAMILY[fam] || []).filter((n) => !SPARSE_FOCAL_FIELDS.includes(n));
      return candidates.length ? pick(rng, candidates) : pickFieldFromFamily(rng, fam, allowExtrinsic);
    };
    const fA = pickNonSparse(famA);
    const fB = pickNonSparse(famB);
    const s2 = { unit: 'hops', value: 2 };
    return {
      kind: 'correlation',
      exprA: { op: 'gradient', expr: { op: 'diffuse', expr: { op: 'field', name: fA }, scale: s2 } },
      exprB: { op: 'gradient', expr: { op: 'diffuse', expr: { op: 'field', name: fB }, scale: s2 } },
    };
  }

  // Mode 3 (22%): Regional Ornamentation — local roughness/texture × macro position
  if (modeRoll < 0.84) {
    const texFams = ['intrinsic', ...(allowExtrinsic ? ['extrinsic'] : []), 'material', 'optical'];
    const famA = pick(rng, texFams);
    const fA = pickFieldFromFamily(rng, famA, allowExtrinsic);
    const coordPool = allowExtrinsic
      ? MACRO_COORDINATE_FIELDS
      : MACRO_COORDINATE_FIELDS.filter((n) => !OBSERVABLE_FIELD_SPECS[n]?.extrinsic);
    const coordField = pick(rng, coordPool);
    return {
      kind: 'correlation',
      exprA: {
        op: 'abs',
        expr: { op: 'highpass', expr: { op: 'field', name: fA }, scale: { unit: 'hops', value: 2 } },
      },
      exprB: { op: 'field', name: coordField },
    };
  }

  // Mode 4 (16%): Developmental Remodeling Coupling — Δt(A) × macro geometry/position B
  const dynField = pick(rng, DYNAMIC_TEMPORAL_FIELDS);
  const dynFam = OBSERVABLE_FIELD_SPECS[dynField]?.family;
  const partnerFams = availFams.filter((f) => f !== dynFam && f !== 'developmental');
  const fB = pickFieldFromFamily(rng, pick(rng, partnerFams), allowExtrinsic);
  return {
    kind: 'correlation',
    exprA: { op: 'temporal_delta', name: dynField },
    exprB: { op: 'diffuse', expr: { op: 'field', name: fB }, scale: { unit: 'hops', value: 2 } },
  };
}

export function generateRandomClause(rng, {
  index = 0,
  allowExtrinsic = true,
  forcedKind = null,
} = {}) {
  const kinds = ['correlation', 'correlation', 'reduce', 'reduce', 'spectral', 'domains', 'persistence', 'distribution_match'];
  const kind = forcedKind || pick(rng, kinds);
  let operator;

  if (kind === 'correlation') {
    operator = buildCoherentCorrelationOperator(rng, allowExtrinsic);
  } else if (kind === 'reduce') {
    const useRegional = rng() < 0.46;
    const expr = generateRandomFieldExpr(rng, { maxDepth: 1, allowExtrinsic });
    if (useRegional) {
      operator = {
        kind: 'reduce',
        stat: pick(rng, ['mean', 'std', 'top_decile']),
        per: pick(rng, ['branch', 'band', 'tissue']),
        groupAgg: pick(rng, ['std', 'range']),
        expr,
      };
    } else {
      const isZeroMeanHighpass = expr.op === 'highpass' || expr.op === 'bandpass';
      const statPool = isZeroMeanHighpass
        ? ['abs_mean', 'std', 'iqr']
        : ['mean', 'std', 'iqr', 'skew', 'top_decile'];
      operator = {
        kind: 'reduce',
        stat: pick(rng, statPool),
        per: 'global',
        expr,
        ...(rng() < 0.45 ? { where: generateRandomWhereSpec(rng, allowExtrinsic) } : {}),
      };
    }
  } else if (kind === 'spectral') {
    const mode = pick(rng, ['band_concentration', 'mid_band_energy', 'high_freq_ratio', 'spectral_entropy']);
    operator = {
      kind: 'spectral',
      mode,
      ...(mode === 'band_concentration' ? { targetBand: 2 + Math.floor(rng() * 6) } : {}),
      expr: generateRandomFieldExpr(rng, { maxDepth: 1, allowExtrinsic }),
    };
  } else if (kind === 'domains') {
    const domFam = pick(rng, ['optical', 'regulatory', 'material', 'metabolic', allowExtrinsic ? 'extrinsic' : 'intrinsic']);
    operator = {
      kind: 'domains',
      metric: pick(rng, ['area_balance', 'compactness', 'count_norm']),
      q: randRange(rng, 0.20, 0.42),
      expr: generateRandomFieldExpr(rng, { maxDepth: 1, family: domFam, allowExtrinsic }),
    };
  } else if (kind === 'persistence') {
    operator = {
      kind: 'persistence',
      metric: pick(rng, ['prominent_peaks', 'persistence_entropy']),
      expr: generateRandomFieldExpr(rng, { maxDepth: 1, allowExtrinsic }),
    };
  } else {
    const shape = pick(rng, ['bimodal', 'heavy_tail', 'uniform']);
    let fieldPool;
    if (shape === 'heavy_tail') {
      fieldPool = ['luminescence', 'oklabChroma', 'novelChemLoad', 'surfaceExport', ...(allowExtrinsic ? ['absDihedralFold'] : ['absValenceDefect'])];
    } else {
      fieldPool = allowExtrinsic
        ? CONTINUOUS_MULTIMODAL_FIELDS
        : CONTINUOUS_MULTIMODAL_FIELDS.filter((n) => !OBSERVABLE_FIELD_SPECS[n]?.extrinsic);
    }
    operator = {
      kind: 'distribution_match',
      shape,
      expr: { op: 'field', name: pick(rng, fieldPool) },
    };
  }

  const preference = generatePreferenceForOperator(rng, operator);
  const clause = {
    id: `c${index + 1}`,
    weight: randRange(rng, 0.65, 1.45),
    operator,
    preference,
  };
  clause.formula = formatExpressionClause(clause);
  return clause;
}

export function finalizeExpressionProgram(program) {
  const clauses = (program.clauses || []).map((c, idx) => {
    const next = {
      ...c,
      id: c.id || `c${idx + 1}`,
      weight: Number(clamp(Number(c.weight) || 1, 0.1, 3.0).toFixed(2)),
    };
    next.formula = formatExpressionClause(next);
    return next;
  });
  const organizationWeight = clamp01(Number(program.organizationWeight) || 0);
  const needsExtrinsic = organizationWeight > 0 || astNeedsExtrinsicGeometry(clauses);
  const out = {
    version: 1,
    id: program.id || `ast_${Date.now().toString(36)}`,
    strategy: program.strategy || 'random-ast',
    lineageDepth: program.lineageDepth || 0,
    parentProgramIds: program.parentProgramIds || [],
    noveltyWeight: Number(clamp(Number(program.noveltyWeight) || 0, 0, 0.85).toFixed(2)),
    diversityWeight: Number(clamp(Number(program.diversityWeight) || 0, 0, 0.85).toFixed(2)),
    minSurvivalVertices: program.minSurvivalVertices ?? 28,
    organizationWeight,
    needsExtrinsic,
    clauses,
  };
  out.summary = summarizeExpressionProgram(out);
  return out;
}

/**
 * Generates 1 variable spatial-structure clause drawn across 7 opposing morphological
 * regimes (slender branching, broad smooth lamina, lush dense rosette, smooth-base/ornate-tip,
 * periodic Chebyshev wavelength, multi-peak persistence, or compact contiguous domains)
 * so workers exert genuinely diverse spatial pressures while organizing tissue above 1-cell noise.
 */
function generateVariableSpatialRegimeClauses(rng, allowExtrinsic = true) {
  const regime = Math.floor(rng() * 7);
  const curvField = (allowExtrinsic && rng() < 0.7) ? 'meanCurvature' : 'valenceDefect';
  const foldField = (allowExtrinsic && rng() < 0.7) ? 'absDihedralFold' : 'absValenceDefect';

  if (regime === 0) {
    // Open slender branching / arborized form
    return [{
      id: 'c1',
      weight: randRange(rng, 0.95, 1.30),
      operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'ringCrowding' } },
      preference: { mode: 'interval', low: 0.25, high: randRange(rng, 1.15, 1.65), margin: 0.35 },
    }];
  }
  if (regime === 1) {
    // Smooth low-noise lamina sheet (abs_mean of highpass roughness)
    return [{
      id: 'c1',
      weight: randRange(rng, 0.95, 1.30),
      operator: {
        kind: 'reduce',
        stat: 'abs_mean',
        per: 'global',
        expr: { op: 'highpass', expr: { op: 'field', name: 'valenceDefect' }, scale: { unit: 'hops', value: 2 } },
      },
      preference: { mode: 'minimize', floor: 0.18, ceiling: randRange(rng, 0.95, 1.45) },
    }];
  }
  if (regime === 2) {
    // Smooth basal stem + textured/ornate distal crown
    const qSplit = randRange(rng, 0.58, 0.78);
    return [{
      id: 'c1',
      weight: randRange(rng, 0.95, 1.30),
      operator: {
        kind: 'reduce',
        stat: 'abs_mean',
        per: 'global',
        expr: { op: 'highpass', expr: { op: 'field', name: foldField }, scale: { unit: 'hops', value: 2 } },
        where: { expr: { op: 'field', name: 'geodesicHeight' }, cmp: 'gt_q', q: qSplit },
      },
      preference: { mode: 'maximize', floor: 0.04, ceiling: randRange(rng, 0.42, 0.78) },
    }];
  }
  if (regime === 3) {
    // Periodic surface scales / ribs at a specific Chebyshev wavelength band
    return [{
      id: 'c1',
      weight: randRange(rng, 0.95, 1.25),
      operator: {
        kind: 'spectral',
        mode: 'band_concentration',
        targetBand: 2 + Math.floor(rng() * 6),
        expr: { op: 'field', name: curvField },
      },
      preference: { mode: 'maximize', floor: 0.10, ceiling: randRange(rng, 0.45, 0.72) },
    }];
  }
  if (regime === 4) {
    // Prominent macro topological peaks / tips
    return [{
      id: 'c1',
      weight: randRange(rng, 0.90, 1.25),
      operator: {
        kind: 'persistence',
        metric: pick(rng, ['prominent_peaks', 'persistence_entropy']),
        expr: { op: 'field', name: pick(rng, ['geodesicHeight', curvField, 'structuralMass']) },
      },
      preference: { mode: 'maximize', floor: 0.12, ceiling: randRange(rng, 0.58, 0.88) },
    }];
  }
  if (regime === 5) {
    // Compact, sharply bounded contiguous spatial domains (low boundary noise)
    return [{
      id: 'c1',
      weight: randRange(rng, 0.95, 1.30),
      operator: {
        kind: 'domains',
        metric: 'compactness',
        q: randRange(rng, 0.22, 0.42),
        expr: { op: 'field', name: pick(rng, ['epigenetic0', 'oklabChroma', 'structuralMass', curvField]) },
      },
      preference: { mode: 'maximize', floor: 0.35, ceiling: randRange(rng, 0.78, 0.95) },
    }];
  }
  // Regime 6: Multi-chamber axial flare-pinch-flare rhythm (Chebyshev band 2..4 of smoothed shellExpansion,
  // avoiding single-explosion H=10 cabbage balls that scored 1.0 on raw band std)
  return [{
    id: 'c1',
    weight: randRange(rng, 0.95, 1.25),
    operator: {
      kind: 'spectral',
      mode: 'band_concentration',
      targetBand: 2 + Math.floor(rng() * 3),
      expr: { op: 'diffuse', expr: { op: 'field', name: 'shellExpansion' }, scale: { unit: 'hops', value: 2 } },
    },
    preference: { mode: 'maximize', floor: 0.12, ceiling: randRange(rng, 0.46, 0.72) },
  }];
}

export function generateRandomExpressionProgram(seed = 1, {
  strategy = 'random-ast',
  clauseCount = null,
  allowExtrinsic = true,
  noveltyWeight = 0.06,
  diversityWeight = 0.0,
} = {}) {
  const rng = createRng(seed >>> 0);
  const spatialClauses = generateVariableSpatialRegimeClauses(rng, allowExtrinsic);
  const extraCount = clauseCount != null
    ? Math.max(1, clauseCount - spatialClauses.length)
    : (2 + Math.floor(rng() * 2)); // 4..5 total structured clauses
  const extraKinds = ['correlation', pick(rng, ['domains', 'reduce', 'spectral', 'distribution_match']), 'correlation'];
  const clauses = [...spatialClauses];
  for (let i = 0; i < extraCount; i++) {
    clauses.push(generateRandomClause(rng, {
      index: clauses.length,
      allowExtrinsic,
      forcedKind: extraKinds[i] || null,
    }));
  }
  return finalizeExpressionProgram({
    id: `ast_s${seed >>> 0}`,
    strategy,
    lineageDepth: 0,
    noveltyWeight,
    diversityWeight,
    clauses,
  });
}

export const CURATED_COMPOSITIONAL_TEMPLATES = Object.freeze({
  'luminous-convex-ridges': {
    title: 'Luminous Convex Ridges & Smooth Folds',
    build: () => finalizeExpressionProgram({
      id: 'tpl_luminous_ridges',
      strategy: 'curated-ast',
      noveltyWeight: 0.08,
      diversityWeight: 0.0,
      clauses: [
        {
          id: 'c1',
          weight: 1.25,
          operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'ringCrowding' } },
          preference: { mode: 'interval', low: 0.35, high: 1.35, margin: 0.30 },
        },
        {
          id: 'c2',
          weight: 1.20,
          operator: {
            kind: 'correlation',
            exprA: { op: 'field', name: 'luminescence' },
            exprB: { op: 'positive', expr: { op: 'field', name: 'meanCurvature' } },
          },
          preference: { mode: 'maximize', floor: 0.05, ceiling: 0.65 },
        },
        {
          id: 'c3',
          weight: 1.0,
          operator: {
            kind: 'correlation',
            exprA: { op: 'field', name: 'oklabL' },
            exprB: { op: 'negative', expr: { op: 'field', name: 'meanCurvature' } },
          },
          preference: { mode: 'minimize', floor: -0.60, ceiling: 0.05 },
        },
        {
          id: 'c4',
          weight: 0.95,
          operator: { kind: 'domains', metric: 'area_balance', q: 0.30, expr: { op: 'field', name: 'oklabChroma' } },
          preference: { mode: 'maximize', floor: 0.10, ceiling: 0.72 },
        },
      ],
    }),
  },
  'distal-spines-smooth-stem': {
    title: 'Smooth Woody Stem & Ornate Spiny Crown',
    build: () => finalizeExpressionProgram({
      id: 'tpl_distal_spines',
      strategy: 'curated-ast',
      noveltyWeight: 0.08,
      diversityWeight: 0.0,
      clauses: [
        {
          id: 'c1',
          weight: 1.30,
          operator: {
            kind: 'reduce',
            stat: 'mean',
            per: 'global',
            expr: { op: 'field', name: 'absValenceDefect' },
            where: { expr: { op: 'field', name: 'geodesicHeight' }, cmp: 'lt_q', q: 0.68 },
          },
          preference: { mode: 'minimize', floor: 0.05, ceiling: 0.95 },
        },
        {
          id: 'c2',
          weight: 1.20,
          operator: {
            kind: 'reduce',
            stat: 'mean',
            per: 'global',
            expr: { op: 'highpass', expr: { op: 'field', name: 'meanCurvature' }, scale: { unit: 'hops', value: 2 } },
            where: { expr: { op: 'field', name: 'geodesicHeight' }, cmp: 'gt_q', q: 0.72 },
          },
          preference: { mode: 'maximize', floor: 0.05, ceiling: 0.55 },
        },
        {
          id: 'c3',
          weight: 1.05,
          operator: {
            kind: 'correlation',
            exprA: { op: 'field', name: 'lignification' },
            exprB: { op: 'field', name: 'geodesicHeight' },
          },
          preference: { mode: 'minimize', floor: -0.68, ceiling: -0.05 },
        },
        {
          id: 'c4',
          weight: 0.95,
          operator: { kind: 'reduce', stat: 'mean', per: 'tissue', groupAgg: 'std', expr: { op: 'field', name: 'oklabChroma' } },
          preference: { mode: 'maximize', floor: 0.03, ceiling: 0.28 },
        },
      ],
    }),
  },
  'periodic-scales-domains': {
    title: 'Periodic Micro-Scales & Sharp Organ Borders',
    build: () => finalizeExpressionProgram({
      id: 'tpl_periodic_scales',
      strategy: 'curated-ast',
      noveltyWeight: 0.08,
      diversityWeight: 0.0,
      clauses: [
        {
          id: 'c1',
          weight: 1.20,
          operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'ringCrowding' } },
          preference: { mode: 'interval', low: 0.35, high: 1.50, margin: 0.30 },
        },
        {
          id: 'c2',
          weight: 1.25,
          operator: {
            kind: 'spectral',
            mode: 'band_concentration',
            targetBand: 5,
            expr: { op: 'highpass', expr: { op: 'field', name: 'meanCurvature' }, scale: { unit: 'hops', value: 3 } },
          },
          preference: { mode: 'maximize', floor: 0.12, ceiling: 0.58 },
        },
        {
          id: 'c3',
          weight: 1.10,
          operator: {
            kind: 'correlation',
            exprA: { op: 'gradient', expr: { op: 'field', name: 'oklabChroma' } },
            exprB: { op: 'gradient', expr: { op: 'field', name: 'structuralMass' } },
          },
          preference: { mode: 'maximize', floor: 0.05, ceiling: 0.62 },
        },
      ],
    }),
  },
  'branching-coral-glow': {
    title: 'Arborized Coral Branches & Glowing Tips',
    build: () => finalizeExpressionProgram({
      id: 'tpl_coral_glow',
      strategy: 'curated-ast',
      noveltyWeight: 0.10,
      diversityWeight: 0.0,
      clauses: [
        {
          id: 'c1',
          weight: 1.30,
          operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'ringCrowding' } },
          preference: { mode: 'interval', low: 0.18, high: 0.92, margin: 0.25 },
        },
        {
          id: 'c2',
          weight: 1.20,
          operator: { kind: 'persistence', metric: 'prominent_peaks', expr: { op: 'field', name: 'geodesicHeight' } },
          preference: { mode: 'maximize', floor: 0.15, ceiling: 0.78 },
        },
        {
          id: 'c3',
          weight: 1.05,
          operator: { kind: 'reduce', stat: 'mean', per: 'branch', groupAgg: 'std', expr: { op: 'field', name: 'oklabB' } },
          preference: { mode: 'maximize', floor: 0.02, ceiling: 0.26 },
        },
        {
          id: 'c4',
          weight: 1.0,
          operator: {
            kind: 'correlation',
            exprA: { op: 'field', name: 'luminescence' },
            exprB: { op: 'field', name: 'distToTip' },
          },
          preference: { mode: 'minimize', floor: -0.65, ceiling: -0.05 },
        },
      ],
    }),
  },
});

export function cloneExpressionProgram(program) {
  if (!program) return null;
  return JSON.parse(JSON.stringify(program));
}

function mutateFieldNamesInPlace(node, rng, allowExtrinsic = true) {
  if (!node || typeof node !== 'object') return;
  if (node.op === 'temporal_delta' && OBSERVABLE_FIELD_SPECS[node.name]) {
    if (rng() < 0.45) {
      const others = DYNAMIC_TEMPORAL_FIELDS.filter((n) => n !== node.name);
      if (others.length) node.name = pick(rng, others);
    }
  } else if (node.op === 'field' && OBSERVABLE_FIELD_SPECS[node.name]) {
    if (rng() < 0.45) {
      const curFam = OBSERVABLE_FIELD_SPECS[node.name].family;
      const keepFam = rng() < 0.55;
      const fam = keepFam
        ? curFam
        : pick(rng, allowExtrinsic ? FIELD_FAMILIES : FIELD_FAMILIES.filter((f) => f !== 'extrinsic'));
      node.name = pickFieldFromFamily(rng, fam, allowExtrinsic);
    }
  }
  if (node.scale && typeof node.scale === 'object' && rng() < 0.45) {
    node.scale = randomScaleSpec(rng);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') mutateFieldNamesInPlace(val, rng, allowExtrinsic);
  }
}

/**
 * Mutates an existing Compositional Selection Expression Program (Section 6 co-evolution).
 */
export function mutateExpressionProgram(parentProgram, seed = 1, {
  strategy = 'mutated-parent',
  allowExtrinsic = true,
} = {}) {
  const rng = createRng(seed >>> 0);
  const base = cloneExpressionProgram(parentProgram)
    || generateRandomExpressionProgram(seed, { allowExtrinsic });

  const clauses = base.clauses || [];
  const mutRoll = rng();

  if (clauses.length === 0) {
    clauses.push(generateRandomClause(rng, { index: 0, allowExtrinsic }));
  } else if (mutRoll < 0.38) {
    // Structural clause replacement
    const idx = Math.floor(rng() * clauses.length);
    clauses[idx] = generateRandomClause(rng, { index: idx, allowExtrinsic });
  } else if (mutRoll < 0.72) {
    // Subtree field/scale + preference perturbation
    const idx = Math.floor(rng() * clauses.length);
    const target = clauses[idx];
    mutateFieldNamesInPlace(target.operator, rng, allowExtrinsic);
    // Ensure correlation never collapses onto identical field expression
    if (target.operator.kind === 'correlation') {
      const fA = [...collectReferencedFields(target.operator.exprA)][0];
      const fB = [...collectReferencedFields(target.operator.exprB)][0];
      if (fA && fB && OBSERVABLE_FIELD_SPECS[fA]?.family === OBSERVABLE_FIELD_SPECS[fB]?.family) {
        const famA = OBSERVABLE_FIELD_SPECS[fA].family;
        const altFam = pick(rng, FIELD_FAMILIES.filter((f) => f !== famA && (allowExtrinsic || f !== 'extrinsic')));
        target.operator.exprB = generateRandomFieldExpr(rng, { maxDepth: 1, family: altFam, allowExtrinsic });
      }
    }
    if (rng() < 0.5) {
      target.preference = generatePreferenceForOperator(rng, target.operator);
    }
    target.weight = clamp((target.weight || 1) * randRange(rng, 0.75, 1.30), 0.25, 2.5);
  } else if (clauses.length < 5 && rng() < 0.55) {
    // Add a synergistic clause
    clauses.push(generateRandomClause(rng, { index: clauses.length, allowExtrinsic }));
  } else if (clauses.length > 3) {
    // Prune weakest/random clause and jitter weights
    clauses.splice(Math.floor(rng() * clauses.length), 1);
    for (const c of clauses) {
      c.weight = clamp((c.weight || 1) * randRange(rng, 0.85, 1.2), 0.25, 2.5);
    }
  } else {
    const idx = Math.floor(rng() * clauses.length);
    clauses[idx].preference = generatePreferenceForOperator(rng, clauses[idx].operator);
  }

  return finalizeExpressionProgram({
    ...base,
    id: `ast_mut_${seed >>> 0}`,
    strategy,
    lineageDepth: (base.lineageDepth || 0) + 1,
    parentProgramIds: [base.id].filter(Boolean),
    noveltyWeight: clamp((base.noveltyWeight ?? 0.06) + randRange(rng, -0.04, 0.06), 0, 0.45),
    diversityWeight: clamp((base.diversityWeight ?? 0) + randRange(rng, -0.03, 0.05), 0, 0.45),
    clauses,
  });
}

/**
 * Recombines two Compositional Selection Expression Programs via clause + sub-tree crossover.
 */
export function crossoverExpressionPrograms(progA, progB, seed = 1, {
  strategy = 'recombined-parents',
  allowExtrinsic = true,
} = {}) {
  const rng = createRng(seed >>> 0);
  if (!progA && !progB) return generateRandomExpressionProgram(seed, { strategy, allowExtrinsic });
  if (!progA || !progB) return mutateExpressionProgram(progA || progB, seed, { strategy, allowExtrinsic });

  const pool = [
    ...(cloneExpressionProgram(progA).clauses || []),
    ...(cloneExpressionProgram(progB).clauses || []),
  ];
  // Shuffle combined clauses and deduplicate identical formulas
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const seen = new Set();
  const picked = [];
  const targetLen = clamp(Math.round(((progA.clauses?.length || 3) + (progB.clauses?.length || 3)) / 2), 3, 5);
  for (const c of pool) {
    const key = formatExpressionClause(c);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(c);
    if (picked.length >= targetLen) break;
  }
  while (picked.length < 3) {
    picked.push(generateRandomClause(rng, { index: picked.length, allowExtrinsic }));
  }

  // Lightly perturb one recombined clause so siblings diverge
  if (rng() < 0.55) {
    const idx = Math.floor(rng() * picked.length);
    mutateFieldNamesInPlace(picked[idx].operator, rng, allowExtrinsic);
  }

  return finalizeExpressionProgram({
    id: `ast_xover_${seed >>> 0}`,
    strategy,
    lineageDepth: Math.max(progA.lineageDepth || 0, progB.lineageDepth || 0) + 1,
    parentProgramIds: [progA.id, progB.id].filter(Boolean),
    organizationWeight: 0.5 * ((progA.organizationWeight || 0) + (progB.organizationWeight || 0)),
    noveltyWeight: 0.5 * ((progA.noveltyWeight || 0) + (progB.noveltyWeight || 0)),
    diversityWeight: 0.5 * ((progA.diversityWeight || 0) + (progB.diversityWeight || 0)),
    clauses: picked,
  });
}

// ---------------------------------------------------------------------------
// Spearman Rank-Disagreement Screening & 12-Worker Co-Evolving Portfolio
// ---------------------------------------------------------------------------

function computeRanks(values) {
  const n = values.length;
  const indexed = values.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Float64Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(indexed[j + 1].v - indexed[i].v) <= 1e-9) j++;
    const avgRank = 0.5 * (i + j) + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].idx] = avgRank;
    i = j + 1;
  }
  return ranks;
}

export function spearmanRankCorrelation(scoresA, scoresB) {
  const n = Math.min(scoresA?.length || 0, scoresB?.length || 0);
  if (n < 3) return 0;
  const rA = computeRanks(scoresA.slice(0, n));
  const rB = computeRanks(scoresB.slice(0, n));
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += rA[i];
    meanB += rB[i];
  }
  meanA /= n;
  meanB /= n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = rA[i] - meanA;
    const db = rB[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA < 1e-9 || varB < 1e-9) return 1; // Constant ranking = degenerate duplicate
  return clamp(cov / Math.sqrt(varA * varB), -1, 1);
}

function vectorStd(arr) {
  if (!arr || arr.length < 2) return 0;
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  const sq = arr.reduce((s, x) => s + (x - mean) * (x - mean), 0) / arr.length;
  return Math.sqrt(sq);
}

/**
 * Empirically calibrates any dead (`maxScore < 0.08`) or trivially saturated
 * (`minScore > 0.94` with near-zero spread) non-regime clauses against a panel of
 * probe specimens so every composed clause exerts live, climbable selection pressure.
 */
export function calibrateProgramPreferencesOnProbes(program, probeFieldContexts = []) {
  if (!program || !Array.isArray(program.clauses) || probeFieldContexts.length < 3) {
    return program;
  }
  const next = cloneExpressionProgram(program);
  let changed = false;

  for (let i = 0; i < next.clauses.length; i++) {
    const clause = next.clauses[i];
    // Keep c1 spatial-regime structural thresholds (ringCrowding, valence roughness) anchored
    // unless completely invalid/dead across the entire probe panel.
    const rawVals = [];
    const scores = [];
    for (const ctx of probeFieldContexts) {
      const res = evalScalarOperator(clause.operator, ctx);
      if (res.valid && Number.isFinite(res.value)) {
        rawVals.push(res.value);
        scores.push(applyPreferenceResponse(res.value, clause.preference));
      }
    }
    if (rawVals.length < 3) continue;

    const minScore = Math.min(...scores);
    const maxScore = Math.max(...scores);
    const scoreSpread = vectorStd(scores);
    const isDead = maxScore < 0.08;
    const isSaturated = i > 0 && minScore > 0.94 && scoreSpread < 0.015;
    if (!isDead && !isSaturated) continue;

    if (i === 0 && !isDead) continue;

    const sorted = [...rawVals].sort((a, b) => a - b);
    const p20 = sorted[Math.floor((sorted.length - 1) * 0.20)];
    const p50 = sorted[Math.floor((sorted.length - 1) * 0.50)];
    const p80 = sorted[Math.min(sorted.length - 1, Math.ceil((sorted.length - 1) * 0.80))];
    const rawStd = Math.max(1e-3, vectorStd(rawVals));
    const span = Math.max(rawStd * 1.6, p80 - p20, 0.04);
    const mode = clause.preference?.mode || 'maximize';

    if (mode === 'minimize') {
      const floor = Number((p20 - span * 0.65).toFixed(3));
      const ceiling = Number((p80 + span * 0.25).toFixed(3));
      clause.preference = { mode: 'minimize', floor, ceiling: Math.max(floor + 0.02, ceiling) };
    } else if (mode === 'target') {
      const target = Number((p50 + span * 0.35).toFixed(3));
      const sigma = Number(Math.max(0.03, span * 0.55).toFixed(3));
      clause.preference = { mode: 'target', target, sigma };
    } else if (mode === 'interval') {
      const low = Number((p50 - span * 0.25).toFixed(3));
      const high = Number((p80 + span * 0.45).toFixed(3));
      const margin = Number(Math.max(0.03, span * 0.35).toFixed(3));
      clause.preference = { mode: 'interval', low, high: Math.max(low + 0.02, high), margin };
    } else if (mode === 'avoid') {
      const low = Number((p50 - span * 0.30).toFixed(3));
      const high = Number((p50 + span * 0.30).toFixed(3));
      const margin = Number(Math.max(0.03, span * 0.35).toFixed(3));
      clause.preference = { mode: 'avoid', low, high, margin };
    } else {
      // `maximize` (push ceiling past P80 so evolution actively climbs beyond baseline probes)
      const floor = Number((p20 - span * 0.20).toFixed(3));
      const ceiling = Number((p80 + span * 0.75).toFixed(3));
      clause.preference = { mode: 'maximize', floor, ceiling: Math.max(floor + 0.02, ceiling) };
    }
    clause.formula = formatExpressionClause(clause);
    changed = true;
  }

  return changed ? finalizeExpressionProgram(next) : program;
}

/**
 * Builds the 12-worker co-evolving selection portfolio (Section 6) and screens
 * candidate programs on a probe specimen panel so workers exert genuinely
 * distinct selection pressures (low pairwise Spearman rank correlation).
 *
 * When `parentPrograms` exist (Round 2+ human breeding):
 *   W1–W3:  Fresh random compositional expressions (`random-ast`)
 *   W4–W6:  Mutated human-preferred selection expressions (`mutated-parent`)
 *   W7–W8:  Recombined parent selection expressions (`recombined-parents`)
 *   W9–W10: Phenotypic k-NN novelty-driven search (`novelty-search`)
 *   W11–W12: Underrepresented phenotype region exploration (`underrepresented`)
 *
 * When `parentPrograms` is empty (Round 1 exploration):
 *   W1–W8:  Rank-diverse random compositional expressions (`random-ast`)
 *   W9–W10: Novelty-driven search (`novelty-search`)
 *   W11–W12: Underrepresented phenotype region exploration (`underrepresented`)
 */
export function buildCoEvolvingWorkerPortfolio({
  workerCount = 12,
  seed = 20261229,
  parentPrograms = [],
  probeFieldContexts = [],
  probeSignatures = [],
  controlCount = 0,
  organizationWeights = [],
  maxSpearmanRho = 0.80,
  minProbeScoreStd = 0.022,
  allowExtrinsic = true,
} = {}) {
  const validParents = (parentPrograms || []).filter((p) => p && Array.isArray(p.clauses) && p.clauses.length > 0);
  const hasParents = validParents.length > 0;

  const slotStrategies = [];
  for (let i = 0; i < workerCount; i++) {
    const frac = workerCount === 12 ? i : Math.floor((i / Math.max(1, workerCount)) * 12);
    if (hasParents) {
      if (frac <= 2) slotStrategies.push('random-ast');
      else if (frac <= 5) slotStrategies.push('mutated-parent');
      else if (frac <= 7) slotStrategies.push('recombined-parents');
      else if (frac <= 9) slotStrategies.push('novelty-search');
      else slotStrategies.push('underrepresented');
    } else {
      if (frac <= 7) slotStrategies.push('random-ast');
      else if (frac <= 9) slotStrategies.push('novelty-search');
      else slotStrategies.push('underrepresented');
    }
  }

  const acceptedPrograms = [];
  const acceptedScoreVectors = [];

  for (let w = 0; w < workerCount; w++) {
    if (w < controlCount) {
      acceptedPrograms.push(null);
      continue;
    }
    const strategy = slotStrategies[w];
    let chosenProg = null;
    let chosenScores = null;
    let bestFallbackProg = null;
    let bestFallbackMaxRho = Infinity;
    let bestFallbackScores = null;

    const maxAttempts = probeFieldContexts.length >= 4 ? 28 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const attemptSeed = (seed + (w + 1) * 104729 + attempt * 7919) >>> 0;
      let candidate;

      if (strategy === 'mutated-parent') {
        const p = validParents[(w + attempt) % validParents.length];
        candidate = mutateExpressionProgram(p, attemptSeed, { strategy, allowExtrinsic });
      } else if (strategy === 'recombined-parents') {
        const pA = validParents[(w + attempt) % validParents.length];
        const pB = validParents.length > 1
          ? validParents[(w + attempt + 1) % validParents.length]
          : generateRandomExpressionProgram(attemptSeed ^ 0x9e3779b9, { allowExtrinsic });
        candidate = crossoverExpressionPrograms(pA, pB, attemptSeed, { strategy, allowExtrinsic });
      } else if (strategy === 'novelty-search') {
        candidate = generateRandomExpressionProgram(attemptSeed, {
          strategy,
          clauseCount: 3,
          allowExtrinsic,
          noveltyWeight: 0.34,
          diversityWeight: 0.08,
        });
      } else if (strategy === 'underrepresented') {
        candidate = generateRandomExpressionProgram(attemptSeed, {
          strategy,
          clauseCount: 3,
          allowExtrinsic,
          noveltyWeight: 0.10,
          diversityWeight: 0.34,
        });
      } else {
        candidate = generateRandomExpressionProgram(attemptSeed, {
          strategy: 'random-ast',
          allowExtrinsic,
          noveltyWeight: 0.06,
          diversityWeight: 0.0,
        });
      }

      if (probeFieldContexts.length >= 4) {
        candidate = calibrateProgramPreferencesOnProbes(candidate, probeFieldContexts);
      }
      if (organizationWeights[w] != null) {
        candidate = finalizeExpressionProgram({ ...candidate, organizationWeight: organizationWeights[w] });
      }
      if (probeFieldContexts.length < 4) {
        chosenProg = candidate;
        break;
      }

      const scores = probeFieldContexts.map((ctx) => (
        evaluateExpressionProgram(candidate, ctx, { archiveSignatures: probeSignatures }).score
      ));
      const std = vectorStd(scores);
      if (std < minProbeScoreStd) continue;

      let maxRho = -1;
      for (const prevScores of acceptedScoreVectors) {
        const rho = spearmanRankCorrelation(scores, prevScores);
        if (rho > maxRho) maxRho = rho;
      }

      if (maxRho < bestFallbackMaxRho) {
        bestFallbackMaxRho = maxRho;
        bestFallbackProg = candidate;
        bestFallbackScores = scores;
      }

      const effectiveCap = attempt < 18 ? maxSpearmanRho : Math.min(0.92, maxSpearmanRho + 0.08);
      if (acceptedScoreVectors.length === 0 || maxRho <= effectiveCap) {
        chosenProg = candidate;
        chosenScores = scores;
        break;
      }
    }

    if (!chosenProg) {
      chosenProg = bestFallbackProg || generateRandomExpressionProgram((seed + (w + 1) * 99991) >>> 0, {
        strategy,
        allowExtrinsic,
        noveltyWeight: strategy === 'novelty-search' ? 0.62 : 0.06,
        diversityWeight: strategy === 'underrepresented' ? 0.62 : 0.0,
      });
      chosenScores = bestFallbackScores;
    }

    if (organizationWeights[w] != null && chosenProg.organizationWeight !== organizationWeights[w]) {
      chosenProg = finalizeExpressionProgram({ ...chosenProg, organizationWeight: organizationWeights[w] });
    }
    chosenProg.workerSlot = w + 1;
    acceptedPrograms.push(chosenProg);
    if (chosenScores) acceptedScoreVectors.push(chosenScores);
  }

  return acceptedPrograms;
}
