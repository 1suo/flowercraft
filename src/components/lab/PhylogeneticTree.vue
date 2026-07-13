<template>
  <section class="lineage-navigator">
    <div class="generation-ribbon generation-filmstrip">
      <button class="tree-toggle" type="button" :class="{ active: treeOpen }" :aria-expanded="treeOpen" title="Open lineage tree" @click="treeOpen = !treeOpen">
        <GitFork :size="14" aria-hidden="true" />
        <span>{{ storage.length }}</span>
      </button>
      <button class="new-lineage" type="button" title="Preview a new lineage" aria-label="Preview a new lineage" @click="emit('new-lineage')">
        <Dices :size="15" aria-hidden="true" />
      </button>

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
            ><span v-if="minting" class="generation-spinner" /><Wallet v-else :size="12" /></button>
            <button v-if="generation.contextOverrideId && generation.primaryParentNodeId" class="unlink-context" title="Use inherited context" aria-label="Remove attached context" @click.stop="emit('delete-context')"><Unlink2 :size="12" /></button>
          </div>
          <span v-if="minting && generation.id === selectedNodeId && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
        </article>
      </div>
    </div>

    <LineageTreeDialog
      :open="treeOpen"
      :nodes="storage"
      :active-path="lineage"
      :selected-node-id="selectedNodeId"
      :allow-new-lineage="true"
      :allow-delete-selected="deletable"
      title="Lineage tree"
      :subtitle="`${storage.length} retained flowers · choose any branch`"
      @close="treeOpen = false"
      @select="selectStored"
      @new-lineage="treeOpen = false; emit('new-lineage')"
      @delete-selected="treeOpen = false; emit('delete-subtree', selectedNodeId)"
    />
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Dices, GitFork, Link2, Unlink2, Wallet } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';
import LineageTreeDialog from './LineageTreeDialog.vue';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  storage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
  deletable: { type: Boolean, default: false },
});

const emit = defineEmits(['restore', 'new-lineage', 'mint', 'view-genotype', 'delete-subtree', 'delete-context']);
const treeOpen = ref(false);

const selectGeneration = (node: any) => {
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const selectStored = (node: any) => {
  treeOpen.value = false;
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const contextShortLabel = (node: any) => !node.primaryParentNodeId ? 'root' : node.contextOverrideId ? 'own' : 'linked';
</script>

<style scoped>
.lineage-navigator { @apply relative w-full min-w-0; }
.generation-filmstrip { @apply flex h-[4.6rem] min-w-0 items-center gap-2; }
.tree-toggle, .new-lineage { @apply relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-black/65 shadow-glass backdrop-blur-xl; }
.tree-toggle { @apply border-white/10 text-dark-300; }
.tree-toggle span { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white/10 bg-dark-800 px-1 font-mono text-[6px] text-dark-200; }
.tree-toggle.active { @apply border-primary-500/30 bg-primary-500/10 text-primary-200; }
.new-lineage { @apply border-red-500/25 bg-red-500/10 text-red-300; }
.generation-carousel { @apply flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overflow-y-hidden py-1; scroll-snap-type: x proximity; mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 1.5rem), transparent 100%); }
.generation-card { @apply relative h-16 w-16 shrink-0 transition-[width,transform] duration-200; scroll-snap-align: nearest; }
.generation-card:not(:last-child)::after { content: ''; @apply absolute left-full top-1/2 h-px w-2 bg-white/15; }
.generation-card.active { @apply w-[5.8rem]; }
.generation-select { @apply relative block h-16 w-16 overflow-hidden rounded-2xl border border-white/10 bg-black/65 text-left shadow-glass backdrop-blur-xl transition-colors; }
.generation-card.active .generation-select { @apply border-primary-400/45 ring-1 ring-primary-400/15; }
.generation-thumbnail { @apply h-full w-full rounded-2xl; }
.generation-copy { @apply pointer-events-none absolute inset-0; background: linear-gradient(to bottom, rgb(0 0 0 / .48), transparent 42%, rgb(0 0 0 / .78)); }
.generation-copy strong { @apply absolute left-1.5 top-1 rounded-md bg-black/40 px-1 font-mono text-[8px] font-normal text-white; }
.generation-copy small { @apply absolute bottom-1 left-1 flex max-w-[3.6rem] items-center gap-0.5 truncate rounded-full bg-black/55 px-1.5 py-0.5 font-mono text-[6px] text-cyan-100; }
.generation-copy i { @apply absolute right-1 top-1 rounded-md bg-purple-950/70 px-1 font-mono text-[6px] not-italic text-purple-100; }
.generation-actions { @apply absolute right-0 top-1/2 flex -translate-y-1/2 flex-col gap-0.5; }
.generation-actions button { @apply flex h-5 w-5 items-center justify-center rounded-full border border-white/10 bg-black/75 text-dark-300 shadow-md backdrop-blur-lg; }
.generation-actions .mint { @apply border-purple-500/30 bg-purple-500/15 text-purple-200; }
.generation-actions .delete { @apply border-red-500/25 bg-red-500/10 text-red-300; }
.generation-actions .unlink-context { @apply border-cyan-500/25 bg-cyan-500/10 text-cyan-200; }
.mint-progress { @apply absolute right-0 top-0 rounded-full bg-purple-500/80 px-1.5 py-0.5 font-mono text-[6px] text-white; }
.generation-spinner { @apply h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
</style>
