import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  displaySmoothing,
  growthEase,
  growthProgress,
  updateTissuePositions,
} from '../components/diorama/tissueMotion.js';
import {
  createPlantMaterial,
  createPlantBloomMaterial,
  syncBloomPointsGeometry,
} from '../components/diorama/plantMaterial.js';
import { buildFounderLineages, forageWildGenotype } from '../data/babylonSeeds.js';
import { DeterministicRng } from '../flower/determinism.js';
import {
  advanceFlowerSubstepped,
  buildPresetSelectionConfig,
  buildSettledExtrinsicPhysics,
  cloneSelectionConfig,
  createGraphOnlyFlower,
  evaluateMeshAestheticFitness,
  linearRgbToOklab,
  normalizeSelectionConfig,
  randomizeSelectionConfig,
  reproduceEvaluatedFlower,
} from '../flower/aestheticFitness.js';
import {
  CURATED_COMPOSITIONAL_TEMPLATES,
  summarizeExpressionProgram,
} from '../flower/selectionExpressions.js';
import {
  bindVisualAstComposerEvents,
  renderVisualAstComposerHtml,
} from './astComposerUi.js';
import { measureProtoOrganDifferentiation } from '../flower/cellDifferentiation.js';
import { elementInfo } from '../flower/chemical.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  serializeCanonicalContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { createIdleCompute } from '../flower/idleCompute.js';
import { PhysicsXPBD } from '../flower/physicsXPBD.js';

const compute = createIdleCompute();
const LAB_SPEEDS = [1, 4, 24];
const CELL_CAPS = [0, 3000, 8000, 24000]; // 0 = exact archived evaluation parameters
const COLOR_MODES = ['Pigments', 'Proto-Organs', 'Territories', 'Folding K', 'Gems & Veins', 'Hop Rings', 'Degree'];

let speedIdx = 1; // 4x default when pressing Auto
let capIdx = 0; // Exact archived evaluation reproduction by default; click Cap to unlock 3k / 8k / 24k
let loadedArchiveBenchmark = null;
let autoGrow = false;
let colorMode = 0;
let showWire = false;
let isDark = true;
let activeChemTab = 'spring';

let activeSelectionConfig = buildPresetSelectionConfig('compositional-open-discovery');
let loadedArchiveReferenceConfig = buildPresetSelectionConfig('ungated-diagnostic-reference');
let followSpecimenObjective = true;
let specimenObjectiveDirty = false;
let configRevision = 1;
const expandedGroupIds = new Set();
const expandedAstClauses = new Set();
let breedWorkers = null;
let breedingInFlight = false;
let breedRound = 0;

// Heterogeneous Multi-Worker Continuous Evolution State
let evolutionRunning = false;
let autoFocusBest = false;
let evoTotalEvals = 0;
let evoTotalUpgrades = 0;
let evoBestScore = 0;
let evoJobSeq = 1;
const liveEvolvedByNiche = new Map(); // nicheKey -> catalog item
const evolveWorkerHandles = new Map(); // workerId -> Worker
let nextWorkerId = 1;

// Common evolution settings shared across all workers
const sharedEvoSettings = {
  parentSource: 'elites', // 'elites' | 'current' | 'crossover' | 'immigrant'
  stride: 'explore', // 'refine' | 'explore' | 'wild' | 'immigrant'
  traitLock: 'free', // 'free' | 'lock-shape' | 'lock-color'
  climaxAge: 560, // 185 | 330 | 560 | 1000
  mutateChemistry: true,
  chemMutRate: 0.25, // 0 | 0.25 | 0.5 | 1
};

// Explicit Lab & Evolution Spring Mixture Choice:
// 'specimen' = use each specimen/parent's own evolved context;
// 'preset:0..3' = lock both Lab growth and Evolution to that Aqueduct preset;
// 'custom' = lock both Lab growth and Evolution to `customSpringContext`.
let labSpringMode = 'specimen';
let customSpringContext = null;

function resolveLabSpringContext(recordContext = null) {
  if (labSpringMode.startsWith('preset:')) {
    const idx = Number(labSpringMode.slice(7)) || 0;
    return normalizeContext(BABYLON_AQUEDUCT_PRESETS[idx] || BABYLON_AQUEDUCT_PRESETS[0]);
  }
  if (labSpringMode === 'custom' && customSpringContext) {
    return normalizeContext(customSpringContext);
  }
  return normalizeContext(recordContext || BABYLON_AQUEDUCT_PRESETS[0]);
}

function makeWorkerSpec(overrides = {}) {
  const id = nextWorkerId++;
  return {
    id,
    enabled: true,
    busy: false,
    preset: 'active-ui', // 'active-ui' | presetId | 'randomized'
    customConfig: null,
    evals: 0,
    upgrades: 0,
    bestScore: 0,
    lastMs: 0,
    ...overrides,
  };
}

const workerConfigs = [
  makeWorkerSpec({ preset: 'active-ui' }),
  makeWorkerSpec({
    preset: 'compositional-open-discovery',
    customConfig: randomizeSelectionConfig(buildPresetSelectionConfig('compositional-open-discovery'), 202612291),
  }),
  makeWorkerSpec({
    preset: 'compositional-open-discovery',
    customConfig: randomizeSelectionConfig(buildPresetSelectionConfig('compositional-open-discovery'), 202612292),
  }),
  makeWorkerSpec({
    preset: 'compositional-open-discovery',
    customConfig: randomizeSelectionConfig(buildPresetSelectionConfig('compositional-open-discovery'), 202612293),
  }),
];

let catalog = []; // [{ group, label, record, isBaseline }]
let activeIndex = 0;
let activeStageItem = null; // Exact specimen snapshot currently mounted on the 3D pedestal
let stageGrowProxy = null; // GraphTopologyPoseProxy when replaying graph-evaluated ontogeny tick-by-tick
let stageEvalState = null; // { exactEvalMode, evalParams, checkpointSet, targetAge }
let flower = null;
let matureAgeTarget = 560;
let springKeys = new Set();

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let plinth = null;
let flowerMesh = null;
let bloomPoints = null;
const studioPlantTime = { value: 0 };
let wireMesh = null;
let lastSignature = '';
let unfolded = true;
let easeFrames = 0;
let lastTelemetryRev = '';

