<template>
  <div class="phyto-lab">
    <div class="lab-content" :class="{ 'lab-mode-active': hasDraft }">
      <div v-if="!parentFlower" class="lab-loading" role="status" aria-live="polite">
        <span class="lab-loading-mark" aria-hidden="true" />
        <strong>Preparing flower</strong>
        <small>Loading genotype and chemistry…</small>
      </div>
      <PlantEvolution
        ref="plantEvolutionRef"
        :flower="parentFlower"
        :draft-flower="draftFlower"
        :mutation-candidates="mutationCandidates"
        :auto-grow-to-age="parentFlower?.previewAutoGrowAge ?? flowerStore.mutationAutoGrowAge"
        :draft-auto-grow-to-age="draftFlower?.mutationParams?.previewAge ?? flowerStore.mutationAutoGrowAge"
        :mutation-mode="labMode === 'mutation'"
        :screening="mutationScreening"
        :workflow-mode="labMode"
        :mutation-params="draftFlower?.mutationParams || null"
        :genome-length="genomeLength"
        :show-comparison="isComparingDraft"
        :panel-open="isPanelOpen"
        :busy="actionBusy"
        :choosing-mutation-id="choosingMutationId"
        :mutation-select-state="labActionStates.keep"
        :onboarding-active="onboardingGuidanceActive"
        :onboarding-accepted-generations="mainStore.snapshot?.acceptedGenerations || 0"
        @close-panel="closePanel"
        @toggle-panel="togglePanel"
        @regrow-flower="handleRegrowCurrent"
        @renderer-tap="handleGrow(1)"
        @mutation-select="handleMutationCandidateSelect"
        @open-garden="openGarden"
        @specimen-change="scheduleActiveSpecimenSave"
        @open-partner-picker="openPartnerPicker"
        @breeding-change="handleBreedingChange"
      />
      <div
        v-if="labMode === 'normal' || labMode === 'mutation'"
        class="breeding-bar fc-surface"
        :class="{ 'breeding-bar-normal': labMode === 'normal' }"
        role="toolbar"
        aria-label="Breeding controls"
      >
        <div class="breeding-stride" role="group" aria-label="Mutation stride">
          <button
            v-for="option in strideOptions"
            :key="option.id"
            type="button"
            class="breeding-chip"
            :class="{ active: flowerStore.mutationStride === option.id }"
            :aria-pressed="flowerStore.mutationStride === option.id"
            @click="selectMutationStride(option.id)"
          >
            {{ option.label }}
          </button>
        </div>
        <button
          type="button"
          class="breeding-chip breeding-pin"
          :class="{ active: flowerStore.lockShape }"
          :aria-pressed="flowerStore.lockShape"
          title="Lock Shape"
          @click="toggleLockShape"
        >
          <Lock :size="11" aria-hidden="true" />
          <span>Shape</span>
        </button>
        <button
          type="button"
          class="breeding-chip breeding-pin"
          :class="{ active: flowerStore.lockColor }"
          :aria-pressed="flowerStore.lockColor"
          title="Lock Color"
          @click="toggleLockColor"
        >
          <Lock :size="11" aria-hidden="true" />
          <span>Color</span>
        </button>
        <button
          type="button"
          class="breeding-chip breeding-partner-chip"
          :class="{ active: Boolean(secondaryParentNode) }"
          :title="secondaryParentNode ? `Cross-pollinate with G${secondaryParentNode.generation ?? 0}` : 'Cross-Pollinate (Pick Parent B)'"
          @click="openPartnerPicker"
        >
          <span>× {{ secondaryParentNode ? `G${secondaryParentNode.generation ?? 0}` : 'Cross' }}</span>
        </button>
        <button
          v-if="secondaryParentNode"
          type="button"
          class="breeding-chip breeding-clear"
          aria-label="Clear cross-pollination partner"
          title="Clear Parent B"
          @click="clearSecondaryParent"
        >
          <X :size="11" aria-hidden="true" />
        </button>
      </div>
      <PhylogeneticTree
        v-if="showLineageControls && visibleLineageNodes.length && (!hasDraft || labMode === 'new-lineage')"
        class="lineage-under-panel"
        dropdown-top="var(--lab-lineage-tree-dropdown-top, 13.25rem)"
        :lineage="visibleLineageNodes"
        :storage="storageNodes"
        :selected-node-id="draftLineageNode?.id || lineageStore.selectedNodeId || undefined"
        :minting="minting"
        :minting-progress="lineageStore.mintingProgress"
        :deletable="canDeleteSubtree"
        :states="labActionStates"
        :close-overlay-key="lineageOverlayCloseKey"
        @restore="restoreNode"
        @new-lineage="handleNewLineage"
        @mint="handleMint"
        @view-genotype="showGenotypeViewer = true"
        @delete-subtree="previewSubtreeDeletion"
        @inherit-context="previewParentContextInheritance"
        @remove-context="removeSavedContext"
        @new-context="handleNewContext"
        @select-context="handleSelectContext"
        @overlay-open="closePanel"
      />
      <ActionButtons
        :has-draft="hasDraft"
        :draft-mode="labMode"
        :busy="actionBusy"
        :growth-empty="growthUnavailable"
        :growth-progress="mainStore.growth.limit ? mainStore.growth.remaining / mainStore.growth.limit : 0"
        :seeds-remaining="mainStore.seeds.remaining"
        :refill-cost="effectiveRefillCost"
        :panel-open="isPanelOpen"
        :show-advanced-controls="showAdvancedLabControls"
        :states="labActionStates"
        @mutate="handleMutate"
        @draft-again="handleDraftAgain"
        @grow="handleGrow"
        @refill="handleRefillGrowth"
        @regrow="handleRegrowCurrent"
        @keep="handleKeepDraft"
        @discard="handleDiscardDraft"
        @compare-start="startComparison"
        @compare-end="stopComparison"
        @settings="togglePanel"
      />
    </div>
    <div v-if="showGenotypeViewer" class="modal-overlay" @click.self="showGenotypeViewer = false">
      <div class="modal-content fc-dialog">
        <div class="modal-header">
          <h2>Genotype Structure</h2>
          <button type="button" class="fc-icon-button" @click="showGenotypeViewer = false" aria-label="Close genotype viewer"><X :size="18" /></button>
        </div>
        <GenotypeViewer v-if="activeFlower" :genotype="activeFlower.genotype" />
      </div>
    </div>
    <div v-if="deletionPreview" class="modal-overlay" @click.self="deletionPreview = null">
      <div class="modal-content fc-dialog deletion-modal">
        <div class="modal-header"><h2>Delete lineage subtree</h2><button type="button" class="fc-icon-button" aria-label="Close deletion warning" @click="deletionPreview = null"><X :size="18" /></button></div>
        <p>This permanently removes {{ deletionPreview.nodes.length }} local flower{{ deletionPreview.nodes.length === 1 ? '' : 's' }}, G{{ deletionMinGeneration }}–G{{ deletionMaxGeneration }}. Sibling branches and the parent remain.</p>
        <p v-if="deletionPreview.blockers.length" class="deletion-blocked">Resolve pending mints before deleting this subtree.</p>
        <div class="deletion-actions">
          <button type="button" class="fc-control" @click="deletionPreview = null">Cancel</button>
          <button type="button" class="danger fc-control fc-control-danger-primary" :disabled="deletionBusy || deletionPreview.blockers.length" @click="confirmSubtreeDeletion">{{ deletionBusy ? 'Deleting…' : 'Delete subtree' }}</button>
        </div>
      </div>
    </div>
    <LineageTreeDialog
      :open="partnerPickerOpen"
      :nodes="storageNodes"
      :active-path="lineageNodes"
      :selected-node-id="flowerStore.secondaryParentNodeId"
      :selectable-node-ids="partnerSelectableNodeIds"
      title="Cross-Pollinate (Parent B)"
      subtitle="Select a second specimen from your Lineage Vault"
      @close="partnerPickerOpen = false"
      @select="selectSecondaryParent"
    />
    <div v-if="contextInheritancePreview" class="modal-overlay" @click.self="contextInheritancePreview = null">
      <div class="modal-content fc-dialog context-inheritance-modal">
        <div class="modal-header"><h2>Use parent chemistry?</h2><button type="button" class="fc-icon-button" aria-label="Close chemistry confirmation" @click="contextInheritancePreview = null"><X :size="18" /></button></div>
        <p>Generation {{ contextInheritancePreview.generation }} will stop using attached chemistry {{ contextInheritancePreview.attachedContextId }} and inherit {{ contextInheritancePreview.parentContextId }} from generation {{ contextInheritancePreview.parentGeneration }}.</p>
        <p>Removal is blocked while any child still inherits through the attached context link.</p>
        <div class="deletion-actions">
          <button type="button" class="fc-control" @click="contextInheritancePreview = null">Cancel</button>
          <button type="button" class="fc-control fc-control-primary" :disabled="actionBusy" @click="confirmParentContextInheritance">Use parent</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Lock, X } from 'lucide-vue-next';
