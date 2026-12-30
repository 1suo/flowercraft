import { clamp, clamp01 } from './determinism.js';
import { OBSERVABLE_FIELD_SPECS } from './observableFields.js';

/**
 * Resolves either absolute cell-hop scales (`{ unit: 'hops', value: 3 }`) or
 * diameter-relative scales (`{ unit: 'diameter', value: 0.15 }`) to integer steps.
 */
export function resolveScaleSteps(scaleSpec, ctx) {
  if (typeof scaleSpec === 'number') {
    return clamp(Math.round(scaleSpec), 1, 24);
  }
  if (!scaleSpec || typeof scaleSpec !== 'object') return 2;
  if (scaleSpec.unit === 'diameter') {
    const frac = clamp(Number(scaleSpec.value) || 0.12, 0.02, 0.75);
    return clamp(Math.round(frac * Math.max(2, ctx.maxHop)), 1, 28);
  }
  return clamp(Math.round(Number(scaleSpec.value) || 2), 1, 24);
}

export function formatScaleSpec(scaleSpec) {
  if (typeof scaleSpec === 'number') return `${scaleSpec}h`;
  if (!scaleSpec) return '2h';
  if (scaleSpec.unit === 'diameter') return `${Math.round((Number(scaleSpec.value) || 0.12) * 100)}%D`;
  return `${Math.round(Number(scaleSpec.value) || 2)}h`;
}

/**
 * Lazy random-walk graph diffusion: f <- 0.5 * f + 0.5 * D^{-1} A f for `steps` steps.
 * Preserves constant fields and min/max bounds in O(steps * |E|).
 */
export function diffuseField(input, steps, ctx) {
  const V = ctx.V;
  let cur = new Float32Array(input);
  let nxt = new Float32Array(V);
  const { denseOffsets, denseNeighbors, denseDeg } = ctx;

  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < V; i++) {
      const d = denseDeg[i];
      if (d <= 0) {
        nxt[i] = cur[i];
        continue;
      }
      let sum = 0;
      for (let a = denseOffsets[i]; a < denseOffsets[i + 1]; a++) {
        sum += cur[denseNeighbors[a]];
      }
      nxt[i] = 0.5 * cur[i] + 0.5 * (sum / d);
    }
    const tmp = cur;
    cur = nxt;
    nxt = tmp;
  }
  return cur;
}

export function gradientMagnitudeField(input, ctx) {
  const V = ctx.V;
  const out = new Float32Array(V);
  const { denseOffsets, denseNeighbors, denseDeg } = ctx;
  for (let i = 0; i < V; i++) {
    const d = denseDeg[i];
    if (d <= 0) continue;
    const fi = input[i];
    let sq = 0;
    for (let a = denseOffsets[i]; a < denseOffsets[i + 1]; a++) {
      const diff = input[denseNeighbors[a]] - fi;
      sq += diff * diff;
    }
    out[i] = Math.sqrt(sq / d);
  }
  return out;
}

/**
 * Directional orientation of grad(F) relative to geodesic hop flow:
 * +1 = variation aligned along hop gradient (concentric bands / rings)
 * -1 = variation transverse across hop rings (longitudinal veins / stripes / ribs)
 */
export function directionalAnisotropyField(input, ctx) {
  const V = ctx.V;
  const out = new Float32Array(V);
  const { denseOffsets, denseNeighbors, denseHop } = ctx;
  for (let i = 0; i < V; i++) {
    const fi = input[i];
    const hi = denseHop[i];
    let parSum = 0;
    let parCnt = 0;
    let perpSum = 0;
    let perpCnt = 0;
    for (let a = denseOffsets[i]; a < denseOffsets[i + 1]; a++) {
      const nb = denseNeighbors[a];
      const df = Math.abs(input[nb] - fi);
      if (denseHop[nb] === hi) {
        perpSum += df;
        perpCnt++;
      } else {
        parSum += df;
        parCnt++;
      }
    }
    if (parCnt > 0 && perpCnt > 0) {
      const pMean = parSum / parCnt;
      const tMean = perpSum / perpCnt;
      out[i] = (pMean - tMean) / (pMean + tMean + 1e-5);
    }
  }
  return out;
}