function hopRgb(hop, maxHop) {
  const t = maxHop > 0 ? hop / maxHop : 0;
  const stops = [
    [0.18, 0.54, 0.38],
    [0.18, 0.45, 0.74],
    [0.58, 0.38, 0.82],
    [0.88, 0.44, 0.34],
    [0.96, 0.76, 0.28],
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

function degreeRgb(deg) {
  if (deg <= 3) return [0.95, 0.68, 0.16];
  if (deg === 4) return [0.62, 0.84, 0.30];
  if (deg >= 5 && deg <= 7) return [0.18, 0.72, 0.54];
  return [0.92, 0.26, 0.32];
}

function rgbCss(rgb) {
  const [r, g, b] = rgb || [0.4, 0.6, 0.45];
  return `rgb(${Math.round(Math.min(1, r) * 255)}, ${Math.round(Math.min(1, g) * 255)}, ${Math.round(Math.min(1, b) * 255)})`;
}

// 2D Force-Directed Molecular Graph matching MoleculeGraphCard.vue
function renderMoleculeSvg(chemical) {
  const nodes = chemical.nodes || [];
  const edges = chemical.edges || [];
  const n = nodes.length;
  if (!n) return '<svg viewBox="-26 -22 52 44" width="68" height="54"></svg>';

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
      color: `hsl(${Math.round(info.en * 85)} 48% 58%)`,
    };
  });

  const bondCol = isDark ? 'rgba(180, 195, 220, 0.6)' : 'rgba(118, 94, 64, 0.62)';
  const bgCol = isDark ? '#171d28' : '#fbf8f2';

  const bondsHtml = edges.map((e) => {
    const a = atoms[e.a] || { x: 0, y: 0 };
    const b = atoms[e.b] || { x: 0, y: 0 };
    const order = e.order || (typeof e.type === 'number' ? e.type + 1 : 1);
    return `
      <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${bondCol}" stroke-width="${order >= 2 ? 2.3 : 1.35}" />
      ${order >= 2 ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${bgCol}" stroke-width="0.75" />` : ''}
    `;
  }).join('');

  const atomsHtml = atoms.map((a) => `
    <circle cx="${a.x}" cy="${a.y}" r="${a.r}" fill="${a.color}" stroke="rgba(30,25,20,0.25)" stroke-width="0.45" />
    <text x="${a.x}" y="${a.ty}" text-anchor="middle" font-size="4.1" font-weight="800" fill="#1f1810">${a.symbol}</text>
  `).join('');

  return `<svg viewBox="-26 -22 52 44" width="68" height="54">${bondsHtml}${atomsHtml}</svg>`;
}

// ---------------------------------------------------------------------------
// Three.js Phyto-Lab Pedestal Scene (1:1 with PhytoLabScreen.vue)
// ---------------------------------------------------------------------------
function rebuildPedestal() {
  if (!scene) return;
  scene.background = new THREE.Color(isDark ? 0x131822 : 0xefe7d8);
  if (plinth) {
    scene.remove(plinth);
  }
  plinth = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x2a3140 : 0xe5d1b0,
    roughness: 0.88,
    metalness: 0.04,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0xd8ad63 : 0x264b82,
    roughness: 0.5,
    metalness: 0.14,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x1d6f8a : 0x197e93,
    roughness: 0.22,
    metalness: 0.1,
    transparent: true,
    opacity: 0.85,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x3b2d21 : 0x5c4734,
    roughness: 0.92,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  base.receiveShadow = true;
  plinth.add(base);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.06, 32), friezeMat);
  band.position.y = -0.04;
  plinth.add(band);

  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  plinth.add(waterRing);

  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  soilCore.receiveShadow = true;
  plinth.add(soilCore);

  plinth.scale.set(0.55, 1, 0.55);
  scene.add(plinth);

  if (wireMesh) {
    wireMesh.material.color.setHex(isDark ? 0xfff3cc : 0x1e293b);
  }
  lastSignature = '';
}

const TERRITORY_PALETTE = [
  [0.24, 0.62, 0.92],
  [0.92, 0.44, 0.36],
  [0.22, 0.80, 0.56],
  [0.95, 0.75, 0.24],
  [0.68, 0.42, 0.92],
  [0.92, 0.38, 0.68],
  [0.28, 0.82, 0.84],
  [0.86, 0.58, 0.26],
];

function territoryRgb(geneIdx) {
  if (!(geneIdx >= 0)) return [0.42, 0.46, 0.54];
  return TERRITORY_PALETTE[geneIdx % TERRITORY_PALETTE.length];
}

function foldingRgb(kSmooth) {
  // Positive kSmooth (>0): convex cupped dome (warm gold/coral)
  // Near 0: silky flat/cylindrical lamina (emerald/slate)
  // Negative kSmooth (<0): hyperbolic saddle waist / ruffled flare (lapis/violet)
  const t = Math.max(-1, Math.min(1, kSmooth * 2.4));
  if (t >= 0) {
    return [
      0.20 * (1 - t) + 0.96 * t,
      0.66 * (1 - t) + 0.58 * t,
      0.56 * (1 - t) + 0.24 * t,
    ];
  }
  const s = -t;
  return [
    0.20 * (1 - s) + 0.46 * s,
    0.66 * (1 - s) + 0.34 * s,
    0.56 * (1 - s) + 0.94 * s,
  ];
}

function resolveSpecimenEvalParams(rec) {
  const ont = rec?.selectionConfig?.ontogeny || activeSelectionConfig?.ontogeny || {};
  const ep = rec?.evalParams || {};
  const evalAge = ep.evalAge ?? loadedRoundMeta?.evalAge ?? loadedArchiveBenchmark?.matureAge ?? matureAgeTarget;
  const juvenileAge = ep.juvenileAge ?? loadedRoundMeta?.juvenileAge ?? loadedArchiveBenchmark?.juvenileAge ?? null;
  const checkpoints = ep.checkpoints
    || (Array.isArray(rec?.ontogenyTrace?.checkpoints) ? rec.ontogenyTrace.checkpoints : null)
    || loadedArchiveBenchmark?.checkpoints
    || null;
  return {
    evalAge,
    juvenileAge,
    checkpoints,
    maxVertices: ep.maxVertices ?? loadedRoundMeta?.maxVertices ?? loadedArchiveBenchmark?.maxVertices ?? ont.maxVertices ?? 2800,
    physicsStepsPerGrow: ep.physicsStepsPerGrow ?? loadedRoundMeta?.physicsStepsPerGrow ?? ont.physicsStepsPerGrow ?? 0,
    terraceLight: ep.terraceLight ?? loadedRoundMeta?.terraceLight ?? ont.terraceLight ?? 0.9,
    terraceMoisture: ep.terraceMoisture ?? loadedRoundMeta?.terraceMoisture ?? ont.terraceMoisture ?? 0.9,
    maxRewritesPerTick: ep.maxRewritesPerTick ?? loadedRoundMeta?.maxRewritesPerTick ?? ont.maxRewritesPerTick ?? 3,
    substepAbove: ont.physicsSubstepAboveVertices ?? 520,
    substepInterval: ont.physicsSubstepInterval ?? 4,
  };
}

function formatShortCap(v) {
  return v >= 1000 ? `${+(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${v}`;
}

function formatCapLabel(cap, rec = catalog[activeIndex]?.record) {
  if (cap === 0) {
    const ep = resolveSpecimenEvalParams(rec);
    return `Eval ${formatShortCap(ep.maxVertices)}`;
  }
  return `Cap ${formatShortCap(cap)}`;
}

function writeDiagnosticColors(flw, targetCol) {
  const hg = flw.hypergraph;
  const phys = flw.physics;
  const { faceIndices, indexToId } = phys;
  const cornerCount = phys.faceCount * 3;
  const hopArr = hg.computeRootDistanceArray();
  const edgeTable = hg.getUndirectedEdgeTable();
  const { degrees, adjOffsets, adjTargets } = edgeTable;
  let maxHop = 1;
  for (const v of hg.vertexSet) {
    if (hopArr[v] > maxHop) maxHop = hopArr[v];
  }

  let protoAssignments = null;
  let kSmooth2 = null;
  let gemVeinRole = null; // 0 = host sheet, 1 = vascular vein rib, 2 = focal gem ocellus
  if (colorMode === 1) {
    protoAssignments = measureProtoOrganDifferentiation(flw, { includeAssignments: true }).assignments || null;
  } else if (colorMode === 3) {
    const maxId = hg.maxVertexId + 2;
    const k1 = new Float32Array(maxId);
    kSmooth2 = new Float32Array(maxId);
    for (const v of hg.vertexSet) {
      if (v === 0) continue;
      let sum = 6 - (degrees[v] || 6);
      let cnt = 1;
      for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
        const u = adjTargets[m];
        if (u !== 0) {
          sum += 6 - (degrees[u] || 6);
          cnt++;
        }
      }
      k1[v] = sum / cnt;
    }
    for (const v of hg.vertexSet) {
      if (v === 0) continue;
      let sum = k1[v];
      let cnt = 1;
      for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
        const u = adjTargets[m];
        if (u !== 0) {
          sum += k1[u];
          cnt++;
        }
      }
      kSmooth2[v] = sum / cnt;
    }
  } else if (colorMode === 4) {
    const maxId = hg.maxVertexId + 2;
    gemVeinRole = new Uint8Array(maxId);
    const vasc = new Float32Array(maxId);
    const labs = new Array(maxId);
    const geneSum = new Map();
    for (const [v, cell] of flw.cells.entries()) {
      const app = cell.getAppearance();
      const lab = linearRgbToOklab(app.r, app.g, app.b);
      labs[v] = lab;
      vasc[v] = cell.lignification * 0.42 + Math.abs(cell.polarPump) * 0.36 + cell.structuralMass * 0.22;
      const g = cell.lastGeneIndex;
      if (g >= 0) {
        const cur = geneSum.get(g) || [0, 0, 0, 0];
        cur[0] += lab[0]; cur[1] += lab[1]; cur[2] += lab[2]; cur[3]++;
        geneSum.set(g, cur);
      }
    }
    for (const v of hg.vertexSet) {
      const h = hopArr[v];
      const lv = labs[v];
      if (v === 0 || !lv) continue;
      if (h >= 2 && h < maxHop) {
        let transSum = 0, transN = 0, bestB = Infinity, bestA = Infinity;
        for (let m = adjOffsets[v]; m < adjOffsets[v + 1]; m++) {
          const u = adjTargets[m];
          const lu = labs[u];
          if (u === 0 || !lu) continue;
          const d = Math.abs(vasc[v] - vasc[u]) + 0.65 * Math.hypot(lv[0] - lu[0], lv[1] - lu[1], lv[2] - lu[2]);
          const dh = hopArr[u] - h;
          if (dh === 0) { transSum += d; transN++; }
          else if (dh === -1 && d < bestB) bestB = d;
          else if (dh === 1 && d < bestA) bestA = d;
        }
        if (transN > 0 && bestB < Infinity && bestA < Infinity) {
          const tm = transSum / transN;
          const lm = 0.5 * (bestB + bestA);
          if (tm >= 0.026 && tm / (lm + 0.012) >= 1.42) gemVeinRole[v] = 1;
        }
      }
      const cell = flw.cells.get(v);
      const gs = cell && geneSum.get(cell.lastGeneIndex);
      const host = gs ? [gs[0] / gs[3], gs[1] / gs[3], gs[2] / gs[3]] : [0.5, 0, 0];
      const dHost = Math.hypot(lv[0] - host[0], lv[1] - host[1], lv[2] - host[2]);
      if (dHost >= 0.145 && lv[3] >= 0.065) gemVeinRole[v] = 2;
    }
  }

  for (let k = 0; k < cornerCount; k++) {
    const vId = indexToId[faceIndices[k]];
    const dst = k * 3;
    let r, g, b;
    if (colorMode === 1) {
      const tIdx = protoAssignments ? (protoAssignments.get(vId) ?? 0) : 0;
      [r, g, b] = territoryRgb(tIdx);
    } else if (colorMode === 2) {
      const cell = flw.cells.get(vId);
      [r, g, b] = territoryRgb(cell ? cell.lastGeneIndex : -1);
    } else if (colorMode === 3) {
      [r, g, b] = foldingRgb(kSmooth2 ? kSmooth2[vId] : 0);
    } else if (colorMode === 4) {
      const role = gemVeinRole ? gemVeinRole[vId] : 0;
      [r, g, b] = role === 2
        ? [0.98, 0.24, 0.34] // Ruby gem ocellus
        : role === 1
          ? [0.20, 0.88, 0.78] // Vascular venation rib
          : [0.22, 0.27, 0.38]; // Host lamina sheet
    } else if (colorMode === 5) {
      [r, g, b] = hopRgb(hopArr[vId] >= 0 ? hopArr[vId] : 0, maxHop);
    } else {
      [r, g, b] = degreeRgb(degrees[vId] || 5);
    }
    targetCol[dst] = r;
    targetCol[dst + 1] = g;
    targetCol[dst + 2] = b;
  }
}

function syncSpecimen(now, dt = 0) {
  if (!scene || !flower) return;
  const speed = LAB_SPEEDS[speedIdx];
  const activeRate = autoGrow ? speed : 1;
  const lerp = growthProgress(flower, now, (2200 / speed) * 0.95);
  const sig = `${flower.id}:${flower.age}:${flower.hypergraph.topologyRevision}:${flower._stateMutationRev}:${colorMode}`;
  const moved = flower.physics.relax(dt, compute, { rate: activeRate });

  if (sig === lastSignature && flowerMesh) {
    if (moved || !unfolded) easeFrames = 30;
    if (easeFrames > 0) {
      easeFrames--;
      updateTissuePositions(flower.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
    }
    unfolded = lerp >= 1;
    updateStagePills();
    return;
  }

  lastSignature = sig;
  unfolded = lerp >= 1;

  const existingGeo = flowerMesh?.geometry;
  const existingPos = existingGeo?.getAttribute('position');
  const existingCol = existingGeo?.getAttribute('color');
  const existingOpt = existingGeo?.getAttribute('cellOptical');
  const cornerCount = flower.hypergraph.faceCount * 3;
  const expectedLen = cornerCount * 3;
  const expectedOptLen = cornerCount * 4;
  const canReuse = Boolean(
    existingPos && existingCol && existingOpt
    && existingPos.array.length >= expectedLen
    && existingOpt.array.length >= expectedOptLen,
  );

  let targetPos = canReuse ? existingPos.array : null;
  let targetCol = canReuse ? existingCol.array : null;
  let targetOpt = canReuse ? existingOpt.array : null;
  if (!canReuse) {
    let cap = Math.max(576, existingPos ? existingPos.array.length : 576);
    while (cap < expectedLen) cap *= 2;
    let optCap = Math.max(768, existingOpt ? existingOpt.array.length : 768);
    while (optCap < expectedOptLen) optCap *= 2;
    targetPos = new Float32Array(cap);
    targetCol = new Float32Array(cap);
    targetOpt = new Float32Array(optCap);
  }

  const buffers = flower.toRenderBuffers(lerp, {
    positions: targetPos,
    colors: targetCol,
    optical: targetOpt,
  });
  if (colorMode !== 0) writeDiagnosticColors(flower, targetCol);
  flower.physics.displayProgress = growthEase(lerp);

  if (!flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const mat = createPlantMaterial({
      time: studioPlantTime,
      timeOfDay: 'noon',
      isDark,
      sunPos: [3.5, 6, 4],
      polygonOffset: true,
    });
    flowerMesh = new THREE.Mesh(geo, mat);
    flowerMesh.castShadow = true;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);

    bloomPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      createPlantBloomMaterial({
        time: studioPlantTime,
        timeOfDay: 'noon',
        isDark,
        pointSize: 44.0,
        attenuate: true,
      }),
    );
    bloomPoints.renderOrder = 3;
    bloomPoints.visible = false;
    scene.add(bloomPoints);

    wireMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: 0.45,
        color: isDark ? 0xfff3cc : 0x1e293b,
      }),
    );
    wireMesh.frustumCulled = false;
    wireMesh.visible = showWire;
    scene.add(wireMesh);
  }

  flowerMesh.material.userData.setOpticalEnabled?.(colorMode === 0);

  const geo = flowerMesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!canReuse) {
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(targetPos, 3));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(targetCol, 3));
    nextGeo.setAttribute('cellOptical', new THREE.BufferAttribute(targetOpt, 4));
    nextGeo.setDrawRange(0, cornerCount);
    nextGeo.computeBoundingSphere();
    flowerMesh.geometry = nextGeo;
    if (wireMesh) wireMesh.geometry = nextGeo;
    geo.dispose();
  } else {
    geo.setDrawRange(0, cornerCount);
    const colAttr = geo.getAttribute('color');
    const optAttr = geo.getAttribute('cellOptical');
    if (expectedLen < posAttr.array.length && posAttr.clearUpdateRanges) {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, expectedLen);
      colAttr.clearUpdateRanges();
      colAttr.addUpdateRange(0, expectedLen);
    }
    if (expectedOptLen < optAttr.array.length && optAttr.clearUpdateRanges) {
      optAttr.clearUpdateRanges();
      optAttr.addUpdateRange(0, expectedOptLen);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    optAttr.needsUpdate = true;
  }

  if (colorMode === 0) {
    syncBloomPointsGeometry(bloomPoints, buffers.bloomAnchors, 0.03);
  } else if (bloomPoints) {
    bloomPoints.visible = false;
  }

  updateTissuePositions(flower.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
  easeFrames = 30;
  updateStagePills();
  refreshSidebarTelemetry();
}

function updateStagePills() {
  if (!flower) return;
  const state = flower.physics.sleeping ? 'settled' : 'relaxing';
  document.getElementById('stage-status').textContent =
    `Age ${flower.age} · ${flower.cells.size} cells · ${flower.hypergraph.faceCount} faces · ${state}`;

  let sumE = 0, sumT = 0;
  for (const c of flower.cells.values()) {
    sumE += c.energy;
    sumT += c.turgor;
  }
  const n = Math.max(1, flower.cells.size);
  document.getElementById('stage-vital').textContent =
    `Energy ${Math.round((sumE / n) * 100)}% · Turgor ${Math.round((sumT / n) * 100)}% · Genes ${flower.expressedGenes.size}/${flower.genotype.genes.length}`;
}

function findConfigNodeById(node, targetId) {
  if (!node) return null;
  if (node.id === targetId || node.criterion === targetId) return node;
  if (Array.isArray(node.children)) {
    for (const ch of node.children) {
      const hit = findConfigNodeById(ch, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

function syncJsonEditorText() {
  const ta = document.getElementById('json-config-text');
  if (ta && document.activeElement !== ta) {
    ta.value = JSON.stringify(activeSelectionConfig, null, 2);
  }
}

function renderCriteriaNodeHtml(evalNode) {
  if (!evalNode) return '';
  const nodeId = evalNode.id;
  const pct = Math.round(Math.max(0, Math.min(1, evalNode.score || 0)) * 100);
  const isGate = evalNode.role === 'gate';
  const checkedAttr = evalNode.enabled !== false ? 'checked' : '';
  const offClass = evalNode.enabled === false ? 'off' : '';
  const weightVal = Number(evalNode.weight ?? 1).toFixed(2);
  const controlCell = isGate
    ? `<span class="gate-tag" title="Multiplicative gate (power ${Number(evalNode.gatePower ?? 1).toFixed(2)})">GATE</span>`
    : `<input class="crit-weight" type="range" min="0.05" max="1" step="0.05" value="${weightVal}" data-weight-id="${nodeId}" title="Weight: ${weightVal}" />`;

  if (evalNode.isGroup && Array.isArray(evalNode.children)) {
    const openAttr = expandedGroupIds.has(nodeId) ? 'open' : '';
    const childrenHtml = evalNode.children.map((ch) => renderCriteriaNodeHtml(ch)).join('');
    return `
      <details class="crit-group" data-group-id="${nodeId}" ${openAttr}>
        <summary title="${evalNode.description || evalNode.mode || ''}">
          <input type="checkbox" ${checkedAttr} data-enable-id="${nodeId}" />
          <span class="crit-name ${offClass}"><span class="caret">▶</span>${evalNode.label}</span>
          <div class="bar-track"><div class="bar-fill ${isGate ? 'gate' : ''}" style="width:${pct}%"></div></div>
          ${controlCell}
          <span class="metric-num">${Number(evalNode.score || 0).toFixed(2)}</span>
        </summary>
        <div class="crit-children">${childrenHtml}</div>
      </details>
    `;
  }

  return `
    <div class="crit-leaf" title="${evalNode.description || evalNode.criterion || ''}">
      <input type="checkbox" ${checkedAttr} data-enable-id="${nodeId}" />
      <span class="crit-name ${offClass}">${evalNode.label}</span>
      <div class="bar-track"><div class="bar-fill ${isGate ? 'gate' : ''}" style="width:${pct}%"></div></div>
      ${controlCell}
      <span class="metric-num">${Number(evalNode.score || 0).toFixed(2)}</span>
    </div>
  `;
}

function bindCriteriaTreeEvents(container) {
  container.querySelectorAll('details.crit-group').forEach((det) => {
    det.addEventListener('toggle', () => {
      const gid = det.getAttribute('data-group-id');
      if (!gid) return;
      if (det.open) expandedGroupIds.add(gid);
      else expandedGroupIds.delete(gid);
    });
  });

  container.querySelectorAll('input[data-enable-id]').forEach((chk) => {
    chk.addEventListener('click', (e) => e.stopPropagation());
    chk.addEventListener('change', (e) => {
      const id = e.currentTarget.getAttribute('data-enable-id');
      const target = findConfigNodeById(activeSelectionConfig.criteriaTree, id);
      if (target) {
        target.enabled = e.currentTarget.checked;
        configRevision++;
        syncJsonEditorText();
        refreshSidebarTelemetry(true);
      }
    });
  });

  container.querySelectorAll('input[data-weight-id]').forEach((rngEl) => {
    rngEl.addEventListener('click', (e) => e.stopPropagation());
    rngEl.addEventListener('change', (e) => {
      const id = e.currentTarget.getAttribute('data-weight-id');
      const target = findConfigNodeById(activeSelectionConfig.criteriaTree, id);
      if (target) {
        target.weight = Number(e.currentTarget.value);
        configRevision++;
        syncJsonEditorText();
        refreshSidebarTelemetry(true);
      }
    });
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderExpressionProgramHtml(prog, exprEval) {
  if (!prog || !exprEval) return '';
  const geomTag = prog.needsExtrinsic ? '3D Extrinsic + Graph' : 'Graph Intrinsic';
  const novParts = [`obj=${Number(exprEval.objectiveScore || 0).toFixed(2)}`];
  if ((prog.noveltyWeight || 0) > 0) {
    novParts.push(`nov=${Number(exprEval.noveltyScore || 0).toFixed(2)} (w=${prog.noveltyWeight})`);
  }
  if ((prog.diversityWeight || 0) > 0) {
    novParts.push(`div=${Number(exprEval.diversityScore || 0).toFixed(2)} (w=${prog.diversityWeight})`);
  }
  const clausesHtml = (exprEval.clauseResults || []).map((cr, idx) => {
    const pct = Math.round(Math.max(0, Math.min(1, cr.score || 0)) * 100);
    const wVal = Number(prog.clauses?.[idx]?.weight ?? cr.weight ?? 1).toFixed(2);
    const rawStr = cr.valid ? Number(cr.rawValue).toFixed(3) : 'n/a';
    return `
      <div class="ast-clause">
        <div class="ast-formula">${escapeHtml(cr.formula)}</div>
        <div class="ast-bar-row">
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          <input class="crit-weight" type="range" min="0.1" max="2.5" step="0.05" value="${wVal}" data-clause-idx="${idx}" title="Clause weight: ${wVal}" />
          <span class="metric-num" style="text-align:right;">raw ${rawStr} → ${Number(cr.score).toFixed(2)}</span>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="ast-box">
      <div class="ast-meta">
        <span><strong>${escapeHtml(prog.strategy || 'compositional-ast')}</strong> · ${geomTag} · genDepth=${prog.lineageDepth || 0}</span>
        <span>${novParts.join(' · ')}</span>
      </div>
      ${clausesHtml}
    </div>
  `;
}

function refreshSidebarTelemetry(force = false) {
  const item = activeStageItem || catalog[activeIndex];
  if (!item || !flower) return;
  const rev = `${activeIndex}:${flower.age}:${activeChemTab}:${isDark}:${configRevision}:${followSpecimenObjective}`;
  if (!force && rev === lastTelemetryRev) return;
  lastTelemetryRev = rev;

  const rec = item.record;
  const evalParams = resolveSpecimenEvalParams(rec);
  const atExactArchivedState = Boolean(
    followSpecimenObjective
    && !specimenObjectiveDirty
    && CELL_CAPS[capIdx] === 0
    && !item.isBaseline
    && flower.age === evalParams.evalAge,
  );

  const archiveSignatures = catalog
    .map((c) => c.record?.phenotypeSignature)
    .filter((sig) => Array.isArray(sig) && sig.length > 0);
  const liveEval = evaluateMeshAestheticFitness(flower, {
    targetMinVertices: flower.age >= 450 ? 950 : 480,
    idealVertices: flower.age >= 450 ? 1550 : 980,
    maxCleanVertices: Math.max(12000, CELL_CAPS[capIdx]),
    initialContextKeys: springKeys,
    selectionConfig: activeSelectionConfig,
    ontogenyTrace: rec.ontogenyTrace || null,
    archiveSignatures,
    skipExpressionEval: Boolean(atExactArchivedState && rec.expressionEvaluation),
  });
  const diag = liveEval.diagnostics;

  const activeExprEval = (atExactArchivedState && rec.expressionEvaluation)
    ? rec.expressionEvaluation
    : liveEval.expressionEvaluation;

  document.getElementById('info-title').textContent = item.title;
  const stratProg = activeSelectionConfig.expressionProgram;
  if (stratProg) {
    const modeSource = followSpecimenObjective && !specimenObjectiveDirty
      ? `Evolved under ${stratProg.strategy || 'compositional-ast'}`
      : `Evaluated under custom ${stratProg.strategy || 'compositional-ast'}`;
    document.getElementById('info-niche').textContent = `${modeSource} · ${rec.contextTitle || flower.context?.title || ''} · ${liveEval.niche?.label || ''}`;
  } else {
    document.getElementById('info-niche').textContent = liveEval.niche?.label || item.subtitle;
  }

  const badge = document.getElementById('info-score');
  let shownScore;
  if (atExactArchivedState && rec.localScore != null) {
    shownScore = rec.localScore;
  } else if (activeExprEval) {
    shownScore = activeExprEval.score;
  } else {
    shownScore = flower.age >= 120 ? liveEval.aestheticScore : (rec.localScore ?? rec.score ?? 0);
  }
  const refVal = rec.referenceScore != null ? rec.referenceScore : (liveEval.criteriaTree?.score ?? null);
  badge.textContent = `F = ${Number(shownScore).toFixed(3)}`;
  badge.title = refVal != null
    ? `Active Objective Fitness F = ${Number(shownScore).toFixed(4)} | Legacy Clean-Topology Reference = ${Number(refVal).toFixed(4)}`
    : `Active Objective Fitness F = ${Number(shownScore).toFixed(4)}`;
  badge.classList.toggle('warn', item.isBaseline || shownScore < 0.18);

  const treeContainer = document.getElementById('criteria-list');
  const topChildren = liveEval.criteriaTree?.children || [];
  const legacyHtml = topChildren.map((ch) => renderCriteriaNodeHtml(ch)).join('');
  if (activeSelectionConfig.expressionProgram && activeExprEval) {
    const astHtml = renderVisualAstComposerHtml(
      activeSelectionConfig.expressionProgram,
      activeExprEval,
      expandedAstClauses,
    );
    const refTreeScore = Number(refVal ?? liveEval.criteriaTree?.score ?? 0).toFixed(2);
    const refOpen = expandedGroupIds.has('legacy_ref_diag') ? 'open' : '';
    treeContainer.innerHTML = `
      ${astHtml}
      <details class="crit-group" data-group-id="legacy_ref_diag" ${refOpen}>
        <summary title="Read-only 24-criterion botanical reference benchmark">
          <span></span>
          <span class="crit-name"><span class="caret">▶</span>Diagnostic Reference Profile (read-only)</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round(Number(refTreeScore) * 100)}%"></div></div>
          <span class="gate-tag">REF</span>
          <span class="metric-num">${refTreeScore}</span>
        </summary>
        <div class="crit-children">${legacyHtml}</div>
      </details>
    `;
    bindVisualAstComposerEvents(
      treeContainer,
      activeSelectionConfig.expressionProgram,
      expandedAstClauses,
      (nextProg) => {
        activeSelectionConfig.id = 'compositional-open-discovery';
        activeSelectionConfig.title = `User-Composed AST (${nextProg.summary})`;
        activeSelectionConfig.expressionProgram = nextProg;
        activeSelectionConfig.ontogeny = {
          ...(activeSelectionConfig.ontogeny || {}),
          earlyReject: {
            ...(activeSelectionConfig.ontogeny?.earlyReject || {}),
            mode: 'survival-only',
            minVertices: 28,
          },
        };
        followSpecimenObjective = false;
        specimenObjectiveDirty = true;
        const presetSel = document.getElementById('preset-select');
        if (presetSel) presetSel.value = 'custom-composed';
        configRevision++;
        syncJsonEditorText();
        renderRoundBreedingPanel();
        renderWorkerListUi();
        refreshSidebarTelemetry(true);
      },
    );
  } else {
    treeContainer.innerHTML = legacyHtml;
  }
  bindCriteriaTreeEvents(treeContainer);
  syncJsonEditorText();

  const protoCnt = diag.protoOrganCount ?? rec.differentiation?.protoOrganCount ?? 0;
  const deg6Pct = Math.round((diag.deg6Ratio ?? rec.topology?.degree6Fraction ?? 0) * 100);
  document.getElementById('hop-summary').textContent =
    `H=${diag.maxHop} · ${protoCnt} proto-org · deg6=${deg6Pct}% · ${diag.chamberCount || 1} chamb · ${diag.synthesizedMolecules || 0} synth mol · κ=${diag.ballPackingDensity}`;

  const levels = diag.levelCounts || [1];
  const maxL = Math.max(1, ...levels);
  document.getElementById('hop-strip').innerHTML = levels.map((cnt, h) => {
    const [r, g, b] = hopRgb(h, Math.max(1, levels.length - 1));
    const col = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    return `<div class="hop-bar" title="Hop ${h}: ${cnt} cells" style="height:${Math.max(8, Math.round((cnt / maxL) * 100))}%; background:${col}"></div>`;
  }).join('');

  renderChemistryPanel();
}

function renderChemistryPanel() {
  if (!flower) return;
  const ctx = flower.context;
  const springMols = ctx.molecules || [];

  const cellTotals = new Map();
  const nCells = Math.max(1, flower.cells.size);
  for (const cell of flower.cells.values()) {
    for (const [sk, entry] of cell.chemicals.entries()) {
      const prev = cellTotals.get(sk);
      if (prev) prev.amount += entry.amount;
      else {
        cellTotals.set(sk, {
          chemical: entry.chemical,
          amount: entry.amount,
          synth: !springKeys.has(sk),
        });
      }
    }
  }
  const inCellList = [...cellTotals.values()].sort((a, b) => (b.synth - a.synth) || (b.amount - a.amount));
  const synthCount = inCellList.filter((m) => m.synth).length;

  const sumEl = document.getElementById('chem-summary');
  const stackEl = document.getElementById('mol-stack');

  if (activeChemTab === 'spring') {
    const modeTag = labSpringMode === 'specimen' ? 'Specimen spring' : 'Locked override';
    sumEl.textContent = `${ctx.title} (${modeTag}) · Flow ${Number(ctx.infusionRate || 0.28).toFixed(2)} · ${springMols.length} clusters`;
    stackEl.innerHTML = springMols.map((m) => {
      const c = m.chemical;
      return `
        <div class="mol-row">
          <div class="mol-svg">${renderMoleculeSvg(c)}</div>
          <div class="mol-meta">
            <div class="mol-line1">
              <span>${c.name}</span>
              <span>${Number(m.amount).toFixed(2)} M</span>
            </div>
            <div class="mol-line2">
              <span>${c.formula}</span>
              <span>${c.freeValence} open sites</span>
            </div>
            <div class="pigment-row">
              <span>Pigment</span>
              <div class="pigment-track">
                <div class="pigment-fill" style="width:${Math.max(22, Math.round(c.optics.chromophore * 100))}%; background:${rgbCss(c.optics.rgb)}"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } else {
    sumEl.textContent = `${synthCount} synthesized products + ${inCellList.length - synthCount} absorbed substrates across ${nCells} cells`;
    stackEl.innerHTML = inCellList.slice(0, 14).map((m) => {
      const c = m.chemical;
      return `
        <div class="mol-row">
          <div class="mol-svg">${renderMoleculeSvg(c)}</div>
          <div class="mol-meta">
            <div class="mol-line1">
              <span>${c.name}</span>
              <span style="color:${m.synth ? 'var(--green)' : 'var(--muted)'}">${(m.amount / nCells).toFixed(2)} M · ${m.synth ? 'SYNTH' : 'SPRING'}</span>
            </div>
            <div class="mol-line2">
              <span>${c.formula}</span>
              <span>mob ${c.traits.mobility.toFixed(2)} · rig ${c.traits.rigidity.toFixed(2)}</span>
            </div>
            <div class="pigment-row">
              <span>Pigment</span>
              <div class="pigment-track">
                <div class="pigment-fill" style="width:${Math.max(22, Math.round(c.optics.chromophore * 100))}%; background:${rgbCss(c.optics.rgb)}"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
}

function resolveEvalCheckpointSet(evalParams, targetAge) {
  if (Array.isArray(evalParams.checkpoints) && evalParams.checkpoints.length >= 1) {
    return new Set([0, ...evalParams.checkpoints.map(Number).filter((x) => x > 0)]);
  }
  const j = evalParams.juvenileAge ?? Math.max(20, Math.round(targetAge * 0.32));
  if (targetAge >= 460) {
    const m1 = Math.round(j + (targetAge - j) * 0.36);
    const m2 = Math.round(j + (targetAge - j) * 0.70);
    return new Set([0, j, m1, m2, targetAge]);
  }
  return targetAge > j
    ? new Set([0, Math.min(j, targetAge - 10), targetAge])
    : new Set([0, targetAge]);
}

function stepStageFlowerOnce(flw) {
  if (!flw) return;
  const ep = stageEvalState?.evalParams;
  const terraceLight = ep?.terraceLight ?? 0.9;
  const terraceMoisture = ep?.terraceMoisture ?? 0.9;
  const maxRewritesPerTick = ep?.maxRewritesPerTick ?? 3;

  if (stageGrowProxy && stageEvalState?.exactEvalMode) {
    const displayPhys = flw.physics;
    const preserveExudate = !stageEvalState.checkpointSet.has(flw.age);
    flw.physics = stageGrowProxy;
    try {
      flw.grow(1, {
        terraceLight,
        terraceMoisture,
        maxRewritesPerTick,
        physicsStepsPerGrow: 0,
        preserveExudate,
      });
    } finally {
      flw.physics = displayPhys;
    }
    displayPhys.snapshotPreviousPositions();
    const settledCount = displayPhys.count;
    displayPhys.syncFromFlower(flw.hypergraph, flw.cells);
    displayPhys.step(flw.cells.size > 1400 ? 4 : 5, {
      lightDirectionY: terraceLight,
      anchorCount: settledCount,
    });
    return;
  }

  flw.grow(1, {
    terraceLight,
    terraceMoisture,
    maxRewritesPerTick,
    physicsStepsPerGrow: flw.cells.size > 1400 ? 4 : 5,
  });
}

function loadSpecimenItem(item, { startFromSeed = false } = {}) {
  if (!item?.record?.genotypeHex) return;
  activeStageItem = item;
  const rec = item.record;
  if (followSpecimenObjective) {
    const targetCfg = rec.selectionConfig || loadedArchiveReferenceConfig;
    activeSelectionConfig = normalizeSelectionConfig(cloneSelectionConfig(targetCfg));
    specimenObjectiveDirty = false;
    configRevision++;
    const presetSel = document.getElementById('preset-select');
    if (presetSel) presetSel.value = 'specimen-own';
  }
  const normCtx = resolveLabSpringContext(rec.context);
  springKeys = new Set(normCtx.molecules.map((m) => m.chemical.getStructuralKey()));

  const exactEvalMode = CELL_CAPS[capIdx] === 0 && !item.isBaseline;
  const evalParams = resolveSpecimenEvalParams(rec);
  const effMaxVertices = CELL_CAPS[capIdx] === 0 ? evalParams.maxVertices : CELL_CAPS[capIdx];
  const effTargetAge = exactEvalMode ? evalParams.evalAge : matureAgeTarget;
  stageGrowProxy = null;
  stageEvalState = {
    exactEvalMode,
    evalParams,
    checkpointSet: resolveEvalCheckpointSet(evalParams, effTargetAge),
    targetAge: effTargetAge,
  };

  const capBtn = document.getElementById('btn-cap');
  if (capBtn) capBtn.textContent = formatCapLabel(CELL_CAPS[capIdx], rec);
  const matBtn = document.getElementById('btn-mature');
  if (matBtn) matBtn.textContent = `Mature (${effTargetAge})`;

  const geno = Genotype.fromHexString(rec.genotypeHex);
  if (flowerMesh) {
    flowerMesh.userData.tissueDisplay = null;
  }

  if (!startFromSeed && exactEvalMode) {
    // Bit-for-bit reproduction of cloud evaluation ontogeny (including exact checkpoint boundaries),
    // followed by identical deterministic 3D PhysicsXPBD settling used by extrinsic field operators.
    const evalFlw = reproduceEvaluatedFlower({
      genotype: geno,
      context: normCtx,
      ...evalParams,
      evalAge: effTargetAge,
      maxVertices: effMaxVertices,
    });
    if (evalParams.physicsStepsPerGrow <= 0) {
      evalFlw.physics = buildSettledExtrinsicPhysics(evalFlw, {
        settleSteps: 18,
        maxCascadeDrop: 0.28,
      });
    } else {
      evalFlw.physics.step(18);
    }
    flower = evalFlw;
    flower.lastGrowAt = 0;
    flower.physics.wake();
    autoGrow = false;
  } else if (startFromSeed && exactEvalMode && evalParams.physicsStepsPerGrow <= 0) {
    // Exact bit-for-bit animated replay of cloud graph-only ontogeny:
    // keep GraphTopologyPoseProxy for biological growth (so light/soil/depletion & GeneVM match cloud),
    // while driving a companion 3D PhysicsXPBD mesh purely for live WebGL rendering.
    const graphFlw = createGraphOnlyFlower({
      genotype: geno,
      context: normCtx,
      maxVertices: effMaxVertices,
    });
    stageGrowProxy = graphFlw.physics;
    const displayPhys = new PhysicsXPBD({
      ledgeRadius: stageGrowProxy.ledgeRadius,
      maxCascadeDrop: 0.28,
    });
    displayPhys.syncFromFlower(graphFlw.hypergraph, graphFlw.cells);
    displayPhys.step(10);
    displayPhys.snapshotPreviousPositions();
    graphFlw.physics = displayPhys;
    flower = graphFlw;
    autoGrow = true;
  } else {
    flower = new Flower({
      genotype: geno,
      context: normCtx,
      maxVertices: effMaxVertices,
      maxCascadeDrop: 0.28,
    });
    if (!startFromSeed) {
      advanceFlowerSubstepped(flower, effTargetAge, {
        terraceLight: evalParams.terraceLight,
        terraceMoisture: evalParams.terraceMoisture,
        maxRewritesPerTick: evalParams.maxRewritesPerTick,
        physicsStepsPerGrow: exactEvalMode ? evalParams.physicsStepsPerGrow : 2,
        substepAbove: evalParams.substepAbove,
        substepInterval: exactEvalMode ? evalParams.substepInterval : 6,
      });
      flower.physics.step(16);
      flower.lastGrowAt = 0;
      flower.physics.wake();
      autoGrow = false;
    } else {
      autoGrow = true;
    }
  }
  syncAutoBtn();
  renderRoundBreedingPanel();
  lastSignature = '';
  lastTelemetryRev = '';
  syncSpecimen(performance.now(), 0);
}

function loadSpecimenAt(index, { startFromSeed = false } = {}) {
  if (!catalog.length) return;
  activeIndex = ((index % catalog.length) + catalog.length) % catalog.length;
  document.getElementById('specimen-select').value = String(activeIndex);
  loadSpecimenItem(catalog[activeIndex], { startFromSeed });
}

function syncAutoBtn() {
  const btn = document.getElementById('btn-auto');
  btn.textContent = autoGrow ? 'Pause' : 'Auto';
  btn.classList.toggle('active', autoGrow);
}

// ---------------------------------------------------------------------------
// Mount Single Studio Canvas + OrbitControls + Main Loop
// ---------------------------------------------------------------------------
function mountThreeStage() {
  const wrap = document.getElementById('canvas-wrap');
  const canvas = document.getElementById('studio-canvas');

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 48);
  camera.position.set(2.35, 1.66, 2.45);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.48, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.8;
  controls.maxDistance = 22;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xfffaf0, 0xd8c3a3, 1.25));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.75);
  sun.position.set(3.5, 6, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xd9eff8, 0.5);
  rim.position.set(-3, 3, -3);
  scene.add(rim);

  rebuildPedestal();

  const resize = () => {
    const w = Math.max(64, wrap.clientWidth);
    const h = Math.max(64, wrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(wrap);

  let prev = performance.now();
  let growAccum = 0;
  let currentFlw = null;

  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.08, (now - prev) / 1000);
    prev = now;

    if (currentFlw !== flower) {
      currentFlw = flower;
      growAccum = 0;
    }

    if (autoGrow && flower && flower.cells.size < flower.hypergraph.maxVertices) {
      const interval = 2.2 / LAB_SPEEDS[speedIdx];
      growAccum += dt;
      if (growAccum >= interval) {
        growAccum = Math.min(growAccum - interval, interval);
        stepStageFlowerOnce(flower);
      }
    } else {
      growAccum = 0;
    }

    studioPlantTime.value += dt;
    controls.update();
    syncSpecimen(now, dt);
    renderer.render(scene, camera);
  };
  requestAnimationFrame(loop);
}

// UI Bindings
document.getElementById('specimen-select').addEventListener('change', (e) => {
  loadSpecimenAt(Number(e.target.value), { startFromSeed: false });
});
document.getElementById('btn-prev-spec').addEventListener('click', () => {
  loadSpecimenAt(activeIndex - 1, { startFromSeed: false });
});
document.getElementById('btn-next-spec').addEventListener('click', () => {
  loadSpecimenAt(activeIndex + 1, { startFromSeed: false });
});

document.getElementById('btn-grow-once').addEventListener('click', () => {
  if (!flower) return;
  autoGrow = false;
  syncAutoBtn();
  stepStageFlowerOnce(flower);
  syncSpecimen(performance.now(), 0);
});

document.getElementById('btn-auto').addEventListener('click', () => {
  autoGrow = !autoGrow;
  syncAutoBtn();
});

document.getElementById('btn-speed').addEventListener('click', (e) => {
  speedIdx = (speedIdx + 1) % LAB_SPEEDS.length;
  e.currentTarget.textContent = `${LAB_SPEEDS[speedIdx]}×`;
});

document.getElementById('btn-restart').addEventListener('click', () => {
  if (activeStageItem) loadSpecimenItem(activeStageItem, { startFromSeed: true });
  else loadSpecimenAt(activeIndex, { startFromSeed: true });
});

document.getElementById('btn-mature').addEventListener('click', () => {
  if (activeStageItem) loadSpecimenItem(activeStageItem, { startFromSeed: false });
  else loadSpecimenAt(activeIndex, { startFromSeed: false });
});

document.getElementById('btn-cap').addEventListener('click', (e) => {
  capIdx = (capIdx + 1) % CELL_CAPS.length;
  const nextCap = CELL_CAPS[capIdx];
  const rec = (activeStageItem || catalog[activeIndex])?.record;
  e.currentTarget.textContent = formatCapLabel(nextCap, rec);
  if (nextCap === 0) {
    // Reload exact archived evaluation trajectory
    if (activeStageItem) loadSpecimenItem(activeStageItem, { startFromSeed: false });
    else loadSpecimenAt(activeIndex, { startFromSeed: false });
    return;
  }
  if (flower) {
    flower.hypergraph.maxVertices = nextCap;
    lastTelemetryRev = '';
    updateStagePills();
    refreshSidebarTelemetry(true);
  }
});

document.getElementById('btn-color').addEventListener('click', (e) => {
  colorMode = (colorMode + 1) % COLOR_MODES.length;
  e.currentTarget.textContent = COLOR_MODES[colorMode];
  lastSignature = '';
});

document.getElementById('btn-wire').addEventListener('click', (e) => {
  showWire = !showWire;
  e.currentTarget.classList.toggle('active', showWire);
  if (wireMesh) wireMesh.visible = showWire;
});

document.getElementById('btn-theme').addEventListener('click', (e) => {
  isDark = !isDark;
  flowerMesh?.material?.userData?.setTimeOfDay?.('noon', isDark, [3.5, 6, 4]);
  bloomPoints?.material?.userData?.setTimeOfDay?.('noon', isDark);
  document.body.classList.toggle('dark', isDark);
  e.currentTarget.textContent = isDark ? 'Light' : 'Dark';
  rebuildPedestal();
  refreshSidebarTelemetry(true);
});

document.getElementById('tab-spring').addEventListener('click', (e) => {
  activeChemTab = 'spring';
  e.currentTarget.classList.add('active');
  document.getElementById('tab-cells').classList.remove('active');
  refreshSidebarTelemetry(true);
});
document.getElementById('tab-cells').addEventListener('click', (e) => {
  activeChemTab = 'cells';
  e.currentTarget.classList.add('active');
  document.getElementById('tab-spring').classList.remove('active');
  refreshSidebarTelemetry(true);
});

function rebuildSpecimenSelect() {
  const sel = document.getElementById('specimen-select');
  sel.innerHTML = '';
  const groups = new Map();
  catalog.forEach((item, idx) => {
    if (!groups.has(item.group)) {
      const og = document.createElement('optgroup');
      og.label = item.group;
      groups.set(item.group, og);
      sel.appendChild(og);
    }
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = item.optionLabel;
    groups.get(item.group).appendChild(opt);
  });
}

function ensureBreedWorkerPool() {
  if (breedWorkers) return breedWorkers;
  const count = Math.max(2, Math.min(4, navigator.hardwareConcurrency || 4));
  breedWorkers = Array.from(
    { length: count },
    () => new Worker(new URL('./beautyBreedWorker.js', import.meta.url), { type: 'module' }),
  );
  return breedWorkers;
}

async function breedVariantsFromCurrent() {
  if (breedingInFlight || !catalog[activeIndex]) return;
  const parentItem = catalog[activeIndex];
  const parentRec = parentItem.record;
  if (!parentRec?.genotypeHex) return;

  breedingInFlight = true;
  breedRound++;
  const btn = document.getElementById('btn-breed');
  btn.classList.add('active');
  btn.textContent = 'Breeding 0/8…';

  const pool = ensureBreedWorkerPool();
  const nonBaselinePeers = catalog.filter((c, i) => !c.isBaseline && i !== activeIndex && c.record?.genotypeHex);
  const cfgSnapshot = cloneSelectionConfig(activeSelectionConfig);
  const contextObj = toCanonicalContextObject(resolveLabSpringContext(parentRec.context));
  const seedBase = Date.now() ^ (breedRound * 0x9e3779b1);

  let completed = 0;
  const jobs = Array.from({ length: 8 }, (_, variantIndex) => {
    const peer = nonBaselinePeers.length
      ? nonBaselinePeers[(variantIndex * 3 + breedRound) % nonBaselinePeers.length].record.genotypeHex
      : null;
    return {
      jobId: `${breedRound}:${variantIndex}`,
      parentHex: parentRec.genotypeHex,
      mateHex: peer,
      context: contextObj,
      selectionConfig: cfgSnapshot,
      mutateChemistry: sharedEvoSettings.mutateChemistry,
      chemMutRate: sharedEvoSettings.mutateChemistry ? sharedEvoSettings.chemMutRate : 0,
      variantIndex,
      seed: seedBase,
    };
  });

  const results = await new Promise((resolve) => {
    const out = [];
    let nextIdx = 0;
    const assign = (worker) => {
      if (nextIdx >= jobs.length) return;
      const job = jobs[nextIdx++];
      worker.onmessage = (ev) => {
        out.push(ev.data);
        completed++;
        btn.textContent = `Breeding ${completed}/8…`;
        if (out.length === jobs.length) resolve(out);
        else assign(worker);
      };
      worker.postMessage(job);
    };
    for (const w of pool) assign(w);
  });

  results.sort((a, b) => b.score - a.score);
  const topChildren = results.slice(0, 4);
  const newItems = topChildren.map((r, rank) => {
    const d = r.mature.diagnostics || {};
    const rec = {
      id: `live_r${breedRound}_${rank + 1}`,
      generation: (parentRec.generation || 0) + 1,
      origin: r.origin,
      score: r.score,
      nicheLabel: r.mature.niche?.label || 'Live Bred Variant',
      genotypeHex: r.genotypeHex,
      context: r.context,
      diagnostics: d,
      ontogenyTrace: r.ontogenyTrace,
    };
    return {
      group: '★ Live Bred Offspring',
      optionLabel: `★ R${breedRound}.${rank + 1} [F=${r.score.toFixed(2)}] ${rec.nicheLabel.split(' · ')[0]} (${d.vertexCount}v · H=${d.maxHop} · ${d.gemClusterCount || 0} gem)`,
      title: `Live Bred #${rank + 1} (Round ${breedRound} · ${r.origin})`,
      subtitle: rec.nicheLabel,
      record: rec,
      isBaseline: false,
    };
  });

  catalog = [...newItems, ...catalog];
  rebuildSpecimenSelect();
  breedingInFlight = false;
  btn.classList.remove('active');
  btn.textContent = 'Breed 8';
  loadSpecimenAt(0, { startFromSeed: false });
}