import { useTonConnectUI } from '../../tonconnect';
import { useStore } from '../../store/index.js';
import { useFlowerStore } from '../../store/flowerStore.js';
import { useLineageStore } from '../../store/lineageStore.js';
import { useGardenStore } from '../../store/gardenStore.js';
import { useUiStore } from '../../store/uiStore';
import { usePreviewStore } from '../../store/previewStore.js';
import { projectLabActions } from '../../contracts/actionState.js';
import { growthRefillCost } from '../../contracts/economy.js';
import PlantEvolution from './PlantEvolution.vue';
import PhylogeneticTree from './PhylogeneticTree.vue';
import LineageTreeDialog from './LineageTreeDialog.vue';
import ActionButtons from './ActionButtons.vue';
import GenotypeViewer from './GenotypeViewer.vue';

const props = withDefaults(defineProps<{ active?: boolean }>(), { active: true });

const mainStore = useStore();
const flowerStore = useFlowerStore();
const lineageStore = useLineageStore();
const gardenStore = useGardenStore();
const uiStore = useUiStore();
const previewStore = usePreviewStore();
const emit = defineEmits<{ (event: 'open-garden'): void }>();
const [tonConnectUI] = useTonConnectUI();
const draftFlower = ref<any>(null);
const mutationCandidates = ref<any[]>([]);
const mutationScreening = ref(false);
const draftLineageNode = ref<any>(null);
const labMode = ref<'normal' | 'mutation' | 'new-lineage' | 'chemical-context'>('normal');
const isComparingDraft = ref(false);
const showGenotypeViewer = ref(false);
const minting = ref(false);
const actionBusy = ref(false);
const choosingMutationId = ref('');
const plantEvolutionRef = ref<any>(null);
const isPanelOpen = ref(false);
const partnerPickerOpen = ref(false);
const lineageOverlayCloseKey = ref(0);
const deletionPreview = ref<any>(null);
const deletionBusy = ref(false);
const contextInheritancePreview = ref<any>(null);
const growthCapacityBlocked = ref(false);
let specimenSaveTimer = 0;
let mutationDraftSerial = 0;
const startupFlower = ref<any>(lineageStore.selectedNode
  ? null
  : flowerStore.createFlower(flowerStore.activeGenotype || flowerStore.generateGenotype()));

