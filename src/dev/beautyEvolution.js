import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../components/diorama/tissueMotion.js';
import { buildFounderLineages, forageWildGenotype } from '../data/babylonSeeds.js';
import { BABYLON_AQUEDUCT_PRESETS, mutateContextChemistry, normalizeContext, toCanonicalContextObject } from '../flower/contextChemistry.js';
import { measureProtoOrganDifferentiation } from '../flower/cellDifferentiation.js';
import { Flower } from '../flower/flower.js';
import { createIdleCompute } from '../flower/idleCompute.js';
import { extractEmergentObservables } from '../flower/observables.js';
import { screenDiverseMutationBatch } from '../flower/phenotypeSelection.js';

const compute = createIdleCompute();
const SPEEDS = [1, 4, 24];
let speedIdx = 1;
let autoGrow = false;
let showWire = false;
let isDark = true;

const founderItems = buildFounderLineages(2026, BABYLON_AQUEDUCT_PRESETS[0]).map((item, i) => ({
  id: item.seedKey,
  group: 'Founders',
  name: item.name,
  genotypeHex: item.genotypeHex,
  context: BABYLON_AQUEDUCT_PRESETS[i % BABYLON_AQUEDUCT_PRESETS.length],
  defaultAge: 24,
}));

const catalog = [...founderItems];
let activeIdx = 0;
let activeFlower = null;
let loadedRoundMeta = null;

const STORAGE_KEY = 'edenica.roundSelectedParents.v1';
let selectedParents = [];
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  if (Array.isArray(saved)) selectedParents = saved;
} catch {}

const selectEl = document.getElementById('specimen-select');
const statusEl = document.getElementById('stage-status');
const vitalEl = document.getElementById('stage-vital');
const obsGridEl = document.getElementById('obs-grid');
const molStackEl = document.getElementById('mol-stack');
const chemSummaryEl = document.getElementById('chem-summary');
const titleEl = document.getElementById('info-title');
const pickBtnEl = document.getElementById('btn-pick-parent');
const roundBadgeEl = document.getElementById('round-badge');
const roundSubEl = document.getElementById('round-sub');
const pickChipsEl = document.getElementById('pick-chips');
const nextRoundCmdEl = document.getElementById('next-round-cmd');

function saveSelectedParents() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedParents));
  } catch {}
}

function measureLiveTopology(hypergraph) {
  const V = hypergraph.vertexSet.size;
  if (V < 4) return { deg6Pct: 0, deg5to7Pct: 0, meanJump: 0 };
  const { edgePairs, edgeCount, degrees } = hypergraph.getUndirectedEdgeTable();
  let deg6 = 0;
  let deg5to7 = 0;
  for (const vId of hypergraph.vertexSet) {
    const d = degrees[vId] || 0;
    if (d === 6) deg6++;
    if (d >= 5 && d <= 7) deg5to7++;
  }
  let jumpSum = 0;
  for (let e = 0; e < edgeCount; e++) {
    jumpSum += Math.abs((degrees[edgePairs[e * 2]] || 6) - (degrees[edgePairs[e * 2 + 1]] || 6));
  }
  return {
    deg6Pct: Math.round((deg6 / V) * 100),
    deg5to7Pct: Math.round((deg5to7 / V) * 100),
    meanJump: edgeCount > 0 ? Number((jumpSum / edgeCount).toFixed(2)) : 0,
  };
}

function buildNextRoundCommand() {
  const n = selectedParents.length;
  if (n === 0) {
    return 'node scripts/evolve-round.mjs --workers 12 --open-ended --batch 8 --age 1000 --out public/evolution/beauty-archive.json';
  }
  const perParent = Math.max(1, Math.floor(12 / n));
  return `node scripts/evolve-round.mjs --parents ~/Downloads/selected-parents.json --children-per-parent ${perParent} --workers ${n * perParent} --open-ended --batch 8 --age 1000 --out public/evolution/beauty-archive.json`;
}

