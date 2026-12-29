import { OBSERVABLE_FIELD_SPECS, OBSERVABLE_FIELD_NAMES } from '../flower/observableFields.js';
import { formatScaleSpec } from '../flower/fieldOperators.js';
import { finalizeExpressionProgram } from '../flower/selectionExpressions.js';

const FAMILY_LABELS = Object.freeze({
  intrinsic: 'Intrinsic Geometry (Graph)',
  extrinsic: 'Extrinsic 3D Geometry (XPBD)',
  topology: 'Topology & Reeb Skeleton',
  material: 'Material & Biomechanics',
  optical: 'Optical & Bioluminescence',
  regulatory: 'Gene & Epigenetic Regulation',
  metabolic: 'Metabolism & De Novo Chemistry',
  developmental: 'Development & Mitosis',
});

const OPERATOR_KINDS = Object.freeze([
  ['correlation', 'Cross-Field Relationship (A × B)'],
  ['reduce', 'Field Statistic / Regional Contrast'],
  ['spectral', 'Periodic / Spectral Wavelengths'],
  ['domains', 'Contiguous Spatial Domains'],
  ['persistence', 'Topological Peak Persistence'],
  ['distribution_match', 'Value Distribution Shape'],
]);

const OPERATOR_BADGES = Object.freeze({
  correlation: 'A × B Relation',
  reduce: 'Field Stat',
  spectral: 'Spectrum',
  domains: 'Domains',
  persistence: 'Persistence',
  distribution_match: 'Distribution',
});

const SPATIAL_TRANSFORMS = Object.freeze([
  ['none', 'Direct Field'],
  ['diffuse', 'Smooth (Low-pass)'],
  ['highpass', 'Roughness (High-pass)'],
  ['bandpass', 'Band-pass Scale'],
  ['gradient', 'Local Gradient |∇f|'],
  ['anisotropy', 'Directional Anisotropy'],
  ['positive', 'Positive Part (+)'],
  ['negative', 'Negative Part (−)'],
  ['abs', 'Absolute Value |f|'],
  ['product', 'Field Product (F₁ · F₂)'],
]);

const REDUCE_STATS = Object.freeze([
  ['mean', 'Mean'],
  ['std', 'Std Dev (Spread)'],
  ['iqr', 'Interquartile Range'],
  ['skew', 'Skewness'],
  ['top_decile', 'Top 10% Decile'],
  ['abs_mean', 'Abs Mean'],
]);

const PARTITIONS = Object.freeze([
  ['global', 'Whole Organism'],
  ['branch', 'Across Branches'],
  ['band', 'Across Geodesic Bands'],
  ['tissue', 'Across Proto-Organ Tissues'],
]);

const GROUP_AGGS = Object.freeze([
  ['std', 'Std Between Regions'],
  ['range', 'Max−Min Span Between Regions'],
  ['mean', 'Mean Across Regions'],
]);

const SPECTRAL_MODES = Object.freeze([
  ['band_concentration', 'Single Wavelength Band'],
  ['mid_band_energy', 'Meso-Scale Pattern (Bands 3–5)'],
  ['high_freq_ratio', 'Fine Micro-Texture (Bands 6–8)'],
  ['spectral_entropy', 'Multi-Scale Spectral Entropy'],
]);

const DOMAIN_METRICS = Object.freeze([
  ['area_balance', 'Area Balance Across Domains'],
  ['compactness', 'Domain Boundary Compactness'],
  ['count_norm', 'Domain Count (Normalized)'],
]);

const PERSISTENCE_METRICS = Object.freeze([
  ['prominent_peaks', 'Prominent Structural Peaks'],
  ['persistence_entropy', 'Multi-Peak Persistence Entropy'],
]);

const DIST_SHAPES = Object.freeze([
  ['bimodal', 'Bimodal (Two Distinct Regimes)'],
  ['heavy_tail', 'Heavy-Tailed (Focal Extremes)'],
  ['uniform', 'Uniform / Even Spread'],
]);

const PREFERENCE_MODES = Object.freeze([
  ['maximize', '↑ Maximize'],
  ['minimize', '↓ Minimize'],
  ['target', '◎ Approach Target'],
  ['interval', '[a..b] Stay In Interval'],
  ['avoid', '⊘ Avoid Interval'],
]);

const WHERE_CMPS = Object.freeze([
  ['none', 'All Cells (Global)'],
  ['gt_q', 'Where ≥ Quantile Q%'],
  ['lt_q', 'Where ≤ Quantile Q%'],
  ['between_q', 'Where Between Q₁%..Q₂%'],
]);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderOptions(pairs, selected) {
  return pairs.map(([val, label]) => (
    `<option value="${esc(val)}" ${String(val) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`
  )).join('');
}

function renderGroupedFieldOptions(selectedField) {
  const byFamily = new Map();
  for (const name of OBSERVABLE_FIELD_NAMES) {
    const spec = OBSERVABLE_FIELD_SPECS[name];
    const fam = spec?.family || 'intrinsic';
    if (!byFamily.has(fam)) byFamily.set(fam, []);
    byFamily.get(fam).push([name, `${spec.label}`]);
  }
  const html = [];
  for (const [fam, items] of byFamily.entries()) {
    const groupLabel = FAMILY_LABELS[fam] || fam;
    html.push(`<optgroup label="${esc(groupLabel)}">${renderOptions(items, selectedField)}</optgroup>`);
  }
  return html.join('');
}

function fieldLabel(name) {
  return OBSERVABLE_FIELD_SPECS[name]?.label || name || 'Field';
}