const activeNode = computed<any>(() => lineageStore.selectedNode);
const parentFlower = computed(() => activeNode.value?.flower || startupFlower.value);
const activeFlower = computed(() => draftFlower.value || parentFlower.value);
const hasDraft = computed(() => Boolean(draftFlower.value || mutationScreening.value));
const tonConnection = computed(() => flowerStore.tonConnectionState(tonConnectUI?.account));
const growthUnavailable = computed(() => mainStore.growth.remaining <= 0 || growthCapacityBlocked.value);
const onboardingGuidanceActive = computed(() => (
  mainStore.onboarding.status === 'active'
  && Number(mainStore.snapshot?.acceptedGenerations || 0) < 3
));
const showAdvancedLabControls = computed(() => !onboardingGuidanceActive.value);
const showLineageControls = computed(() => (
  !onboardingGuidanceActive.value
  || Number(mainStore.snapshot?.acceptedGenerations || 0) >= 1
));
const effectiveRefillCost = computed(() => growthRefillCost(mainStore.growth.used + mainStore.growth.reserved));
const labActionStates = computed(() => projectLabActions({
  busy: actionBusy.value || minting.value || deletionBusy.value,
  connected: mainStore.authenticated,
  hasFlower: Boolean(activeFlower.value),
  hasDraft: hasDraft.value,
  draftMode: labMode.value,
  growthRemaining: growthUnavailable.value ? 0 : mainStore.growth.remaining,
  seedsRemaining: mainStore.seeds.remaining,
  coins: mainStore.coins,
  refillCost: effectiveRefillCost.value,
  canManage: Boolean((labMode.value === 'new-lineage' ? draftLineageNode.value : activeNode.value)?.canManage),
  canDelete: Boolean(activeNode.value?.canDelete),
  deleteRequiresConnection: false,
  canMint: Boolean(activeNode.value?.canMint),
  walletConnected: tonConnection.value.connected,
  walletReady: tonConnection.value.ready,
  walletReason: tonConnection.value.reason,
}));
watch(() => mainStore.growth.used, (used) => {
  if (Number(used) <= 0) growthCapacityBlocked.value = false;
});
const canDeleteSubtree = computed(() => Boolean(activeNode.value?.canDelete));
const deletionMinGeneration = computed(() => Math.min(...(deletionPreview.value?.nodes || []).map((node: any) => Number(node.generation) || 0)));
const deletionMaxGeneration = computed(() => Math.max(...(deletionPreview.value?.nodes || []).map((node: any) => Number(node.generation) || 0)));
const genomeLength = computed(() => activeFlower.value?.genotype?.getLinearLength?.() || 0);
const lineageNodes = computed(() => lineageStore.displayPath.map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const visibleLineageNodes = computed(() => draftLineageNode.value
  ? [{ ...draftLineageNode.value, generationNum: 0 }]
  : lineageNodes.value);
const storageNodes = computed(() => Object.values(lineageStore.nodes).map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const secondaryParentNode = computed<any>(() => (
  flowerStore.secondaryParentNodeId
    ? lineageStore.nodes[flowerStore.secondaryParentNodeId] || null
    : null
));
const partnerSelectableNodeIds = computed(() => storageNodes.value
  .filter((node: any) => node.id !== activeNode.value?.id)
  .map((node: any) => node.id));
const strideOptions = [
  { id: 'refine', label: 'Refine' },
  { id: 'explore', label: 'Explore' },
  { id: 'wild', label: 'Wild' },
] as const;
const contextSource = () => flowerStore.environmentContextSource || flowerStore.getSimulationSettings().contextSource || [];
const cloneContextSource = (source: any[] = []) => JSON.parse(JSON.stringify(source || []));
const closeLineageOverlays = () => { lineageOverlayCloseKey.value += 1; };
const closePanel = () => { isPanelOpen.value = false; };
const togglePanel = () => {
  if (!isPanelOpen.value && !labActionStates.value.settings.enabled) return;
  isPanelOpen.value = !isPanelOpen.value;
  if (isPanelOpen.value) closeLineageOverlays();
};
const openPartnerPicker = () => {
  closeLineageOverlays();
  if (partnerSelectableNodeIds.value.length === 0) {
    uiStore.addToast({
      type: 'info',
      title: 'Cross-Pollination',
      message: 'Breed or acquire a second flower in your Lineage Vault to cross-pollinate two parents.',
    });
    return;
  }
  partnerPickerOpen.value = true;
};
const selectSecondaryParent = (node: any) => {
  flowerStore.setSecondaryParentNodeId(node?.id || null);
  partnerPickerOpen.value = false;
  if (labMode.value === 'mutation') void createMutationDraft();
};
const clearSecondaryParent = () => {
  flowerStore.setSecondaryParentNodeId(null);
  if (labMode.value === 'mutation') void createMutationDraft();
};
const selectMutationStride = (stride: 'refine' | 'explore' | 'wild') => {
  if (flowerStore.mutationStride === stride) return;
  flowerStore.setMutationStride(stride);
  if (labMode.value === 'mutation') void createMutationDraft();
};
const toggleLockShape = () => {
  flowerStore.setLockShape(!flowerStore.lockShape);
  if (labMode.value === 'mutation') void createMutationDraft();
};
const toggleLockColor = () => {
  flowerStore.setLockColor(!flowerStore.lockColor);
  if (labMode.value === 'mutation') void createMutationDraft();
};
const handleBreedingChange = () => {
  if (labMode.value === 'mutation') void createMutationDraft();
};
watch(() => props.active, (active) => {
  if (active) return;
  closeLineageOverlays();
  closePanel();
  partnerPickerOpen.value = false;
  stopComparison();
  showGenotypeViewer.value = false;
  deletionPreview.value = null;
  contextInheritancePreview.value = null;
});
const startComparison = () => {
  if (labActionStates.value.compare.enabled) isComparingDraft.value = true;
};
const stopComparison = () => { isComparingDraft.value = false; };

const settleGrowthReservation = async (reservation: any, result: any = null) => {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await mainStore.gameAction('commitGrowth', {
        reservationId: reservation.reservationId,
        actualCells: result?.actualCells || 0,
        age: result?.age || 0,
        cellCount: result?.rootCellCount || result?.cellCount || 0,
      }, `commit-${reservation.reservationId}`);
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError;
};

const capturePreview = async (node: any, revision = String(Date.now()), { required = false } = {}) => {
  if (!node?.id || !node?.selectedContextId) {
    if (required) throw new Error('The selected flower composition cannot be captured.');
    return null;
  }
  let result: any = null;
  let lastError: unknown = null;
  const attempts = required ? 2 : 1;
  for (let attempt = 0; attempt < attempts && !result; attempt += 1) {
    try {
      result = await previewStore.captureAndUpload(
        node.id,
        node.selectedContextId,
        plantEvolutionRef.value,
        revision,
        { required },
      );
    } catch (error) {
      lastError = error;
      if (!required) break;
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    }
  }
  if (!result && required) throw lastError || new Error('Flower preview capture returned no image.');
  if (!result) return null;
  const patch = { preview: result.preview || node.preview || null, thumbnailUrl: result.thumbnailUrl || null };
  if (lineageStore.nodes[node.id]) lineageStore.nodes[node.id] = { ...lineageStore.nodes[node.id], ...patch };
  gardenStore.items = (gardenStore.items as any[]).map((item: any) => (
    item.nodeId === node.id && item.contextId === node.selectedContextId ? { ...item, ...patch } : item
  )) as any;
  return result;
};

const capturePreviewWithRenderer = async (node: any, renderer: any, revision = String(Date.now()), { required = false } = {}) => {
  if (!node?.id || !node?.selectedContextId || !renderer?.captureThumbnail) {
    if (required) throw new Error('The selected flower composition cannot be captured.');
    return null;
  }
  const result = await previewStore.captureAndUpload(
    node.id,
    node.selectedContextId,
    renderer,
    revision,
    { required },
  );
  if (!result) return null;
  const patch = { preview: result.preview || node.preview || null, thumbnailUrl: result.thumbnailUrl || null };
  if (lineageStore.nodes[node.id]) lineageStore.nodes[node.id] = { ...lineageStore.nodes[node.id], ...patch };
  gardenStore.items = (gardenStore.items as any[]).map((item: any) => (
    item.nodeId === node.id && item.contextId === node.selectedContextId ? { ...item, ...patch } : item
  )) as any;
  return result;
};

const previewSubtreeDeletion = async (nodeId?: string) => {
  if (!labActionStates.value.deleteSubtree.enabled) return;
  closePanel();
  const targetId = nodeId || activeNode.value?.id;
  const targetNode: any = targetId ? lineageStore.nodes[targetId] : null;
  if (!targetNode?.canDelete) return;
  try { deletionPreview.value = await lineageStore.previewDeleteSubtree(targetId); }
  catch (error) { uiStore.addToast({ type: 'error', title: 'Deletion unavailable', message: error instanceof Error ? error.message : 'Could not inspect this lineage.' }); }
};

const confirmSubtreeDeletion = async () => {
  if (!deletionPreview.value || deletionBusy.value || !canDeleteSubtree.value) return;
  deletionBusy.value = true;
  try {
    const removedIds = new Set(deletionPreview.value.nodes.map((node: any) => node.id));
    await lineageStore.deleteLocalSubtree(deletionPreview.value);
    gardenStore.forgetNodes([...removedIds]);
    if (flowerStore.secondaryParentNodeId && removedIds.has(flowerStore.secondaryParentNodeId)) {
      flowerStore.setSecondaryParentNodeId(null);
    }
    deletionPreview.value = null;
    uiStore.addToast({ type: 'warning', title: 'Lineage deleted', message: `${removedIds.size} local flower${removedIds.size === 1 ? '' : 's'} removed.` });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Deletion failed', message: error instanceof Error ? error.message : 'The lineage could not be deleted.' });
  } finally { deletionBusy.value = false; }
};

const previewParentContextInheritance = () => {
  if (!labActionStates.value.deleteContext.enabled) return;
  if (!activeNode.value?.contextOverrideId || !activeNode.value?.primaryParentNodeId) return;
  const parent: any = lineageStore.nodes[activeNode.value.primaryParentNodeId];
  if (!parent?.effectiveContextId) return;
  closeLineageOverlays();
  contextInheritancePreview.value = {
    nodeId: activeNode.value.id,
    generation: Number(activeNode.value.generation) || 0,
    attachedContextId: String(activeNode.value.contextOverrideId).slice(0, 8),
    parentContextId: String(parent.effectiveContextId).slice(0, 8),
    parentGeneration: Number(parent.generation) || 0,
  };
};

const confirmParentContextInheritance = async () => {
  const preview = contextInheritancePreview.value;
  if (!preview || actionBusy.value || activeNode.value?.id !== preview.nodeId || !labActionStates.value.deleteContext.enabled) return;
  actionBusy.value = true;
  try {
    await lineageStore.clearContext(activeNode.value);
    contextInheritancePreview.value = null;
    uiStore.addToast({ type: 'success', title: 'Parent chemistry applied', message: `Generation ${preview.generation} now inherits ${preview.parentContextId}.` });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Context unchanged', message: error instanceof Error ? error.message : 'Parent chemistry could not be applied.' });
  } finally { actionBusy.value = false; }
};

const removeSavedContext = async (context: any) => {
  if (!labActionStates.value.removeContext.enabled || !activeNode.value?.id || !context?.id) return;
  try { await lineageStore.removeContextVariant(activeNode.value.id, context.id); }
  catch (error) {
    uiStore.addToast({ type: 'error', title: 'Context link retained', message: error instanceof Error ? error.message : 'The context link could not be removed.' });
  }
};

const scheduleActiveSpecimenSave = () => {
  // Explicit Grow/Keep/Mint paths persist after their operation finishes. Ignore
  // their intermediate renderer notifications so one state is not uploaded twice.
  if (hasDraft.value || actionBusy.value || minting.value || !activeNode.value?.id) return;
  const scheduledNodeId = activeNode.value.id;
  const scheduledContextId = activeNode.value.selectedContextId;
  window.clearTimeout(specimenSaveTimer);
  specimenSaveTimer = window.setTimeout(async () => {
    if (hasDraft.value || actionBusy.value || minting.value
      || activeNode.value?.id !== scheduledNodeId
      || activeNode.value?.selectedContextId !== scheduledContextId) return;
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
    if (!specimen) return;
    await lineageStore.persistSpecimen(scheduledNodeId, specimen).catch(() => {});
    if (hasDraft.value || actionBusy.value || minting.value
      || activeNode.value?.id !== scheduledNodeId
      || activeNode.value?.selectedContextId !== scheduledContextId) return;
    await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()));
  }, 350);
};

