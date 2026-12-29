import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { forageWildGenotype } from '../src/data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { measureProtoOrganDifferentiation } from '../src/flower/cellDifferentiation.js';
import { Flower } from '../src/flower/flower.js';
import { Genotype } from '../src/flower/genotype.js';
import { extractEmergentObservables } from '../src/flower/observables.js';

function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * Pure graph-topology regularity & smoothness metrics computed directly from
 * the Flower's live triangular hypergraph (zero botanical hardcoding).
 */
function measureMeshTopology(hypergraph) {
  const V = hypergraph.vertexSet.size;
  if (V < 6) {
    return {
      vertexCount: V,
      degree6Fraction: 0,
      deg5to7Fraction: 0,
      outlierFraction: 1,
      meanValenceJump: 4,
      deg6Grid: 0,
      valenceFlow: 0,
      lobeBranching: 0,
      contourSculpt: 0,
      ringSymmetry: 0,
      lobeCount: 0,
      maxHop: 0,
      topologyScore: 0,
    };
  }

  const { edgePairs, edgeCount, degrees, adjOffsets, adjTargets } = hypergraph.getUndirectedEdgeTable();
  let deg6 = 0;
  let deg5to7 = 0;
  let outliers = 0;
  for (const vId of hypergraph.vertexSet) {
    const d = degrees[vId] || 0;
    if (d === 6) deg6++;
    if (d >= 5 && d <= 7) deg5to7++;
    if (d <= 4 || d >= 8) outliers++;
  }

  let totalJump = 0;
  let steepCliffs = 0;
  for (let e = 0; e < edgeCount; e++) {
    const d1 = degrees[edgePairs[e * 2]] || 6;
    const d2 = degrees[edgePairs[e * 2 + 1]] || 6;
    const jump = Math.abs(d1 - d2);
    totalJump += jump;
    if (jump >= 3) steepCliffs++;
  }

  const degree6Fraction = deg6 / V;
  const deg5to7Fraction = deg5to7 / V;
  const outlierFraction = outliers / V;
  const meanValenceJump = edgeCount > 0 ? totalJump / edgeCount : 0;
  const steepFraction = edgeCount > 0 ? steepCliffs / edgeCount : 0;

  const valenceFlow = clamp01(1 - meanValenceJump / 1.8);
  const cliffFree = clamp01(1 - steepFraction * 12);
  const outlierFree = clamp01(1 - outlierFraction * 5);
  const deg6Grid = clamp01(degree6Fraction * 0.50 + deg5to7Fraction * 0.25 + outlierFree * 0.15 + cliffFree * 0.10);

  // Pure graph-morphology from root-distance shells (zero 3D size/height proxies)
  const distArr = hypergraph.computeRootDistanceArray();
  let maxHop = 0;
  for (const vId of hypergraph.vertexSet) {
    const d = distArr[vId];
    if (d >= 0 && d < 1e8 && d > maxHop) maxHop = d;
  }

  const shellCounts = new Int32Array(maxHop + 1);
  for (const vId of hypergraph.vertexSet) {
    const d = distArr[vId];
    if (d >= 0 && d <= maxHop) shellCounts[d]++;
  }

  // 1. Contour sculpting: non-monotonic shell-width modulation (waists, necks, flared crowns)
  let waistProminence = 0;
  let signChanges = 0;
  let prevDir = 0;
  const maxShell = Math.max(1, ...shellCounts);
  for (let h = 2; h < maxHop - 1; h++) {
    const prev = shellCounts[h - 1];
    const cur = shellCounts[h];
    const next = shellCounts[h + 1];
    const dir = next - prev;
    if (Math.abs(dir) > maxShell * 0.04) {
      const s = dir > 0 ? 1 : -1;
      if (prevDir !== 0 && s !== prevDir) signChanges++;
      prevDir = s;
    }
    if (cur < prev && cur < next) {
      const dip = (Math.min(prev, next) - cur) / Math.max(1, Math.max(prev, next));
      if (dip > waistProminence) waistProminence = dip;
    }
  }
  const elongation = maxHop > 0 ? clamp01((maxHop / Math.sqrt(V)) / 0.85) : 0;
  const contourSculpt = clamp01(
    clamp01(waistProminence * 2.4) * 0.45
      + clamp01(signChanges / 4) * 0.30
      + elongation * 0.25,
  );

  // 2. Topological lobe/branch tips: local maxima in root-distance graph (>= 2-hop neighborhood)
  const tipCandidates = [];
  for (const vId of hypergraph.vertexSet) {
    const d = distArr[vId];
    if (d < Math.max(4, Math.floor(maxHop * 0.35))) continue;
    let isLocalMax = true;
    const start = adjOffsets[vId];
    const end = adjOffsets[vId + 1];
    for (let a = start; a < end; a++) {
      if (distArr[adjTargets[a]] > d) {
        isLocalMax = false;
        break;
      }
    }
    if (isLocalMax) tipCandidates.push({ vId, d });
  }
  tipCandidates.sort((a, b) => b.d - a.d);

  // Cluster nearby tip vertices into distinct topological lobes (>= 3 hops apart)
  const lobes = [];
  const claimed = new Set();
  for (const cand of tipCandidates) {
    if (claimed.has(cand.vId)) continue;
    lobes.push(cand);
    // Mark 3-hop ball around this lobe tip as claimed
    const q = [{ id: cand.vId, step: 0 }];
    claimed.add(cand.vId);
    while (q.length) {
      const { id, step } = q.shift();
      if (step >= 3) continue;
      for (let a = adjOffsets[id]; a < adjOffsets[id + 1]; a++) {
        const nId = adjTargets[a];
        if (!claimed.has(nId)) {
          claimed.add(nId);
          q.push({ id: nId, step: step + 1 });
        }
      }
    }
  }
  const lobeCount = lobes.length;
  // Sweet spot: 3..9 distinct topological lobes/branches (not 1 blob, not 40 noisy spikes)
  const lobeBranching = lobeCount < 2
    ? 0
    : lobeCount <= 9
      ? clamp01((lobeCount - 1) / 5)
      : clamp01(1 - (lobeCount - 9) / 18);

  // 3. Ring / multi-lobe symmetry: consistency of lobe depths (balanced whorl/crown of similar-length branches)
  let ringSymmetry = 0;
  if (lobeCount >= 2 && maxHop > 0) {
    const meanD = lobes.reduce((s, l) => s + l.d, 0) / lobeCount;
    const variance = lobes.reduce((s, l) => s + (l.d - meanD) ** 2, 0) / lobeCount;
    const cv = Math.sqrt(variance) / Math.max(1, meanD);
    const depthUniformity = clamp01(1 - cv * 2.2);
    const whorlBonus = (lobeCount === 3 || lobeCount === 4 || lobeCount === 5 || lobeCount === 6) ? 1.0 : 0.72;
    ringSymmetry = clamp01(depthUniformity * whorlBonus);
  }

  const topologyScore = clamp01(deg6Grid * 0.65 + valenceFlow * 0.35);

  return {
    vertexCount: V,
    degree6Fraction: Number(degree6Fraction.toFixed(4)),
    deg5to7Fraction: Number(deg5to7Fraction.toFixed(4)),
    outlierFraction: Number(outlierFraction.toFixed(4)),
    meanValenceJump: Number(meanValenceJump.toFixed(4)),
    deg6Grid: Number(deg6Grid.toFixed(4)),
    valenceFlow: Number(valenceFlow.toFixed(4)),
    lobeBranching: Number(lobeBranching.toFixed(4)),
    contourSculpt: Number(contourSculpt.toFixed(4)),
    ringSymmetry: Number(ringSymmetry.toFixed(4)),
    lobeCount,
    maxHop,
    topologyScore: Number(topologyScore.toFixed(4)),
  };
}

