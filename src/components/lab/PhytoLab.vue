<template>
  <div class="phyto-lab">
    <div class="lab-content">
      <div v-if="!parentFlower" class="lab-loading" role="status" aria-live="polite">
        <span class="lab-loading-mark" aria-hidden="true" />
        <strong>Preparing flower</strong>
        <small>Resolving genotype and chemical context…</small>
      </div>
      <PlantEvolution
        ref="plantEvolutionRef"
        :flower="parentFlower"
        :draft-flower="draftFlower"
        :auto-grow-to-age="parentFlower?.previewAutoGrowAge ?? flowerStore.mutationAutoGrowAge"
        :draft-auto-grow-to-age="draftFlower?.mutationParams?.previewAge ?? flowerStore.mutationAutoGrowAge"
        :mutation-mode="labMode === 'mutation'"
        :workflow-mode="labMode"
        :mutation-params="draftFlower?.mutationParams || null"
        :genome-length="genomeLength"
        :show-comparison="isComparingDraft"
        :panel-open="isPanelOpen"
        @close-panel="isPanelOpen = false"
        @toggle-panel="isPanelOpen = !isPanelOpen"
        @regrow-flower="handleRegrowCurrent"
        @renderer-tap="handleGrow(1)"
        @open-garden="openGarden"
        @specimen-change="scheduleActiveSpecimenSave"
      />
      <PhylogeneticTree
        v-if="lineageNodes.length"
        class="lineage-under-panel"
        dropdown-top="calc(var(--lab-lineage-tree-dropdown-top, 13.25rem) + env(safe-area-inset-top))"
        :lineage="lineageNodes"
        :storage="storageNodes"
        :selected-node-id="lineageStore.selectedNodeId || undefined"
        :minting="minting"
        :minting-progress="lineageStore.mintingProgress"
        :deletable="canDeleteSubtree"
        @restore="restoreNode"
        @new-lineage="handleNewLineage"
        @mint="handleMint"
        @view-genotype="showGenotypeViewer = true"
        @delete-subtree="previewSubtreeDeletion"
        @delete-context="removeActiveContext"
        @new-context="handleNewContext"
      />
      <ActionButtons
        :has-draft="hasDraft"
        :draft-mode="labMode"
        :busy="actionBusy"
        :growth-empty="mainStore.growth.remaining <= 0"
        :growth-progress="mainStore.growth.limit ? mainStore.growth.remaining / mainStore.growth.limit : 0"
        :seeds-remaining="mainStore.seeds.remaining"
        :refill-cost="mainStore.growth.refillCost"
        :panel-open="isPanelOpen"
        :states="labActionStates"
        @mutate="handleMutate"
        @draft-again="handleDraftAgain"
        @grow="handleGrow"
        @refill="handleRefillGrowth"
        @regrow="handleRegrowCurrent"
        @keep="handleKeepDraft"
        @discard="handleDiscardDraft"
        @compare-start="isComparingDraft = true"
        @compare-end="isComparingDraft = false"
        @settings="isPanelOpen = !isPanelOpen"
      />
    </div>
    <div v-if="showGenotypeViewer" class="modal-overlay" @click.self="showGenotypeViewer = false">
      <div class="modal-content">
        <div class="modal-header">
          <h2>Genotype Structure</h2>
          <button @click="showGenotypeViewer = false" aria-label="Close genotype viewer"><X :size="18" /></button>
        </div>
        <GenotypeViewer v-if="activeFlower" :genotype="activeFlower.genotype" />
      </div>
    </div>
    <div v-if="deletionPreview" class="modal-overlay" @click.self="deletionPreview = null">
      <div class="modal-content deletion-modal">
        <div class="modal-header"><h2>Delete lineage subtree</h2><button aria-label="Close deletion warning" @click="deletionPreview = null"><X :size="18" /></button></div>
        <p>This permanently removes {{ deletionPreview.nodes.length }} local flower{{ deletionPreview.nodes.length === 1 ? '' : 's' }}, G{{ deletionMinGeneration }}–G{{ deletionMaxGeneration }}. Sibling branches and the parent remain.</p>
        <p v-if="deletionPreview.blockers.length" class="deletion-blocked">Protected generations prevent deletion.</p>
        <div class="deletion-actions">
          <button @click="deletionPreview = null">Cancel</button>
          <button class="danger" :disabled="deletionBusy || deletionPreview.blockers.length" @click="confirmSubtreeDeletion">{{ deletionBusy ? 'Deleting…' : 'Delete subtree' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { X } from 'lucide-vue-next';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import { useFlowerStore } from '../../store/flowerStore.js';
import { useLineageStore } from '../../store/lineageStore.js';
import { useGardenStore } from '../../store/gardenStore.js';
import { useUiStore } from '../../store/uiStore';
import { usePreviewStore } from '../../store/previewStore.js';
import { projectLabActions } from '../../contracts/actionState.js';
import PlantEvolution from './PlantEvolution.vue';
import PhylogeneticTree from './PhylogeneticTree.vue';
import ActionButtons from './ActionButtons.vue';
import GenotypeViewer from './GenotypeViewer.vue';

const mainStore = useStore();
const flowerStore = useFlowerStore();
const lineageStore = useLineageStore();
const gardenStore = useGardenStore();
const uiStore = useUiStore();
const previewStore = usePreviewStore();
const emit = defineEmits<{ (event: 'open-garden'): void }>();
const [tonConnectUI] = useTonConnectUI();
const draftFlower = ref<any>(null);
const labMode = ref<'normal' | 'mutation' | 'new-lineage' | 'chemical-context'>('normal');
const isComparingDraft = ref(false);
const showGenotypeViewer = ref(false);
const minting = ref(false);
const actionBusy = ref(false);
const plantEvolutionRef = ref<any>(null);
const isPanelOpen = ref(false);
const deletionPreview = ref<any>(null);
const deletionBusy = ref(false);
const contextRemovalArmed = ref(false);
let specimenSaveTimer = 0;
const startupFlower = ref<any>(lineageStore.selectedNode
  ? null
  : flowerStore.createFlower(flowerStore.activeGenotype || flowerStore.generateGenotype()));

const activeNode = computed<any>(() => lineageStore.selectedNode);
const parentFlower = computed(() => activeNode.value?.flower || startupFlower.value);
const activeFlower = computed(() => draftFlower.value || parentFlower.value);
const hasDraft = computed(() => Boolean(draftFlower.value));
const labActionStates = computed(() => projectLabActions({
  busy: actionBusy.value,
  connected: mainStore.authenticated,
  hasFlower: Boolean(activeFlower.value),
  hasDraft: hasDraft.value,
  draftMode: labMode.value,
  growthRemaining: mainStore.growth.remaining,
  seedsRemaining: mainStore.seeds.remaining,
  coins: mainStore.coins,
  refillCost: mainStore.growth.refillCost,
}));
const canDeleteSubtree = computed(() => {
  const node: any = activeNode.value;
  return Boolean(node && node.tonDnaId == null && node.canManage && String(node.creatorId) === String(mainStore.profile?.id || ''));
});
const deletionMinGeneration = computed(() => Math.min(...(deletionPreview.value?.nodes || []).map((node: any) => Number(node.generation) || 0)));
const deletionMaxGeneration = computed(() => Math.max(...(deletionPreview.value?.nodes || []).map((node: any) => Number(node.generation) || 0)));
const genomeLength = computed(() => activeFlower.value?.genotype?.getLinearLength?.() || 0);
const lineageNodes = computed(() => lineageStore.displayPath.map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const storageNodes = computed(() => Object.values(lineageStore.nodes).map((node: any) => ({ ...node, generationNum: Number(node.generation) || 0 })));
const contextSource = () => flowerStore.environmentContextSource || flowerStore.getSimulationSettings().contextSource || [];

const settleGrowthReservation = (reservation: any, result: any = null) => mainStore.gameAction('commitGrowth', {
  reservationId: reservation.reservationId,
  actualCells: result?.actualCells || 0,
  age: result?.age || 0,
  cellCount: result?.rootCellCount || result?.cellCount || 0,
}, `commit-${reservation.reservationId}`);

const capturePreview = async (node: any, revision = String(Date.now())) => {
  if (!node?.id) return null;
  const result = await previewStore.captureAndUpload(node.id, plantEvolutionRef.value, revision).catch(() => null);
  if (!result) return null;
  const patch = { preview: result.preview || node.preview || null, thumbnailUrl: result.thumbnailUrl || null };
  if (lineageStore.nodes[node.id]) lineageStore.nodes[node.id] = { ...lineageStore.nodes[node.id], ...patch };
  gardenStore.items = (gardenStore.items as any[]).map((item: any) => item.nodeId === node.id ? { ...item, ...patch } : item) as any;
  return result;
};

const previewSubtreeDeletion = async () => {
  if (!activeNode.value?.id) return;
  try { deletionPreview.value = await lineageStore.previewDeleteSubtree(activeNode.value.id); }
  catch (error) { uiStore.addToast({ type: 'error', title: 'Deletion unavailable', message: error instanceof Error ? error.message : 'Could not inspect this lineage.' }); }
};

const confirmSubtreeDeletion = async () => {
  if (!deletionPreview.value || deletionBusy.value) return;
  deletionBusy.value = true;
  try {
    const removedIds = new Set(deletionPreview.value.nodes.map((node: any) => node.id));
    await lineageStore.deleteLocalSubtree(deletionPreview.value);
    gardenStore.items = gardenStore.items.filter((item: any) => !removedIds.has(item.nodeId));
    deletionPreview.value = null;
    uiStore.addToast({ type: 'warning', title: 'Lineage deleted', message: `${removedIds.size} local flower${removedIds.size === 1 ? '' : 's'} removed.` });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Deletion failed', message: error instanceof Error ? error.message : 'The lineage could not be deleted.' });
  } finally { deletionBusy.value = false; }
};

const removeActiveContext = async () => {
  if (!activeNode.value?.contextOverrideId || !activeNode.value?.primaryParentNodeId) return;
  if (!contextRemovalArmed.value) {
    contextRemovalArmed.value = true;
    uiStore.addToast({ type: 'warning', title: 'Detach chemical context?', message: 'Tap the unlink action again. Descendants using it will keep it from the first linked child.' });
    window.setTimeout(() => { contextRemovalArmed.value = false; }, 5_000);
    return;
  }
  contextRemovalArmed.value = false;
  try {
    await lineageStore.clearContext(activeNode.value);
    uiStore.addToast({ type: 'success', title: 'Context detached', message: 'This genotype now inherits chemistry from its parent.' });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Context unchanged', message: error instanceof Error ? error.message : 'The attached context could not be removed.' });
  }
};

const scheduleActiveSpecimenSave = () => {
  if (hasDraft.value || !activeNode.value?.id) return;
  window.clearTimeout(specimenSaveTimer);
  specimenSaveTimer = window.setTimeout(async () => {
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
    if (specimen && activeNode.value?.id) {
      await lineageStore.persistSpecimen(activeNode.value.id, specimen).catch(() => {});
      await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()));
      const legacyGardenItem: any = (gardenStore.items as any[]).find((item: any) => item.nodeId === activeNode.value.id && !item.specimen);
      if (legacyGardenItem) await gardenStore.bakeSelected(specimen, plantEvolutionRef.value?.getStats?.() || {}).catch(() => {});
    }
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

onMounted(async () => {
  try {
    if (lineageStore.selectedNode) return;
    const restored = await lineageStore.bootstrap();
    if (restored) {
      startupFlower.value = null;
      return;
    }
    const acquiredNodeId = mainStore.snapshot?.acquiredNodeIds?.[0];
    if (acquiredNodeId) {
      const acquired = await mainStore.lineageAction('loadNode', { nodeId: acquiredNodeId });
      flowerStore.setEnvironmentContextSource(acquired.context.source, 'acquired');
      const genotype = flowerStore.genotypeFromHexString(acquired.node.genotypeHex);
      const acquiredFlower = flowerStore.createFlower(genotype);
      lineageStore.addAcquiredNode(acquired.node, acquiredFlower, acquired.context.source);
      startupFlower.value = null;
      return;
    }
    await flowerStore.loadCurrentChampionDefault();
    const flower = flowerStore.createFlower(flowerStore.activeGenotype || flowerStore.generateGenotype());
    await lineageStore.createRoot(flower, contextSource(), flowerStore.activeGenotypeSource === 'user' ? 'acquired' : 'generated');
    startupFlower.value = null;
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Lineage unavailable', message: error instanceof Error ? error.message : 'Could not create the persistent lineage.' });
  }
});

const handleMutate = () => {
  if (!parentFlower.value || actionBusy.value) return;
  const settings = flowerStore.getMutationSettings(parentFlower.value.genotype.getLinearLength());
  const genotype = parentFlower.value.genotype.mutate(settings.geneRate, settings.opcodeRate, settings);
  const flower: any = flowerStore.createFlower(genotype);
  flower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    parentGeneration: activeNode.value.generation,
    childGeneration: activeNode.value.generation + 1,
    dna: genotype.toHexString().slice(0, 12),
    ...settings,
    ...summarizeMutation(parentFlower.value.genotype, genotype),
  };
  draftFlower.value = flower;
  labMode.value = 'mutation';
  isComparingDraft.value = false;
};

const handleKeepDraft = async () => {
  if (!draftFlower.value || actionBusy.value) return;
  actionBusy.value = true;
  try {
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.();
    let savedNode: any = null;
    if (labMode.value === 'mutation') {
      await mainStore.gameAction('acceptMutation', { parentNodeId: activeNode.value.id });
      savedNode = await lineageStore.createChild(activeNode.value, draftFlower.value, null, 'mutation');
    } else if (labMode.value === 'new-lineage') {
      savedNode = await lineageStore.createRoot(draftFlower.value, contextSource(), 'generated');
    } else if (labMode.value === 'chemical-context') {
      const relinked = await lineageStore.relinkContext(activeNode.value, contextSource());
      const affected = new Set(relinked.affectedIds);
      gardenStore.items = (gardenStore.items as any[]).map((item: any) => affected.has(item.nodeId) ? { ...item, specimen: null } : item) as any;
      lineageStore.nodes[activeNode.value.id] = { ...lineageStore.nodes[activeNode.value.id], flower: draftFlower.value };
      savedNode = lineageStore.nodes[activeNode.value.id];
    }
    if (!savedNode) throw new Error('The active Lab mode cannot be saved.');
    if (specimen) await lineageStore.persistSpecimen(savedNode.id, specimen);
    await capturePreview(savedNode, String(specimen?.savedAt || Date.now()));
    const completedMode = labMode.value;
    draftFlower.value = null;
    labMode.value = 'normal';
    isComparingDraft.value = false;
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

const handleDiscardDraft = () => {
  if (labMode.value === 'chemical-context' && activeNode.value?.contextSource?.length) {
    flowerStore.setEnvironmentContextSource(activeNode.value.contextSource, activeNode.value.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
  }
  draftFlower.value = null;
  labMode.value = 'normal';
  isComparingDraft.value = false;
  if (parentFlower.value) flowerStore.setActiveGenotype(parentFlower.value.genotype);
};

const handleDraftAgain = () => {
  if (labMode.value === 'mutation') return handleMutate();
  if (labMode.value === 'new-lineage') return handleNewLineage();
  if (labMode.value === 'chemical-context') {
    flowerStore.regenerateEnvironmentContextSource();
    const flower = createRegrownFlower(parentFlower.value);
    if (flower) draftFlower.value = flower;
  }
};

const handleGrow = async (steps = 10) => {
  if (actionBusy.value || !parentFlower.value) return;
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
    const userId = String(mainStore.profile?.id || '');
    const owned = [activeNode.value?.creatorId, activeNode.value?.ownerUserId].map(String).includes(userId);
    const replayRemaining = owned ? Math.max(0, Number(stored?.age) - Number(stats.age || 0)) : 0;
    const replaySteps = Math.min(requestedSteps, replayRemaining);
    if (replaySteps > 0) await plantEvolutionRef.value?.growActive?.(replaySteps, null);
    const paidSteps = requestedSteps - replaySteps;
    if (paidSteps <= 0) return;
    if (mainStore.growth.remaining <= 0) {
      actionBusy.value = false;
      return handleRefillGrowth();
    }
    // Reservation is temporary headroom, not a prediction of rewrite size.
    // Commit charges only actual cells; a small per-step cap can make a legal
    // multi-cell topology rewrite permanently impossible.
    const localCellCap = Math.max(1, mainStore.growth.remaining);
    const [reservationOutcome, growthOutcome] = await Promise.allSettled([
      mainStore.gameAction('reserveGrowth', { requestedCells: localCellCap }),
      plantEvolutionRef.value?.growActive?.(paidSteps, localCellCap),
    ]);
    if (reservationOutcome.status === 'fulfilled') reservation = reservationOutcome.value;
    if (growthOutcome.status === 'fulfilled') growthResult = growthOutcome.value;
    if (reservation) {
      await settleGrowthReservation(reservation, growthResult);
      reservation = null;
    }
    if (reservationOutcome.status === 'rejected') throw reservationOutcome.reason;
    if (growthOutcome.status === 'rejected') throw growthOutcome.reason;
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
  if (actionBusy.value) return;
  actionBusy.value = true;
  try {
    const result = await mainStore.gameAction('refillGrowth');
    uiStore.addToast({ type: 'success', title: 'Growth refilled', message: `${result.cost} coins spent.` });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Refill unavailable', message: error instanceof Error ? error.message : 'Could not refill growth.' });
  } finally { actionBusy.value = false; }
};

const handleRegrowCurrent = async (feedback: any = {}) => {
  const source = draftFlower.value || parentFlower.value;
  const flower = createRegrownFlower(source);
  if (!flower) return;
  const contextChanged = !draftFlower.value && /^Context |^Flower context/.test(String(feedback?.title || ''));
  try {
    if (contextChanged) {
      draftFlower.value = flower;
      labMode.value = 'chemical-context';
      isComparingDraft.value = false;
      isPanelOpen.value = true;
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
  if (actionBusy.value) return;
  if (!hasDraft.value) await persistActiveSpecimenNow();
  const flower = createNewFlower();
  flower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    dna: flower.genotype.toHexString().slice(0, 12),
    genomeLength: flower.genotype.getLinearLength?.() || 0,
  };
  draftFlower.value = flower;
  labMode.value = 'new-lineage';
  isComparingDraft.value = false;
  isPanelOpen.value = true;
};

const handleNewContext = async () => {
  if (actionBusy.value || !parentFlower.value) return;
  if (!hasDraft.value) await persistActiveSpecimenNow();
  const flower = createRegrownFlower(parentFlower.value);
  if (!flower) return;
  draftFlower.value = flower;
  labMode.value = 'chemical-context';
  isComparingDraft.value = false;
  isPanelOpen.value = true;
  uiStore.addToast({ type: 'info', title: 'Chemical context draft', message: 'Edit chemistry, then Keep to link it or discard to keep the current context.' });
};

const restoreNode = async (nodeId) => {
  await persistActiveSpecimenNow();
  draftFlower.value = null;
  labMode.value = 'normal';
  isComparingDraft.value = false;
  lineageStore.select(nodeId);
};

const handleMint = async () => {
  if (minting.value) return;
  minting.value = true;
  try {
    const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.().catch?.(() => null);
    if (specimen && activeNode.value?.id) {
      await lineageStore.persistSpecimen(activeNode.value.id, specimen).catch(() => {});
      await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()));
    }
    await lineageStore.mintSelected(tonConnectUI);
    uiStore.addToast({ type: 'success', title: 'Lineage minted', message: 'Every generation in the selected path is confirmed on TON.' });
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Mint interrupted', message: error instanceof Error ? error.message : 'Minting failed; confirmed generations are retained.' });
  } finally { minting.value = false; }
};

const bakeActiveToGarden = async () => {
  if (hasDraft.value || !activeNode.value) return null;
  const specimen = await plantEvolutionRef.value?.getSpecimenSnapshot?.();
  if (!specimen?.bakedMesh) return null;
  await lineageStore.persistSpecimen(activeNode.value.id, specimen);
  await capturePreview(activeNode.value, String(specimen.savedAt || Date.now()));
  return gardenStore.bakeSelected(specimen, plantEvolutionRef.value?.getStats?.() || {});
};

const openGarden = async () => {
  try {
    await bakeActiveToGarden();
  } catch (error) {
    uiStore.addToast({ type: 'error', title: 'Garden snapshot failed', message: error instanceof Error ? error.message : 'The current flower could not be saved.' });
  }
  emit('open-garden');
};

defineExpose({ prepareGarden: bakeActiveToGarden });

onBeforeUnmount(() => {
  window.clearTimeout(specimenSaveTimer);
  if (!hasDraft.value && activeNode.value?.id) {
    void plantEvolutionRef.value?.getSpecimenSnapshot?.().then((specimen) => specimen && lineageStore.persistSpecimen(activeNode.value.id, specimen)).catch(() => {});
  }
});
</script>

<style scoped>
.phyto-lab { @apply h-full flex flex-col overflow-hidden bg-void; }
.lab-content {
  @apply flex-1 min-h-0 relative;
  --lab-lineage-top: calc(4.75rem + env(safe-area-inset-top));
  --lab-lineage-height: 8.25rem;
  --lab-lineage-tree-dropdown-top: 13.25rem;
  --lab-mode-control-top: calc(var(--lab-lineage-top) + var(--lab-lineage-height) + 0.55rem);
  --lab-popup-top: calc(var(--lab-lineage-top) + var(--lab-lineage-height) + 2.5rem);
  --lab-bottom-action-inset: calc(1rem + env(safe-area-inset-bottom));
  --lab-bottom-action-size: 4rem;
  --lab-stats-bottom: calc(var(--lab-bottom-action-inset) + var(--lab-bottom-action-size) + 0.35rem);
  --lab-popup-bottom: calc(var(--lab-stats-bottom) + 3.55rem);
  --lab-settings-bottom: calc(var(--lab-bottom-action-inset) + var(--lab-bottom-action-size) + 0.75rem);
}
.lab-loading { @apply absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-black text-white/70; }
.lab-loading strong { @apply font-mono text-xs uppercase tracking-[.16em] text-white/80; }
.lab-loading small { @apply text-[10px] text-white/35; }
.lab-loading-mark { @apply h-8 w-8 rounded-full border border-white/15 border-t-primary-400 animate-spin; }
.lineage-under-panel { @apply absolute pointer-events-auto z-[55]; top: var(--lab-lineage-top); left: calc(.75rem + env(safe-area-inset-left)); right: calc(.75rem + env(safe-area-inset-right)); height: var(--lab-lineage-height); }
.modal-overlay { @apply fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl; }
.modal-content { @apply flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-black/80 shadow-glass; }
.modal-header { @apply flex items-center justify-between border-b border-white/10 p-4 text-white; }
.modal-header h2 { @apply font-mono text-base; }
.modal-header button { @apply flex h-9 w-9 items-center justify-center rounded-lg bg-white/5 text-dark-400; }
.deletion-modal { @apply max-w-md; }
.deletion-modal > p { @apply px-4 pt-4 font-mono text-[10px] leading-relaxed text-dark-300; }
.deletion-modal .deletion-blocked { @apply text-red-300; }
.deletion-actions { @apply flex justify-end gap-2 p-4; }
.deletion-actions button { @apply rounded-lg border border-white/10 bg-white/5 px-3 py-2 font-mono text-[9px] uppercase text-dark-300 disabled:opacity-40; }
.deletion-actions button.danger { @apply border-red-500/30 bg-red-500/15 text-red-200; }
</style>