const persistActiveSpecimenNow = async () => {
  if (hasDraft.value || !activeNode.value?.id) return null;
  window.clearTimeout(specimenSaveTimer);
  const nodeId = activeNode.value.id;
  const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
  if (specimen) await lineageStore.persistSpecimen(nodeId, specimen).catch(() => {});
  return specimen;
};

const createNewFlower = (parentGeno: any = null) => {
  const genotype = parentGeno ? parentGeno.mutate(0, 0) : flowerStore.generateGenotype();
  if (!parentGeno) {
    flowerStore.setMutationRangeStart(0);
    flowerStore.setMutationRangeEnd(genotype.getLinearLength());
  }
  const flower: any = flowerStore.createFlower(genotype);
  flower.genotype = genotype;
  flower.previewAutoGrowAge = flowerStore.mutationAutoGrowAge;
  return flower;
};

const createRegrownFlower = (sourceFlower) => {
  if (!sourceFlower?.genotype) return null;
  const genotype = sourceFlower.genotype.mutate?.(0, 0) || sourceFlower.genotype;
  const flower: any = flowerStore.createFlower(genotype);
  flower.genotype = genotype;
  flower.previewAutoGrowAge = sourceFlower.previewAutoGrowAge ?? flowerStore.mutationAutoGrowAge;
  if (sourceFlower.mutationParams) flower.mutationParams = { ...sourceFlower.mutationParams };
  return flower;
};

const createMutationParentPreview = (
  parentNode = activeNode.value,
  sourceFlower = parentFlower.value,
  batchId = '',
  parentSnapshot: any = null,
  parentFormLabel = '',
) => {
  if (!sourceFlower?.genotype) return null;
  const genotype = sourceFlower.genotype.mutate?.(0, 0) || sourceFlower.genotype;
  const flower: any = flowerStore.createFlower(genotype, { contextSource: parentNode?.contextSource || contextSource() });
  flower.genotype = genotype;
  const resolvedSnapshot = parentSnapshot
    ? { version: 1, biology: parentSnapshot }
    : (sourceFlower?.previewSpecimenSnapshot?.biology
      && Number(sourceFlower.previewSpecimenSnapshot.biology.age) >= flowerStore.mutationAutoGrowAge
      && Number(sourceFlower.previewSpecimenSnapshot.biology.morphogenesisVersion) >= 2
      ? sourceFlower.previewSpecimenSnapshot
      : null);
  flower.previewSpecimenSnapshot = resolvedSnapshot;
  flower.formLabel = parentFormLabel || sourceFlower?.formLabel || '';
  flower.previewAutoGrowAge = resolvedSnapshot?.biology?.age ?? flowerStore.mutationAutoGrowAge;
  flower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    parentGeneration: Number(parentNode?.generation) || 0,
    childGeneration: (Number(parentNode?.generation) || 0) + 1,
    contextMode: parentNode?.contextOverrideId ? 'mutated' : 'inherited',
  };
  return {
    id: `parent-${Date.now()}-${flower.id}`,
    batchId,
    flower,
    parent: true,
  };
};

const summarizeMutation = (parentGeno, childGeno) => {
  let changedGenes = 0;
  let changedBases = 0;
  let totalBases = 0;
  parentGeno.genes.forEach((parentGene, index) => {
    const parent = parentGene.sequence || '';
    const child = childGeno.genes[index]?.sequence || '';
    let changed = false;
    const length = Math.max(parent.length, child.length);
    totalBases += length;
    for (let i = 0; i < length; i += 1) if (parent[i] !== child[i]) { changedBases += 1; changed = true; }
    if (changed) changedGenes += 1;
  });
  return { changedGenes, totalGenes: parentGeno.genes.length, changedBases, totalBases };
};

const createMutatedContextSource = (index: number, genotype: any, parentNode = activeNode.value) => {
  if (!flowerStore.mutationContextEnabled) return null;
  const parentSource = parentNode?.contextSource || contextSource();
  return flowerStore.createMutatedContextSource(parentSource, index, {
    seed: `${parentNode?.id || 'root'}:${genotype?.toHexString?.() || ''}`,
  });
};