function standardizeField(input) {
  const V = input.length;
  if (V === 0) return { norm: new Float32Array(0), mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < V; i++) sum += input[i];
  const mean = sum / V;
  let sq = 0;
  for (let i = 0; i < V; i++) {
    const d = input[i] - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / V);
  const norm = new Float32Array(V);
  if (std > 1e-6) {
    const inv = 1 / std;
    for (let i = 0; i < V; i++) norm[i] = (input[i] - mean) * inv;
  }
  return { norm, mean, std };
}

/**
 * Evaluates a composable Layer B/C vertex-field expression AST into a `Float32Array(V)`.
 */
export function evalFieldExpr(expr, ctx, memo = new Map()) {
  if (!expr) return new Float32Array(ctx.V);
  if (typeof expr === 'string') {
    return ctx.fields[expr] || new Float32Array(ctx.V);
  }
  const key = expr._cacheKey || JSON.stringify(expr);
  if (memo.has(key)) return memo.get(key);

  let res;
  switch (expr.op) {
    case 'field': {
      res = ctx.fields[expr.name] || new Float32Array(ctx.V);
      break;
    }
    case 'temporal_delta': {
      if (ctx.temporalDeltas?.[expr.name]) {
        res = ctx.temporalDeltas[expr.name];
      } else {
        const base = ctx.fields[expr.name] || new Float32Array(ctx.V);
        const sm = diffuseField(base, resolveScaleSteps({ unit: 'diameter', value: 0.2 }, ctx), ctx);
        res = new Float32Array(ctx.V);
        for (let i = 0; i < ctx.V; i++) res[i] = base[i] - sm[i];
      }
      break;
    }
    case 'positive': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = a[i] > 0 ? a[i] : 0;
      break;
    }
    case 'negative': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = a[i] < 0 ? -a[i] : 0;
      break;
    }
    case 'abs': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = Math.abs(a[i]);
      break;
    }
    case 'diffuse': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = diffuseField(a, resolveScaleSteps(expr.scale, ctx), ctx);
      break;
    }
    case 'highpass': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      const low = diffuseField(a, resolveScaleSteps(expr.scale, ctx), ctx);
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = a[i] - low[i];
      break;
    }
    case 'bandpass': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      const s1 = resolveScaleSteps(expr.scaleLo ?? expr.smallScale, ctx);
      const s2 = Math.max(s1 + 1, resolveScaleSteps(expr.scaleHi ?? expr.largeScale, ctx));
      const hi = diffuseField(a, s1, ctx);
      const lo = diffuseField(a, s2, ctx);
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = hi[i] - lo[i];
      break;
    }
    case 'gradient': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = gradientMagnitudeField(a, ctx);
      break;
    }
    case 'anisotropy': {
      const a = evalFieldExpr(expr.arg ?? expr.expr, ctx, memo);
      res = directionalAnisotropyField(a, ctx);
      break;
    }
    case 'product': {
      const a = standardizeField(evalFieldExpr(expr.argA ?? expr.exprA, ctx, memo)).norm;
      const b = standardizeField(evalFieldExpr(expr.argB ?? expr.exprB, ctx, memo)).norm;
      res = new Float32Array(ctx.V);
      for (let i = 0; i < ctx.V; i++) res[i] = clamp(a[i] * b[i], -4, 4);
      break;
    }
    default:
      res = new Float32Array(ctx.V);
  }

  memo.set(key, res);
  return res;
}

export function formatFieldExpr(expr) {
  if (!expr) return '0';
  if (typeof expr === 'string') return expr;
  const inner = expr.arg ?? expr.expr;
  switch (expr.op) {
    case 'field': return expr.name;
    case 'temporal_delta': return `Δt(${expr.name})`;
    case 'positive': return `pos(${formatFieldExpr(inner)})`;
    case 'negative': return `neg(${formatFieldExpr(inner)})`;
    case 'abs': return `abs(${formatFieldExpr(inner)})`;
    case 'diffuse': return `smooth(${formatFieldExpr(inner)}, ${formatScaleSpec(expr.scale)})`;
    case 'highpass': return `rough(${formatFieldExpr(inner)}, ${formatScaleSpec(expr.scale)})`;
    case 'bandpass': return `band(${formatFieldExpr(inner)}, ${formatScaleSpec(expr.scaleLo ?? expr.smallScale)}..${formatScaleSpec(expr.scaleHi ?? expr.largeScale)})`;
    case 'gradient': return `grad(${formatFieldExpr(inner)})`;
    case 'anisotropy': return `aniso(${formatFieldExpr(inner)})`;
    case 'product': return `(${formatFieldExpr(expr.argA ?? expr.exprA)} × ${formatFieldExpr(expr.argB ?? expr.exprB)})`;
    default: return expr.op || '?';
  }
}

