<template>
  <section class="garden-page">
    <div class="garden-toolbar">
      <button :class="{ active: view === 'active' }" @click="view = 'active'">Growing tips</button>
      <button :class="{ active: view === 'archived' }" @click="view = 'archived'">Archive</button>
      <span>{{ unplacedItems.length }} stored · {{ garden.spotCount }} spots</span>
    </div>

    <div
      ref="viewport"
      class="garden-viewport"
      @pointerdown="beginPointerGesture"
      @pointerup="endPointerGesture"
      @pointercancel="cancelPointerGesture"
    >
      <div v-if="garden.loading" class="garden-state">Loading baked flowers…</div>
      <div v-else-if="garden.error" class="garden-state error">{{ garden.error }}</div>
      <div v-else-if="!visibleItems.length" class="garden-state">
        {{ view === 'active' ? 'Open a grown flower in Lab, then return here to bake it into the garden.' : 'No archived flowers.' }}
      </div>
    </div>

    <article v-if="selected || selectedSlot !== null" class="garden-card">
      <div v-if="selected">
        <span>{{ selected.protection }}</span>
        <strong>Generation {{ selected.generation }}</strong>
        <small>{{ selected.cellCount }} cells · age {{ selected.age }} · {{ selected.bakedMesh.triangleCount }} faces</small>
      </div>
      <div v-else>
        <span>{{ buySelected ? 'Expansion cell' : `Spot ${Number(selectedSlot) + 1}` }}</span>
        <strong>{{ buySelected ? `${garden.spotPrice} coins` : 'Empty hanging cell' }}</strong>
        <small>{{ buySelected ? 'Purchase another permanent display spot.' : 'Choose a flower from storage.' }}</small>
      </div>
      <div class="garden-actions">
        <button v-if="buySelected" class="open" :disabled="busy || mainStore.coins < garden.spotPrice" @click="buySelectedSpot">Buy spot</button>
        <template v-else-if="!selected">
          <select v-model="storageNodeId" aria-label="Stored flower">
            <option value="">Storage</option>
            <option v-for="item in unplacedItems" :key="item.nodeId" :value="item.nodeId">G{{ item.generation }} · age {{ item.age }}</option>
          </select>
          <button class="open" :disabled="busy || !storageNodeId" @click="placeStoredFlower">Place</button>
        </template>
        <template v-else>
        <button class="open" :disabled="busy" @click="openSelected"><FlaskConical :size="15" /> Lab</button>
        <button :disabled="busy" @click="unplaceSelected">Store</button>
        <button
          v-if="selected.protection === 'local'"
          class="danger"
          :disabled="busy"
          @click="confirmAction('delete')"
        ><Trash2 :size="15" /> {{ pendingAction === 'delete' ? 'Confirm' : 'Delete' }}</button>
        <button v-else :disabled="busy" @click="confirmAction(selected.status === 'archived' ? 'restore' : 'archive')">
          <ArchiveRestore :size="15" />
          {{ pendingAction ? 'Confirm' : (selected.status === 'archived' ? 'Restore' : 'Archive') }}
        </button>
        </template>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ArchiveRestore, FlaskConical, Trash2 } from 'lucide-vue-next';
import { decodeBakedMesh } from '../flower/bakedMesh.js';
import { createFlowerEdgeMaterial, createFlowerSurfaceMaterial } from '../flower/flowerSurfaceMaterial.js';
import { useGardenStore } from '../store/gardenStore.js';
import { useStore } from '../store/index.js';
import { useUiStore } from '../store/uiStore';

const emit = defineEmits<{ openLab: [nodeId: string] }>();
const garden = useGardenStore();
const ui = useUiStore();
const mainStore = useStore();
const viewport = ref<HTMLElement | null>(null);
const view = ref<'active' | 'archived'>('active');
const selected = ref<any>(null);
const selectedSlot = ref<number | null>(null);
const buySelected = ref(false);
const storageNodeId = ref('');
const pendingAction = ref('');
const busy = ref(false);
const visibleItems = computed<any[]>(() => garden.items.filter((item: any) => item.status === view.value));
const unplacedItems = computed<any[]>(() => garden.items.filter((item: any) => item.status === 'active' && (item.slotIndex === null || item.slotIndex === undefined)));

