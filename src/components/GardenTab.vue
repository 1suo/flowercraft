<template>
  <section class="garden-page">
    <div
      ref="viewport"
      class="garden-viewport"
      @pointerdown="beginPointerGesture"
      @pointerup="endPointerGesture"
      @pointercancel="cancelPointerGesture"
    >
      <div v-if="garden.loading" class="garden-state">Loading baked flowers…</div>
      <div v-else-if="garden.error" class="garden-state error">{{ garden.error }}</div>
      <div class="slot-labels">
        <div v-for="badge in badges" :key="badge.nodeId" class="slot-badge" :class="{ expanded: selected?.nodeId === badge.nodeId }" :style="{ transform: `translate3d(${badge.x}px, ${badge.y}px, 0) translate(-50%, 12px)`, visibility: badge.visible ? 'visible' : 'hidden' }" @pointerdown.stop @pointerup.stop @click.stop="selectBadge(badge)">
          <span class="badge-stat" :title="`Age ${badge.age} of ${badge.targetAge}`"><Clock3 :size="11" aria-hidden="true" /><b>Age {{ badge.age }}/{{ badge.targetAge }}</b></span>
          <span v-if="badge.pollenActive" class="badge-stat" :title="`${badge.pendingPollen} pollen`"><Sparkles :size="11" aria-hidden="true" /><b>Pollen {{ badge.pendingPollen }}</b></span>
          <button v-else class="mint-label" title="Mint DNA to activate pollen" aria-label="Mint DNA to activate pollen" :disabled="!actionsForBadge(badge).mint.enabled || Boolean(lineageStore.mintingProgress)" @click.stop="mintBadge(badge)">
            <span v-if="lineageStore.mintingProgress">{{ lineageStore.mintingProgress.current }}/{{ lineageStore.mintingProgress.total }}</span>
            <Wallet v-else :size="11" aria-hidden="true" />
          </button>
          <span class="badge-stat" :title="`${badge.pendingSeeds} seeds`"><Sprout :size="11" aria-hidden="true" /><b>Seeds {{ badge.pendingSeeds }}</b></span>
          <span v-if="selected?.nodeId === badge.nodeId" class="badge-actions">
            <button type="button" :disabled="busy" @click.stop="openSelected"><FlaskConical :size="12" /> Lab</button>
            <button type="button" class="remove" :disabled="!actionsFor(selected).remove.enabled" @click.stop="requestRemoveSelected"><X :size="12" /> {{ removeConfirm ? 'Reset growth?' : 'Remove' }}</button>
          </span>
        </div>
      </div>
      <div class="lot-controls">
        <button
          v-for="lot in lotControls"
          :key="lot.key"
          class="lot-control"
          :class="lot.kind"
          :style="{ transform: `translate3d(${lot.x}px, ${lot.y}px, 0)`, visibility: lot.visible ? 'visible' : 'hidden' }"
          :disabled="!lotAction(lot).enabled"
          :aria-label="lot.kind === 'buy' ? `Buy Garden spot for ${garden.spotPrice} coins` : `Place a flower in spot ${lot.slotIndex + 1}`"
          @pointerdown.stop
          @pointerup.stop
          @click.stop="lot.kind === 'buy' ? buyLot(lot) : openFreeLot(lot)"
        >
          <template v-if="lot.kind === 'buy'">
            <span class="coin-icon" aria-hidden="true"><i/><i/><i/><i/></span>
            <span>{{ garden.spotPrice }}</span>
          </template>
          <Plus v-else :size="18" />
        </button>
      </div>
      <span v-for="burst in harvestBursts" :key="burst.id" class="harvest-burst" :style="{ left: `${burst.x}px`, top: `${burst.y}px` }">
        <b>{{ burst.pollen || burst.seeds ? `+${burst.pollen}P · +${burst.seeds}S` : 'Resting' }}</b>
        <i v-for="index in 5" :key="index" :style="{ '--wind-x': `${10 + index * 1.5}px`, '--wind-y': `${-12 - index % 3 * 2}px`, '--delay': `${index * 35}ms` }" />
      </span>
    </div>

    <LineageTreeDialog
      :open="treeOpen"
      :nodes="lineageNodes"
      :active-path="lineageStore.displayPath"
      :selected-node-id="lineageStore.selectedNodeId"
      :selectable-node-ids="placeableNodeIds"
      title="Choose a flower"
      subtitle="Tap a grown genotype to place it in this Garden cell"
      @close="treeOpen = false"
      @select="placeLineageNode"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';