function quantileSorted(sorted, q) {
  if (!sorted.length) return 0;
  const pos = clamp01(q) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  const t = pos - lo;
  return sorted[lo] * (1 - t) + sorted[hi] * t;
}

/**
 * Evaluates a conditional `where` mask into `{ mask: Uint8Array(V), count, support }`.
 */
export function evalWhereMask(whereSpec, ctx, memo) {
  const V = ctx.V;
  if (!whereSpec) {
    const all = new Uint8Array(V).fill(1);
    return { mask: all, count: V, support: 1 };
  }
  const f = evalFieldExpr(whereSpec.expr, ctx, memo);
  const mask = new Uint8Array(V);
  let count = 0;

  if (whereSpec.cmp === 'gt_q' || whereSpec.cmp === 'lt_q') {
    const q = clamp(Number(whereSpec.q) || 0.5, 0.05, 0.95);
    const sorted = Float32Array.from(f).sort();
    const thresh = quantileSorted(sorted, q);
    for (let i = 0; i < V; i++) {
      const keep = whereSpec.cmp === 'gt_q' ? f[i] >= thresh : f[i] <= thresh;
      if (keep) {
        mask[i] = 1;
        count++;
      }
    }
  } else if (whereSpec.cmp === 'between_q') {
    const sorted = Float32Array.from(f).sort();
    const lo = quantileSorted(sorted, clamp(Number(whereSpec.qLow) || 0.25, 0.02, 0.90));
    const hi = quantileSorted(sorted, clamp(Number(whereSpec.qHigh) || 0.75, 0.10, 0.98));
    for (let i = 0; i < V; i++) {
      if (f[i] >= lo && f[i] <= hi) {
        mask[i] = 1;
        count++;
      }
    }
  } else if (whereSpec.cmp === 'top_q' || whereSpec.cmp === 'bot_q') {
    const q = clamp(Number(whereSpec.q) || 0.25, 0.05, 0.90);
    const sorted = Float32Array.from(f).sort();
    const thresh = whereSpec.cmp === 'top_q'
      ? quantileSorted(sorted, 1 - q)
      : quantileSorted(sorted, q);
    for (let i = 0; i < V; i++) {
      const keep = whereSpec.cmp === 'top_q' ? f[i] >= thresh : f[i] <= thresh;
      if (keep) {
        mask[i] = 1;
        count++;
      }
    }
  } else if (whereSpec.cmp === 'between') {
    const lo = Number(whereSpec.lo) || 0;
    const hi = Number(whereSpec.hi) || 1;
    for (let i = 0; i < V; i++) {
      if (f[i] >= lo && f[i] <= hi) {
        mask[i] = 1;
        count++;
      }
    }
  } else {
    const val = Number(whereSpec.value) || 0;
    const isGt = whereSpec.cmp !== 'lt';
    for (let i = 0; i < V; i++) {
      if (isGt ? f[i] > val : f[i] < val) {
        mask[i] = 1;
        count++;
      }
    }
  }

  return {
    mask,
    count,
    support: V > 0 ? count / V : 0,
  };
}

export function formatWhereSpec(whereSpec) {
  if (!whereSpec) return '';
  const e = formatFieldExpr(whereSpec.expr);
  if (whereSpec.cmp === 'gt_q') return `${e}≥Q${Math.round((whereSpec.q || 0.5) * 100)}`;
  if (whereSpec.cmp === 'lt_q') return `${e}≤Q${Math.round((whereSpec.q || 0.5) * 100)}`;
  if (whereSpec.cmp === 'between_q') return `${e}∈[Q${Math.round((whereSpec.qLow || 0.25) * 100)},Q${Math.round((whereSpec.qHigh || 0.75) * 100)}]`;
  if (whereSpec.cmp === 'top_q') return `top${Math.round((whereSpec.q || 0.25) * 100)}%(${e})`;
  if (whereSpec.cmp === 'bot_q') return `bot${Math.round((whereSpec.q || 0.25) * 100)}%(${e})`;
  if (whereSpec.cmp === 'between') return `${e}∈[${whereSpec.lo},${whereSpec.hi}]`;
  return `${e}${whereSpec.cmp === 'lt' ? '<' : '>'}${whereSpec.value}`;
}