let scene: THREE.Scene | null = null;
let camera: THREE.OrthographicCamera | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let controls: OrbitControls | null = null;
let flowerGroup: THREE.Group | null = null;
let resizeObserver: ResizeObserver | null = null;
let animationFrame = 0;
let cameraYaw = Math.PI / 4;
let targetCameraYaw = Math.PI / 4;
let gestureStart: { id: number; x: number; y: number } | null = null;
let multiPointerGesture = false;
const activePointers = new Set<number>();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

const disposeGroup = () => {
  if (!flowerGroup) return;
  flowerGroup.traverse((object: any) => {
    object.geometry?.dispose?.();
    if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose?.());
    else object.material?.dispose?.();
  });
  scene?.remove(flowerGroup);
  flowerGroup = null;
};

const updateCamera = () => {
  if (!camera || !viewport.value) return;
  const width = Math.max(1, viewport.value.clientWidth);
  const height = Math.max(1, viewport.value.clientHeight);
  const count = Math.max(1, view.value === 'active' ? garden.spotCount + 1 : visibleItems.value.length);
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const extent = Math.max(6, columns * 2.8, rows * 2.8);
  const aspect = width / height;
  camera.left = -extent * aspect;
  camera.right = extent * aspect;
  camera.top = extent;
  camera.bottom = -extent;
  camera.updateProjectionMatrix();
  renderer?.setSize(width, height, false);
  if (renderer && scene) renderer.render(scene, camera);
};

const rebuildScene = () => {
  if (!scene) return;
  disposeGroup();
  flowerGroup = new THREE.Group();
  const items = visibleItems.value;
  const cellCount = view.value === 'active' ? garden.spotCount + 1 : items.length;
  const columns = Math.max(1, Math.ceil(Math.sqrt(cellCount)));
  const rows = Math.max(1, Math.ceil(cellCount / columns));
  Array.from({ length: cellCount }).forEach((_, itemIndex) => {
    try {
      const isBuyCell = view.value === 'active' && itemIndex === garden.spotCount;
      const item: any = view.value === 'active'
        ? items.find((candidate: any) => candidate.slotIndex === itemIndex)
        : items[itemIndex];
      const column = itemIndex % columns;
      const row = Math.floor(itemIndex / columns);
      const x = (column - (columns - 1) / 2) * 4.5 + (row % 2 ? 0.65 : 0);
      const z = (row - (rows - 1) / 2) * 4.5;
      const y = ((itemIndex * 7) % 3) * 0.38;
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(3.25, 0.48, 3.25),
        new THREE.MeshStandardMaterial({ color: isBuyCell ? 0x182018 : (item ? 0x0b1b14 : 0x08100d), roughness: 0.86, metalness: 0.12 }),
      );
      cell.position.set(x, y, z);
      cell.castShadow = true;
      cell.receiveShadow = true;
      cell.userData.item = item || null;
      cell.userData.spotIndex = isBuyCell ? garden.spotCount : itemIndex;
      cell.userData.buySpot = isBuyCell;
      flowerGroup?.add(cell);
      if (!item) return;
      const baked = decodeBakedMesh(item.bakedMesh);
      const geometry = new THREE.BufferGeometry();
      const positions = baked.positions.slice();
      const box = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(positions, 3));
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const scale = 2.7 / Math.max(1e-4, size.x, size.y, size.z);
      let minY = Infinity;
      for (let index = 0; index < positions.length; index += 3) {
        positions[index] = (positions[index] - center.x) * scale;
        positions[index + 1] = (positions[index + 1] - center.y) * scale;
        positions[index + 2] = (positions[index + 2] - center.z) * scale;
        minY = Math.min(minY, positions[index + 1]);
      }
      for (let index = 1; index < positions.length; index += 3) positions[index] -= minY;
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(baked.colors, 3));
      geometry.setAttribute('alpha', new THREE.BufferAttribute(baked.alphas, 1));
      geometry.setIndex(new THREE.BufferAttribute(baked.indices, 1));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, createFlowerSurfaceMaterial());
      mesh.position.set(x, y + 0.34, z);
      mesh.renderOrder = 1;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.userData.item = item;
      mesh.userData.windBase = positions.slice();
      mesh.userData.windMinY = 0;
      mesh.userData.windHeight = Math.max(0.001, size.y * scale);
      mesh.userData.windPhase = itemIndex * 1.71;
      flowerGroup?.add(mesh);

      const edgePositions: number[] = [];
      const edgeColors: number[] = [];
      const edgeAlphas: number[] = [];
      const edgeVertices: number[] = [];
      const edgeLifts: number[] = [];
      const seenEdges = new Set<string>();
      for (let index = 0; index < baked.indices.length; index += 3) {
        const triangle = [baked.indices[index], baked.indices[index + 1], baked.indices[index + 2]];
        for (const [start, end] of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]]) {
          const key = start < end ? `${start}:${end}` : `${end}:${start}`;
          if (seenEdges.has(key)) continue;
          seenEdges.add(key);
          for (const vertex of [start, end]) {
            edgeVertices.push(vertex);
            edgeLifts.push(0, 0, 0);
            edgePositions.push(
              positions[vertex * 3],
              positions[vertex * 3 + 1],
              positions[vertex * 3 + 2],
            );
            edgeColors.push(baked.edgeColors[vertex * 3], baked.edgeColors[vertex * 3 + 1], baked.edgeColors[vertex * 3 + 2]);
            edgeAlphas.push(baked.edgeAlphas[vertex]);
          }
        }
      }
      const edgeGeometry = new THREE.BufferGeometry();
      edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
      edgeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3));
      edgeGeometry.setAttribute('alpha', new THREE.Float32BufferAttribute(edgeAlphas, 1));
      const edges = new THREE.LineSegments(edgeGeometry, createFlowerEdgeMaterial());
      edges.position.copy(mesh.position);
      edges.renderOrder = 2;
      edges.userData.item = item;
      edges.userData.windMesh = mesh;
      edges.userData.windVertices = edgeVertices;
      edges.userData.windLifts = edgeLifts;
      flowerGroup?.add(edges);

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(1.48, 1.62, 64),
        new THREE.MeshBasicMaterial({ color: 0x285844, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(x, y + 0.255, z);
      halo.userData.item = item;
      halo.userData.spotHalo = true;
      flowerGroup?.add(halo);
    } catch {
      // Invalid server payloads are omitted; codec validation prevents saving new ones.
    }
  });
  scene.add(flowerGroup);
  updateCamera();
};

