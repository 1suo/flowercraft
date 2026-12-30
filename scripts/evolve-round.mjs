import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { forageWildGenotype } from '../src/data/babylonSeeds.js';
import {
  buildPresetSelectionConfig,
  evaluateGenotypeOntogenyGraph,
  evaluateMeshAestheticFitness,
  growProbeObservableFieldContext,
  randomizeSelectionConfig,
  rescoreExpressionEvaluation,
} from '../src/flower/aestheticFitness.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { Genotype } from '../src/flower/genotype.js';
import {
  buildCoEvolvingWorkerPortfolio,
  calibrateProgramPreferencesOnProbes,
  extractPhenotypeSignatureVector,
  finalizeExpressionProgram,
  generateRandomExpressionProgram,
  mutateExpressionProgram,
  signatureDistance,
  summarizeExpressionProgram,
} from '../src/flower/selectionExpressions.js';

function summarizeCriteriaTree(selectionConfig) {
  if (selectionConfig?.expressionProgram) {
    return selectionConfig.expressionProgram.summary
      || summarizeExpressionProgram(selectionConfig.expressionProgram);
  }
  if (selectionConfig?.id === 'balanced-climax-masterpiece') return selectionConfig.id;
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
  let profileSummary = summarizeCriteriaTree(cfg.selectionConfig);

  let best = null;
  let earlyRejectedCount = 0;
  const localPool = [];
  let pendingKillCmd = null;
  let externalArchiveSignatures = Array.isArray(cfg.initialArchiveSignatures)
    ? [...cfg.initialArchiveSignatures]
    : [];
  const localDiscoveredSignatures = [];

  function getActiveArchiveSignatures() {
    const merged = [...externalArchiveSignatures];
    for (const sig of localDiscoveredSignatures) {
      if (!merged.some((x) => signatureDistance(x, sig) < 0.012)) {
        merged.push(sig);
      }
      if (merged.length >= 112) break;
    }
    return merged;
  }

  function rescoreLocalPoolWithCurrentArchive() {
    const prog = cfg.selectionConfig?.expressionProgram;
    if (!prog || localPool.length === 0) return;
    const activeSigs = getActiveArchiveSignatures();
    for (const item of localPool) {
      if (item.expressionEvaluation) {
        item.expressionEvaluation = rescoreExpressionEvaluation(
          prog,
          item.expressionEvaluation,
          activeSigs,
        );
        item.localScore = item.expressionEvaluation.score;
      }
    }
    localPool.sort((a, b) => b.localScore - a.localScore || b.referenceScore - a.referenceScore);
    if (localPool.length > 8) localPool.length = 8;
    best = localPool[0] || best;
  }

  parentPort.on('message', (msg) => {
    if (msg?.type === 'sync_signatures' && Array.isArray(msg.signatures)) {
      externalArchiveSignatures = msg.signatures;
      rescoreLocalPoolWithCurrentArchive();
    } else if (msg?.type === 'kill_and_replace') {
      pendingKillCmd = msg;
    }
  });
  parentPort.unref();

  const registerResult = (genotype, context, origin, gen) => {
    const normCtx = normalizeContext(context);
    const activeSigs = getActiveArchiveSignatures();
    const res = evaluateGenotypeOntogenyGraph({
      genotype,
      context: normCtx,
      selectionConfig: cfg.selectionConfig,
      juvenileAge: cfg.juvenileAge,
      matureAge: cfg.evalAge,
      maxVertices: cfg.maxVertices,
      physicsStepsPerGrow: cfg.physicsSteps,
      earlyReject: true,
      archiveSignatures: activeSigs,
    });
    if (res.earlyRejected) earlyRejectedCount++;

    const mat = res.mature;
    const diag = mat.diagnostics || {};
    const viableMature = Boolean(!res.earlyRejected && mat.validManifold && (diag.vertexCount || 0) >= 60);

    const localScore = res.score;
    let referenceScore = localScore;
    if (viableMature && cfg.referenceConfig && res.flower) {
      const climaxMinV = cfg.evalAge >= 460 ? 950 : cfg.evalAge >= 250 ? 620 : 340;
      const climaxIdealV = cfg.evalAge >= 460 ? 1550 : cfg.evalAge >= 250 ? 960 : 540;
      const initialKeys = new Set(normCtx.molecules.map((m) => m.chemical.getStructuralKey()));
      const refEval = evaluateMeshAestheticFitness(res.flower, {
        targetMinVertices: climaxMinV,
        idealVertices: climaxIdealV,
        maxCleanVertices: Math.max(12000, cfg.maxVertices),
        initialContextKeys: initialKeys,
        selectionConfig: cfg.referenceConfig,
        ontogenyTrace: res.ontogenyTrace,
      });
      referenceScore = refEval.aestheticScore;
    }

    const ont = cfg.selectionConfig?.ontogeny || {};
    const epochTag = lineageEpoch > 0 ? `_L${lineageEpoch}` : '';
    const entry = {
      id: `R${cfg.round}_W${String(cfg.workerId).padStart(2, '0')}${epochTag}_g${gen}`,
      workerId: cfg.workerId,
      role: cfg.role,
      selectionStrategy: cfg.selectionStrategy || cfg.selectionConfig?.expressionProgram?.strategy || null,
      criteriaProfile: profileSummary,
      selectionConfig: cfg.selectionConfig,
      evalParams: {
        evalAge: cfg.evalAge,
        juvenileAge: cfg.juvenileAge,
        checkpoints: res.checkpoints || null,
        maxVertices: cfg.maxVertices,
        physicsStepsPerGrow: cfg.physicsSteps,
        terraceLight: ont.terraceLight ?? 0.9,
        terraceMoisture: ont.terraceMoisture ?? 0.9,
        maxRewritesPerTick: ont.maxRewritesPerTick ?? 3,
      },
      parentId: cfg.parent?.id || null,
      mateId: cfg.mate?.id || null,
      origin,
      generation: gen,
      localScore,
      referenceScore,
      score: referenceScore,
      unfoldingBonus: res.unfoldingBonus,
      earlyRejected: res.earlyRejected,
      viable: viableMature,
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
      expressionEvaluation: mat.expressionEvaluation || null,
      phenotypeSignature: mat.phenotypeSignature || null,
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
      contextTitle: normCtx.title,
      context: toCanonicalContextObject(normCtx),
    };

    // Strict mature-only eligibility: early-rejected juveniles can NEVER enter localPool or become best
    if (viableMature) {
      let archiveChanged = false;
      if (Array.isArray(entry.phenotypeSignature)) {
        if (!localDiscoveredSignatures.some((x) => signatureDistance(x, entry.phenotypeSignature) < 0.015)) {
          localDiscoveredSignatures.push(entry.phenotypeSignature);
          if (localDiscoveredSignatures.length > 48) localDiscoveredSignatures.shift();
          archiveChanged = true;
        }
      }
      localPool.push(entry);
      if (archiveChanged && cfg.selectionConfig?.expressionProgram) {
        // Re-evaluate all candidates in localPool against the identical updated archive
        rescoreLocalPoolWithCurrentArchive();
      } else {
        localPool.sort((a, b) => b.localScore - a.localScore || b.referenceScore - a.referenceScore);
        if (localPool.length > 8) localPool.length = 8;
        best = localPool[0] || best;
      }
    }
    return entry;
  };

  let totalEvals = 0;
  const startGen = Math.max(0, Number(cfg.startGeneration) || 0);
  let lineageGen = startGen;
  let lineageEpoch = 0;

  function buildReplacementSelectionConfig(cmd) {
    if (cmd.replacementSelectionConfig) {
      return cmd.replacementSelectionConfig;
    }
    const prevCfg = cfg.selectionConfig || buildPresetSelectionConfig('compositional-open-discovery');
    const prevProg = prevCfg.expressionProgram || null;
    const prevOnt = prevCfg.ontogeny ? { ...prevCfg.ontogeny } : {};
    const orgWeight = (prevProg?.organizationWeight != null && prevProg.organizationWeight > 0)
      ? prevProg.organizationWeight
      : (cfg.slotOrganizationWeight ?? 0);
    const prevStrategy = prevProg?.strategy && prevProg.strategy !== 'balanced-control'
      ? prevProg.strategy
      : 'random-ast';
    const noveltyWeight = prevProg?.noveltyWeight ?? 0.06;
    const diversityWeight = prevProg?.diversityWeight ?? 0.0;

    let nextProg;
    if (cmd.replacement === 'descendant' && cmd.sourceParent?.selectionConfig?.expressionProgram) {
      nextProg = mutateExpressionProgram(
        cmd.sourceParent.selectionConfig.expressionProgram,
        rng.int(1, 0x7fffffff),
        { strategy: 'mutated-parent', allowExtrinsic: true },
      );
    } else {
      nextProg = generateRandomExpressionProgram(rng.int(1, 0x7fffffff), {
        strategy: prevStrategy,
        allowExtrinsic: true,
        noveltyWeight,
        diversityWeight,
      });
    }
    nextProg = finalizeExpressionProgram({ ...nextProg, organizationWeight: orgWeight });

    const nextCfg = buildPresetSelectionConfig('compositional-open-discovery');
    nextCfg.ontogeny = {
      ...nextCfg.ontogeny,
      ...prevOnt,
      maxVertices: cfg.maxVertices,
      physicsStepsPerGrow: cfg.physicsSteps,
    };
    nextCfg.expressionProgram = nextProg;
    nextCfg.id = nextProg.id || 'compositional-open-discovery';
    nextCfg.label = `Compositional AST · ${nextProg.strategy || 'random-ast'}`;
    return nextCfg;
  }

  function executeKillAndReplace(cmd, workerGen) {
    localPool.length = 0;
    best = null;
    lineageEpoch++;
    cfg.selectionConfig = buildReplacementSelectionConfig(cmd);
    cfg.selectionStrategy = cfg.selectionConfig.expressionProgram?.strategy || 'random-ast';
    profileSummary = summarizeCriteriaTree(cfg.selectionConfig);
    if (cmd.replacement === 'descendant' && cmd.sourceParent?.genotypeHex) {
      lineageGen = Math.max(0, Number(cmd.sourceParent.generation) || 0) + 1;
      const srcGeno = Genotype.fromHexString(cmd.sourceParent.genotypeHex);
      const srcCtx = normalizeContext(cmd.sourceParent.context || BABYLON_AQUEDUCT_PRESETS[0]);
      const mateGeno = cmd.mateParent?.genotypeHex ? Genotype.fromHexString(cmd.mateParent.genotypeHex) : null;
      const attempts = Math.max(4, Math.min(8, cfg.initBatch));
      for (let i = 0; i < attempts; i++) {
        if (best) break;
        let child = mateGeno && rng.chance(0.45)
          ? Genotype.crossover(srcGeno, mateGeno, rng)
          : srcGeno;
        child = child.mutate({ stride: i % 2 === 0 ? 'explore' : 'refine', allowStructuralDrift: true, rng });
        const ctx = cfg.mutateChemistry
          ? mutateContextChemistry(srcCtx, rng.int(1, 0x7fffffff), 0.18)
          : srcCtx;
        registerResult(child, ctx, `killed->desc(${cmd.sourceParent.id || 'existing'})`, lineageGen);
        totalEvals++;
      }
      if (!best) {
        const fallbackCtx = cfg.mutateChemistry
          ? mutateContextChemistry(srcCtx, rng.int(1, 0x7fffffff), 0.12)
          : srcCtx;
        registerResult(srcGeno, fallbackCtx, `killed->clone(${cmd.sourceParent.id || 'existing'})`, lineageGen);
        totalEvals++;
      }
    } else {
      lineageGen = 0;
      const freshCtx = cfg.mutateChemistry
        ? makeRandomizedSpringContext(rng, rng.int(0, 1000))
        : normalizeContext(BABYLON_AQUEDUCT_PRESETS[(cfg.workerId - 1 + workerGen) % BABYLON_AQUEDUCT_PRESETS.length]);
      const maxAttempts = Math.max(cfg.initBatch, 24);
      for (let i = 0; i < maxAttempts; i++) {
        if (best) break;
        const ctx = i === 0 || !cfg.mutateChemistry
          ? freshCtx
          : mutateContextChemistry(freshCtx, rng.int(1, 0x7fffffff), 0.20);
        const g = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
        registerResult(g, ctx, 'killed->new-seed', lineageGen);
        totalEvals++;
      }
    }
    parentPort.postMessage({
      type: 'progress',
      workerId: cfg.workerId,
      generation: workerGen,
      totalEvals,
      earlyRejectedCount,
      best,
      forceCheckpoint: true,
      killedCommandId: cmd.commandId || null,
    });
  }

  // Generation 0: Seed lineage (or restore resumed worker champion)
  if (cfg.resumedChampion?.genotypeHex) {
    const resGeno = Genotype.fromHexString(cfg.resumedChampion.genotypeHex);
    const resCtx = normalizeContext(cfg.resumedChampion.context || BABYLON_AQUEDUCT_PRESETS[0]);
    registerResult(resGeno, resCtx, 'resumed-champion', startGen);
    totalEvals++;
    if (!best) {
      best = cfg.resumedChampion;
      localPool.push(cfg.resumedChampion);
    }
  } else if (cfg.mode === 'breed' && cfg.parent) {
    const parentGeno = Genotype.fromHexString(cfg.parent.genotypeHex);
    const parentCtx = normalizeContext(cfg.parent.context || BABYLON_AQUEDUCT_PRESETS[0]);
    const mateGeno = cfg.mate ? Genotype.fromHexString(cfg.mate.genotypeHex) : null;

    registerResult(parentGeno, parentCtx, 'parent-baseline', 0);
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
        if (cfg.mutateChemistry) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.30);
      } else if (cfg.role === 'explore') {
        child = parentGeno.mutate({ stride: 'explore', allowStructuralDrift: true, rng });
        if (cfg.mutateChemistry && rng.chance(0.5)) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.24);
      } else {
        child = parentGeno.mutate({ stride: 'refine', allowStructuralDrift: false, rng });
        if (cfg.mutateChemistry && rng.chance(0.35)) ctx = mutateContextChemistry(parentCtx, rng.int(1, 0x7fffffff), 0.12);
      }
      registerResult(child, ctx, `init-${cfg.role}`, 0);
      totalEvals++;
    }
  } else {
    const workerBaseCtx = cfg.mutateChemistry
      ? makeRandomizedSpringContext(rng, cfg.workerId - 1)
      : normalizeContext(BABYLON_AQUEDUCT_PRESETS[(cfg.workerId - 1) % BABYLON_AQUEDUCT_PRESETS.length]);
    const maxFounderAttempts = Math.max(cfg.initBatch, 24);
    for (let i = 0; i < maxFounderAttempts; i++) {
      if (i >= cfg.initBatch && best) break;
      const ctx = i === 0 || !cfg.mutateChemistry
        ? workerBaseCtx
        : mutateContextChemistry(workerBaseCtx, rng.int(1, 0x7fffffff), 0.18);
      const g = forageWildGenotype(rng.int(1, 0x7fffffff), ctx);
      registerResult(g, ctx, 'random-seed', 0);
      totalEvals++;
    }
  }

  parentPort.postMessage({
    type: 'progress',
    workerId: cfg.workerId,
    generation: startGen,
    totalEvals,
    earlyRejectedCount,
    best,
  });

  // Main per-worker evolutionary loop (0 = open-ended)
  let lastCompletedGen = startGen;
  for (let gen = startGen + 1; cfg.generations === 0 || gen <= startGen + cfg.generations; gen++) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs) break;
    lastCompletedGen = gen;

    if (pendingKillCmd) {
      const cmd = pendingKillCmd;
      pendingKillCmd = null;
      executeKillAndReplace(cmd, gen);
      await new Promise((r) => setImmediate(r));
      continue;
    }

    lineageGen++;

    for (let b = 0; b < cfg.batchPerGen; b++) {
      if (deadlineMs > 0 && Date.now() >= deadlineMs) break;
      if (pendingKillCmd) {
        const cmd = pendingKillCmd;
        pendingKillCmd = null;
        executeKillAndReplace(cmd, gen);
        break;
      }

      const pA = localPool.length ? rng.pick(localPool) : best;
      let child;
      let ctx;
      let origin = cfg.role;

      if (!pA || (cfg.mode === 'explore' && rng.chance(0.12))) {
        ctx = cfg.mutateChemistry
          ? makeRandomizedSpringContext(rng, cfg.workerId - 1 + b)
          : normalizeContext(BABYLON_AQUEDUCT_PRESETS[(cfg.workerId - 1 + b) % BABYLON_AQUEDUCT_PRESETS.length]);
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

      registerResult(child, ctx, origin, lineageGen);
      totalEvals++;
      await new Promise((r) => setImmediate(r));
    }

    parentPort.postMessage({
      type: 'progress',
      workerId: cfg.workerId,
      generation: gen,
      totalEvals,
      earlyRejectedCount,
      best,
    });
    // Yield briefly between generations so coordinator archive signature updates arrive
    await new Promise((r) => setImmediate(r));
  }

  parentPort.removeAllListeners('message');
  parentPort.postMessage({
    type: 'done',
    workerId: cfg.workerId,
    generation: lastCompletedGen,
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

  const hasParentsFlag = args.includes('--parents');
  const hasParentIdsFlag = args.includes('--parent-ids');
  const hasPresetFlag = args.includes('--preset');
  const hasMaxVerticesFlag = args.includes('--max-vertices');
  const parentsPath = readStrArg('--parents', null);
  const parentIdsArg = readStrArg('--parent-ids', null);
  const resumeArchivePath = readStrArg('--resume-archive', null);
  const controlFilePath = readStrArg('--control-file', null);
  const outPath = readStrArg('--out', 'public/evolution/beauty-archive.json');
  const childrenPerParent = Math.max(1, readArg('--children-per-parent', 4));
  const openEnded = args.includes('--open-ended') || readArg('--generations', 30) === 0;
  const generations = openEnded ? 0 : Math.max(1, readArg('--generations', 30));
  const batchPerGen = Math.max(2, readArg('--batch', 6));
  const initBatch = Math.max(2, readArg('--init', 4));
  const evalAge = Math.max(24, readArg('--age', 1000));
  const juvenileAge = Math.max(16, readArg('--juvenile-age', Math.min(220, Math.round(evalAge * 0.22))));
  const defaultMaxVertices = Math.max(2800, 4 + evalAge * 3 + 250);
  const maxVertices = Math.max(120, hasMaxVerticesFlag ? readArg('--max-vertices', defaultMaxVertices) : defaultMaxVertices);
  const physicsSteps = Math.max(0, readArg('--physics-steps', 0));
  const mutateChemistry = readArg('--mutate-chemistry', 1) !== 0;
  const randomizeCriteria = readArg('--randomize-criteria', 1) !== 0;
  const criteriaMode = readStrArg('--criteria-mode', 'mixed');
  if (!['mixed', 'compositional', 'legacy'].includes(criteriaMode)) {
    throw new Error('Expected --criteria-mode mixed, compositional or legacy');
  }
  const organizationWeight = readArg('--organization-weight', 0.8);
  if (!(organizationWeight >= 0 && organizationWeight <= 1)) {
    throw new Error('Expected --organization-weight between 0 and 1');
  }
  const presetId = hasPresetFlag
    ? readStrArg('--preset', 'ungated-diagnostic-reference')
    : (randomizeCriteria && criteriaMode !== 'legacy' ? 'ungated-diagnostic-reference' : 'clean-regular-topology');
  const minutesCap = Math.max(0, readArg('--minutes', 0));
  const checkpointEvery = Math.max(1, readArg('--checkpoint-every', 1));
  const seed = readArg('--seed', Date.now() % 10000000);

  let selectedParents = [];
  let prevRound = 0;
  if (hasParentsFlag) {
    if (!parentsPath || !existsSync(parentsPath)) {
      process.stderr.write(`[evolve-round] ERROR: --parents file not found: ${parentsPath || '(empty)'}\n`);
      process.exit(1);
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(parentsPath, 'utf8'));
    } catch (err) {
      process.stderr.write(`[evolve-round] ERROR: failed to parse --parents JSON (${parentsPath}): ${err.message}\n`);
      process.exit(1);
    }
    const list = Array.isArray(parsed) ? parsed : (parsed.parents || parsed.selectedParents || []);
    selectedParents = list.filter((p) => p && typeof p.genotypeHex === 'string' && p.genotypeHex.length > 0);
    if (selectedParents.length === 0) {
      process.stderr.write(`[evolve-round] ERROR: --parents file "${parentsPath}" contained 0 valid parent genotypes.\n`);
      process.exit(1);
    }
    prevRound = Number(parsed.fromRound || parsed.round || 0);
  } else if (hasParentIdsFlag) {
    const wantedList = (parentIdsArg || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (wantedList.length === 0) {
      process.stderr.write('[evolve-round] ERROR: --parent-ids was specified with no parent IDs.\n');
      process.exit(1);
    }
    if (!existsSync(outPath)) {
      process.stderr.write(`[evolve-round] ERROR: archive "${outPath}" not found for --parent-ids lookup.\n`);
      process.exit(1);
    }
    const prevArchive = JSON.parse(readFileSync(outPath, 'utf8'));
    prevRound = Number(prevArchive.roundMeta?.round || 0);
    const pool = [
      ...(prevArchive.roundMeta?.workerChampions || []),
      ...(prevArchive.diverseChampions || []),
      ...(prevArchive.archiveElites || []),
    ];
    const missing = [];
    for (const id of wantedList) {
      const found = pool.find((item) => item?.id === id && typeof item.genotypeHex === 'string');
      if (!found) missing.push(id);
      else if (!selectedParents.some((p) => p.id === id)) selectedParents.push(found);
    }
    if (missing.length > 0 || selectedParents.length === 0) {
      process.stderr.write(`[evolve-round] ERROR: unresolved --parent-ids in "${outPath}": ${missing.join(', ')}\n`);
      process.exit(1);
    }
  }

  let resumedArchive = null;
  if (resumeArchivePath) {
    if (!existsSync(resumeArchivePath)) {
      process.stderr.write(`[evolve-round] ERROR: --resume-archive not found: ${resumeArchivePath}\n`);
      process.exit(1);
    }
    resumedArchive = JSON.parse(readFileSync(resumeArchivePath, 'utf8'));
  }

  const mode = selectedParents.length > 0 ? 'breed' : (resumedArchive?.roundMeta?.mode || 'explore');
  const round = resumedArchive?.roundMeta?.round ? Number(resumedArchive.roundMeta.round) : (prevRound + 1);
  const defaultWorkers = mode === 'breed'
    ? selectedParents.length * childrenPerParent
    : Math.min(12, Math.max(2, os.cpus().length - 2));
  const workerCount = Math.max(1, Math.min(64, readArg('--workers', defaultWorkers)));

  const CHILD_ROLES = ['refine', 'explore', 'chem-polish', 'hybrid'];
  const deadlineMs = minutesCap > 0 ? Date.now() + minutesCap * 60 * 1000 : 0;
  const baseConfig = buildPresetSelectionConfig(presetId);
  baseConfig.ontogeny.maxVertices = maxVertices;
  baseConfig.ontogeny.physicsStepsPerGrow = physicsSteps;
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

  let initialArchiveSignatures = selectedParents
    .map((p) => p.phenotypeSignature)
    .filter((sig) => Array.isArray(sig) && sig.length > 0);
  let sharedProbeFieldContexts = [];

  if (randomizeCriteria && criteriaMode !== 'legacy') {
    // Build a fast diverse probe specimen panel using the exact same two-checkpoint
    // contour-tree + proto-organ + temporal-delta + 3D extrinsic field pipeline
    // as mature ontogeny evaluation.
    const probeRng = new DeterministicRng(`probe-panel:${round}:${seed}`);
    const probeFieldContexts = [];
    const probeSignatures = [...initialArchiveSignatures];
    const probeMatureAge = Math.min(210, Math.max(52, Math.round(evalAge * 0.26)));
    const probeJuvAge = Math.max(16, Math.round(probeMatureAge * 0.34));
    const probeMaxV = Math.min(820, maxVertices);
    const probeCount = 8;

    for (let p = 0; p < probeCount; p++) {
      let g;
      let ctx;
      if (p < selectedParents.length && p < 3) {
        g = Genotype.fromHexString(selectedParents[p].genotypeHex);
        ctx = normalizeContext(selectedParents[p].context || BABYLON_AQUEDUCT_PRESETS[0]);
      } else {
        ctx = makeRandomizedSpringContext(probeRng, p);
        g = forageWildGenotype(probeRng.int(1, 0x7fffffff), ctx);
      }
      const fCtx = growProbeObservableFieldContext({
        genotype: g,
        context: ctx,
        juvenileAge: probeJuvAge,
        matureAge: probeMatureAge,
        maxVertices: probeMaxV,
        needsExtrinsic: true,
      });
      if (fCtx) {
        probeFieldContexts.push(fCtx);
        probeSignatures.push(extractPhenotypeSignatureVector(fCtx));
      }
    }

    sharedProbeFieldContexts = probeFieldContexts;
    initialArchiveSignatures = probeSignatures.slice(0, 32);
    const parentPrograms = selectedParents
      .map((p) => p.selectionConfig?.expressionProgram)
      .filter((prog) => prog && Array.isArray(prog.clauses) && prog.clauses.length > 0);

    const mixed = criteriaMode === 'mixed';
    const controlCount = mixed ? Math.floor(workerSpecs.length / 4) : 0;
    const freeCount = mixed ? Math.floor(workerSpecs.length / 6) : 0;
    const slotOrgWeights = mixed
      ? workerSpecs.map((_, i) => (i < workerSpecs.length - freeCount ? organizationWeight : 0))
      : [];
    const programs = buildCoEvolvingWorkerPortfolio({
      controlCount,
      organizationWeights: slotOrgWeights,
      workerCount: workerSpecs.length,
      seed,
      parentPrograms,
      probeFieldContexts,
      probeSignatures: initialArchiveSignatures,
      allowExtrinsic: true,
    });

    for (let i = 0; i < workerSpecs.length; i++) {
      workerSpecs[i].slotOrganizationWeight = slotOrgWeights[i] ?? 0;
      if (i < controlCount) {
        const control = buildPresetSelectionConfig('balanced-climax-masterpiece');
        control.ontogeny.maxVertices = maxVertices;
        control.ontogeny.physicsStepsPerGrow = physicsSteps;
        // Score the mature legacy tree even when its juvenile gate would reject every seed.
        control.ontogeny.earlyReject = { mode: 'survival-only', minVertices: 28, maxPhysicalCollapsePacking: null };
        workerSpecs[i].selectionConfig = control;
        workerSpecs[i].selectionStrategy = 'balanced-control';
        continue;
      }
      const prog = programs[i];
      const wCfg = JSON.parse(JSON.stringify(baseConfig));
      wCfg.id = 'compositional-open-discovery';
      wCfg.title = `W${i + 1} ${prog.summary}`;
      wCfg.description = `Co-evolving compositional field-operator AST (${prog.strategy})`;
      wCfg.ontogeny.maxVertices = maxVertices;
      wCfg.ontogeny.physicsStepsPerGrow = physicsSteps;
      wCfg.ontogeny.earlyReject = {
        ...wCfg.ontogeny.earlyReject,
        mode: 'survival-only',
        minVertices: 28,
        ...(mixed ? { maxPhysicalCollapsePacking: null } : {}),
      };
      wCfg.expressionProgram = prog;
      workerSpecs[i].selectionConfig = wCfg;
      workerSpecs[i].selectionStrategy = prog.strategy;
    }
  } else {
    for (let i = 0; i < workerSpecs.length; i++) {
      const wSeed = seed * 131 + (i + 1) * 7919;
      const wCfg = randomizeCriteria
        ? randomizeSelectionConfig(baseConfig, wSeed)
        : JSON.parse(JSON.stringify(baseConfig));
      wCfg.ontogeny.maxVertices = maxVertices;
      wCfg.ontogeny.physicsStepsPerGrow = physicsSteps;
      workerSpecs[i].selectionConfig = wCfg;
      workerSpecs[i].selectionStrategy = randomizeCriteria ? 'randomized-tree' : 'fixed-preset';
    }
  }

  if (resumedArchive?.roundMeta?.workerChampions?.length) {
    const resumedList = resumedArchive.roundMeta.workerChampions;
    for (let i = 0; i < workerSpecs.length; i++) {
      const prevChamp = resumedList.find((c) => Number(c.workerId) === workerSpecs[i].workerId) || resumedList[i];
      if (!prevChamp) continue;
      if (prevChamp.selectionConfig) {
        const wCfg = JSON.parse(JSON.stringify(prevChamp.selectionConfig));
        wCfg.ontogeny = { ...(wCfg.ontogeny || {}), maxVertices, physicsStepsPerGrow: physicsSteps };
        workerSpecs[i].selectionConfig = wCfg;
      }
      workerSpecs[i].role = prevChamp.role || workerSpecs[i].role;
      workerSpecs[i].selectionStrategy = prevChamp.selectionStrategy || workerSpecs[i].selectionStrategy;
      workerSpecs[i].resumedChampion = prevChamp;
      workerSpecs[i].startGeneration = Number(prevChamp.generation) || Number(resumedArchive.roundMeta?.generations) || 0;
    }
  }

  process.stderr.write(
    `[evolve-round] Round ${round} (${mode}) | workers=${workerSpecs.length} | criteriaMode=${randomizeCriteria ? criteriaMode : 'fixed'} | refPreset=${presetId} | gens=${openEnded ? '∞' : generations} | batch=${batchPerGen} | age=${evalAge} (juv=${juvenileAge}) | maxV=${maxVertices} | chemMut=${mutateChemistry ? 'on' : 'off'}${resumedArchive ? ` | resumed=${resumeArchivePath}` : ''}\n`,
  );
  process.stderr.write(
    `[evolve-round] trees: ${workerSpecs.map((s) => `W${s.workerId}(${s.role}/${s.selectionStrategy || 'tree'})=${summarizeCriteriaTree(s.selectionConfig)}`).join(', ')}\n`,
  );

  const workerStates = new Map();
  let lastSavedGen = -1;
  const selfPath = fileURLToPath(import.meta.url);
  const liveWorkers = [];
  const workerById = new Map();
  const coordinatorSignatures = [...initialArchiveSignatures];
  const effectiveControlPath = controlFilePath || (outPath ? `${outPath}.commands.jsonl` : null);
  const processedCommandIds = new Set();

  function pickReplacementSurvivor(targetWorkerId, preferredSourceId = null) {
    if (preferredSourceId != null) {
      const exact = workerStates.get(Number(preferredSourceId))?.best;
      if (exact?.genotypeHex) return exact;
    }
    const others = [...workerStates.values()]
      .filter((s) => s.workerId !== targetWorkerId && s.best?.genotypeHex)
      .map((s) => s.best)
      .sort((a, b) => (b.localScore ?? b.score ?? 0) - (a.localScore ?? a.score ?? 0));
    if (!others.length) return null;
    const topK = others.slice(0, Math.min(5, others.length));
    return topK[Math.floor(Math.random() * topK.length)];
  }

  function pollControlCommands() {
    if (!effectiveControlPath || !existsSync(effectiveControlPath)) return;
    let raw;
    try {
      raw = readFileSync(effectiveControlPath, 'utf8');
    } catch {
      return;
    }
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      let cmd;
      try {
        cmd = JSON.parse(line);
      } catch {
        continue;
      }
      const cmdId = String(cmd.id || `${cmd.action}:${cmd.workerId}:${cmd.ts || line}`);
      if (processedCommandIds.has(cmdId)) continue;
      processedCommandIds.add(cmdId);

      if (cmd.action === 'kill_worker') {
        const targetId = Number(cmd.workerId);
        const w = workerById.get(targetId);
        if (!w) continue;
        const replacement = cmd.replacement === 'new' ? 'new' : 'descendant';
        let sourceParent = null;
        let mateParent = null;
        if (replacement === 'descendant') {
          if (typeof cmd.sourceGenotypeHex === 'string' && cmd.sourceGenotypeHex.length > 0) {
            sourceParent = {
              id: cmd.sourceId || 'picked',
              generation: Number(cmd.sourceGeneration) || 0,
              genotypeHex: cmd.sourceGenotypeHex,
              context: cmd.sourceContext || null,
              selectionConfig: cmd.sourceSelectionConfig || null,
            };
          } else {
            const surv = pickReplacementSurvivor(targetId, cmd.sourceWorkerId ?? null);
            if (surv) {
              sourceParent = {
                id: surv.id,
                generation: Number(surv.generation) || 0,
                genotypeHex: surv.genotypeHex,
                context: surv.context,
                selectionConfig: surv.selectionConfig || null,
              };
            }
          }
          const mateSurv = pickReplacementSurvivor(targetId, null);
          if (mateSurv && mateSurv.id !== sourceParent?.id) {
            mateParent = { id: mateSurv.id, genotypeHex: mateSurv.genotypeHex };
          }
        }
        // Build and probe-calibrate replacement selection AST on coordinator (preserving slot organizationWeight)
        let replacementSelectionConfig = null;
        const spec = workerSpecs.find((s) => s.workerId === targetId);
        if (spec && criteriaMode !== 'legacy') {
          const prevCfg = workerStates.get(targetId)?.best?.selectionConfig || spec.selectionConfig;
          const prevProg = prevCfg?.expressionProgram || null;
          const orgWeight = (prevProg?.organizationWeight != null && prevProg.organizationWeight > 0)
            ? prevProg.organizationWeight
            : (spec.slotOrganizationWeight ?? 0);
          const prevStrategy = prevProg?.strategy && prevProg.strategy !== 'balanced-control'
            ? prevProg.strategy
            : 'random-ast';
          const killSeed = (Date.now() ^ (targetId * 2654435761)) >>> 0;
          let nextProg = (replacement === 'descendant' && sourceParent?.selectionConfig?.expressionProgram)
            ? mutateExpressionProgram(sourceParent.selectionConfig.expressionProgram, killSeed, {
              strategy: 'mutated-parent',
              allowExtrinsic: true,
            })
            : generateRandomExpressionProgram(killSeed, {
              strategy: prevStrategy,
              allowExtrinsic: true,
              noveltyWeight: prevProg?.noveltyWeight ?? 0.06,
              diversityWeight: prevProg?.diversityWeight ?? 0.0,
            });
          if (sharedProbeFieldContexts.length >= 4) {
            nextProg = calibrateProgramPreferencesOnProbes(nextProg, sharedProbeFieldContexts);
          }
          nextProg = finalizeExpressionProgram({ ...nextProg, organizationWeight: orgWeight });
          const nextCfg = buildPresetSelectionConfig('compositional-open-discovery');
          nextCfg.ontogeny = {
            ...nextCfg.ontogeny,
            ...(prevCfg?.ontogeny || {}),
            maxVertices,
            physicsStepsPerGrow: physicsSteps,
          };
          nextCfg.expressionProgram = nextProg;
          nextCfg.id = nextProg.id || 'compositional-open-discovery';
          nextCfg.label = `Compositional AST · ${nextProg.strategy || 'random-ast'}`;
          replacementSelectionConfig = nextCfg;
        }

        process.stderr.write(
          `[evolve-round] CONTROL kill W${targetId} -> ${replacement}${sourceParent ? ` (${sourceParent.id})` : ''}${replacementSelectionConfig ? ` [${summarizeCriteriaTree(replacementSelectionConfig)} orgW=${replacementSelectionConfig.expressionProgram?.organizationWeight}]` : ''}\n`,
        );
        try {
          w.postMessage({
            type: 'kill_and_replace',
            commandId: cmdId,
            replacement: sourceParent ? replacement : 'new',
            sourceParent,
            mateParent,
            replacementSelectionConfig,
          });
        } catch {}
      }
    }
  }

  function collectActiveSignaturePool() {
    const activeChampionSigs = [...workerStates.values()]
      .map((s) => s.best?.phenotypeSignature)
      .filter((sig) => Array.isArray(sig) && sig.length > 0);
    const pool = [...activeChampionSigs];
    for (const hist of coordinatorSignatures) {
      if (!pool.some((x) => signatureDistance(x, hist) < 0.012)) {
        pool.push(hist);
      }
      if (pool.length >= 96) break;
    }
    return pool;
  }

  function buildOutputPayload() {
    const sigPool = collectActiveSignaturePool();
    const workerChampions = [...workerStates.values()]
      .filter((s) => s.best)
      .sort((a, b) => a.workerId - b.workerId)
      .map((s) => {
        const champ = { ...s.best };
        const prog = champ.selectionConfig?.expressionProgram;
        if (prog && champ.expressionEvaluation) {
          champ.expressionEvaluation = rescoreExpressionEvaluation(
            prog,
            champ.expressionEvaluation,
            sigPool,
          );
          champ.localScore = champ.expressionEvaluation.score;
        }
        return champ;
      });
    // Rank globally by comparable ungated diagnostic reference score (tie-break by localScore)
    const ranked = [...workerChampions].sort(
      (a, b) => ((b.referenceScore ?? b.score) - (a.referenceScore ?? a.score))
        || ((b.localScore ?? 0) - (a.localScore ?? 0)),
    );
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
        referencePreset: presetId,
        criteriaMode: randomizeCriteria ? criteriaMode : 'fixed',
        randomizeCriteria,
        workers: workerSpecs.length,
        generations: minGen,
        targetGenerations: openEnded ? null : generations,
        evalAge,
        juvenileAge,
        maxVertices,
        physicsStepsPerGrow: physicsSteps,
        terraceLight: baseConfig.ontogeny?.terraceLight ?? 0.9,
        terraceMoisture: baseConfig.ontogeny?.terraceMoisture ?? 0.9,
        maxRewritesPerTick: baseConfig.ontogeny?.maxRewritesPerTick ?? 3,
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
      `[evolve-round] R${round} gen ${minGen}/${openEnded ? '∞' : generations} | evals=${payload.benchmark.totalEvaluations} (${payload.benchmark.evaluationsPerSecond}/s, rej=${payload.benchmark.earlyRejectedCount}) | ready=${payload.roundMeta.workerChampions.length}/${workerSpecs.length} | bestRef=${best ? `${best.id} (ref=${(best.referenceScore ?? best.score).toFixed(4)}, loc=${(best.localScore ?? best.score).toFixed(4)}, deg6=${Math.round((best.diagnostics?.deg6Ratio || 0) * 100)}%, org=${best.diagnostics?.protoOrganCount ?? 0}, ch=${best.diagnostics?.chamberCount ?? 0})` : '—'} | elapsed=${elapsedSec}s${etaStr} [saved]\n`,
    );
  }

  function broadcastArchiveSignatures() {
    for (const s of workerStates.values()) {
      const sig = s.best?.phenotypeSignature;
      if (Array.isArray(sig) && !coordinatorSignatures.some((x) => signatureDistance(x, sig) < 0.012)) {
        coordinatorSignatures.push(sig);
      }
    }
    if (coordinatorSignatures.length > 96) {
      coordinatorSignatures.splice(0, coordinatorSignatures.length - 96);
    }
    const sigPool = collectActiveSignaturePool();
    for (const w of liveWorkers) {
      try {
        w.postMessage({ type: 'sync_signatures', signatures: sigPool });
      } catch {}
    }
  }

  const promises = workerSpecs.map((spec) => new Promise((resolve, reject) => {
    const w = new Worker(selfPath, {
      workerData: {
        ...spec,
        referenceConfig: baseConfig,
        initialArchiveSignatures,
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
    liveWorkers.push(w);
    workerById.set(spec.workerId, w);
    w.on('message', (msg) => {
      if (msg.type === 'progress') {
        workerStates.set(msg.workerId, {
          workerId: msg.workerId,
          generation: msg.generation,
          totalEvals: msg.totalEvals,
          earlyRejectedCount: msg.earlyRejectedCount,
          best: msg.best,
        });
        broadcastArchiveSignatures();
        pollControlCommands();
        maybeCheckpoint(Boolean(msg.forceCheckpoint));
      } else if (msg.type === 'done') {
        workerStates.set(msg.workerId, {
          workerId: msg.workerId,
          generation: msg.generation ?? generations,
          totalEvals: msg.totalEvals,
          earlyRejectedCount: msg.earlyRejectedCount,
          best: msg.best,
        });
        w.unref();
        resolve();
      }
    });
    w.on('error', reject);
  }));

  const controlPollTimer = setInterval(pollControlCommands, 2000);
  controlPollTimer.unref();

  await Promise.all(promises);
  clearInterval(controlPollTimer);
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
        selectionStrategy: c.selectionStrategy,
        parentId: c.parentId,
        referenceScore: c.referenceScore,
        localScore: c.localScore,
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