import { Clock3, FlaskConical, Plus, Sparkles, Sprout, Wallet, X } from 'lucide-vue-next';
import { decodeBakedMesh } from '../flower/bakedMesh.js';
import { createFlowerEdgeMaterial, createFlowerSurfaceMaterial } from '../flower/flowerSurfaceMaterial.js';
import { addFlowerStudioLights, createFlowerComposer } from '../flower/flowerRenderProfile.js';
import { useGardenStore } from '../store/gardenStore.js';
import { useStore } from '../store/index.js';
import { useLineageStore } from '../store/lineageStore.js';
import { useUiStore } from '../store/uiStore';
import LineageTreeDialog from './lab/LineageTreeDialog.vue';
import { projectGardenActions } from '../contracts/actionState.js';

const emit = defineEmits<{ openLab: [nodeId: string] }>();
const garden = useGardenStore();
const lineageStore = useLineageStore();
const ui = useUiStore();
const mainStore = useStore();
const [tonConnectUI] = useTonConnectUI();
const viewport = ref<HTMLElement | null>(null);
const selected = ref<any>(null);
const selectedSlot = ref<number | null>(null);
const buySelected = ref(false);
const treeOpen = ref(false);
const removeConfirm = ref(false);
const busy = ref(false);
const badges = ref<any[]>([]);
const lotControls = ref<any[]>([]);
const harvestBursts = ref<any[]>([]);
const visibleItems = computed<any[]>(() => garden.items.filter((item: any) => item.status === 'active' && item.slotIndex != null));
const lineageNodes = computed<any[]>(() => Object.values(lineageStore.nodes).map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const placeableNodeIds = computed(() => garden.inventory.filter((item: any) => item.bakedMesh && item.slotIndex == null).map((item: any) => item.nodeId));
const actionsFor = (item: any) => {
  const node: any = item ? lineageStore.nodes[item.nodeId] : null;
  return projectGardenActions({
    busy: busy.value,
    connected: mainStore.authenticated,
    hasFlower: Boolean(item),
    canPlace: Boolean(node?.canPlace ?? item),
    canDelete: Boolean(node?.canDelete),
    canMint: Boolean(node?.canMint),
    walletConnected: Boolean(tonConnectUI?.account?.address),
    coins: mainStore.coins,
    spotPrice: garden.spotPrice,
    harvestable: Boolean((garden.pollenActive(item) ? Number(item?.pendingPollen) || 0 : 0) || Math.min(Number(item?.pendingSeeds) || 0, Number(mainStore.seeds?.used) || 0)),
  });
};
const actionsForBadge = (badge: any) => actionsFor((garden.items as any[]).find((item: any) => item.nodeId === badge?.nodeId));
const lotAction = (lot: any) => lot.kind === 'buy'
  ? projectGardenActions({ busy: busy.value, connected: mainStore.authenticated, coins: mainStore.coins, spotPrice: garden.spotPrice }).buySpot
  : projectGardenActions({ busy: busy.value, connected: mainStore.authenticated, hasFlower: placeableNodeIds.value.length > 0, canPlace: placeableNodeIds.value.length > 0 }).place;

let scene: THREE.Scene | null = null;
let camera: THREE.OrthographicCamera | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let composer: any = null;
let badgeCameraSignature = '';
let controls: OrbitControls | null = null;
let flowerGroup: THREE.Group | null = null;
let resizeObserver: ResizeObserver | null = null;
let animationFrame = 0;
let growthTimer = 0;
let burstSequence = 0;
let gestureStart: { id: number; x: number; y: number } | null = null;
let multiPointerGesture = false;
const activePointers = new Set<number>();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const GARDEN_FLOWER_SCALE = 0.03;

const pyramidPosition = (index: number) => {
  let level = 1;
  let start = 0;
  while (index >= start + level * level) { start += level * level; level += 1; }
  const local = index - start;
  const row = Math.floor(local / level);
  const column = local % level;
  return {
    x: (column - (level - 1) / 2) * 4.5,
    y: 1.8 - (level - 1) * 1.35,
    z: (row - (level - 1) / 2) * 4.5,
    level,
  };
};

const disposeGroup = () => {
  if (!flowerGroup) return;
  flowerGroup.traverse((object: any) => {
    object.geometry?.dispose?.();
    object.material?.map?.dispose?.();
    if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose?.());
    else object.material?.dispose?.();
  });
  scene?.remove(flowerGroup);
  flowerGroup = null;
};