function renderRoundPanel() {
  const item = catalog[activeIdx];
  const isPicked = Boolean(item && selectedParents.some((p) => p.id === item.id));
  if (pickBtnEl) {
    pickBtnEl.textContent = isPicked ? '★ Picked' : '☆ Pick Parent';
    pickBtnEl.classList.toggle('picked', isPicked);
  }
  const n = selectedParents.length;
  const perParent = n > 0 ? Math.max(1, Math.floor(12 / n)) : 4;
  if (roundSubEl) {
    roundSubEl.textContent = n > 0
      ? `${n} parent${n > 1 ? 's' : ''} selected → ${n * perParent} child workers (×${perParent} each: refine, explore, chem-polish, hybrid).`
      : 'Pick your top winners (e.g. 3), then export to breed ×4 children each across 12 workers.';
  }
  if (pickChipsEl) {
    pickChipsEl.innerHTML = selectedParents.length
      ? selectedParents.map((p) => `<span class="pick-chip" data-jump-id="${p.id}">★ ${p.shortName || p.id}<button type="button" data-remove-id="${p.id}">×</button></span>`).join('')
      : '<span style="font-size:11.5px;color:var(--muted);">No parents picked yet.</span>';
  }
  if (nextRoundCmdEl) {
    nextRoundCmdEl.textContent = buildNextRoundCommand();
  }
}

function refreshPicker() {
  const groups = new Map();
  catalog.forEach((c, idx) => {
    const g = c.group || 'Specimens';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ c, idx });
  });
  selectEl.innerHTML = [...groups.entries()]
    .map(([label, entries]) => `<optgroup label="${label}">${entries.map(({ c, idx }) => `<option value="${idx}" ${idx === activeIdx ? 'selected' : ''}>${c.name}</option>`).join('')}</optgroup>`)
    .join('');
  renderRoundPanel();
}

function loadActive(initialSteps) {
  const item = catalog[activeIdx];
  if (!item) return;
  const steps = initialSteps ?? item.defaultAge ?? 24;
  activeFlower = new Flower({
    name: item.name,
    genotype: item.genotypeHex,
    context: normalizeContext(item.context),
    maxVertices: 8000,
    ledgeRadius: 0.5,
  });
  if (steps > 0) activeFlower.grow(steps, { physicsStepsPerGrow: 4 });
  lastSig = '';
  renderTelemetry();
  renderRoundPanel();
}

function renderTelemetry() {
  if (!activeFlower) return;
  const obs = extractEmergentObservables(activeFlower);
  statusEl.textContent = `Age ${activeFlower.age} · ${obs.spatial.cellCount} cells`;
  vitalEl.textContent = `Energy ${Math.round(obs.metabolic.meanEnergy * 100)}% · Turgor ${Math.round(obs.metabolic.meanTurgor * 100)}%`;
  titleEl.textContent = `${activeFlower.name} · ${obs.optics.spectralLabel}`;

  const topo = measureLiveTopology(activeFlower.hypergraph);
  const diff = measureProtoOrganDifferentiation(activeFlower);
  const cells = [
    ['Height / Radius', `${obs.spatial.height} / ${obs.spatial.radius}`],
    ['Mesh Regularity', `deg6 ${topo.deg6Pct}% · 5–7 ${topo.deg5to7Pct}%`],
    ['Proto-Organs', `${diff.protoOrganCount} areas · ${diff.distinctTypes} types (${Math.round(diff.protoOrganScore * 100)}%)`],
    ['Domain Coherence', `coh ${Math.round(diff.spatialCoherence * 100)}% · area ${Math.round(diff.macroDomainCoverage * 100)}%`],
    ['Novel Molecules', `${obs.biochemistry.novelCount} synthesized`],
    ['Wall Mass / Lum', `${Math.round(obs.metabolic.meanStructuralMass * 100)}% / ${Math.round(obs.optics.maxLuminescence * 100)}%`],
  ];
  obsGridEl.innerHTML = cells
    .map(([k, v]) => `<div class="obs-cell"><div style="color:var(--muted);font-size:11px;">${k}</div><div style="font-weight:700;margin-top:2px;">${v}</div></div>`)
    .join('');

  chemSummaryEl.textContent = `${activeFlower.context.title} · ${activeFlower.context.subtitle}`;
  const novelRows = obs.biochemistry.novelSynthesizedMolecules.slice(0, 5).map((m) => {
    const rgb = m.rgb.map((v) => Math.round(v * 255)).join(',');
    return `<div class="mol-row"><span><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:rgb(${rgb});margin-right:6px;"></i><strong>${m.name}</strong> (de novo)</span><span>× ${m.amount}</span></div>`;
  });
  const springRows = activeFlower.context.molecules.slice(0, 5).map(({ chemical, amount }) => {
    const rgb = chemical.optics.rgb.map((v) => Math.round(v * 255)).join(',');
    return `<div class="mol-row"><span><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:rgb(${rgb});margin-right:6px;"></i>${chemical.name}</span><span>spring × ${amount}</span></div>`;
  });
  molStackEl.innerHTML = [...novelRows, ...springRows].join('');
}

