<template>
  <section class="primitive-preview" :aria-label="`${label} topology reference`">
    <div class="preview-heading">
      <span>Reference</span>
      <strong>{{ label }}</strong>
      <small :title="openingSummary">{{ openingSummary }}</small>
    </div>
    <div ref="viewport" class="preview-viewport">
      <canvas ref="canvas"></canvas>
      <span v-if="renderError" class="preview-error">Preview unavailable</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { addFlowerStudioLights } from '../../flower/flowerRenderProfile.js';
import { createFlowerSurfaceMaterial } from '../../flower/flowerSurfaceMaterial.js';

type TopologyOpening = {
  id?: string;
  role: 'inlet' | 'outlet';
  edgeId?: string | null;
  loopKey?: string | null;
  sourceVertexCount?: number;
  vertexIndices: number[];
};

type TopologyReference = {
  family: string;
  shapeFamily?: string;
  sourceFaceCount?: number;
  sourceVertexCount?: number;
  densityRatio?: number;
  shapeFit?: {
    fitScore?: number;
    evidence?: string;
  };
  topologyQuality?: {
    minimumTriangleQuality?: number;
    excessAbsoluteCharge?: number;
  };
  nodes: number[][];
  indices: number[];
  openings: TopologyOpening[];
};

const props = defineProps<{
  reference: TopologyReference;
  label: string;
}>();

const viewport = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const renderError = ref(false);
const openingSummary = computed(() => {
  const openings = props.reference?.openings || [];
  const inputs = openings.filter((opening) => opening.role === 'inlet').length;
  const outputs = openings.filter((opening) => opening.role === 'outlet').length;
  const faces = Math.floor((props.reference?.indices?.length || 0) / 3);
  const sourceFaces = Math.max(0, Math.round(props.reference?.sourceFaceCount || 0));
  const density = sourceFaces && sourceFaces !== faces
    ? `${faces}/${sourceFaces} tri`
    : `${faces} tri`;
  const fitScore = Number(props.reference?.shapeFit?.fitScore);
  const fit = Number.isFinite(fitScore) ? ` · ${Math.round(fitScore * 100)}% shape` : '';
  const ringContract = openings.length
    ? ` · rings ${openings.map((opening) => (
        `${opening.vertexIndices.length}/${opening.sourceVertexCount || opening.vertexIndices.length}`
      )).join(',')}`
    : '';
  const minimumQuality = Number(props.reference?.topologyQuality?.minimumTriangleQuality);
  const quality = Number.isFinite(minimumQuality)
    ? ` · qmin ${minimumQuality.toFixed(2)}`
    : '';
  const excessCharge = Number(props.reference?.topologyQuality?.excessAbsoluteCharge);
  const defects = Number.isFinite(excessCharge)
    ? ` · excess ${Math.round(excessCharge)}`
    : '';
  return `${density} · ${inputs} in · ${outputs} out${ringContract}${quality}${defects}${fit}`;
});

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let controls: OrbitControls | null = null;
let primitiveGroup: THREE.Group | null = null;
let resizeObserver: ResizeObserver | null = null;
let animationFrame = 0;

function disposeObject(object: THREE.Object3D) {
  object.traverse((child: any) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((material: THREE.Material) => material.dispose());
    else child.material?.dispose?.();
  });
}

function clearPrimitive() {
  if (!scene || !primitiveGroup) return;
  scene.remove(primitiveGroup);
  disposeObject(primitiveGroup);
  primitiveGroup = null;
}

function rebuildPrimitive() {
  if (!scene || !camera || !controls) return;
  clearPrimitive();
  const reference = props.reference;
  if (!reference?.nodes?.length || reference.indices.length < 3) {
    renderError.value = true;
    return;
  }

  renderError.value = false;
  const positions = reference.nodes.flatMap((point) => [
    Number(point[0]) || 0,
    Number(point[1]) || 0,
    Number(point[2]) || 0,
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const color = new THREE.Color(0x8fd8c7);
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      Array.from({ length: reference.nodes.length }, () => color.toArray()).flat(),
      3,
    ),
  );
  geometry.setAttribute(
    'alpha',
    new THREE.Float32BufferAttribute(Array(reference.nodes.length).fill(1), 1),
  );
  geometry.setIndex(reference.indices);
  geometry.computeVertexNormals();

  primitiveGroup = new THREE.Group();
  const surface = new THREE.Mesh(geometry, createFlowerSurfaceMaterial());
  primitiveGroup.add(surface);

  const edges = new THREE.LineSegments(
    new THREE.WireframeGeometry(geometry),
    new THREE.LineBasicMaterial({ color: 0x31544f, transparent: true, opacity: 0.34 }),
  );
  primitiveGroup.add(edges);

  for (const opening of reference.openings || []) {
    const points = opening.vertexIndices
      .map((index) => reference.nodes[index])
      .filter(Boolean)
      .map((point) => new THREE.Vector3(point[0], point[1], point[2]));
    if (points.length < 3) continue;
    points.push(points[0].clone());
    const loop = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({
        color: opening.role === 'inlet' ? 0xf5ad33 : 0x31b9e8,
      }),
    );
    primitiveGroup.add(loop);
  }

  const bounds = new THREE.Box3().setFromObject(primitiveGroup);
  const center = bounds.getCenter(new THREE.Vector3());
  primitiveGroup.position.sub(center);
  scene.add(primitiveGroup);

  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(0.5, size.length() * 0.5);
  camera.position.set(radius * 1.55, radius * 1.15, radius * 1.8);
  camera.near = Math.max(0.01, radius / 100);
  camera.far = radius * 20;
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.minDistance = radius * 0.8;
  controls.maxDistance = radius * 5;
  controls.update();
}

function resize() {
  if (!renderer || !camera || !viewport.value) return;
  const width = Math.max(1, viewport.value.clientWidth);
  const height = Math.max(1, viewport.value.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function animate() {
  controls?.update();
  renderer?.render(scene!, camera!);
  animationFrame = requestAnimationFrame(animate);
}

onMounted(() => {
  if (!canvas.value || !viewport.value) return;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas.value,
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    addFlowerStudioLights(scene, camera);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.55;
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(viewport.value);
    resize();
    rebuildPrimitive();
    animate();
  } catch {
    renderError.value = true;
  }
});

watch(() => props.reference, rebuildPrimitive, { deep: true });

onUnmounted(() => {
  cancelAnimationFrame(animationFrame);
  resizeObserver?.disconnect();
  controls?.dispose();
  clearPrimitive();
  renderer?.dispose();
  renderer = null;
  scene = null;
  camera = null;
  controls = null;
});
</script>

<style scoped>
.primitive-preview {
  @apply border-y border-white/15 bg-black/90;
}

.preview-heading {
  @apply grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-0.5 px-2 py-1.5;
}

.preview-heading span {
  @apply text-[9px] uppercase text-dark-400;
}

.preview-heading strong {
  @apply min-w-0 truncate text-[10px] font-normal text-white;
}

.preview-heading small {
  @apply col-span-2 min-w-0 truncate text-[9px] text-dark-400;
}

.preview-viewport {
  @apply relative aspect-[16/10] w-full overflow-hidden bg-white/[0.025];
}

.preview-viewport canvas {
  @apply block h-full w-full cursor-grab touch-none active:cursor-grabbing;
}

.preview-error {
  @apply absolute inset-0 flex items-center justify-center text-[9px] uppercase text-dark-400;
}
</style>