const updateCamera = () => {
  if (!camera || !viewport.value) return;
  badgeCameraSignature = '';
  const width = Math.max(1, viewport.value.clientWidth);
  const height = Math.max(1, viewport.value.clientHeight);
  const count = Math.max(1, garden.spotCount + 1);
  const levels = pyramidPosition(count - 1).level;
  const extent = Math.max(6, levels * 2.8);
  const aspect = width / height;
  camera.left = -extent * aspect;
  camera.right = extent * aspect;
  camera.top = extent;
  camera.bottom = -extent;
  camera.updateProjectionMatrix();
  renderer?.setSize(width, height, false);
  composer?.setSize(width, height);
  if (renderer && scene) composer?.render();
};

const rebuildScene = () => {
  if (!scene) return;
  disposeGroup();
  flowerGroup = new THREE.Group();
  const nextBadges: any[] = [];
  const nextLotControls: any[] = [];
  const items = visibleItems.value;
  const cellCount = garden.spotCount + 1;
  Array.from({ length: cellCount }).forEach((_, itemIndex) => {
    try {
      const isBuyCell = itemIndex === garden.spotCount;
      const item: any = items.find((candidate: any) => candidate.slotIndex === itemIndex);
      const { x, y, z } = pyramidPosition(itemIndex);
      const cellMaterial = new THREE.MeshStandardMaterial({ color: isBuyCell ? 0x1b1914 : (item ? 0x111111 : 0x151515), roughness: 0.9, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(3.25, 0.48, 3.25),
        cellMaterial,
      );
      cell.position.set(x, y, z);
      cell.userData.item = item || null;
      cell.userData.spotIndex = isBuyCell ? garden.spotCount : itemIndex;
      cell.userData.buySpot = isBuyCell;
      flowerGroup?.add(cell);
      const cellOutline = new THREE.LineSegments(
        new THREE.EdgesGeometry(cell.geometry),
        new THREE.LineBasicMaterial({ color: isBuyCell ? 0xb4975a : 0x929292, transparent: true, opacity: 1, depthTest: true }),
      );
      cellOutline.position.copy(cell.position);
      cellOutline.userData = { ...cell.userData };
      flowerGroup?.add(cellOutline);
      if (!item) {
        nextLotControls.push({
          key: isBuyCell ? `buy:${itemIndex}` : `spot:${itemIndex}`,
          kind: isBuyCell ? 'buy' : 'free',
          slotIndex: isBuyCell ? garden.spotCount : itemIndex,
          anchor: new THREE.Vector3(x, y + 0.68, z),
          x: 0,
          y: 0,
          visible: false,
        });
      }
      if (!item) return;
      const targetAge = Math.max(Number(item.targetAge ?? item.age) || 0, 1);
      nextBadges.push({ nodeId: item.nodeId, generation: item.generation, age: Number(item.gardenAge ?? item.age) || 0, targetAge, pollenActive: garden.pollenActive(item), pendingPollen: item.pendingPollen || 0, pendingSeeds: item.pendingSeeds || 0, anchor: new THREE.Vector3(x, y + 0.25, z), x: 0, y: 0, visible: false });
      const baked = decodeBakedMesh(item.bakedMesh);
      const geometry = new THREE.BufferGeometry();
      const positions = baked.positions.slice();
      const box = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(positions, 3));
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      let minY = Infinity;
      for (let index = 0; index < positions.length; index += 3) {
        positions[index] -= center.x;
        positions[index + 2] -= center.z;
        minY = Math.min(minY, positions[index + 1]);
      }
      for (let index = 1; index < positions.length; index += 3) positions[index] -= minY;
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(baked.colors, 3));
      geometry.setAttribute('alpha', new THREE.BufferAttribute(baked.alphas, 1));
      geometry.setIndex(new THREE.BufferAttribute(baked.indices, 1));
      geometry.computeVertexNormals();
      const windPhase = itemIndex * 1.71;
      const wind = { windPhase, windMinY: 0, windHeight: Math.max(1e-4, size.y) };
      const mesh = new THREE.Mesh(geometry, createFlowerSurfaceMaterial(wind));
      mesh.position.set(x, y + 0.34, z);
      mesh.scale.setScalar(GARDEN_FLOWER_SCALE);
      mesh.renderOrder = 1;
      mesh.userData.item = item;
      mesh.userData.isFlower = true;
      mesh.userData.baseScale = GARDEN_FLOWER_SCALE;
      flowerGroup?.add(mesh);

      const edgePositions: number[] = [];
      const edgeColors: number[] = [];
      const edgeAlphas: number[] = [];
      const seenEdges = new Set<string>();
      for (let index = 0; index < baked.indices.length; index += 3) {
        const triangle = [baked.indices[index], baked.indices[index + 1], baked.indices[index + 2]];
        for (const [start, end] of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]]) {
          const key = start < end ? `${start}:${end}` : `${end}:${start}`;
          if (seenEdges.has(key)) continue;
          seenEdges.add(key);
          for (const vertex of [start, end]) {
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
      const edges = new THREE.LineSegments(edgeGeometry, createFlowerEdgeMaterial(wind));
      edges.position.copy(mesh.position);
      edges.scale.copy(mesh.scale);
      edges.renderOrder = 2;
      edges.userData.item = item;
      edges.userData.isFlower = true;
      edges.userData.baseScale = GARDEN_FLOWER_SCALE;
      flowerGroup?.add(edges);
    } catch {
      // Invalid server payloads are omitted; codec validation prevents saving new ones.
    }
  });
  scene.add(flowerGroup);
  badges.value = nextBadges;
  lotControls.value = nextLotControls;
  badgeCameraSignature = '';
  updateCamera();
};

