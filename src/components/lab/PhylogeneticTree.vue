<template>
  <section class="lineage-navigator">
    <div class="generation-ribbon generation-filmstrip">
      <div class="generation-carousel custom-scrollbar" aria-label="Active lineage generations" @scroll="contextOpen = false">
        <article
          v-for="generation in lineage"
          :key="generation.id"
          class="generation-card"
          :class="{ active: generation.id === selectedNodeId }"
        >
          <button class="generation-select" type="button" :aria-label="`Open generation ${generation.generationNum}`" @click="selectGeneration(generation)">
            <FlowerThumbnail class="generation-thumbnail" :src="generation.thumbnailUrl" :node-id="generation.id" :fallback-size="15" />
            <span class="generation-copy">
              <strong>G{{ generation.generationNum }}</strong>
              <small v-if="contextHashLabel(generation)"><Link2 v-if="!generation.contextOverrideId && generation.primaryParentNodeId" :size="9" /><FlaskConical v-else :size="9" />{{ contextHashLabel(generation) }}</small>
              <em v-if="generation.id === selectedNodeId">{{ dnaLabel(generation) }}</em>
              <i v-if="generation.tonDnaId !== null && generation.tonDnaId !== undefined">#{{ generation.tonDnaId }}</i>
            </span>
          </button>
          <span v-if="minting && generation.id === selectedNodeId && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
        </article>
      </div>
    </div>
    <div class="lineage-toolbar">
      <button class="tree-toggle" type="button" :class="{ active: treeOpen }" :aria-expanded="treeOpen" title="Open lineage tree" @click="toggleTree">
        <GitFork :size="15" aria-hidden="true" />
        <b>Tree</b>
        <span>{{ storage.length }}</span>
      </button>
      <div
        v-if="activeGeneration"
        class="lineage-actions"
        :class="{ 'mint-visible': activeGeneration.tonDnaId === null || activeGeneration.tonDnaId === undefined }"
      >
        <button
          v-if="activeGeneration.tonDnaId === null || activeGeneration.tonDnaId === undefined"
          class="mint fc-control fc-control-chain fc-control-chain-primary"
          :title="state('mint').reason || 'Mint active lineage'"
          aria-label="Mint active lineage"
          :disabled="minting || !state('mint').enabled"
          @click.stop="requestMint"
        ><span v-if="minting" class="generation-spinner" /><Wallet v-else :size="14" /><b>{{ minting ? 'Minting' : 'Mint' }}</b></button>
        <div class="context-menu" @click.stop>
          <button type="button" class="context-menu-trigger fc-control" title="Genotype chemistry" aria-label="Open genotype chemistry" :aria-expanded="contextOpen" @click="toggleContextMenu">
            <FlaskConical :size="13" /><i>{{ contextBadgeLabel({ id: activeGeneration.effectiveContextId }) }}</i><ChevronDown :size="12" aria-hidden="true" />
          </button>
        </div>
        <Teleport to="body">
          <section v-if="contextOpen" class="context-menu-panel fc-menu" :style="contextPanelStyle" role="dialog" aria-label="Genotype chemistry" @click.stop>
          <header class="context-panel-header">
            <span><small>Chemistry</small><strong>Generation {{ activeGeneration.generationNum }}</strong></span>
            <i>{{ contextProvenance(activeGeneration) }}</i>
          </header>
          <div class="context-panel-scroll custom-scrollbar">
            <section class="context-section">
              <div class="context-section-label"><span>Current</span><small>{{ contextBadgeLabel({ id: activeGeneration.effectiveContextId }) }}</small></div>
              <article class="context-current">
                <span>
                  <b class="fc-menu-row-title">{{ currentContextName(activeGeneration) }}</b>
                  <small class="fc-menu-row-meta">{{ contextChemistryTraits(activeGeneration) }}</small>
                </span>
                <i class="context-row-state">In use</i>
              </article>
              <button
                v-if="activeGeneration.contextOverrideId && activeGeneration.primaryParentNodeId"
                type="button"
                class="context-parent-action fc-control"
                :disabled="!state('deleteContext').enabled"
                :title="state('deleteContext').reason || 'Use chemistry inherited from the parent genotype'"
                @click.stop="requestParentContext"
              ><Link2 :size="13" aria-hidden="true" />Use parent chemistry</button>
            </section>
            <section class="context-section saved-contexts">
              <div class="context-section-label"><span>Saved variants</span><small>{{ genotypeContexts(activeGeneration).length }}</small></div>
              <p v-if="!genotypeContexts(activeGeneration).length" class="context-list-empty">No other chemistry saved for this genotype.</p>
              <div
                v-for="context in genotypeContexts(activeGeneration)"
                :key="context.id"
                class="context-option-row"
              >
                <button
                  type="button"
                  class="context-option fc-menu-row"
                  :title="state('selectContext').reason || `Use ${contextDisplayName(context)}`"
                  :disabled="!state('selectContext').enabled"
                  @click="selectSavedContext(context)"
                >
                  <span>
                    <b class="fc-menu-row-title">{{ contextDisplayName(context) }}</b>
                    <small class="context-id">{{ contextBadgeLabel(context) }}</small>
                    <small class="fc-menu-row-meta">{{ contextChemistryTraits(context) }}</small>
                  </span>
                  <i class="context-row-state">Use</i>
                </button>
                <button
                  v-if="canRemoveLibraryContext(activeGeneration, context)"
                  type="button"
                  class="context-remove fc-icon-button"
                  :aria-label="`Remove ${contextDisplayName(context)} from saved variants`"
                  :disabled="!state('removeContext').enabled"
                  :title="state('removeContext').reason || 'Remove this local saved variant'"
                  @click.stop="removeSavedContext(context)"
                ><Trash2 :size="13" aria-hidden="true" /></button>
              </div>
            </section>
          </div>
          <footer class="context-panel-footer">
            <button
              type="button"
              class="context-create fc-control fc-control-accent"
              :title="state('newContext').reason || 'Create a chemistry variant for this genotype'"
              :disabled="!state('newContext').enabled"
              @click.stop="startNewContext"
            >
              <Plus :size="14" aria-hidden="true" />New chemistry
            </button>
          </footer>
          </section>
        </Teleport>
      </div>
    </div>

    <LineageTreeDialog
      :open="treeOpen"
      :nodes="storage"
      :active-path="lineage"
      :selected-node-id="selectedNodeId"
      :allow-new-lineage="true"
      :allow-delete-selected="deletable"
      :new-lineage-state="state('newLineage')"
      :delete-state="state('deleteSubtree')"
      :dropdown-top="dropdownTop"
      title="Lineage tree"
      :subtitle="`${storage.length} retained flowers · choose any branch`"
      variant="dropdown"
      @close="treeOpen = false"
      @select="selectStored"
      @new-lineage="requestNewLineage"
      @delete-selected="requestDelete"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ChevronDown, FlaskConical, GitFork, Link2, Plus, Trash2, Wallet } from 'lucide-vue-next';