function summarizeSample(values, stat) {
  const n = values.length;
  if (n === 0) return 0;
  let sum = 0;
  let absSum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
    absSum += Math.abs(values[i]);
  }
  const mean = sum / n;
  if (stat === 'mean') return mean;
  if (stat === 'abs_mean') return absSum / n;

  let m2 = 0;
  let m3 = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i] - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
  }
  const std = Math.sqrt(m2 / n);
  if (stat === 'std') return std;
  if (stat === 'skew') return std > 1e-5 ? clamp((m3 / n) / (std * std * std), -4, 4) : 0;

  const sorted = Float32Array.from(values).sort();
  if (stat === 'q90' || stat === 'top_decile') return quantileSorted(sorted, 0.90);
  if (stat === 'iqr') return quantileSorted(sorted, 0.75) - quantileSorted(sorted, 0.25);
  return mean;
}

/**
 * Exact Chebyshev Graph-Laplacian Spectral Energy Profile (orders m = 1..8)
 * on L_tilde = -D^{-1/2} A D^{-1/2} whose eigenvalues lie strictly in [-1, 1].
 * Runs in O(8 * |E|) with zero matrix storage.
 */
export function computeChebyshevSpectrum(field, ctx, order = 8) {
  const V = ctx.V;
  const { norm, std } = standardizeField(field);
  if (V < 8 || std < 1e-5) {
    return { valid: false, energies: new Float32Array(order + 1), totalEnergy: 0 };
  }

  const { denseOffsets, denseNeighbors, invSqrtDeg } = ctx;
  const applyLTilde = (src, dst) => {
    for (let i = 0; i < V; i++) {
      const si = invSqrtDeg[i];
      if (si === 0) {
        dst[i] = 0;
        continue;
      }
      let acc = 0;
      for (let a = denseOffsets[i]; a < denseOffsets[i + 1]; a++) {
        const nb = denseNeighbors[a];
        acc += invSqrtDeg[nb] * src[nb];
      }
      dst[i] = -si * acc;
    }
  };

  let tPrev = norm;
  let tCur = new Float32Array(V);
  applyLTilde(tPrev, tCur);

  const energies = new Float32Array(order + 1);
  const dotSelf = (arr) => {
    let s = 0;
    for (let i = 0; i < V; i++) s += arr[i] * arr[i];
    return s / V;
  };
  energies[0] = dotSelf(tPrev);
  energies[1] = dotSelf(tCur);

  let tNext = new Float32Array(V);
  const tmp = new Float32Array(V);
  for (let m = 2; m <= order; m++) {
    applyLTilde(tCur, tmp);
    for (let i = 0; i < V; i++) {
      tNext[i] = 2 * tmp[i] - tPrev[i];
    }
    energies[m] = dotSelf(tNext);
    tPrev = tCur;
    tCur = tNext;
    tNext = new Float32Array(V);
  }

  let total = 0;
  for (let m = 1; m <= order; m++) total += energies[m];
  return { valid: total > 1e-6, energies, totalEnergy: total };
}

/**
 * 0D Super-Level Union-Find Topological Persistence Diagram on the graph.
 * Measures structurally prominent peaks across all thresholds without fixed cutoffs.
 */