document.getElementById('btn-breed').addEventListener('click', () => {
  breedVariantsFromCurrent();
});

// ---------------------------------------------------------------------------
// Heterogeneous Multi-Worker Continuous Evolution Engine
// ---------------------------------------------------------------------------
const WORKER_PRESETS = [
  ['active-ui', 'Active UI Config'],
  ['compositional-open-discovery', 'Compositional AST 🧬'],
  ['balanced-climax-masterpiece', 'Balanced Climax'],
  ['clean-regular-topology', 'Clean Mesh Topology'],
  ['coiled-bonsai-gem', 'Coiled Bonsai & Gem'],
  ['orchid-venation-ribbon', 'Veined Orchid'],
  ['fenestrated-apoptotic-crown', 'Apoptotic Crown'],
  ['randomized', 'Random Mix 🎲'],
];

const SHORT_CRITERION_NAMES = {
  'topology.degree6_regularity': 'Deg6',
  'topology.edge_valence_uniformity': 'Valence',
  'territories.gene_compartmentalization': 'Terr',
  'territories.biomechanic_counterpoise': 'Arch',
  'blades.dual_surface_anisotropy': 'Blades',
  'blades.helical_chirality': 'Helix',
  'architecture.multi_chamber_rhythm': 'Chamb',
  'architecture.spatulate_hierarchy': 'Organs',
  'patterning.gaussian_folding': 'Fold',
  'patterning.vascular_venation': 'Veins',
  'patterning.focal_gem_ocelli': 'Gems',
  'patterning.motif_symmetry': 'Sym',
  'patterning.multi_zone_chromatics': 'Chroma',
  'patterning.pollinator_salience': 'Pollen',
  'remodeling.apoptotic_and_t1_sculpting': 'Apopt',
  'ontogeny.multi_stage_metamorphosis': 'Meta',
  'ontogeny.climax_self_arrest': 'Arrest',
};

