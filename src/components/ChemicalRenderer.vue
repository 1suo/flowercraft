<template>
  <div class="relative w-full h-full overflow-hidden">
    <div
      class="absolute top-4 left-4 flex flex-col gap-2 z-10 pointer-events-auto"
    >
      <div class="flex flex-wrap gap-2 items-center">
        <button class="btn btn-xs" @click="generateChemical">+1</button>
        <button class="btn btn-xs" @click="addTenChemicals">+10</button>
        <button class="btn btn-xs" @click="reactAllCompatible">
          React All
        </button>
        <button class="btn btn-xs" @click="reactCompatible">React 2</button>
        <button class="btn btn-xs" @click="toggleLabels">
          {{ showLabels ? "Labels" : "Labels" }}
        </button>
        <button class="btn btn-xs" @click="cleanEverything">Clean</button>
      </div>
      <div class="flex flex-col gap-1">
        <div class="flex items-center gap-2">
          <label class="label">Temp (K): {{ env.temperature }}</label>
          <input
            type="range"
            v-model.number="env.temperature"
            min="200"
            max="500"
            step="10"
            class="slider w-32"
          />
        </div>
        <div class="flex items-center gap-2">
          <label class="label">Light (%): {{ env.light }}</label>
          <input
            type="range"
            v-model.number="env.light"
            min="0"
            max="100"
            step="5"
            class="slider w-32"
          />
        </div>
      </div>
    </div>
    <div
      v-if="reactionPanel"
      class="absolute bottom-4 left-4 bg-gray-900 p-3 rounded-lg text-white text-xs w-80 z-10 pointer-events-auto"
    >
      <p class="text-sm">
        Reaction:
        {{
          reactionDetails.chem2 === "self"
            ? `Mol ${reactionDetails.chem1} (decay)`
            : `Mol ${reactionDetails.chem1} + Mol ${reactionDetails.chem2}`
        }}
        → Mol {{ reactionDetails.mainProductId }} ({{
          reactionDetails.mainProductAtoms
        }}
        atoms)
      </p>
      <p>
        Byproducts:
        {{
          reactionDetails.byproducts.length
            ? reactionDetails.byproducts
                .map((bp) => `Mol ${bp.id} (${bp.atoms} atoms)`)
                .join(", ")
            : "None"
        }}
      </p>
      <p>
        Bonds: +{{ reactionDetails.bondsFormed }} / -{{
          reactionDetails.bondsBroken
        }}
        | Energy: {{ reactionDetails.energy.toFixed(3) }}
      </p>
      <button class="btn btn-xs mt-2" @click="reactionPanel = false">
        Dismiss
      </button>
    </div>
    <div
      ref="container"
      class="absolute inset-0 w-full h-full overflow-hidden"
    ></div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical, OPCODES } from "../flower/chemical.js";

const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const chemicals = ref([]);
let groups = [];
const reactionPanel = ref(false);
const reactionDetails = ref({
  chem1: null,
  chem2: null,
  mainProductId: null,
  mainProductAtoms: 0,
  byproducts: [],
  bondsFormed: 0,
  bondsBroken: 0,
  energy: 0,
});
const env = ref({ temperature: 298, light: 50 });
const showLabels = ref(true);
let simulationTimeout = null;

onMounted(async () => {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    75,
    container.value.clientWidth / container.value.clientHeight,
    0.1,
    10000,
  );
  camera.position.z = 30;
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(container.value.clientWidth, container.value.clientHeight);
  renderer.domElement.style.display = "block";
  container.value.appendChild(renderer.domElement);
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(
    container.value.clientWidth,
    container.value.clientHeight,
  );
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  worker.value = new Worker(
    new URL("../flower/simworker.js", import.meta.url),
    { type: "module" },
  );
  worker.value.postMessage({ type: "init", data: { nodes: [], links: [] } });
  worker.value.onmessage = (event) => {
    const { type, nodes } = event.data || {};
    if (type === "tick" && Array.isArray(nodes)) {
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc && !isNaN(wn.x) && !isNaN(wn.y) && !isNaN(wn.z)) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      for (let i = 0; i < chemicals.value.length; i++) {
        if (chemicals.value[i] instanceof Chemical) {
          updateChemicalMesh(groups[i], chemicals.value[i]);
        }
      }
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        worker.value.postMessage({ type: "stop" });
      }, 10000);
    }
  };
  animate();
  window.addEventListener("resize", onResize);
  onResize();
});