const updateBadges = () => {
  if (!camera || !viewport.value) return;
  const signature = `${camera.position.x.toFixed(4)}:${camera.position.y.toFixed(4)}:${camera.position.z.toFixed(4)}:${camera.zoom.toFixed(4)}:${controls?.target.x.toFixed(4)}:${controls?.target.y.toFixed(4)}:${controls?.target.z.toFixed(4)}`;
  if (signature === badgeCameraSignature) return;
  badgeCameraSignature = signature;
  const width = viewport.value.clientWidth;
  const height = viewport.value.clientHeight;
  const anchorIsVisible = (anchor: THREE.Vector3, projected: THREE.Vector3, ownNodeId: string | null = null) => {
    if (projected.z <= -1 || projected.z >= 1 || Math.abs(projected.x) >= 1 || Math.abs(projected.y) >= 1) return false;
    pointer.set(projected.x, projected.y);
    raycaster.setFromCamera(pointer, camera!);
    const anchorDistance = raycaster.ray.origin.distanceTo(anchor);
    const obstruction = raycaster.intersectObjects(flowerGroup?.children || [], false)
      .find((hit) => hit.object instanceof THREE.Mesh
        && !(ownNodeId && hit.object.userData?.isFlower && hit.object.userData?.item?.nodeId === ownNodeId)
        && hit.distance < anchorDistance - 0.05);
    return !obstruction;
  };
  for (const badge of badges.value) {
    const projected = badge.anchor.clone().project(camera!);
    badge.x = (projected.x * 0.5 + 0.5) * width;
    badge.y = (-projected.y * 0.5 + 0.5) * height;
    badge.visible = camera.zoom >= 0.95 && anchorIsVisible(badge.anchor, projected, badge.nodeId);
  }
  for (const lot of lotControls.value) {
    const projected = lot.anchor.clone().project(camera!);
    lot.x = (projected.x * 0.5 + 0.5) * width - 18;
    lot.y = (-projected.y * 0.5 + 0.5) * height - 18;
    lot.visible = anchorIsVisible(lot.anchor, projected);
  }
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
  treeOpen.value = false;
  removeConfirm.value = false;
};

