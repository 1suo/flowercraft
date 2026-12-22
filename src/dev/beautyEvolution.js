import * as THREE from 'three';
import {
  displaySmoothing,
  growthEase,
  growthProgress,
  updateTissuePositions,
} from '../components/diorama/tissueMotion.js';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import {
  evaluateGenotypeOntogenyGraph,
  evaluateMeshAestheticFitness,
  HABIT_NICHE_LABELS,
  PALETTE_NICHE_LABELS,
  SYMMETRY_NICHE_LABELS,
} from '../flower/aestheticFitness.js';
import { elementInfo } from '../flower/chemical.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  serializeCanonicalContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { DeterministicRng } from '../flower/determinism.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';

const DEFAULT_MATURE_AGE = 34;
const MAX_PLAYER_AGE = 80;
const SPEED_PRESETS = [
  { label: '0.5×', intervalMs: 1400 },
  { label: '1×', intervalMs: 650 },
  { label: '2×', intervalMs: 320 },
  { label: '4×', intervalMs: 160 },
  { label: '12×', intervalMs: 60 },
];

let currentTheme = 'dark';
let autoRotate = true;
let showWireframe = false;
let speedIdx = 1;
let colorMode = 0; // 0: Pigments, 1: Geodesic Hop Rings, 2: Degree Curvature
const COLOR_MODES = ['Pigments', 'Geodesic Hop Rings', 'Degree Curvature'];

let activeChemTab = 'spring'; // 'spring' | 'cell'

const viewports = []; // includes heroVp at index 0 + gallery card viewports
const hydrationQueue = [];
const archiveMap = new Map();
let historyRows = [];
let benchmarkMeta = null;
let comparisonMeta = null;
let selectedNicheKey = null;
let liveGenCounter = 0;
const liveRng = new DeterministicRng('browser-live-beauty:2026');

// Hero Growth Player State
const player = {
  record: null,
  vp: null,
  playing: false,
  elapsedMs: 0,
  checkpoints: new Map(), // age (multiple of 5) -> snapshot object
  springKeys: new Set(),
  lastChemSignature: '',
};

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function hopRgb(hop, maxHop) {
  const t = maxHop > 0 ? hop / maxHop : 0;
  const stops = [
    [0.16, 0.52, 0.36],
    [0.15, 0.43, 0.72],
    [0.56, 0.36, 0.80],
    [0.88, 0.42, 0.32],
    [0.97, 0.76, 0.28],
  ];
  const s = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(s));
  const f = s - i;
  return [
    stops[i][0] * (1 - f) + stops[i + 1][0] * f,
    stops[i][1] * (1 - f) + stops[i + 1][1] * f,
    stops[i][2] * (1 - f) + stops[i + 1][2] * f,
  ];
}

function degreeCurvatureRgb(deg) {
  if (deg <= 3) return [0.96, 0.68, 0.16];
  if (deg === 4) return [0.62, 0.84, 0.30];
  if (deg >= 5 && deg <= 7) return [0.18, 0.72, 0.54];
  return [0.92, 0.26, 0.32];
}

function rgbArrayToCss(rgb) {
  const [r, g, b] = rgb || [0.4, 0.6, 0.45];
  return `rgb(${Math.round(Math.min(1, r) * 255)}, ${Math.round(Math.min(1, g) * 255)}, ${Math.round(Math.min(1, b) * 255)})`;
}

/**
 * Renders a 2D force-directed molecular graph SVG identical to MoleculeGraphCard.vue.
 */