const DEFAULT_CRITERIA_WEIGHTS = {
  deg6Grid: 0.22,
  valenceFlow: 0.12,
  organCoherence: 0.18,
  organAreas: 0.12,
  organBalance: 0.10,
  organContrast: 0.08,
  lobeBranching: 0.06,
  contourSculpt: 0.06,
  ringSymmetry: 0.03,
  chromaticSpan: 0.03,
};

function buildWorkerCriteriaProfile(workerIndex, seed) {
  const prng = new DeterministicRng(`criteria-pure:${seed}:${workerIndex}`);
  // Pure structural, topological, proto-organ, and chromatic criteria (zero size/height/mass/vitality)
  const raw = {
    deg6Grid: 0.10 + prng.next() * 0.32,
    valenceFlow: prng.chance(0.70) ? prng.next() * 0.24 : 0,
    organCoherence: 0.10 + prng.next() * 0.32,
    organAreas: prng.chance(0.75) ? prng.next() * 0.30 : 0,
    organBalance: prng.chance(0.70) ? prng.next() * 0.26 : 0,
    organContrast: prng.chance(0.70) ? prng.next() * 0.28 : 0,
    lobeBranching: prng.chance(0.65) ? prng.next() * 0.34 : 0,
    contourSculpt: prng.chance(0.65) ? prng.next() * 0.32 : 0,
    ringSymmetry: prng.chance(0.60) ? prng.next() * 0.30 : 0,
    chromaticSpan: prng.chance(0.65) ? prng.next() * 0.28 : 0,
  };
  const total = Object.values(raw).reduce((s, v) => s + v, 0);
  const weights = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v > 0) weights[k] = Number((v / total).toFixed(4));
  }
  const top2 = Object.entries(weights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k]) => k)
    .join('+');
  return { id: `rand(${top2})`, weights };
}