const selectBadge = (badge: any) => {
  const item: any = garden.items.find((candidate: any) => candidate.nodeId === badge.nodeId) || null;
  selected.value = item;
  selectedSlot.value = item?.slotIndex ?? null;
  buySelected.value = false;
  treeOpen.value = false;
  removeConfirm.value = false;
};

const mintBadge = async (badge: any) => {
  if (busy.value || lineageStore.mintingProgress) return;
  const item: any = garden.items.find((candidate: any) => candidate.nodeId === badge.nodeId);
  if (!item || !actionsFor(item).mint.enabled) return;
  busy.value = true;
  try {
    await garden.openInLab(item);
    await lineageStore.mintSelected(tonConnectUI);
    await garden.load();
    selected.value = garden.items.find((candidate: any) => candidate.nodeId === badge.nodeId) || item;
    ui.addToast({ type: 'success', title: 'DNA minted', message: 'This flower can now produce pollen.' });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Mint failed', message: error instanceof Error ? error.message : 'DNA could not be minted.' });
  } finally { busy.value = false; }
};

const triggerHarvestFeedback = (item: any, event: PointerEvent, pollen: number, seeds: number) => {
  const startedAt = performance.now();
  const until = startedAt + 420;
  flowerGroup?.children.forEach((object: any) => {
    if (object.userData?.item?.nodeId === item.nodeId) Object.assign(object.userData, { jiggleStartedAt: startedAt, jiggleUntil: until });
  });
  navigator.vibrate?.(8);
  try { (window as any).Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light'); } catch {}
  const bounds = viewport.value?.getBoundingClientRect();
  const id = ++burstSequence;
  harvestBursts.value.push({ id, x: event.clientX - (bounds?.left || 0), y: event.clientY - (bounds?.top || 0), pollen, seeds });
  window.setTimeout(() => { harvestBursts.value = harvestBursts.value.filter((burst: any) => burst.id !== id); }, 1_200);
};

const collectAtPointer = async (event: PointerEvent) => {
  if (!viewport.value || !camera || !flowerGroup || busy.value) return;
  const bounds = viewport.value.getBoundingClientRect();
  pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits: any[] = raycaster.intersectObjects(flowerGroup.children, false);
  const flowerHit = hits.find((hit: any) => hit.object?.userData?.isFlower);
  if (!flowerHit) { selectAtPointer(event); return; }
  const item = flowerHit.object.userData.item;
  const beforePollen = garden.pollenActive(item) ? Number(item.pendingPollen) || 0 : 0;
  const beforeSeeds = Number(item.pendingSeeds) || 0;
  const collectibleSeeds = Math.min(beforeSeeds, Number(mainStore.seeds?.used) || 0);
  if (beforePollen <= 0 && collectibleSeeds <= 0) {
    triggerHarvestFeedback(item, event, 0, 0);
    return;
  }
  busy.value = true;
  try {
    const result: any = await garden.collect(item);
    const pollen = Number(result?.pollen ?? beforePollen) || 0;
    const seeds = Number(result?.seeds ?? Math.min(beforeSeeds, Number(mainStore.seeds?.used) || 0)) || 0;
    triggerHarvestFeedback(item, event, pollen, seeds);
    ui.addToast({ type: 'success', title: 'Garden harvest', message: `${pollen} pollen · ${seeds} seed${seeds === 1 ? '' : 's'} collected.` });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Harvest failed', message: error instanceof Error ? error.message : 'Garden resources could not be collected.' });
  } finally { busy.value = false; }
};

const buySelectedSpot = async () => {
  if (!projectGardenActions({ busy: busy.value, connected: mainStore.authenticated, coins: mainStore.coins, spotPrice: garden.spotPrice }).buySpot.enabled) return;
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

const openFreeLot = (lot: any) => {
  selected.value = null;
  selectedSlot.value = Number(lot.slotIndex);
  buySelected.value = false;
  treeOpen.value = true;
  removeConfirm.value = false;
};

const buyLot = async (lot: any) => {
  selected.value = null;
  selectedSlot.value = Number(lot.slotIndex);
  buySelected.value = true;
  const previousCount = garden.spotCount;
  await buySelectedSpot();
  if (garden.spotCount > previousCount) treeOpen.value = true;
};

const placeLineageNode = async (node: any) => {
  const item: any = garden.inventory.find((candidate: any) => candidate.nodeId === node?.id);
  if (!item || selectedSlot.value === null || !actionsFor(item).place.enabled) return;
  busy.value = true;
  try {
    await garden.place(item, selectedSlot.value);
    selected.value = { ...item, slotIndex: selectedSlot.value };
    treeOpen.value = false;
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Placement failed', message: error instanceof Error ? error.message : 'The flower could not be placed.' });
  } finally { busy.value = false; }
};

const requestRemoveSelected = async () => {
  if (!selected.value || !actionsFor(selected.value).remove.enabled) return;
  if (!removeConfirm.value) {
    removeConfirm.value = true;
    ui.addToast({ type: 'warning', title: 'Remove from Garden?', message: 'Removing this flower resets its Garden growth and uncollected output.' });
    return;
  }
  busy.value = true;
  try {
    await garden.resetPlacement(selected.value);
    selected.value = null;
    removeConfirm.value = false;
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Removal failed', message: error instanceof Error ? error.message : 'The flower could not be removed.' });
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
  if (Math.hypot(dx, dy) < 9) void collectAtPointer(event);
};

const cancelPointerGesture = (event: PointerEvent) => {
  activePointers.delete(event.pointerId);
  if (gestureStart?.id === event.pointerId) gestureStart = null;
  if (!activePointers.size) multiPointerGesture = false;
};

const animateGarden = (now: number) => {
  animationFrame = requestAnimationFrame(animateGarden);
  controls?.update();
  const seconds = now * 0.001;
  flowerGroup?.children.forEach((object: any) => {
    const wind = object.material?.userData?.flowerWind;
    if (wind?.time) wind.time.value = seconds;
    if (object.userData?.isFlower) {
      const baseScale = Number(object.userData.baseScale) || GARDEN_FLOWER_SCALE;
      const remaining = Number(object.userData.jiggleUntil) - now;
      const duration = Math.max(1, Number(object.userData.jiggleUntil) - Number(object.userData.jiggleStartedAt));
      const progress = remaining > 0 ? 1 - remaining / duration : 1;
      const pulse = remaining > 0 ? 1 + Math.sin(progress * Math.PI) * 0.018 : 1;
      object.scale.setScalar(baseScale * pulse);
    }
  });
  updateBadges();
  if (renderer && scene && camera) composer?.render();
};

const openSelected = async () => {
  if (!selected.value || busy.value) return;
  const item = selected.value;
  busy.value = true;
  emit('openLab', item.nodeId);
  try {
    await garden.openInLab(item);
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Lab unavailable', message: error instanceof Error ? error.message : 'Flower could not be opened.' });
  } finally { busy.value = false; }
};

const flushGardenOnBackground = () => {
  if (document.visibilityState === 'hidden') void garden.flushGrowth();
};

onMounted(async () => {
  if (!viewport.value) return;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#050505');
  scene.fog = new THREE.FogExp2(0x050505, 0.008);
  camera = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.1, 100);
  camera.position.set(12, 10, 12);
  camera.lookAt(0, 1, 0);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  viewport.value.appendChild(renderer.domElement);
  ({ composer } = createFlowerComposer(renderer, scene, camera, 1, 1, Math.min(2, window.devicePixelRatio || 1)));
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.enableRotate = true;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.minZoom = 0.65;
  controls.maxZoom = 2.8;
  controls.minPolarAngle = THREE.MathUtils.degToRad(15);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(90);
  controls.target.set(0, 1, 0);
  controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  addFlowerStudioLights(scene, camera);
  const key = new THREE.DirectionalLight(0xffffff, 0.2);
  key.position.set(6, 12, 8);
  key.shadow.bias = 0.0006;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  resizeObserver = new ResizeObserver(updateCamera);
  resizeObserver.observe(viewport.value);
  updateCamera();
  try { await garden.load(); } catch {}
  await nextTick();
  rebuildScene();
  growthTimer = window.setInterval(() => { void garden.advanceDue().catch(() => {}); }, 10_000);
  document.addEventListener('visibilitychange', flushGardenOnBackground);
  window.addEventListener('pagehide', flushGardenOnBackground);
  animationFrame = requestAnimationFrame(animateGarden);
});

watch(visibleItems, () => {
  if (selected.value) selected.value = garden.items.find((item: any) => item.nodeId === selected.value.nodeId) || null;
  if (!selected.value && selectedSlot.value !== null && selectedSlot.value >= garden.spotCount) selectedSlot.value = null;
  buySelected.value = false;
  removeConfirm.value = false;
  rebuildScene();
}, { deep: true });

onBeforeUnmount(() => {
  cancelAnimationFrame(animationFrame);
  window.clearInterval(growthTimer);
  document.removeEventListener('visibilitychange', flushGardenOnBackground);
  window.removeEventListener('pagehide', flushGardenOnBackground);
  void garden.flushGrowth();
  resizeObserver?.disconnect();
  controls?.dispose();
  disposeGroup();
  composer?.dispose();
  renderer?.dispose();
  renderer?.domElement.remove();
});
</script>

<style scoped>
.garden-page { @apply relative h-full min-h-0 flex flex-col bg-void; }
.garden-viewport { @apply relative min-h-0 flex-1 overflow-hidden; touch-action: none; }
.garden-viewport :deep(canvas) { @apply absolute inset-0 h-full w-full; }
.slot-labels { @apply pointer-events-none absolute inset-0 z-10 overflow-hidden; }
.slot-badge { @apply pointer-events-auto absolute left-0 top-0 flex min-h-8 items-center gap-1 rounded-2xl border border-white/10 bg-black/80 px-1.5 text-left shadow-glass backdrop-blur-glass; }
.slot-badge.expanded { @apply flex-wrap border-primary-500/25 py-1; max-width: min(24rem, calc(100vw - 1.5rem)); }
.badge-stat { @apply flex h-5 min-w-7 items-center justify-center gap-1 rounded-full px-1 font-mono text-[8px] text-dark-200; }
.badge-stat b { @apply font-normal; }
.badge-stat:first-child { @apply text-primary-300; }
.mint-label { @apply flex h-5 min-w-6 items-center justify-center rounded-full border border-purple-500/30 bg-purple-500/15 px-1.5 font-mono text-[7px] text-purple-200 disabled:opacity-40; }
.badge-actions { @apply flex basis-full items-center justify-end gap-1 border-t border-white/10 pt-1; }
.badge-actions button { @apply flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 font-mono text-[7px] uppercase text-dark-200 disabled:opacity-40; }
.badge-actions button.remove { @apply border-red-500/25 bg-red-500/10 text-red-200; }
.harvest-burst { @apply pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap; }
.harvest-burst b { @apply relative z-10 rounded-full border border-primary-400/20 bg-black/75 px-2 py-1 font-mono text-[8px] font-normal text-primary-200; animation: harvest-rise 1200ms ease-in-out forwards; }
.harvest-burst i { @apply absolute left-1/2 top-1/2 h-1 w-1 rounded-full bg-primary-300/70; animation: harvest-particle 1050ms ease-out forwards; }
@keyframes harvest-rise { from { opacity: 0; transform: translate(-50%, -10%) scale(.94); } 25% { opacity: .85; } to { opacity: 0; transform: translate(calc(-50% + 8px), -80%) scale(1); } }
@keyframes harvest-particle { from { opacity: 0; transform: translate(-2px, 2px) scale(.65); } 18% { opacity: .55; } to { opacity: 0; transform: translate(var(--wind-x), var(--wind-y)) scale(.35); } }
.harvest-burst i { animation-delay: var(--delay); }
.lot-controls { @apply pointer-events-none absolute inset-0 z-20 overflow-hidden; }
.lot-control { @apply pointer-events-auto absolute left-0 top-0 flex h-9 min-w-9 items-center justify-center gap-1 rounded-full border border-primary-500/30 bg-black/85 px-2 font-mono text-[8px] text-primary-200 shadow-glass backdrop-blur-glass disabled:cursor-not-allowed disabled:opacity-40; }
.lot-control.buy { @apply border-amber-400/30 bg-amber-950/85 text-amber-200; }
.lot-control .coin-icon { @apply grid h-3 w-3 grid-cols-2 gap-[1px]; }
.lot-control .coin-icon i { @apply block rounded-full bg-orange-500; }
.garden-state { @apply absolute inset-0 z-10 flex items-center justify-center p-8 text-center font-mono text-xs text-dark-500 pointer-events-none; }
.garden-state.error { @apply text-red-300; }
.garden-card { @apply absolute bottom-3 left-3 right-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-primary-500/15 bg-black/85 p-3 backdrop-blur-xl; box-shadow: 0 18px 50px rgb(0 0 0 / 0.48), inset 0 1px rgb(255 255 255 / 0.04); }
.garden-card > div:first-child { @apply min-w-0; }
.garden-card span { @apply font-mono text-[7px] uppercase tracking-wider text-primary-400; }
.garden-card strong { @apply block truncate font-mono text-xs font-normal text-white; }
.garden-card small { @apply mt-1 block font-mono text-[8px] text-dark-500; }
.garden-card .flower-error { @apply text-red-300; }
.garden-actions { @apply flex shrink-0 gap-1; }
.garden-actions button { @apply flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 font-mono text-[8px] uppercase text-dark-300 disabled:opacity-40; }
.storage-drawer { @apply absolute bottom-3 left-3 right-3 z-30 max-h-[46%] overflow-hidden rounded-2xl border border-white/10 bg-black/90 p-3 backdrop-blur-xl; }
.storage-drawer header { @apply mb-2 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-primary-300; }
.storage-drawer header button { @apply h-7 w-7 rounded-full bg-white/5 text-base text-dark-300; }
.storage-grid { @apply grid max-h-52 grid-cols-2 gap-2 overflow-y-auto; }
.storage-item { @apply relative overflow-hidden rounded-xl border border-white/10 bg-white/5; }
.storage-flower { @apply grid w-full grid-cols-[3rem_1fr] gap-x-2 p-2 pb-8 text-left disabled:opacity-40; }
.storage-delete { @apply absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-md border border-red-500/20 bg-red-500/10 px-2 py-1 font-mono text-[7px] uppercase text-red-300 disabled:opacity-40; }
.storage-thumbnail { @apply row-span-3 h-12 w-12; }
.storage-grid span { @apply font-mono text-[8px] text-primary-400; }
.storage-grid strong { @apply font-mono text-[11px] font-normal text-white; }
.storage-grid small { @apply font-mono text-[7px] uppercase text-dark-500; }
.storage-drawer p { @apply py-6 text-center font-mono text-[9px] text-dark-500; }
.garden-actions button.open { @apply border-primary-500/20 bg-primary-500/10 text-primary-300; }
.garden-actions button.danger { @apply border-red-500/20 bg-red-500/10 text-red-300; }
@media (max-width: 520px) { .garden-card { @apply items-end; } .garden-actions { @apply flex-col; } }
</style>
