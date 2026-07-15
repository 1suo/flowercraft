<template>
  <div ref="container" class="chemical-3d-preview w-full h-full relative overflow-hidden">
    <div v-if="loading" class="absolute inset-0 flex items-center justify-center text-[10px] capitalize font-normal text-white/40">
      Loading...
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical } from "../../flower/chemical.js";

const props = defineProps({
  chemical: { type: Object, default: null },
  chemicals: { type: Array, default: () => [] },
  showLabels: { type: Number, default: 2 },
  enablePhysics: { type: Boolean, default: true },
  cameraDistance: { type: Number, default: null },
  enableControls: { type: Boolean, default: true }
});

const emit = defineEmits(['ready', 'physics-update']);

const container = ref(null);
const loading = ref(true);
let scene, camera, renderer, labelRenderer, controls;
let frameId = null;
let worker = null;
let mainGroup = null;
const atomIndex = new Map();

function nodePosition(node, index, total) {
  if (Number.isFinite(node?.x) && Number.isFinite(node?.y) && Number.isFinite(node?.z)) {
    return { x: node.x, y: node.y, z: node.z };
  }
  const angle = (index / Math.max(1, total)) * Math.PI * 2;
  const shell = 1 + (index % 3) * 0.35;
  return {
    x: Math.cos(angle) * shell * 2,
    y: Math.sin(angle) * shell * 2,
    z: ((index % 2) - 0.5) * 0.8,
  };
}

function initThree() {
  if (!container.value) return;

  const width = container.value.clientWidth;
  const height = container.value.clientHeight;
  if (width === 0 || height === 0) {
    nextTick(initThree);
    return;
  }

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 2000);
  camera.position.set(0, 30, 60);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.value.appendChild(renderer.domElement);

  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(width, height);
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enabled = props.enableControls;

  if (props.enablePhysics) {
    initWorker();
  }

  loading.value = false;
  updateScene();
  animate();
  emit('ready', { scene, camera, renderer, labelRenderer, controls });
}

function initWorker() {
  if (worker) worker.terminate();
  worker = new Worker(new URL("../../flower/chemworker.js", import.meta.url), { type: "module" });
  
  let simulationTimeout = null;
  let ticksSinceLastUpdate = 0;
  let lastPositions = new Map();
  
  worker.onmessage = (e) => {
    const { type, nodes } = e.data || {};
    if (type === "tick" && Array.isArray(nodes)) {
      // Check if positions changed significantly
      let moved = false;
      for (const wn of nodes) {
        const last = lastPositions.get(wn.id);
        if (last) {
          const dist = Math.hypot(wn.x - last.x, wn.y - last.y, wn.z - last.z);
          if (dist > 0.001) {
            moved = true;
            break;
          }
        }
        lastPositions.set(wn.id, { x: wn.x, y: wn.y, z: wn.z });
      }
      
      if (!moved) {
        ticksSinceLastUpdate++;
        if (ticksSinceLastUpdate > 30) {
          // Stable for 30 ticks, stop simulation
          if (worker) worker.postMessage({ type: "stop" });
          return;
        }
      } else {
        ticksSinceLastUpdate = 0;
      }
      
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc && !isNaN(wn.x) && !isNaN(wn.y) && !isNaN(wn.z)) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      updatePositions();
      
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        if (worker) worker.postMessage({ type: "stop" });
      }, 10000);
      
      emit('physics-update', nodes);
    } else if (type === "end") {
      // Simulation settled
      clearTimeout(simulationTimeout);
      ticksSinceLastUpdate = 0;
      lastPositions.clear();
    }
  };
}