onMounted(async () => {
  try {
    if (lineageStore.selectedNode) return;
    const restored = await lineageStore.bootstrap();
    if (restored) {
      startupFlower.value = null;
      return;
    }
    const acquiredNodeId = mainStore.acquiredNodeIds[0];
    if (acquiredNodeId) {
      const acquired = await mainStore.lineageAction('loadNode', { nodeId: acquiredNodeId });
      flowerStore.setEnvironmentContextSource(acquired.context.source, 'acquired');
      const genotype = flowerStore.genotypeFromHexString(acquired.node.genotypeHex);
      const acquiredFlower = flowerStore.createFlower(genotype);
      lineageStore.addAcquiredNode(acquired.node, acquiredFlower, acquired.context.source);
      startupFlower.value = null;
      return;
    }
    await flowerStore.loadCurrentChampionDefault({ adoptContext: false });
    const flower = flowerStore.createFlower(flowerStore.activeGenotype || flowerStore.generateGenotype());
    await lineageStore.createRoot(flower, contextSource(), flowerStore.activeGenotypeSource === 'user' ? 'acquired' : 'generated');
    startupFlower.value = null;
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Lineage unavailable', message: error instanceof Error ? error.message : 'Could not create the persistent lineage.' });
  }
});

const createMutationCandidate = (index = 0, parentNode = activeNode.value, sourceFlower = parentFlower.value, batchId = '') => {
  if (!sourceFlower?.genotype) return;
  const settings = flowerStore.getMutationSettings(sourceFlower.genotype.getLinearLength());
  const genotype = sourceFlower.genotype.mutate(settings.geneRate, settings.opcodeRate, settings);
  const contextOverrideSource = createMutatedContextSource(index, genotype, parentNode);
  const flower: any = flowerStore.createFlower(genotype, contextOverrideSource ? { contextSource: contextOverrideSource } : {});
  flower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    parentGeneration: Number(parentNode?.generation) || 0,
    childGeneration: (Number(parentNode?.generation) || 0) + 1,
    dna: genotype.toHexString().slice(0, 12),
    contextMode: contextOverrideSource ? 'mutated' : 'inherited',
    ...settings,
    ...summarizeMutation(sourceFlower.genotype, genotype),
  };
  return {
    id: `${Date.now()}-${index}-${flower.id || flower.mutationParams.dna}`,
    batchId,
    commitRequestId: `mutation_${globalThis.crypto.randomUUID()}`,
    nodeId: globalThis.crypto.randomUUID(),
    flower,
    contextOverrideSource,
  };
};

const createMutationBatch = async (parentNode = activeNode.value, sourceFlower = parentFlower.value) => {
  const batchId = globalThis.crypto.randomUUID();
  const settings = flowerStore.getMutationSettings(sourceFlower?.genotype?.getLinearLength?.() || 1);
  const partnerNodeId = flowerStore.secondaryParentNodeId && flowerStore.secondaryParentNodeId !== parentNode?.id
    ? flowerStore.secondaryParentNodeId
    : null;
  const screened = await flowerStore.openMutationSelection({
    parentNode,
    parentFlower: sourceFlower,
    secondaryParentNode: partnerNodeId ? lineageStore.nodes[partnerNodeId] || null : null,
    lineageNodes: lineageStore.nodes,
    batchId,
    count: 8,
    createContextForIndex: (index: number) => createMutatedContextSource(index, sourceFlower?.genotype, parentNode),
  });
  const children = (screened.length
    ? screened.map((entry: any, index: number) => {
      const genotype = entry.genotype || entry.flower?.genotype || sourceFlower.genotype;
      const contextOverrideSource = entry.contextOverrideSource || null;
      const flower: any = entry.flower || flowerStore.createFlower(
        genotype,
        contextOverrideSource ? { contextSource: contextOverrideSource } : {},
      );
      flower.mutationParams = {
        previewAge: flowerStore.mutationAutoGrowAge,
        parentGeneration: Number(parentNode?.generation) || 0,
        childGeneration: (Number(parentNode?.generation) || 0) + 1,
        dna: genotype.toHexString().slice(0, 12),
        contextMode: contextOverrideSource ? 'mutated' : 'inherited',
        stride: flowerStore.mutationStride,
        lockShape: flowerStore.lockShape,
        lockColor: flowerStore.lockColor,
        secondaryParentNodeId: entry.secondaryParentNodeId || partnerNodeId || null,
        ...settings,
        ...summarizeMutation(sourceFlower.genotype, genotype),
      };
      return {
        id: `${Date.now()}-${index}-${flower.id || flower.mutationParams.dna}`,
        batchId,
        commitRequestId: `mutation_${globalThis.crypto.randomUUID()}`,
        nodeId: globalThis.crypto.randomUUID(),
        flower,
        contextOverrideSource,
        secondaryParentNodeId: entry.secondaryParentNodeId || partnerNodeId || null,
      };
    })
    : Array.from(
      { length: 8 },
      (_, index) => createMutationCandidate(index, parentNode, sourceFlower, batchId),
    ).filter(Boolean));
  const parent = createMutationParentPreview(
    parentNode,
    sourceFlower,
    batchId,
    (screened as any)?.parentSnapshot || null,
    (screened as any)?.parentFormLabel || '',
  );
  return parent
    ? [...children.slice(0, 4), parent, ...children.slice(4, 8)]
    : children;
};

const trackMutationBatchOpened = (candidates: any[], parentNode: any) => {
  const batchId = candidates[0]?.batchId;
  if (!batchId) return;
  void mainStore.trackProductEvent('mutation_opened', {
    batchId,
    parentNodeId: parentNode?.id || '',
    generation: Number(parentNode?.generation) || 0,
  }, `mutation-opened-${batchId}`);
};

const waitForRendererContextRelease = async () => {
  await nextTick();
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
};

const createMutationDraft = async () => {
  if (!parentFlower.value) return;
  const serial = ++mutationDraftSerial;
  const parentNode = activeNode.value;
  const sourceFlower = parentFlower.value;
  closeLineageOverlays();
  mutationCandidates.value = [];
  draftFlower.value = null;
  mutationScreening.value = true;
  labMode.value = 'mutation';
  isComparingDraft.value = false;
  isPanelOpen.value = false;
  try {
    await waitForRendererContextRelease();
    if (serial !== mutationDraftSerial || labMode.value !== 'mutation') return;
    const candidates = await createMutationBatch(parentNode, sourceFlower);
    if (serial !== mutationDraftSerial || labMode.value !== 'mutation') return;
    mutationCandidates.value = candidates;
    draftFlower.value = candidates.find((candidate: any) => !candidate.parent)?.flower || null;
    trackMutationBatchOpened(candidates, parentNode);
  } finally {
    if (serial === mutationDraftSerial) mutationScreening.value = false;
  }
};

const handleMutate = () => {
  if (!labActionStates.value.mutate.enabled) return;
  void createMutationDraft();
};

