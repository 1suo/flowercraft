import * as THREE from 'three';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import {
  buildIntrinsicGraphEmbedding,
  evaluateGenotypeOntogenyGraph,
  HABIT_NICHE_LABELS,
  PALETTE_NICHE_LABELS,
  SYMMETRY_NICHE_LABELS,
} from '../flower/aestheticFitness.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  mutateContextChemistry,
  normalizeContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { DeterministicRng } from '../flower/determinism.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';

let currentTheme = 'dark';
let autoRotate = true;
let showWireframe = true;
let useLiveXpbdMesh = false; // false = pure coordinate-free graph embedding, true = Flower + PhysicsXPBD 3D tissue
let colorMode = 0; // 0: Pigments, 1: Geodesic Hop Rings, 2: Gaussian Degree Curvature
const COLOR_MODES = ['Pigments', 'Geodesic Hop Rings', 'Degree Curvature'];

const viewports = [];
const archiveMap = new Map(); // nicheKey -> serialized elite record
let historyRows = [];
let benchmarkMeta = null;
let comparisonMeta = null;
let selectedNicheKey = null;
let liveGenCounter = 0;
let liveRng = new DeterministicRng('browser-live-beauty:2026');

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
  if (deg <= 3) return [0.96, 0.68, 0.16]; // acute elliptic tip / pimple (gold-amber)
  if (deg === 4) return [0.62, 0.84, 0.30]; // smooth dome margin
  if (deg >= 5 && deg <= 7) return [0.18, 0.72, 0.54]; // regular flat/tube sheet (emerald-teal)
  return [0.92, 0.26, 0.32]; // hyperbolic saddle / crater hub deg >= 8 (crimson)
}

function computeEmbeddingDegrees(mesh) {
  const deg = new Uint16Array(mesh.vertices.length);
  const seen = new Set();
  for (let i = 0; i < mesh.faces.length; i++) {
    const [a, b, c] = mesh.faces[i];
    const pairs = [[a, b], [b, c], [c, a]];
    for (let k = 0; k < 3; k++) {
      const u = Math.min(pairs[k][0], pairs[k][1]);
      const v = Math.max(pairs[k][0], pairs[k][1]);
      const key = u * 65536 + v;
      if (!seen.has(key)) {
        seen.add(key);
        deg[u]++;
        deg[v]++;
      }
    }
  }
  return deg;
}

function ensureSpecimenEmbedding(record) {
  if (record.embedding?.vertices?.length) return record.embedding;
  const genotype = Genotype.fromHexString(record.genotypeHex);
  const ctx = normalizeContext(record.context);
  const evalRes = evaluateGenotypeOntogenyGraph({
    genotype,
    context: ctx,
    juvenileAge: 14,
    matureAge: 34,
    maxVertices: 170,
  });
  record.embedding = buildIntrinsicGraphEmbedding(evalRes.flower);
  return record.embedding;
}