import { Chemical } from '../../flower/chemical.js';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';
import LineageTreeDialog from './LineageTreeDialog.vue';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  storage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
  deletable: { type: Boolean, default: false },
  states: { type: Object as any, default: () => ({}) },
  dropdownTop: { type: String, default: 'calc(13.25rem + env(safe-area-inset-top))' },
  closeOverlayKey: { type: Number, default: 0 },
});

const emit = defineEmits(['restore', 'new-lineage', 'mint', 'view-genotype', 'delete-subtree', 'inherit-context', 'remove-context', 'new-context', 'select-context', 'overlay-open']);
const treeOpen = ref(false);
const contextOpen = ref(false);
const contextPanelStyle = ref<Record<string, string>>({});
const activeGeneration = computed(() => props.lineage.find((node: any) => node.id === props.selectedNodeId) || props.lineage[props.lineage.length - 1] || null);
const state = (name: string) => props.states[name] || { enabled: false, reason: 'Action state is unavailable.' };

const placeContextPanel = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return;
  const actionAnchor = target.closest('.lineage-actions') || target;
  const actionRect = actionAnchor.getBoundingClientRect();
  const width = Math.min(360, Math.max(0, window.innerWidth - 16));
  const left = Math.max(8, Math.min(actionRect.right - width, window.innerWidth - width - 8));
  const targetHeight = Math.min(432, Math.max(260, window.innerHeight * 0.56));
  const top = Math.max(8, Math.min(actionRect.bottom + 8, window.innerHeight - targetHeight - 76));
  contextPanelStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `min(27rem, calc(100dvh - ${Math.round(top + 76)}px))`,
  };
};