const handleKeepDraft = async () => {
  if (!labActionStates.value.keep.enabled || !draftFlower.value) return;
  actionBusy.value = true;
  try {
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.();
    let savedNode: any = null;
    if (labMode.value === 'mutation') {
      savedNode = await lineageStore.commitMutationCandidate({
        parent: activeNode.value,
        flower: draftFlower.value,
        requestId: `mutation_${globalThis.crypto.randomUUID()}`,
        batchId: globalThis.crypto.randomUUID(),
        candidateId: String(draftFlower.value.id || 'legacy-draft'),
        nodeId: globalThis.crypto.randomUUID(),
      });
    } else if (labMode.value === 'new-lineage') {
      savedNode = await lineageStore.commitRootDraft(draftLineageNode.value, draftFlower.value, contextSource(), 'generated');
    } else if (labMode.value === 'chemical-context') {
      await lineageStore.relinkContext(activeNode.value, contextSource());
      lineageStore.nodes[activeNode.value.id] = { ...lineageStore.nodes[activeNode.value.id], flower: draftFlower.value };
      savedNode = lineageStore.nodes[activeNode.value.id];
    }
    if (!savedNode) throw new Error('The active Lab mode cannot be saved.');
    if (specimen) await lineageStore.persistSpecimen(savedNode.id, specimen);
    await lineageStore.ensurePersisted(savedNode.id);
    await capturePreview(savedNode, String(specimen?.savedAt || Date.now()));
    const completedMode = labMode.value;
    draftFlower.value = null;
    mutationCandidates.value = [];
    draftLineageNode.value = null;
    labMode.value = 'normal';
    isComparingDraft.value = false;
    isPanelOpen.value = false;
    const feedback = completedMode === 'mutation'
      ? { title: 'Generation accepted', message: `G${lineageStore.selectedNode.generation} saved; ${mainStore.seeds.remaining} seeds remain.` }
      : completedMode === 'new-lineage'
        ? { title: 'Lineage created', message: 'The preview is now stored as a new orphan lineage.' }
        : { title: 'Context linked', message: 'The selected flower now uses the previewed chemical context.' };
    uiStore.addToast({ type: 'success', ...feedback });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Draft not saved', message: error instanceof Error ? error.message : 'Could not save the active Lab mode.' });
  } finally { actionBusy.value = false; }
};

const handleMutationCandidateSelect = async (selection: any) => {
  if (labMode.value !== 'mutation' || actionBusy.value || !selection?.flower || !activeNode.value) return;
  if (!labActionStates.value.keep.enabled) return;
  actionBusy.value = true;
  choosingMutationId.value = String(selection.id || '');
  try {
    const parentNode = activeNode.value;
    const renderer = selection.renderer || null;
    const specimen = await renderer?.getSpecimenSnapshot?.().catch?.(() => null);
    const savedNode = await lineageStore.commitMutationCandidate({
      parent: parentNode,
      flower: selection.flower,
      contextOverrideSource: selection.contextOverrideSource || null,
      secondaryParentNodeId: selection.secondaryParentNodeId || null,
      requestId: selection.commitRequestId,
      batchId: selection.batchId,
      candidateId: selection.id,
      nodeId: selection.nodeId,
    });
    void mainStore.trackProductEvent('mutation_candidate_committed', {
      batchId: selection.batchId,
      candidateId: selection.id,
      nodeId: savedNode.id,
      generation: Number(savedNode.generation) || 0,
    }, `mutation-committed-${savedNode.id}`);
    if (specimen) await lineageStore.persistSpecimen(savedNode.id, specimen).catch(() => {});
    const persistedNode = savedNode;
    const capture = renderer
      ? capturePreviewWithRenderer(persistedNode, renderer, String(specimen?.savedAt || Date.now()))
      : capturePreview(persistedNode, String(specimen?.savedAt || Date.now()));
    void capture.catch((error) => {
      uiStore.addToast({
        type: 'warning',
        title: 'Preview pending',
        message: error instanceof Error ? error.message : 'The flower was saved without a preview.',
      });
    });

    const remainingSeeds = Number(mainStore.seeds.remaining) || 0;
    uiStore.addToast({ type: 'success', title: 'Generation accepted', message: `G${savedNode.generation} saved; ${remainingSeeds} seeds remain.` });
    if (remainingSeeds > 0) {
      mutationCandidates.value = [];
      mutationScreening.value = true;
      const serial = ++mutationDraftSerial;
      try {
        const candidates = await createMutationBatch(persistedNode, selection.flower);
        if (serial !== mutationDraftSerial || labMode.value !== 'mutation') return;
        mutationCandidates.value = candidates;
        draftFlower.value = candidates.find((candidate: any) => !candidate.parent)?.flower || null;
        labMode.value = 'mutation';
        trackMutationBatchOpened(candidates, persistedNode);
      } finally {
        if (serial === mutationDraftSerial) mutationScreening.value = false;
      }
    } else {
      mutationScreening.value = false;
      mutationCandidates.value = [];
      draftFlower.value = null;
      labMode.value = 'normal';
    }
    draftLineageNode.value = null;
    isComparingDraft.value = false;
    isPanelOpen.value = false;
  } catch (error) {
    mutationScreening.value = false;
    uiStore.addToast({ type: 'error', title: 'Mutation not saved', message: error instanceof Error ? error.message : 'Could not save the selected mutation.' });
  } finally {
    actionBusy.value = false;
    choosingMutationId.value = '';
  }
};

const handleDiscardDraft = () => {
  if (!labActionStates.value.discard.enabled) return;
  mutationDraftSerial += 1;
  flowerStore.cancelMutationSelection?.();
  mutationScreening.value = false;
  if ((labMode.value === 'chemical-context' || labMode.value === 'new-lineage') && activeNode.value?.contextSource?.length) {
    flowerStore.setEnvironmentContextSource(activeNode.value.contextSource, activeNode.value.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
  }
  draftFlower.value = null;
  mutationCandidates.value = [];
  draftLineageNode.value = null;
  labMode.value = 'normal';
  isComparingDraft.value = false;
  isPanelOpen.value = false;
  if (parentFlower.value) flowerStore.setActiveGenotype(parentFlower.value.genotype);
};

const handleDraftAgain = () => {
  if (!labActionStates.value.draftAgain.enabled) return;
  if (labMode.value === 'mutation') {
    void createMutationDraft();
    return;
  }
  if (labMode.value === 'new-lineage') {
    const flower = createNewFlower();
    flower.mutationParams = {
      previewAge: flowerStore.mutationAutoGrowAge,
      dna: flower.genotype.toHexString().slice(0, 12),
      genomeLength: flower.genotype.getLinearLength?.() || 0,
    };
    draftFlower.value = flower;
    mutationCandidates.value = [];
    draftLineageNode.value = lineageStore.replaceRootDraftGenotype(draftLineageNode.value, flower);
    return;
  }
  if (labMode.value === 'chemical-context') {
    flowerStore.regenerateEnvironmentContextSource();
    const flower = createRegrownFlower(parentFlower.value);
    if (flower) {
      draftFlower.value = flower;
      mutationCandidates.value = [];
    }
  }
};

const handleGrow = async (steps = 10) => {
  if (!labActionStates.value.grow.enabled || !parentFlower.value) return;
  const requestedSteps = steps === 1 ? 1 : 10;
  actionBusy.value = true;
  let reservation: any = null;
  let growthResult: any = null;
  try {
    if (hasDraft.value) {
      await plantEvolutionRef.value?.growActive?.(requestedSteps, null);
      return;
    }
    const stats = plantEvolutionRef.value?.getStats?.() || {};
    const stored: any = (gardenStore.items as any[]).find((item: any) => item.nodeId === activeNode.value?.id);
    const replayRemaining = activeNode.value?.ownership?.owned
      ? Math.max(0, Number(stored?.age) - Number(stats.age || 0))
      : 0;
    const replaySteps = Math.min(requestedSteps, replayRemaining);
    if (replaySteps > 0) await plantEvolutionRef.value?.growActive?.(replaySteps, null);
    const paidSteps = requestedSteps - replaySteps;
    if (paidSteps <= 0) return;
    // Reservation is temporary headroom, not a prediction of rewrite size.
    // Commit charges only actual cells; a small per-step cap can make a legal
    // multi-cell topology rewrite permanently impossible.
    const localCellCap = Math.max(1, mainStore.growth.remaining);
    reservation = await mainStore.gameAction('reserveGrowth', { requestedCells: localCellCap });
    try {
      growthResult = await plantEvolutionRef.value?.growActive?.(paidSteps, localCellCap);
    } catch (error) {
      await settleGrowthReservation(reservation, growthResult);
      reservation = null;
      throw error;
    }
    await settleGrowthReservation(reservation, growthResult);
    reservation = null;
    growthCapacityBlocked.value = Number(growthResult?.capacityBlockedRequired) > 0;
  } catch (error) {
    if (reservation) {
      await settleGrowthReservation(reservation, growthResult).catch(() => {});
      reservation = null;
    }
    uiStore.addToast({ type: 'error', title: 'Growth unavailable', message: error instanceof Error ? error.message : 'Growth action failed.' });
  } finally {
    actionBusy.value = false;
    if (!hasDraft.value && activeNode.value?.id) {
      window.clearTimeout(specimenSaveTimer);
      const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
      if (specimen) {
        await lineageStore.persistSpecimen(activeNode.value.id, specimen).catch(() => {});
        await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()));
      }
    }
  }
};