export function describeFieldExprHuman(expr) {
  if (!expr) return 'Field';
  if (typeof expr === 'string') return fieldLabel(expr);
  const inner = expr.arg ?? expr.expr;
  switch (expr.op) {
    case 'field':
      return fieldLabel(expr.name);
    case 'temporal_delta':
      return `Δt(${fieldLabel(expr.name)})`;
    case 'diffuse':
      return `Smooth(${describeFieldExprHuman(inner)}, ${formatScaleSpec(expr.scale)})`;
    case 'highpass':
      return `Roughness(${describeFieldExprHuman(inner)}, ${formatScaleSpec(expr.scale)})`;
    case 'bandpass':
      return `Band(${describeFieldExprHuman(inner)}, ${formatScaleSpec(expr.scaleLo ?? expr.smallScale)}..${formatScaleSpec(expr.scaleHi ?? expr.largeScale)})`;
    case 'gradient':
      return `Gradient(${describeFieldExprHuman(inner)})`;
    case 'anisotropy':
      return `Anisotropy(${describeFieldExprHuman(inner)})`;
    case 'positive':
      return `Positive(${describeFieldExprHuman(inner)})`;
    case 'negative':
      return `Negative(${describeFieldExprHuman(inner)})`;
    case 'abs':
      return `|${describeFieldExprHuman(inner)}|`;
    case 'product':
      return `(${describeFieldExprHuman(expr.argA ?? expr.exprA)} · ${describeFieldExprHuman(expr.argB ?? expr.exprB)})`;
    default:
      return fieldLabel(expr.name);
  }
}

function describeWhereHuman(whereSpec) {
  if (!whereSpec) return '';
  const f = describeFieldExprHuman(whereSpec.expr);
  if (whereSpec.cmp === 'gt_q') return `where ${f} ≥ Q${Math.round((whereSpec.q ?? 0.7) * 100)}`;
  if (whereSpec.cmp === 'lt_q') return `where ${f} ≤ Q${Math.round((whereSpec.q ?? 0.3) * 100)}`;
  if (whereSpec.cmp === 'between_q') {
    return `where ${f} ∈ [Q${Math.round((whereSpec.qLow ?? 0.25) * 100)}..Q${Math.round((whereSpec.qHigh ?? 0.75) * 100)}]`;
  }
  if (whereSpec.cmp === 'top_q') return `in top ${Math.round((whereSpec.q ?? 0.25) * 100)}% ${f}`;
  if (whereSpec.cmp === 'bot_q') return `in bottom ${Math.round((whereSpec.q ?? 0.25) * 100)}% ${f}`;
  return `where ${f}`;
}

export function describeClauseHuman(clause) {
  const op = clause?.operator || {};
  const pref = clause?.preference || { mode: 'maximize' };
  const fmt = (v) => Number(v ?? 0).toFixed(2);

  let goalTag = '↑ Max';
  if (pref.mode === 'minimize') goalTag = '↓ Min';
  else if (pref.mode === 'target') goalTag = `◎ ${fmt(pref.target)}±${fmt(pref.sigma ?? 0.16)}`;
  else if (pref.mode === 'interval') goalTag = `In [${fmt(pref.low)}..${fmt(pref.high)}]`;
  else if (pref.mode === 'avoid') goalTag = `⊘ [${fmt(pref.low)}..${fmt(pref.high)}]`;

  const whereText = describeWhereHuman(op.where);
  const whereSuffix = whereText ? ` (${whereText})` : '';

  let body = '';
  let kindBadge = OPERATOR_BADGES[op.kind] || op.kind;

  switch (op.kind) {
    case 'correlation':
      body = `${describeFieldExprHuman(op.exprA)} × ${describeFieldExprHuman(op.exprB)}${whereSuffix}`;
      break;
    case 'reduce': {
      const statLabel = (REDUCE_STATS.find((x) => x[0] === (op.stat || 'mean')) || [0, 'Mean'])[1];
      if (op.per && op.per !== 'global') {
        kindBadge = `Per-${op.per[0].toUpperCase()}${op.per.slice(1)}`;
        const aggShort = op.groupAgg === 'range' || op.groupAgg === 'span' ? 'Span' : op.groupAgg === 'mean' ? 'Mean' : 'Contrast';
        body = `${aggShort} of ${statLabel}(${describeFieldExprHuman(op.expr)}) per ${op.per}${whereSuffix}`;
      } else {
        body = `${statLabel} of ${describeFieldExprHuman(op.expr)}${whereSuffix}`;
      }
      break;
    }
    case 'spectral': {
      const modeText = op.mode === 'band_concentration'
        ? `Wavelength Band ${op.targetBand || 4}`
        : (SPECTRAL_MODES.find((x) => x[0] === op.mode) || [0, 'Meso Spectrum'])[1];
      body = `${modeText} of ${describeFieldExprHuman(op.expr)}`;
      break;
    }
    case 'domains': {
      const mText = op.metric === 'compactness' ? 'Compactness' : op.metric === 'count_norm' ? 'Count' : 'Area Balance';
      body = `${mText} of ${describeFieldExprHuman(op.expr)} (top ${Math.round((op.q || 0.30) * 100)}%)`;
      break;
    }
    case 'persistence': {
      const pText = op.metric === 'persistence_entropy' ? 'Persistence Entropy' : 'Prominent Peaks';
      body = `${pText} of ${describeFieldExprHuman(op.expr)}`;
      break;
    }
    case 'distribution_match': {
      const sText = op.shape === 'heavy_tail' ? 'Heavy-Tail' : op.shape === 'uniform' ? 'Uniform' : 'Bimodal';
      body = `${sText} Distribution of ${describeFieldExprHuman(op.expr)}`;
      break;
    }
    default:
      body = clause?.formula || 'Custom Clause';
  }

  return { goalTag, kindBadge, body };
}

