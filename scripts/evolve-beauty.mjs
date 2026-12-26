import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { buildFounderLineages } from '../src/data/babylonSeeds.js';
import {
  buildPresetSelectionConfig,
  buildRegulatorySeedGenotype,
  evaluateGenotypeOntogenyGraph,
  normalizeSelectionConfig,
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
      selectionConfig: task.selectionConfig,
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
      ontogenyTrace: res.ontogenyTrace,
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
  const readStrArg = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };
  const outPath = readStrArg('--out', null);
  const resumePath = readStrArg('--resume', null);
  const presetId = readStrArg('--preset', 'balanced-climax-masterpiece');
  const configPath = readStrArg('--config', null);

  let selectionConfig = buildPresetSelectionConfig(presetId);
  if (configPath && existsSync(configPath)) {
    selectionConfig = normalizeSelectionConfig(JSON.parse(readFileSync(configPath, 'utf8')));
  }

  const ont = selectionConfig.ontogeny;
  const defaultClimaxAge = ont.checkpoints?.[ont.checkpoints.length - 1] || 560;
  const defaultJuvAge = ont.checkpoints?.[0] || 120;

  const workerCount = Math.max(1, Math.min(64, readArg('--workers', Math.max(2, os.cpus().length - 2))));
  const initialPopulation = readArg('--init', 96);
  const generations = readArg('--generations', 28);
  const batchPerGeneration = readArg('--batch', 42);
  const checkpointEvery = Math.max(0, readArg('--checkpoint-every', 5));
  const hasExplicitJuv = args.includes('--juvenile-age');
  const hasExplicitAge = args.includes('--age');
  const juvenileAge = hasExplicitJuv ? readArg('--juvenile-age', defaultJuvAge) : null;
  const matureAge = hasExplicitAge ? readArg('--age', defaultClimaxAge) : null;
  const reportMatureAge = matureAge ?? defaultClimaxAge;
  const reportJuvenileAge = juvenileAge ?? defaultJuvAge;
  const maxVertices = readArg('--max-vertices', ont.maxVertices || 2150);
  const physSteps = args.includes('--physics-steps')
    ? readArg('--physics-steps', 0)
    : (ont.physicsStepsPerGrow ?? 0);
  const mutateChemEnabled = !args.includes('--no-chem-mutate') && readArg('--mutate-chemistry', 1) !== 0;
  const fixedContextPreset = args.includes('--context-preset') ? readArg('--context-preset', -1) : -1;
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
          selectionConfig,
          juvenileAge,
          matureAge,
          maxVertices,
          physicsStepsPerGrow: physSteps,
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
          bladeChiralityScore: r.mature.bladeChiralityScore,
          foldingScore: r.mature.foldingScore,
          venationGemScore: r.mature.venationGemScore,
          ontogenySculptScore: r.mature.ontogenySculptScore,
          architectureScore: r.mature.architectureScore,
          symmetryScore: r.mature.symmetryScore,
          regularityScore: r.mature.regularityScore,
          chromaticScore: r.mature.chromaticScore,
          pollinatorScore: r.mature.pollinatorScore,
          ontogenyVitalityScore: r.mature.ontogenyVitalityScore,
          bestSymmetryOrder: r.mature.bestSymmetryOrder,
          ontogenyTrace: r.ontogenyTrace,
          criteriaTree: r.mature.criteriaTree,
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

    // Radiate neighborhood refinements around high-regularity macro-sculptures (including 0-2-0 coiled bonsai, 0-0-1, 1-0-3, 2-1-3!)
    const isFavSculpture = prev.id?.includes('0-2-0') || prev.id?.includes('0-0-1') || prev.id?.includes('1-0-3') || prev.id?.includes('2-1-3')
      || (prev.diagnostics?.regularRatio >= 0.89 && prev.score >= 0.65);
    if (isFavSculpture) {
      const radCount = prev.id?.includes('0-2-0') ? 10 : 5;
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
        let ctxRuntime = fixedContextPreset >= 0
          ? canonicalContexts[fixedContextPreset % canonicalContexts.length].runtime
          : normalizeContext(prev.context);
        if (mutateChemEnabled && (lockShape || radRng.chance(0.45))) {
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
    const baseCtx = fixedContextPreset >= 0
      ? canonicalContexts[fixedContextPreset % canonicalContexts.length].runtime
      : canonicalContexts[i % canonicalContexts.length].runtime;
    const ctx = mutateChemEnabled && br.chance(0.4)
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
  function buildReport(totalGenerations, elapsedMs) {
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

    return {
      selectionConfig,
      benchmark: {
        mode: `nested-criteria-climax-map-elites (${workerCount} workers, preset=${selectionConfig.id}, climaxAge=${reportMatureAge})`,
        seed,
        presetId: selectionConfig.id,
        workers: workerCount,
        matureAge: reportMatureAge,
        juvenileAge: reportJuvenileAge,
        checkpoints: selectionConfig.ontogeny.checkpoints,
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
  }

  for (const hRow of priorHistory) history.push(hRow);
  process.stderr.write(
    `[evolve-beauty] start preset=${selectionConfig.id} workers=${workerCount} init=${initTasks.length} gens=${generations} batch=${batchPerGeneration} climaxAge=${reportMatureAge}\n`,
  );
  ingestBatchResults(await evaluateBatchParallel(initTasks), startGenerationOffset);
  {
    const elSec = (performance.now() - t0) / 1000;
    const lastH = history[history.length - 1];
    process.stderr.write(
      `[evolve-beauty] init done (${elSec.toFixed(1)}s) | evals=${totalEvaluations} | niches=${lastH?.occupiedNiches ?? 0}/64 | best=${(lastH?.bestScore ?? 0).toFixed(4)}\n`,
    );
    if (outPath && checkpointEvery > 0) {
      writeFileSync(outPath, JSON.stringify(buildReport(startGenerationOffset, performance.now() - t0), null, 2), 'utf8');
    }
  }
  const genLoopStart = performance.now();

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
        const baseCtx = fixedContextPreset >= 0
          ? canonicalContexts[fixedContextPreset % canonicalContexts.length].runtime
          : br.pick(canonicalContexts).runtime;
        const ctx = mutateChemEnabled && br.chance(0.35)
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

      let ctxRuntime = fixedContextPreset >= 0
        ? canonicalContexts[fixedContextPreset % canonicalContexts.length].runtime
        : normalizeContext(pA.context);
      if (mutateChemEnabled && br.chance(stride === 'wild' ? 0.26 : 0.14)) {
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
    const loopElapsedSec = (performance.now() - genLoopStart) / 1000;
    const totalElapsedSec = (performance.now() - t0) / 1000;
    const rate = totalEvaluations / Math.max(0.1, totalElapsedSec);
    const etaSec = (loopElapsedSec / genStep) * (generations - genStep);
    const lastH = history[history.length - 1];
    const isCheckpoint = Boolean(outPath && checkpointEvery > 0 && (genStep % checkpointEvery === 0 || genStep === generations));
    if (isCheckpoint) {
      writeFileSync(outPath, JSON.stringify(buildReport(gen, performance.now() - t0), null, 2), 'utf8');
    }
    process.stderr.write(
      `[evolve-beauty] gen ${genStep}/${generations} (G${gen}) | evals=${totalEvaluations} (${rate.toFixed(1)}/s) | niches=${lastH?.occupiedNiches ?? 0}/64 | best=${(lastH?.bestScore ?? 0).toFixed(4)} | +${lastH?.upgrades ?? 0} | elapsed=${Math.round(totalElapsedSec)}s | ETA=${Math.round(etaSec)}s${isCheckpoint ? ' [saved]' : ''}\n`,
    );
  }

  await Promise.all(workers.map((w) => w.terminate()));
  const elapsedMs = performance.now() - t0;

  const totalGenerations = startGenerationOffset + generations;
  const report = buildReport(totalGenerations, elapsedMs);
  const { diverseChampions } = report;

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
      tiers: c.diagnostics.hierarchyDepth,
      neckProm: c.diagnostics.serialNeckProminence,
      organs: c.diagnostics.lobeCount,
      bladeFlare: c.diagnostics.meanBladeFlare,
      territories: c.diagnostics.effectiveTerritories,
      helixTwist: c.diagnostics.cumulativeHelicalTwist,
      gems: c.diagnostics.gemClusterCount,
      veins: c.diagnostics.veinCellFraction,
      collapses: c.diagnostics.apoptoticCollapseCount,
      t1Flips: c.diagnostics.t1EdgeFlipCount,
      macroTissue: c.macroTissueScore,
      terrBlade: c.territoryScore,
      arch: c.architectureScore,
      venGem: c.venationGemScore,
      ontSculpt: c.ontogenySculptScore,
      levels: c.diagnostics.levelCounts.join(','),
    })),
    historyTail: history.filter((_, i) => i === 0 || i % 7 === 0 || i === history.length - 1),
  }, null, 2));
}