const handleRefillGrowth = async () => {
  if (!labActionStates.value.refill.enabled) return;
  actionBusy.value = true;
  try {
    const result = await mainStore.gameAction('refillGrowth');
    growthCapacityBlocked.value = false;
    const recovered = Number(result.recoveredReservedCells) || 0;
    uiStore.addToast({
      type: 'success',
      title: 'Growth refilled',
      message: recovered
        ? `${result.cost} coins spent; ${recovered} pending growth cells settled.`
        : `${result.cost} coins spent.`,
    });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Refill unavailable', message: error instanceof Error ? error.message : 'Could not refill growth.' });
  } finally { actionBusy.value = false; }
};

const handleRegrowCurrent = async (feedback: any = {}) => {
  if (labMode.value === 'mutation') {
    await createMutationDraft();
    return;
  }
  const contextChanged = !draftFlower.value && /^Context |^Flower context/.test(String(feedback?.title || ''));
  if (!(contextChanged ? labActionStates.value.newContext : labActionStates.value.regrow).enabled) return;
  const source = draftFlower.value || parentFlower.value;
  const flower = createRegrownFlower(source);
  if (!flower) return;
  try {
    if (contextChanged) {
      draftFlower.value = flower;
      mutationCandidates.value = [];
      labMode.value = 'chemical-context';
      isComparingDraft.value = false;
      uiStore.addToast({ type: 'info', title: feedback?.title || 'Chemical context preview', message: 'Review the regrown flower, then Keep or discard this context.' });
      return;
    } else if (draftFlower.value) draftFlower.value = flower;
    else lineageStore.nodes[activeNode.value.id] = { ...activeNode.value, flower };
    uiStore.addToast({ type: 'info', title: feedback?.title || 'Flower regrown', message: feedback?.message || 'Current genotype restarted under its resolved chemistry.' });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Context not saved', message: error instanceof Error ? error.message : 'Could not attach context.' });
  }
};

const handleNewLineage = async () => {
  if (!labActionStates.value.newLineage.enabled) return;
  closeLineageOverlays();
  if (!hasDraft.value) await persistActiveSpecimenNow();
  const flower = createNewFlower();
  flower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    dna: flower.genotype.toHexString().slice(0, 12),
    genomeLength: flower.genotype.getLinearLength?.() || 0,
  };
  draftFlower.value = flower;
  mutationCandidates.value = [];
  draftLineageNode.value = lineageStore.beginRootDraft(flower, contextSource(), 'generated');
  labMode.value = 'new-lineage';
  isComparingDraft.value = false;
  isPanelOpen.value = false;
};

const handleNewContext = async () => {
  if (!labActionStates.value.newContext.enabled || (!parentFlower.value && !draftFlower.value)) return;
  closeLineageOverlays();
  if (labMode.value === 'new-lineage' && draftFlower.value && draftLineageNode.value) {
    flowerStore.regenerateEnvironmentContextSource();
    draftLineageNode.value = lineageStore.replaceDraftContextSource(draftLineageNode.value, contextSource(), 'Draft context');
    const flower = createRegrownFlower(draftFlower.value);
    if (flower) {
      draftFlower.value = flower;
      mutationCandidates.value = [];
    }
    isPanelOpen.value = true;
    uiStore.addToast({ type: 'info', title: 'Chemical context draft', message: 'Edit chemistry, then Keep to retain this lineage.' });
    return;
  }
  if (!hasDraft.value) await persistActiveSpecimenNow();
  const flower = createRegrownFlower(parentFlower.value);
  if (!flower) return;
  draftFlower.value = flower;
  mutationCandidates.value = [];
  labMode.value = 'chemical-context';
  isComparingDraft.value = false;
  isPanelOpen.value = false;
  uiStore.addToast({ type: 'info', title: 'Chemical context draft', message: 'Edit chemistry, then Keep to link it or discard to keep the current context.' });
};

const handleSelectContext = async (context: any) => {
  if (!labActionStates.value.selectContext.enabled || !context?.source?.length) return;
  closeLineageOverlays();
  if (labMode.value === 'new-lineage' && draftFlower.value && draftLineageNode.value) {
    flowerStore.setEnvironmentContextSource(context.source, 'draft-selected');
    draftLineageNode.value = lineageStore.selectDraftContext(draftLineageNode.value, context);
    const flower = createRegrownFlower(draftFlower.value);
    if (flower) {
      draftFlower.value = flower;
      mutationCandidates.value = [];
    }
    uiStore.addToast({ type: 'success', title: 'Context selected', message: `${context.name || 'Saved context'} will be kept with this lineage.` });
    return;
  }
  if (!parentFlower.value || !activeNode.value) return;
  const targetNode = activeNode.value;
  actionBusy.value = true;
  try {
    if (!hasDraft.value) await persistActiveSpecimenNow();
    flowerStore.setEnvironmentContextSource(context.source, 'lineage-saved');
    await lineageStore.relinkContext(targetNode, context.source, { contextId: context.id, name: context.name });
    const flower = createRegrownFlower(parentFlower.value);
    if (flower && lineageStore.nodes[targetNode.id]) lineageStore.nodes[targetNode.id] = { ...lineageStore.nodes[targetNode.id], flower };
    draftFlower.value = null;
    mutationCandidates.value = [];
    draftLineageNode.value = null;
    labMode.value = 'normal';
    isComparingDraft.value = false;
    isPanelOpen.value = false;
    uiStore.addToast({
      type: 'success',
      title: 'Context applied',
      message: `${context.name || 'Saved context'} linked to the selected genotype.`,
    });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Context unchanged', message: error instanceof Error ? error.message : 'Could not apply the selected context.' });
  } finally {
    actionBusy.value = false;
  }
};