function summarizeWorkerCriteria(cfg) {
  if (cfg?.expressionProgram) {
    return cfg.expressionProgram.summary || summarizeExpressionProgram(cfg.expressionProgram);
  }
  const leaves = [];
  function walk(node, pathW) {
    if (!node || node.enabled === false || node.role === 'gate' || node.id === 'group_foundation_gate') return;
    if (!Array.isArray(node.children)) {
      const cid = node.criterion || node.id;
      const effW = pathW * (Number(node.weight) || 0);
      if (effW > 0 && SHORT_CRITERION_NAMES[cid]) {
        leaves.push([SHORT_CRITERION_NAMES[cid], effW]);
      }
      return;
    }
    const activeCh = node.children.filter((c) => c.enabled !== false && c.role !== 'gate' && (Number(c.weight) || 0) > 0);
    const wSum = activeCh.reduce((s, c) => s + (Number(c.weight) || 0), 0) || 1;
    for (const ch of activeCh) {
      walk(ch, pathW * ((Number(ch.weight) || 0) / wSum));
    }
  }
  walk(cfg?.criteriaTree, 1.0);
  leaves.sort((a, b) => b[1] - a[1]);
  return leaves.slice(0, 3).map(([name, w]) => `${name} ${Math.round(w * 100)}%`).join(' · ') || 'Custom criteria';
}