function evaluateCandidate({ genotype, context, evalAge, maxVertices, physicsSteps, criteriaProfile }) {
  const ctxRuntime = normalizeContext(context);
  const flw = new Flower({
    genotype,
    context: ctxRuntime,
    maxVertices,
  });
  flw.grow(evalAge, {
    terraceLight: 0.88,
    terraceMoisture: 0.9,
    physicsStepsPerGrow: physicsSteps,
  });

  const obs = extractEmergentObservables(flw, ctxRuntime);
  const topo = measureMeshTopology(flw.hypergraph);
  const diff = measureProtoOrganDifferentiation(flw);
  // Survival gate only (not a score)
  if (!obs.metabolic.viable || topo.vertexCount < 200) {
    return {
      viable: false,
      score: 0,
      observables: obs,
      topology: topo,
      differentiation: diff,
    };
  }

  const organAreasScore = diff.protoOrganCount < 2
    ? 0
    : diff.protoOrganCount <= 10
      ? clamp01((diff.protoOrganCount - 1) / 5)
      : clamp01(1 - (diff.protoOrganCount - 10) / 18);

  const chromaticSpan = clamp01(
    clamp01((obs.optics?.colorVariance || 0) * 6.5) * 0.60
      + clamp01(obs.optics?.spectralPurity || 0) * 0.40,
  );

  const metrics = {
    deg6Grid: topo.deg6Grid,
    valenceFlow: topo.valenceFlow,
    organCoherence: clamp01(diff.spatialCoherence * 0.60 + diff.macroDomainCoverage * 0.40),
    organAreas: organAreasScore,
    organBalance: diff.balanceEntropy,
    organContrast: diff.meanContrast,
    lobeBranching: topo.lobeBranching,
    contourSculpt: topo.contourSculpt,
    ringSymmetry: topo.ringSymmetry,
    chromaticSpan,
  };

  const w = criteriaProfile?.weights || DEFAULT_CRITERIA_WEIGHTS;
  let scoreSum = 0;
  let wSum = 0;
  for (const [k, weight] of Object.entries(w)) {
    scoreSum += (metrics[k] ?? 0) * weight;
    wSum += weight;
  }
  const score = Number((wSum > 0 ? scoreSum / wSum : 0).toFixed(4));

  return {
    viable: true,
    score,
    observables: {
      spatial: obs.spatial,
      metabolic: obs.metabolic,
      optics: obs.optics,
      biochemistry: { novelCount: obs.biochemistry?.novelCount ?? 0 },
    },
    topology: topo,
    differentiation: diff,
  };
}

function makeRandomizedSpringContext(rng, presetIndex) {
  const base = BABYLON_AQUEDUCT_PRESETS[presetIndex % BABYLON_AQUEDUCT_PRESETS.length];
  let ctx = normalizeContext(base);
  // Apply 2 mutations so each worker explores a genuinely distinct spring chemistry
  ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.32);
  ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
  return ctx;
}