const selectAtPointer = (event: PointerEvent) => {
  if (!viewport.value || !camera || !flowerGroup) return;
  const bounds = viewport.value.getBoundingClientRect();
  pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit: any = raycaster.intersectObjects(flowerGroup.children, false)[0]?.object;
  selected.value = hit?.userData?.item || null;
  selectedSlot.value = hit ? Number(hit.userData.spotIndex ?? hit.userData.item?.slotIndex) : null;
  buySelected.value = Boolean(hit?.userData?.buySpot);
  storageNodeId.value = '';
  pendingAction.value = '';
  flowerGroup.children.forEach((object: any) => {
    if (!object.userData.spotHalo) return;
    object.material.color.setHex(object.userData.item?.nodeId === selected.value?.nodeId ? 0x63f2ae : 0x285844);
    object.material.opacity = object.userData.item?.nodeId === selected.value?.nodeId ? 0.95 : 0.55;
  });
};

const buySelectedSpot = async () => {
  if (busy.value) return;
  busy.value = true;
  try {
    await garden.buySpot();
    buySelected.value = false;
    selectedSlot.value = garden.spotCount - 1;
    ui.addToast({ type: 'success', title: 'Garden expanded', message: 'A new hanging cell is ready.' });
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Spot purchase failed', message: error instanceof Error ? error.message : 'The spot could not be purchased.' });
  } finally { busy.value = false; }
};

const placeStoredFlower = async () => {
  const item: any = garden.items.find((candidate: any) => candidate.nodeId === storageNodeId.value);
  if (!item || selectedSlot.value === null || busy.value) return;
  busy.value = true;
  try {
    await garden.place(item, selectedSlot.value);
    selected.value = { ...item, slotIndex: selectedSlot.value };
    storageNodeId.value = '';
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Placement failed', message: error instanceof Error ? error.message : 'The flower could not be placed.' });
  } finally { busy.value = false; }
};

const unplaceSelected = async () => {
  if (!selected.value || busy.value) return;
  busy.value = true;
  try {
    await garden.place(selected.value, null);
    selected.value = null;
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Storage failed', message: error instanceof Error ? error.message : 'The flower could not be stored.' });
  } finally { busy.value = false; }
};