function randomizeWorkerCriteria(w) {
  const useAst = Boolean(activeSelectionConfig.expressionProgram || w.preset === 'compositional-open-discovery');
  w.preset = useAst ? 'compositional-open-discovery' : 'randomized';
  const base = useAst ? buildPresetSelectionConfig('compositional-open-discovery') : activeSelectionConfig;
  w.customConfig = randomizeSelectionConfig(base, Math.floor(Math.random() * 0x7fffffff));
}

function resolveWorkerSelectionConfig(w) {
  if (w.preset === 'active-ui') return cloneSelectionConfig(activeSelectionConfig);
  if (w.preset === 'compositional-open-discovery') {
    if (!w.customConfig?.expressionProgram) {
      w.customConfig = randomizeSelectionConfig(
        buildPresetSelectionConfig('compositional-open-discovery'),
        Math.floor(Math.random() * 0x7fffffff),
      );
    }
    return cloneSelectionConfig(w.customConfig);
  }
  if (w.preset === 'randomized') {
    if (!w.customConfig) {
      w.customConfig = randomizeSelectionConfig(activeSelectionConfig, Math.floor(Math.random() * 0x7fffffff));
    }
    return cloneSelectionConfig(w.customConfig);
  }
  return buildPresetSelectionConfig(w.preset);
}

function pickEliteRecordForWorker() {
  const pool = catalog.filter((c) => !c.isBaseline && c.record?.genotypeHex);
  const currentItem = catalog[activeIndex];
  if (sharedEvoSettings.parentSource === 'current' && currentItem?.record?.genotypeHex) {
    return {
      parentHex: currentItem.record.genotypeHex,
      mateHex: pool.length ? pool[Math.floor(Math.random() * pool.length)].record.genotypeHex : null,
      context: toCanonicalContextObject(resolveLabSpringContext(currentItem.record.context)),
    };
  }
  if (!pool.length) {
    return {
      parentHex: null,
      mateHex: null,
      context: toCanonicalContextObject(
        resolveLabSpringContext(BABYLON_AQUEDUCT_PRESETS[Math.floor(Math.random() * BABYLON_AQUEDUCT_PRESETS.length)]),
      ),
    };
  }
  const pickOne = () => {
    const a = pool[Math.floor(Math.random() * pool.length)];
    const b = pool[Math.floor(Math.random() * pool.length)];
    const c = pool[Math.floor(Math.random() * pool.length)];
    const sa = a.record.score || 0;
    const sb = b.record.score || 0;
    const sc = c.record.score || 0;
    return sa >= sb && sa >= sc ? a : sb >= sc ? b : c;
  };
  const pA = pickOne();
  let pB = pickOne();
  if (pB === pA && pool.length > 1) pB = pool[Math.floor(Math.random() * pool.length)];
  return {
    parentHex: pA.record.genotypeHex,
    mateHex: pB.record.genotypeHex,
    context: toCanonicalContextObject(resolveLabSpringContext(pA.record.context)),
  };
}

function updateEvolutionHeaderUi() {
  const activeCnt = workerConfigs.filter((w) => w.enabled).length;
  const stageBtn = document.getElementById('btn-evolve-stage');
  const panelBtn = document.getElementById('btn-evolve-toggle');
  const statusEl = document.getElementById('evo-status');
  const stageLabel = evolutionRunning ? 'Stop Local' : 'Start Local';
  if (stageBtn) {
    stageBtn.textContent = stageLabel;
    stageBtn.classList.toggle('running', evolutionRunning);
  }
  if (panelBtn) {
    panelBtn.textContent = stageLabel;
    panelBtn.classList.toggle('running', evolutionRunning);
    panelBtn.classList.toggle('primary', !evolutionRunning);
  }
  if (statusEl) {
    statusEl.textContent = evolutionRunning
      ? `Running locally · ${activeCnt}W · ${evoTotalEvals} evals · ${evoTotalUpgrades} upgrades · best F=${evoBestScore.toFixed(3)}`
      : `Idle in browser (${activeCnt} local workers) · Cloud 12-core run active above`;
  }
}

function renderOptionsHtml(pairs, selectedVal) {
  return pairs.map(([val, lbl]) => (
    `<option value="${val}" ${String(val) === String(selectedVal) ? 'selected' : ''}>${lbl}</option>`
  )).join('');
}