const restoreNode = async (nodeId) => {
  if (!labActionStates.value.restore.enabled) return;
  mutationDraftSerial += 1;
  flowerStore.cancelMutationSelection?.();
  mutationScreening.value = false;
  await persistActiveSpecimenNow();
  draftFlower.value = null;
  mutationCandidates.value = [];
  draftLineageNode.value = null;
  labMode.value = 'normal';
  isComparingDraft.value = false;
  lineageStore.select(nodeId);
};

const handleMint = async () => {
  if (String(labActionStates.value.mint.status) === 'disconnected' && activeNode.value?.canMint) {
    try { await tonConnectUI?.openModal?.(); }
    catch (error) { uiStore.addToast({ type: 'error', title: 'Wallet unavailable', message: error instanceof Error ? error.message : 'TON wallet connection could not be opened.' }); }
    return;
  }
  if (!labActionStates.value.mint.enabled) return;
  minting.value = true;
  window.clearTimeout(specimenSaveTimer);
  try {
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
    if (specimen && activeNode.value?.id) {
      await lineageStore.persistSpecimen(activeNode.value.id, specimen).catch(() => {});
    }
    await capturePreview(activeNode.value, String(specimen?.savedAt || Date.now()), { required: true });
    await lineageStore.mintSelected(tonConnectUI);
    uiStore.addToast({ type: 'success', title: 'Lineage minted', message: 'Every generation in the selected path is confirmed on TON.' });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Mint interrupted', message: error instanceof Error ? error.message : 'Minting failed; confirmed generations are retained.' });
  } finally { minting.value = false; }
};

const bakeActiveToGarden = async () => {
  if (hasDraft.value || !activeNode.value) return null;
  window.clearTimeout(specimenSaveTimer);
  const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.();
  if (!specimen?.bakedMesh) return null;
  await lineageStore.persistSpecimen(activeNode.value.id, specimen);
  await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()), { required: true });
  return gardenStore.bakeSelected(specimen, plantEvolutionRef.value?.getStats?.() || {});
};

const openGarden = () => emit('open-garden');

defineExpose({ prepareGarden: bakeActiveToGarden });

onBeforeUnmount(() => {
  window.clearTimeout(specimenSaveTimer);
  flowerStore.cancelMutationSelection?.();
  if (!hasDraft.value && activeNode.value?.id) {
    void plantEvolutionRef.value?.getSpecimenSnapshot?.().then((specimen) => specimen && lineageStore.persistSpecimen(activeNode.value.id, specimen)).catch(() => {});
  }
});
</script>

<style scoped>
.phyto-lab { @apply h-full flex flex-col overflow-hidden bg-void; }
.lab-content {
  @apply flex-1 min-h-0 relative;
  --lab-lineage-top: 0.75rem;
  --lab-lineage-height: 9.5rem;
  --lab-lineage-tree-dropdown-top: 14.85rem;
  --lab-mode-control-top: calc(var(--lab-lineage-top) + var(--lab-lineage-height) - 0.2rem);
  --lab-popup-top: calc(var(--lab-lineage-top) + var(--lab-lineage-height) + 1.55rem);
  --lab-bottom-action-inset: 1rem;
  --lab-bottom-action-size: clamp(3rem, calc((100vw - 3rem) / 5), 4.25rem);
  --lab-bottom-action-gap: 0.75rem;
  --lab-bottom-action-edge: 1rem;
  --lab-stats-bottom: calc(var(--lab-bottom-action-inset) + var(--lab-bottom-action-size) + 0.65rem);
  --lab-popup-bottom: calc(var(--lab-stats-bottom) + 3.45rem);
}
.lab-content.lab-mode-active {
  --lab-mode-control-top: calc(var(--lab-lineage-top) + .35rem);
  --lab-popup-top: calc(var(--lab-lineage-top) + 5.25rem);
  --lab-stats-bottom: calc(var(--lab-bottom-action-inset) + var(--lab-bottom-action-size) + 0.7rem);
  --lab-popup-bottom: calc(var(--lab-bottom-action-inset) + var(--lab-bottom-action-size) + 0.15rem);
}
.lab-loading { @apply absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-black text-white/70; }
.lab-loading strong { @apply font-mono text-xs uppercase tracking-[.16em] text-white/80; }
.lab-loading small { @apply text-[10px] text-white/35; }
.lab-loading-mark { @apply h-8 w-8 rounded-full border border-white/15 border-t-primary-400 animate-spin; }
.lineage-under-panel { @apply absolute pointer-events-auto z-[55]; top: var(--lab-lineage-top); left: calc(.5rem + env(safe-area-inset-left)); right: calc(.5rem + env(safe-area-inset-right)); height: var(--lab-lineage-height); }
.breeding-bar { @apply pointer-events-auto absolute left-1/2 z-[75] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto px-1.5 py-1 font-mono; bottom: calc(var(--lab-bottom-action-inset, 1rem) + var(--lab-bottom-action-size, 3.5rem) + 0.35rem); }
.breeding-bar-normal {
  left: calc(var(--lab-bottom-action-edge, 1rem) + env(safe-area-inset-left));
  bottom: var(--lab-stats-bottom);
  transform: none;
  max-width: calc(100vw - (var(--lab-bottom-action-size) * 2) - var(--lab-bottom-action-gap, 0.75rem) - (var(--lab-bottom-action-edge, 1rem) * 2) - 0.5rem);
  flex-wrap: wrap;
  overflow-x: visible;
}
.breeding-stride { @apply flex shrink-0 items-center gap-0.5 rounded-md bg-black/40 p-0.5; }
.breeding-chip { @apply flex h-7 shrink-0 items-center gap-1 rounded px-2 font-mono text-[8px] uppercase text-dark-300 transition-colors; }
.breeding-chip.active { @apply bg-primary-500/20 text-primary-200; }
.breeding-pin.active, .breeding-partner-chip.active { @apply bg-pink-500/20 text-pink-200; }
.breeding-clear { @apply px-1.5 text-dark-400 hover:text-white; }
.modal-overlay { @apply fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm; }
.modal-content { @apply max-w-2xl; }
.modal-header { @apply flex items-center justify-between border-b border-white/10 p-4 text-white; }
.modal-header h2 { @apply font-mono text-base; }
.modal-header button { @apply flex h-9 w-9 items-center justify-center; }
.deletion-modal { @apply max-w-md; }
.deletion-modal > p { @apply px-4 pt-4 font-mono text-[10px] leading-relaxed text-dark-300; }
.deletion-modal .deletion-blocked { @apply text-red-300; }
.context-inheritance-modal { @apply max-w-md; }
.context-inheritance-modal > p { @apply px-4 pt-4 font-mono text-[10px] leading-relaxed text-dark-300; }
.deletion-actions { @apply flex justify-end gap-2 p-4; }
.deletion-actions button { @apply min-h-10 px-3 disabled:opacity-40; }
@media (min-width: 640px) {
  .lab-content { --lab-bottom-action-size: 4.25rem; --lab-bottom-action-gap: 0.9rem; }
}
@media (max-width: 420px) {
  .lab-content { --lab-bottom-action-gap: 0.5rem; --lab-bottom-action-edge: 0.5rem; }
}
</style>