export function computeSuperlevelPersistence(field, ctx) {
  const V = ctx.V;
  if (V < 8) return { valid: false, prominentPeaks: 0, persistenceEntropy: 0 };

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < V; i++) {
    if (field[i] < minV) minV = field[i];
    if (field[i] > maxV) maxV = field[i];
  }
  const span = maxV - minV;
  if (span < 1e-5) return { valid: false, prominentPeaks: 0, persistenceEntropy: 0 };

  const order = Array.from({ length: V }, (_, i) => i).sort((a, b) => field[b] - field[a]);
  const parent = new Int32Array(V).fill(-1);
  const compSize = new Int32Array(V);
  const birth = new Float32Array(V);
  const active = new Uint8Array(V);
  const minPeakSupport = Math.max(4, Math.min(28, Math.round(V * 0.012)));
  const bars = [];

  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (c !== r) {
      const nxt = parent[c];
      parent[c] = r;
      c = nxt;
    }
    return r;
  };

  const { denseOffsets, denseNeighbors } = ctx;
  for (let idx = 0; idx < V; idx++) {
    const u = order[idx];
    const val = field[u];
    parent[u] = u;
    compSize[u] = 1;
    birth[u] = val;
    active[u] = 1;

    for (let a = denseOffsets[u]; a < denseOffsets[u + 1]; a++) {
      const nb = denseNeighbors[a];
      if (!active[nb]) continue;
      const ru = find(u);
      const rnb = find(nb);
      if (ru === rnb) continue;
      // Elder rule: older (higher birth) component survives; younger dies at `val`.
      // Only record bars backed by at least `minPeakSupport` vertices so 1–3 cell surface
      // pimples on compressed balls cannot impersonate macro topological organs/peaks.
      if (birth[ru] >= birth[rnb]) {
        const pers = (birth[rnb] - val) / span;
        if (pers > 0.02 && compSize[rnb] >= minPeakSupport) bars.push(pers);
        parent[rnb] = ru;
        compSize[ru] += compSize[rnb];
      } else {
        const pers = (birth[ru] - val) / span;
        if (pers > 0.02 && compSize[ru] >= minPeakSupport) bars.push(pers);
        parent[ru] = rnb;
        compSize[rnb] += compSize[ru];
      }
    }
  }
  // Global component bar = 1.0
  bars.push(1.0);

  let prominent = 0;
  let barSum = 0;
  for (const b of bars) {
    if (b >= 0.18) prominent++;
    barSum += b;
  }
  let ent = 0;
  for (const b of bars) {
    const p = b / barSum;
    if (p > 0) ent -= p * Math.log(p);
  }
  const normEnt = bars.length > 1 ? ent / Math.log(bars.length) : 0;
  return {
    valid: true,
    prominentPeaks: clamp01((prominent - 1) / 8),
    persistenceEntropy: clamp01(normEnt),
  };
}

/**
 * Evaluates a Layer C scalar operator node (`reduce`, `correlation`, `spectral`,
 * `domains`, `persistence`, `distribution_match`) into `{ valid, value }`.
 */