/**
 * Decomposes a field expression AST node into `{ transform, temporal, fieldName, fieldNameB, scale, smallScale, largeScale, innerExtra }`
 * so 1- and 2-stage expressions can be edited seamlessly with flat dropdowns.
 */
function unpackFieldExpr(expr) {
  if (!expr || typeof expr === 'string') {
    return {
      transform: 'none',
      temporal: false,
      fieldName: typeof expr === 'string' ? expr : 'meanCurvature',
      fieldNameB: 'structuralMass',
      scale: { unit: 'hops', value: 3 },
      smallScale: { unit: 'hops', value: 1 },
      largeScale: { unit: 'hops', value: 5 },
      innerTransform: 'none',
    };
  }
  if (expr.op === 'field' || expr.op === 'temporal_delta') {
    return {
      transform: 'none',
      temporal: expr.op === 'temporal_delta',
      fieldName: expr.name || 'meanCurvature',
      fieldNameB: 'structuralMass',
      scale: { unit: 'hops', value: 3 },
      smallScale: { unit: 'hops', value: 1 },
      largeScale: { unit: 'hops', value: 5 },
      innerTransform: 'none',
    };
  }
  if (expr.op === 'product') {
    const a = unpackFieldExpr(expr.argA ?? expr.exprA);
    const b = unpackFieldExpr(expr.argB ?? expr.exprB);
    return {
      transform: 'product',
      temporal: a.temporal,
      fieldName: a.fieldName,
      fieldNameB: b.fieldName,
      scale: { unit: 'hops', value: 3 },
      smallScale: { unit: 'hops', value: 1 },
      largeScale: { unit: 'hops', value: 5 },
      innerTransform: 'none',
    };
  }

  const child = expr.arg ?? expr.expr;
  let innerTransform = 'none';
  let leaf = child;
  let innerScale = null;
  if (child && child.op && child.op !== 'field' && child.op !== 'temporal_delta' && child.op !== 'product') {
    innerTransform = child.op;
    innerScale = child.scale || null;
    leaf = child.arg ?? child.expr;
  }
  const leafName = (leaf && typeof leaf === 'object' ? leaf.name : leaf) || 'meanCurvature';
  const temporal = Boolean(leaf && typeof leaf === 'object' && leaf.op === 'temporal_delta');

  return {
    transform: expr.op,
    temporal,
    fieldName: OBSERVABLE_FIELD_SPECS[leafName] ? leafName : 'meanCurvature',
    fieldNameB: 'structuralMass',
    scale: expr.scale || innerScale || { unit: 'hops', value: 3 },
    smallScale: expr.smallScale || expr.scaleLo || { unit: 'hops', value: 1 },
    largeScale: expr.largeScale || expr.scaleHi || { unit: 'hops', value: 5 },
    innerTransform,
  };
}

function packFieldExpr(state) {
  let node = {
    op: state.temporal ? 'temporal_delta' : 'field',
    name: state.fieldName || 'meanCurvature',
  };
  if (state.transform === 'product') {
    return {
      op: 'product',
      exprA: node,
      exprB: { op: 'field', name: state.fieldNameB || 'structuralMass' },
    };
  }
  if (state.innerTransform && state.innerTransform !== 'none' && state.innerTransform !== state.transform) {
    node = {
      op: state.innerTransform,
      expr: node,
      ...(state.innerTransform === 'diffuse' || state.innerTransform === 'highpass'
        ? { scale: state.scale || { unit: 'hops', value: 2 } }
        : {}),
    };
  }
  if (!state.transform || state.transform === 'none') {
    return node;
  }
  if (state.transform === 'diffuse' || state.transform === 'highpass') {
    return {
      op: state.transform,
      expr: node,
      scale: state.scale || { unit: 'hops', value: 3 },
    };
  }
  if (state.transform === 'bandpass') {
    return {
      op: 'bandpass',
      expr: node,
      smallScale: state.smallScale || { unit: 'hops', value: 1 },
      largeScale: state.largeScale || { unit: 'hops', value: 5 },
    };
  }
  return {
    op: state.transform,
    expr: node,
  };
}

function renderScaleControlHtml(clauseIdx, slot, scaleSpec, keyPrefix = 'scale') {
  const unit = scaleSpec?.unit === 'diameter' ? 'diameter' : 'hops';
  const rawVal = unit === 'diameter'
    ? Math.round((Number(scaleSpec?.value) || 0.12) * 100)
    : Math.round(Number(scaleSpec?.value) || 3);
  const min = unit === 'diameter' ? 3 : 1;
  const max = unit === 'diameter' ? 65 : 20;
  return `
    <span class="ast-inline-scale">
      <input type="number" class="ast-num" min="${min}" max="${max}" step="1" value="${rawVal}"
        data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="${keyPrefix}Val" title="Spatial scale" />
      <select class="ast-sel-sm" data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="${keyPrefix}Unit">
        <option value="hops" ${unit === 'hops' ? 'selected' : ''}>hops</option>
        <option value="diameter" ${unit === 'diameter' ? 'selected' : ''}>% Diam</option>
      </select>
    </span>
  `;
}

