<template>
  <div ref="container" class="w-full h-full relative"></div>
</template>

<script setup>
import { ref, watch, onMounted, onUnmounted, nextTick } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { Chemical } from '../flower/chemical';

const props = defineProps({
  chemicals: { type: Array, default: () => [] }, // Array of Chemical instances
  enablePhysics: { type: Boolean, default: true },
  showLabels: { type: Number, default: 0 }, // 0=off, 1=short, 2=full
  cameraDistance: { type: Number, default: 60 }
});

const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
let mainGroup = null;
let worker = null;
const atomIndex = new Map();

function initThree() {
  if (!container.value) return;
  const w = container.value.clientWidth, h = container.value.clientHeight;
  if (w === 0 || h === 0) { nextTick(() => initThree()); return; }
  
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, w/h, 0.1, 2000);
  camera.position.set(0, props.cameraDistance * 0.5, props.cameraDistance);
  
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.value.appendChild(renderer.domElement);
  
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);
  
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  
  refreshScene();
  animate();
}

function animate() {
  if (!renderer || !scene || !camera) return;
  requestAnimationFrame(animate);
  controls?.update();
  renderer?.render(scene, camera);
  labelRenderer?.render(scene, camera);
}

function onResize() {
  if (!container.value || !renderer || !camera) return;
  const w = container.value.clientWidth, h = container.value.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  labelRenderer?.setSize(w, h);
}

function createMoleculeGroup(chem) {
  const group = new THREE.Group();
  if (!chem.nodes.length) return group;
  
  const pos = new Float32Array(chem.nodes.length * 3);
  const col = new Float32Array(chem.nodes.length * 3);
  
  chem.nodes.forEach((n, i) => {
    if (n.x === undefined || n.y === undefined || n.z === undefined) {
      n.x = (Math.random()-0.5)*5;
      n.y = (Math.random()-0.5)*5;
      n.z = (Math.random()-0.5)*5;
    }
    pos[i*3] = n.x;
    pos[i*3+1] = n.y;
    pos[i*3+2] = n.z;
    const [r,g,b] = Chemical.getNodeColor(n);
    col[i*3] = r;
    col[i*3+1] = g;
    col[i*3+2] = b;
    
    if (props.showLabels > 0) {
      const labelData = chem.getAtomLabel(n);
      const div = document.createElement("div");
      div.className = "atom-label";
      if (props.showLabels === 2) {
        div.innerHTML = `<div class="type-container" style="background-color: rgba(${r*255}, ${g*255}, ${b*255}, 0.7); color: ${(r*0.299 + g*0.587 + b*0.114 > 0.5) ? '#000' : '#fff'}"><span>${labelData.type}</span></div><div class="valence-dots">${Array(labelData.valence).fill().map((_, dI) => `<span class="dot ${dI < labelData.usedValence ? 'filled' : ''}"></span>`).join('')}</div>`;
      } else {
        div.innerHTML = `<div class="px-1.5 py-0.5 rounded-md bg-black/60 border border-white/10 text-[9px] font-normal text-primary-500">${labelData.type}</div>`;
      }
      const lbl = new CSS2DObject(div);
      lbl.position.set(n.x, n.y, n.z);
      group.add(lbl);
    }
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
  
  if (chem.edges.length) {
    const bG = new THREE.BufferGeometry();
    bG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bG.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    group.add(new THREE.LineSegments(bG, new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.3
    })));
  }
  
  return group;
}

function updateMeshInGroup(molGroup, mol) {
  if (!mol || !mol.nodes.length || !molGroup) return;
  
  molGroup.children.forEach(child => {
    if (child.isPoints && child.geometry) {
      const pos = child.geometry.attributes.position;
      mol.nodes.forEach((n, i) => {
        pos.array[i*3] = n.x || 0;
        pos.array[i*3+1] = n.y || 0;
        pos.array[i*3+2] = n.z || 0;
      });
      pos.needsUpdate = true;
      child.geometry.computeBoundingSphere();
    } else if (child.isLineSegments && child.geometry) {
      const pos = child.geometry.attributes.position;
      mol.nodes.forEach((n, i) => {
        pos.array[i*3] = n.x || 0;
        pos.array[i*3+1] = n.y || 0;
        pos.array[i*3+2] = n.z || 0;
      });
      pos.needsUpdate = true;
    } else if (child instanceof CSS2DObject) {
      const nodeIdx = molGroup.children.filter(c => c instanceof CSS2DObject).indexOf(child);
      if (mol.nodes[nodeIdx]) {
        child.position.set(mol.nodes[nodeIdx].x, mol.nodes[nodeIdx].y, mol.nodes[nodeIdx].z);
      }
    }
  });
}

function refreshScene() {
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
  
  props.chemicals.forEach((chem) => {
    if (chem instanceof Chemical && chem.nodes.length > 0) {
      const g = createMoleculeGroup(chem);
      mainGroup.add(g);
      
      chem.nodes.forEach(n => {
        if (n && n.atomId !== undefined) {
          atomIndex.set(n.atomId, n);
        }
      });
    }
  });
  
  if (props.enablePhysics) {
    updatePhysics();
  }
}

function initWorker() {
  if (!props.enablePhysics) return;
  if (worker) worker.terminate();
  
  worker = new Worker(new URL("../flower/chemworker.js", import.meta.url), { type: "module" });
  let simulationTimeout = null;
  
  worker.onmessage = (e) => {
    const { type, nodes } = e.data || {};
    if (type === "tick" && Array.isArray(nodes)) {
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc && !isNaN(wn.x) && !isNaN(wn.y) && !isNaN(wn.z)) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      
      if (mainGroup) {
        mainGroup.children.forEach((g, i) => {
          const mol = props.chemicals[i];
          if (mol) updateMeshInGroup(g, mol);
        });
      }
      
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        if (worker) worker.postMessage({ type: "stop" });
      }, 10000);
    }
  };
}

function updatePhysics() {
  if (!props.enablePhysics || !worker) return;
  
  const nodes = [];
  const links = [];
  
  props.chemicals.forEach(chem => {
    if (!(chem instanceof Chemical) || chem.nodes.length < 1) return;
    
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
    
    for (const [s, t] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({
          source: sn.atomId,
          target: tn.atomId
        });
      }
    }
  });
  
  worker.postMessage({ type: "init", data: { nodes, links } });
}

watch(() => props.chemicals, () => {
  refreshScene();
}, { deep: true });

watch(() => props.showLabels, () => {
  refreshScene();
});

onMounted(() => {
  nextTick(() => {
    initThree();
    if (props.enablePhysics) {
      initWorker();
    }
  });
  window.addEventListener("resize", onResize);
});

onUnmounted(() => {
  window.removeEventListener("resize", onResize);
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (renderer) {
    container.value?.removeChild(renderer.domElement);
    renderer.dispose();
  }
  if (labelRenderer) {
    container.value?.removeChild(labelRenderer.domElement);
  }
});

defineExpose({ refreshScene, updatePhysics });
</script>

<style scoped>
.atom-label {
  font-size: 11px;
  user-select: none;
  pointer-events: none;
}

.type-container {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 900;
  min-width: 20px;
}

.valence-dots {
  display: flex;
  gap: 2px;
  margin-top: 2px;
  justify-content: center;
}

.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.3);
  background: transparent;
}

.dot.filled {
  background: rgba(255,255,255,0.8);
}
</style>