export function evalScalarOperator(opNode, ctx, memo = new Map()) {
  const V = ctx.V;
  if (!opNode || V < 12) return { valid: false, value: 0 };

  switch (opNode.kind) {
    case 'reduce': {
      const f = evalFieldExpr(opNode.expr, ctx, memo);
      const maskRes = evalWhereMask(opNode.where, ctx, memo);
      // Reject degenerate empty/near-empty or 100%-trivial conditional masks
      if (opNode.where && (maskRes.count < Math.max(6, V * 0.035) || maskRes.support > 0.985)) {
        return { valid: false, value: 0 };
      }
      const per = opNode.per || 'global';
      const stat = opNode.stat || 'mean';

      if (per === 'global') {
        const vals = [];
        for (let i = 0; i < V; i++) {
          if (maskRes.mask[i]) vals.push(f[i]);
        }
        return { valid: vals.length >= 6, value: summarizeSample(vals, stat) };
      }

      const part = ctx.partitions[per] || ctx.partitions.band;
      const buckets = new Map();
      for (let i = 0; i < V; i++) {
        if (!maskRes.mask[i]) continue;
        const g = part[i];
        let arr = buckets.get(g);
        if (!arr) {
          arr = [];
          buckets.set(g, arr);
        }
        arr.push(f[i]);
      }
      const groupStats = [];
      for (const arr of buckets.values()) {
        if (arr.length >= 4) groupStats.push(summarizeSample(arr, stat));
      }
      if (groupStats.length < 2) return { valid: false, value: 0 };

      const groupAgg = opNode.groupAgg || 'std';
      if (groupAgg === 'span' || groupAgg === 'range') {
        return { valid: true, value: Math.max(...groupStats) - Math.min(...groupStats) };
      }
      if (groupAgg === 'mean') {
        return { valid: true, value: summarizeSample(groupStats, 'mean') };
      }
      // std across groups (square root of variance for linear scale comparability)
      return { valid: true, value: summarizeSample(groupStats, 'std') };
    }

    case 'correlation': {
      const a = evalFieldExpr(opNode.exprA, ctx, memo);
      const b = evalFieldExpr(opNode.exprB, ctx, memo);
      const maskRes = evalWhereMask(opNode.where, ctx, memo);
      if (opNode.where && (maskRes.count < Math.max(8, V * 0.04) || maskRes.support > 0.985)) {
        return { valid: false, value: 0 };
      }
      const n = maskRes.count;
      if (n < 8) return { valid: false, value: 0 };

      let meanA = 0;
      let meanB = 0;
      for (let i = 0; i < V; i++) {
        if (!maskRes.mask[i]) continue;
        meanA += a[i];
        meanB += b[i];
      }
      meanA /= n;
      meanB /= n;

      let cov = 0;
      let varA = 0;
      let varB = 0;
      for (let i = 0; i < V; i++) {
        if (!maskRes.mask[i]) continue;
        const da = a[i] - meanA;
        const db = b[i] - meanB;
        cov += da * db;
        varA += da * da;
        varB += db * db;
      }
      if (varA < 1e-6 * n || varB < 1e-6 * n) {
        return { valid: false, value: 0 };
      }
      const r = clamp(cov / Math.sqrt(varA * varB), -1, 1);
      return { valid: true, value: r };
    }

    case 'spectral': {
      const f = evalFieldExpr(opNode.expr, ctx, memo);
      const spec = computeChebyshevSpectrum(f, ctx, 8);
      if (!spec.valid) return { valid: false, value: 0 };
      const { energies, totalEnergy } = spec;

      if (opNode.mode === 'band_concentration') {
        const b = clamp(Math.round(opNode.targetBand || 4), 1, 8);
        const bandE = (energies[b] + 0.45 * ((energies[b - 1] || 0) + (energies[b + 1] || 0))) / totalEnergy;
        return { valid: true, value: clamp01(bandE) };
      }
      if (opNode.mode === 'high_freq_ratio') {
        const hi = (energies[6] + energies[7] + energies[8]) / totalEnergy;
        return { valid: true, value: clamp01(hi) };
      }
      if (opNode.mode === 'spectral_entropy') {
        let ent = 0;
        for (let m = 1; m <= 8; m++) {
          const p = energies[m] / totalEnergy;
          if (p > 1e-6) ent -= p * Math.log(p);
        }
        return { valid: true, value: clamp01(ent / Math.log(8)) };
      }
      // mid_band_energy (meso-scale repeated patterning)
      const mid = (energies[3] + energies[4] + energies[5]) / totalEnergy;
      return { valid: true, value: clamp01(mid) };
    }

    case 'domains': {
      const f = evalFieldExpr(opNode.expr, ctx, memo);
      const { std } = standardizeField(f);
      if (std < 1e-5) return { valid: false, value: 0 };

      const q = clamp(Number(opNode.q) || 0.30, 0.08, 0.65);
      const sorted = Float32Array.from(f).sort();
      const thresh = quantileSorted(sorted, 1 - q);
      const active = new Uint8Array(V);
      let activeTotal = 0;
      for (let i = 0; i < V; i++) {
        if (f[i] >= thresh) {
          active[i] = 1;
          activeTotal++;
        }
      }
      if (activeTotal < 6 || activeTotal > V * 0.92) return { valid: false, value: 0 };

      const visited = new Uint8Array(V);
      const queue = new Int32Array(V);
      const minDomSize = Math.max(4, Math.floor(V * 0.012));
      const sizes = [];
      let boundaryEdges = 0;
      let incidentEdges = 0;
      const { denseOffsets, denseNeighbors } = ctx;

      for (let i = 0; i < V; i++) {
        if (!active[i] || visited[i]) continue;
        let head = 0;
        let tail = 0;
        queue[tail++] = i;
        visited[i] = 1;
        while (head < tail) {
          const cur = queue[head++];
          for (let a = denseOffsets[cur]; a < denseOffsets[cur + 1]; a++) {
            const nb = denseNeighbors[a];
            incidentEdges++;
            if (!active[nb]) {
              boundaryEdges++;
            } else if (!visited[nb]) {
              visited[nb] = 1;
              queue[tail++] = nb;
            }
          }
        }
        if (tail >= minDomSize) sizes.push(tail);
      }

      if (sizes.length === 0) return { valid: false, value: 0 };
      if (opNode.metric === 'count_norm') {
        return { valid: true, value: clamp01(sizes.length / 8) };
      }
      if (opNode.metric === 'compactness') {
        const comp = incidentEdges > 0 ? clamp01(1 - boundaryEdges / incidentEdges) : 0;
        return { valid: true, value: comp };
      }
      // area_balance across domains
      const sumS = sizes.reduce((s, x) => s + x, 0);
      let ent = 0;
      for (const sz of sizes) {
        const p = sz / sumS;
        if (p > 0) ent -= p * Math.log(p);
      }
      const balance = sizes.length > 1 ? (ent / Math.log(Math.min(8, sizes.length))) * clamp01((sizes.length - 1) / 3) : 0;
      return { valid: true, value: clamp01(balance) };
    }

    case 'persistence': {
      const f = evalFieldExpr(opNode.expr, ctx, memo);
      const pers = computeSuperlevelPersistence(f, ctx);
      if (!pers.valid) return { valid: false, value: 0 };
      return {
        valid: true,
        value: opNode.metric === 'persistence_entropy' ? pers.persistenceEntropy : pers.prominentPeaks,
      };
    }

    case 'distribution_match': {
      const f = evalFieldExpr(opNode.expr, ctx, memo);
      const { norm, std } = standardizeField(f);
      if (std < 1e-5) return { valid: false, value: 0 };
      const sorted = Float32Array.from(norm).sort();
      const q10 = quantileSorted(sorted, 0.10);
      const q25 = quantileSorted(sorted, 0.25);
      const q50 = quantileSorted(sorted, 0.50);
      const q75 = quantileSorted(sorted, 0.75);
      const q90 = quantileSorted(sorted, 0.90);
      const iqr = Math.max(1e-4, q75 - q25);
      const tailRatio = (q90 - q10) / iqr; // Gaussian ~ 1.90, bimodal ~ 1.15, heavy-tail > 2.6

      if (opNode.shape === 'bimodal') {
        // Sarle's bimodality proxy: wide IQR relative to tails + low center density
        const score = clamp01((2.1 - tailRatio) / 1.0) * clamp01(1 - Math.abs(q50) * 0.5);
        return { valid: true, value: score };
      }
      if (opNode.shape === 'heavy_tail') {
        return { valid: true, value: clamp01((tailRatio - 1.85) / 1.5) };
      }
      // uniform
      return { valid: true, value: Math.exp(-Math.pow((tailRatio - 1.60) / 0.45, 2)) };
    }

    default:
      return { valid: false, value: 0 };
  }
}