function ensureLiveXpbdEmbedding(record) {
  if (record._xpbdMesh) return record._xpbdMesh;
  if (!record.genotypeHex) return ensureSpecimenEmbedding(record);
  const flw = new Flower({
    genotype: Genotype.fromHexString(record.genotypeHex),
    context: normalizeContext(record.context),
    maxVertices: 170,
  });
  flw.grow(34, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
  for (let i = 0; i < 40; i++) flw.tickIdlePhysics();

  const hg = flw.hypergraph;
  const hopArr = hg.computeRootDistanceArray();
  const maxId = hg.maxVertexId + 1;
  const idToCompact = new Int32Array(maxId).fill(-1);
  const vertices = [];
  const p = flw.physics;
  for (const v of hg.vertexSet) {
    idToCompact[v] = vertices.length;
    const idx = p._idToIdx[v];
    const cell = flw.cells.get(v);
    const app = cell ? cell.getAppearance() : { r: 0.5, g: 0.5, b: 0.5, luminescence: 0 };
    const lift = 1 + app.luminescence * 0.35;
    vertices.push([
      idx >= 0 ? p.px[idx] : 0,
      idx >= 0 ? p.py[idx] : 0,
      idx >= 0 ? p.pz[idx] : 0,
      Math.min(1, app.r * lift),
      Math.min(1, app.g * lift),
      Math.min(1, app.b * lift),
      hopArr[v] >= 0 ? hopArr[v] : 0,
    ]);
  }
  const faces = hg.faces.map(([a, b, c]) => [idToCompact[a], idToCompact[b], idToCompact[c]]);
  record._xpbdMesh = { vertices, faces };
  return record._xpbdMesh;
}

function buildThreeSpecimenGroup(record) {
  const meshData = useLiveXpbdMesh && record.genotypeHex
    ? ensureLiveXpbdEmbedding(record)
    : ensureSpecimenEmbedding(record);
  const { vertices, faces } = meshData;
  const group = new THREE.Group();
  if (!vertices.length || !faces.length) return group;

  const degs = computeEmbeddingDegrees(meshData);
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let maxHop = 1;
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    if (v[0] < minX) minX = v[0];
    if (v[0] > maxX) maxX = v[0];
    if (v[1] < minY) minY = v[1];
    if (v[1] > maxY) maxY = v[1];
    if (v[2] < minZ) minZ = v[2];
    if (v[2] > maxZ) maxZ = v[2];
    if (v[6] > maxHop) maxHop = v[6];
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxSpan = 0.05;
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    const r = Math.hypot(v[0] - cx, v[1] - cy, v[2] - cz);
    if (r > maxSpan) maxSpan = r;
  }
  const normScale = 1.05 / maxSpan;

  const cornerCount = faces.length * 3;
  const posArr = new Float32Array(cornerCount * 3);
  const colArr = new Float32Array(cornerCount * 3);

  for (let f = 0; f < faces.length; f++) {
    const tri = faces[f];
    for (let k = 0; k < 3; k++) {
      const vi = tri[k];
      const v = vertices[vi];
      const dst = (f * 3 + k) * 3;
      posArr[dst] = (v[0] - cx) * normScale;
      posArr[dst + 1] = (v[1] - cy) * normScale;
      posArr[dst + 2] = (v[2] - cz) * normScale;

      let r, g, b;
      if (colorMode === 0) {
        r = Math.pow(Math.max(0, v[3]), 0.85);
        g = Math.pow(Math.max(0, v[4]), 0.85);
        b = Math.pow(Math.max(0, v[5]), 0.85);
      } else if (colorMode === 1) {
        [r, g, b] = hopRgb(v[6], maxHop);
      } else {
        [r, g, b] = degreeCurvatureRgb(degs[vi]);
      }
      colArr[dst] = r;
      colArr[dst + 1] = g;
      colArr[dst + 2] = b;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.48,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const solidMesh = new THREE.Mesh(geo, mat);
  group.add(solidMesh);

  if (showWireframe) {
    const wireMat = new THREE.MeshBasicMaterial({
      color: currentTheme === 'dark' ? 0xe2e8f0 : 0x1e293b,
      wireframe: true,
      transparent: true,
      opacity: currentTheme === 'dark' ? 0.24 : 0.22,
    });
    const wireMesh = new THREE.Mesh(geo, wireMat);
    group.add(wireMesh);
  }

  // Subtle pedestal ring + root v0 marker
  const ringGeo = new THREE.RingGeometry(0.68, 0.72, 40);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: currentTheme === 'dark' ? 0x334155 : 0xcbbfa8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.55,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = (minY - cy) * normScale - 0.06;
  group.add(ring);

  const rootIdx = vertices.findIndex((v) => v[6] === 0);
  if (rootIdx >= 0) {
    const rv = vertices[rootIdx];
    const dotGeo = new THREE.SphereGeometry(0.038, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.set((rv[0] - cx) * normScale, (rv[1] - cy) * normScale, (rv[2] - cz) * normScale);
    group.add(dot);
  }

  return group;
}

function populateViewportScene(vp) {
  while (vp.scene.children.length > 0) {
    const obj = vp.scene.children[0];
    vp.scene.remove(obj);
  }
  const isDark = currentTheme === 'dark';
  const hemi = new THREE.HemisphereLight(isDark ? 0xfff3db : 0xffffff, isDark ? 0x1e2536 : 0xd5c4a8, 1.15);
  vp.scene.add(hemi);

  const sun = new THREE.DirectionalLight(isDark ? 0xffe8c8 : 0xfff8ec, 1.35);
  sun.position.set(2.4, 3.6, 2.2);
  vp.scene.add(sun);

  const rim = new THREE.DirectionalLight(isDark ? 0x60a5fa : 0x93c5fd, 0.45);
  rim.position.set(-2.5, 1.4, -2.0);
  vp.scene.add(rim);

  vp.meshGroup = buildThreeSpecimenGroup(vp.record);
  vp.scene.add(vp.meshGroup);
}

function createSpecimenCard(record, { isBaseline = false, highlight = false } = {}) {
  const card = document.createElement('article');
  card.className = `card${highlight ? ' inspected-highlight' : ''}`;

  const diag = record.diagnostics || {};
  const title = isBaseline
    ? `${record.name} (Random ATCG Pool)`
    : `${record.nicheLabel?.split(' · ')[0] || 'Champion'} · Gen ${record.generation}`;
  const subtitle = isBaseline
    ? record.niche
    : `${record.nicheLabel} (${record.origin})`;

  const header = document.createElement('div');
  header.className = 'card-header';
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
  vpEl.innerHTML = `
    <span class="viewport-meta">V=${diag.vertexCount} · F=${diag.faceCount || (diag.vertexCount * 2 - 4)} · H=${diag.maxHop} · ${Number(diag.flareRatio || 1).toFixed(1)}× flare</span>
    <span class="viewport-hint">Drag · Zoom</span>
  `;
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

  const levels = diag.levelCounts || [1, 3];
  const maxL = Math.max(1, ...levels);
  const reebHtml = levels.map((cnt, h) => {
    const [r, g, b] = hopRgb(h, Math.max(1, levels.length - 1));
    const cssCol = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    return `
      <div class="reeb-col" title="Geodesic Hop ${h}: ${cnt} cells">
        <div class="reeb-bar" style="height:${Math.max(10, Math.round((cnt / maxL) * 100))}%; background:${cssCol};"></div>
      </div>
    `;
  }).join('');

  body.innerHTML = `
    <div class="metric-rows">${rowsHtml}</div>
    <div class="reeb-strip" title="Discrete Reeb Geodesic Hop Level Widths |L_0 .. L_H|">${reebHtml}</div>
    <div class="card-actions">
      <span class="mini-tag">${diag.lobeCount || 1} lobe${(diag.lobeCount || 1) === 1 ? '' : 's'} · ${diag.synthesizedMolecules || 0} synth mols · ${diag.expressedGenes || 1} genes</span>
      ${record.genotypeHex ? '<button class="btn copy-dna-btn" type="button" style="padding:4px 9px; font-size:11px;">Copy hg01</button>' : ''}
    </div>
  `;
  card.appendChild(body);

  const copyBtn = body.querySelector('.copy-dna-btn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(record.genotypeHex);
        showToast(`Copied hg01 genotype (${record.genotypeHex.length} hex chars)`);
      } catch {
        showToast('Clipboard permission denied');
      }
    });
  }

  const vp = {
    el: vpEl,
    record,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(36, 1, 0.1, 30),
    yaw: 0.6 + viewports.length * 0.45,
    pitch: 0.28,
    radius: 3.15,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };
  populateViewportScene(vp);

  vpEl.addEventListener('pointerdown', (e) => {
    vp.dragging = true;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    vpEl.setPointerCapture(e.pointerId);
  });
  vpEl.addEventListener('pointermove', (e) => {
    if (!vp.dragging) return;
    const dx = e.clientX - vp.lastX;
    const dy = e.clientY - vp.lastY;
    vp.lastX = e.clientX;
    vp.lastY = e.clientY;
    vp.yaw -= dx * 0.011;
    vp.pitch = Math.max(-1.25, Math.min(1.25, vp.pitch + dy * 0.011));
  });
  vpEl.addEventListener('pointerup', () => { vp.dragging = false; });
  vpEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    vp.radius = Math.max(1.65, Math.min(5.6, vp.radius * (e.deltaY > 0 ? 1.08 : 0.92)));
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
      <div class="stat-sub">Best founder ${comparisonMeta.randomAtcgFounderBestScore.toFixed(4)} · pimple/valence penalty</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">MAP-Elites Archive Coverage</div>
      <div class="stat-value">${archiveMap.size} / 64 <span style="font-size:14px;color:var(--muted)">(${((archiveMap.size / 64) * 100).toFixed(1)}%)</span></div>
      <div class="stat-sub">4 Habits × 4 Symmetries × 4 Chromatic Modes</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Zero-Physics Throughput</div>
      <div class="stat-value">${benchmarkMeta.evaluationsPerSecond} <span style="font-size:14px;color:var(--muted)">eval/s</span></div>
      <div class="stat-sub">${benchmarkMeta.totalEvaluations} ontogenies · ${benchmarkMeta.msPerEvaluation} ms/specimen</div>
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
          cell.title = `${HABIT_NICHE_LABELS[h]} · ${SYMMETRY_NICHE_LABELS[s]} · ${PALETTE_NICHE_LABELS[p]}\nScore: ${elite.score.toFixed(4)} (Gen ${elite.generation})`;
          cell.addEventListener('click', () => inspectNicheCell(key));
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

function inspectNicheCell(key) {
  const elite = archiveMap.get(key);
  if (!elite) return;
  selectedNicheKey = key;
  renderArchiveMatrix();

  const sec = document.getElementById('inspected-section');
  const grid = document.getElementById('inspected-grid');
  sec.style.display = 'block';

  // Remove previous inspected viewport if any
  for (let i = viewports.length - 1; i >= 0; i--) {
    if (viewports[i]._isInspected) viewports.splice(i, 1);
  }
  grid.innerHTML = '';
  ensureSpecimenEmbedding(elite);
  const card = createSpecimenCard(elite, { highlight: true });
  viewports[viewports.length - 1]._isInspected = true;
  grid.appendChild(card);
  sec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

  // Horizontal grid lines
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

  // Random ATCG founder baseline mean reference line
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

  // Archive Mean curve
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

  // Best Champion curve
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

function rebuildChampionCards(champions, founders) {
  viewports.length = 0;
  const champGrid = document.getElementById('champions-grid');
  const foundGrid = document.getElementById('founders-grid');
  champGrid.innerHTML = '';
  foundGrid.innerHTML = '';

  for (const c of champions) {
    ensureSpecimenEmbedding(c);
    champGrid.appendChild(createSpecimenCard(c));
  }
  for (const f of founders) {
    foundGrid.appendChild(createSpecimenCard(f, { isBaseline: true }));
  }
  if (selectedNicheKey && archiveMap.has(selectedNicheKey)) {
    inspectNicheCell(selectedNicheKey);
  }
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
      const pA = elites.length ? (rng.chance(0.5) ? rng.pick(elites) : (rng.pick(elites).score >= rng.pick(elites).score ? rng.pick(elites) : elites[0])) : null;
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
      if (rng.chance(0.16)) {
        childCtx = mutateContextChemistry(childCtx, rng.int(1, 0x7fffffff), 0.14);
      }

      const res = evaluateGenotypeOntogenyGraph({
        genotype: childGeno,
        context: childCtx,
        juvenileAge: 14,
        matureAge: 34,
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
          embedding: buildIntrinsicGraphEmbedding(res.flower),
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

  // Refresh top diverse champion cards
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
  rebuildChampionCards(topChamps, window.__foundersCache || []);

  btn.disabled = false;
  btn.textContent = 'Evolve +6 Gens (Live)';
  showToast(`Finished +${extraGens} generations (${improvedCount} archive upgrades)!`);
}

// ---------------------------------------------------------------------------
// Boot & Shared Scissor-Tested WebGLRenderer
// ---------------------------------------------------------------------------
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
  const dt = Math.min(0.05, (now - lastTime) * 0.001);
  lastTime = now;

  resizeRenderer();
  renderer.setScissorTest(false);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.setScissorTest(true);

  const canvasHeight = window.innerHeight;
  for (const vp of viewports) {
    const rect = vp.el.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > canvasHeight || rect.width <= 0 || rect.height <= 0) continue;

    if (autoRotate && !vp.dragging) {
      vp.yaw += dt * 0.42;
    }
    const r = vp.radius;
    vp.camera.aspect = rect.width / rect.height;
    vp.camera.updateProjectionMatrix();
    vp.camera.position.set(
      Math.cos(vp.pitch) * Math.sin(vp.yaw) * r,
      Math.sin(vp.pitch) * r,
      Math.cos(vp.pitch) * Math.cos(vp.yaw) * r,
    );
    vp.camera.lookAt(0, 0, 0);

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

// Topbar controls
const btnGeom = document.getElementById('btn-geom');
btnGeom.addEventListener('click', () => {
  useLiveXpbdMesh = !useLiveXpbdMesh;
  btnGeom.textContent = useLiveXpbdMesh ? 'Mesh: Live XPBD 3D Tissue' : 'Mesh: Pure Graph Embedding';
  for (const vp of viewports) populateViewportScene(vp);
  showToast(useLiveXpbdMesh ? 'Switched to grown Flower + PhysicsXPBD 3D coordinates' : 'Switched to pure coordinate-free Mesh-Graph embedding');
});

const btnColor = document.getElementById('btn-color');
btnColor.addEventListener('click', () => {
  colorMode = (colorMode + 1) % COLOR_MODES.length;
  btnColor.textContent = `Color: ${COLOR_MODES[colorMode]}`;
  for (const vp of viewports) populateViewportScene(vp);
});

const btnWire = document.getElementById('btn-wire');
btnWire.addEventListener('click', () => {
  showWireframe = !showWireframe;
  btnWire.classList.toggle('active', showWireframe);
  btnWire.textContent = `Graph Edges: ${showWireframe ? 'ON' : 'OFF'}`;
  for (const vp of viewports) populateViewportScene(vp);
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
  for (const vp of viewports) populateViewportScene(vp);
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
    // Attach pre-baked embeddings from diverseChampions onto matching archive entries
    for (const c of (data.diverseChampions || [])) {
      if (archiveMap.has(c.nicheKey)) {
        archiveMap.get(c.nicheKey).embedding = c.embedding;
      }
    }

    window.__foundersCache = data.founderBaseline || [];
    renderSummaryStrip();
    renderArchiveMatrix();
    drawLearningCurve();
    rebuildChampionCards(data.diverseChampions || [], window.__foundersCache);
  } catch {
    // Fallback if static archive JSON is missing: compute founders live in ~70 ms
    const rawFounders = buildFounderLineages(2026).map((f, idx) => {
      const geno = Genotype.fromHexString(f.genotypeHex);
      const ctx = BABYLON_AQUEDUCT_PRESETS[idx % BABYLON_AQUEDUCT_PRESETS.length];
      const ev = evaluateGenotypeOntogenyGraph({ genotype: geno, context: ctx, matureAge: 34 });
      return {
        name: f.name,
        score: ev.score,
        niche: ev.mature.niche.label,
        cleanlinessGate: ev.mature.cleanlinessGate,
        architectureScore: ev.mature.architectureScore,
        symmetryScore: ev.mature.symmetryScore,
        regularityScore: ev.mature.regularityScore,
        chromaticScore: ev.mature.chromaticScore,
        pollinatorScore: ev.mature.pollinatorScore,
        diagnostics: ev.mature.diagnostics,
        embedding: buildIntrinsicGraphEmbedding(ev.flower),
      };
    });
    window.__foundersCache = rawFounders;
    rebuildChampionCards([], rawFounders);
  }
}

initStudio();
