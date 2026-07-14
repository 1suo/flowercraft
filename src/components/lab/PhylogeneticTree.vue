<template>
  <section class="lineage-navigator">
    <div class="generation-ribbon generation-filmstrip">
      <div class="generation-carousel custom-scrollbar" aria-label="Active lineage generations">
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
              <small><Link2 :size="9" />{{ contextShortLabel(generation) }}</small>
              <i v-if="generation.tonDnaId !== null && generation.tonDnaId !== undefined">#{{ generation.tonDnaId }}</i>
            </span>
          </button>
          <div v-if="generation.id === selectedNodeId" class="generation-actions">
            <button
              v-if="generation.tonDnaId === null || generation.tonDnaId === undefined"
              class="mint"
              title="Mint active lineage"
              aria-label="Mint active lineage"
              :disabled="minting"
              @click.stop="emit('mint')"
            ><span v-if="minting" class="generation-spinner" /><Wallet v-else :size="16" /><b>{{ minting ? 'Minting' : 'Mint' }}</b></button>
            <details class="context-menu" @click.stop>
              <summary title="Chemical context"><Link2 :size="12" /><b>{{ contextShortLabel(generation) }}</b></summary>
              <div class="context-menu-panel">
                <span class="context-menu-title">{{ contextIdLabel(generation) }}</span>
                <dl>
                  <div>
                    <dt>Source</dt>
                    <dd>{{ contextSourceLabel(generation) }}</dd>
                  </div>
                  <div>
                    <dt>Molecules</dt>
                    <dd>{{ contextMoleculeCount(generation) }}</dd>
                  </div>
                </dl>
                <small v-if="generation.contextOverrideId && generation.primaryParentNodeId">Detach warns and transfers still-used chemistry to the first linked child.</small>
                <button v-if="generation.contextOverrideId && generation.primaryParentNodeId" type="button" class="unlink-context" title="Use inherited context" aria-label="Remove attached context" @click.stop="emit('delete-context')"><Unlink2 :size="13" /><b>Detach</b></button>
              </div>
            </details>
            <button class="context-new" type="button" title="Create chemical context" aria-label="Create chemical context" @click.stop="emit('new-context')"><FlaskConical :size="13" /><b>New</b></button>
          </div>
          <span v-if="minting && generation.id === selectedNodeId && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
        </article>
      </div>
    </div>
    <button class="tree-toggle" type="button" :class="{ active: treeOpen }" :aria-expanded="treeOpen" title="Open lineage tree" @click="treeOpen = !treeOpen">
      <GitFork :size="15" aria-hidden="true" />
      <span>{{ storage.length }}</span>
    </button>

    <LineageTreeDialog
      :open="treeOpen"
      :nodes="storage"
      :active-path="lineage"
      :selected-node-id="selectedNodeId"
      :allow-new-lineage="true"
      :allow-delete-selected="deletable"
      :dropdown-top="dropdownTop"
      title="Lineage tree"
      :subtitle="`${storage.length} retained flowers · choose any branch`"
      variant="dropdown"
      @close="treeOpen = false"
      @select="selectStored"
      @new-lineage="treeOpen = false; emit('new-lineage')"
      @delete-selected="treeOpen = false; emit('delete-subtree', selectedNodeId)"
    />
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { FlaskConical, GitFork, Link2, Unlink2, Wallet } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';
import LineageTreeDialog from './LineageTreeDialog.vue';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  storage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
  deletable: { type: Boolean, default: false },
  dropdownTop: { type: String, default: 'calc(13.25rem + env(safe-area-inset-top))' },
});

const emit = defineEmits(['restore', 'new-lineage', 'mint', 'view-genotype', 'delete-subtree', 'delete-context', 'new-context']);
const treeOpen = ref(false);