const beginPointerGesture = (event: PointerEvent) => {
  activePointers.add(event.pointerId);
  if (activePointers.size > 1) multiPointerGesture = true;
  if (activePointers.size === 1 && (event.pointerType !== 'mouse' || event.button === 0)) {
    gestureStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
};

const endPointerGesture = (event: PointerEvent) => {
  const start = gestureStart?.id === event.pointerId ? gestureStart : null;
  const wasMulti = multiPointerGesture;
  activePointers.delete(event.pointerId);
  if (!activePointers.size) multiPointerGesture = false;
  if (!start || wasMulti) { gestureStart = null; return; }
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  gestureStart = null;
  if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.15) {
    targetCameraYaw += dx > 0 ? -Math.PI / 2 : Math.PI / 2;
    return;
  }
  if (Math.hypot(dx, dy) < 9) selectAtPointer(event);
};

const cancelPointerGesture = (event: PointerEvent) => {
  activePointers.delete(event.pointerId);
  if (gestureStart?.id === event.pointerId) gestureStart = null;
  if (!activePointers.size) multiPointerGesture = false;
};

const animateGarden = (now: number) => {
  animationFrame = requestAnimationFrame(animateGarden);
  controls?.update();
  if (camera && controls) {
    const yawDelta = Math.atan2(Math.sin(targetCameraYaw - cameraYaw), Math.cos(targetCameraYaw - cameraYaw));
    cameraYaw += yawDelta * 0.12;
    if (Math.abs(yawDelta) < 0.0005) cameraYaw = targetCameraYaw;
    const offset = camera.position.clone().sub(controls.target);
    const radius = Math.max(0.001, Math.hypot(offset.x, offset.z));
    camera.position.x = controls.target.x + Math.sin(cameraYaw) * radius;
    camera.position.z = controls.target.z + Math.cos(cameraYaw) * radius;
    camera.lookAt(controls.target);
  }
  const seconds = now * 0.001;
  flowerGroup?.children.forEach((object: any) => {
    if (object.isMesh && object.userData.windBase) {
      const base = object.userData.windBase as Float32Array;
      const output = object.geometry.attributes.position.array as Float32Array;
      const minY = object.userData.windMinY;
      const height = object.userData.windHeight;
      const phase = object.userData.windPhase;
      for (let index = 0; index < output.length; index += 3) {
        const t = Math.max(0, Math.min(1, (base[index + 1] - minY) / height));
        const amplitude = 0.018 + 0.085 * t * t;
        const wave = seconds * 0.72 + base[index + 1] * 0.82 + phase;
        output[index] = base[index] + Math.sin(wave) * amplitude;
        output[index + 1] = base[index + 1] + Math.sin(wave * 0.63 + base[index] * 0.35) * amplitude * 0.12;
        output[index + 2] = base[index + 2] + Math.cos(wave * 0.91) * amplitude * 0.58;
      }
      object.geometry.attributes.position.needsUpdate = true;
    } else if (object.isLineSegments && object.userData.windMesh) {
      const source = object.userData.windMesh.geometry.attributes.position.array as Float32Array;
      const output = object.geometry.attributes.position.array as Float32Array;
      const vertices = object.userData.windVertices as number[];
      const lifts = object.userData.windLifts as number[];
      for (let index = 0; index < vertices.length; index++) {
        const vertex = vertices[index];
        output[index * 3] = source[vertex * 3] + lifts[index * 3];
        output[index * 3 + 1] = source[vertex * 3 + 1] + lifts[index * 3 + 1];
        output[index * 3 + 2] = source[vertex * 3 + 2] + lifts[index * 3 + 2];
      }
      object.geometry.attributes.position.needsUpdate = true;
    }
  });
  if (renderer && scene && camera) renderer.render(scene, camera);
};

const openSelected = async () => {
  if (!selected.value || busy.value) return;
  busy.value = true;
  try {
    await garden.openInLab(selected.value);
    emit('openLab', selected.value.nodeId);
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Lab unavailable', message: error instanceof Error ? error.message : 'Flower could not be opened.' });
  } finally { busy.value = false; }
};

const confirmAction = async (action: string) => {
  if (!selected.value || busy.value) return;
  if (pendingAction.value !== action) { pendingAction.value = action; return; }
  busy.value = true;
  try {
    if (action === 'delete') {
      await garden.remove(selected.value);
      ui.addToast({ type: 'warning', title: 'Flower deleted', message: 'The unminted lineage tip was removed.' });
      selected.value = null;
    } else {
      const status = action === 'archive' ? 'archived' : 'active';
      const updated = await garden.setStatus(selected.value, status);
      selected.value = updated;
      ui.addToast({ type: 'success', title: status === 'active' ? 'Flower restored' : 'Flower archived', message: 'Garden layout updated.' });
    }
    pendingAction.value = '';
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Garden action failed', message: error instanceof Error ? error.message : 'Garden could not be updated.' });
  } finally { busy.value = false; }
};