const canvas = document.getElementById('studio-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
camera.position.set(1.4, 1.05, 1.5);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.28, 0);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xfffaf0, 0xd8c3a3, 1.25));
const sun = new THREE.DirectionalLight(0xfff2dc, 1.7);
sun.position.set(3.5, 6, 4);
scene.add(sun);

const plinth = new THREE.Mesh(
  new THREE.CylinderGeometry(0.52, 0.58, 0.16, 32),
  new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.8 }),
);
plinth.position.y = -0.07;
scene.add(plinth);

let flowerMesh = null;
let wireMesh = null;
let lastSig = '';

function updateTheme() {
  document.body.classList.toggle('dark', isDark);
  scene.background = new THREE.Color(isDark ? 0x161920 : 0xf4ede0);
  plinth.material.color.setHex(isDark ? 0x2a2f3a : 0xe9dec9);
}

function resize() {
  const wrap = canvas.parentElement;
  const w = Math.max(64, wrap.clientWidth);
  const h = Math.max(64, wrap.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement);

function syncMesh(now, dt) {
  if (!activeFlower) return;
  const rate = autoGrow ? SPEEDS[speedIdx] : 1;
  const lerp = growthProgress(activeFlower, now, (2200 / rate) * 0.95);
  activeFlower.physics.relax(dt, compute, { rate });
  const sig = `${activeFlower.id}:${activeFlower.age}:${activeFlower.hypergraph.topologyRevision}:${activeFlower._stateMutationRev}`;
  if (sig !== lastSig || !flowerMesh) {
    lastSig = sig;
    const buffers = activeFlower.toIndexedRenderBuffers(lerp);
    activeFlower.physics.displayProgress = growthEase(lerp);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geo.setDrawRange(0, buffers.indexCount);
    if (!flowerMesh) {
      flowerMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, side: THREE.DoubleSide, flatShading: true }));
      wireMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: 0.45, color: 0xfff3cc }));
      scene.add(flowerMesh, wireMesh);
    } else {
      const old = flowerMesh.geometry;
      flowerMesh.geometry = geo;
      wireMesh.geometry = geo;
      old.dispose();
    }
  }
  if (flowerMesh) {
    wireMesh.visible = showWire;
    updateTissuePositions(activeFlower.physics, flowerMesh, null, 0.03, lerp, displaySmoothing(dt, rate));
  }
}