function renderWorkerListUi() {
  const listEl = document.getElementById('worker-list');
  if (!listEl) return;
  listEl.innerHTML = workerConfigs.map((w, idx) => {
    const summary = summarizeWorkerCriteria(resolveWorkerSelectionConfig(w));
    return `
      <div class="worker-card ${w.busy ? 'busy' : ''}" data-wid="${w.id}">
        <div class="worker-head">
          <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
            <input type="checkbox" data-w-field="enabled" data-wid="${w.id}" ${w.enabled ? 'checked' : ''} />
            <span>W${idx + 1}${w.busy ? ' ●' : ''}</span>
          </label>
          <span class="worker-stat" data-w-stat="${w.id}">${w.evals} ev · ${w.upgrades} up · best ${w.bestScore.toFixed(2)}${w.lastMs ? ` · ${(w.lastMs / 1000).toFixed(1)}s` : ''}</span>
          <div style="display:flex; gap:4px;">
            <button class="btn" type="button" data-w-inspect="${w.id}" style="padding:1px 6px; font-size:10px;" title="Load W${idx + 1}'s criteria into the editor above">View</button>
            <button class="btn" type="button" data-w-rand="${w.id}" style="padding:1px 6px; font-size:10.5px;" title="Randomize W${idx + 1}'s nested criteria">🎲</button>
          </div>
        </div>
        <div class="worker-crit-row">
          <select class="worker-sel" data-w-field="preset" data-wid="${w.id}" title="Selection criteria for W${idx + 1}">${renderOptionsHtml(WORKER_PRESETS, w.preset)}</select>
          <span class="worker-crit-summary" title="${summary}">${summary}</span>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-w-field]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const wid = Number(e.currentTarget.getAttribute('data-wid'));
      const field = e.currentTarget.getAttribute('data-w-field');
      const w = workerConfigs.find((x) => x.id === wid);
      if (!w) return;
      if (field === 'enabled') {
        w.enabled = e.currentTarget.checked;
        if (evolutionRunning && w.enabled && !w.busy) dispatchEvolutionJob(w);
      } else if (field === 'preset') {
        w.preset = e.currentTarget.value;
        w.customConfig = w.preset === 'randomized'
          ? randomizeSelectionConfig(activeSelectionConfig, Math.floor(Math.random() * 0x7fffffff))
          : null;
        renderWorkerListUi();
      }
      updateEvolutionHeaderUi();
    });
  });

  listEl.querySelectorAll('[data-w-rand]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const wid = Number(e.currentTarget.getAttribute('data-w-rand'));
      const w = workerConfigs.find((x) => x.id === wid);
      if (!w) return;
      randomizeWorkerCriteria(w);
      renderWorkerListUi();
      updateEvolutionHeaderUi();
    });
  });

  listEl.querySelectorAll('[data-w-inspect]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const wid = Number(e.currentTarget.getAttribute('data-w-inspect'));
      const w = workerConfigs.find((x) => x.id === wid);
      if (!w) return;
      activeSelectionConfig = resolveWorkerSelectionConfig(w);
      const presetSel = document.getElementById('preset-select');
      if (presetSel) presetSel.value = activeSelectionConfig.id || 'randomized';
      configRevision++;
      syncJsonEditorText();
      refreshSidebarTelemetry(true);
    });
  });
}

function updateWorkerStatDom(w) {
  const stat = document.querySelector(`[data-w-stat="${w.id}"]`);
  if (stat) {
    stat.textContent = `${w.evals} ev · ${w.upgrades} up · best ${w.bestScore.toFixed(2)}${w.lastMs ? ` · ${(w.lastMs / 1000).toFixed(1)}s` : ''}`;
  }
  const card = document.querySelector(`.worker-card[data-wid="${w.id}"]`);
  if (card) card.classList.toggle('busy', w.busy);
}

function syncLiveEvolvedIntoCatalog(newestItem = null, isNewGlobalBest = false) {
  const currentItem = catalog[activeIndex];
  const baseCatalog = catalog.filter((c) => c.group !== '⚡ Live Evolved Elites');
  const liveItems = [...liveEvolvedByNiche.values()]
    .sort((a, b) => (b.record.score || 0) - (a.record.score || 0))
    .slice(0, 24);
  catalog = [...liveItems, ...baseCatalog];
  rebuildSpecimenSelect();

  if (autoFocusBest && isNewGlobalBest && newestItem) {
    const targetIdx = catalog.indexOf(newestItem);
    if (targetIdx >= 0) {
      loadSpecimenAt(targetIdx, { startFromSeed: false });
      return;
    }
  }

  const preservedIdx = currentItem ? catalog.indexOf(currentItem) : 0;
  activeIndex = preservedIdx >= 0 ? preservedIdx : 0;
  document.getElementById('specimen-select').value = String(activeIndex);
}

function getOrCreateEvolveWorker(w) {
  let handle = evolveWorkerHandles.get(w.id);
  if (handle) return handle;
  handle = new Worker(new URL('./beautyBreedWorker.js', import.meta.url), { type: 'module' });
  handle.onmessage = (ev) => handleEvolutionWorkerMessage(w, ev.data);
  evolveWorkerHandles.set(w.id, handle);
  return handle;
}

function handleEvolutionWorkerMessage(w, msg) {
  w.busy = false;
  w.evals++;
  w.lastMs = msg.durationMs || 0;
  evoTotalEvals++;

  if (!msg.earlyRejected && msg.mature) {
    const score = Number(msg.score || 0);
    if (score > w.bestScore) w.bestScore = score;
    const nicheKey = msg.mature.niche?.key || '0-0-0';
    const prevLive = liveEvolvedByNiche.get(nicheKey);
    const isUpgrade = !prevLive || score > (prevLive.record.score || 0);

    if (isUpgrade && score >= 0.15) {
      w.upgrades++;
      evoTotalUpgrades++;
      const isNewGlobalBest = score > evoBestScore;
      if (isNewGlobalBest) evoBestScore = score;

      const wNum = workerConfigs.indexOf(w) + 1;
      const d = msg.mature.diagnostics || {};
      const rec = {
        id: `live_w${wNum}_${nicheKey}_${evoTotalEvals}`,
        generation: evoTotalEvals,
        origin: `W${wNum}:${msg.origin}`,
        score,
        nicheKey,
        nicheLabel: msg.mature.niche?.label || 'Live Evolved',
        genotypeHex: msg.genotypeHex,
        context: msg.context,
        diagnostics: d,
        ontogenyTrace: msg.ontogenyTrace,
      };
      const item = {
        group: '⚡ Live Evolved Elites',
        optionLabel: `⚡ W${wNum} [F=${score.toFixed(2)}] ${rec.nicheLabel.split(' · ')[0]} (${d.vertexCount}v · H=${d.maxHop} · ${d.lobeCount} org)`,
        title: `Live Evolved (W${wNum} · ${msg.origin} · Age ${msg.climaxAge})`,
        subtitle: rec.nicheLabel,
        record: rec,
        isBaseline: false,
      };
      liveEvolvedByNiche.set(nicheKey, item);
      syncLiveEvolvedIntoCatalog(item, isNewGlobalBest);
    }
  }

  updateWorkerStatDom(w);
  updateEvolutionHeaderUi();

  if (evolutionRunning && w.enabled && workerConfigs.includes(w)) {
    dispatchEvolutionJob(w);
  }
}

function dispatchEvolutionJob(w) {
  if (!evolutionRunning || !w.enabled || w.busy) return;
  const handle = getOrCreateEvolveWorker(w);
  const parents = pickEliteRecordForWorker();
  const selCfg = resolveWorkerSelectionConfig(w);
  w.busy = true;
  updateWorkerStatDom(w);

  handle.postMessage({
    mode: 'evolve',
    jobId: evoJobSeq++,
    workerIndex: w.id,
    parentHex: parents.parentHex,
    mateHex: parents.mateHex,
    context: parents.context,
    selectionConfig: selCfg,
    parentSource: sharedEvoSettings.parentSource,
    stride: sharedEvoSettings.stride,
    traitLock: sharedEvoSettings.traitLock,
    climaxAge: sharedEvoSettings.climaxAge,
    mutateChemistry: sharedEvoSettings.mutateChemistry,
    chemMutRate: sharedEvoSettings.mutateChemistry ? sharedEvoSettings.chemMutRate : 0,
    earlyReject: true,
    seed: Date.now() ^ (w.id * 2654435761) ^ (evoJobSeq * 1013904223),
  });
}

function setEvolutionRunning(nextRunning) {
  evolutionRunning = Boolean(nextRunning);
  if (evolutionRunning) {
    for (const w of workerConfigs) {
      if (w.enabled && !w.busy) dispatchEvolutionJob(w);
    }
  } else {
    for (const [wid, handle] of evolveWorkerHandles.entries()) {
      handle.terminate();
      evolveWorkerHandles.delete(wid);
    }
    for (const w of workerConfigs) {
      w.busy = false;
      updateWorkerStatDom(w);
    }
  }
  updateEvolutionHeaderUi();
}

document.getElementById('btn-evolve-stage').addEventListener('click', () => {
  setEvolutionRunning(!evolutionRunning);
});
document.getElementById('btn-evolve-toggle').addEventListener('click', () => {
  setEvolutionRunning(!evolutionRunning);
});

document.getElementById('btn-rand-workers').addEventListener('click', () => {
  for (const w of workerConfigs) randomizeWorkerCriteria(w);
  renderWorkerListUi();
  updateEvolutionHeaderUi();
});

document.getElementById('btn-worker-add').addEventListener('click', () => {
  if (workerConfigs.length >= 8) return;
  const w = makeWorkerSpec();
  randomizeWorkerCriteria(w);
  workerConfigs.push(w);
  renderWorkerListUi();
  updateEvolutionHeaderUi();
  if (evolutionRunning && w.enabled) dispatchEvolutionJob(w);
});

document.getElementById('evo-shared-source').addEventListener('change', (e) => {
  sharedEvoSettings.parentSource = e.currentTarget.value;
});
document.getElementById('evo-shared-stride').addEventListener('change', (e) => {
  sharedEvoSettings.stride = e.currentTarget.value;
});
document.getElementById('evo-shared-lock').addEventListener('change', (e) => {
  sharedEvoSettings.traitLock = e.currentTarget.value;
});
document.getElementById('evo-shared-age').addEventListener('change', (e) => {
  sharedEvoSettings.climaxAge = Number(e.currentTarget.value);
});
document.getElementById('evo-shared-chem').addEventListener('change', (e) => {
  sharedEvoSettings.chemMutRate = Number(e.currentTarget.value);
  sharedEvoSettings.mutateChemistry = sharedEvoSettings.chemMutRate > 0;
  const chk = document.getElementById('chk-mutate-chem');
  if (chk) chk.checked = sharedEvoSettings.mutateChemistry;
});

document.getElementById('chk-mutate-chem').addEventListener('change', (e) => {
  sharedEvoSettings.mutateChemistry = e.currentTarget.checked;
  const sel = document.getElementById('evo-shared-chem');
  if (sel) {
    sel.disabled = !sharedEvoSettings.mutateChemistry;
    if (sharedEvoSettings.mutateChemistry && sharedEvoSettings.chemMutRate <= 0) {
      sharedEvoSettings.chemMutRate = 0.25;
      sel.value = '0.25';
    }
  }
});

function populateSpringChoiceSelect() {
  const sel = document.getElementById('spring-choice');
  if (!sel) return;
  const opts = [
    `<option value="specimen">Spring: Specimen's Own Evolved Mixture</option>`,
    ...BABYLON_AQUEDUCT_PRESETS.map((p, idx) => `<option value="preset:${idx}">Spring: ${p.title} (Preset ${idx + 1})</option>`),
    `<option value="custom">Spring: Custom / Mutated Mixture</option>`,
  ];
  sel.innerHTML = opts.join('');
  sel.value = labSpringMode;
}

document.getElementById('spring-choice').addEventListener('change', (e) => {
  labSpringMode = e.currentTarget.value;
  if (labSpringMode === 'custom' && !customSpringContext) {
    customSpringContext = toCanonicalContextObject(
      flower?.context || catalog[activeIndex]?.record?.context || BABYLON_AQUEDUCT_PRESETS[0],
    );
  }
  loadSpecimenAt(activeIndex, { startFromSeed: false });
});

document.getElementById('btn-mutate-spring').addEventListener('click', () => {
  const base = resolveLabSpringContext(flower?.context || catalog[activeIndex]?.record?.context);
  const mutated = mutateContextChemistry(base, Math.floor(Math.random() * 0x7fffffff), 0.24);
  customSpringContext = toCanonicalContextObject(mutated);
  labSpringMode = 'custom';
  const sel = document.getElementById('spring-choice');
  if (sel) sel.value = 'custom';
  loadSpecimenAt(activeIndex, { startFromSeed: false });
});

document.getElementById('btn-rand-active-criteria').addEventListener('click', () => {
  followSpecimenObjective = false;
  specimenObjectiveDirty = true;
  const base = activeSelectionConfig.expressionProgram
    ? activeSelectionConfig
    : buildPresetSelectionConfig('compositional-open-discovery');
  activeSelectionConfig = randomizeSelectionConfig(base, Math.floor(Math.random() * 0x7fffffff));
  const presetSel = document.getElementById('preset-select');
  if (presetSel) {
    presetSel.value = activeSelectionConfig.expressionProgram ? 'compositional-open-discovery' : 'randomized';
  }
  configRevision++;
  syncJsonEditorText();
  refreshSidebarTelemetry(true);
  renderWorkerListUi();
});

document.getElementById('btn-worker-del').addEventListener('click', () => {
  if (workerConfigs.length <= 1) return;
  const removed = workerConfigs.pop();
  const handle = evolveWorkerHandles.get(removed.id);
  if (handle) {
    handle.terminate();
    evolveWorkerHandles.delete(removed.id);
  }
  renderWorkerListUi();
  updateEvolutionHeaderUi();
});

document.getElementById('chk-autofocus-best').addEventListener('change', (e) => {
  autoFocusBest = e.currentTarget.checked;
});

document.getElementById('btn-export-live').addEventListener('click', () => {
  const elites = [...liveEvolvedByNiche.values()]
    .map((x) => x.record)
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  const payload = {
    exportedAt: new Date().toISOString(),
    selectionConfig: activeSelectionConfig,
    sharedEvoSettings: { ...sharedEvoSettings },
    workerConfigs: workerConfigs.map(({ busy, ...rest }) => rest),
    stats: { evoTotalEvals, evoTotalUpgrades, evoBestScore },
    liveElites: elites,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `edenica-live-evolution-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById('btn-compose-ast')?.addEventListener('click', () => {
  if (!activeSelectionConfig.expressionProgram) {
    const tpl = CURATED_COMPOSITIONAL_TEMPLATES['luminous-convex-ridges'];
    const nextCfg = buildPresetSelectionConfig('compositional-open-discovery');
    nextCfg.title = tpl.title;
    nextCfg.expressionProgram = tpl.build();
    activeSelectionConfig = nextCfg;
  } else {
    activeSelectionConfig = cloneSelectionConfig(activeSelectionConfig);
  }
  followSpecimenObjective = false;
  specimenObjectiveDirty = true;
  if (expandedAstClauses.size === 0) expandedAstClauses.add(0);
  else expandedAstClauses.clear();
  const presetSel = document.getElementById('preset-select');
  if (presetSel) presetSel.value = 'custom-composed';
  configRevision++;
  syncJsonEditorText();
  renderRoundBreedingPanel();
  refreshSidebarTelemetry(true);
});

document.getElementById('preset-select').addEventListener('change', (e) => {
  const val = e.target.value;
  if (val === 'specimen-own') {
    followSpecimenObjective = true;
    specimenObjectiveDirty = false;
    const rec = catalog[activeIndex]?.record;
    activeSelectionConfig = normalizeSelectionConfig(
      cloneSelectionConfig(rec?.selectionConfig || loadedArchiveReferenceConfig),
    );
  } else if (val === 'custom-composed') {
    followSpecimenObjective = false;
    specimenObjectiveDirty = true;
    if (!activeSelectionConfig.expressionProgram) {
      const tpl = CURATED_COMPOSITIONAL_TEMPLATES['luminous-convex-ridges'];
      activeSelectionConfig = buildPresetSelectionConfig('compositional-open-discovery');
      activeSelectionConfig.title = tpl.title;
      activeSelectionConfig.expressionProgram = tpl.build();
    }
    expandedAstClauses.add(0);
  } else if (val.startsWith('tpl:')) {
    followSpecimenObjective = false;
    specimenObjectiveDirty = true;
    const tplKey = val.slice(4);
    const tpl = CURATED_COMPOSITIONAL_TEMPLATES[tplKey] || CURATED_COMPOSITIONAL_TEMPLATES['luminous-convex-ridges'];
    activeSelectionConfig = buildPresetSelectionConfig('compositional-open-discovery');
    activeSelectionConfig.title = tpl.title;
    activeSelectionConfig.expressionProgram = tpl.build();
    expandedAstClauses.clear();
    expandedAstClauses.add(0);
  } else {
    followSpecimenObjective = false;
    specimenObjectiveDirty = true;
    activeSelectionConfig = val === 'randomized'
      ? randomizeSelectionConfig(buildPresetSelectionConfig('balanced-climax-masterpiece'), Math.floor(Math.random() * 0x7fffffff))
      : buildPresetSelectionConfig(val);
  }
  const cps = activeSelectionConfig.ontogeny?.checkpoints;
  if (Array.isArray(cps) && cps.length && CELL_CAPS[capIdx] !== 0) {
    matureAgeTarget = cps[cps.length - 1];
    document.getElementById('btn-mature').textContent = `Mature (${matureAgeTarget})`;
  }
  configRevision++;
  syncJsonEditorText();
  refreshSidebarTelemetry(true);
  renderRoundBreedingPanel();
  renderWorkerListUi();
});

document.getElementById('btn-toggle-json').addEventListener('click', (e) => {
  const drawer = document.getElementById('json-drawer');
  const open = drawer.classList.toggle('open');
  e.currentTarget.classList.toggle('active', open);
  if (open) syncJsonEditorText();
});

document.getElementById('btn-apply-config').addEventListener('click', () => {
  const statusEl = document.getElementById('json-status');
  try {
    const parsed = JSON.parse(document.getElementById('json-config-text').value);
    activeSelectionConfig = normalizeSelectionConfig(parsed);
    const cps = activeSelectionConfig.ontogeny?.checkpoints;
    if (Array.isArray(cps) && cps.length) {
      matureAgeTarget = cps[cps.length - 1];
      document.getElementById('btn-mature').textContent = `Mature (${matureAgeTarget})`;
    }
    configRevision++;
    statusEl.textContent = `Applied "${activeSelectionConfig.title || activeSelectionConfig.id}"`;
    refreshSidebarTelemetry(true);
  } catch (err) {
    statusEl.textContent = `Invalid JSON: ${err.message}`;
  }
});

document.getElementById('btn-copy-config').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  await navigator.clipboard.writeText(JSON.stringify(activeSelectionConfig, null, 2));
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = 'Copy'; }, 1000);
});

document.getElementById('btn-copy-dna').addEventListener('click', async (e) => {
  const rec = catalog[activeIndex]?.record;
  if (!rec?.genotypeHex) return;
  const btn = e.currentTarget;
  await navigator.clipboard.writeText(rec.genotypeHex);
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = 'Copy hg01'; }, 1100);
});

document.getElementById('btn-copy-chem').addEventListener('click', async (e) => {
  if (!flower) return;
  const btn = e.currentTarget;
  await navigator.clipboard.writeText(serializeCanonicalContext(flower.context));
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = 'Copy hg-chem-1'; }, 1100);
});

const ROUND_PICKS_KEY = 'edenica.roundSelectedParents.v1';
let loadedRoundMeta = null;
let selectedRoundParents = [];
try {
  const saved = JSON.parse(localStorage.getItem(ROUND_PICKS_KEY) || '[]');
  if (Array.isArray(saved)) selectedRoundParents = saved;
} catch {}

function saveSelectedRoundParents() {
  try {
    localStorage.setItem(ROUND_PICKS_KEY, JSON.stringify(selectedRoundParents));
  } catch {}
}

function buildNextRoundCliCommand() {
  const n = selectedRoundParents.length;
  if (n === 0) {
    return 'node scripts/evolve-round.mjs --workers 12 --open-ended --batch 6 --age 1000 --out public/evolution/beauty-archive.json';
  }
  const perParent = Math.max(1, Math.floor(12 / n));
  return `node scripts/evolve-round.mjs --parents ~/Downloads/selected-parents.json --children-per-parent ${perParent} --workers ${n * perParent} --open-ended --batch 6 --age 1000 --out public/evolution/beauty-archive.json`;
}

function renderRoundBreedingPanel() {
  const item = activeStageItem || catalog[activeIndex];
  const rec = item?.record;
  const pickBtn = document.getElementById('btn-pick-parent');
  const treeBtn = document.getElementById('btn-load-worker-tree');
  const roundSub = document.getElementById('round-sub');
  const chipsEl = document.getElementById('pick-chips');
  const recId = rec?.id || (item ? `spec_${activeIndex}` : '');
  const isPicked = Boolean(recId && selectedRoundParents.some((p) => p.id === recId));

  if (pickBtn) {
    pickBtn.textContent = isPicked ? '★ Picked' : '☆ Pick Parent';
    pickBtn.classList.toggle('picked', isPicked);
  }
  if (treeBtn) {
    treeBtn.style.display = (rec?.selectionConfig && (!followSpecimenObjective || specimenObjectiveDirty)) ? '' : 'none';
  }
  const gridEl = document.getElementById('cloud-worker-grid');
  if (gridEl) {
    const champs = loadedRoundMeta?.workerChampions || [];
    if (champs.length) {
      gridEl.innerHTML = champs.map((w) => {
        const isCurrent = rec?.id === w.id || (rec?.workerId != null && rec.workerId === w.workerId);
        const pendingKill = pendingCloudKills.get(w.workerId);
        const pickedMark = selectedRoundParents.some((p) => p.id === w.id) ? '★ ' : '';
        const fScore = Number(w.localScore ?? w.score ?? 0).toFixed(2);
        const strat = w.selectionStrategy || w.selectionConfig?.expressionProgram?.strategy || w.role || 'worker';
        const roleTag = (w.role && w.role !== 'random-lineage' && w.role !== strat) ? ` (${w.role})` : '';
        const summary = (w.criteriaProfile || strat).replace(/^[^[]+\[/, '[');
        return `
          <button type="button" class="cloud-w-item ${isCurrent ? 'active' : ''}" data-cloud-wid="${w.workerId}" title="${escapeHtml(`${w.role || ''} · ${w.criteriaProfile || strat}`)}">
            <div class="cloud-w-top">
              <span>${pickedMark}W${w.workerId} · g${w.generation ?? 0}</span>
              <span>${pendingKill ? '⏳ Replacing…' : `F=${fScore}`}</span>
            </div>
            <div class="cloud-w-ast">${pendingKill ? escapeHtml(`☠ → ${pendingKill.descLabel}`) : `${escapeHtml(`${strat}${roleTag}`)} ${escapeHtml(summary)}`}</div>
          </button>
        `;
      }).join('');
    } else {
      gridEl.innerHTML = '';
    }
  }
  const n = selectedRoundParents.length;
  const perParent = n > 0 ? Math.max(1, Math.floor(12 / n)) : 4;
  if (roundSub) {
    const modeLabel = ['mixed', 'compositional'].includes(loadedRoundMeta?.criteriaMode)
      ? 'co-evolving organisms + compositional ASTs'
      : 'nested criteria';
    roundSub.textContent = n > 0
      ? `${n} parent${n > 1 ? 's' : ''} picked → ${n * perParent} child workers (×${perParent} each, ${modeLabel}).`
      : `Click W1–W12 to inspect its AST & phenotype; pick winners (e.g. 3) to co-evolve next round.`;
  }
  if (chipsEl) {
    chipsEl.innerHTML = n > 0
      ? selectedRoundParents.map((p) => `<span class="pick-chip" data-jump-id="${p.id}">★ ${p.shortName || p.id}<button type="button" data-remove-id="${p.id}">×</button></span>`).join('')
      : '<span class="panel-sub">No parents picked yet.</span>';
  }
  const killModeSel = document.getElementById('kill-replace-mode');
  if (killModeSel) {
    const prevVal = killModeSel.value || 'descendant:auto';
    const champs = loadedRoundMeta?.workerChampions || [];
    const workerOpts = champs
      .filter((w) => w.workerId !== rec?.workerId)
      .map((w) => `<option value="descendant:W${w.workerId}">☠ Kill → Descendant of W${w.workerId} (F=${Number(w.localScore ?? w.score ?? 0).toFixed(2)})</option>`)
      .join('');
    killModeSel.innerHTML = `
      <option value="descendant:auto">☠ Kill → Descendant of Surviving Worker</option>
      <option value="descendant:picked">☠ Kill → Descendant of Picked Parent ★ (${selectedRoundParents.length})</option>
      <option value="new">☠ Kill → Fresh Random Wild Genotype</option>
      ${workerOpts ? `<optgroup label="Specific Worker Parent">${workerOpts}</optgroup>` : ''}
    `;
    if ([...killModeSel.options].some((o) => o.value === prevVal)) {
      killModeSel.value = prevVal;
    }
  }
  const killPanelBtn = document.getElementById('btn-kill-worker-panel');
  const activePendingKill = rec?.workerId != null ? pendingCloudKills.get(rec.workerId) : null;
  if (killPanelBtn) {
    killPanelBtn.textContent = activePendingKill
      ? `⏳ Replacing W${rec.workerId}…`
      : (rec?.workerId ? `☠ Kill W${rec.workerId}` : '☠ Kill Active');
  }
  const killStageBtn = document.getElementById('btn-kill-specimen');
  if (killStageBtn && !killInFlight) {
    killStageBtn.textContent = activePendingKill ? `⏳ W${rec.workerId}…` : '☠ Kill';
  }
}

let killInFlight = false;
const pendingCloudKills = new Map(); // workerId -> { prevHex, prevId, descLabel, startedAt }
let pendingKillPollTimer = null;

function ensurePendingKillPolling() {
  if (pendingKillPollTimer || pendingCloudKills.size === 0) return;
  pendingKillPollTimer = setInterval(() => {
    const now = Date.now();
    for (const [wid, info] of pendingCloudKills.entries()) {
      if (now - info.startedAt > 180000) pendingCloudKills.delete(wid);
    }
    if (pendingCloudKills.size === 0) {
      clearInterval(pendingKillPollTimer);
      pendingKillPollTimer = null;
      renderRoundBreedingPanel();
      return;
    }
    pollCloudArchive({ forceReloadActive: false });
  }, 5000);
}

async function killAndReplaceActiveSpecimen() {
  if (killInFlight) return;
  const item = activeStageItem || catalog[activeIndex];
  const rec = item?.record;
  if (!rec) return;

  const modeVal = document.getElementById('kill-replace-mode')?.value || 'descendant:auto';
  const stageBtn = document.getElementById('btn-kill-specimen');
  const panelBtn = document.getElementById('btn-kill-worker-panel');
  const syncEl = document.getElementById('cloud-sync-status');

  // Cloud worker kill -> dispatch live control command to remote evolve-round.mjs via Vite dev middleware
  if (rec.workerId != null) {
    killInFlight = true;
    if (stageBtn) stageBtn.textContent = `☠ Killing W${rec.workerId}…`;
    if (panelBtn) panelBtn.textContent = `☠ Killing W${rec.workerId}…`;

    const body = {
      action: 'kill_worker',
      workerId: rec.workerId,
      replacement: modeVal === 'new' ? 'new' : 'descendant',
    };
    let descLabel = 'fresh wild genotype';
    if (modeVal === 'descendant:picked') {
      const picked = selectedRoundParents.find((p) => p.id !== rec.id) || selectedRoundParents[0];
      if (picked?.genotypeHex) {
        body.sourceId = picked.id;
        body.sourceGeneration = picked.generation ?? 0;
        body.sourceGenotypeHex = picked.genotypeHex;
        body.sourceContext = picked.context || null;
        body.sourceSelectionConfig = picked.selectionConfig || null;
        descLabel = `descendant of ★ ${picked.shortName || picked.id}`;
      } else {
        descLabel = 'descendant of surviving worker';
      }
    } else if (modeVal.startsWith('descendant:W')) {
      body.sourceWorkerId = Number(modeVal.slice(12));
      descLabel = `descendant of W${body.sourceWorkerId}`;
    } else if (modeVal === 'descendant:auto') {
      descLabel = 'descendant of surviving worker';
    }

    try {
      const res = await fetch('/__cloud-evo-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      pendingCloudKills.set(rec.workerId, {
        prevHex: rec.genotypeHex,
        prevId: rec.id,
        descLabel,
        startedAt: Date.now(),
      });
      if (syncEl) {
        syncEl.textContent = `☠ Queued kill W${rec.workerId} → ${descLabel} (~20–40s for cloud eval & sync…)`;
      }
      // Remove killed specimen from picked parents if present
      selectedRoundParents = selectedRoundParents.filter((p) => p.id !== rec.id);
      saveSelectedRoundParents();
      ensurePendingKillPolling();
    } catch (err) {
      if (syncEl) syncEl.textContent = `☠ Kill failed: ${err.message}`;
    } finally {
      killInFlight = false;
      renderRoundBreedingPanel();
    }
    return;
  }

  // Local / non-cloud specimen kill -> replace immediately in Studio catalog
  const rng = new DeterministicRng(`local-kill:${Date.now()}:${activeIndex}`);
  let nextGeno;
  let nextCtx;
  let originTag;

  if (modeVal === 'new') {
    const baseCtx = BABYLON_AQUEDUCT_PRESETS[rng.int(0, BABYLON_AQUEDUCT_PRESETS.length - 1)];
    nextCtx = sharedEvoSettings.mutateChemistry
      ? mutateContextChemistry(normalizeContext(baseCtx), rng.int(1, 0x7fffffff), 0.28)
      : normalizeContext(baseCtx);
    nextGeno = forageWildGenotype(rng.int(1, 0x7fffffff), nextCtx);
    originTag = 'killed->new-seed';
  } else {
    let sourceRec = null;
    if (modeVal === 'descendant:picked' && selectedRoundParents.length) {
      sourceRec = selectedRoundParents.find((p) => p.id !== rec.id) || selectedRoundParents[0];
    } else if (modeVal.startsWith('descendant:W')) {
      const sw = Number(modeVal.slice(12));
      sourceRec = catalog.find((c) => c.record?.workerId === sw)?.record || null;
    }
    if (!sourceRec) {
      const others = catalog.filter((c, i) => i !== activeIndex && !c.isBaseline && c.record?.genotypeHex);
      sourceRec = others.length ? others[rng.int(0, others.length - 1)].record : rec;
    }
    nextGeno = Genotype.fromHexString(sourceRec.genotypeHex).mutate({
      stride: 'explore',
      allowStructuralDrift: true,
      rng,
    });
    const baseCtx = normalizeContext(sourceRec.context || BABYLON_AQUEDUCT_PRESETS[0]);
    nextCtx = sharedEvoSettings.mutateChemistry
      ? mutateContextChemistry(baseCtx, rng.int(1, 0x7fffffff), 0.20)
      : baseCtx;
    originTag = `killed->desc(${sourceRec.id || 'existing'})`;
  }

  const replacedRec = {
    ...rec,
    id: `replaced_${Date.now().toString(36)}`,
    origin: originTag,
    genotypeHex: nextGeno.toHexString(),
    context: toCanonicalContextObject(nextCtx),
    contextTitle: nextCtx.title,
    expressionEvaluation: null,
  };
  catalog[activeIndex] = {
    ...item,
    optionLabel: `↻ ${originTag} (${nextCtx.title})`,
    title: `Replaced · ${originTag}`,
    record: replacedRec,
    isBaseline: false,
  };
  rebuildSpecimenSelect();
  loadSpecimenAt(activeIndex, { startFromSeed: false });
}

document.getElementById('btn-kill-specimen')?.addEventListener('click', () => {
  killAndReplaceActiveSpecimen();
});
document.getElementById('btn-kill-worker-panel')?.addEventListener('click', () => {
  killAndReplaceActiveSpecimen();
});

document.getElementById('btn-pick-parent')?.addEventListener('click', () => {
  const item = catalog[activeIndex];
  const rec = item?.record;
  if (!rec?.genotypeHex) return;
  const id = rec.id || `spec_${activeIndex}`;
  const existing = selectedRoundParents.findIndex((p) => p.id === id);
  if (existing >= 0) {
    selectedRoundParents.splice(existing, 1);
  } else {
    selectedRoundParents.push({
      id,
      shortName: rec.workerId ? `W${rec.workerId}` : id,
      workerId: rec.workerId ?? null,
      generation: rec.generation ?? null,
      score: rec.score ?? null,
      localScore: rec.localScore ?? null,
      evalParams: rec.evalParams ? { ...rec.evalParams } : null,
      genotypeHex: rec.genotypeHex,
      context: toCanonicalContextObject(flower ? flower.context : rec.context),
      contextTitle: flower ? flower.context.title : (rec.contextTitle || ''),
      selectionConfig: (!followSpecimenObjective || specimenObjectiveDirty || !rec.selectionConfig)
        ? cloneSelectionConfig(activeSelectionConfig)
        : cloneSelectionConfig(rec.selectionConfig),
      phenotypeSignature: rec.phenotypeSignature || null,
    });
  }
  saveSelectedRoundParents();
  renderRoundBreedingPanel();
});

document.getElementById('btn-load-worker-tree')?.addEventListener('click', () => {
  const cfg = catalog[activeIndex]?.record?.selectionConfig;
  if (!cfg) return;
  followSpecimenObjective = true;
  specimenObjectiveDirty = false;
  activeSelectionConfig = normalizeSelectionConfig(cloneSelectionConfig(cfg));
  const presetSel = document.getElementById('preset-select');
  if (presetSel) presetSel.value = 'specimen-own';
  configRevision++;
  syncJsonEditorText();
  renderRoundBreedingPanel();
  refreshSidebarTelemetry(true);
});

document.getElementById('cloud-worker-grid')?.addEventListener('click', (e) => {
  const btn = e.target?.closest?.('[data-cloud-wid]');
  if (!btn) return;
  const wid = Number(btn.getAttribute('data-cloud-wid'));
  const idx = catalog.findIndex((c) => c.record?.workerId === wid);
  if (idx >= 0) loadSpecimenAt(idx, { startFromSeed: false });
});

document.getElementById('pick-chips')?.addEventListener('click', (e) => {
  const remId = e.target?.dataset?.removeId;
  if (remId) {
    selectedRoundParents = selectedRoundParents.filter((p) => p.id !== remId);
    saveSelectedRoundParents();
    renderRoundBreedingPanel();
    return;
  }
  const jump = e.target?.closest?.('[data-jump-id]');
  if (jump) {
    const jumpId = jump.dataset.jumpId;
    const idx = catalog.findIndex((c) => c.record?.id === jumpId);
    if (idx >= 0) {
      loadSpecimenAt(idx, { startFromSeed: false });
      return;
    }
    // Saved parent from an earlier generation no longer in live catalog: mount directly from saved snapshot
    const p = selectedRoundParents.find((x) => x.id === jumpId);
    if (p?.genotypeHex) {
      const refEvalParams = catalog.find((c) => !c.isBaseline && c.record?.evalParams)?.record?.evalParams || null;
      loadSpecimenItem({
        group: 'Picked Parents',
        optionLabel: `★ ${p.shortName || p.id}`,
        title: `★ Picked Parent · ${p.id}`,
        subtitle: p.contextTitle || 'Saved parent snapshot',
        record: {
          ...p,
          evalParams: p.evalParams || refEvalParams,
        },
        isBaseline: false,
      }, { startFromSeed: false });
    }
  }
});

document.getElementById('btn-clear-picks')?.addEventListener('click', () => {
  selectedRoundParents = [];
  saveSelectedRoundParents();
  renderRoundBreedingPanel();
});

document.getElementById('btn-export-parents')?.addEventListener('click', () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    fromRound: loadedRoundMeta?.round || 0,
    parents: selectedRoundParents,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'selected-parents.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById('btn-copy-round-cmd')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  await navigator.clipboard.writeText(buildNextRoundCliCommand());
  const prev = btn.textContent;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = prev; }, 1100);
});

let lastArchiveSig = '';
let cloudAutoSync = true;
const cachedRawFounders = buildFounderLineages(2026);

function computeArchiveSignature(data) {
  if (!data) return '';
  const rm = data.roundMeta || {};
  const bm = data.benchmark || {};
  const wcIds = (rm.workerChampions || []).map((w) => `${w.id}:${w.localScore ?? ''}:${w.referenceScore ?? w.score}`).join('|');
  const dcIds = (data.diverseChampions || []).slice(0, 12).map((c) => `${c.id}:${c.localScore ?? ''}:${c.referenceScore ?? c.score}`).join('|');
  return `${rm.round || 0}:${rm.generations || bm.generations || 0}:${bm.totalEvaluations || 0}:${wcIds}:${dcIds}`;
}

function ingestArchiveData(data, { isInitialBoot = false, forceReloadActive = false } = {}) {
  const prevItem = catalog[activeIndex] || null;
  const prevId = prevItem?.record?.id || null;
  const prevWorkerId = prevItem?.record?.workerId || null;

  // Preserve locally bred / locally evolved items across cloud sync refreshes
  const localLiveItems = isInitialBoot
    ? []
    : catalog.filter((item) => item.group === '★ Live Bred Offspring' || item.group === '⚡ Live Evolved Elites');

  const nextArchiveCatalog = [];
  if (data) {
    loadedArchiveBenchmark = data.benchmark || null;
    if (data.selectionConfig) {
      loadedArchiveReferenceConfig = normalizeSelectionConfig(data.selectionConfig);
    }
    matureAgeTarget = data.roundMeta?.evalAge || data.benchmark?.matureAge || activeSelectionConfig.ontogeny?.checkpoints?.slice(-1)[0] || 560;
    const matBtn = document.getElementById('btn-mature');
    if (matBtn && CELL_CAPS[capIdx] !== 0) matBtn.textContent = `Mature (${matureAgeTarget})`;

    const cModeTag = data.roundMeta?.criteriaMode ? ` · ${data.roundMeta.criteriaMode}` : '';
    const rateTag = data.benchmark?.evaluationsPerSecond ? ` (${data.benchmark.evaluationsPerSecond}/s)` : '';
    const ageCapTag = data.roundMeta ? ` · age=${data.roundMeta.evalAge} · cap=${data.roundMeta.maxVertices}` : '';
    const summaryText = data.roundMeta
      ? `Round ${data.roundMeta.round} (${data.roundMeta.mode}${cModeTag}) · ${data.roundMeta.workers}W · Gen ${data.roundMeta.generations || 0} · ${data.benchmark?.totalEvaluations || 0} evals${rateTag}${ageCapTag}`
      : `${data.benchmark?.occupiedNiches || 0}/64 niches · Gen ${data.benchmark?.generations || 0}`;
    document.getElementById('archive-summary').textContent = summaryText;
    const syncEl = document.getElementById('cloud-sync-status');
    if (syncEl) {
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncEl.textContent = `☁ Live · ${summaryText} · synced ${nowStr}`;
    }

    const isCompositionalRound = ['mixed', 'compositional'].includes(data.roundMeta?.criteriaMode);
    const seenIds = new Set(localLiveItems.map((it) => it.record?.id).filter(Boolean));
    if (data.roundMeta?.workerChampions?.length) {
      loadedRoundMeta = data.roundMeta;
      const roundGroup = `🧬 Round ${data.roundMeta.round} Cloud Workers (${data.roundMeta.workerChampions.length})`;
      data.roundMeta.workerChampions.forEach((w) => {
        if (!w?.genotypeHex) return;
        seenIds.add(w.id);
        const d = w.diagnostics || {};
        const deg6 = d.deg6Ratio != null
          ? Math.round(d.deg6Ratio * 100)
          : Math.round((w.topology?.degree6Fraction || 0) * 100);
        const orgs = d.protoOrganCount ?? w.differentiation?.protoOrganCount ?? d.lobeCount ?? 0;
        const prof = w.criteriaProfile || w.role || 'worker';
        const locVal = Number(w.localScore ?? w.score ?? 0).toFixed(2);
        const refVal = Number(w.referenceScore ?? w.score ?? 0).toFixed(2);
        const scoreTag = isCompositionalRound
          ? `[F=${locVal}]`
          : `[F=${locVal} · Ref=${refVal}]`;
        nextArchiveCatalog.push({
          group: roundGroup,
          optionLabel: `W${w.workerId} · g${w.generation ?? 0} ${scoreTag} ${prof} (${d.vertexCount || w.topology?.vertexCount || '?'}v · ${orgs} org · deg6=${deg6}%)`,
          title: `Round ${data.roundMeta.round} · Worker ${w.workerId} · Gen ${w.generation}`,
          subtitle: `${prof} · ${w.contextTitle || ''}`,
          record: w,
          isBaseline: false,
        });
      });
    }

    const champs = (data.diverseChampions || []).filter((c) => c?.id && !seenIds.has(c.id));
    champs.forEach((c, i) => {
      seenIds.add(c.id);
      const d = c.diagnostics || {};
      const fVal = Number(isCompositionalRound ? (c.localScore ?? c.score ?? 0) : (c.referenceScore ?? c.score ?? 0)).toFixed(2);
      nextArchiveCatalog.push({
        group: 'Evolved Champions',
        optionLabel: `#${i + 1} [F=${fVal}] ${c.nicheLabel.split(' · ')[0]} (${d.vertexCount}v · H=${d.maxHop} · ${d.lobeCount} org)`,
        title: `Champion #${i + 1} · Gen ${c.generation} (${c.origin})`,
        subtitle: c.nicheLabel,
        record: c,
        isBaseline: false,
      });
    });

    for (const e of (data.archiveElites || [])) {
      if (!e?.id || seenIds.has(e.id)) continue;
      seenIds.add(e.id);
      const d = e.diagnostics || {};
      nextArchiveCatalog.push({
        group: 'All MAP-Elites Niches',
        optionLabel: `[F=${Number(e.referenceScore ?? e.score ?? 0).toFixed(2)}] ${e.nicheLabel} (H=${d.maxHop} · ${d.lobeCount} org)`,
        title: `Niche ${e.nicheKey} · Gen ${e.generation}`,
        subtitle: e.nicheLabel,
        record: e,
        isBaseline: false,
      });
    }

    (data.founderBaseline || []).forEach((f, idx) => {
      if (!f.genotypeHex && cachedRawFounders[idx]) f.genotypeHex = cachedRawFounders[idx].genotypeHex;
      if (!f.context) f.context = toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[idx % 4]);
      const d = f.diagnostics || {};
      nextArchiveCatalog.push({
        group: 'Random ATCG Founders (Baseline)',
        optionLabel: `ATCG ${f.name} [F=${f.score.toFixed(2)}] (${d.vertexCount}v · H=${d.maxHop} · κ=${d.ballPackingDensity ?? '?'})`,
        title: `${f.name} · Random ATCG Baseline`,
        subtitle: f.niche || 'Unselected Pólya-urn nucleotide distribution',
        record: f,
        isBaseline: true,
      });
    });
  } else {
    cachedRawFounders.forEach((f, idx) => {
      nextArchiveCatalog.push({
        group: 'Random ATCG Founders',
        optionLabel: f.name,
        title: f.name,
        subtitle: 'Baseline founder',
        record: {
          genotypeHex: f.genotypeHex,
          context: toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[idx % 4]),
          score: 0,
        },
        isBaseline: true,
      });
    });
  }

  catalog = [...localLiveItems, ...nextArchiveCatalog];

  if (!isInitialBoot) {
    // Keep selection anchored on the exact same specimen (or same worker slot W1..W12 if upgraded!)
    let keepIdx = prevId ? catalog.findIndex((c) => c.record?.id === prevId) : -1;
    const workerUpgraded = keepIdx < 0 && prevWorkerId != null;
    if (keepIdx < 0 && prevWorkerId != null) {
      keepIdx = catalog.findIndex((c) => c.record?.workerId === prevWorkerId);
    }
    // Detect completed cloud worker kill replacements and auto-reload if user is viewing that worker
    let activeKilledReplaced = false;
    if (pendingCloudKills.size > 0) {
      const syncEl = document.getElementById('cloud-sync-status');
      for (const [wid, info] of pendingCloudKills.entries()) {
        const nextItem = catalog.find((c) => c.record?.workerId === wid);
        const nextRec = nextItem?.record;
        if (nextRec && (nextRec.genotypeHex !== info.prevHex || nextRec.id !== info.prevId)) {
          pendingCloudKills.delete(wid);
          if (syncEl) {
            syncEl.textContent = `✓ Replaced W${wid} → ${nextRec.id} (${nextRec.origin || info.descLabel})`;
          }
          if (prevWorkerId === wid) activeKilledReplaced = true;
        }
      }
      if (pendingCloudKills.size === 0 && pendingKillPollTimer) {
        clearInterval(pendingKillPollTimer);
        pendingKillPollTimer = null;
      }
    }

    if (keepIdx >= 0) activeIndex = keepIdx;
    else activeIndex = Math.min(activeIndex, Math.max(0, catalog.length - 1));
    rebuildSpecimenSelect();
    document.getElementById('specimen-select').value = String(activeIndex);
    renderRoundBreedingPanel();
    if (forceReloadActive || activeKilledReplaced || (workerUpgraded && !autoGrow)) {
      loadSpecimenAt(autoFocusBest ? 0 : activeIndex, { startFromSeed: false });
    }
  } else {
    rebuildSpecimenSelect();
  }
}