function createMoleculeGroup(chem) {
  const group = new THREE.Group();
  if (!chem || !chem.nodes || chem.nodes.length === 0) return group;

  const pos = new Float32Array(chem.nodes.length * 3);
  const col = new Float32Array(chem.nodes.length * 3);

  chem.nodes.forEach((n, i) => {
    const localPosition = nodePosition(n, i, chem.nodes.length);
    pos[i * 3] = localPosition.x;
    pos[i * 3 + 1] = localPosition.y;
    pos[i * 3 + 2] = localPosition.z;
    const [r, g, b] = Chemical.getNodeColor(n);
    col[i * 3] = r;
    col[i * 3 + 1] = g;
    col[i * 3 + 2] = b;
  });

  const pG = new THREE.BufferGeometry();
  pG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pG.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Points(pG, new THREE.PointsMaterial({
    vertexColors: true,
    size: 0.6,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9
  })));

  if (chem.edges && chem.edges.length) {
    const bG = new THREE.BufferGeometry();
    bG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bG.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    
    // Color bonds based on electronegativity difference
    const bondColors = new Float32Array(chem.edges.length * 6);
    chem.edges.forEach((edge, i) => {
      const [a, b] = edge;
      const nodeA = chem.nodes[a];
      const nodeB = chem.nodes[b];
      const enDiff = Math.abs(
        Chemical.extractEN(nodeA.type) - Chemical.extractEN(nodeB.type)
      );
      const color = enDiff > 0.5 ? [1, 0.5, 0.5] : [1, 1, 1];
      bondColors[i * 6] = color[0];
      bondColors[i * 6 + 1] = color[1];
      bondColors[i * 6 + 2] = color[2];
      bondColors[i * 6 + 3] = color[0];
      bondColors[i * 6 + 4] = color[1];
      bondColors[i * 6 + 5] = color[2];
    });
    bG.setAttribute("color", new THREE.Float32BufferAttribute(bondColors, 3));
    
    group.add(new THREE.LineSegments(bG, new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9
    })));
  }

  return group;
}

function updateMeshInGroup(molGroup, mol) {
  if (!mol || !molGroup || !mol.nodes || mol.nodes.length < 1) return;

  while (molGroup.children.length) {
    const child = molGroup.children[0];
    molGroup.remove(child);
    if (child instanceof CSS2DObject) {
      if (child.element?.parentNode) child.element.parentNode.removeChild(child.element);
    }
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }

  const pos = new Float32Array(mol.nodes.length * 3);
  const col = new Float32Array(mol.nodes.length * 3);

  mol.nodes.forEach((n, i) => {
    const localPosition = nodePosition(n, i, mol.nodes.length);
    pos[i * 3] = localPosition.x;
    pos[i * 3 + 1] = localPosition.y;
    pos[i * 3 + 2] = localPosition.z;
    const [r, g, b] = Chemical.getNodeColor(n);
    col[i * 3] = r;
    col[i * 3 + 1] = g;
    col[i * 3 + 2] = b;
  });

  const pG = new THREE.BufferGeometry();
  pG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pG.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const points = new THREE.Points(pG, new THREE.PointsMaterial({
    vertexColors: true,
    size: 0.6,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9
  }));
  molGroup.add(points);

  if (mol.edges && mol.edges.length) {
    const bG = new THREE.BufferGeometry();
    bG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bG.setIndex(mol.edges.map(e => [e[0], e[1]]).flat());
    
    // Color bonds based on electronegativity difference
    const bondColors = new Float32Array(mol.edges.length * 6);
    mol.edges.forEach((edge, i) => {
      const [a, b] = edge;
      const nodeA = mol.nodes[a];
      const nodeB = mol.nodes[b];
      const enDiff = Math.abs(
        Chemical.extractEN(nodeA.type) - Chemical.extractEN(nodeB.type)
      );
      const color = enDiff > 0.5 ? [1, 0.5, 0.5] : [1, 1, 1];
      bondColors[i * 6] = color[0];
      bondColors[i * 6 + 1] = color[1];
      bondColors[i * 6 + 2] = color[2];
      bondColors[i * 6 + 3] = color[0];
      bondColors[i * 6 + 4] = color[1];
      bondColors[i * 6 + 5] = color[2];
    });
    bG.setAttribute("color", new THREE.Float32BufferAttribute(bondColors, 3));
    
    const lines = new THREE.LineSegments(bG, new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9
    }));
    molGroup.add(lines);
  }

  if (props.showLabels === 1) {
    // Show topology notation and stats at molecule center
    const center = { x: 0, y: 0, z: 0 };
    mol.nodes.forEach((n, index) => {
      const localPosition = nodePosition(n, index, mol.nodes.length);
      center.x += localPosition.x;
      center.y += localPosition.y;
      center.z += localPosition.z;
    });
    center.x /= mol.nodes.length;
    center.y /= mol.nodes.length;
          center.z /= mol.nodes.length;
    
        const notation = mol.generateRationalNotation(0);
        const props_data = mol.deriveMolecularProperties();    
    const div = document.createElement("div");
    div.className = "molecule-topology-label";
    div.innerHTML = `
      <div class="px-2 py-1 rounded-lg bg-black/70 border border-white/15 backdrop-blur-sm text-[8px] text-white shadow-lg">
        <div class="font-mono text-primary-400 mb-0.5">${notation}</div>
                <div class="flex gap-2 text-[7px] text-gray-400">
                    <span>M:${props_data.mass.toFixed(1)}</span>
                    <span>R:${props_data.reactivity.toFixed(2)}</span>
                    <span>A:${props_data.acidity.toFixed(2)}</span>
                  </div>      </div>
    `;
    
    const lbl = new CSS2DObject(div);
    lbl.position.set(center.x, center.y, center.z);
    molGroup.add(lbl);
  } else if (props.showLabels === 2) {
    // Show full atom labels with valence dots
    mol.nodes.forEach((n, index) => {
      const labelData = mol.getAtomLabel(n);
      const div = document.createElement("div");
      div.className = "atom-label";
      
      const [r, g, b] = Chemical.getNodeColor(n);
      div.innerHTML = `<div class="type-container" style="background-color: rgba(${r * 255}, ${g * 255}, ${b * 255}, 0.7); color: ${(r * 0.299 + g * 0.587 + b * 0.114 > 0.5) ? '#000' : '#fff'}"><span>${labelData.type}</span></div><div class="valence-dots">${Array(labelData.valence).fill().map((_, dI) => `<span class="dot ${dI < labelData.usedValence ? 'filled' : ''}"></span>`).join('')}</div>`;
      
      const lbl = new CSS2DObject(div);
      const localPosition = nodePosition(n, index, mol.nodes.length);
      lbl.position.set(localPosition.x, localPosition.y, localPosition.z);
      molGroup.add(lbl);
    });
  }
}