function renderFieldPipelineHtml(clauseIdx, slot, label, exprNode) {
  const st = unpackFieldExpr(exprNode);
  const needsSingleScale = st.transform === 'diffuse' || st.transform === 'highpass';
  const needsBandScale = st.transform === 'bandpass';
  const isProduct = st.transform === 'product';

  return `
    <div class="ast-field-row">
      <span class="ast-row-lbl">${esc(label)}</span>
      <div class="ast-field-controls">
        <select class="ast-sel" data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="transform" title="Spatial operator on field">
          ${renderOptions(SPATIAL_TRANSFORMS, st.transform)}
        </select>
        <select class="ast-sel ast-sel-grow" data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="fieldName" title="Observable per-vertex field">
          ${renderGroupedFieldOptions(st.fieldName)}
        </select>
        ${isProduct ? `
          <span class="ast-x-sep">·</span>
          <select class="ast-sel ast-sel-grow" data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="fieldNameB" title="Second field in product">
            ${renderGroupedFieldOptions(st.fieldNameB)}
          </select>
        ` : ''}
        <label class="ast-dt-chk" title="Measure developmental change Δt between juvenile checkpoint and maturity">
          <input type="checkbox" ${st.temporal ? 'checked' : ''} data-ast-c="${clauseIdx}" data-ast-slot="${slot}" data-ast-key="temporal" />
          Δt
        </label>
        ${needsSingleScale ? renderScaleControlHtml(clauseIdx, slot, st.scale, 'scale') : ''}
        ${needsBandScale ? `
          ${renderScaleControlHtml(clauseIdx, slot, st.smallScale, 'smallScale')}
          <span class="ast-x-sep">..</span>
          ${renderScaleControlHtml(clauseIdx, slot, st.largeScale, 'largeScale')}
        ` : ''}
      </div>
    </div>
  `;
}

function renderWhereRowHtml(clauseIdx, whereSpec) {
  const cmp = whereSpec?.cmp && WHERE_CMPS.some((w) => w[0] === whereSpec.cmp)
    ? whereSpec.cmp
    : (whereSpec ? 'gt_q' : 'none');
  const wField = whereSpec?.expr?.name || 'geodesicHeight';
  const qPct = Math.round((Number(whereSpec?.q ?? 0.70)) * 100);
  const qLowPct = Math.round((Number(whereSpec?.qLow ?? 0.25)) * 100);
  const qHighPct = Math.round((Number(whereSpec?.qHigh ?? 0.75)) * 100);

  return `
    <div class="ast-field-row">
      <span class="ast-row-lbl">Region</span>
      <div class="ast-field-controls">
        <select class="ast-sel" data-ast-c="${clauseIdx}" data-ast-where="cmp" title="Restrict measurement to a conditional region">
          ${renderOptions(WHERE_CMPS, cmp)}
        </select>
        ${cmp !== 'none' ? `
          <select class="ast-sel ast-sel-grow" data-ast-c="${clauseIdx}" data-ast-where="field">
            ${renderGroupedFieldOptions(wField)}
          </select>
          ${cmp === 'between_q' ? `
            <input type="number" class="ast-num" min="5" max="85" step="5" value="${qLowPct}" data-ast-c="${clauseIdx}" data-ast-where="qLow" />
            <span class="ast-x-sep">..</span>
            <input type="number" class="ast-num" min="15" max="95" step="5" value="${qHighPct}" data-ast-c="${clauseIdx}" data-ast-where="qHigh" />
            <span class="ast-unit">%</span>
          ` : `
            <input type="number" class="ast-num" min="10" max="90" step="5" value="${qPct}" data-ast-c="${clauseIdx}" data-ast-where="q" />
            <span class="ast-unit">%</span>
          `}
        ` : ''}
      </div>
    </div>
  `;
}

function renderPreferenceRowHtml(clauseIdx, pref = { mode: 'maximize' }, rawVal = 0) {
  const mode = PREFERENCE_MODES.some((m) => m[0] === pref.mode) ? pref.mode : 'maximize';
  let paramsHtml = '';

  if (mode === 'maximize' || mode === 'minimize') {
    const fl = Number(pref.floor ?? (mode === 'maximize' ? 0.0 : 0.04)).toFixed(2);
    const ce = Number(pref.ceiling ?? 0.72).toFixed(2);
    paramsHtml = `
      <span class="ast-unit">range</span>
      <input type="number" class="ast-num-wide" step="0.05" value="${fl}" data-ast-c="${clauseIdx}" data-ast-pref="floor" title="Lower ramp threshold" />
      <span class="ast-x-sep">..</span>
      <input type="number" class="ast-num-wide" step="0.05" value="${ce}" data-ast-c="${clauseIdx}" data-ast-pref="ceiling" title="Upper ramp saturation" />
    `;
  } else if (mode === 'target') {
    const tg = Number(pref.target ?? 0.35).toFixed(2);
    const sg = Number(pref.sigma ?? 0.16).toFixed(2);
    paramsHtml = `
      <span class="ast-unit">val</span>
      <input type="number" class="ast-num-wide" step="0.05" value="${tg}" data-ast-c="${clauseIdx}" data-ast-pref="target" title="Target scalar value" />
      <span class="ast-unit">±</span>
      <input type="number" class="ast-num-wide" min="0.04" max="2.0" step="0.02" value="${sg}" data-ast-c="${clauseIdx}" data-ast-pref="sigma" title="Gaussian tolerance width" />
    `;
  } else {
    const lo = Number(pref.low ?? 0.20).toFixed(2);
    const hi = Number(pref.high ?? 0.65).toFixed(2);
    paramsHtml = `
      <span class="ast-unit">[</span>
      <input type="number" class="ast-num-wide" step="0.05" value="${lo}" data-ast-c="${clauseIdx}" data-ast-pref="low" />
      <span class="ast-x-sep">..</span>
      <input type="number" class="ast-num-wide" step="0.05" value="${hi}" data-ast-c="${clauseIdx}" data-ast-pref="high" />
      <span class="ast-unit">]</span>
    `;
  }

  return `
    <div class="ast-field-row">
      <span class="ast-row-lbl">Goal</span>
      <div class="ast-field-controls">
        <select class="ast-sel" data-ast-c="${clauseIdx}" data-ast-pref="mode" title="Selection preference response function">
          ${renderOptions(PREFERENCE_MODES, mode)}
        </select>
        ${paramsHtml}
        <button type="button" class="btn ast-fit-btn" data-ast-fit="${clauseIdx}" data-ast-raw="${Number(rawVal || 0)}" title="Calibrate goal thresholds around this specimen's current measurement (${Number(rawVal || 0).toFixed(3)})">◎ Fit</button>
      </div>
    </div>
  `;
}

