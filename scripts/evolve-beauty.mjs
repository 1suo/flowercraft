import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { buildFounderLineages } from '../src/data/babylonSeeds.js';
import {
  buildIntrinsicGraphEmbedding,
  evaluateGenotypeOntogenyGraph,
  runMeshAestheticEvolution,
} from '../src/flower/aestheticFitness.js';
import { BABYLON_AQUEDUCT_PRESETS, toCanonicalContextObject } from '../src/flower/contextChemistry.js';
import { Genotype } from '../src/flower/genotype.js';

const args = process.argv.slice(2);
function readArg(flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return Number(args[idx + 1]);
  return fallback;
}
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 && outIdx + 1 < args.length ? args[outIdx + 1] : null;

const generations = readArg('--generations', 32);
const batchPerGeneration = readArg('--batch', 52);
const initialPopulation = readArg('--init', 96);
const matureAge = readArg('--age', 32);
const seed = readArg('--seed', 20261222);

const t0 = performance.now();

// 1. Evaluate current random ATCG-distribution founder seeds as baseline on identical mesh-graph criteria
const rawFounders = buildFounderLineages(2026);
const founderBaseline = rawFounders.map((f, idx) => {
  const genotype = Genotype.fromHexString(f.genotypeHex);
  const ctx = BABYLON_AQUEDUCT_PRESETS[idx % BABYLON_AQUEDUCT_PRESETS.length];
  const res = evaluateGenotypeOntogenyGraph({
    genotype,
    context: ctx,
    juvenileAge: 14,
    matureAge,
    maxVertices: 170,
  });
  return {
    name: f.name,
    seedKey: f.seedKey,
    genotypeHex: f.genotypeHex,
    context: toCanonicalContextObject(ctx),
    score: res.score,
    niche: res.mature.niche.label,
    cleanlinessGate: res.mature.cleanlinessGate,
    architectureScore: res.mature.architectureScore,
    symmetryScore: res.mature.symmetryScore,
    regularityScore: res.mature.regularityScore,
    chromaticScore: res.mature.chromaticScore,
    pollinatorScore: res.mature.pollinatorScore,
    ontogenyVitalityScore: res.mature.ontogenyVitalityScore,
    diagnostics: res.mature.diagnostics,
    embedding: buildIntrinsicGraphEmbedding(res.flower),
  };
});

// 2. Run automated pure Mesh-Graph Quality-Diversity (MAP-Elites) evolution
const evo = runMeshAestheticEvolution({
  seed,
  initialPopulation,
  generations,
  batchPerGeneration,
  juvenileAge: 14,
  matureAge,
  maxVertices: 170,
  coEvolveChemistry: true,
  seedGenotypes: rawFounders.map((f) => f.genotypeHex),
  contexts: BABYLON_AQUEDUCT_PRESETS,
});

const elapsedMs = performance.now() - t0;

// Select top diverse champions spanning distinct morphological habits & palettes
const topOverall = evo.elites.slice(0, 12);
const diverseChampions = [];
const seenHabits = new Set();
for (const elite of evo.elites) {
  const hKey = `${elite.metrics.niche.habitBin}:${elite.metrics.niche.symmetryBin}`;
  if (!seenHabits.has(hKey) || diverseChampions.length < 8) {
    if (!diverseChampions.includes(elite)) {
      diverseChampions.push(elite);
      seenHabits.add(hKey);
    }
  }
  if (diverseChampions.length >= 8) break;
}