async function pollCloudArchive({ forceReloadActive = false } = {}) {
  try {
    const res = await fetch(`/evolution/beauty-archive.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const sig = computeArchiveSignature(data);
    if (!forceReloadActive && sig === lastArchiveSig) return;
    lastArchiveSig = sig;
    ingestArchiveData(data, { isInitialBoot: false, forceReloadActive });
  } catch {}
}

document.getElementById('chk-cloud-autosync')?.addEventListener('change', (e) => {
  cloudAutoSync = Boolean(e.target.checked);
  if (cloudAutoSync) pollCloudArchive({ forceReloadActive: false });
});

document.getElementById('btn-cloud-refresh')?.addEventListener('click', () => {
  pollCloudArchive({ forceReloadActive: true });
});

async function boot() {
  mountThreeStage();
  let data = null;
  try {
    const res = await fetch(`/evolution/beauty-archive.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) data = await res.json();
  } catch {}

  lastArchiveSig = computeArchiveSignature(data);
  ingestArchiveData(data, { isInitialBoot: true });
  populateSpringChoiceSelect();
  syncJsonEditorText();
  renderWorkerListUi();
  updateEvolutionHeaderUi();
  loadSpecimenAt(0, { startFromSeed: false });

  setInterval(() => {
    if (cloudAutoSync && document.visibilityState !== 'hidden') {
      pollCloudArchive({ forceReloadActive: false });
    }
  }, 12000);
}

boot();
