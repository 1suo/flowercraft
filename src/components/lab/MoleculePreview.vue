<template>
  <div ref="container" class="molecule-preview w-full h-full relative overflow-hidden bg-black/40 rounded-xl">
    <div v-if="loading" class="absolute inset-0 flex items-center justify-center text-[10px] capitalize font-black text-white/40">
      Loading...
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical } from "../../flower/chemical.js";

const props = defineProps({
  chemical: { type: Object, required: true }
});

const container = ref(null);
const loading = ref(true);
let scene, camera, renderer, labelRenderer, controls;
let frameId = null;

const initThree = () => {
  if (!container.value) return;

  const width = container.value.clientWidth;
  const height = container.value.clientHeight;
  if (width === 0 || height === 0) {
    requestAnimationFrame(initThree);
    return;
  }

  scene = new THREE.Scene();
  
  camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
  camera.position.z = 10;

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

  const ambientLight = new THREE.AmbientLight(0xffffff, 1.2);
  scene.add(ambientLight);

  updateMolecule();
  loading.value = false;
  animate();
};

const updateMolecule = () => {
  if (!scene || !props.chemical) return;

  // Clear scene
  while(scene.children.length > 0){
    const child = scene.children[0];
    if (child.isCSS2DObject) {
       scene.remove(child);
       continue;
    }
    if (child.children) {
      child.children.forEach(c => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      });
    }
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
    scene.remove(child); 
  }
  
  const group = new THREE.Group();
  const chem = props.chemical;
  const meshData = chem.getMeshData();
  
  // Ensure positions are not all zero (simple force-directed layout if they are)
  const nodes = meshData.nodes.map((n, i) => ({
    ...n,
    x: n.x || (Math.random() - 0.5) * 10,
    y: n.y || (Math.random() - 0.5) * 10,
    z: n.z || (Math.random() - 0.5) * 10,
    vx: 0, vy: 0, vz: 0
  }));

  // Simple internal force-directed simulation (20 ticks)
  const links = meshData.edges;
  for (let t = 0; t < 50; t++) {
    links.forEach(l => {
      const source = nodes[l.a];
      const target = nodes[l.b];
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dz = target.z - source.z;
      const dist = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;
      const force = (dist - 2) * 0.1;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      const fz = (dz / dist) * force;
      source.vx += fx; source.vy += fy; source.vz += fz;
      target.vx -= fx; target.vy -= fy; target.vz -= fz;
    });
    nodes.forEach(n1 => {
      nodes.forEach(n2 => {
        if (n1 === n2) return;
        const dx = n2.x - n1.x;
        const dy = n2.y - n1.y;
        const dz = n2.z - n1.z;
        const dist = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;
        if (dist < 5) {
          const force = -1 / (dist * dist);
          n1.vx += (dx / dist) * force;
          n1.vy += (dy / dist) * force;
          n1.vz += (dz / dist) * force;
        }
      });
      n1.x += n1.vx; n1.y += n1.vy; n1.z += n1.vz;
      n1.vx *= 0.5; n1.vy *= 0.5; n1.vz *= 0.5;
    });
  }

  // Calculate center
  let cx = 0, cy = 0, cz = 0;
  nodes.forEach(n => {
    cx += n.x; cy += n.y; cz += n.z;
  });
  cx /= nodes.length; cy /= nodes.length; cz /= nodes.length;

  // Atoms (Points)
  const nodeGeometry = new THREE.BufferGeometry();
  const positions = new Float32Array(nodes.length * 3);
  const colors = new Float32Array(nodes.length * 3);
  
  nodes.forEach((n, i) => {
    positions[i * 3] = n.x - cx;
    positions[i * 3 + 1] = n.y - cy;
    positions[i * 3 + 2] = n.z - cz;
    
    const [r, g, b] = Chemical.getNodeColor(n);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;

    // Atom Labels
    const labelData = chem.getAtomLabel(chem.nodes[i]);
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
              `<span class="dot 
                ${ 
                  i < (labelData.usedValence || 0) ? "filled" : ""
                }"></span>`,
          )
          .join("")}
      </div>
    `;
    const [cr, cg, cb] = Chemical.getNodeColor(n);
    div.style.backgroundColor = "transparent";
    const typeContainer = div.querySelector(".type-container");
    typeContainer.style.backgroundColor = `rgba(${cr * 255}, ${cg * 255},
      ${cb * 255},
      0.7)`;
    typeContainer.style.color =
      cr * 0.299 + cg * 0.587 + cb * 0.114 > 0.5 ? "#000" : "#fff";
    
    const label = new CSS2DObject(div);
    label.position.set(n.x - cx, n.y - cy, n.z - cz);
    group.add(label);
  });

  nodeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  nodeGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  
  const nodeMaterial = new THREE.PointsMaterial({
    vertexColors: true,
    sizeAttenuation: true,
    size: 0.6,
    transparent: true,
    opacity: 0.9
  });
  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  group.add(points);

  // Bonds
  if (links.length > 0) {
    const bondGeometry = new THREE.BufferGeometry();
    const bondPositions = new Float32Array(links.length * 2 * 3);
    links.forEach((l, i) => {
      const a = nodes[l.a];
      const b = nodes[l.b];
      bondPositions[i * 6] = a.x - cx;
      bondPositions[i * 6 + 1] = a.y - cy;
      bondPositions[i * 6 + 2] = a.z - cz;
      bondPositions[i * 6 + 3] = b.x - cx;
      bondPositions[i * 6 + 4] = b.y - cy;
      bondPositions[i * 6 + 5] = b.z - cz;
    });
    bondGeometry.setAttribute("position", new THREE.Float32BufferAttribute(bondPositions, 3));
    const bondMaterial = new THREE.LineBasicMaterial({ 
      color: 0xffffff, 
      transparent: true, 
      opacity: 0.3 
    });
    const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
    group.add(lines);
  }

  scene.add(group);
  
  // Adjust camera distance
  const maxDim = Math.max(...nodes.map(n => Math.sqrt((n.x-cx)**2 + (n.y-cy)**2 + (n.z-cz)**2)));
  camera.position.z = Math.max(5, maxDim * 2.5);
};

const animate = () => {
  frameId = requestAnimationFrame(animate);
  if (controls) controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
};

onMounted(() => {
  initThree();
});

onUnmounted(() => {
  cancelAnimationFrame(frameId);
  if (renderer) renderer.dispose();
  if (labelRenderer) labelRenderer.domElement.remove();
  if (controls) controls.dispose();
});

watch(() => props.chemical, updateMolecule);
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