function serializeElite(e, includeMesh = true) {
  const manifoldCheck = e.flower.hypergraph.validateManifold();
  return {
    id: e.id,
    generation: e.generation,
    origin: e.origin,
    score: e.score,
    unfoldingBonus: e.unfoldingBonus,
    nicheKey: e.metrics.niche.key,
    nicheLabel: e.metrics.niche.label,
    cleanlinessGate: e.metrics.cleanlinessGate,
    architectureScore: e.metrics.architectureScore,
    symmetryScore: e.metrics.symmetryScore,
    regularityScore: e.metrics.regularityScore,
    chromaticScore: e.metrics.chromaticScore,
    pollinatorScore: e.metrics.pollinatorScore,
    ontogenyVitalityScore: e.metrics.ontogenyVitalityScore,
    bestSymmetryOrder: e.metrics.bestSymmetryOrder,
    manifoldValid: manifoldCheck.valid && manifoldCheck.euler === 2,
    diagnostics: e.metrics.diagnostics,
    geneCount: e.genotype.genes.length,
    linearOpcodes: e.genotype.getLinearLength(),
    genotypeHex: e.genotypeHex,
    contextTitle: e.context.title,
    context: toCanonicalContextObject(e.context),
    embedding: includeMesh ? buildIntrinsicGraphEmbedding(e.flower) : undefined,
  };
}

const baselineMean = founderBaseline.reduce((s, f) => s + f.score, 0) / Math.max(1, founderBaseline.length);
const baselineBest = Math.max(...founderBaseline.map((f) => f.score));
const topMean8 = diverseChampions.reduce((s, e) => s + e.score, 0) / Math.max(1, diverseChampions.length);

const report = {
  benchmark: {
    mode: 'pure-mesh-graph-map-elites (zero PhysicsXPBD)',
    seed,
    generations,
    totalEvaluations: evo.totalEvaluations,
    elapsedMs: Number(elapsedMs.toFixed(1)),
    msPerEvaluation: Number((elapsedMs / Math.max(1, evo.totalEvaluations)).toFixed(3)),
    evaluationsPerSecond: Number(((evo.totalEvaluations * 1000) / Math.max(1, elapsedMs)).toFixed(1)),
    occupiedNiches: evo.occupiedNiches,
    totalNiches: evo.totalNiches,
    archiveCoveragePercent: Number(((evo.occupiedNiches / evo.totalNiches) * 100).toFixed(1)),
  },
  comparison: {
    randomAtcgFounderMeanScore: Number(baselineMean.toFixed(4)),
    randomAtcgFounderBestScore: Number(baselineBest.toFixed(4)),
    evolvedTopChampionScore: evo.elites[0]?.score ?? 0,
    evolvedTop8MeanScore: Number(topMean8.toFixed(4)),
    relativeGainVsFounderMean: Number(((topMean8 / Math.max(1e-4, baselineMean) - 1) * 100).toFixed(1)),
  },
  founderBaseline,
  history: evo.history,
  diverseChampions: diverseChampions.map((e) => serializeElite(e, true)),
  archiveElites: evo.elites.map((e) => serializeElite(e, false)),
  archiveSummary: topOverall.map((e) => serializeElite(e, false)),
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
    vertices: f.diagnostics.vertexCount,
    maxHop: f.diagnostics.maxHop,
    lobes: f.diagnostics.lobeCount,
    deg3: f.diagnostics.deg3Count,
    cleanliness: f.cleanlinessGate,
    arch: f.architectureScore,
    sym: f.symmetryScore,
    chroma: f.chromaticScore,
  })),
  topChampions: report.diverseChampions.map((c) => ({
    id: c.id,
    gen: c.generation,
    origin: c.origin,
    score: c.score,
    niche: c.nicheLabel,
    vertices: c.diagnostics.vertexCount,
    maxHop: c.diagnostics.maxHop,
    flare: c.diagnostics.flareRatio,
    lobes: c.diagnostics.lobeCount,
    symOrder: c.bestSymmetryOrder,
    clean: c.cleanlinessGate,
    arch: c.architectureScore,
    sym: c.symmetryScore,
    reg: c.regularityScore,
    chroma: c.chromaticScore,
    poll: c.pollinatorScore,
    deltaE: c.diagnostics.deltaEStemToCrown,
    synthMols: c.diagnostics.synthesizedMolecules,
    genesExpressed: `${c.diagnostics.expressedGenes}/${c.geneCount}`,
  })),
  historyTail: report.history.filter((_, i) => i === 0 || i % 8 === 0 || i === report.history.length - 1),
}, null, 2));