export function formatScalarOperator(opNode) {
  if (!opNode) return '?';
  switch (opNode.kind) {
    case 'reduce': {
      const e = formatFieldExpr(opNode.expr);
      const w = opNode.where ? `, where=${formatWhereSpec(opNode.where)}` : '';
      if (opNode.per && opNode.per !== 'global') {
        return `${opNode.groupAgg || 'std'}(${opNode.stat || 'mean'}(${e}, per=${opNode.per}${w}))`;
      }
      return `${opNode.stat || 'mean'}(${e}${w})`;
    }
    case 'correlation': {
      const w = opNode.where ? `, where=${formatWhereSpec(opNode.where)}` : '';
      return `corr(${formatFieldExpr(opNode.exprA)}, ${formatFieldExpr(opNode.exprB)}${w})`;
    }
    case 'spectral':
      return `spectrum_${opNode.mode || 'mid'}(${formatFieldExpr(opNode.expr)}${opNode.targetBand ? `, b=${opNode.targetBand}` : ''})`;
    case 'domains':
      return `domains_${opNode.metric || 'balance'}(${formatFieldExpr(opNode.expr)}, top=${Math.round((opNode.q || 0.3) * 100)}%)`;
    case 'persistence':
      return `persistence_${opNode.metric || 'peaks'}(${formatFieldExpr(opNode.expr)})`;
    case 'distribution_match':
      return `dist_${opNode.shape || 'bimodal'}(${formatFieldExpr(opNode.expr)})`;
    default:
      return opNode.kind;
  }
}

/**
 * Inspects an operator/program AST to determine all referenced primary field names,
 * families, and whether extrinsic 3D XPBD settling is required.
 */
export function collectReferencedFields(node, out = new Set()) {
  if (!node || typeof node !== 'object') {
    if (typeof node === 'string' && OBSERVABLE_FIELD_SPECS[node]) out.add(node);
    return out;
  }
  if ((node.op === 'field' || node.op === 'temporal_delta') && OBSERVABLE_FIELD_SPECS[node.name]) {
    out.add(node.name);
  }
  for (const val of Object.values(node)) {
    if (Array.isArray(val)) {
      for (const item of val) collectReferencedFields(item, out);
    } else if (val && typeof val === 'object') {
      collectReferencedFields(val, out);
    }
  }
  return out;
}

export function astNeedsExtrinsicGeometry(node) {
  const fields = collectReferencedFields(node);
  for (const name of fields) {
    if (OBSERVABLE_FIELD_SPECS[name]?.extrinsic) return true;
  }
  return false;
}