selectEl.addEventListener('change', (e) => {
  activeIdx = Number(e.target.value) || 0;
  loadActive();
});
document.getElementById('btn-prev')?.addEventListener('click', () => {
  if (!catalog.length) return;
  activeIdx = (activeIdx - 1 + catalog.length) % catalog.length;
  selectEl.value = String(activeIdx);
  loadActive();
});
document.getElementById('btn-next')?.addEventListener('click', () => {
  if (!catalog.length) return;
  activeIdx = (activeIdx + 1) % catalog.length;
  selectEl.value = String(activeIdx);
  loadActive();
});
pickBtnEl?.addEventListener('click', () => {
  const item = catalog[activeIdx];
  if (!item || !activeFlower) return;
  const existingIdx = selectedParents.findIndex((p) => p.id === item.id);
  if (existingIdx >= 0) {
    selectedParents.splice(existingIdx, 1);
  } else {
    selectedParents.push({
      id: item.id,
      shortName: item.shortName || item.id,
      score: item.score ?? null,
      genotypeHex: activeFlower.genotype.toHexString(),
      context: toCanonicalContextObject(activeFlower.context),
      contextTitle: activeFlower.context.title,
    });
  }
  saveSelectedParents();
  renderRoundPanel();
});
pickChipsEl?.addEventListener('click', (e) => {
  const remId = e.target?.dataset?.removeId;
  if (remId) {
    selectedParents = selectedParents.filter((p) => p.id !== remId);
    saveSelectedParents();
    renderRoundPanel();
    return;
  }
  const jumpEl = e.target?.closest?.('[data-jump-id]');
  if (jumpEl) {
    const idx = catalog.findIndex((c) => c.id === jumpEl.dataset.jumpId);
    if (idx >= 0) {
      activeIdx = idx;
      selectEl.value = String(activeIdx);
      loadActive();
    }
  }
});
document.getElementById('btn-clear-picks')?.addEventListener('click', () => {
  selectedParents = [];
  saveSelectedParents();
  renderRoundPanel();
});
document.getElementById('btn-export-parents')?.addEventListener('click', () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    fromRound: loadedRoundMeta?.round || 0,
    parents: selectedParents,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'selected-parents.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.getElementById('btn-copy-cmd')?.addEventListener('click', (e) => {
  navigator.clipboard?.writeText(buildNextRoundCommand());
  const btn = e.target;
  const prevText = btn.textContent;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = prevText; }, 1200);
});
document.getElementById('btn-forage').addEventListener('click', () => {
  const ctx = activeFlower?.context || BABYLON_AQUEDUCT_PRESETS[0];
  const g = forageWildGenotype(Date.now(), ctx);
  catalog.unshift({ id: `wild-${Date.now()}`, group: 'Foraged', name: `Wild ${catalog.length + 1}`, genotypeHex: g.toHexString(), context: ctx, defaultAge: 24 });
  activeIdx = 0;
  refreshPicker();
  loadActive(24);
});
document.getElementById('btn-grow-once').addEventListener('click', () => {
  autoGrow = false;
  activeFlower?.grow(1, { physicsStepsPerGrow: 4 });
  renderTelemetry();
});
document.getElementById('btn-auto').addEventListener('click', (e) => {
  autoGrow = !autoGrow;
  e.target.textContent = autoGrow ? 'Pause' : 'Auto';
});
document.getElementById('btn-speed').addEventListener('click', (e) => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  e.target.textContent = `${SPEEDS[speedIdx]}×`;
});
document.getElementById('btn-restart').addEventListener('click', () => loadActive(0));
document.getElementById('btn-wire').addEventListener('click', () => { showWire = !showWire; });
document.getElementById('btn-theme').addEventListener('click', () => { isDark = !isDark; updateTheme(); });
document.getElementById('btn-mutate-spring').addEventListener('click', () => {
  if (!activeFlower) return;
  const nextCtx = mutateContextChemistry(activeFlower.context, Date.now(), 0.25);
  catalog[activeIdx].context = nextCtx;
  activeFlower.setContext(nextCtx);
  renderTelemetry();
});
document.getElementById('btn-breed').addEventListener('click', () => {
  if (!activeFlower) return;
  const batch = screenDiverseMutationBatch({
    primaryParentGenotype: activeFlower.genotype,
    context: activeFlower.context,
    stride: 'explore',
    previewAge: 28,
    batchSize: 4,
    seed: Date.now(),
  });
  batch.forEach((cand, idx) => {
    catalog.unshift({
      id: cand.id,
      name: `Variant ${idx + 1} (${cand.traitBadges.join(' · ')})`,
      genotypeHex: cand.genotypeHex,
      context: cand.context,
    });
  });
  activeIdx = 0;
  refreshPicker();
  loadActive(28);
});
document.getElementById('btn-copy-dna').addEventListener('click', () => {
  if (activeFlower) navigator.clipboard?.writeText(activeFlower.genotype.toHexString());
});

