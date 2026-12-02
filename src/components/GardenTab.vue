<template>
  <section class="garden-page">
    <div
      ref="viewport"
      class="garden-viewport"
      @pointerdown="beginPointerGesture"
      @pointerup="endPointerGesture"
      @pointercancel="cancelPointerGesture"
    >
      <div v-if="garden.loading" class="garden-state">Loading garden…</div>
      <div v-else-if="garden.error" class="garden-state error">{{ garden.error }}</div>
      <div
        class="garden-bank-pill fc-surface"
        title="Unminted flowers accrue 50% banked pollen (max 250). Mint or attach TON DNA to unlock it into Spendable Pollen."
        @pointerdown.stop
        @pointerup.stop
      >
        <Sparkles :size="12" aria-hidden="true" />
        <span>Banked</span>
        <strong>{{ mainStore.bankedPollen }} / 250</strong>
      </div>
      <button
        type="button"
        class="labels-toggle fc-icon-button"
        :class="{ 'labels-visible': showLabels }"
        :aria-label="showLabels ? 'Hide flower labels' : 'Show flower labels'"
        :title="showLabels ? 'Hide flower labels' : 'Show flower labels'"
        :aria-pressed="showLabels"
        @pointerdown.stop
        @pointerup.stop
        @click.stop="showLabels = !showLabels"
      ><Eye v-if="showLabels" :size="17" aria-hidden="true" /><EyeOff v-else :size="17" aria-hidden="true" /></button>
      <div v-if="showLabels" class="slot-labels">
        <button v-for="badge in badges" :key="badge.nodeId" type="button" class="slot-indicators" :class="{ selected: selected?.nodeId === badge.nodeId }" :style="{ transform: `translate3d(${badge.x}px, ${badge.y}px, 0) translate(-50%, 12px)`, visibility: badge.visible ? 'visible' : 'hidden' }" :aria-label="`Open Garden flower at age ${badge.age} of ${badge.targetAge}`" @pointerdown.stop @pointerup.stop @click.stop="selectBadge(badge)">
          <span class="garden-indicator garden-age" :title="`Age ${badge.age} of ${badge.targetAge}`"><Clock3 :size="11" aria-hidden="true" /><b>{{ badge.age }}/{{ badge.targetAge }}</b></span>
          <span v-if="badge.pollenActive" class="garden-indicator garden-pollen" :title="`${badge.pendingPollen} pollen`"><Sparkles :size="11" aria-hidden="true" /><b>{{ badge.pendingPollen }}</b></span>
          <span v-else class="garden-indicator garden-pollen-banked" title="Accruing 50% banked yield — unlocks to Spendable Pollen upon TON Mint / Attach"><Sparkles :size="11" aria-hidden="true" /><b>50% banked</b></span>
          <span class="garden-indicator garden-seeds" :title="`${badge.pendingSeeds} seeds`"><Sprout :size="11" aria-hidden="true" /><b>{{ badge.pendingSeeds }}</b></span>
          <span v-if="badge.growthError" class="garden-indicator garden-error" :title="badge.growthError">!</span>
        </button>
      </div>
      <div class="lot-controls">
        <button
          v-for="lot in lotControls"
          :key="lot.key"
          class="lot-control fc-control fc-control-commerce-primary"
          :style="{ transform: `translate3d(${lot.x}px, ${lot.y}px, 0) translate(-50%, -50%)`, visibility: lot.visible ? 'visible' : 'hidden' }"
          :disabled="!lotAction(lot).enabled"
          :aria-label="`Buy Garden spot for ${garden.spotPrice} coins`"
          @pointerdown.stop
          @pointerup.stop
          @click.stop="buyLot(lot)"
        >
          <span class="garden-coin-icon" aria-hidden="true"><i/><i/><i/><i/></span>
          <b>{{ garden.spotPrice }}</b>
        </button>
      </div>
      <section v-if="selected" class="flower-detail fc-surface-strong" role="dialog" aria-label="Garden flower details" @pointerdown.stop @pointerup.stop>
        <header class="flower-detail-header">
          <span>G{{ selected.generation }}</span>
          <button type="button" class="fc-icon-button" aria-label="Close Garden flower details" @click="clearSelection"><X :size="16" aria-hidden="true" /></button>
        </header>
        <div class="flower-detail-stats">
          <span><Clock3 :size="14" aria-hidden="true" /><b>Age</b><i>{{ selectedBadge?.age || 0 }}/{{ selectedBadge?.targetAge || 0 }}</i></span>
          <span><Sparkles :size="14" aria-hidden="true" /><b>Pollen</b><i>{{ garden.pollenActive(selected) ? (selected.pendingPollen || 0) : '50% banked' }}</i></span>
          <span><Sprout :size="14" aria-hidden="true" /><b>Seeds</b><i>{{ selected.pendingSeeds || 0 }}</i></span>
        </div>
        <p v-if="!garden.pollenActive(selected)" class="flower-detail-banked">
          Accruing 50% banked yield — unlocks to Spendable Pollen upon TON Mint / Attach ({{ mainStore.bankedPollen }} / 250)
        </p>
        <p v-if="selected.growthError" class="flower-detail-error">{{ selected.growthError }}</p>
        <div class="flower-detail-actions">
          <button type="button" class="fc-control fc-control-primary" :disabled="!actionsFor(selected).collect.enabled" @click="collectSelected"><Sparkles :size="15" aria-hidden="true" />Harvest</button>
          <button v-if="!garden.pollenActive(selected)" type="button" class="fc-control fc-control-chain fc-control-chain-primary" :title="actionsFor(selected).mint.reason || 'Mint DNA to unlock banked pollen'" :disabled="!mintInteractive(selected) || Boolean(lineageStore.mintingProgress)" @click="mintBadge(selected)"><span v-if="lineageStore.mintingProgress">{{ lineageStore.mintingProgress.current }}/{{ lineageStore.mintingProgress.total }}</span><template v-else><Wallet :size="15" aria-hidden="true" />Mint</template></button>
          <button type="button" class="fc-icon-button" title="Open in Lab" aria-label="Open selected flower in Lab" :disabled="busy" @click="openSelected"><FlaskConical :size="15" aria-hidden="true" /></button>
          <button type="button" class="fc-icon-button" title="Pause &amp; Store in Vault (keeps growth &amp; yield)" aria-label="Pause growth and store flower in Vault" :disabled="!actionsFor(selected).remove.enabled" @click="pauseSelected"><Pause :size="15" aria-hidden="true" /></button>
          <button type="button" class="fc-icon-button fc-control-danger" :class="{ 'fc-control-danger-primary': removeConfirm }" :title="removeConfirm ? 'Confirm Reset / Prune (resets growth)' : 'Reset / Prune from Garden'" :aria-label="removeConfirm ? 'Confirm Reset / Prune from Garden' : 'Reset / Prune selected flower from Garden'" :disabled="!actionsFor(selected).remove.enabled" @click="requestRemoveSelected"><X :size="15" aria-hidden="true" /></button>
        </div>
      </section>
      <div v-if="placementContextChoice" class="placement-context-overlay" @pointerdown.stop @pointerup.stop>
        <section class="placement-context-panel fc-surface-strong">
          <header>
            <b>Choose chemistry</b>
            <button type="button" class="fc-icon-button" aria-label="Cancel chemistry choice" @click="cancelPlacementContext"><X :size="16" aria-hidden="true" /></button>
          </header>
          <div class="placement-context-list">
            <ChemistryContextCard
              v-for="context in placementContextChoice.contexts"
              :key="`${context.id}:${contextSourceFingerprint(context)}`"
              :context="context"
              :status="placementContextStatus(context)"
              :active="context.id === placementContextChoice.node.selectedContextId"
              :title="`Place with ${context.name || context.id}`"
              @select="confirmPlacementContext(context)"
            />
          </div>
        </section>
      </div>
      <span v-for="burst in harvestBursts" :key="burst.id" class="harvest-burst" :style="{ left: `${burst.x}px`, top: `${burst.y}px` }">
        <b>{{ burst.pollen || burst.seeds ? `+${burst.pollen} pollen · +${burst.seeds} seeds` : 'No yield yet' }}</b>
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
import { useTonConnectUI } from '../tonconnect';
import { Clock3, Eye, EyeOff, FlaskConical, Pause, Sparkles, Sprout, Wallet, X } from 'lucide-vue-next';
import { decodeBakedMesh } from '../flower/bakedMesh.js';
import { createFlowerEdgeMaterial, createFlowerSurfaceMaterial } from '../flower/flowerSurfaceMaterial.js';
import { addFlowerStudioLights, createFlowerComposer } from '../flower/flowerRenderProfile.js';
import { useGardenStore } from '../store/gardenStore.js';
import { useFlowerStore } from '../store/flowerStore.js';
import { useStore } from '../store/index.js';
import { useLineageStore } from '../store/lineageStore.js';
import { useUiStore } from '../store/uiStore';
import { designTokens } from '../designTokens.js';
import LineageTreeDialog from './lab/LineageTreeDialog.vue';
import ChemistryContextCard from './ui/ChemistryContextCard.vue';
import { chemistryContextSourceFingerprint } from './ui/chemistryContext.js';
import { projectGardenActions } from '../contracts/actionState.js';