watch(() => props.closeOverlayKey, () => {
  treeOpen.value = false;
  contextOpen.value = false;
});

watch(() => props.selectedNodeId, () => {
  contextOpen.value = false;
});

const toggleTree = () => {
  treeOpen.value = !treeOpen.value;
  if (treeOpen.value) {
    contextOpen.value = false;
    emit('overlay-open');
  }
};

const toggleContextMenu = (event: MouseEvent) => {
  contextOpen.value = !contextOpen.value;
  if (contextOpen.value) {
    treeOpen.value = false;
    placeContextPanel(event.currentTarget);
    emit('overlay-open');
  }
};

const selectGeneration = (node: any) => {
  if (state('restore').enabled && node.id !== props.selectedNodeId) emit('restore', node.id);
};

const selectStored = (node: any) => {
  treeOpen.value = false;
  if (state('restore').enabled && node.id !== props.selectedNodeId) emit('restore', node.id);
};

const startNewContext = () => {
  if (!state('newContext').enabled) return;
  contextOpen.value = false;
  treeOpen.value = false;
  emit('new-context');
};

const requestParentContext = () => {
  if (!state('deleteContext').enabled) return;
  contextOpen.value = false;
  emit('inherit-context');
};

const removeSavedContext = (context: any) => {
  if (!state('removeContext').enabled) return;
  emit('remove-context', context);
};

const selectSavedContext = (context: any) => {
  if (!state('selectContext').enabled) return;
  contextOpen.value = false;
  treeOpen.value = false;
  emit('select-context', context);
};

const requestMint = () => { if (state('mint').enabled && !props.minting) emit('mint'); };
const requestNewLineage = () => {
  if (!state('newLineage').enabled) return;
  treeOpen.value = false;
  emit('new-lineage');
};
const requestDelete = (nodeId: string) => {
  if (!state('deleteSubtree').enabled) return;
  treeOpen.value = false;
  emit('delete-subtree', nodeId);
};

const contextHashLabel = (node: any) => {
  const value = String(node.contextOverrideId || node.effectiveContextId || '');
  return /^[0-9a-f]{12,}$/i.test(value) ? value.slice(0, 12) : '';
};
const genotypeContexts = (node: any) => (node.contextLibrary || [])
  .filter((context: any) => context?.source?.length)
  .filter((context: any) => context.id !== (node.contextOverrideId || node.effectiveContextId))
  .sort((left: any, right: any) => Number(right.createdAt || 0) - Number(left.createdAt || 0));
const contextBadgeLabel = (context: any) => {
  const value = String(context?.id || '');
  if (!value) return 'local';
  if (/^[0-9a-f]{8,}$/i.test(value)) return value.slice(0, 8);
  return value.replace(/^ctx[_:-]?/i, '').slice(0, 8) || value.slice(0, 8);
};
const contextDisplayName = (context: any) => String(context?.name || '').trim() || `Chemistry ${contextBadgeLabel(context)}`;
const currentContextEntry = (node: any) => (node?.contextLibrary || []).find((context: any) => context.id === node?.effectiveContextId);
const currentContextName = (node: any) => currentContextEntry(node)?.name || `Chemistry ${contextBadgeLabel({ id: node?.effectiveContextId })}`;
const contextProvenance = (node: any) => node?.contextOverrideId ? 'Attached' : node?.primaryParentNodeId ? 'Inherited' : 'Local';
const canRemoveLibraryContext = (node: any, context: any) => {
  const activeId = node?.contextOverrideId || node?.effectiveContextId;
  return Boolean(context?.id && context.id !== activeId);
};
const sourceForContext = (entry: any) => Array.isArray(entry?.contextSource) ? entry.contextSource : Array.isArray(entry?.source) ? entry.source : [];
const moleculeForSourceItem = (item: any) => item?.molecule || item?.chemical || item;
const atomSymbol = (node: any) => {
  if (typeof node?.symbol === 'string') return node.symbol;
  if (typeof node?.element === 'string') return node.element;
  if (node?.type !== undefined) return Chemical.getAtomSymbol({ type: node.type });
  return 'X';
};
const bondOrder = (edge: any) => Number(edge?.order ?? edge?.type ?? 0) + 1;
const contextChemistryTraits = (entry: any) => {
  const source = sourceForContext(entry);
  const elements = new Map<string, number>();
  let atomCount = 0;
  let bondCount = 0;
  let charge = 0;
  let piBonds = 0;
  let cyclic = 0;
  for (const item of source) {
    const molecule = moleculeForSourceItem(item);
    const nodes = Array.isArray(molecule?.nodes) ? molecule.nodes : [];
    const edges = Array.isArray(molecule?.edges) ? molecule.edges : [];
    atomCount += nodes.length;
    bondCount += edges.length;
    for (const node of nodes) {
      const symbol = atomSymbol(node);
      elements.set(symbol, (elements.get(symbol) || 0) + 1);
      charge += Number(node?.formalCharge ?? node?.charge ?? 0) || 0;
    }
    for (const edge of edges) {
      if (bondOrder(edge) > 1) piBonds += 1;
      if (edge?.cyclic) cyclic += 1;
    }
  }
  if (!atomCount) return 'empty chemistry';
  const formula = [...elements.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([symbol, count]) => `${symbol}${count > 1 ? count : ''}`)
    .join(' ');
  const traits = [formula, `${bondCount} bonds`];
  if (charge) traits.push(`q${charge > 0 ? '+' : ''}${charge}`);
  if (piBonds) traits.push(`${piBonds} pi`);
  if (cyclic) traits.push(`${cyclic} cyclic`);
  return traits.join(' · ');
};
const dnaLabel = (node: any) => String(node.genotypeHex || node.id || '').replace(/^fc01/i, '').slice(0, 8) || 'local';