async function loadEvolutionArchive() {
  try {
    const res = await fetch(`/evolution/beauty-archive.json?t=${Date.now()}`);
    if (!res.ok) return;
    const data = await res.json();
    const added = [];
    const seen = new Set();

    if (data.roundMeta?.workerChampions?.length) {
      loadedRoundMeta = data.roundMeta;
      if (roundBadgeEl) {
        roundBadgeEl.textContent = `Round ${data.roundMeta.round} · ${data.roundMeta.mode}`;
      }
      const groupName = `Round ${data.roundMeta.round} Workers (${data.roundMeta.workerChampions.length})`;
      for (const w of data.roundMeta.workerChampions) {
        if (!w?.genotypeHex || seen.has(w.id)) continue;
        seen.add(w.id);
        const deg6 = w.topology?.degree6Fraction != null ? ` · deg6=${Math.round(w.topology.degree6Fraction * 100)}%` : '';
        const orgs = w.differentiation?.protoOrganCount != null ? ` · ${w.differentiation.protoOrganCount}org` : '';
        const profile = w.criteriaProfile || w.role;
        const parentTag = w.parentId ? ` ← ${w.parentId}` : '';
        added.push({
          id: w.id,
          shortName: `W${w.workerId} (${profile})`,
          group: groupName,
          score: w.score,
          name: `[F=${Number(w.score || 0).toFixed(2)}] W${w.workerId} [${profile}]${parentTag}${deg6}${orgs}`,
          genotypeHex: w.genotypeHex,
          context: w.context || BABYLON_AQUEDUCT_PRESETS[0],
          defaultAge: Math.min(180, data.roundMeta.evalAge || 120),
        });
      }
    }

    const elites = data.diverseChampions || data.archiveElites || data.elites || [];
    if (elites.length) {
      if (!loadedRoundMeta && roundBadgeEl) {
        const g = data.benchmark?.generations ?? '';
        const preset = data.benchmark?.presetId || data.selectionConfig?.id || 'archive';
        roundBadgeEl.textContent = `G${g} · ${preset}`;
      }
      for (let i = 0; i < Math.min(24, elites.length); i++) {
        const e = elites[i];
        if (!e?.genotypeHex || seen.has(e.id || `elite_${i}`)) continue;
        const id = e.id || `elite_${i}`;
        seen.add(id);
        const scoreStr = Number(e.score || 0).toFixed(2);
        const label = e.nicheLabel || e.contextTitle || id;
        added.push({
          id,
          shortName: `#${i + 1} (${scoreStr})`,
          group: `Evolved Champions (${Math.min(24, elites.length)})`,
          score: e.score,
          name: `#${i + 1} [F=${scoreStr}] ${label}`,
          genotypeHex: e.genotypeHex,
          context: e.context || BABYLON_AQUEDUCT_PRESETS[0],
          defaultAge: 120,
        });
      }
    }

    if (added.length) {
      catalog.splice(0, catalog.length, ...added, ...founderItems);
      activeIdx = 0;
      refreshPicker();
      loadActive();
    }
  } catch {}
}

updateTheme();
refreshPicker();
resize();
loadActive(24);
loadEvolutionArchive();

let prev = performance.now();
let acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.08, (now - prev) / 1000);
  prev = now;
  if (autoGrow && activeFlower) {
    const interval = 2.2 / SPEEDS[speedIdx];
    acc += dt;
    if (acc >= interval) {
      acc -= interval;
      activeFlower.grow(1, { physicsStepsPerGrow: 4 });
      renderTelemetry();
    }
  }
  controls.update();
  syncMesh(now, dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