function buildMoleculeSvg(chemical) {
  const nodes = chemical.nodes || [];
  const edges = chemical.edges || [];
  const n = nodes.length;
  if (!n) return '<svg viewBox="-26 -22 52 44" width="64" height="52"></svg>';

  const pos = nodes.map((_, i) => {
    if (n === 1) return { x: 0, y: 0 };
    const a = (i / n) * Math.PI * 2;
    const rad = Math.min(18, 7 + n * 1.15);
    return { x: Math.cos(a) * rad, y: Math.sin(a) * rad };
  });

  for (let step = 0; step < 16; step++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[j].x - pos[i].x;
        const dy = pos[j].y - pos[i].y;
        const d = Math.hypot(dx, dy) || 0.1;
        if (d < 11) {
          const push = ((11 - d) / d) * 0.25;
          pos[i].x -= dx * push;
          pos[i].y -= dy * push;
          pos[j].x += dx * push;
          pos[j].y += dy * push;
        }
      }
    }
    for (const e of edges) {
      const a = pos[e.a];
      const b = pos[e.b];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.1;
      const pull = ((d - 10) / d) * 0.28;
      a.x += dx * pull;
      a.y += dy * pull;
      b.x -= dx * pull;
      b.y -= dy * pull;
    }
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pos) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const scale = Math.min(1.2, 34 / Math.max(12, maxX - minX), 28 / Math.max(12, maxY - minY));

  const atoms = nodes.map((node, idx) => {
    const info = elementInfo(node.type);
    return {
      symbol: info.symbol,
      x: ((pos[idx].x - cx) * scale).toFixed(2),
      y: ((pos[idx].y - cy) * scale).toFixed(2),
      ty: ((pos[idx].y - cy) * scale + 1.35).toFixed(2),
      r: info.symbol === 'H' ? 2.6 : info.metal ? 4.4 : 3.7,
      color: `hsl(${Math.round(info.en * 85)} 52% 60%)`,
    };
  });

  const bondStroke = currentTheme === 'dark' ? 'rgba(180, 195, 220, 0.58)' : 'rgba(118, 94, 64, 0.65)';
  const gapStroke = currentTheme === 'dark' ? '#171c26' : '#fbf7f0';

  const bondsSvg = edges.map((e) => {
    const a = atoms[e.a] || { x: 0, y: 0 };
    const b = atoms[e.b] || { x: 0, y: 0 };
    const order = e.order || e.type + 1 || 1;
    return `
      <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${bondStroke}" stroke-width="${order >= 2 ? 2.3 : 1.35}" />
      ${order >= 2 ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${gapStroke}" stroke-width="0.75" />` : ''}
    `;
  }).join('');

  const atomsSvg = atoms.map((a) => `
    <circle cx="${a.x}" cy="${a.y}" r="${a.r}" fill="${a.color}" stroke="rgba(20,20,25,0.28)" stroke-width="0.45" />
    <text x="${a.x}" y="${a.ty}" text-anchor="middle" font-size="4.0" font-weight="800" fill="#15181e">${a.symbol}</text>
  `).join('');

  return `<svg viewBox="-26 -22 52 44" width="64" height="52">${bondsSvg}${atomsSvg}</svg>`;
}

function createPedestalGroup() {
  const isLight = currentTheme === 'light';
  const plinth = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: isLight ? 0xe5d1b0 : 0x2a3140,
    roughness: 0.88,
    metalness: 0.04,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: isLight ? 0x264b82 : 0xd8ad63,
    roughness: 0.5,
    metalness: 0.14,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: isLight ? 0x197e93 : 0x1d6f8a,
    roughness: 0.22,
    metalness: 0.1,
    transparent: true,
    opacity: 0.85,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: isLight ? 0x5c4734 : 0x3b2d21,
    roughness: 0.92,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  plinth.add(base);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.06, 32), friezeMat);
  band.position.y = -0.04;
  plinth.add(band);

  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  plinth.add(waterRing);

  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  plinth.add(soilCore);

  plinth.scale.set(0.55, 1, 0.55);
  return plinth;
}

function createFreshFlowerForRecord(record, maxVertices = 420) {
  const genotype = Genotype.fromHexString(record.genotypeHex);
  const context = normalizeContext(record.context || BABYLON_AQUEDUCT_PRESETS[0]);
  return new Flower({
    genotype,
    context,
    maxVertices,
  });
}

function setupViewportSceneLightingAndPlinth(vp) {
  const keepFlower = vp.flowerMesh;
  const keepWire = vp.wireMesh;
  while (vp.scene.children.length > 0) {
    vp.scene.remove(vp.scene.children[0]);
  }
  const isDark = currentTheme === 'dark';
  vp.scene.add(new THREE.HemisphereLight(isDark ? 0xfff6e5 : 0xfffaf0, isDark ? 0x1a2030 : 0xd8c3a3, 1.25));

  const sun = new THREE.DirectionalLight(isDark ? 0xffeed2 : 0xfff2dc, 1.7);
  sun.position.set(3.5, 6.0, 4.0);
  vp.scene.add(sun);

  const rim = new THREE.DirectionalLight(isDark ? 0x7cc4fa : 0xd9eff8, 0.52);
  rim.position.set(-3.0, 3.0, -3.0);
  vp.scene.add(rim);

  vp.plinth = createPedestalGroup();
  vp.scene.add(vp.plinth);

  if (keepFlower) vp.scene.add(keepFlower);
  if (keepWire) {
    keepWire.material.color.setHex(isDark ? 0xfff3cc : 0x1e293b);
    keepWire.visible = showWireframe;
    vp.scene.add(keepWire);
  }
  vp.lastSignature = '';
}

function writeAlternateColors(flw, targetCol) {
  const hg = flw.hypergraph;
  const phys = flw.physics;
  const { faceIndices, indexToId } = phys;
  const cornerCount = phys.faceCount * 3;
  const hopArr = hg.computeRootDistanceArray();
  const degrees = hg.getUndirectedEdgeTable().degrees;
  let maxHop = 1;
  for (const v of hg.vertexSet) {
    if (hopArr[v] > maxHop) maxHop = hopArr[v];
  }
  for (let k = 0; k < cornerCount; k++) {
    const slot = faceIndices[k];
    const vId = indexToId[slot];
    const dst = k * 3;
    let r, g, b;
    if (colorMode === 1) {
      [r, g, b] = hopRgb(hopArr[vId] >= 0 ? hopArr[vId] : 0, maxHop);
    } else {
      [r, g, b] = degreeCurvatureRgb(degrees[vId] || 5);
    }
    targetCol[dst] = r;
    targetCol[dst + 1] = g;
    targetCol[dst + 2] = b;
  }
}

function syncViewportFlower(vp, now, dt, growIntervalMs) {
  const flw = vp.flower;
  if (!flw) return;

  const lerp = growthProgress(flw, now, growIntervalMs * 0.95);
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}:${flw._stateMutationRev}:${colorMode}`;
  const moved = flw.physics.relax(dt);

  if (sig === vp.lastSignature && vp.flowerMesh) {
    if (moved || !vp.unfolded) vp.easeFrames = 30;
    if (vp.easeFrames > 0) {
      vp.easeFrames--;
      updateTissuePositions(flw.physics, vp.flowerMesh, null, 0.03, lerp, displaySmoothing(dt));
    }
    if (vp.unfolded !== (lerp >= 1) || vp._lastSleeping !== flw.physics.sleeping) {
      vp._lastSleeping = flw.physics.sleeping;
      if (vp.isHero) updateHeroPlayerHud();
      else updateGalleryCardBadge(vp);
    }
    vp.unfolded = lerp >= 1;
    return;
  }

  vp.lastSignature = sig;
  vp.unfolded = lerp >= 1;
  vp._lastSleeping = flw.physics.sleeping;

  const existingGeo = vp.flowerMesh?.geometry;
  const existingPos = existingGeo?.getAttribute('position');
  const existingCol = existingGeo?.getAttribute('color');
  const cornerCount = flw.hypergraph.faceCount * 3;
  const expectedLen = cornerCount * 3;
  const canReuse = Boolean(existingPos && existingCol && existingPos.array.length >= expectedLen);

  let targetPos = canReuse ? existingPos.array : null;
  let targetCol = canReuse ? existingCol.array : null;
  if (!canReuse) {
    let cap = Math.max(576, existingPos ? existingPos.array.length : 576);
    while (cap < expectedLen) cap *= 2;
    targetPos = new Float32Array(cap);
    targetCol = new Float32Array(cap);
  }

  flw.toRenderBuffers(lerp, { positions: targetPos, colors: targetCol });
  if (colorMode !== 0) {
    writeAlternateColors(flw, targetCol);
  }
  flw.physics.displayProgress = growthEase(lerp);

  if (!vp.flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.04,
      side: THREE.DoubleSide,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    vp.flowerMesh = new THREE.Mesh(geo, mat);
    vp.flowerMesh.frustumCulled = false;

    vp.wireMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: 0.34,
        color: currentTheme === 'dark' ? 0xfff3cc : 0x1e293b,
      }),
    );
    vp.wireMesh.frustumCulled = false;
    vp.wireMesh.visible = showWireframe;
    vp.scene.add(vp.flowerMesh, vp.wireMesh);
  }

  const geo = vp.flowerMesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!canReuse) {
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(targetPos, 3));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(targetCol, 3));
    nextGeo.setDrawRange(0, cornerCount);
    nextGeo.computeBoundingSphere();
    vp.flowerMesh.geometry = nextGeo;
    if (vp.wireMesh) vp.wireMesh.geometry = nextGeo;
    geo.dispose();
  } else {
    geo.setDrawRange(0, cornerCount);
    const colAttr = geo.getAttribute('color');
    if (expectedLen < posAttr.array.length && posAttr.clearUpdateRanges) {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, expectedLen);
      colAttr.clearUpdateRanges();
      colAttr.addUpdateRange(0, expectedLen);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  updateTissuePositions(flw.physics, vp.flowerMesh, null, 0.03, lerp, displaySmoothing(dt));
  vp.easeFrames = 30;

  if (vp.isHero) updateHeroPlayerHud();
  else updateGalleryCardBadge(vp);
}

