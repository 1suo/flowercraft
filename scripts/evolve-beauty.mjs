import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { buildFounderLineages } from '../src/data/babylonSeeds.js';
import {
  buildRegulatorySeedGenotype,
  evaluateGenotypeOntogenyGraph,
} from '../src/flower/aestheticFitness.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { Genotype } from '../src/flower/genotype.js';

// ---------------------------------------------------------------------------
// Worker Thread Execution Path
// ---------------------------------------------------------------------------
if (!isMainThread) {
  parentPort.on('message', (task) => {
    const t0 = performance.now();
    const genotype = Genotype.fromHexString(task.genotypeHex);
    const context = normalizeContext(task.context);
    const res = evaluateGenotypeOntogenyGraph({
      genotype,
      context,
      juvenileAge: task.juvenileAge,
      matureAge: task.matureAge,
      maxVertices: task.maxVertices,
      physicsStepsPerGrow: task.physicsStepsPerGrow,
      earlyReject: Boolean(task.earlyReject),
    });

    parentPort.postMessage({
      jobId: task.jobId,
      durationMs: performance.now() - t0,
      earlyRejected: res.earlyRejected,
      score: res.score,
      unfoldingBonus: res.unfoldingBonus,
      mature: res.mature,
    });
  });
} else {
  // -------------------------------------------------------------------------
  // Main Coordinator: Multi-Worker Parallel MAP-Elites at Mature Scale (500-700V)
  // -------------------------------------------------------------------------
  const args = process.argv.slice(2);
  const readArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? Number(args[idx + 1]) : fallback;
  };
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && outIdx + 1 < args.length ? args[outIdx + 1] : null;
  const resumeIdx = args.indexOf('--resume');
  const resumePath = resumeIdx >= 0 && resumeIdx + 1 < args.length ? args[resumeIdx + 1] : null;

  const workerCount = Math.max(2, Math.min(14, readArg('--workers', Math.max(2, os.cpus().length - 2))));
  const initialPopulation = readArg('--init', 140);
  const generations = readArg('--generations', 32);
  const batchPerGeneration = readArg('--batch', 48);
  const juvenileAge = readArg('--juvenile-age', 120);
  const matureAge = readArg('--age', 330);
  const maxVertices = readArg('--max-vertices', 1450);
  const seed = readArg('--seed', 20261222);

  const selfPath = fileURLToPath(import.meta.url);
  const workers = Array.from({ length: workerCount }, () => new Worker(selfPath));

  let nextJobId = 1;
  const pending = new Map();
  const idleWorkers = [...workers];
  const jobQueue = [];

  function dispatchNext() {
    while (idleWorkers.length > 0 && jobQueue.length > 0) {
      const w = idleWorkers.pop();
      const job = jobQueue.shift();
      pending.set(job.payload.jobId, { resolve: job.resolve, worker: w, meta: job.meta });
      w.postMessage(job.payload);
    }
  }

  for (const w of workers) {
    w.on('message', (msg) => {
      const entry = pending.get(msg.jobId);
      if (entry) {
        pending.delete(msg.jobId);
        idleWorkers.push(entry.worker);
        entry.resolve({ ...msg, meta: entry.meta });
      }
      dispatchNext();
    });
  }

  function evaluateBatchParallel(items) {
    return Promise.all(items.map((item) => new Promise((resolve) => {
      const jobId = nextJobId++;
      jobQueue.push({
        resolve,
        meta: item,
        payload: {
          jobId,
          genotypeHex: item.genotypeHex,
          context: item.contextObj,
          juvenileAge,
          matureAge,
          maxVertices,
          physicsStepsPerGrow: 1,
          earlyReject: item.earlyReject,
        },
      });
      dispatchNext();
    })));
  }

  const t0 = performance.now();
  const rng = new DeterministicRng(`parallel-mature-evo:${seed}`);
  const canonicalContexts = BABYLON_AQUEDUCT_PRESETS.map((c) => ({
    runtime: c,
    canonical: toCanonicalContextObject(c),
  }));

  // 1. Evaluate the 6 Random ATCG Founder Baselines at full mature age (no early reject)
  const rawFounders = buildFounderLineages(2026);
  const founderTasks = rawFounders.map((f, idx) => ({
    name: f.name,
    seedKey: f.seedKey,
    genotypeHex: f.genotypeHex,
    contextObj: canonicalContexts[idx % canonicalContexts.length].canonical,
    earlyReject: false,
  }));
  const founderResults = await evaluateBatchParallel(founderTasks);
  const founderBaseline = founderResults.map((r) => ({
    name: r.meta.name,
    seedKey: r.meta.seedKey,
    genotypeHex: r.meta.genotypeHex,
    context: r.meta.contextObj,
    score: r.score,
    niche: r.mature.niche.label,
    cleanlinessGate: r.mature.cleanlinessGate,
    euclideanGate: r.mature.euclideanGate,
    architectureScore: r.mature.architectureScore,
    symmetryScore: r.mature.symmetryScore,
    regularityScore: r.mature.regularityScore,
    chromaticScore: r.mature.chromaticScore,
    pollinatorScore: r.mature.pollinatorScore,
    ontogenyVitalityScore: r.mature.ontogenyVitalityScore,
    diagnostics: r.mature.diagnostics,
  }));

  // 2. Seed initial regulatory-differentiated MAP-Elites population
  const archive = new Map();
  const history = [];
  let totalEvaluations = 0;
  let earlyRejectedCount = 0;

  function ingestBatchResults(results, gen) {
    let upgrades = 0;
    for (const r of results) {
      totalEvaluations++;
      if (r.earlyRejected) {
        earlyRejectedCount++;
        continue;
      }
      const nicheKey = r.mature.niche.key;
      const prev = archive.get(nicheKey);
      if (!prev || r.score > prev.score) {
        upgrades++;
        archive.set(nicheKey, {
          id: `elite_${nicheKey}_g${gen}_${totalEvaluations}`,
          generation: gen,
          origin: r.meta.origin,
          score: r.score,
          unfoldingBonus: r.unfoldingBonus,
          nicheKey,
          nicheLabel: r.mature.niche.label,
          cleanlinessGate: r.mature.cleanlinessGate,
          euclideanGate: r.mature.euclideanGate,
          macroTissueScore: r.mature.macroTissueScore,
          territoryScore: r.mature.territoryScore,
          foldingScore: r.mature.foldingScore,
          architectureScore: r.mature.architectureScore,
          symmetryScore: r.mature.symmetryScore,
          regularityScore: r.mature.regularityScore,
          chromaticScore: r.mature.chromaticScore,
          pollinatorScore: r.mature.pollinatorScore,
          ontogenyVitalityScore: r.mature.ontogenyVitalityScore,
          bestSymmetryOrder: r.mature.bestSymmetryOrder,
          diagnostics: r.mature.diagnostics,
          geneCount: r.meta.geneCount,
          genotypeHex: r.meta.genotypeHex,
          contextTitle: r.meta.contextObj.title,
          context: r.meta.contextObj,
        });
      }
    }
    const elites = [...archive.values()].sort((a, b) => b.score - a.score);
    const mean = elites.length ? elites.reduce((s, e) => s + e.score, 0) / elites.length : 0;
    history.push({
      generation: gen,
      evaluations: totalEvaluations,
      earlyRejected: earlyRejectedCount,
      occupiedNiches: elites.length,
      upgrades,
      bestScore: elites[0]?.score ?? 0,
      meanArchiveScore: Number(mean.toFixed(4)),
      topNiche: elites[0]?.nicheLabel ?? '',
    });
  }

  const initTasks = [];

  // Warm-start from prior mature MAP-Elites archive when --resume is provided,
  // re-evaluating every prior elite under the latest fitness function AND seeding
  // targeted refine/color-polish/morph-polish radiation around the highest-regularity spires!
  let resumedElites = [];
  let startGenerationOffset = 0;
  let priorHistory = [];
  if (resumePath && existsSync(resumePath)) {
    try {
      const prevData = JSON.parse(readFileSync(resumePath, 'utf8'));
      resumedElites = prevData.archiveElites || prevData.diverseChampions || [];
      startGenerationOffset = prevData.benchmark?.generations || 0;
      priorHistory = Array.isArray(prevData.history) ? prevData.history : [];
    } catch {}
  }

  for (const prev of resumedElites) {
    if (!prev?.genotypeHex || !prev?.context) continue;
    const g = Genotype.fromHexString(prev.genotypeHex);
    initTasks.push({
      origin: `resumed-g${prev.generation || 0}`,
      geneCount: g.genes.length,
      genotypeHex: prev.genotypeHex,
      contextObj: prev.context,
      earlyReject: false,
    });

    // Radiate neighborhood refinements around high-regularity macro-sculptures (including voluminous 0-0-1 & 3-1-2 lineages!)
    const isFavSculpture = prev.id?.includes('0-0-1') || prev.id?.includes('3-1-2')
      || (prev.diagnostics?.regularRatio >= 0.87 && (prev.diagnostics?.geneSpatialDivergence >= 0.82 || prev.diagnostics?.maxHop >= 18));
    if (isFavSculpture) {
      const radCount = prev.id?.includes('0-0-1') ? 14 : 6;
      for (let k = 0; k < radCount; k++) {
        const radRng = rng.fork(`rad:${prev.id}:${k}`);
        const lockShape = k % 3 === 0;
        const lockColor = k % 3 === 1;
        const mut = g.mutate({
          stride: k < Math.ceil(radCount * 0.55) ? 'refine' : 'explore',
          lockShape,
          lockColor,
          rng: radRng,
        });
        let ctxRuntime = normalizeContext(prev.context);
        if (lockShape || radRng.chance(0.45)) {
          ctxRuntime = mutateContextChemistry(ctxRuntime, radRng.int(1, 0x7fffffff), 0.18);
        }
        initTasks.push({
          origin: lockShape ? 'elite-color-radiate' : lockColor ? 'elite-morph-radiate' : 'elite-refine',
          geneCount: mut.genes.length,
          genotypeHex: mut.toHexString(),
          contextObj: toCanonicalContextObject(ctxRuntime),
          earlyReject: true,
        });
      }
    }
  }

  for (let i = 0; i < initialPopulation; i++) {
    const br = rng.fork(`init:${startGenerationOffset}:${i}`);
    const geno = buildRegulatorySeedGenotype(br);
    const baseCtx = canonicalContexts[i % canonicalContexts.length].runtime;
    const ctx = br.chance(0.4)
      ? mutateContextChemistry(baseCtx, br.int(1, 0x7fffffff), 0.20)
      : baseCtx;
    initTasks.push({
      origin: 'regulatory-init',
      geneCount: geno.genes.length,
      genotypeHex: geno.toHexString(),
      contextObj: toCanonicalContextObject(ctx),
      earlyReject: true,
    });
  }
  for (const hRow of priorHistory) history.push(hRow);
  ingestBatchResults(await evaluateBatchParallel(initTasks), startGenerationOffset);

  // 3. Parallel Generational MAP-Elites + Homologous Crossover + Trait-Locked Polishing
  for (let genStep = 1; genStep <= generations; genStep++) {
    const gen = startGenerationOffset + genStep;
    const progress = genStep / Math.max(1, generations);
    const elites = [...archive.values()];
    const genTasks = [];

    for (let b = 0; b < batchPerGeneration; b++) {
      const br = rng.fork(`g:${gen}:b:${b}`);
      if (elites.length === 0 || br.chance(0.10 * (1 - progress * 0.65))) {
        const geno = buildRegulatorySeedGenotype(br);
        const baseCtx = br.pick(canonicalContexts).runtime;
        const ctx = br.chance(0.35)
          ? mutateContextChemistry(baseCtx, br.int(1, 0x7fffffff), 0.20)
          : baseCtx;
        genTasks.push({
          origin: 'immigrant',
          geneCount: geno.genes.length,
          genotypeHex: geno.toHexString(),
          contextObj: toCanonicalContextObject(ctx),
          earlyReject: true,
        });
        continue;
      }

      const pickParent = () => {
        if (br.chance(0.38)) return br.pick(elites);
        const a = br.pick(elites);
        const c = br.pick(elites);
        const d = br.pick(elites);
        return a.score >= c.score && a.score >= d.score ? a : c.score >= d.score ? c : d;
      };

      const pA = pickParent();
      let childGeno = Genotype.fromHexString(pA.genotypeHex);
      let origin = 'mutate';

      if (elites.length >= 3 && br.chance(0.48)) {
        let pB = pickParent();
        if (pB === pA) pB = br.pick(elites);
        childGeno = Genotype.crossover(childGeno, Genotype.fromHexString(pB.genotypeHex), br);
        origin = 'crossover';
      }

      const rStride = br.next();
      const stride = rStride < (0.28 + progress * 0.36)
        ? 'refine'
        : rStride < 0.84
          ? 'explore'
          : 'wild';

      const lockShape = stride === 'refine' && pA.architectureScore >= 0.58 && br.chance(0.22);
      const lockColor = !lockShape && stride === 'refine' && pA.chromaticScore >= 0.72 && br.chance(0.18);

      childGeno = childGeno.mutate({ stride, lockShape, lockColor, rng: br });
      if (lockShape) origin += '+color-polish';
      else if (lockColor) origin += '+morph-polish';

      let ctxRuntime = normalizeContext(pA.context);
      if (br.chance(stride === 'wild' ? 0.26 : 0.14)) {
        ctxRuntime = mutateContextChemistry(
          ctxRuntime,
          br.int(1, 0x7fffffff),
          stride === 'refine' ? 0.10 : 0.22,
        );
      }

      genTasks.push({
        origin,
        geneCount: childGeno.genes.length,
        genotypeHex: childGeno.toHexString(),
        contextObj: toCanonicalContextObject(ctxRuntime),
        earlyReject: true,
      });
    }

    ingestBatchResults(await evaluateBatchParallel(genTasks), gen);
  }

  await Promise.all(workers.map((w) => w.terminate()));
  const elapsedMs = performance.now() - t0;

  const sortedElites = [...archive.values()].sort((a, b) => b.score - a.score);
  const diverseChampions = [];
  const seenHabitSym = new Set();
  for (const e of sortedElites) {
    const hs = e.nicheKey.slice(0, 3);
    if (!seenHabitSym.has(hs)) {
      diverseChampions.push(e);
      seenHabitSym.add(hs);
    }
    if (diverseChampions.length >= 14) break;
  }
  for (const e of sortedElites) {
    if (diverseChampions.length >= 14) break;
    if (!diverseChampions.includes(e)) diverseChampions.push(e);
  }
  diverseChampions.sort((a, b) => b.score - a.score);

  const baselineMean = founderBaseline.reduce((s, f) => s + f.score, 0) / Math.max(1, founderBaseline.length);
  const baselineBest = Math.max(...founderBaseline.map((f) => f.score));
  const top8Mean = diverseChampions.slice(0, 8).reduce((s, e) => s + e.score, 0) / Math.max(1, Math.min(8, diverseChampions.length));

  const totalGenerations = startGenerationOffset + generations;

  const report = {
    benchmark: {
      mode: `multi-worker-mature-contour-tree-map-elites (${workerCount} workers, age ${matureAge})`,
      seed,
      workers: workerCount,
      matureAge,
      juvenileAge,
      maxVertices,
      generations: totalGenerations,
      totalEvaluations,
      earlyRejectedCount,
      promotedToMaturity: totalEvaluations - earlyRejectedCount,
      elapsedMs: Number(elapsedMs.toFixed(1)),
      evaluationsPerSecond: Number(((totalEvaluations * 1000) / Math.max(1, elapsedMs)).toFixed(1)),
      occupiedNiches: sortedElites.length,
      totalNiches: 64,
      archiveCoveragePercent: Number(((sortedElites.length / 64) * 100).toFixed(1)),
    },
    comparison: {
      randomAtcgFounderMeanScore: Number(baselineMean.toFixed(4)),
      randomAtcgFounderBestScore: Number(baselineBest.toFixed(4)),
      evolvedTopChampionScore: sortedElites[0]?.score ?? 0,
      evolvedTop8MeanScore: Number(top8Mean.toFixed(4)),
      foldImprovementOverFounders: Number((top8Mean / Math.max(1e-4, baselineMean)).toFixed(2)),
    },
    founderBaseline,
    history,
    diverseChampions,
    archiveElites: sortedElites,
  };

  if (outPath) {
    writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  }

  console.log(JSON.stringify({
    benchmark: report.benchmark,
    comparison: report.comparison,
    founderBaselineScores: founderBaseline.map((f) => ({
      name: f.name,
      score: f.score,
      euclidGate: f.euclideanGate,
      V: f.diagnostics.vertexCount,
      maxHop: f.diagnostics.maxHop,
      packing: f.diagnostics.ballPackingDensity,
      organs: f.diagnostics.lobeCount,
    })),
    topChampions: diverseChampions.slice(0, 10).map((c) => ({
      id: c.id,
      gen: c.generation,
      origin: c.origin,
      score: c.score,
      niche: c.nicheLabel,
      V: c.diagnostics.vertexCount,
      maxHop: c.diagnostics.maxHop,
      packing: c.diagnostics.ballPackingDensity,
      chambers: c.diagnostics.chamberCount,
      neckProm: c.diagnostics.serialNeckProminence,
      organs: c.diagnostics.lobeCount,
      bladeFlare: c.diagnostics.meanBladeFlare,
      territories: c.diagnostics.effectiveTerritories,
      assort: c.diagnostics.territoryAssortativity,
      macroTissue: c.macroTissueScore,
      terrScore: c.territoryScore,
      foldScore: c.foldingScore,
      arch: c.architectureScore,
      sym: c.symmetryScore,
      chroma: c.chromaticScore,
      levels: c.diagnostics.levelCounts.join(','),
    })),
    historyTail: history.filter((_, i) => i === 0 || i % 7 === 0 || i === history.length - 1),
  }, null, 2));
}