export function createStarterClause(templateKind = 'correlation', index = 0) {
  let operator;
  let preference;

  switch (templateKind) {
    case 'reduce_regional':
      operator = {
        kind: 'reduce',
        stat: 'mean',
        per: 'branch',
        groupAgg: 'std',
        expr: { op: 'field', name: 'oklabChroma' },
      };
      preference = { mode: 'maximize', floor: 0.02, ceiling: 0.35 };
      break;
    case 'reduce':
      operator = {
        kind: 'reduce',
        stat: 'abs_mean',
        per: 'global',
        expr: { op: 'highpass', expr: { op: 'field', name: 'meanCurvature' }, scale: { unit: 'diameter', value: 0.12 } },
        where: { expr: { op: 'field', name: 'geodesicHeight' }, cmp: 'gt_q', q: 0.70 },
      };
      preference = { mode: 'maximize', floor: 0.03, ceiling: 0.45 };
      break;
    case 'spectral':
      operator = {
        kind: 'spectral',
        mode: 'band_concentration',
        targetBand: 4,
        expr: { op: 'field', name: 'valenceDefect' },
      };
      preference = { mode: 'maximize', floor: 0.08, ceiling: 0.55 };
      break;
    case 'domains':
      operator = {
        kind: 'domains',
        metric: 'area_balance',
        q: 0.30,
        expr: { op: 'field', name: 'epigenetic0' },
      };
      preference = { mode: 'maximize', floor: 0.08, ceiling: 0.72 };
      break;
    case 'persistence':
      operator = {
        kind: 'persistence',
        metric: 'prominent_peaks',
        expr: { op: 'field', name: 'meanCurvature' },
      };
      preference = { mode: 'target', target: 0.45, sigma: 0.18 };
      break;
    case 'distribution_match':
      operator = {
        kind: 'distribution_match',
        shape: 'bimodal',
        expr: { op: 'field', name: 'structuralMass' },
      };
      preference = { mode: 'maximize', floor: 0.10, ceiling: 0.75 };
      break;
    case 'correlation':
    default:
      operator = {
        kind: 'correlation',
        exprA: { op: 'field', name: 'luminescence' },
        exprB: { op: 'positive', expr: { op: 'field', name: 'meanCurvature' } },
      };
      preference = { mode: 'maximize', floor: 0.0, ceiling: 0.65 };
      break;
  }

  return {
    id: `c${index + 1}`,
    weight: 1.0,
    operator,
    preference,
  };
}

/**
 * Renders the complete interactive Visual Compositional AST Builder & Clause Inspector.
 */