// ---------------------------------------------------------------------------
// Hero Growth Player & Spring/Cellular Chemistry Inspector
// ---------------------------------------------------------------------------
function initHeroViewport() {
  const el = document.getElementById('hero-viewport');
  const vp = {
    isHero: true,
    el,
    record: null,
    flower: null,
    flowerMesh: null,
    wireMesh: null,
    plinth: null,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(36, 1, 0.1, 30),
    yaw: 0.78,
    pitch: 0.34,
    radius: 2.05,
    targetY: 0.27,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastSignature: '',
    unfolded: true,
    easeFrames: 30,
    _lastSleeping: false,
  };
  setupViewportSceneLightingAndPlinth(vp);

  el.addEventListener('pointerdown', (e) => {
    vp.dragging = true;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    el.setPointerCapture(e.pointerId);
    if (vp.flower) vp.flower.physics.wake();
  });
  el.addEventListener('pointermove', (e) => {
    if (!vp.dragging) return;
    const dx = e.clientX - vp.lastX;
    const dy = e.clientY - vp.lastY;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    vp.yaw -= dx * 0.011;
    vp.pitch = Math.max(0.03, Math.min(1.28, vp.pitch + dy * 0.011));
  });
  el.addEventListener('pointerup', () => { vp.dragging = false; });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    vp.radius = Math.max(0.95, Math.min(5.8, vp.radius * (e.deltaY > 0 ? 1.08 : 0.92)));
  }, { passive: false });

  player.vp = vp;
  viewports.push(vp);
}

function cacheCheckpointIfMilestone(flw) {
  if (flw.age % 5 === 0 && !player.checkpoints.has(flw.age)) {
    player.checkpoints.set(flw.age, flw.toSnapshot({ includeCoordinates: true }));
  }
}