const selectGeneration = (node: any) => {
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const selectStored = (node: any) => {
  treeOpen.value = false;
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const contextShortLabel = (node: any) => !node.primaryParentNodeId ? 'root' : node.contextOverrideId ? 'own' : 'linked';
const contextSourceLabel = (node: any) => !node.primaryParentNodeId ? 'root attached' : node.contextOverrideId ? 'attached here' : 'inherited';
const contextIdLabel = (node: any) => String(node.contextOverrideId || node.effectiveContextId || 'pending').slice(0, 12);
const contextMoleculeCount = (node: any) => Array.isArray(node.contextSource) ? node.contextSource.length : 0;
</script>

<style scoped>
.lineage-navigator { @apply relative flex h-full w-full min-w-0 flex-col items-start gap-1; }
.generation-filmstrip { @apply flex min-h-[5.5rem] w-full min-w-0 items-start gap-2; }
.tree-toggle { @apply relative ml-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border bg-black/65 shadow-glass backdrop-blur-xl; }
.tree-toggle { @apply border-white/10 text-dark-300; }
.tree-toggle span { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white/10 bg-dark-800 px-1 font-mono text-[6px] text-dark-200; }
.tree-toggle.active { @apply border-primary-500/30 bg-primary-500/10 text-primary-200; }
.generation-carousel { @apply flex min-w-0 flex-1 items-start gap-2 overflow-x-auto py-1; overflow-y: visible; scroll-snap-type: x proximity; mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 1.5rem), transparent 100%); }
.generation-card { @apply relative h-20 w-20 shrink-0 transition-[width,transform] duration-200; scroll-snap-align: nearest; }
.generation-card:not(:last-child)::after { content: ''; @apply absolute left-full top-1/2 h-px w-2 bg-white/15; }
.generation-card.active { @apply w-56; }
.generation-select { @apply relative block h-20 w-20 overflow-hidden rounded-2xl border border-white/10 bg-black/65 text-left shadow-glass backdrop-blur-xl transition-colors; }
.generation-card.active .generation-select { @apply border-primary-400/45 ring-1 ring-primary-400/15; }
.generation-thumbnail { @apply h-full w-full rounded-2xl; }
.generation-copy { @apply pointer-events-none absolute inset-0; background: linear-gradient(to bottom, rgb(0 0 0 / .48), transparent 42%, rgb(0 0 0 / .78)); }
.generation-copy strong { @apply absolute left-1.5 top-1 rounded-md bg-black/40 px-1 font-mono text-[8px] font-normal text-white; }
.generation-copy small { @apply absolute bottom-1 left-1 flex max-w-[3.6rem] items-center gap-0.5 truncate rounded-full bg-black/55 px-1.5 py-0.5 font-mono text-[6px] text-cyan-100; }
.generation-copy i { @apply absolute right-1 top-1 rounded-md bg-purple-950/70 px-1 font-mono text-[6px] not-italic text-purple-100; }
.generation-actions { @apply absolute left-[5.35rem] top-1 grid w-[8.25rem] grid-cols-2 gap-1; }
.generation-actions button, .context-menu > summary { @apply flex h-8 min-w-0 items-center justify-center gap-1 rounded-full border border-white/10 bg-black/75 px-2 text-dark-300 shadow-md backdrop-blur-lg; }
.generation-actions .mint { @apply col-span-2; }
.context-menu { @apply min-w-0; }
.generation-actions button b, .context-menu b { @apply truncate font-mono text-[7px] font-normal uppercase; }
.generation-actions .mint { @apply border-purple-500/30 bg-purple-500/15 text-purple-200; }
.generation-actions .unlink-context { @apply border-cyan-500/25 bg-cyan-500/10 text-cyan-200; }
.generation-actions .context-new { @apply border-emerald-500/25 bg-emerald-500/10 text-emerald-200; }
.context-menu > summary { @apply cursor-pointer list-none border-cyan-500/25 bg-cyan-500/10 text-cyan-200; }
.context-menu > summary::-webkit-details-marker { display: none; }
.context-menu-panel { @apply absolute right-0 top-7 z-10 flex w-44 flex-col gap-1.5 rounded-xl border border-white/10 bg-black/90 p-2 shadow-glass backdrop-blur-xl; }
.context-menu-title { @apply truncate rounded-lg bg-white/5 px-2 py-1 font-mono text-[7px] uppercase text-cyan-100; }
.context-menu-panel dl { @apply grid gap-1; }
.context-menu-panel dl div { @apply flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2 py-1; }
.context-menu-panel dt { @apply font-mono text-[6px] uppercase text-dark-500; }
.context-menu-panel dd { @apply max-w-[5.5rem] truncate font-mono text-[7px] not-italic text-dark-200; }
.context-menu-panel small { @apply rounded-lg border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[6.5px] leading-tight text-amber-100; }
.mint-progress { @apply absolute right-0 top-0 rounded-full bg-purple-500/80 px-1.5 py-0.5 font-mono text-[6px] text-white; }
.generation-spinner { @apply h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
</style>