// ---------------------------------------------------------------------------
// Worker Thread: Independent Lineage Evolution (Explore or Directed Child)
// ---------------------------------------------------------------------------
if (!isMainThread) {
  const cfg = workerData;
  const rng = new DeterministicRng(`round-worker:${cfg.round}:${cfg.workerId}:${cfg.seed}`);
  const deadlineMs = cfg.deadlineMs || 0;

  let best = null;
  const localPool = [];

  const registerResult = (genotype, context, origin, gen) => {
    const res = evaluateCandidate({
      genotype,
      context,
      evalAge: cfg.evalAge,
      maxVertices: cfg.maxVertices,
      physicsSteps: cfg.physicsSteps,
      criteriaProfile: cfg.criteriaProfile,
    });
    const entry = {
      id: `R${cfg.round}_W${String(cfg.workerId).padStart(2, '0')}_g${gen}`,
      workerId: cfg.workerId,
      role: cfg.role,
      criteriaProfile: cfg.criteriaProfile?.id || 'balanced-masterpiece',
      criteriaWeights: cfg.criteriaProfile?.weights || null,
      parentId: cfg.parent?.id || null,
      mateId: cfg.mate?.id || null,
      origin,
      generation: gen,
      score: res.score,
      viable: res.viable,
      genotypeHex: genotype.toHexString(),
      context: toCanonicalContextObject(context),
      contextTitle: normalizeContext(context).title,
      topology: res.topology,
      differentiation: res.differentiation,
      observables: res.observables,
      nicheLabel: `W${cfg.workerId} [${cfg.criteriaProfile?.id || cfg.role}] · ${res.observables.optics.spectralLabel} · deg6=${Math.round(res.topology.degree6Fraction * 100)}% · ${res.differentiation.protoOrganCount}org`,
    };
    if (res.viable) {
      localPool.push(entry);
      localPool.sort((a, b) => b.score - a.score);
      if (localPool.length > 8) localPool.length = 8;
      if (!best || entry.score > best.score) {
        best = entry;
      }
    }
    return entry;
  };

  // Generation 0: Initialize lineage
  if (cfg.mode === 'breed' && cfg.parent) {
    const parentGeno = Genotype.fromHexString(cfg.parent.genotypeHex);
    const parentCtx = normalizeContext(cfg.parent.context || BABYLON_AQUEDUCT_PRESETS[0]);
    const mateGeno = cfg.mate ? Genotype.fromHexString(cfg.mate.genotypeHex) : null;

    // Seed with parent baseline + role-specialized initial children
    registerResult(parentGeno, parentCtx, 'parent-baseline', 0);

    for (let i = 0; i < cfg.initBatch; i++) {
      let child = parentGeno;
      let ctx = parentCtx;
      if (cfg.role === 'hybrid' && mateGeno) {
        child = Genotype.crossover(parentGeno, mateGeno, rng);
        child = child.mutate({ stride: i % 2 === 0 ? 'refine' : 'explore', allowStructuralDrift: true, rng });
        if (cfg.mutateChemistry) {
          ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.22);
        }
      } else if (cfg.role === 'chem-polish') {
        child = parentGeno.mutate({ stride: 'refine', lockShape: true, rng });
        ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.30);
      } else if (cfg.role === 'explore') {
        child = parentGeno.mutate({ stride: 'explore', allowStructuralDrift: true, rng });
        if (cfg.mutateChemistry && rng.chance(0.5)) {
          ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.24);
        }
      } else {
        // refine
        child = parentGeno.mutate({ stride: 'refine', rng });
        if (cfg.mutateChemistry && rng.chance(0.35)) {
          ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.12);
        }
      }
      registerResult(child, ctx, `init-${cfg.role}`, 0);
    }
  } else {
    // Explore mode: independent random spring chemistry + fresh random wild seeds
    const workerBaseCtx = makeRandomizedSpringContext(rng, cfg.workerId - 1);
    for (let i = 0; i < cfg.initBatch; i++) {
      const ctx = i === 0 || !cfg.mutateChemistry
        ? workerBaseCtx
        : mutateContextChemistry(workerBaseCtx, rng.int(1, 0x7fffffff), 0.18);
      const g = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
      registerResult(g, ctx, 'random-seed', 0);
    }
  }

  let totalEvals = cfg.initBatch + (cfg.mode === 'breed' && cfg.parent ? 1 : 0);
  parentPort.postMessage({
    type: 'progress',
    workerId: cfg.workerId,
    generation: 0,
    totalEvals,
    best,
  });

  // Main per-worker evolutionary loop (cfg.generations === 0 means open-ended)
  for (let gen = 1; cfg.generations === 0 || gen <= cfg.generations; gen++) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs) break;

    for (let b = 0; b < cfg.batchPerGen; b++) {
      if (deadlineMs > 0 && Date.now() >= deadlineMs) break;

      const pickElite = () => (localPool.length ? rng.pick(localPool) : null);
      const pA = pickElite();
      let child;
      let ctx;
      let origin = cfg.role;

      if (!pA || (cfg.mode === 'explore' && rng.chance(0.12))) {
        ctx = makeRandomizedSpringContext(rng, cfg.workerId - 1 + b);
        child = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
        origin = 'wild-immigrant';
      } else {
        child = Genotype.fromHexString(pA.genotypeHex);
        ctx = normalizeContext(pA.context);

        if (cfg.role === 'hybrid' && cfg.mate && rng.chance(0.55)) {
          const mateGeno = Genotype.fromHexString(cfg.mate.genotypeHex);
          child = Genotype.crossover(child, mateGeno, rng);
          origin = 'hybrid-cross';
        } else if (localPool.length >= 2 && rng.chance(0.40)) {
          const pB = rng.pick(localPool);
          child = Genotype.crossover(child, Genotype.fromHexString(pB.genotypeHex), rng);
          origin = 'intra-cross';
        }

        if (cfg.role === 'chem-polish') {
          child = child.mutate({ stride: 'refine', lockShape: rng.chance(0.75), rng });
          if (cfg.mutateChemistry) {
            ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
          }
        } else if (cfg.role === 'explore') {
          const stride = rng.chance(0.65) ? 'explore' : 'wild';
          child = child.mutate({ stride, allowStructuralDrift: true, rng });
          if (cfg.mutateChemistry && rng.chance(0.35)) {
            ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
          }
        } else if (cfg.role === 'refine') {
          const stride = rng.chance(0.78) ? 'refine' : 'explore';
          child = child.mutate({ stride, rng });
          if (cfg.mutateChemistry && rng.chance(0.20)) {
            ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.10);
          }
        } else {
          // explore / hybrid general
          const r = rng.next();
          const stride = r < 0.42 ? 'refine' : r < 0.85 ? 'explore' : 'wild';
          child = child.mutate({ stride, allowStructuralDrift: stride !== 'refine', rng });
          if (cfg.mutateChemistry && rng.chance(0.28)) {
            ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), stride === 'refine' ? 0.12 : 0.22);
          }
        }
      }

      registerResult(child, ctx, origin, gen);
      totalEvals++;
    }

    parentPort.postMessage({
      type: 'progress',
      workerId: cfg.workerId,
      generation: gen,
      totalEvals,
      best,
    });
  }

  parentPort.postMessage({
    type: 'done',
    workerId: cfg.workerId,
    totalEvals,
    best,
  });
} else {
  // -------------------------------------------------------------------------
  // Main Coordinator: 12-Core Round Explorer & Directed Parent Breeder
  // -------------------------------------------------------------------------
  const args = process.argv.slice(2);
  const readArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? Number(args[idx + 1]) : fallback;
  };
  const readStrArg = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };

  const parentsPath = readStrArg('--parents', null);
  const parentIdsArg = readStrArg('--parent-ids', null);
  const outPath = readStrArg('--out', 'public/evolution/beauty-archive.json');
  const childrenPerParent = Math.max(1, readArg('--children-per-parent', 4));
  const openEnded = args.includes('--open-ended') || readArg('--generations', 30) === 0;
  const generations = openEnded ? 0 : Math.max(1, readArg('--generations', 30));
  const batchPerGen = Math.max(2, readArg('--batch', 10));
  const initBatch = Math.max(2, readArg('--init', 8));
  const evalAge = Math.max(24, readArg('--age', 1000));
  const maxVertices = Math.max(120, readArg('--max-vertices', 2800));
  const physicsSteps = Math.max(0, readArg('--physics-steps', 0));
  const mutateChemistry = readArg('--mutate-chemistry', 1) !== 0;
  const minutesCap = Math.max(0, readArg('--minutes', 0));
  const checkpointEvery = Math.max(1, readArg('--checkpoint-every', 1));
  const seed = readArg('--seed', Date.now() % 10000000);

  // Load selected parents if breeding round
  let selectedParents = [];
  let prevRound = 0;
  if (parentsPath && existsSync(parentsPath)) {
    const parsed = JSON.parse(readFileSync(parentsPath, 'utf8'));
    selectedParents = Array.isArray(parsed)
      ? parsed
      : (parsed.parents || parsed.selectedParents || []);
    prevRound = Number(parsed.fromRound || parsed.round || 0);
  } else if (parentIdsArg && existsSync(outPath)) {
    const wantedIds = new Set(parentIdsArg.split(',').map((s) => s.trim()).filter(Boolean));
    const prevArchive = JSON.parse(readFileSync(outPath, 'utf8'));
    prevRound = Number(prevArchive.roundMeta?.round || 0);
    const pool = [
      ...(prevArchive.roundMeta?.workerChampions || []),
      ...(prevArchive.diverseChampions || []),
      ...(prevArchive.archiveElites || []),
      ...(prevArchive.elites || []),
    ];
    for (const item of pool) {
      if (item?.id && wantedIds.has(item.id) && !selectedParents.some((p) => p.id === item.id)) {
        selectedParents.push(item);
      }
    }
  }

  const mode = selectedParents.length > 0 ? 'breed' : 'explore';
  const round = prevRound + 1;
  const defaultWorkers = mode === 'breed'
    ? selectedParents.length * childrenPerParent
    : Math.min(12, Math.max(2, os.cpus().length - 2));
  const workerCount = Math.max(1, Math.min(64, readArg('--workers', defaultWorkers)));

  const CHILD_ROLES = ['refine', 'explore', 'chem-polish', 'hybrid'];
  const deadlineMs = minutesCap > 0 ? Date.now() + minutesCap * 60 * 1000 : 0;
  const t0 = performance.now();

  const workerSpecs = [];
  if (mode === 'breed') {
    let wId = 1;
    for (let pIdx = 0; pIdx < selectedParents.length; pIdx++) {
      const parent = selectedParents[pIdx];
      const mate = selectedParents.length > 1
        ? selectedParents[(pIdx + 1) % selectedParents.length]
        : null;
      for (let c = 0; c < childrenPerParent; c++) {
        if (wId > workerCount) break;
        workerSpecs.push({
          workerId: wId++,
          mode: 'breed',
          role: CHILD_ROLES[c % CHILD_ROLES.length],
          parent,
          mate,
        });
      }
    }
    // If workerCount > parents * childrenPerParent, fill remaining with extra explore children
    while (workerSpecs.length < workerCount) {
      const parent = selectedParents[workerSpecs.length % selectedParents.length];
      workerSpecs.push({
        workerId: workerSpecs.length + 1,
        mode: 'breed',
        role: 'explore',
        parent,
        mate: selectedParents[(workerSpecs.length + 1) % selectedParents.length],
      });
    }
  } else {
    for (let w = 1; w <= workerCount; w++) {
      workerSpecs.push({
        workerId: w,
        mode: 'explore',
        role: 'random-lineage',
        parent: null,
        mate: null,
      });
    }
  }

  for (let i = 0; i < workerSpecs.length; i++) {
    workerSpecs[i].criteriaProfile = buildWorkerCriteriaProfile(i, seed);
  }

  process.stderr.write(
    `[evolve-round] Round ${round} (${mode}) | workers=${workerSpecs.length} | randomCriteria=all | gens=${openEnded ? '∞' : generations} | batch=${batchPerGen} | age=${evalAge} | maxV=${maxVertices} | chemMut=${mutateChemistry ? 'on' : 'off'}${minutesCap > 0 ? ` | maxMin=${minutesCap}` : ''}\n`,
  );
  process.stderr.write(
    `[evolve-round] profiles: ${workerSpecs.map((s) => `W${s.workerId}=${s.criteriaProfile.id}`).join(', ')}\n`,
  );

  const workerStates = new Map();
  let lastSavedGen = -1;

  function buildOutputPayload() {
    const workerChampions = [...workerStates.values()]
      .filter((s) => s.best)
      .sort((a, b) => a.workerId - b.workerId)
      .map((s) => s.best);
    const ranked = [...workerChampions].sort((a, b) => b.score - a.score);
    const totalEvals = [...workerStates.values()].reduce((sum, s) => sum + (s.totalEvals || 0), 0);
    const minGen = workerStates.size
      ? Math.min(...[...workerStates.values()].map((s) => s.generation || 0))
      : 0;
    const elapsedMs = performance.now() - t0;

    return {
      roundMeta: {
        round,
        mode,
        seed,
        workers: workerSpecs.length,
        generations: minGen,
        targetGenerations: generations,
        evalAge,
        maxVertices,
        mutateChemistry,
        childrenPerParent: mode === 'breed' ? childrenPerParent : null,
        parents: selectedParents.map((p) => ({
          id: p.id,
          score: p.score ?? null,
          contextTitle: p.contextTitle || p.context?.title || '',
        })),
        workerChampions,
      },
      benchmark: {
        mode: `round-${round}-${mode} (${workerSpecs.length} workers, age=${evalAge})`,
        seed,
        workers: workerSpecs.length,
        generations: minGen,
        totalEvaluations: totalEvals,
        elapsedMs: Number(elapsedMs.toFixed(1)),
        evaluationsPerSecond: Number(((totalEvals * 1000) / Math.max(1, elapsedMs)).toFixed(1)),
      },
      diverseChampions: ranked,
      archiveElites: ranked,
    };
  }

  function maybeCheckpoint(force = false) {
    const minGen = workerStates.size === workerSpecs.length
      ? Math.min(...[...workerStates.values()].map((s) => s.generation || 0))
      : 0;
    if (!force && (minGen <= lastSavedGen || (minGen % checkpointEvery !== 0 && minGen !== 0))) {
      return;
    }
    lastSavedGen = minGen;
    const payload = buildOutputPayload();
    if (outPath) {
      const tmpPath = `${outPath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      renameSync(tmpPath, outPath);
    }
    const elapsedSec = Math.round((performance.now() - t0) / 1000);
    const best = payload.diverseChampions[0];
    const etaStr = !openEnded && minGen > 0
      ? ` | ETA=${Math.round((elapsedSec / minGen) * Math.max(0, generations - minGen))}s`
      : '';
    process.stderr.write(
      `[evolve-round] R${round} gen ${minGen}/${openEnded ? '∞' : generations} | evals=${payload.benchmark.totalEvaluations} (${payload.benchmark.evaluationsPerSecond}/s) | ready=${payload.roundMeta.workerChampions.length}/${workerSpecs.length} | best=${best ? `${best.id} (${best.score.toFixed(4)}, deg6=${Math.round((best.topology?.degree6Fraction || 0) * 100)}%, org=${best.differentiation?.protoOrganCount ?? 0} [${(best.differentiation?.protoOrganScore ?? 0).toFixed(2)}])` : '—'} | elapsed=${elapsedSec}s${etaStr} [saved]\n`,
    );
  }

  const selfPath = fileURLToPath(import.meta.url);
  const promises = workerSpecs.map((spec) => new Promise((resolve, reject) => {
    const w = new Worker(selfPath, {
      workerData: {
        ...spec,
        round,
        seed,
        generations,
        batchPerGen,
        initBatch,
        evalAge,
        maxVertices,
        physicsSteps,
        mutateChemistry,
        deadlineMs,
      },
    });
    w.on('message', (msg) => {
      if (msg.type === 'progress') {
        workerStates.set(msg.workerId, {
          workerId: msg.workerId,
          generation: msg.generation,
          totalEvals: msg.totalEvals,
          best: msg.best,
        });
        maybeCheckpoint(false);
      } else if (msg.type === 'done') {
        workerStates.set(msg.workerId, {
          workerId: msg.workerId,
          generation: generations,
          totalEvals: msg.totalEvals,
          best: msg.best,
        });
        resolve();
      }
    });
    w.on('error', reject);
  }));

  await Promise.all(promises);
  maybeCheckpoint(true);
  const finalPayload = buildOutputPayload();
  console.log(JSON.stringify({
    roundMeta: {
      ...finalPayload.roundMeta,
      workerChampions: finalPayload.roundMeta.workerChampions.map((c) => ({
        id: c.id,
        workerId: c.workerId,
        role: c.role,
        parentId: c.parentId,
        score: c.score,
        V: c.topology?.vertexCount,
        deg6: c.topology?.degree6Fraction,
        deg5to7: c.topology?.deg5to7Fraction,
        contextTitle: c.contextTitle,
      })),
    },
    benchmark: finalPayload.benchmark,
  }, null, 2));
}