export function renderVisualAstComposerHtml(prog, exprEval, expandedClauseSet = new Set()) {
  if (!prog || !exprEval) return '';
  const geomTag = prog.needsExtrinsic ? '3D Extrinsic + Graph' : 'Graph Intrinsic';
  const novW = Number(prog.noveltyWeight || 0);
  const divW = Number(prog.diversityWeight || 0);
  const objW = Math.max(0.12, 1 - novW - divW);
  const totW = objW + novW + divW;
  const objPct = Math.round((objW / totW) * 100);

  const clauses = prog.clauses || [];
  const results = exprEval.clauseResults || [];

  const clausesHtml = clauses.map((clause, idx) => {
    const cr = results[idx] || { valid: false, rawValue: 0, score: 0 };
    const pct = Math.round(Math.max(0, Math.min(1, cr.score || 0)) * 100);
    const wVal = Number(clause.weight ?? 1).toFixed(2);
    const rawStr = cr.valid ? Number(cr.rawValue).toFixed(3) : 'n/a';
    const desc = describeClauseHuman(clause);
    const isOpen = expandedClauseSet.has(idx);
    const op = clause.operator || { kind: 'reduce', expr: { op: 'field', name: 'meanCurvature' } };

    let opParamsHtml = '';
    if (op.kind === 'reduce') {
      const per = op.per || 'global';
      opParamsHtml = `
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="stat" title="Summary statistic">
          ${renderOptions(REDUCE_STATS, op.stat || 'mean')}
        </select>
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="per" title="Spatial grouping partition">
          ${renderOptions(PARTITIONS, per)}
        </select>
        ${per !== 'global' ? `
          <select class="ast-sel" data-ast-c="${idx}" data-ast-op="groupAgg" title="How regions are compared">
            ${renderOptions(GROUP_AGGS, op.groupAgg === 'span' ? 'range' : (op.groupAgg || 'std'))}
          </select>
        ` : ''}
      `;
    } else if (op.kind === 'spectral') {
      const mode = op.mode || 'band_concentration';
      opParamsHtml = `
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="mode">
          ${renderOptions(SPECTRAL_MODES, mode)}
        </select>
        ${mode === 'band_concentration' ? `
          <span class="ast-unit">Band</span>
          <input type="number" class="ast-num" min="1" max="8" step="1" value="${op.targetBand || 4}" data-ast-c="${idx}" data-ast-op="targetBand" title="Chebyshev Laplacian frequency band (1=macro .. 8=micro)" />
        ` : ''}
      `;
    } else if (op.kind === 'domains') {
      opParamsHtml = `
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="metric">
          ${renderOptions(DOMAIN_METRICS, op.metric || 'area_balance')}
        </select>
        <span class="ast-unit">top</span>
        <input type="number" class="ast-num" min="10" max="60" step="5" value="${Math.round((op.q || 0.30) * 100)}" data-ast-c="${idx}" data-ast-op="qPct" />
        <span class="ast-unit">%</span>
      `;
    } else if (op.kind === 'persistence') {
      opParamsHtml = `
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="metric">
          ${renderOptions(PERSISTENCE_METRICS, op.metric || 'prominent_peaks')}
        </select>
      `;
    } else if (op.kind === 'distribution_match') {
      opParamsHtml = `
        <select class="ast-sel" data-ast-c="${idx}" data-ast-op="shape">
          ${renderOptions(DIST_SHAPES, op.shape || 'bimodal')}
        </select>
      `;
    }

    const fieldsHtml = op.kind === 'correlation'
      ? `
        ${renderFieldPipelineHtml(idx, 'exprA', 'Field A', op.exprA)}
        ${renderFieldPipelineHtml(idx, 'exprB', 'Field B', op.exprB)}
      `
      : renderFieldPipelineHtml(idx, 'expr', 'Field', op.expr);

    const supportsWhere = op.kind === 'reduce' || op.kind === 'correlation';

    return `
      <details class="ast-clause" data-ast-details="${idx}" ${isOpen ? 'open' : ''}>
        <summary class="ast-clause-summary">
          <div class="ast-clause-head">
            <span class="caret">▶</span>
            <span class="ast-pill goal">${esc(desc.goalTag)}</span>
            <span class="ast-pill kind">${esc(desc.kindBadge)}</span>
            <span class="ast-human-title">${esc(desc.body)}</span>
            <div class="ast-clause-actions" onclick="event.stopPropagation()">
              <button type="button" class="ast-icon-btn" data-ast-dup="${idx}" title="Duplicate clause">⧉</button>
              <button type="button" class="ast-icon-btn" data-ast-del="${idx}" ${clauses.length <= 1 ? 'disabled' : ''} title="Remove clause">×</button>
            </div>
          </div>
          <div class="ast-bar-row" onclick="event.stopPropagation()">
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            <input class="crit-weight" type="range" min="0.1" max="2.5" step="0.05" value="${wVal}" data-clause-idx="${idx}" title="Clause weight: ${wVal}" />
            <span class="metric-num" style="text-align:right;">${rawStr} → <strong>${Number(cr.score || 0).toFixed(2)}</strong></span>
          </div>
        </summary>

        <div class="ast-editor-body">
          <div class="ast-field-row">
            <span class="ast-row-lbl">Measure</span>
            <div class="ast-field-controls">
              <select class="ast-sel" data-ast-c="${idx}" data-ast-op="kind" title="Mathematical operator family">
                ${renderOptions(OPERATOR_KINDS, op.kind)}
              </select>
              ${opParamsHtml}
            </div>
          </div>
          ${fieldsHtml}
          ${supportsWhere ? renderWhereRowHtml(idx, op.where) : ''}
          ${renderPreferenceRowHtml(idx, clause.preference, cr.rawValue)}
        </div>
      </details>
    `;
  }).join('');

  return `
    <div class="ast-box">
      <div class="ast-toolbar">
        <div class="ast-meta-left">
          <span class="ast-strat-badge">${esc(prog.strategy || 'compositional-ast')}</span>
          <span class="ast-geom-tag">${geomTag}</span>
        </div>
        <div class="ast-add-bar">
          <select id="ast-add-kind" class="ast-sel-sm" title="Choose clause template to add">
            <option value="correlation">+ A × B Relation</option>
            <option value="reduce">+ Field / Region Stat</option>
            <option value="reduce_regional">+ Branch / Tissue Contrast</option>
            <option value="spectral">+ Spectral Wavelength</option>
            <option value="domains">+ Spatial Domains</option>
            <option value="persistence">+ Peak Persistence</option>
            <option value="distribution_match">+ Distribution Shape</option>
          </select>
          <button type="button" class="btn primary" id="btn-ast-add-clause" style="padding:2px 8px; font-size:10.5px;">Add Clause</button>
        </div>
      </div>

      <div class="ast-blend-bar">
        <span title="Weighted clause objective score">Obj <strong>${Number(exprEval.objectiveScore || 0).toFixed(2)}</strong> (${objPct}%)</span>
        <label class="ast-blend-ctrl" title="16D k-NN Phenotypic Novelty weight (${novW.toFixed(2)})">
          <span>Nov ${Number(exprEval.noveltyScore || 0).toFixed(2)}</span>
          <input type="range" class="crit-weight" min="0" max="0.75" step="0.05" value="${novW}" data-ast-prog="noveltyWeight" />
        </label>
        <label class="ast-blend-ctrl" title="16D Kernel-Density Underrepresented Morphospace weight (${divW.toFixed(2)})">
          <span>Div ${Number(exprEval.diversityScore || 0).toFixed(2)}</span>
          <input type="range" class="crit-weight" min="0" max="0.75" step="0.05" value="${divW}" data-ast-prog="diversityWeight" />
        </label>
      </div>

      <div class="ast-blend-bar">
        <label class="ast-blend-ctrl" title="Soft multiplier after blending. Zero disables structural pressure.">
          <span>Organization ${Number(prog.organizationWeight || 0).toFixed(2)}</span>
          <input type="range" class="crit-weight" min="0" max="1" step="0.05" value="${Number(prog.organizationWeight || 0)}" data-ast-prog="organizationWeight" />
        </label>
        ${exprEval.organizationScore == null ? '' : `<span>Open ${exprEval.shellOpenness.toFixed(2)} · Separated ${exprEval.surfaceSeparation.toFixed(2)} · ×${exprEval.organizationFactor.toFixed(2)}</span>`}
      </div>
      ${clausesHtml}
    </div>
  `;
}

