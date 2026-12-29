import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { forageWildGenotype } from '../src/data/babylonSeeds.js';
import {
  buildPresetSelectionConfig,
  evaluateGenotypeOntogenyGraph,
  randomizeSelectionConfig,
} from '../src/flower/aestheticFitness.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { Genotype } from '../src/flower/genotype.js';

function summarizeCriteriaTree(selectionConfig) {
  const kids = selectionConfig?.criteriaTree?.children || [];
  const active = kids
    .filter((c) => c.enabled !== false && c.role !== 'gate')
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, 2)
    .map((c) => (c.id || c.label || '')
      .replace(/^group_/, '')
      .replace(/_and_.*/, '')
      .replace(/_tree$/, ''));
  return active.length ? `rand(${active.join('+')})` : (selectionConfig?.id || 'randomized');
}

function makeRandomizedSpringContext(rng, presetIndex) {
  const base = BABYLON_AQUEDUCT_PRESETS[presetIndex % BABYLON_AQUEDUCT_PRESETS.length];
  let ctx = normalizeContext(base);
  ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.32);
  ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
  return ctx;
}

// ---------------------------------------------------------------------------
// Worker Thread: Independent Lineage Driven by Randomized Nested Criteria Tree
// ---------------------------------------------------------------------------
if (!isMainThread) {
  const cfg = workerData;
  const rng = new DeterministicRng(`round-worker:${cfg.round}:${cfg.workerId}:${cfg.seed}`);
  const deadlineMs = cfg.deadlineMs || 0;
  const profileSummary = summarizeCriteriaTree(cfg.selectionConfig);

  let best = null;
  let earlyRejectedCount = 0;
  const localPool = [];

  const registerResult = (genotype, context, origin, gen, earlyReject) => {
    const res = evaluateGenotypeOntogenyGraph({
      genotype,
      context,
      selectionConfig: cfg.selectionConfig,
      juvenileAge: cfg.juvenileAge,
      matureAge: cfg.evalAge,
      maxVertices: cfg.maxVertices,
      physicsStepsPerGrow: cfg.physicsSteps,
      earlyReject,
    });
    if (res.earlyRejected) earlyRejectedCount++;

    const mat = res.mature;
    const diag = mat.diagnostics || {};
    const entry = {
      id: `R${cfg.round}_W${String(cfg.workerId).padStart(2, '0')}_g${gen}`,
      workerId: cfg.workerId,
      role: cfg.role,
      criteriaProfile: profileSummary,
      selectionConfig: cfg.selectionConfig,
      parentId: cfg.parent?.id || null,
      mateId: cfg.mate?.id || null,
      origin,
      generation: gen,
      score: res.score,
      unfoldingBonus: res.unfoldingBonus,
      earlyRejected: res.earlyRejected,
      viable: Boolean(mat.validManifold && (diag.vertexCount || 0) >= 60),
      nicheKey: mat.niche?.key || '0-0-0',
      nicheLabel: `W${cfg.workerId} [${profileSummary}] · ${mat.niche?.label || ''}`,
      cleanlinessGate: mat.cleanlinessGate,
      euclideanGate: mat.euclideanGate,
      macroTissueScore: mat.macroTissueScore,
      territoryScore: mat.territoryScore,
      bladeChiralityScore: mat.bladeChiralityScore,
      foldingScore: mat.foldingScore,
      venationGemScore: mat.venationGemScore,
      ontogenySculptScore: mat.ontogenySculptScore,
      architectureScore: mat.architectureScore,
      symmetryScore: mat.symmetryScore,
      regularityScore: mat.regularityScore,
      chromaticScore: mat.chromaticScore,
      pollinatorScore: mat.pollinatorScore,
      ontogenyVitalityScore: mat.ontogenyVitalityScore,
      bestSymmetryOrder: mat.bestSymmetryOrder,
      ontogenyTrace: res.ontogenyTrace,
      diagnostics: diag,
      topology: {
        vertexCount: diag.vertexCount || 0,
        degree6Fraction: diag.deg6Ratio ?? 0,
        deg5to7Fraction: diag.regularRatio ?? 0,
        meanValenceJump: diag.meanEdgeDegJump ?? 0,
      },
      differentiation: {
        protoOrganScore: diag.protoOrganScore ?? 0,
        protoOrganCount: diag.protoOrganCount ?? 0,
        distinctTypes: diag.distinctCellTypes ?? 1,
        spatialCoherence: diag.protoOrganCoherence ?? 0,
        macroDomainCoverage: diag.protoOrganCoverage ?? 0,
        meanContrast: diag.protoOrganContrast ?? 0,
      },
      geneCount: genotype.genes.length,
      genotypeHex: genotype.toHexString(),
      contextTitle: normalizeContext(context).title,
      context: toCanonicalContextObject(context),
    };

    if (!res.earlyRejected && entry.viable) {
      localPool.push(entry);
      localPool.sort((a, b) => b.score - a.score);
      if (localPool.length > 8) localPool.length = 8;
      if (!best || entry.score > best.score) {
        best = entry;
      }
    } else if (!best && entry.viable) {
      best = entry;
    }
    return entry;
  };

  let totalEvals = 0;

  // Generation 0: Seed lineage
  if (cfg.mode === 'breed' && cfg.parent) {
    const parentGeno = Genotype.fromHexString(cfg.parent.genotypeHex);
    const parentCtx = normalizeContext(cfg.parent.context || BABYLON_AQUEDUCT_PRESETS[0]);
    const mateGeno = cfg.mate ? Genotype.fromHexString(cfg.mate.genotypeHex) : null;

    registerResult(parentGeno, parentCtx, 'parent-baseline', 0, false);
    totalEvals++;

    for (let i = 0; i < cfg.initBatch; i++) {
      let child = parentGeno;
      let ctx = parentCtx;
      if (cfg.role === 'hybrid' && mateGeno) {
        child = Genotype.crossover(parentGeno, mateGeno, rng);
        child = child.mutate({ stride: i % 2 === 0 ? 'refine' : 'explore', allowStructuralDrift: true, rng });
        if (cfg.mutateChemistry) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.22);
      } else if (cfg.role === 'chem-polish') {
        child = parentGeno.mutate({ stride: 'refine', allowStructuralDrift: false, rng });
        ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.30);
      } else if (cfg.role === 'explore') {
        child = parentGeno.mutate({ stride: 'explore', allowStructuralDrift: true, rng });
        if (cfg.mutateChemistry && rng.chance(0.5)) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.24);
      } else {
        child = parentGeno.mutate({ stride: 'refine', allowStructuralDrift: false, rng });
        if (cfg.mutateChemistry && rng.chance(0.35)) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.12);
      }
      registerResult(child, ctx, `init-${cfg.role}`, 0, true);
      totalEvals++;
    }
  } else {
    const workerBaseCtx = makeRandomizedSpringContext(rng, cfg.workerId - 1);
    for (let i = 0; i < cfg.initBatch; i++) {
      const ctx = i === 0 || !cfg.mutateChemistry
        ? workerBaseCtx
        : mutateContextChemistry(workerBaseCtx, rng.int(1, 0x7fffffff), 0.18);
      const g = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
      registerResult(g, ctx, 'random-seed', 0, i > 0);
      totalEvals++;
    }
  }

  parentPort.postMessage({
    type: 'progress',
    workerId: cfg.workerId,
    generation: 0,
    totalEvals,
    earlyRejectedCount,
    best,
  });

  // Main per-worker evolutionary loop (0 = open-ended)
  for (let gen = 1; cfg.generations === 0 || gen <= cfg.generations; gen++) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs) break;

    for (let b = 0; b < cfg.batchPerGen; b++) {
      if (deadlineMs > 0 && Date.now() >= deadlineMs) break;

      const pA = localPool.length ? rng.pick(localPool) : best;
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
          child = Genotype.crossover(child, Genotype.fromHexString(cfg.mate.genotypeHex), rng);
          origin = 'hybrid-cross';
        } else if (localPool.length >= 2 && rng.chance(0.42)) {
          const pB = rng.pick(localPool);
          child = Genotype.crossover(child, Genotype.fromHexString(pB.genotypeHex), rng);
          origin = 'intra-cross';
        }

        if (cfg.role === 'chem-polish') {
          child = child.mutate({ stride: 'refine', allowStructuralDrift: false, rng });
          if (cfg.mutateChemistry) ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
        } else if (cfg.role === 'explore') {
          const stride = rng.chance(0.65) ? 'explore' : 'wild';
          child = child.mutate({ stride, allowStructuralDrift: true, rng });
          if (cfg.mutateChemistry && rng.chance(0.35)) ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.22);
        } else if (cfg.role === 'refine') {
          const stride = rng.chance(0.75) ? 'refine' : 'explore';
          child = child.mutate({ stride, allowStructuralDrift: stride !== 'refine', rng });
          if (cfg.mutateChemistry && rng.chance(0.22)) ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), 0.12);
        } else {
          const r = rng.next();
          const stride = r < 0.42 ? 'refine' : r < 0.85 ? 'explore' : 'wild';
          child = child.mutate({ stride, allowStructuralDrift: stride !== 'refine', rng });
          if (cfg.mutateChemistry && rng.chance(0.28)) {
            ctx = mutateContextChemistry(ctx, rng.int(1, 0x7fffffff), stride === 'refine' ? 0.12 : 0.22);
          }
        }
      }

      registerResult(child, ctx, origin, gen, true);
      totalEvals++;
    }

    parentPort.postMessage({
      type: 'progress',
      workerId: cfg.workerId,
      generation: gen,
      totalEvals,
      earlyRejectedCount,
      best,
    });
  }

  parentPort.postMessage({
    type: 'done',
    workerId: cfg.workerId,
    totalEvals,
    earlyRejectedCount,
    best,
  });
} else {
  // -------------------------------------------------------------------------
  // Main Coordinator: 12-Core Per-Worker Randomized Nested Criteria Breeder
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
  const presetId = readStrArg('--preset', 'clean-regular-topology');
  const outPath = readStrArg('--out', 'public/evolution/beauty-archive.json');
  const childrenPerParent = Math.max(1, readArg('--children-per-parent', 4));
  const openEnded = args.includes('--open-ended') || readArg('--generations', 30) === 0;
  const generations = openEnded ? 0 : Math.max(1, readArg('--generations', 30));
  const batchPerGen = Math.max(2, readArg('--batch', 6));
  const initBatch = Math.max(2, readArg('--init', 4));
  const evalAge = Math.max(24, readArg('--age', 1000));
  const juvenileAge = Math.max(16, readArg('--juvenile-age', Math.min(220, Math.round(evalAge * 0.22))));
  const maxVertices = Math.max(120, readArg('--max-vertices', 2800));
  const physicsSteps = Math.max(0, readArg('--physics-steps', 0));
  const mutateChemistry = readArg('--mutate-chemistry', 1) !== 0;
  const randomizeCriteria = readArg('--randomize-criteria', 1) !== 0;
  const minutesCap = Math.max(0, readArg('--minutes', 0));
  const checkpointEvery = Math.max(1, readArg('--checkpoint-every', 1));
  const seed = readArg('--seed', Date.now() % 10000000);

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
  const baseConfig = buildPresetSelectionConfig(presetId);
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
    const wSeed = seed * 131 + (i + 1) * 7919;
    const wCfg = randomizeCriteria
      ? randomizeSelectionConfig(baseConfig, wSeed)
      : JSON.parse(JSON.stringify(baseConfig));
    wCfg.ontogeny.maxVertices = maxVertices;
    wCfg.ontogeny.physicsStepsPerGrow = physicsSteps;
    workerSpecs[i].selectionConfig = wCfg;
  }

  process.stderr.write(
    `[evolve-round] Round ${round} (${mode}) | workers=${workerSpecs.length} | basePreset=${presetId} | randomCriteriaTree=${randomizeCriteria ? 'all' : 'off'} | gens=${openEnded ? '∞' : generations} | batch=${batchPerGen} | age=${evalAge} (juv=${juvenileAge}) | maxV=${maxVertices} | chemMut=${mutateChemistry ? 'on' : 'off'}\n`,
  );
  process.stderr.write(
    `[evolve-round] trees: ${workerSpecs.map((s) => `W${s.workerId}=${summarizeCriteriaTree(s.selectionConfig)}`).join(', ')}\n`,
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
    const earlyRejected = [...workerStates.values()].reduce((sum, s) => sum + (s.earlyRejectedCount || 0), 0);
    const minGen = workerStates.size
      ? Math.min(...[...workerStates.values()].map((s) => s.generation || 0))
      : 0;
    const elapsedMs = performance.now() - t0;

    return {
      selectionConfig: baseConfig,
      roundMeta: {
        round,
        mode,
        seed,
        basePreset: presetId,
        randomizeCriteria,
        workers: workerSpecs.length,
        generations: minGen,
        targetGenerations: openEnded ? null : generations,
        evalAge,
        juvenileAge,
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
        mode: `nested-criteria-round-${round}-${mode} (${workerSpecs.length} workers, preset=${presetId}, climaxAge=${evalAge})`,
        seed,
        presetId,
        workers: workerSpecs.length,
        matureAge: evalAge,
        juvenileAge,
        maxVertices,
        generations: minGen,
        totalEvaluations: totalEvals,
        earlyRejectedCount: earlyRejected,
        promotedToMaturity: totalEvals - earlyRejected,
        elapsedMs: Number(elapsedMs.toFixed(1)),
        evaluationsPerSecond: Number(((totalEvals * 1000) / Math.max(1, elapsedMs)).toFixed(1)),
        occupiedNiches: ranked.length,
        totalNiches: workerSpecs.length,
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
      `[evolve-round] R${round} gen ${minGen}/${openEnded ? '∞' : generations} | evals=${payload.benchmark.totalEvaluations} (${payload.benchmark.evaluationsPerSecond}/s, rej=${payload.benchmark.earlyRejectedCount}) | ready=${payload.roundMeta.workerChampions.length}/${workerSpecs.length} | best=${best ? `${best.id} (${best.score.toFixed(4)}, deg6=${Math.round((best.diagnostics?.deg6Ratio || 0) * 100)}%, org=${best.diagnostics?.protoOrganCount ?? 0}, ch=${best.diagnostics?.chamberCount ?? 0})` : '—'} | elapsed=${elapsedSec}s${etaStr} [saved]\n`,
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
        juvenileAge,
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
          earlyRejectedCount: msg.earlyRejectedCount,
          best: msg.best,
        });
        maybeCheckpoint(false);
      } else if (msg.type === 'done') {
        workerStates.set(msg.workerId, {
          workerId: msg.workerId,
          generation: generations,
          totalEvals: msg.totalEvals,
          earlyRejectedCount: msg.earlyRejectedCount,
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
        criteriaProfile: c.criteriaProfile,
        role: c.role,
        parentId: c.parentId,
        score: c.score,
        V: c.diagnostics?.vertexCount,
        deg6: c.diagnostics?.deg6Ratio,
        reg57: c.diagnostics?.regularRatio,
        protoOrgans: c.diagnostics?.protoOrganCount,
        chambers: c.diagnostics?.chamberCount,
        contextTitle: c.contextTitle,
      })),
    },
    benchmark: finalPayload.benchmark,
  }, null, 2));
}