onUnmounted(() => {
  window.removeEventListener("resize", onResize);
  if (worker.value) {
    worker.value.terminate();
    worker.value = null;
  }
  if (simulationTimeout) clearTimeout(simulationTimeout);
  renderer.dispose();
  if (labelRenderer) labelRenderer.domElement.remove();
});

function onResize() {
  if (!container.value) return;
  const w = container.value.clientWidth;
  const h = container.value.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (labelRenderer) labelRenderer.setSize(w, h);
}

function rebuildAtomIndex() {
  atomIndex.clear();
  for (const chem of chemicals.value) {
    if (chem instanceof Chemical && chem.nodes.length >= 1) {
      for (const n of chem.nodes) {
        if (n && n.atomId !== undefined) {
          atomIndex.set(n.atomId, n);
        }
      }
    }
  }
}

function buildGlobalGraph() {
  const nodes = [];
  const links = [];
  for (const chem of chemicals.value) {
    if (!(chem instanceof Chemical) || chem.nodes.length < 1) continue;
    for (const n of chem.nodes) {
      if (n && n.atomId !== undefined) {
        nodes.push({
          id: n.atomId,
          x: n.x || ((n.id % 3) - 1) * 5,
          y: n.y || ((Math.floor(n.id / 3) % 3) - 1) * 5,
          z: n.z || ((Math.floor(n.id / 9) % 3) - 1) * 5,
          vx: 0,
          vy: 0,
          vz: 0,
          fx: n.fx || null,
          fy: n.fy || null,
          fz: n.fz || null,
          size: Chemical.extractRadius(n.type),
        });
      }
    }
    for (const [s, t, bondType] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({
          source: sn.atomId,
          target: tn.atomId,
          strength: (bondType + 1) * 0.5,
        });
      }
    }
  }
  return { nodes, links };
}

function placeGroupNearOrigin(group) {
  const angle = groups.length * 0.618 * Math.PI * 2;
  const radius = 10 + (groups.length % 5);
  group.position.set(
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
    ((groups.length % 2) - 0.5) * 10,
  );
}