function seekHeroPlayerToAge(targetAge, { smoothSingleStep = false } = {}) {
  if (!player.record || !player.vp) return;
  const clampedAge = Math.max(0, Math.min(MAX_PLAYER_AGE, Math.round(targetAge)));
  let flw = player.vp.flower;

  if (flw && smoothSingleStep && clampedAge === flw.age + 1) {
    flw.grow(1, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
    cacheCheckpointIfMilestone(flw);
  } else if (flw && clampedAge > flw.age && clampedAge - flw.age <= 5) {
    for (let a = flw.age; a < clampedAge; a++) {
      flw.grow(1, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
      cacheCheckpointIfMilestone(flw);
    }
    flw.lastGrowAt = 0; // jump immediately without slow unfold lag when scrubbing
  } else {
    // Find closest cached checkpoint <= clampedAge
    let bestSnapAge = -1;
    for (const k of player.checkpoints.keys()) {
      if (k <= clampedAge && k > bestSnapAge) bestSnapAge = k;
    }
    if (bestSnapAge >= 0) {
      flw = Flower.fromSnapshot(player.checkpoints.get(bestSnapAge));
    } else {
      flw = createFreshFlowerForRecord(player.record, 420);
      player.checkpoints.set(0, flw.toSnapshot({ includeCoordinates: true }));
    }
    while (flw.age < clampedAge) {
      flw.grow(1, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
      cacheCheckpointIfMilestone(flw);
    }
    flw.lastGrowAt = 0;
    if (player.vp.flowerMesh) {
      player.vp.flowerMesh.userData.tissueDisplay = null;
    }
  }

  flw.physics.wake();
  player.vp.flower = flw;
  player.vp.lastSignature = '';
  player.vp.easeFrames = 40;
  updateHeroPlayerHud();
  renderChemistryInspector(true);
}

function loadRecordIntoPlayer(record, { initialAge = DEFAULT_MATURE_AGE, autoPlay = false } = {}) {
  player.record = record;
  player.playing = autoPlay;
  player.elapsedMs = 0;
  player.checkpoints.clear();

  const normCtx = normalizeContext(record.context || BABYLON_AQUEDUCT_PRESETS[0]);
  player.springKeys = new Set(normCtx.molecules.map((m) => m.chemical.getStructuralKey()));

  const isBaseline = !record.nicheLabel;
  document.getElementById('hero-title').textContent = isBaseline
    ? `${record.name} (Random ATCG Baseline)`
    : `${record.nicheLabel.split(' · ')[0]} · Gen ${record.generation}`;
  document.getElementById('hero-sub').textContent = isBaseline
    ? `${record.niche} · Spring: ${normCtx.title}`
    : `${record.nicheLabel} (${record.origin}) · Spring: ${normCtx.title}`;

  const scoreEl = document.getElementById('hero-score');
  scoreEl.textContent = `Archive F = ${Number(record.score).toFixed(3)}`;
  scoreEl.classList.toggle('baseline', isBaseline);

  const flw = createFreshFlowerForRecord(record, 420);
  player.checkpoints.set(0, flw.toSnapshot({ includeCoordinates: true }));
  player.vp.flower = flw;
  if (player.vp.flowerMesh) {
    player.vp.flowerMesh.userData.tissueDisplay = null;
  }

  seekHeroPlayerToAge(autoPlay ? 0 : initialAge);
  syncPlayButtonUi();

  // Highlight active card in gallery
  for (const vp of viewports) {
    if (!vp.isHero && vp.cardEl) {
      vp.cardEl.classList.toggle('active-in-player', vp.record === record);
    }
  }
}

function syncPlayButtonUi() {
  const btn = document.getElementById('btn-p-play');
  if (!btn) return;
  btn.textContent = player.playing ? '⏸ Pause' : '▶ Play';
  btn.classList.toggle('success', player.playing);
  btn.classList.toggle('primary', !player.playing);
}

function updateHeroPlayerHud() {
  const flw = player.vp?.flower;
  if (!flw) return;

  const slider = document.getElementById('hero-age-slider');
  if (document.activeElement !== slider) {
    slider.value = String(flw.age);
  }
  document.getElementById('hero-age-label').textContent = `Age ${flw.age} / ${MAX_PLAYER_AGE}`;

  const relaxState = flw.physics.sleeping ? 'settled' : 'relaxing 60Hz';
  document.getElementById('hero-phys-chip').textContent =
    `Age ${flw.age} · ${flw.cells.size} cells · ${flw.hypergraph.faceCount} faces · ${relaxState}`;

  let sumE = 0;
  let sumT = 0;
  for (const c of flw.cells.values()) {
    sumE += c.energy;
    sumT += c.turgor;
  }
  const n = Math.max(1, flw.cells.size);
  document.getElementById('hero-vital-chip').textContent =
    `Energy ${Math.round((sumE / n) * 100)}% · Turgor ${Math.round((sumT / n) * 100)}% · Genes ${flw.expressedGenes.size}/${flw.genotype.genes.length}`;

  const liveEval = evaluateMeshAestheticFitness(flw, { initialContextKeys: player.springKeys });
  document.getElementById('hero-eval-live').textContent = `Live F = ${liveEval.aestheticScore.toFixed(3)}`;
}

function renderChemistryInspector(force = false) {
  const flw = player.vp?.flower;
  if (!flw || !player.record) return;

  const sig = `${flw.id}:${flw.age}:${activeChemTab}:${currentTheme}`;
  if (!force && sig === player.lastChemSignature) return;
  player.lastChemSignature = sig;

  const ctx = flw.context;
  const springMols = ctx.molecules || [];

  // Aggregate all intracellular chemicals across the live mesh at the current Player Age
  const cellTotals = new Map();
  const nCells = Math.max(1, flw.cells.size);
  for (const cell of flw.cells.values()) {
    for (const [sk, entry] of cell.chemicals.entries()) {
      const prev = cellTotals.get(sk);
      if (prev) {
        prev.amount += entry.amount;
        prev.cellHits++;
      } else {
        cellTotals.set(sk, {
          key: sk,
          chemical: entry.chemical,
          amount: entry.amount,
          cellHits: 1,
          isSynthesized: !player.springKeys.has(sk),
        });
      }
    }
  }
  const cellMols = [...cellTotals.values()].sort(
    (a, b) => (b.isSynthesized - a.isSynthesized) || (b.amount - a.amount),
  );
  const synthCount = cellMols.filter((m) => m.isSynthesized).length;

  document.getElementById('count-spring').textContent = String(springMols.length);
  document.getElementById('count-cell').textContent = `${cellMols.length} · ${synthCount} synth`;

  const metaBar = document.getElementById('chem-meta-bar');
  if (activeChemTab === 'spring') {
    const totalAtoms = springMols.reduce((s, m) => s + (m.chemical.nodes?.length || 0), 0);
    const openSites = springMols.reduce((s, m) => s + (m.chemical.freeValence || 0), 0);
    metaBar.innerHTML = `
      <div><strong>${ctx.title || 'Spring Infusion'}</strong> <span style="color:var(--muted)">(${ctx.version || 'hg-chem-1'})</span></div>
      <div style="font-family:ui-monospace,monospace; color:var(--muted);">
        Flow/Infusion: <strong style="color:var(--text)">${Number(ctx.infusionRate || 0.28).toFixed(2)}</strong> · ${springMols.length} molecules · ${totalAtoms} sites · ${openSites} free valences
      </div>
    `;
  } else {
    metaBar.innerHTML = `
      <div><strong>Live Tissue Inventory at Age ${flw.age}</strong></div>
      <div style="font-family:ui-monospace,monospace; color:var(--muted);">
        <strong style="color:var(--green)">${synthCount} synthesized products</strong> + ${cellMols.length - synthCount} absorbed substrates across ${nCells} cells
      </div>
    `;
  }

  const listEl = document.getElementById('mol-list');
  const items = activeChemTab === 'spring'
    ? springMols.map((m) => ({
      chemical: m.chemical,
      concLabel: `${Number(m.amount).toFixed(2)} M`,
      badgeClass: '',
      roleText: `${m.chemical.freeValence} open · mob ${m.chemical.traits.mobility.toFixed(2)}`,
    }))
    : cellMols.map((m) => ({
      chemical: m.chemical,
      concLabel: `${(m.amount / nCells).toFixed(2)} M/cell ${m.isSynthesized ? '· SYNTH' : '· SPRING'}`,
      badgeClass: m.isSynthesized ? 'synth' : '',
      roleText: `${m.cellHits}/${nCells} cells · rig ${m.chemical.traits.rigidity.toFixed(2)}`,
    }));

  listEl.innerHTML = items.map(({ chemical, concLabel, badgeClass, roleText }) => {
    const rgbCss = rgbArrayToCss(chemical.optics.rgb);
    const chromoPct = Math.max(20, Math.round((chemical.optics.chromophore || 0) * 100));
    const lumTag = chemical.optics.luminescence >= 0.12
      ? ` · lum ${Math.round(chemical.optics.luminescence * 100)}%`
      : ` · ps ${Math.round((chemical.traits.photosynthetic || 0) * 100)}%`;
    return `
      <div class="mol-card">
        <div class="mol-svg-box">${buildMoleculeSvg(chemical)}</div>
        <div class="mol-info">
          <div class="mol-top">
            <span class="mol-name" title="${chemical.name}">${chemical.name}</span>
            <span class="mol-conc ${badgeClass}">${concLabel}</span>
          </div>
          <div class="mol-sub">
            <span>${chemical.formula}</span>
            <span>${roleText}</span>
          </div>
          <div class="mol-bar-row">
            <span>Optics${lumTag}</span>
            <div class="mol-bar-track">
              <div class="mol-bar-fill" style="width:${chromoPct}%; background:${rgbCss};"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// ---------------------------------------------------------------------------
// Gallery Cards (Champions & Baseline Founders)
// ---------------------------------------------------------------------------
function updateGalleryCardBadge(vp) {
  if (!vp.metaEl || !vp.flower) return;
  const flw = vp.flower;
  const state = flw.physics.sleeping ? 'settled' : 'relaxing';
  vp.metaEl.textContent = `age ${flw.age} · ${state} · V=${flw.cells.size} · F=${flw.hypergraph.faceCount}`;
}

function hydrateViewportMatureFlower(vp) {
  const flw = createFreshFlowerForRecord(vp.record, 220);
  flw.grow(DEFAULT_MATURE_AGE, {
    terraceLight: 0.9,
    terraceMoisture: 0.9,
    physicsStepsPerGrow: 4,
  });
  flw.physics.wake();
  vp.flower = flw;
  vp.lastSignature = '';
  vp.unfolded = true;
  vp.easeFrames = 45;
  updateGalleryCardBadge(vp);
}

function pumpHydrationQueue() {
  if (hydrationQueue.length === 0) return;
  const nextVp = hydrationQueue.shift();
  if (nextVp && !nextVp.flower) {
    hydrateViewportMatureFlower(nextVp);
  }
  if (hydrationQueue.length > 0) {
    requestAnimationFrame(pumpHydrationQueue);
  }
}

function buildSpringSummaryStripHtml(record) {
  const ctx = normalizeContext(record.context || BABYLON_AQUEDUCT_PRESETS[0]);
  const chips = ctx.molecules.slice(0, 5).map((m) => {
    const col = rgbArrayToCss(m.chemical.optics.rgb);
    return `<span class="chem-chip" title="${m.chemical.name} (${m.amount.toFixed(2)} M · ${m.chemical.freeValence} open sites)"><i class="chem-dot" style="background:${col}"></i>${m.chemical.formula} ×${m.amount.toFixed(1)}</span>`;
  }).join('');
  const extra = ctx.molecules.length > 5 ? `<span class="chem-chip">+${ctx.molecules.length - 5}</span>` : '';
  return `
    <div class="card-chem-strip">
      <div class="card-chem-header">
        <span>Spring: ${ctx.title}</span>
        <span>Rate ${Number(ctx.infusionRate || 0.28).toFixed(2)} · ${ctx.molecules.length} mols</span>
      </div>
      <div class="chem-chips">${chips}${extra}</div>
    </div>
  `;
}

function createSpecimenCard(record, { isBaseline = false } = {}) {
  const card = document.createElement('article');
  card.className = `card${player.record === record ? ' active-in-player' : ''}`;

  const diag = record.diagnostics || {};
  const title = isBaseline
    ? `${record.name} (Random ATCG Pool)`
    : `${record.nicheLabel?.split(' · ')[0] || 'Champion'} · Gen ${record.generation}`;
  const subtitle = isBaseline
    ? record.niche
    : `${record.nicheLabel} (${record.origin})`;

  const header = document.createElement('div');
  header.className = 'card-header';
  header.style.cursor = 'pointer';
  header.title = 'Click to load in Growth Player & Chemistry Studio';
  header.innerHTML = `
    <div>
      <div class="card-title">${title}</div>
      <div class="card-sub">${subtitle || ''}</div>
    </div>
    <span class="score-pill${isBaseline ? ' baseline' : ''}">F = ${Number(record.score).toFixed(3)}</span>
  `;
  card.appendChild(header);

  const vpEl = document.createElement('div');
  vpEl.className = 'viewport';
  vpEl.innerHTML = `<span class="viewport-meta">Hydrating...</span>`;
  card.appendChild(vpEl);

  const body = document.createElement('div');
  body.className = 'card-body';

  const criteria = [
    ['Cleanliness Gate', record.cleanlinessGate, '#34d399'],
    ['Reeb Architecture', record.architectureScore, '#38bdf8'],
    ['Whorl Symmetry', record.symmetryScore, '#a78bfa'],
    ['Sheet Regularity', record.regularityScore, '#2dd4bf'],
    ['OKLab Chromatics', record.chromaticScore, '#f0846a'],
    ['Pollinator Signal', record.pollinatorScore, '#fbbf24'],
  ];

  const rowsHtml = criteria.map(([label, val, col]) => `
    <div class="metric-row">
      <span class="metric-name">${label}</span>
      <div class="metric-track"><div class="metric-fill" style="width:${Math.round((val || 0) * 100)}%; background:${col};"></div></div>
      <span class="metric-val">${Number(val || 0).toFixed(2)}</span>
    </div>
  `).join('');

  body.innerHTML = `
    ${buildSpringSummaryStripHtml(record)}
    <div class="metric-rows">${rowsHtml}</div>
    <div class="card-actions">
      <span class="mini-tag">${diag.lobeCount || 1} lobes · ${Number(diag.flareRatio || 1).toFixed(1)}× flare · ${diag.synthesizedMolecules || 0} synth</span>
      <div style="display:flex; gap:5px;">
        <button class="btn open-player-btn primary" type="button" style="padding:4px 9px; font-size:11px;">▶ Load in Player</button>
        <button class="btn play-from-zero-btn" type="button" style="padding:4px 8px; font-size:11px;" title="Load in Growth Player and play live from Seed Age 0">▶ From 0</button>
      </div>
    </div>
  `;
  card.appendChild(body);

  const vp = {
    isHero: false,
    cardEl: card,
    el: vpEl,
    metaEl: vpEl.querySelector('.viewport-meta'),
    record,
    flower: null,
    flowerMesh: null,
    wireMesh: null,
    plinth: null,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(36, 1, 0.1, 30),
    yaw: 0.72 + viewports.length * 0.45,
    pitch: 0.34,
    radius: 2.15,
    targetY: 0.27,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastSignature: '',
    unfolded: true,
    easeFrames: 30,
    _lastSleeping: false,
  };
  setupViewportSceneLightingAndPlinth(vp);
  hydrationQueue.push(vp);

  const focusInStudio = (fromZero = false) => {
    loadRecordIntoPlayer(record, {
      initialAge: fromZero ? 0 : DEFAULT_MATURE_AGE,
      autoPlay: fromZero,
    });
    document.getElementById('player-studio-root').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  header.addEventListener('click', () => focusInStudio(false));
  body.querySelector('.open-player-btn').addEventListener('click', () => focusInStudio(false));
  body.querySelector('.play-from-zero-btn').addEventListener('click', () => focusInStudio(true));

  vpEl.addEventListener('pointerdown', (e) => {
    vp.dragging = true;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    vpEl.setPointerCapture(e.pointerId);
    if (vp.flower) vp.flower.physics.wake();
  });
  vpEl.addEventListener('pointermove', (e) => {
    if (!vp.dragging) return;
    const dx = e.clientX - vp.lastX;
    const dy = e.clientY - vp.lastY;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    vp.yaw -= dx * 0.011;
    vp.pitch = Math.max(0.03, Math.min(1.28, vp.pitch + dy * 0.011));
  });
  vpEl.addEventListener('pointerup', () => { vp.dragging = false; });
  vpEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    vp.radius = Math.max(1.1, Math.min(5.2, vp.radius * (e.deltaY > 0 ? 1.08 : 0.92)));
  }, { passive: false });

  viewports.push(vp);
  return card;
}

function renderSummaryStrip() {
  const el = document.getElementById('summary-strip');
  if (!el || !benchmarkMeta || !comparisonMeta) return;
  const elites = [...archiveMap.values()].sort((a, b) => b.score - a.score);
  const topScore = elites[0]?.score ?? comparisonMeta.evolvedTopChampionScore;
  const top8Mean = elites.slice(0, 8).reduce((s, e) => s + e.score, 0) / Math.max(1, Math.min(8, elites.length));
  const gain = ((top8Mean / Math.max(1e-4, comparisonMeta.randomAtcgFounderMeanScore) - 1) * 100).toFixed(1);

  el.innerHTML = `
    <div class="stat-box">
      <div class="stat-label">Top Evolved Beauty Score</div>
      <div class="stat-value" style="color:var(--green)">${topScore.toFixed(4)}</div>
      <div class="stat-sub">Top-8 mean ${top8Mean.toFixed(4)} (+${gain}% vs random ATCG)</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Random ATCG Baseline Mean</div>
      <div class="stat-value" style="color:var(--coral)">${comparisonMeta.randomAtcgFounderMeanScore.toFixed(4)}</div>
      <div class="stat-sub">Best founder ${comparisonMeta.randomAtcgFounderBestScore.toFixed(4)}</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">MAP-Elites Archive Coverage</div>
      <div class="stat-value">${archiveMap.size} / 64 <span style="font-size:14px;color:var(--muted)">(${((archiveMap.size / 64) * 100).toFixed(1)}%)</span></div>
      <div class="stat-sub">Co-evolved <code>hg01</code> DNA + <code>hg-chem-1</code> Spring Mixtures</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Evolution vs Display</div>
      <div class="stat-value">${benchmarkMeta.evaluationsPerSecond} <span style="font-size:14px;color:var(--muted)">eval/s</span></div>
      <div class="stat-sub">Zero-physics evolution · Live 60 Hz XPBD player</div>
    </div>
  `;
}

function scoreHeatColor(score) {
  const t = Math.max(0, Math.min(1, (score - 0.45) / 0.43));
  const r = Math.round(38 + (1 - t) * 120 + t * 14);
  const g = Math.round(68 + t * 145);
  const b = Math.round(120 + (1 - Math.abs(t - 0.5) * 2) * 55);
  return `rgba(${r}, ${g}, ${b}, 0.85)`;
}

function renderArchiveMatrix() {
  const root = document.getElementById('matrix-root');
  if (!root) return;
  root.innerHTML = '';

  for (let h = 0; h < 4; h++) {
    const block = document.createElement('div');
    block.className = 'habit-block';
    block.innerHTML = `<div class="habit-title" title="${HABIT_NICHE_LABELS[h]}">${HABIT_NICHE_LABELS[h]}</div>`;
    const sub = document.createElement('div');
    sub.className = 'sub-matrix';

    for (let s = 0; s < 4; s++) {
      for (let p = 0; p < 4; p++) {
        const key = `${h}-${s}-${p}`;
        const elite = archiveMap.get(key);
        const cell = document.createElement('div');
        if (elite) {
          cell.className = `niche-cell occupied${selectedNicheKey === key ? ' selected' : ''}`;
          cell.style.background = scoreHeatColor(elite.score);
          cell.style.color = '#fff';
          cell.textContent = elite.score.toFixed(2).slice(1);
          cell.title = `${HABIT_NICHE_LABELS[h]} · ${SYMMETRY_NICHE_LABELS[s]} · ${PALETTE_NICHE_LABELS[p]}\nScore: ${elite.score.toFixed(4)} (Gen ${elite.generation}) — Click to load in Growth Player`;
          cell.addEventListener('click', () => {
            selectedNicheKey = key;
            renderArchiveMatrix();
            loadRecordIntoPlayer(elite, { initialAge: DEFAULT_MATURE_AGE, autoPlay: false });
            document.getElementById('player-studio-root').scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        } else {
          cell.className = 'niche-cell empty';
          cell.textContent = '·';
          cell.title = `Unoccupied niche: ${HABIT_NICHE_LABELS[h]} · ${SYMMETRY_NICHE_LABELS[s]} · ${PALETTE_NICHE_LABELS[p]}`;
        }
        sub.appendChild(cell);
      }
    }
    block.appendChild(sub);
    root.appendChild(block);
  }
}

function drawLearningCurve() {
  const c = document.getElementById('curve-canvas');
  if (!c || !historyRows.length) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = c.getBoundingClientRect();
  if (rect.width < 10) return;
  c.width = Math.round(rect.width * dpr);
  c.height = Math.round(rect.height * dpr);
  const ctx2d = c.getContext('2d');
  ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

  const W = rect.width;
  const H = rect.height;
  ctx2d.clearRect(0, 0, W, H);

  const isDark = currentTheme === 'dark';
  const padL = 38, padR = 14, padT = 12, padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const minY = 0.40;
  const maxY = 0.92;

  const mapX = (i) => padL + (i / Math.max(1, historyRows.length - 1)) * plotW;
  const mapY = (v) => padT + (1 - (v - minY) / (maxY - minY)) * plotH;

  ctx2d.font = '10px ui-monospace, monospace';
  ctx2d.fillStyle = isDark ? '#93a0b8' : '#647084';
  for (const yVal of [0.45, 0.60, 0.75, 0.90]) {
    const y = mapY(yVal);
    ctx2d.strokeStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
    ctx2d.beginPath();
    ctx2d.moveTo(padL, y);
    ctx2d.lineTo(W - padR, y);
    ctx2d.stroke();
    ctx2d.fillText(yVal.toFixed(2), 4, y + 3);
  }

  if (comparisonMeta) {
    const by = mapY(comparisonMeta.randomAtcgFounderMeanScore);
    ctx2d.save();
    ctx2d.strokeStyle = '#f0846a';
    ctx2d.setLineDash([4, 4]);
    ctx2d.lineWidth = 1.4;
    ctx2d.beginPath();
    ctx2d.moveTo(padL, by);
    ctx2d.lineTo(W - padR, by);
    ctx2d.stroke();
    ctx2d.fillStyle = '#f0846a';
    ctx2d.fillText(`ATCG Baseline (${comparisonMeta.randomAtcgFounderMeanScore.toFixed(2)})`, padL + 6, by - 5);
    ctx2d.restore();
  }

  ctx2d.strokeStyle = '#38bdf8';
  ctx2d.lineWidth = 2;
  ctx2d.beginPath();
  historyRows.forEach((r, i) => {
    const x = mapX(i);
    const y = mapY(r.meanArchiveScore);
    if (i === 0) ctx2d.moveTo(x, y);
    else ctx2d.lineTo(x, y);
  });
  ctx2d.stroke();

  ctx2d.strokeStyle = '#34d399';
  ctx2d.lineWidth = 2.4;
  ctx2d.beginPath();
  historyRows.forEach((r, i) => {
    const x = mapX(i);
    const y = mapY(r.bestScore);
    if (i === 0) ctx2d.moveTo(x, y);
    else ctx2d.lineTo(x, y);
  });
  ctx2d.stroke();

  ctx2d.fillStyle = isDark ? '#93a0b8' : '#647084';
  ctx2d.fillText('Gen 0', padL, H - 6);
  const lastGen = historyRows[historyRows.length - 1]?.generation ?? 0;
  ctx2d.fillText(`Gen ${lastGen} (${archiveMap.size}/64 niches)`, W - padR - 118, H - 6);
}

function rebuildGalleryCards(champions, founders) {
  // Keep hero viewport at index 0
  viewports.length = 1;
  hydrationQueue.length = 0;
  const champGrid = document.getElementById('champions-grid');
  const foundGrid = document.getElementById('founders-grid');
  champGrid.innerHTML = '';
  foundGrid.innerHTML = '';

  const rawFounderCatalogue = buildFounderLineages(2026);
  founders.forEach((f, idx) => {
    if (!f.genotypeHex && rawFounderCatalogue[idx]) {
      f.genotypeHex = rawFounderCatalogue[idx].genotypeHex;
    }
    if (!f.context) {
      f.context = toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[idx % BABYLON_AQUEDUCT_PRESETS.length]);
    }
  });

  if (!player.record && champions.length > 0) {
    selectedNicheKey = champions[0].nicheKey;
    loadRecordIntoPlayer(champions[0], { initialAge: DEFAULT_MATURE_AGE, autoPlay: false });
  } else if (!player.record && founders.length > 0) {
    loadRecordIntoPlayer(founders[0], { initialAge: DEFAULT_MATURE_AGE, autoPlay: false });
  }

  for (const c of champions) {
    champGrid.appendChild(createSpecimenCard(c));
  }
  for (const f of founders) {
    foundGrid.appendChild(createSpecimenCard(f, { isBaseline: true }));
  }

  renderArchiveMatrix();
  requestAnimationFrame(pumpHydrationQueue);
}

async function runLiveBrowserGenerations(extraGens = 6, batchSize = 28) {
  const btn = document.getElementById('btn-evolve');
  btn.disabled = true;
  let improvedCount = 0;
  const startGen = (historyRows[historyRows.length - 1]?.generation ?? 40) + 1;

  for (let g = 0; g < extraGens; g++) {
    const genNum = startGen + g;
    btn.textContent = `Evolving Gen ${genNum}...`;
    await new Promise((r) => requestAnimationFrame(r));

    const elites = [...archiveMap.values()];
    for (let b = 0; b < batchSize; b++) {
      liveGenCounter++;
      const rng = liveRng.fork(`live:${genNum}:${b}:${liveGenCounter}`);
      const pA = elites.length
        ? (rng.chance(0.5)
          ? rng.pick(elites)
          : (() => {
            const x = rng.pick(elites);
            const y = rng.pick(elites);
            return x.score >= y.score ? x : y;
          })())
        : null;
      if (!pA) continue;

      let childGeno = Genotype.fromHexString(pA.genotypeHex);
      let origin = 'live-mutate';
      if (elites.length >= 3 && rng.chance(0.45)) {
        const pB = rng.pick(elites);
        childGeno = Genotype.crossover(childGeno, Genotype.fromHexString(pB.genotypeHex), rng);
        origin = 'live-crossover';
      }
      const stride = rng.chance(0.48) ? 'refine' : rng.chance(0.8) ? 'explore' : 'wild';
      childGeno = childGeno.mutate({ stride, rng });

      let childCtx = normalizeContext(pA.context);
      if (rng.chance(0.18)) {
        childCtx = mutateContextChemistry(childCtx, rng.int(1, 0x7fffffff), 0.14);
      }

      const res = evaluateGenotypeOntogenyGraph({
        genotype: childGeno,
        context: childCtx,
        juvenileAge: 14,
        matureAge: DEFAULT_MATURE_AGE,
        maxVertices: 170,
      });
      benchmarkMeta.totalEvaluations++;

      const nicheKey = res.mature.niche.key;
      const prev = archiveMap.get(nicheKey);
      if (!prev || res.score > prev.score) {
        improvedCount++;
        archiveMap.set(nicheKey, {
          id: `live_${nicheKey}_g${genNum}`,
          generation: genNum,
          origin,
          score: res.score,
          nicheKey,
          nicheLabel: res.mature.niche.label,
          cleanlinessGate: res.mature.cleanlinessGate,
          architectureScore: res.mature.architectureScore,
          symmetryScore: res.mature.symmetryScore,
          regularityScore: res.mature.regularityScore,
          chromaticScore: res.mature.chromaticScore,
          pollinatorScore: res.mature.pollinatorScore,
          ontogenyVitalityScore: res.mature.ontogenyVitalityScore,
          bestSymmetryOrder: res.mature.bestSymmetryOrder,
          diagnostics: res.mature.diagnostics,
          geneCount: childGeno.genes.length,
          genotypeHex: childGeno.toHexString(),
          context: toCanonicalContextObject(childCtx),
        });
      }
    }

    const allElites = [...archiveMap.values()].sort((a, b) => b.score - a.score);
    const meanScore = allElites.reduce((s, e) => s + e.score, 0) / Math.max(1, allElites.length);
    historyRows.push({
      generation: genNum,
      evaluations: benchmarkMeta.totalEvaluations,
      occupiedNiches: allElites.length,
      bestScore: allElites[0]?.score ?? 0,
      meanArchiveScore: Number(meanScore.toFixed(4)),
    });
    renderSummaryStrip();
    renderArchiveMatrix();
    drawLearningCurve();
  }

  const sorted = [...archiveMap.values()].sort((a, b) => b.score - a.score);
  const topChamps = [];
  const seen = new Set();
  for (const e of sorted) {
    const hk = e.nicheKey.slice(0, 3);
    if (!seen.has(hk) || topChamps.length < 8) {
      topChamps.push(e);
      seen.add(hk);
    }
    if (topChamps.length >= 8) break;
  }
  rebuildGalleryCards(topChamps, window.__foundersCache || []);

  btn.disabled = false;
  btn.textContent = 'Evolve +6 Gens (Live)';
  showToast(`Finished +${extraGens} generations (${improvedCount} archive upgrades)!`);
}

// ---------------------------------------------------------------------------
// Shared Scissor-Tested WebGLRenderer + Hero Growth Player Tick
// ---------------------------------------------------------------------------
initHeroViewport();

const canvas = document.getElementById('gl-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

function resizeRenderer() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (
    canvas.width !== Math.floor(w * renderer.getPixelRatio())
    || canvas.height !== Math.floor(h * renderer.getPixelRatio())
  ) {
    renderer.setSize(w, h, false);
  }
}
window.addEventListener('resize', () => {
  resizeRenderer();
  drawLearningCurve();
});
resizeRenderer();

let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.06, (now - lastTime) * 0.001);
  lastTime = now;

  const growMs = SPEED_PRESETS[speedIdx].intervalMs;

  // Advance Hero Growth Player when playing
  if (player.playing && player.vp?.flower) {
    const flw = player.vp.flower;
    if (flw.age >= MAX_PLAYER_AGE) {
      player.playing = false;
      syncPlayButtonUi();
    } else {
      player.elapsedMs += dt * 1000;
      if (player.elapsedMs >= growMs) {
        player.elapsedMs = Math.min(player.elapsedMs - growMs, growMs);
        seekHeroPlayerToAge(flw.age + 1, { smoothSingleStep: true });
        if (player.vp.flower.age >= MAX_PLAYER_AGE) {
          player.playing = false;
          syncPlayButtonUi();
        }
      }
    }
  }

  resizeRenderer();
  renderer.setScissorTest(false);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.setScissorTest(true);

  const canvasHeight = window.innerHeight;
  for (const vp of viewports) {
    const rect = vp.el.getBoundingClientRect();
    const onScreen = !(rect.bottom < -40 || rect.top > canvasHeight + 40 || rect.width <= 0 || rect.height <= 0);
    if (!onScreen) continue;

    syncViewportFlower(vp, now, dt, growMs);

    if (autoRotate && !vp.dragging) {
      vp.yaw += dt * (vp.isHero ? 0.28 : 0.36);
    }
    const r = vp.radius;
    vp.camera.aspect = rect.width / rect.height;
    vp.camera.updateProjectionMatrix();
    vp.camera.position.set(
      Math.cos(vp.pitch) * Math.sin(vp.yaw) * r,
      vp.targetY + Math.sin(vp.pitch) * r,
      Math.cos(vp.pitch) * Math.cos(vp.yaw) * r,
    );
    vp.camera.lookAt(0, vp.targetY, 0);

    const left = Math.floor(rect.left);
    const bottom = Math.floor(canvasHeight - rect.bottom);
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);

    renderer.setViewport(left, bottom, width, height);
    renderer.setScissor(left, bottom, width, height);
    renderer.render(vp.scene, vp.camera);
  }
}
requestAnimationFrame(animate);

// ---------------------------------------------------------------------------
// Player Transport & Chemistry UI Listeners
// ---------------------------------------------------------------------------
document.getElementById('btn-p-play').addEventListener('click', () => {
  if (!player.vp?.flower) return;
  if (!player.playing && player.vp.flower.age >= MAX_PLAYER_AGE) {
    seekHeroPlayerToAge(0);
  }
  player.playing = !player.playing;
  player.elapsedMs = 0;
  syncPlayButtonUi();
});

document.getElementById('btn-p-reset').addEventListener('click', () => {
  player.playing = false;
  syncPlayButtonUi();
  seekHeroPlayerToAge(0);
});

document.getElementById('btn-p-prev').addEventListener('click', () => {
  if (!player.vp?.flower) return;
  player.playing = false;
  syncPlayButtonUi();
  seekHeroPlayerToAge(player.vp.flower.age - 1);
});

document.getElementById('btn-p-next').addEventListener('click', () => {
  if (!player.vp?.flower) return;
  player.playing = false;
  syncPlayButtonUi();
  seekHeroPlayerToAge(player.vp.flower.age + 1, { smoothSingleStep: true });
});

document.getElementById('btn-p-plus5').addEventListener('click', () => {
  if (!player.vp?.flower) return;
  seekHeroPlayerToAge(player.vp.flower.age + 5);
});

document.getElementById('hero-age-slider').addEventListener('input', (e) => {
  player.playing = false;
  syncPlayButtonUi();
  seekHeroPlayerToAge(Number(e.target.value));
});

const btnPSpeed = document.getElementById('btn-p-speed');
btnPSpeed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEED_PRESETS.length;
  btnPSpeed.textContent = SPEED_PRESETS[speedIdx].label;
});

document.getElementById('btn-p-wake').addEventListener('click', () => {
  if (player.vp?.flower) {
    player.vp.flower.physics.wake();
    player.vp.easeFrames = 60;
    updateHeroPlayerHud();
  }
});

document.getElementById('btn-p-copy-dna').addEventListener('click', async () => {
  if (!player.record?.genotypeHex) return;
  try {
    await navigator.clipboard.writeText(player.record.genotypeHex);
    showToast(`Copied hg01 DNA (${player.record.genotypeHex.length} hex chars)`);
  } catch {
    showToast('Clipboard blocked');
  }
});

const tabSpring = document.getElementById('tab-spring-chem');
const tabCell = document.getElementById('tab-cell-chem');
tabSpring.addEventListener('click', () => {
  activeChemTab = 'spring';
  tabSpring.classList.add('active');
  tabCell.classList.remove('active');
  renderChemistryInspector(true);
});
tabCell.addEventListener('click', () => {
  activeChemTab = 'cell';
  tabCell.classList.add('active');
  tabSpring.classList.remove('active');
  renderChemistryInspector(true);
});

document.getElementById('btn-copy-chem').addEventListener('click', async () => {
  const flw = player.vp?.flower;
  if (!flw) return;
  try {
    const json = serializeCanonicalContext(flw.context);
    await navigator.clipboard.writeText(json);
    showToast('Copied canonical hg-chem-1 Spring Mixture JSON!');
  } catch {
    showToast('Clipboard blocked');
  }
});

// Global topbar
const btnColor = document.getElementById('btn-color');
btnColor.addEventListener('click', () => {
  colorMode = (colorMode + 1) % COLOR_MODES.length;
  btnColor.textContent = `Color: ${COLOR_MODES[colorMode]}`;
  for (const vp of viewports) vp.lastSignature = '';
});

const btnWire = document.getElementById('btn-wire');
btnWire.addEventListener('click', () => {
  showWireframe = !showWireframe;
  btnWire.classList.toggle('active', showWireframe);
  btnWire.textContent = `Graph Edges: ${showWireframe ? 'ON' : 'OFF'}`;
  for (const vp of viewports) {
    if (vp.wireMesh) vp.wireMesh.visible = showWireframe;
  }
});

const btnSpin = document.getElementById('btn-spin');
btnSpin.addEventListener('click', () => {
  autoRotate = !autoRotate;
  btnSpin.classList.toggle('active', autoRotate);
  btnSpin.textContent = `Auto-Rotate: ${autoRotate ? 'ON' : 'OFF'}`;
});

const btnTheme = document.getElementById('btn-theme');
btnTheme.addEventListener('click', () => {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
  document.body.classList.toggle('theme-light', currentTheme === 'light');
  btnTheme.textContent = `Theme: ${currentTheme === 'dark' ? 'Dark' : 'Solar Lithic'}`;
  for (const vp of viewports) setupViewportSceneLightingAndPlinth(vp);
  renderChemistryInspector(true);
  drawLearningCurve();
});

document.getElementById('btn-evolve').addEventListener('click', () => {
  runLiveBrowserGenerations(6, 28);
});

async function initStudio() {
  try {
    const res = await fetch('/evolution/beauty-archive.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    benchmarkMeta = data.benchmark;
    comparisonMeta = data.comparison;
    historyRows = data.history || [];

    const allElites = data.archiveElites || data.diverseChampions || [];
    for (const e of allElites) {
      archiveMap.set(e.nicheKey, e);
    }

    window.__foundersCache = data.founderBaseline || [];
    renderSummaryStrip();
    drawLearningCurve();
    rebuildGalleryCards(data.diverseChampions || [], window.__foundersCache);
  } catch {
    const rawFounders = buildFounderLineages(2026).map((f, idx) => {
      const geno = Genotype.fromHexString(f.genotypeHex);
      const ctx = BABYLON_AQUEDUCT_PRESETS[idx % BABYLON_AQUEDUCT_PRESETS.length];
      const ev = evaluateGenotypeOntogenyGraph({ genotype: geno, context: ctx, matureAge: DEFAULT_MATURE_AGE });
      return {
        name: f.name,
        genotypeHex: f.genotypeHex,
        context: toCanonicalContextObject(ctx),
        score: ev.score,
        niche: ev.mature.niche.label,
        cleanlinessGate: ev.mature.cleanlinessGate,
        architectureScore: ev.mature.architectureScore,
        symmetryScore: ev.mature.symmetryScore,
        regularityScore: ev.mature.regularityScore,
        chromaticScore: ev.mature.chromaticScore,
        pollinatorScore: ev.mature.pollinatorScore,
        diagnostics: ev.mature.diagnostics,
      };
    });
    window.__foundersCache = rawFounders;
    rebuildGalleryCards([], rawFounders);
  }
}

initStudio();