const emit = defineEmits<{ openLab: [nodeId: string] }>();
const garden = useGardenStore();
const flowerStore = useFlowerStore();
const lineageStore = useLineageStore();
const ui = useUiStore();
const mainStore = useStore();
const contextSourceFingerprint = chemistryContextSourceFingerprint;
const [tonConnectUI] = useTonConnectUI();
const viewport = ref<HTMLElement | null>(null);
const selected = ref<any>(null);
const selectedSlot = ref<number | null>(null);
const buySelected = ref(false);
const treeOpen = ref(false);
const removeConfirm = ref(false);
const busy = ref(false);
const placementContextChoice = ref<any>(null);
const showLabels = ref(true);
const badges = ref<any[]>([]);
const lotControls = ref<any[]>([]);
const harvestBursts = ref<any[]>([]);
const visibleItems = computed<any[]>(() => garden.items.filter((item: any) => item.status === 'active' && item.slotIndex != null));
const selectedBadge = computed(() => badges.value.find((badge: any) => badge.nodeId === selected.value?.nodeId) || null);
const lineageNodes = computed<any[]>(() => Object.values(lineageStore.nodes).map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const placeableNodeIds = computed(() => garden.inventory.filter((item: any) => {
  const node: any = lineageStore.nodes[item.nodeId];
  const specimen = item.targetSpecimen || item.specimen || node?.specimen || node?.flower?.previewSpecimenSnapshot;
  return item.slotIndex == null && Boolean(specimen?.biology) && Boolean(node?.canPlace ?? item);
}).map((item: any) => item.nodeId));
const tonConnection = computed(() => flowerStore.tonConnectionState(tonConnectUI?.account));
const actionsFor = (item: any) => {
  const node: any = item ? lineageStore.nodes[item.nodeId] : null;
  return projectGardenActions({
    busy: busy.value,
    connected: mainStore.authenticated,
    hasFlower: Boolean(item),
    canPlace: Boolean(node?.canPlace ?? item),
    canMint: Boolean(node?.canMint),
    walletConnected: tonConnection.value.connected,
    walletReady: tonConnection.value.ready,
    walletReason: tonConnection.value.reason,
    coins: mainStore.coins,
    spotPrice: garden.spotPrice,
    harvestable: Boolean((garden.pollenActive(item) ? Number(item?.pendingPollen) || 0 : 0) || Math.min(Number(item?.pendingSeeds) || 0, Number(mainStore.seeds?.used) || 0)),
  });
};
const mintInteractive = (badge: any) => {
  const item: any = (garden.items as any[]).find((candidate: any) => candidate.nodeId === badge?.nodeId);
  const node: any = item ? lineageStore.nodes[item.nodeId] : null;
  const state = actionsFor(item).mint;
  return state.enabled || (String(state.status) === 'disconnected' && Boolean(node?.canMint));
};
const lotAction = (_lot: any) => projectGardenActions({ busy: busy.value, connected: mainStore.authenticated, coins: mainStore.coins, spotPrice: garden.spotPrice }).buySpot;

const nodeContextChoices = (node: any) => {
  const byId = new Map();
  for (const context of node?.contextLibrary || []) {
    if (!context?.source?.length) continue;
    const id = String(context.id || `local:${byId.size}`);
    if (id !== String(node?.selectedContextId || '')) continue;
    if (!byId.has(id)) byId.set(id, { ...context, id });
  }
  if (node?.contextSource?.length) {
    const currentId = String(node.selectedContextId || 'current');
    if (!byId.has(currentId)) byId.set(currentId, {
      id: currentId,
      name: '',
      source: node.contextSource,
    });
  }
  return [...byId.values()];
};
const placementContextStatus = (context: any) => {
  if (context?.id === placementContextChoice.value?.node?.selectedContextId) return 'Selected';
  return 'Linked';
};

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
const GARDEN_FORWARD_POLAR_DEG = 90;
const GARDEN_MIN_LOCAL_X_PITCH_DEG = 0;
const GARDEN_MAX_LOCAL_X_PITCH_DEG = 75;
const GARDEN_MIN_POLAR_DEG = GARDEN_FORWARD_POLAR_DEG - GARDEN_MAX_LOCAL_X_PITCH_DEG;
const GARDEN_MAX_POLAR_DEG = GARDEN_FORWARD_POLAR_DEG - GARDEN_MIN_LOCAL_X_PITCH_DEG;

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

const updateSelectedCell = () => {
  const activeSlot = selectedSlot.value;
  flowerGroup?.children.forEach((object: any) => {
    const spotIndex = Number(object.userData?.spotIndex);
    if (!Number.isInteger(spotIndex)) return;
    const isSelected = activeSlot !== null && spotIndex === activeSlot;
    if (object.userData?.isGardenCell) {
      object.material?.emissive?.setHex(0x000000);
      object.material.emissiveIntensity = 0;
    }
    if (object.userData?.isGardenCellOutline) {
      object.material?.color?.setHex(isSelected ? designTokens.renderer.gardenSelectionOutline : (object.userData.buySpot ? 0xb4975a : 0x929292));
      object.material.opacity = isSelected ? 1 : 0.78;
    }
  });
};

const clearSelection = () => {
  selected.value = null;
  selectedSlot.value = null;
  buySelected.value = false;
  removeConfirm.value = false;
  updateSelectedCell();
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
      cell.userData.isGardenCell = true;
      flowerGroup?.add(cell);
      const cellOutline = new THREE.LineSegments(
        new THREE.EdgesGeometry(cell.geometry),
        new THREE.LineBasicMaterial({ color: isBuyCell ? 0xb4975a : 0x929292, transparent: true, opacity: 1, depthTest: true }),
      );
      cellOutline.position.copy(cell.position);
      cellOutline.userData = { ...cell.userData, isGardenCell: false, isGardenCellOutline: true };
      flowerGroup?.add(cellOutline);
      if (!item && isBuyCell) {
        nextLotControls.push({
          key: `buy:${itemIndex}`,
          kind: 'buy',
          slotIndex: garden.spotCount,
          anchor: new THREE.Vector3(x, y + 0.68, z),
          x: 0,
          y: 0,
          visible: false,
        });
      }
      if (!item) return;
      const targetAge = Math.max(Number(item.targetAge ?? item.age) || 0, 1);
      nextBadges.push({ nodeId: item.nodeId, generation: item.generation, age: Number(item.gardenAge ?? item.age) || 0, targetAge, growthError: item.growthError || '', pollenActive: garden.pollenActive(item), pendingPollen: item.pendingPollen || 0, pendingSeeds: item.pendingSeeds || 0, anchor: new THREE.Vector3(x, y + 0.25, z), x: 0, y: 0, visible: false });
      if (!item.bakedMesh) {
        const seed = new THREE.Mesh(
          new THREE.SphereGeometry(0.13, 12, 8),
          new THREE.MeshStandardMaterial({ color: 0x78975a, roughness: 0.82, metalness: 0.02 }),
        );
        seed.position.set(x, y + 0.52, z);
        seed.userData.item = item;
        seed.userData.isFlower = true;
        seed.userData.baseScale = 1;
        flowerGroup?.add(seed);
        return;
      }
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
  updateSelectedCell();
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
  const clampOverlayCoordinate = (value: number, extent: number, contentSize: number) => {
    const inset = Math.min(extent / 2, contentSize / 2 + 8);
    return Math.max(inset, Math.min(extent - inset, value));
  };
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
    badge.lod = camera.zoom >= 0.95 ? 'close' : 'hidden';
    badge.visible = badge.lod === 'close' && anchorIsVisible(badge.anchor, projected, badge.nodeId);
  }
  for (const lot of lotControls.value) {
    const projected = lot.anchor.clone().project(camera!);
    lot.x = clampOverlayCoordinate((projected.x * 0.5 + 0.5) * width, width, 72);
    lot.y = clampOverlayCoordinate((-projected.y * 0.5 + 0.5) * height, height, 40);
    lot.lod = camera.zoom >= 0.95 ? 'close' : 'hidden';
    lot.visible = lot.lod === 'close' && anchorIsVisible(lot.anchor, projected);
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
  updateSelectedCell();
};

const selectBadge = (badge: any) => {
  const item: any = garden.items.find((candidate: any) => candidate.nodeId === badge.nodeId) || null;
  selected.value = item;
  selectedSlot.value = item?.slotIndex ?? null;
  buySelected.value = false;
  treeOpen.value = false;
  removeConfirm.value = false;
  updateSelectedCell();
};

const mintBadge = async (badge: any) => {
  if (busy.value || lineageStore.mintingProgress) return;
  const item: any = garden.items.find((candidate: any) => candidate.nodeId === badge.nodeId);
  if (!item) return;
  const mintState = actionsFor(item).mint;
  const node: any = lineageStore.nodes[item.nodeId];
  if (String(mintState.status) === 'disconnected' && node?.canMint) {
    try { await tonConnectUI?.openModal?.(); }
    catch (error) { ui.addToast({ type: 'error', title: 'Wallet unavailable', message: error instanceof Error ? error.message : 'TON wallet connection could not be opened.' }); }
    return;
  }
  if (!mintState.enabled) return;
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

const triggerHarvestFeedback = (item: any, event: MouseEvent | PointerEvent, pollen: number, seeds: number) => {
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

const collectItem = async (item: any, event: MouseEvent | PointerEvent) => {
  const beforePollen = garden.pollenActive(item) ? Number(item.pendingPollen) || 0 : 0;
  const beforeSeeds = Number(item.pendingSeeds) || 0;
  if (!actionsFor(item).collect.enabled) {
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

const collectSelected = (event: MouseEvent) => {
  if (selected.value && !busy.value) void collectItem(selected.value, event);
};

const collectAtPointer = async (event: PointerEvent) => {
  if (!viewport.value || !camera || !flowerGroup) return;
  const bounds = viewport.value.getBoundingClientRect();
  pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits: any[] = raycaster.intersectObjects(flowerGroup.children, false);
  const flowerHit = hits.find((hit: any) => hit.object?.userData?.isFlower);
  if (!flowerHit) {
    const cellHit = hits.find((hit: any) => Number.isInteger(Number(hit.object?.userData?.spotIndex)));
    if (cellHit && !cellHit.object.userData.item && !cellHit.object.userData.buySpot) {
      openFreeSlot(Number(cellHit.object.userData.spotIndex));
      return;
    }
    selectAtPointer(event);
    return;
  }
  const item = flowerHit.object.userData.item;
  selectBadge({ nodeId: item.nodeId });
  await collectItem(item, event);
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

const openFreeSlot = (slotIndex: number) => {
  selected.value = null;
  selectedSlot.value = slotIndex;
  buySelected.value = false;
  treeOpen.value = true;
  removeConfirm.value = false;
  updateSelectedCell();
};

const buyLot = async (lot: any) => {
  selected.value = null;
  selectedSlot.value = Number(lot.slotIndex);
  buySelected.value = true;
  updateSelectedCell();
  const previousCount = garden.spotCount;
  await buySelectedSpot();
  if (garden.spotCount > previousCount) treeOpen.value = true;
};

const placeLineageNode = async (node: any) => {
  const item: any = garden.inventory.find((candidate: any) => candidate.nodeId === node?.id);
  if (!item || selectedSlot.value === null) {
    ui.addToast({ type: 'error', title: 'Placement unavailable', message: 'This retained flower is not available for the selected Garden cell.' });
    return;
  }
  const placement = actionsFor(item).place;
  if (!placement.enabled) {
    ui.addToast({ type: 'error', title: 'Placement unavailable', message: placement.reason || 'This flower cannot be placed.' });
    return;
  }
  const sourceNode: any = lineageStore.nodes[node.id] || node;
  const contexts = nodeContextChoices(sourceNode);
  if (contexts.length > 1) {
    placementContextChoice.value = { item, node: sourceNode, slotIndex: selectedSlot.value, contexts };
    treeOpen.value = false;
    return;
  }
  await placeItemWithContext(item, sourceNode, contexts[0] || null, selectedSlot.value);
};

const placeItemWithContext = async (item: any, node: any, context: any, slotIndex: number) => {
  busy.value = true;
  try {
    const placedSource = garden.inventory.find((candidate: any) => candidate.nodeId === item.nodeId) || item;
    await garden.place(placedSource, slotIndex, context?.id || node.selectedContextId);
    selected.value = garden.items.find((candidate: any) => candidate.nodeId === placedSource.nodeId) || null;
    treeOpen.value = false;
    placementContextChoice.value = null;
    rebuildScene();
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Placement failed', message: error instanceof Error ? error.message : 'The flower could not be placed.' });
  } finally { busy.value = false; }
};

const confirmPlacementContext = async (context: any) => {
  const choice = placementContextChoice.value;
  if (!choice || busy.value) return;
  await placeItemWithContext(choice.item, choice.node, context, choice.slotIndex);
};

const cancelPlacementContext = () => {
  placementContextChoice.value = null;
};

const pauseSelected = async () => {
  if (!selected.value || !actionsFor(selected.value).remove.enabled) return;
  busy.value = true;
  try {
    await garden.pausePlacement(selected.value);
    clearSelection();
    rebuildScene();
    ui.addToast({ type: 'info', title: 'Stored in Vault', message: 'Growth paused; flower and progress stay safe in your Vault.' });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Pause failed', message: error instanceof Error ? error.message : 'The flower could not be paused.' });
  } finally { busy.value = false; }
};

const requestRemoveSelected = async () => {
  if (!selected.value || !actionsFor(selected.value).remove.enabled) return;
  if (!removeConfirm.value) {
    removeConfirm.value = true;
    ui.addToast({ type: 'warning', title: 'Reset / Prune from Garden?', message: 'This resets Garden growth and uncollected output to age 0. Use Pause to keep progress.' });
    return;
  }
  busy.value = true;
  try {
    await garden.resetPlacement(selected.value);
    clearSelection();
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
  controls.minPolarAngle = THREE.MathUtils.degToRad(GARDEN_MIN_POLAR_DEG);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(GARDEN_MAX_POLAR_DEG);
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
  placementContextChoice.value = null;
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
.garden-bank-pill { @apply absolute left-3 top-3 z-30 flex h-9 items-center gap-1.5 px-3 font-mono text-[9px] text-dark-300; }
.garden-bank-pill svg { @apply text-purple-300; }
.garden-bank-pill span { @apply uppercase text-dark-400; }
.garden-bank-pill strong { @apply font-normal text-purple-200; }
.labels-toggle { @apply absolute right-3 top-3 z-30; }
.labels-toggle.labels-visible { @apply border-primary-400/30 text-primary-200; }
.slot-labels { @apply pointer-events-none absolute inset-0 z-10 overflow-hidden; }
.slot-indicators { @apply pointer-events-auto absolute left-0 top-0 flex items-center gap-1 text-left; }
.slot-indicators.selected .garden-indicator { @apply border-primary-500/55 text-primary-200; }
.garden-indicator { @apply inline-flex h-6 items-center gap-1 rounded-full border border-glass-border bg-dark-950/95 px-1.5 font-mono text-[8px] text-dark-200 shadow-sm; }
.garden-indicator b { @apply font-normal; }
.garden-age { @apply text-primary-300; }
.garden-pollen { @apply text-purple-200; }
.garden-pollen-banked { @apply border-purple-400/25 text-purple-300; }
.garden-seeds { @apply text-orange-200; }
.garden-error { @apply border-red-400/45 text-red-300; }
.harvest-burst { @apply pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap; }
.harvest-burst b { @apply relative z-10 rounded-full border border-primary-400/20 bg-black/75 px-2 py-1 font-mono text-[8px] font-normal text-primary-200; animation: harvest-rise 1200ms ease-in-out forwards; }
.harvest-burst i { @apply absolute left-1/2 top-1/2 h-1 w-1 rounded-full bg-primary-300/70; animation: harvest-particle 1050ms ease-out forwards; }
@keyframes harvest-rise { from { opacity: 0; transform: translate(-50%, -10%) scale(.94); } 25% { opacity: .85; } to { opacity: 0; transform: translate(calc(-50% + 8px), -80%) scale(1); } }
@keyframes harvest-particle { from { opacity: 0; transform: translate(-2px, 2px) scale(.65); } 18% { opacity: .55; } to { opacity: 0; transform: translate(var(--wind-x), var(--wind-y)) scale(.35); } }
.harvest-burst i { animation-delay: var(--delay); }
.lot-controls { @apply pointer-events-none absolute inset-0 z-20 overflow-hidden; }
.lot-control { @apply absolute left-0 top-0 h-10 min-w-0 rounded-lg px-2 text-[10px] shadow-surface; }
.lot-control b { @apply font-mono font-normal; }
.garden-coin-icon { @apply grid h-3.5 w-3.5 grid-cols-2 gap-px; }
.garden-coin-icon i { @apply block rounded-full bg-dark-950/80; }
.flower-detail { @apply absolute inset-x-3 bottom-3 z-30 flex flex-col gap-2 p-3; }
.flower-detail-header { @apply flex items-center justify-between border-b border-glass-border pb-2; }
.flower-detail-header > span { @apply font-mono text-[10px] text-primary-300; }
.flower-detail-header button { @apply h-8 w-8; }
.flower-detail-stats { @apply grid grid-cols-3 gap-2; }
.flower-detail-stats > span { @apply flex min-w-0 flex-col gap-1 rounded-lg bg-dark-800 px-2 py-2 font-mono text-[8px] text-dark-300; }
.flower-detail-stats svg { @apply text-primary-300; }
.flower-detail-stats b { @apply font-normal text-dark-400; }
.flower-detail-stats i { @apply truncate font-normal not-italic text-white; }
.flower-detail-banked { @apply rounded-lg border border-purple-400/20 bg-purple-950/25 px-2.5 py-1.5 font-mono text-[8px] leading-relaxed text-purple-200; }
.flower-detail-error { @apply text-[9px] leading-relaxed text-red-300; }
.flower-detail-actions { @apply flex items-center gap-2 border-t border-glass-border pt-2; }
.flower-detail-actions > .fc-control { @apply h-10 flex-1 px-3; }
.flower-detail-actions > .fc-icon-button { @apply h-10 w-10; }
.placement-context-overlay { @apply pointer-events-auto absolute inset-0 z-40 flex items-end justify-center bg-black/65 p-3 backdrop-blur-sm; }
.placement-context-panel { @apply flex max-h-[75dvh] w-full max-w-sm flex-col gap-2 p-2; }
.placement-context-panel header { @apply flex items-center justify-between gap-2 border-b border-glass-border pb-2; }
.placement-context-panel header b { @apply font-mono text-[9px] font-normal uppercase text-white; }
.placement-context-panel header .fc-icon-button { @apply h-10 w-10; }
.placement-context-list { @apply flex min-h-0 flex-col gap-1.5 overflow-y-auto; }
.garden-state { @apply absolute inset-0 z-10 flex items-center justify-center p-8 text-center font-mono text-xs text-dark-500 pointer-events-none; }
.garden-state.error { @apply text-red-300; }
</style>