function updatePositions() {
  if (!mainGroup) return;

  const chemList = props.chemicals.length > 0 ? props.chemicals : (props.chemical ? [props.chemical] : []);

  mainGroup.children.forEach((molGroup, i) => {
    const mol = chemList[i];
    if (!mol) return;

    molGroup.children.forEach(child => {
      if (child instanceof THREE.Points || child instanceof THREE.LineSegments) {
        const posAttr = child.geometry.getAttribute('position');
        if (posAttr) {
          mol.nodes.forEach((n, nodeIdx) => {
            posAttr.setXYZ(nodeIdx, n.x || 0, n.y || 0, n.z || 0);
          });
          posAttr.needsUpdate = true;
        }
      }
    });
    
    // Update labels separately - they're added AFTER points and lines
    const labels = molGroup.children.filter(c => c instanceof CSS2DObject);
    labels.forEach((lbl, labelIdx) => {
      if (mol.nodes[labelIdx]) {
        const n = mol.nodes[labelIdx];
        lbl.position.set(n.x || 0, n.y || 0, n.z || 0);
      }
    });
  });
}

function updateScene() {
  if (!scene) return;

  if (mainGroup) {
    mainGroup.children.forEach(g => {
      g.children.forEach(c => {
        if (c instanceof CSS2DObject) {
          if (c.element?.parentNode) c.element.parentNode.removeChild(c.element);
        }
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      });
    });
    scene.remove(mainGroup);
  }

  mainGroup = new THREE.Group();
  scene.add(mainGroup);
  atomIndex.clear();

  const chemList = props.chemicals.length > 0 ? props.chemicals : (props.chemical ? [props.chemical] : []);

  chemList.forEach((chem) => {
    if (!chem || !(chem instanceof Chemical)) return;
    const g = createMoleculeGroup(chem);
    
    // Add labels directly to the group
    if (props.showLabels === 1) {
      // Show topology notation and stats at molecule center
      const center = { x: 0, y: 0, z: 0 };
      chem.nodes.forEach((n, index) => {
        const localPosition = nodePosition(n, index, chem.nodes.length);
        center.x += localPosition.x;
        center.y += localPosition.y;
        center.z += localPosition.z;
      });
      center.x /= chem.nodes.length;
      center.y /= chem.nodes.length;
      center.z /= chem.nodes.length;

      const notation = chem.generateRationalNotation(0);
      const props_data = chem.deriveMolecularProperties();
      
      const div = document.createElement("div");
      div.className = "molecule-topology-label";
      div.innerHTML = `
        <div class="px-2 py-1 rounded-lg bg-black/70 border border-white/15 backdrop-blur-sm text-[8px] text-white shadow-lg">
          <div class="font-mono text-primary-400 mb-0.5">${notation}</div>
          <div class="flex gap-2 text-[7px] text-gray-400">
            <span>M:${props_data.mass.toFixed(1)}</span>
            <span>R:${props_data.reactivity.toFixed(2)}</span>
            <span>A:${props_data.acidity.toFixed(2)}</span>
          </div>
        </div>
      `;
      
      const lbl = new CSS2DObject(div);
      lbl.position.set(center.x, center.y, center.z);
      g.add(lbl);
    } else if (props.showLabels === 2) {
      // Show full atom labels with valence dots
      chem.nodes.forEach((n, index) => {
        const labelData = chem.getAtomLabel(n);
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
        const [r, gr, b] = Chemical.getNodeColor(n);
        div.style.backgroundColor = "transparent";
        const typeContainer = div.querySelector(".type-container");
        typeContainer.style.backgroundColor = `rgba(${r * 255}, ${gr * 255}, ${
          b * 255
        }, 0.7)`;
        typeContainer.style.color =
          r * 0.299 + gr * 0.587 + b * 0.114 > 0.5 ? "#000" : "#fff";
        
        const lbl = new CSS2DObject(div);
        const localPosition = nodePosition(n, index, chem.nodes.length);
        lbl.position.set(localPosition.x, localPosition.y, localPosition.z);
        g.add(lbl);
      });
    }
    
    mainGroup.add(g);

    chem.nodes.forEach((n) => {
      if (n && n.atomId !== undefined) {
        atomIndex.set(n.atomId, n);
      }
    });
  });

  if (props.cameraDistance !== null && camera) {
    camera.position.z = props.cameraDistance;
  }

  if (props.enablePhysics && worker) {
    updatePhysics();
  }
}