onMounted(async () => {
  if (!viewport.value) return;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#020504');
  scene.fog = new THREE.FogExp2(0x020504, 0.026);
  camera = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.1, 100);
  camera.position.set(12, 10, 12);
  camera.lookAt(0, 1, 0);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  viewport.value.appendChild(renderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.enableRotate = false;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.minZoom = 0.65;
  controls.maxZoom = 2.8;
  controls.target.set(0, 1, 0);
  controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  scene.add(new THREE.AmbientLight(0xcccccc, 0.45));
  camera.add(new THREE.PointLight(0xffffff, 0.55, 0, 0));
  scene.add(camera);
  const key = new THREE.DirectionalLight(0xffffff, 0.2);
  key.position.set(6, 12, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 60;
  key.shadow.camera.left = -24;
  key.shadow.camera.right = 24;
  key.shadow.camera.top = 24;
  key.shadow.camera.bottom = -24;
  key.shadow.bias = 0.0006;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(48, 96),
    new THREE.MeshStandardMaterial({ color: 0x030906, roughness: 1, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  scene.add(floor);
  resizeObserver = new ResizeObserver(updateCamera);
  resizeObserver.observe(viewport.value);
  updateCamera();
  try { await garden.load(); } catch {}
  await nextTick();
  rebuildScene();
  animationFrame = requestAnimationFrame(animateGarden);
});

watch([visibleItems, view], () => { selected.value = null; selectedSlot.value = null; buySelected.value = false; pendingAction.value = ''; rebuildScene(); }, { deep: true });

onBeforeUnmount(() => {
  cancelAnimationFrame(animationFrame);
  resizeObserver?.disconnect();
  controls?.dispose();
  disposeGroup();
  renderer?.dispose();
  renderer?.domElement.remove();
});
</script>

<style scoped>
.garden-page { @apply relative h-full min-h-0 flex flex-col bg-void; }
.garden-toolbar { @apply z-10 flex h-11 shrink-0 items-center gap-1 border-b border-white/10 bg-black/80 px-3; }
.garden-toolbar button { @apply rounded-full border border-transparent px-3 py-1.5 font-mono text-[8px] uppercase tracking-wider text-dark-500; }
.garden-toolbar button.active { @apply border-primary-500/20 bg-primary-500/10 text-primary-300; }
.garden-toolbar span { @apply ml-auto font-mono text-[8px] uppercase text-dark-600; }
.garden-viewport { @apply relative min-h-0 flex-1 overflow-hidden; touch-action: none; }
.garden-viewport :deep(canvas) { @apply absolute inset-0 h-full w-full; }
.garden-state { @apply absolute inset-0 z-10 flex items-center justify-center p-8 text-center font-mono text-xs text-dark-500 pointer-events-none; }
.garden-state.error { @apply text-red-300; }
.garden-card { @apply absolute bottom-3 left-3 right-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-primary-500/15 bg-black/85 p-3 backdrop-blur-xl; box-shadow: 0 18px 50px rgb(0 0 0 / 0.48), inset 0 1px rgb(255 255 255 / 0.04); }
.garden-card > div:first-child { @apply min-w-0; }
.garden-card span { @apply font-mono text-[7px] uppercase tracking-wider text-primary-400; }
.garden-card strong { @apply block truncate font-mono text-xs font-normal text-white; }
.garden-card small { @apply mt-1 block font-mono text-[8px] text-dark-500; }
.garden-actions { @apply flex shrink-0 gap-1; }
.garden-actions button { @apply flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 font-mono text-[8px] uppercase text-dark-300 disabled:opacity-40; }
.garden-actions select { @apply h-9 max-w-36 rounded-lg border border-white/10 bg-black px-2 font-mono text-[8px] text-dark-300; }
.garden-actions button.open { @apply border-primary-500/20 bg-primary-500/10 text-primary-300; }
.garden-actions button.danger { @apply border-red-500/20 bg-red-500/10 text-red-300; }
@media (max-width: 520px) { .garden-card { @apply items-end; } .garden-actions { @apply flex-col; } }
</style>