const closeContextFromOutside = (event: PointerEvent) => {
  if (!contextOpen.value || !(event.target instanceof Element)) return;
  if (event.target.closest('.context-menu-panel, .context-menu-trigger')) return;
  contextOpen.value = false;
};
const closeContextFromKeyboard = (event: KeyboardEvent) => {
  if (event.key === 'Escape') contextOpen.value = false;
};
const closeContextFromViewport = () => { contextOpen.value = false; };

onMounted(() => {
  document.addEventListener('pointerdown', closeContextFromOutside);
  document.addEventListener('keydown', closeContextFromKeyboard);
  window.addEventListener('resize', closeContextFromViewport);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeContextFromOutside);
  document.removeEventListener('keydown', closeContextFromKeyboard);
  window.removeEventListener('resize', closeContextFromViewport);
});
</script>

<style scoped>
.lineage-navigator { @apply relative flex h-full w-full min-w-0 flex-col items-stretch gap-2; }
.generation-filmstrip { @apply flex min-h-[6.5rem] w-full min-w-0 items-start bg-transparent; }
.lineage-toolbar { @apply grid w-full min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2 overflow-hidden px-0.5; }
.tree-toggle { @apply relative flex h-10 w-full min-w-0 items-center justify-center gap-1 rounded-lg border border-transparent bg-dark-900 px-2 text-dark-100 shadow-sm; }
.tree-toggle b { @apply font-mono text-[8px] font-normal uppercase leading-none; }
.tree-toggle span { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-dark-700 px-1 font-mono text-[6px] text-dark-100; }
.tree-toggle.active { @apply bg-dark-700 text-white; }
.generation-carousel { @apply flex min-w-0 flex-1 items-start gap-2 overflow-x-auto py-0.5; overflow-y: visible; scroll-snap-type: x proximity; justify-content: center; justify-content: safe center; mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 1.5rem), transparent 100%); }
.generation-card { @apply relative h-[5.5rem] w-[4.75rem] shrink-0 transition-[width,transform] duration-200; scroll-snap-align: nearest; }
.generation-card:not(:last-child)::after { content: ''; @apply absolute left-full top-1/2 h-px w-2 bg-white/15; }
.generation-card.active { @apply w-[5.5rem]; }
.generation-select { @apply relative block h-[5.5rem] w-[4.75rem] overflow-hidden rounded-lg border border-transparent bg-dark-900 text-left shadow-sm transition-colors; }
.generation-card.active .generation-select { @apply h-[5.5rem] w-[5.5rem] bg-dark-800 ring-1 ring-primary-500/50; }
.generation-thumbnail { @apply h-full w-full rounded-lg; }
.generation-copy { @apply pointer-events-none absolute inset-0; background: linear-gradient(to bottom, rgb(0 0 0 / .48), transparent 42%, rgb(0 0 0 / .78)); }
.generation-copy strong { @apply absolute left-1.5 top-1 rounded bg-black/50 px-1 font-mono text-[8px] font-normal text-white; }
.generation-copy small { @apply absolute bottom-1 left-1 flex max-w-[3.6rem] items-center gap-0.5 truncate rounded-full bg-black/60 px-1.5 py-0.5 font-mono text-[7px] text-primary-100; }
.generation-copy em { @apply absolute bottom-1 right-1 hidden max-w-[3.8rem] truncate rounded bg-black/60 px-1 font-mono text-[7px] not-italic text-dark-200; }
.generation-card.active .generation-copy em { @apply block; }
.generation-copy i { @apply absolute right-1 top-1 rounded-md bg-purple-950/70 px-1 font-mono text-[6px] not-italic text-purple-100; }
.lineage-actions { @apply z-[58] grid min-w-0 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-1.5 overflow-hidden; }
.lineage-actions button, .context-menu-trigger { @apply flex h-10 min-w-0 items-center justify-center gap-1 px-2; }
.lineage-actions > .mint { @apply col-start-1 w-full min-w-0; }
.context-menu { @apply col-span-2 col-start-1 min-w-0; }
.lineage-actions.mint-visible > .context-menu { @apply col-span-1 col-start-2; }
.lineage-actions button b, .context-menu b { @apply truncate font-mono text-[8px] font-normal uppercase; }
.context-menu-trigger { @apply w-full cursor-pointer overflow-hidden; }
.context-menu-trigger i { @apply min-w-0 flex-1 truncate text-left font-mono text-[7px] not-italic text-dark-400; }
.context-menu-panel { @apply flex max-w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0; right: auto; }
.context-panel-header { @apply flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-glass-border px-3 py-2.5; }
.context-panel-header span { @apply flex min-w-0 flex-col; }
.context-panel-header small { @apply font-mono text-[7px] uppercase tracking-[.08em] text-dark-500; }
.context-panel-header strong { @apply truncate font-mono text-[11px] font-medium text-white; }
.context-panel-header > i { @apply rounded-full border border-primary-500/20 bg-primary-500/10 px-2 py-1 font-mono text-[7px] not-italic uppercase text-primary-200; }
.context-panel-scroll { @apply min-h-0 flex-1 overflow-y-auto p-2; }
.context-section + .context-section { @apply mt-2 border-t border-glass-border pt-2; }
.context-section-label { @apply flex items-center justify-between px-1 pb-1.5 font-mono text-[7px] uppercase tracking-[.08em] text-dark-500; }
.context-section-label small { @apply rounded bg-dark-800 px-1.5 py-0.5 text-[7px] text-dark-300; }
.context-current { @apply flex min-h-14 min-w-0 items-center justify-between gap-2 rounded-lg border border-primary-500/20 bg-primary-900/20 px-3 py-2.5; }
.context-current > span { @apply min-w-0 flex-1; }
.context-parent-action { @apply mt-1.5 min-h-10 w-full; }
.context-list-empty { @apply rounded-lg border border-dashed border-glass-border px-3 py-5 text-center font-mono text-[9px] leading-relaxed text-dark-500; }
.context-option-row { @apply flex min-w-0 items-stretch gap-1.5; }
.context-option-row + .context-option-row { @apply mt-1.5; }
.context-option-row .context-option { @apply min-w-0 flex-1; }
.context-option span { @apply min-w-0; }
.context-id { @apply mb-0.5 block font-mono text-[7px] text-primary-300; }
.context-row-state { @apply ml-2 flex w-12 shrink-0 justify-end text-right font-mono text-[7px] not-italic uppercase text-dark-400; }
.context-option:hover .context-row-state { @apply text-white; }
.context-remove { @apply h-auto min-h-11 w-10 shrink-0 border-red-500/15 text-red-300; }
.context-panel-footer { @apply shrink-0 border-t border-glass-border p-2; }
.context-create { @apply min-h-11 w-full; }
.mint-progress { @apply absolute right-0 top-0 rounded-full bg-purple-500/80 px-1.5 py-0.5 font-mono text-[6px] text-white; }
.generation-spinner { @apply h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
</style>
