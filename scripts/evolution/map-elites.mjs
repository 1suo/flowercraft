import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { morphologyNicheKey } from './primitive-fit.mjs';

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
}

export function evolutionConfigHash(config) {
  return `primitive-v1:${fnv1a(JSON.stringify(stableValue(config)))}`;
}

export function mutationLane(index, count) {
  const ratio = (index + 0.5) / Math.max(1, count);
  if (ratio < 0.45) return 'local';
  if (ratio < 0.70) return 'medium';
  if (ratio < 0.85) return 'broad';
  return 'fresh';
}

export function provisionalTopologyNicheKey(entry) {
  const morphology = entry?.morphology || {};
  const scores = morphology.scores || {};
  const partCount = morphology.decomposition?.partCount || morphology.parts?.length || 0;
  const bucket = (value, count = 5) => Math.min(
    count - 1,
    Math.max(0, Math.floor((Number(value) || 0) * count)),
  );
  return JSON.stringify({
    topology: morphologyNicheKey(morphology),
    cleanliness: bucket(scores.combinatorialCleanliness),
    coverage: bucket(scores.selectionCoverage ?? scores.classifiedAreaRatio),
    weakFit: bucket(scores.weakPartRobustness),
    branching: bucket(scores.branchingSimplicity),
    rings: bucket(scores.cutRingThickness),
    parts: Math.min(5, Math.floor(partCount / 4)),
  });
}

function rankedProvisionalEntries(entries) {
  return entries
    .filter((entry) => entry?.genotype && entry?.morphology?.integrity?.hardEligible)
    .sort((left, right) => (
      (Number(right.score) || 0) - (Number(left.score) || 0)
      || String(left.id || '').localeCompare(String(right.id || ''))
    ));
}

export function retainProvisionalCandidates(entries, limit, champion = null) {
  const target = Math.max(1, Math.round(limit));
  const ranked = rankedProvisionalEntries(entries);
  if (!ranked.length) {
    return [...entries]
      .sort((left, right) => (Number(right?.score) || 0) - (Number(left?.score) || 0))
      .slice(0, target);
  }
  if (ranked.length <= target) return ranked;
  const selected = [];
  const selectedIds = new Set();
  const niches = new Set();
  const add = (entry) => {
    if (!entry || selectedIds.has(entry)) return;
    selected.push(entry);
    selectedIds.add(entry);
  };
  add(champion);
  const diversityTarget = Math.max(1, Math.floor(target * 0.55));
  for (const entry of ranked) {
    const niche = provisionalTopologyNicheKey(entry);
    if (niches.has(niche)) continue;
    niches.add(niche);
    add(entry);
    if (selected.length >= diversityTarget) break;
  }
  for (const entry of ranked) {
    add(entry);
    if (selected.length >= target) break;
  }
  return selected.slice(0, target);
}

export function selectProvisionalParent(entries, lane, random = Math.random) {
  if (lane === 'fresh') return null;
  const ranked = rankedProvisionalEntries(entries);
  if (!ranked.length) return null;
  if (lane === 'local') {
    const pool = ranked.slice(0, Math.min(12, Math.max(4, Math.ceil(ranked.length * 0.10))));
    return pool[Math.floor(random() ** 2 * pool.length)] || pool[0];
  }
  const diverse = [];
  const niches = new Set();
  for (const entry of ranked) {
    const niche = provisionalTopologyNicheKey(entry);
    if (niches.has(niche)) continue;
    niches.add(niche);
    diverse.push(entry);
  }
  const pool = lane === 'broad'
    ? diverse.slice(0, Math.max(1, Math.ceil(diverse.length * 0.65)))
    : diverse;
  return pool[Math.floor(random() ** 1.5 * pool.length)] || pool[0];
}

function serializableEntry(entry) {
  return {
    id: entry.id,
    generation: entry.generation,
    round: entry.round,
    role: entry.role,
    mutation: entry.mutation,
    genotypeHex: entry.genotypeHex,
    contextSource: entry.contextSource,
    score: entry.score,
    cells: entry.cells,
    age: entry.age,
    morphology: entry.morphology,
    verified: entry.verified === true,
  };
}

export class MapElitesArchive {
  constructor(configHash) {
    this.configHash = configHash;
    this.cells = new Map();
    this.insertions = 0;
    this.replacements = 0;
  }

  insert(entry) {
    if (!entry?.verified || !entry?.morphology?.integrity?.archiveEligible) return false;
    const key = morphologyNicheKey(entry.morphology);
    const incumbent = this.cells.get(key);
    if (incumbent && incumbent.score >= entry.score) return false;
    this.cells.set(key, entry);
    this.insertions += 1;
    if (incumbent) this.replacements += 1;
    return true;
  }

  get size() {
    return this.cells.size;
  }

  entries() {
    return [...this.cells.entries()].map(([nicheKey, entry]) => ({ nicheKey, entry }));
  }

  elites() {
    return [...this.cells.values()].sort((left, right) => right.score - left.score);
  }

  champion() {
    return this.elites()[0] || null;
  }

  selectParent(lane, random = Math.random) {
    const elites = this.elites();
    if (!elites.length || lane === 'fresh') return null;
    const pool = lane === 'broad'
      ? elites.slice(0, Math.max(1, Math.ceil(elites.length / 4)))
      : elites;
    return pool[Math.floor(random() * pool.length)] || pool[0];
  }

  diverse(limit) {
    const target = Math.max(0, Math.round(limit));
    if (!target) return [];
    const elites = this.elites();
    if (!elites.length) return [];
    const selected = [elites[0]];
    const used = new Set([morphologyNicheKey(elites[0].morphology)]);
    for (const elite of elites.slice(1)) {
      const key = morphologyNicheKey(elite.morphology);
      if (used.has(key)) continue;
      selected.push(elite);
      used.add(key);
      if (selected.length >= target) break;
    }
    return selected;
  }

  snapshot() {
    return {
      version: 1,
      configHash: this.configHash,
      savedAt: new Date().toISOString(),
      statistics: {
        occupiedNiches: this.size,
        insertions: this.insertions,
        replacements: this.replacements,
      },
      cells: this.entries().map(({ nicheKey, entry }) => ({
        nicheKey,
        elite: serializableEntry(entry),
      })),
    };
  }
}

export function readArchiveCheckpoint(path, expectedConfigHash) {
  if (!path || !existsSync(path)) return { compatible: true, seeds: [], snapshot: null };
  try {
    const snapshot = JSON.parse(readFileSync(path, 'utf8'));
    const seeds = (snapshot.cells || []).map((cell) => cell.elite).filter((entry) => entry?.genotypeHex);
    return {
      compatible: snapshot.configHash === expectedConfigHash,
      seeds,
      snapshot,
    };
  } catch {
    return { compatible: false, seeds: [], snapshot: null };
  }
}

export function writeArchiveCheckpoint(path, archive) {
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(archive.snapshot(), null, 2)}\n`);
  renameSync(temporary, path);
}
