import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../components/diorama/tissueMotion.js';
import { buildFounderLineages, forageWildGenotype } from '../data/babylonSeeds.js';
import { BABYLON_AQUEDUCT_PRESETS, mutateContextChemistry, normalizeContext } from '../flower/contextChemistry.js';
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

const catalog = buildFounderLineages(2026, BABYLON_AQUEDUCT_PRESETS[0]).map((item, i) => ({
  id: item.seedKey,
  name: item.name,
  genotypeHex: item.genotypeHex,
  context: BABYLON_AQUEDUCT_PRESETS[i % BABYLON_AQUEDUCT_PRESETS.length],
}));
let activeIdx = 0;
let activeFlower = null;

const selectEl = document.getElementById('specimen-select');
const statusEl = document.getElementById('stage-status');
const vitalEl = document.getElementById('stage-vital');
const obsGridEl = document.getElementById('obs-grid');
const molStackEl = document.getElementById('mol-stack');
const chemSummaryEl = document.getElementById('chem-summary');
const titleEl = document.getElementById('info-title');

function refreshPicker() {
  selectEl.innerHTML = catalog
    .map((c, idx) => `<option value="${idx}" ${idx === activeIdx ? 'selected' : ''}>${c.name}</option>`)
    .join('');
}

function loadActive(initialSteps = 20) {
  const item = catalog[activeIdx];
  activeFlower = new Flower({
    name: item.name,
    genotype: item.genotypeHex,
    context: normalizeContext(item.context),
    maxVertices: 8000,
    ledgeRadius: 0.5,
  });
  if (initialSteps > 0) activeFlower.grow(initialSteps, { physicsStepsPerGrow: 6 });
  lastSig = '';
  renderTelemetry();
}

function renderTelemetry() {
  if (!activeFlower) return;
  const obs = extractEmergentObservables(activeFlower);
  statusEl.textContent = `Age ${activeFlower.age} · ${obs.spatial.cellCount} cells`;
  vitalEl.textContent = `Energy ${Math.round(obs.metabolic.meanEnergy * 100)}% · Turgor ${Math.round(obs.metabolic.meanTurgor * 100)}%`;
  titleEl.textContent = `${activeFlower.name} · ${obs.optics.spectralLabel}`;

  const cells = [
    ['Height / Radius', `${obs.spatial.height} / ${obs.spatial.radius}`],
    ['Cascade Drop', `${obs.spatial.cascadeDrop}`],
    ['Wall Mass', `${Math.round(obs.metabolic.meanStructuralMass * 100)}%`],
    ['Novel Molecules', `${obs.biochemistry.novelCount} synthesized`],
    ['Surface Export', `${obs.biochemistry.surfaceExportFlux}`],
    ['Luminescence', `${Math.round(obs.optics.maxLuminescence * 100)}%`],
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
  loadActive(20);
});
document.getElementById('btn-forage').addEventListener('click', () => {
  const ctx = activeFlower?.context || BABYLON_AQUEDUCT_PRESETS[0];
  const g = forageWildGenotype(Date.now(), ctx);
  catalog.unshift({ id: `wild-${Date.now()}`, name: `Wild ${catalog.length + 1}`, genotypeHex: g.toHexString(), context: ctx });
  activeIdx = 0;
  refreshPicker();
  loadActive(16);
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

updateTheme();
refreshPicker();
resize();
loadActive(20);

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