function updatePhysics(alpha = 1.0) {
  if (!worker) return;

  const nodes = [];
  const links = [];

  const chemList = props.chemicals.length > 0 ? props.chemicals : (props.chemical ? [props.chemical] : []);

  chemList.forEach(chem => {
    if (!(chem instanceof Chemical) || !chem.nodes || chem.nodes.length < 1) return;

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
          mass: 1.0
        });
      }
    }

    if (chem.edges) {
      for (const [s, t] of chem.edges) {
        const sn = chem.nodes[s];
        const tn = chem.nodes[t];
        if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
          links.push({ source: sn.atomId, target: tn.atomId });
        }
      }
    }
  });

  worker.postMessage({ type: "init", data: { nodes, links, alpha } });
}

function refreshMeshes() {
  if (!mainGroup) return;

  const chemList = props.chemicals.length > 0 ? props.chemicals : (props.chemical ? [props.chemical] : []);

  mainGroup.children.forEach((g, i) => {
    const mol = chemList[i];
    if (mol) {
      updateMeshInGroup(g, mol);
    }
  });
}

function animate() {
  frameId = requestAnimationFrame(animate);
  if (controls) controls.update();
  if (renderer && scene && camera) renderer.render(scene, camera);
  if (labelRenderer && scene && camera) labelRenderer.render(scene, camera);
}

defineExpose({
  updateScene,
  updatePhysics,
  updatePositions,
  refreshMeshes,
  getScene: () => scene,
  getCamera: () => camera
});

onMounted(() => {
  initThree();
});

onUnmounted(() => {
  cancelAnimationFrame(frameId);
  if (worker) worker.terminate();
  if (renderer) renderer.dispose();
  if (labelRenderer && labelRenderer.domElement.parentNode) {
    labelRenderer.domElement.parentNode.removeChild(labelRenderer.domElement);
  }
  if (controls) controls.dispose();
});

watch(() => props.chemical, () => {
  updateScene();
}, { deep: true });

watch(() => props.chemicals, () => {
  updateScene();
}, { deep: true });

watch(() => props.showLabels, () => {
  if (mainGroup) {
    refreshMeshes();
  }
});
</script>

<style>
.atom-label {
  font-size: 10px;
  line-height: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  top: 5px;
  gap: 2px;
  pointer-events: none;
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
</style>