/**
 * Attaches interactive event handlers to a rendered Visual AST Composer container.
 * Every edit mutates `program` cleanly, runs `finalizeExpressionProgram`, and invokes `onProgramChanged(nextProgram)`.
 */
export function bindVisualAstComposerEvents(container, program, expandedClauseSet, onProgramChanged) {
  if (!container || !program) return;

  const commit = (markUserComposed = true) => {
    if (markUserComposed && program.strategy !== 'user-composed') {
      program.parentProgramIds = [program.id].filter(Boolean);
      program.strategy = 'user-composed';
    }
    const finalized = finalizeExpressionProgram(program);
    onProgramChanged(finalized);
  };

  // Track expanded <details> per clause
  container.querySelectorAll('details[data-ast-details]').forEach((det) => {
    det.addEventListener('toggle', () => {
      const idx = Number(det.getAttribute('data-ast-details'));
      if (det.open) expandedClauseSet.add(idx);
      else expandedClauseSet.delete(idx);
    });
  });

  // Add new clause
  container.querySelector('#btn-ast-add-clause')?.addEventListener('click', () => {
    const kindSel = container.querySelector('#ast-add-kind');
    const tpl = kindSel ? kindSel.value : 'correlation';
    const nextIdx = program.clauses.length;
    program.clauses.push(createStarterClause(tpl, nextIdx));
    expandedClauseSet.add(nextIdx);
    commit(true);
  });

  // Duplicate clause
  container.querySelectorAll('[data-ast-dup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-ast-dup'));
      const src = program.clauses[idx];
      if (!src) return;
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = `c${program.clauses.length + 1}`;
      program.clauses.splice(idx + 1, 0, copy);
      expandedClauseSet.add(idx + 1);
      commit(true);
    });
  });

  // Delete clause
  container.querySelectorAll('[data-ast-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (program.clauses.length <= 1) return;
      const idx = Number(btn.getAttribute('data-ast-del'));
      program.clauses.splice(idx, 1);
      expandedClauseSet.delete(idx);
      commit(true);
    });
  });

  // Program-level novelty / diversity weights & clause weight sliders
  container.querySelectorAll('[data-ast-prog]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const key = e.currentTarget.getAttribute('data-ast-prog');
      program[key] = Number(e.currentTarget.value);
      commit(true);
    });
  });

  container.querySelectorAll('input[data-clause-idx]').forEach((rngEl) => {
    rngEl.addEventListener('change', (e) => {
      const idx = Number(e.currentTarget.getAttribute('data-clause-idx'));
      if (program.clauses[idx]) {
        program.clauses[idx].weight = Number(e.currentTarget.value);
        commit(true);
      }
    });
  });

  // Operator kind & operator parameters
  container.querySelectorAll('[data-ast-op]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = Number(e.currentTarget.getAttribute('data-ast-c'));
      const key = e.currentTarget.getAttribute('data-ast-op');
      const clause = program.clauses[idx];
      if (!clause) return;
      const op = clause.operator;

      if (key === 'kind') {
        const newKind = e.currentTarget.value;
        const seedExpr = op.expr || op.exprA || { op: 'field', name: 'meanCurvature' };
        if (newKind === 'correlation') {
          const firstField = unpackFieldExpr(seedExpr).fieldName;
          const altField = firstField === 'oklabChroma' ? 'meanCurvature' : 'oklabChroma';
          clause.operator = {
            kind: 'correlation',
            exprA: seedExpr,
            exprB: { op: 'field', name: altField },
          };
          clause.preference = { mode: 'maximize', floor: 0.0, ceiling: 0.65 };
        } else if (newKind === 'reduce') {
          clause.operator = { kind: 'reduce', stat: 'mean', per: 'global', expr: seedExpr };
        } else if (newKind === 'spectral') {
          clause.operator = { kind: 'spectral', mode: 'band_concentration', targetBand: 4, expr: seedExpr };
          clause.preference = { mode: 'maximize', floor: 0.08, ceiling: 0.55 };
        } else if (newKind === 'domains') {
          clause.operator = { kind: 'domains', metric: 'area_balance', q: 0.30, expr: seedExpr };
          clause.preference = { mode: 'maximize', floor: 0.08, ceiling: 0.72 };
        } else if (newKind === 'persistence') {
          clause.operator = { kind: 'persistence', metric: 'prominent_peaks', expr: seedExpr };
          clause.preference = { mode: 'maximize', floor: 0.08, ceiling: 0.68 };
        } else if (newKind === 'distribution_match') {
          clause.operator = { kind: 'distribution_match', shape: 'bimodal', expr: seedExpr };
          clause.preference = { mode: 'maximize', floor: 0.10, ceiling: 0.75 };
        }
      } else if (key === 'targetBand') {
        op.targetBand = Math.max(1, Math.min(8, Number(e.currentTarget.value) || 4));
      } else if (key === 'qPct') {
        op.q = Math.max(0.08, Math.min(0.65, (Number(e.currentTarget.value) || 30) / 100));
      } else {
        op[key] = e.currentTarget.value;
        if (key === 'per' && op.per !== 'global' && !op.groupAgg) {
          op.groupAgg = 'std';
        }
      }
      commit(true);
    });
  });

  // Field pipeline edits (`expr`, `exprA`, `exprB`)
  container.querySelectorAll('[data-ast-slot]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = Number(e.currentTarget.getAttribute('data-ast-c'));
      const slot = e.currentTarget.getAttribute('data-ast-slot');
      const key = e.currentTarget.getAttribute('data-ast-key');
      const clause = program.clauses[idx];
      if (!clause?.operator) return;

      const st = unpackFieldExpr(clause.operator[slot]);
      if (key === 'temporal') {
        st.temporal = Boolean(e.currentTarget.checked);
      } else if (key === 'transform' || key === 'fieldName' || key === 'fieldNameB') {
        st[key] = e.currentTarget.value;
      } else if (key === 'scaleUnit' || key === 'smallScaleUnit' || key === 'largeScaleUnit') {
        const targetObj = key === 'smallScaleUnit' ? st.smallScale : key === 'largeScaleUnit' ? st.largeScale : st.scale;
        const nextUnit = e.currentTarget.value;
        if (targetObj.unit !== nextUnit) {
          targetObj.unit = nextUnit;
          targetObj.value = nextUnit === 'diameter' ? 0.14 : 3;
        }
      } else if (key === 'scaleVal' || key === 'smallScaleVal' || key === 'largeScaleVal') {
        const targetObj = key === 'smallScaleVal' ? st.smallScale : key === 'largeScaleVal' ? st.largeScale : st.scale;
        const num = Number(e.currentTarget.value) || 2;
        targetObj.value = targetObj.unit === 'diameter'
          ? Math.max(0.02, Math.min(0.75, num / 100))
          : Math.max(1, Math.min(24, Math.round(num)));
      }
      clause.operator[slot] = packFieldExpr(st);
      commit(true);
    });
  });

  // Conditional `where` mask edits
  container.querySelectorAll('[data-ast-where]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = Number(e.currentTarget.getAttribute('data-ast-c'));
      const key = e.currentTarget.getAttribute('data-ast-where');
      const clause = program.clauses[idx];
      if (!clause?.operator) return;
      const cur = clause.operator.where || { expr: { op: 'field', name: 'geodesicHeight' }, cmp: 'gt_q', q: 0.70 };

      if (key === 'cmp') {
        if (e.currentTarget.value === 'none') {
          delete clause.operator.where;
        } else {
          clause.operator.where = {
            expr: cur.expr || { op: 'field', name: 'geodesicHeight' },
            cmp: e.currentTarget.value,
            q: cur.q ?? 0.70,
            qLow: cur.qLow ?? 0.25,
            qHigh: cur.qHigh ?? 0.75,
          };
        }
      } else if (key === 'field') {
        cur.expr = { op: 'field', name: e.currentTarget.value };
        clause.operator.where = cur;
      } else if (key === 'q') {
        cur.q = Math.max(0.05, Math.min(0.95, (Number(e.currentTarget.value) || 70) / 100));
        clause.operator.where = cur;
      } else if (key === 'qLow') {
        cur.qLow = Math.max(0.02, Math.min(0.90, (Number(e.currentTarget.value) || 25) / 100));
        clause.operator.where = cur;
      } else if (key === 'qHigh') {
        cur.qHigh = Math.max(0.10, Math.min(0.98, (Number(e.currentTarget.value) || 75) / 100));
        clause.operator.where = cur;
      }
      commit(true);
    });
  });

  // Preference response edits + 1-click Auto-Fit to current specimen
  container.querySelectorAll('[data-ast-pref]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = Number(e.currentTarget.getAttribute('data-ast-c'));
      const key = e.currentTarget.getAttribute('data-ast-pref');
      const clause = program.clauses[idx];
      if (!clause) return;
      const pref = clause.preference || { mode: 'maximize' };

      if (key === 'mode') {
        const nextMode = e.currentTarget.value;
        if (nextMode === 'maximize') clause.preference = { mode: 'maximize', floor: 0.0, ceiling: 0.70 };
        else if (nextMode === 'minimize') clause.preference = { mode: 'minimize', floor: 0.04, ceiling: 0.72 };
        else if (nextMode === 'target') clause.preference = { mode: 'target', target: 0.35, sigma: 0.16 };
        else if (nextMode === 'interval') clause.preference = { mode: 'interval', low: 0.20, high: 0.65, margin: 0.12 };
        else if (nextMode === 'avoid') clause.preference = { mode: 'avoid', low: -0.12, high: 0.12, margin: 0.10 };
      } else {
        pref[key] = Number(e.currentTarget.value) || 0;
        clause.preference = pref;
      }
      commit(true);
    });
  });

  container.querySelectorAll('[data-ast-fit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-ast-fit'));
      const raw = Number(btn.getAttribute('data-ast-raw')) || 0;
      const clause = program.clauses[idx];
      if (!clause) return;
      const mode = clause.preference?.mode || 'maximize';
      const span = Math.max(0.18, Math.abs(raw) * 0.45);
      if (mode === 'target') {
        clause.preference = { mode: 'target', target: Number(raw.toFixed(3)), sigma: Number((span * 0.5).toFixed(2)) };
      } else if (mode === 'maximize') {
        clause.preference = { mode: 'maximize', floor: Number((raw - span * 0.5).toFixed(2)), ceiling: Number((raw + span).toFixed(2)) };
      } else if (mode === 'minimize') {
        clause.preference = { mode: 'minimize', floor: Number((raw - span).toFixed(2)), ceiling: Number((raw + span * 0.5).toFixed(2)) };
      } else {
        clause.preference = { mode, low: Number((raw - span * 0.5).toFixed(2)), high: Number((raw + span * 0.5).toFixed(2)), margin: 0.12 };
      }
      commit(true);
    });
  });
}