function updateChemicalMesh(group, chem) {
  if (!(chem instanceof Chemical) || !group || chem.nodes.length < 1) return;
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }
  const meshData = chem.getMeshData();
  const nodeGeometry = new THREE.BufferGeometry();
  const positions = new Float32Array(chem.nodes.length * 3);
  const colors = new Float32Array(chem.nodes.length * 3);
  const sizes = new Float32Array(chem.nodes.length);
  chem.nodes.forEach((fullNode, i) => {
    positions[i * 3] = fullNode.x || 0;
    positions[i * 3 + 1] = fullNode.y || 0;
    positions[i * 3 + 2] = fullNode.z || 0;
    const n = meshData.nodes[i];
    const [r, g, b] = getNodeColor(n);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
    sizes[i] = Chemical.extractRadius(n.type) * 0.7;
  });
  nodeGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  nodeGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors, 3),
  );
  nodeGeometry.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  const nodeMaterial = new THREE.PointsMaterial({
    vertexColors: true,
    sizeAttenuation: true,
    size: 0.7,
    transparent: true,
    opacity: 0.9,
  });
  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  group.add(points);
  if (chem.edges.length > 0) {
    const bondGeometry = new THREE.BufferGeometry();
    bondGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    bondGeometry.setIndex(meshData.edges.map((e) => [e.a, e.b]).flat());
    const bondColors = new Float32Array(meshData.edges.length * 6);
    meshData.edges.forEach((e, i) => {
      const a = chem.nodes[e.a],
        b = chem.nodes[e.b];
      const enDiff = Math.abs(
        Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
      );
      const color = enDiff > 0.5 ? [1, 0.5, 0.5] : [1, 1, 1];
      bondColors[i * 6] = color[0];
      bondColors[i * 6 + 1] = color[1];
      bondColors[i * 6 + 2] = color[2];
      bondColors[i * 6 + 3] = color[0];
      bondColors[i * 6 + 4] = color[1];
      bondColors[i * 6 + 5] = color[2];
    });
    bondGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(bondColors, 3),
    );
    const bondMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
    });
    const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
    group.add(lines);
  }

  if (showLabels.value) {
    let cx = 0,
      cy = 0,
      cz = 0;
    if (chem.nodes && chem.nodes.length) {
      for (const n of chem.nodes) {
        if (n) {
          cx += n.x || 0;
          cy += n.y || 0;
          cz += n.z || 0;
        }
      }
      cx /= chem.nodes.length;
      cy /= chem.nodes.length;
      cz /= chem.nodes.length;
    }
    const molDiv = document.createElement("div");
    molDiv.className = "label2d";
    molDiv.innerHTML = generateRationalNotation(chem);
    const molLabel = new CSS2DObject(molDiv);
    molLabel.position.set(cx, cy, cz);
    group.add(molLabel);

    (chem.nodes || []).forEach((n, i) => {
      if (!n) return;
      const labelData = getLabel(chem, n) || {
        type: "[X]",
        charge: 0,
        valence: 0,
        usedValence: 0,
      };
      const div = document.createElement("div");
      div.className = "atom-label";
      div.innerHTML = `
      <div class="type-container">
        <span class="type">${labelData.type}</span>
        <sup class="charge-indicator">${
          labelData.charge !== 0
            ? (labelData.charge > 0 ? "+" : "−") + Math.abs(labelData.charge)
            : ""
        }</sup>
      </div>
      <div class="valence-dots">
        ${Array(labelData.valence || 0)
          .fill()
          .map(
            (_, i) =>
              `<span class="dot ${
                i < (labelData.usedValence || 0) ? "filled" : ""
              }"></span>`,
          )
          .join("")}
      </div>
    `;
      const [r, g, b] = getNodeColor({ type: n.type, charge: n.charge });
      div.style.backgroundColor = "transparent"; // Background on type-container only
      const typeContainer = div.querySelector(".type-container");
      typeContainer.style.backgroundColor = `rgba(${r * 255}, ${g * 255}, ${
        b * 255
      }, 0.7)`;
      typeContainer.style.color =
        r * 0.299 + g * 0.587 + b * 0.114 > 0.5 ? "#000" : "#fff";

      const label = new CSS2DObject(div);
      label.position.set((n.x || 0) + 0.5, n.y || 0, n.z || 0);
      group.add(label);
    });
  }
}

function generateRationalNotation(chem) {
  if (!chem || !Array.isArray(chem.nodes) || !Array.isArray(chem.edges) || chem.nodes.length === 0) return "[X]";

  // --- id<->index mapping
  const idToIndex = new Map();
  const indexToNode = [];
  for (let i = 0; i < chem.nodes.length; i++) {
    const node = chem.nodes[i];
    const nid = (node && (node.id ?? node.atomId ?? i));
    idToIndex.set(nid, i);
    indexToNode[i] = node;
  }
  const N = chem.nodes.length;
  const getSym = (idx) => {
    const n = indexToNode[idx];
    if (!n) return "[X]";
    const lbl = (typeof getLabel === "function") ? getLabel(chem, n) : null;
    return (lbl && lbl.type) ? lbl.type : (n.type ? String(n.type) : `X${idx}`);
  };

  // Special case: all atoms same symbol
  const allSyms = new Set();
  for (let i = 0; i < N; i++) allSyms.add(getSym(i));
  if (allSyms.size === 1) {
    const sym = getSym(0);
    return sym + (N > 1 ? String(N) : "");
  }

  // --- adjacency and bond map
  const adj = Array.from({ length: N }, () => []);
  const bondMap = new Map();
  const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (const e of chem.edges) {
    let aId, bId, bt;
    if (Array.isArray(e)) [aId, bId, bt] = e;
    else { aId = e.source; bId = e.target; bt = e.bondType; }
    if (aId == null || bId == null) continue;
    const a = idToIndex.has(aId) ? idToIndex.get(aId) : aId;
    const b = idToIndex.has(bId) ? idToIndex.get(bId) : bId;
    if (a < 0 || a >= N || b < 0 || b >= N) continue;
    bt = bt == null ? 0 : bt;
    adj[a].push({ to: b, bt });
    adj[b].push({ to: a, bt });
    bondMap.set(edgeKey(a, b), bt);
  }

  if (bondMap.size === 0) {
    const counts = new Map();
    for (let i = 0; i < N; i++) {
      const sym = getSym(i);
      counts.set(sym, (counts.get(sym) || 0) + 1);
    }
    return Array.from(counts.entries()).sort().map(([sym, cnt]) => sym + (cnt > 1 ? cnt : "")).join("");
  }

  // --- find longest chain or ring
  let maxChain = [];
  let maxChainLength = 0;
  let isRing = false;
  const parent = Array(N).fill(-1);
  const visited = Array(N).fill(false);

  // DFS to find longest chain or ring
  function dfsChain(node, par, path, depth) {
    visited[node] = true;
    parent[node] = par;
    path.push(node);
    if (path.length > maxChainLength || (path.length === maxChainLength && getSym(path[0]) < getSym(maxChain[0]))) {
      maxChainLength = path.length;
      maxChain = [...path];
      isRing = false;
    }
    for (const { to: next, bt } of adj[node]) {
      if (bt !== 0) continue; // Only single bonds for main chain
      if (next !== par && !visited[next]) {
        dfsChain(next, node, path, depth + 1);
      } else if (next !== par && path.includes(next) && path.length - path.indexOf(next) >= 3) {
        const cycle = path.slice(path.indexOf(next));
        if (cycle.length > maxChainLength || (cycle.length === maxChainLength && getSym(cycle[0]) < getSym(maxChain[0]))) {
          maxChainLength = cycle.length;
          maxChain = cycle;
          isRing = true;
        }
      }
    }
    path.pop();
    visited[node] = false;
  }

  for (let i = 0; i < N; i++) {
    dfsChain(i, -1, [], 0);
  }

  // --- tree edges for branches
  const treeEdges = new Set();
  for (let i = 1; i < maxChain.length; i++) {
    treeEdges.add(edgeKey(maxChain[i - 1], maxChain[i]));
  }
  if (isRing && maxChain.length >= 3) {
    treeEdges.add(edgeKey(maxChain[0], maxChain[maxChain.length - 1]));
  }

  // --- ring closures
  const ringClosures = Array.from({ length: N }, () => []);
  let nextDigit = 1;
  for (const [k, bt] of bondMap.entries()) {
    if (treeEdges.has(k)) continue;
    const [a, b] = k.split("-").map(Number);
    const digit = nextDigit++;
    ringClosures[a].push({ digit, bt, other: b });
    ringClosures[b].push({ digit, bt, other: a });
  }

  // --- helper bond prefix
  const bondPref = (bt) => (bt === 1 ? "=" : bt === 2 ? "≡" : "");

  // --- consumed set
  const consumed = new Set();

  // --- hash branches for grouping
  function hashBranch(node, parent) {
    const children = adj[node].filter(e => e.to !== parent && !consumed.has(e.to) && !maxChain.includes(e.to));
    children.sort((a, b) => getSym(a.to).localeCompare(getSym(b.to)) || a.to - b.to);
    const childHashes = children.map(c => hashBranch(c.to, node));
    return `${getSym(node)}[${childHashes.join(",")}]`;
  }

  // format structure
  function formatStructure(nodes, isRing = false) {
    if (!nodes.length) return "";
    let out = "";
    const branchGroups = new Map();

    // Mark main structure nodes as consumed
    for (const node of nodes) {
      consumed.add(node);
    }

    // Build main chain or ring
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const sym = getSym(node);
      out += sym;

      // Handle ring closures
      const closures = ringClosures[node].filter(c => !consumed.has(c.other));
      closures.sort((p, q) => getSym(p.other).localeCompare(getSym(q.other)) || p.other - q.other);
      for (const c of closures) {
        out += bondPref(c.bt) + c.digit;
        if (!isRing || i < nodes.length - 1) consumed.add(c.other);
      }

      // Collect branches
      const branches = adj[node].filter(e => e.to !== parent[node] && !consumed.has(e.to) && !nodes.includes(e.to));
      branches.sort((a, b) => getSym(a.to).localeCompare(getSym(b.to)) || a.to - b.to);
      for (const { to: ch, bt } of branches) {
        const branchNodes = [ch];
        let cur = ch;
        let curParent = node;
        while (true) {
          const children = adj[cur].filter(e => e.to !== curParent && !consumed.has(e.to) && !nodes.includes(e.to));
          if (children.length !== 1 || children[0].bt !== 0 || getSym(children[0].to) !== getSym(cur)) break;
          curParent = cur;
          cur = children[0].to;
          branchNodes.push(cur);
        }
        const branchStr = formatStructure(branchNodes);
        if (branchStr) {
          const hash = hashBranch(ch, node);
          branchGroups.set(hash, (branchGroups.get(hash) || []).concat([{ str: branchStr, bt }]));
        }
        for (const n of branchNodes) consumed.add(n);
      }
    }

    // Append grouped branches
    for (const [hash, branches] of [...branchGroups.entries()].sort()) {
      if (branches.length === 1 && branches[0].bt === 0 && !branches[0].str.match(/[=\(\)]/)) {
        out += branches[0].str;
      } else {
        const branchStr = branches.map(b => bondPref(b.bt) + b.str).join("");
        out += branches.length > 1 ? `(${branchStr})${branches.length}` : `(${branchStr})`;
      }
    }

    return out;
  }

  // --- generate notation
  let mainStr = formatStructure(maxChain, isRing);

  // Add remaining unconsumed nodes
  const remaining = [];
  for (let i = 0; i < N; i++) {
    if (!consumed.has(i)) {
      const component = [i];
      let cur = i;
      while (true) {
        const children = adj[cur].filter(e => !consumed.has(e.to) && e.bt === 0 && getSym(e.to) === getSym(cur));
        if (children.length !== 1) break;
        cur = children[0].to;
        component.push(cur);
      }
      const compStr = formatStructure(component);
      if (compStr) remaining.push(compStr);
      for (const n of component) consumed.add(n);
    }
  }
  mainStr += remaining.join("");

  // Final pass: compress runs and simplify
  function compressRuns(str) {
    const breakers = new Set(["=", "≡", "(", ")", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    let out = "";
    let i = 0;
    while (i < str.length) {
      if (breakers.has(str[i])) {
        out += str[i];
        i++;
        continue;
      }
      let currentSym = "";
      let currentCount = 0;
      while (i < str.length && !breakers.has(str[i])) {
        let j = i + 1;
        while (j < str.length && /[a-z]/.test(str[j])) j++;
        const sym = str.slice(i, j);
        i = j;
        let countStr = "";
        while (i < str.length && /\d/.test(str[i])) {
          countStr += str[i];
          i++;
        }
        const count = countStr ? parseInt(countStr) : 1;
        if (currentSym && currentSym === sym) {
          currentCount += count;
        } else {
          if (currentSym) {
            out += currentSym + (currentCount > 1 ? String(currentCount) : "");
          }
          currentSym = sym;
          currentCount = count;
        }
      }
      if (currentSym) {
        out += currentSym + (currentCount > 1 ? String(currentCount) : "");
      }
    }
    // Simplify single atom parentheses and remove "1"
    return out.replace(/\((\w+)\)/g, '$1').replace(/1(?=\D|$)/g, "");
  }

  mainStr = compressRuns(mainStr);
  return mainStr || "[X]";
}

function getNodeColor(n) {
  const en = Chemical.extractEN(n.type);
  const charge = n.charge || 0;
  const r = Math.min(1, en / 4 + (charge > 0 ? charge * 0.2 : 0));
  const g = Math.min(1, Chemical.extractValence(n.type) / 4);
  const b = Math.min(
    1,
    Chemical.extractRadius(n.type) / 2.5 + (charge < 0 ? -charge * 0.2 : 0),
  );
  return [r, g, b];
}

function getLabel(chem, n) {
  const usedValence = Chemical.getUsedValence(n, chem.edges);
  const en = Chemical.extractEN(n.type);
  const typeIndex = Math.floor(en * 10) % 26;
  return {
    type:
      String.fromCharCode(65 + typeIndex) +
      String.fromCharCode(97 + (n.type % 26)),
    valence: Chemical.extractValence(n.type),
    usedValence,
    charge: n.charge || 0,
  };
}

function toggleLabels() {
  showLabels.value = !showLabels.value;
  for (let i = 0; i < chemicals.value.length; i++) {
    if (chemicals.value[i] instanceof Chemical) {
      updateChemicalMesh(groups[i], chemicals.value[i]);
    }
  }
}

function reindexMoleculeIds() {
  chemicals.value = chemicals.value.filter(
    (c) =>
      c instanceof Chemical &&
      c.nodes.length >= 1 &&
      c.nodes.every((n) => n && n.atomId !== undefined),
  );
  chemicals.value.forEach((c, i) => (c.id = i));
}

function addChemicalToScene(chem) {
  if (
    !(chem instanceof Chemical) ||
    chem.nodes.length < 1 ||
    chem.nodes.some((n) => !n || n.atomId === undefined)
  )
    return;
  const group = new THREE.Group();
  updateChemicalMesh(group, chem);
  placeGroupNearOrigin(group);
  scene.add(group);
  groups.push(group);
  chemicals.value.push(chem);
  rebuildAtomIndex();
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: g.nodes,
        links: g.links,
        params: {
          chargeStrength: -1,
          chargeDistanceMax: 20,
          linkDistance: 18,
          linkStrength: 1,
          centerStrength: 0,
          gravityStrength: 0.00000000001,
          alpha: 1.2,
        },
      },
    });
    clearTimeout(simulationTimeout);
    simulationTimeout = setTimeout(() => {
      worker.value.postMessage({ type: "stop" });
    }, 10000);
  }
}

function splitAndAdd(chem) {
  if (
    !(chem instanceof Chemical) ||
    chem.nodes.length < 1 ||
    chem.nodes.some((n) => !n || n.atomId === undefined)
  )
    return;
  const frags = chem.getFragmentsFromGraph(chem.nodes, chem.edges);
  frags.forEach((frag, idx) => {
    const newChem = Chemical.fromFragment(idx, chem.nodes, frag, chem.edges);
    if (newChem instanceof Chemical && newChem.nodes.length >= 1) {
      addChemicalToScene(newChem);
    }
  });
  reindexMoleculeIds();
}

function generateChemical() {
  const chem = new Chemical(chemicals.value.length, []);
  chem.generateRandom(4 + (chemicals.value.length % 3));
  splitAndAdd(chem);
}

function addTenChemicals() {
  for (let i = 0; i < 10; i++) {
    const chem = new Chemical(chemicals.value.length, []);
    chem.generateRandom(4 + (chemicals.value.length % 3));
    splitAndAdd(chem);
  }
}

function reactAllCompatible() {
  const chemList = chemicals.value.filter(
    (c) =>
      c instanceof Chemical &&
      c.nodes.length >= 1 &&
      c.nodes.every((n) => n && n.atomId !== undefined),
  );
  const reactedPairs = new Set();
  const pairs = [];

  // Find all compatible pairs
  for (let i = 0; i < chemList.length; i++) {
    for (let j = i + 1; j < chemList.length; j++) {
      if (chemList[i].canReactWith(chemList[j], env.value)) {
        pairs.push([chemList[i], chemList[j], i, j]);
      }
    }
  }

  // Sort pairs by potential bond energy to maximize reactions
  pairs.sort((a, b) => {
    const [chem1A, chem2A] = a;
    const [chem1B, chem2B] = b;
    const scoreA = Math.max(
      ...chem1A.nodes.map((n1) =>
        chem2A.nodes
          .map((n2) => Chemical.bondEnergy(n1, n2))
          .reduce((max, e) => Math.max(max, e), 0),
      ),
    );
    const scoreB = Math.max(
      ...chem1B.nodes.map((n1) =>
        chem2B.nodes
          .map((n2) => Chemical.bondEnergy(n1, n2))
          .reduce((max, e) => Math.max(max, e), 0),
      ),
    );
    return scoreB - scoreA;
  });

  // Process reactions
  const toRemove = new Set();
  const productsAll = [];
  for (const [chem1, chem2, idx1, idx2] of pairs) {
    if (toRemove.has(idx1) || toRemove.has(idx2)) continue;
    const reactiveNodes1 = chem1.nodes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => Chemical.getUnsaturatedSlots(n, chem1.edges) > 0);
    const reactiveNodes2 = chem2.nodes
      .map((n, i) => ({ n, i: i + chem1.nodes.length }))
      .filter(({ n }) => Chemical.getUnsaturatedSlots(n, chem2.edges) > 0);
    const bondPairs = [];
    for (const n1 of reactiveNodes1) {
      for (const n2 of reactiveNodes2) {
        if (n1 && n2 && n1.i !== n2.i && n1.n && n2.n) {
          const energy = Chemical.bondEnergy(n1.n, n2.n);
          const enDiff = Math.abs(
            Chemical.extractEN(n1.n.type) - Chemical.extractEN(n2.n.type),
          );
          if (energy > 0.3 && enDiff < 2.0) {
            bondPairs.push({ n1: n1.i, n2: n2.i, score: energy });
          }
        }
      }
    }
    if (bondPairs.length === 0) continue;
    bondPairs.sort((a, b) => b.score - a.score);
    const instructions = [];
    for (let i = 0; i < Math.min(2, bondPairs.length); i++) {
      instructions.push({
        code: OPCODES.FORM_BOND,
        params: {
          srcId: bondPairs[i].n1,
          dstId: bondPairs[i].n2,
          bondType: bondPairs[i].score > 0.7 ? 1 : 0,
        },
      });
    }
    const { products, bondsFormed, bondsBroken } = chem1.reactWith(
      chem2,
      env.value,
    );
    toRemove.add(idx1);
    toRemove.add(idx2);
    productsAll.push({ products, bondsFormed, bondsBroken, idx1, idx2 });
  }

  // Remove reacted chemicals
  const sortedToRemove = Array.from(toRemove).sort((a, b) => b - a);
  sortedToRemove.forEach((i) => {
    const group = groups[i];
    if (group) {
      while (group.children.length) {
        const child = group.children[0];
        group.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
      scene.remove(group);
      groups.splice(i, 1);
    }
    chemicals.value.splice(i, 1);
  });

  // Add products to scene
  for (const { products } of productsAll) {
    const main = products.sort((a, b) => b.nodes.length - a.nodes.length)[0];
    if (
      main instanceof Chemical &&
      main.nodes.length >= 1 &&
      main.nodes.every((n) => n && n.atomId !== undefined)
    ) {
      addChemicalToScene(main);
    }
    for (const p of products.slice(1)) {
      if (
        p instanceof Chemical &&
        p.nodes.length >= 1 &&
        p.nodes.every((n) => n && n.atomId !== undefined)
      ) {
        addChemicalToScene(p);
      }
    }
  }

  reindexMoleculeIds();
  rebuildAtomIndex();

  // Update simulation
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: g.nodes,
        links: g.links,
        params: {
          chargeStrength: -1,
          chargeDistanceMax: 20,
          linkDistance: 18,
          linkStrength: 1,
          centerStrength: 0,
          gravityStrength: 0.00000000001,
          alpha: 1.2,
        },
      },
    });
    clearTimeout(simulationTimeout);
    simulationTimeout = setTimeout(() => {
      worker.value.postMessage({ type: "stop" });
    }, 10000);
  }
}

function reactCompatible() {
  if (chemicals.value.length < 2) {
    const chemList = chemicals.value.filter(
      (c) => c instanceof Chemical && c.nodes.length >= 1,
    );
    if (chemList.length === 0) return;
    chemList.sort((a, b) => b.nodes.length - a.nodes.length);
    const chem = chemList[0];
    if (chem.nodes.length < 2) return;
    const idx = chemicals.value.findIndex((c) => c === chem);
    const { products, bondsFormed, bondsBroken } = chem.reactWith(
      new Chemical(-1),
      env.value,
    );
    const group = groups[idx];
    if (group) {
      while (group.children.length) {
        const child = group.children[0];
        group.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
      scene.remove(group);
      groups.splice(idx, 1);
    }
    chemicals.value.splice(idx, 1);
    const main = products.sort((a, b) => b.nodes.length - a.nodes.length)[0];
    if (main && main.nodes.length >= 1) addChemicalToScene(main);
    const byproducts = products
      .slice(1)
      .filter((p) => p && p.nodes.length >= 1);
    byproducts.forEach((bp) => addChemicalToScene(bp));
    reindexMoleculeIds();
    reactionDetails.value = {
      chem1: idx,
      chem2: "self",
      mainProductId: main
        ? chemicals.value.find((c) => c === main)?.id ?? null
        : null,
      mainProductAtoms: main ? main.nodes.length : 0,
      byproducts: byproducts.map((bp) => ({
        id: bp.id,
        atoms: bp.nodes.length,
      })),
      bondsFormed,
      bondsBroken,
      energy: bondsFormed * 0.4 - bondsBroken * 0.2,
    };
    reactionPanel.value = !!main && main.nodes.length >= 1;
    rebuildAtomIndex();
    if (worker.value) {
      const g = buildGlobalGraph();
      worker.value.postMessage({
        type: "update",
        data: {
          nodes: g.nodes,
          links: g.links,
          params: {
            chargeStrength: -1,
            chargeDistanceMax: 20,
            linkDistance: 18,
            linkStrength: 1,
            centerStrength: 0,
            gravityStrength: 0.00000000001,
            alpha: 1.2,
          },
        },
      });
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        worker.value.postMessage({ type: "stop" });
      }, 10000);
    }
    return;
  }
  const chemList = chemicals.value.filter(
    (c) =>
      c instanceof Chemical &&
      c.nodes.length >= 1 &&
      c.nodes.every((n) => n && n.atomId !== undefined),
  );
  let chem1 = null,
    chem2 = null;
  for (let i = 0; i < chemList.length; i++) {
    for (let j = i + 1; j < chemList.length; j++) {
      if (
        chemList[i] &&
        chemList[j] &&
        chemList[i].canReactWith(chemList[j], env.value)
      ) {
        chem1 = chemList[i];
        chem2 = chemList[j];
        break;
      }
    }
    if (chem1 && chem2) break;
  }
  if (!chem1 || !chem2) return;
  const idx1 = chemicals.value.findIndex((c) => c === chem1);
  const idx2 = chemicals.value.findIndex((c) => c === chem2);
  if (idx1 === -1 || idx2 === -1) return;
  const instructions = [];
  const reactiveNodes1 = chem1.nodes
    .map((n, i) => ({ n, i }))
    .filter(({ n }) => Chemical.getUnsaturatedSlots(n, chem1.edges) > 0);
  const reactiveNodes2 = chem2.nodes
    .map((n, i) => ({ n, i: i + chem1.nodes.length }))
    .filter(({ n }) => Chemical.getUnsaturatedSlots(n, chem2.edges) > 0);
  const bondPairs = [];
  for (const n1 of reactiveNodes1) {
    for (const n2 of reactiveNodes2) {
      if (n1 && n2 && n1.i !== n2.i && n1.n && n2.n) {
        const energy = Chemical.bondEnergy(n1.n, n2.n);
        const enDiff = Math.abs(
          Chemical.extractEN(n1.n.type) - Chemical.extractEN(n2.n.type),
        );
        if (energy > 0.3 && enDiff < 2.0) {
          bondPairs.push({ n1: n1.i, n2: n2.i, score: energy });
        }
      }
    }
  }
  bondPairs.sort((a, b) => b.score - a.score);
  for (let i = 0; i < Math.min(2, bondPairs.length); i++) {
    instructions.push({
      code: OPCODES.FORM_BOND,
      params: {
        srcId: bondPairs[i].n1,
        dstId: bondPairs[i].n2,
        bondType: bondPairs[i].score > 0.7 ? 1 : 0,
      },
    });
  }
  const { products, bondsFormed, bondsBroken } = chem1.reactWith(
    chem2,
    env.value,
  );
  const toRemove = [idx1, idx2].sort((a, b) => b - a);
  toRemove.forEach((i) => {
    const group = groups[i];
    if (group) {
      while (group.children.length) {
        const child = group.children[0];
        group.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
      scene.remove(group);
      groups.splice(i, 1);
    }
    chemicals.value.splice(i, 1);
  });
  const main = products.sort((a, b) => b.nodes.length - a.nodes.length)[0];
  if (
    main instanceof Chemical &&
    main.nodes.length >= 1 &&
    main.nodes.every((n) => n && n.atomId !== undefined)
  ) {
    addChemicalToScene(main);
  }
  const byproducts = [];
  for (const p of products.slice(1)) {
    if (
      p instanceof Chemical &&
      p.nodes.length >= 1 &&
      p.nodes.every((n) => n && n.atomId !== undefined)
    ) {
      addChemicalToScene(p);
      byproducts.push(p);
    }
  }
  reindexMoleculeIds();
  reactionDetails.value = {
    chem1: idx1,
    chem2: idx2,
    mainProductId:
      main && main instanceof Chemical
        ? chemicals.value.find((c) => c === main)?.id ?? null
        : null,
    mainProductAtoms: main && main instanceof Chemical ? main.nodes.length : 0,
    byproducts: byproducts.map((bp) => ({ id: bp.id, atoms: bp.nodes.length })),
    bondsFormed,
    bondsBroken,
    energy: bondsFormed * 0.4 - bondsBroken * 0.2,
  };
  reactionPanel.value = !!main && main.nodes.length >= 1;
  rebuildAtomIndex();
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: g.nodes,
        links: g.links,
        params: {
          chargeStrength: -1,
          chargeDistanceMax: 20,
          linkDistance: 18,
          linkStrength: 1,
          centerStrength: 0,
          gravityStrength: 0.00000000001,
          alpha: 1.2,
        },
      },
    });
    clearTimeout(simulationTimeout);
    simulationTimeout = setTimeout(() => {
      worker.value.postMessage({ type: "stop" });
    }, 10000);
  }
}

function cleanEverything() {
  while (groups.length) {
    const group = groups[0];
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    scene.remove(group);
    groups.splice(0, 1);
  }
  chemicals.value = [];
  reactionPanel.value = false;
  rebuildAtomIndex();
  if (worker.value)
    worker.value.postMessage({
      type: "update",
      data: { nodes: [], links: [] },
    });
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  labelRenderer.render(scene, camera);
  renderer.render(scene, camera);
}
</script>

<style>
.btn {
  background-color: #4caf50;
  color: white;
  padding: 5px 10px;
  border: none;
  cursor: pointer;
  border-radius: 6px;
}
.btn[disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
.label {
  font-size: 10px;
  color: #fff;
  padding: 2px 6px;
}
.label2d {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(17, 24, 39, 0.8);
  color: #fff;
  position: relative;
  top: -25px;
  white-space: nowrap;
}
.label2d sub {
  font-size: 8px;
  vertical-align: sub;
}
.atom-label {
  font-size: 10px;
  line-height: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  top: 5px;
  gap: 2px;
}
.type-container {
  padding: 2px 4px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.charge-indicator {
  font-size: 8px;
  line-height: 8px;
}
.valence-dots {
  display: flex;
  gap: 2px;
  background: none;
}
.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  border-color: #aaa;
  border-width: 1px;
  background: #000;
}
.dot.filled {
  background: #aaa;
}
.slider {
  accent-color: #4caf50;
}
</style>
