<template>
  <section class="lineage-navigator">
    <div class="generation-filmstrip">
      <button class="storage-toggle" type="button" :class="{ active: storageOpen }" :aria-expanded="storageOpen" title="Open lineage storage" @click="storageOpen = !storageOpen">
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
            <button title="View genotype" aria-label="View genotype" @click.stop="emit('view-genotype')"><Dna :size="12" /></button>
            <button
              v-if="generation.tonDnaId === null || generation.tonDnaId === undefined"
              class="mint"
              title="Mint active lineage"
              aria-label="Mint active lineage"
              :disabled="minting"
              @click.stop="emit('mint')"
            ><span v-if="minting" class="generation-spinner" /><Wallet v-else :size="12" /></button>
            <button v-if="deletable" class="delete" title="Delete local subtree" aria-label="Delete local subtree" @click.stop="emit('delete-subtree')"><Trash2 :size="12" /></button>
          </div>
          <span v-if="minting && generation.id === selectedNodeId && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
        </article>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="storageOpen" class="storage-backdrop" @click.self="storageOpen = false">
        <aside class="storage-tree" role="dialog" aria-modal="true" aria-label="Lineage storage">
          <span class="sheet-handle" aria-hidden="true" />
          <header>
            <div><strong>Lineage storage</strong><small>{{ storage.length }} retained flowers · choose any branch</small></div>
            <button type="button" aria-label="Close lineage storage" @click="storageOpen = false"><X :size="15" /></button>
          </header>
          <div class="storage-scroll custom-scrollbar" role="tree" aria-label="Stored lineage tree">
            <div v-if="treeLayout.nodes.length" class="lineage-canvas" :style="{ width: `${treeLayout.width}px`, height: `${treeLayout.height}px` }">
              <svg class="tree-connectors" :width="treeLayout.width" :height="treeLayout.height" aria-hidden="true">
                <path v-for="edge in treeLayout.edges" :key="edge.id" :d="edge.path" />
              </svg>
              <button
                v-for="entry in treeLayout.nodes"
                :key="entry.node.id"
                class="storage-node"
                :class="{ active: entry.node.id === selectedNodeId }"
                :style="{ transform: `translate3d(${entry.x}px, ${entry.y}px, 0)` }"
                role="treeitem"
                :aria-level="entry.column + 1"
                :aria-selected="entry.node.id === selectedNodeId"
                :title="`${contextLabel(entry.node)} · ${entry.node.tonDnaId != null ? `TON #${entry.node.tonDnaId}` : (entry.node.syncState || 'local')}`"
                @click="selectStored(entry.node)"
              >
                <FlowerThumbnail class="storage-thumbnail" :src="entry.node.thumbnailUrl" :node-id="entry.node.id" :fallback-size="13" />
                <span class="storage-generation">G{{ entry.node.generationNum }}</span>
                <span class="storage-context"><Link2 :size="8" />{{ contextShortLabel(entry.node) }}</span>
                <span v-if="entry.node.tonDnaId != null" class="storage-ton">#{{ entry.node.tonDnaId }}</span>
              </button>
            </div>
            <p v-else>No stored lineages.</p>
          </div>
        </aside>
      </div>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Dices, Dna, GitFork, Link2, Trash2, Wallet, X } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  storage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
  deletable: { type: Boolean, default: false },
});

const emit = defineEmits(['restore', 'new-lineage', 'mint', 'view-genotype', 'delete-subtree']);
const storageOpen = ref(false);

const TREE_COLUMN_WIDTH = 82;
const TREE_ROW_HEIGHT = 78;
const TREE_CARD_SIZE = 60;
const TREE_PADDING_X = 12;
const TREE_PADDING_Y = 10;

const treeLayout = computed(() => {
  const nodes = [...props.storage];
  const byId = new Map(nodes.map((node: any) => [node.id, node]));
  const children = new Map<string, any[]>();
  for (const node of nodes as any[]) {
    if (node.primaryParentNodeId && byId.has(node.primaryParentNodeId)) {
      const list = children.get(node.primaryParentNodeId) || [];
      list.push(node);
      children.set(node.primaryParentNodeId, list);
    }
  }
  const activePath = new Set(props.lineage.map((node: any) => node.id));
  const sort = (list: any[]) => list.sort((a, b) => Number(activePath.has(b.id)) - Number(activePath.has(a.id)) || Number(a.createdAt || 0) - Number(b.createdAt || 0));
  const positioned: any[] = [];
  const visited = new Set<string>();
  let nextRow = 0;
  const layoutRow = (start: any, row: number) => {
    let node = start;
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      const column = Math.max(0, Number(node.generation) || 0);
      positioned.push({
        node,
        row,
        column,
        x: TREE_PADDING_X + column * TREE_COLUMN_WIDTH,
        y: TREE_PADDING_Y + row * TREE_ROW_HEIGHT,
      });
      const childNodes = sort([...(children.get(node.id) || [])].filter((child) => !visited.has(child.id)));
      const continuation = childNodes[0] || null;
      for (const branch of childNodes.slice(1)) {
        const branchRow = nextRow++;
        layoutRow(branch, branchRow);
      }
      node = continuation;
    }
  };
  for (const root of sort(nodes.filter((node: any) => !node.primaryParentNodeId || !byId.has(node.primaryParentNodeId)))) {
    if (visited.has(root.id)) continue;
    layoutRow(root, nextRow++);
  }
  for (const orphan of sort(nodes.filter((node: any) => !visited.has(node.id)))) layoutRow(orphan, nextRow++);

  const positionById = new Map(positioned.map((entry) => [entry.node.id, entry]));
  const edges = positioned.flatMap((child) => {
    const parent = child.node.primaryParentNodeId ? positionById.get(child.node.primaryParentNodeId) : null;
    if (!parent) return [];
    const parentRight = parent.x + TREE_CARD_SIZE;
    const parentY = parent.y + TREE_CARD_SIZE / 2;
    const childY = child.y + TREE_CARD_SIZE / 2;
    const junctionX = parentRight + Math.max(8, (child.x - parentRight) / 2);
    const path = parent.row === child.row
      ? `M ${parentRight} ${parentY} H ${child.x}`
      : `M ${parentRight} ${parentY} H ${junctionX} V ${childY} H ${child.x}`;
    return [{ id: `${parent.node.id}:${child.node.id}`, path }];
  });
  const width = Math.max(320, ...positioned.map((entry) => entry.x + TREE_CARD_SIZE + TREE_PADDING_X));
  const height = Math.max(92, ...positioned.map((entry) => entry.y + TREE_CARD_SIZE + TREE_PADDING_Y));
  return { nodes: positioned, edges, width, height };
});

const selectGeneration = (node: any) => {
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const selectStored = (node: any) => {
  storageOpen.value = false;
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const contextShortLabel = (node: any) => !node.primaryParentNodeId ? 'root' : node.contextOverrideId ? 'own' : 'linked';
const contextLabel = (node: any) => !node.primaryParentNodeId ? 'Root context' : node.contextOverrideId ? 'Attached context' : 'Inherited context';
</script>

<style scoped>
.lineage-navigator { @apply relative w-full min-w-0; }
.generation-filmstrip { @apply flex h-[4.6rem] min-w-0 items-center gap-2; }
.storage-toggle, .new-lineage { @apply relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-black/65 shadow-glass backdrop-blur-xl; }
.storage-toggle { @apply border-white/10 text-dark-300; }
.storage-toggle span { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white/10 bg-dark-800 px-1 font-mono text-[6px] text-dark-200; }
.storage-toggle.active { @apply border-primary-500/30 bg-primary-500/10 text-primary-200; }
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
.mint-progress { @apply absolute right-0 top-0 rounded-full bg-purple-500/80 px-1.5 py-0.5 font-mono text-[6px] text-white; }
.generation-spinner { @apply h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent; }
.storage-backdrop { @apply fixed inset-0 z-[1200] flex items-end justify-center bg-black/55 backdrop-blur-sm; }
.storage-tree { @apply relative mb-0 w-full max-w-xl overflow-hidden rounded-t-[1.75rem] border border-b-0 border-white/10 bg-dark-950/95 shadow-2xl backdrop-blur-2xl; max-height: min(72vh, 42rem); padding-bottom: env(safe-area-inset-bottom); }
.sheet-handle { @apply mx-auto mt-2 block h-1 w-10 rounded-full bg-white/15; }
.storage-tree > header { @apply flex h-14 items-center justify-between border-b border-white/10 px-4; }
.storage-tree > header div { @apply flex flex-col; }
.storage-tree > header strong { @apply font-mono text-[10px] font-normal uppercase tracking-wider text-white; }
.storage-tree > header small { @apply mt-0.5 font-mono text-[7px] text-dark-500; }
.storage-tree > header button { @apply flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-dark-300; }
.storage-scroll { @apply overflow-auto p-2; max-height: calc(min(72vh, 42rem) - 4.5rem - env(safe-area-inset-bottom)); }
.lineage-canvas { @apply relative min-w-full; }
.tree-connectors { @apply pointer-events-none absolute inset-0 overflow-visible; }
.tree-connectors path { fill: none; stroke: rgb(255 255 255 / .18); stroke-width: 1.25; vector-effect: non-scaling-stroke; }
.storage-node { @apply absolute left-0 top-0 h-[60px] w-[60px] overflow-hidden rounded-2xl border border-white/10 bg-black/70 text-left shadow-md transition-[border-color,filter] hover:border-white/25 hover:brightness-110; }
.storage-node.active { @apply border-primary-400/55 ring-1 ring-primary-400/20; }
.storage-thumbnail { @apply h-full w-full rounded-2xl; }
.storage-generation { @apply absolute left-1 top-1 rounded-md bg-black/65 px-1 font-mono text-[7px] text-white; }
.storage-context { @apply absolute bottom-1 left-1 flex max-w-[3.25rem] items-center gap-0.5 truncate rounded-full bg-black/70 px-1 py-0.5 font-mono text-[6px] text-cyan-100; }
.storage-ton { @apply absolute right-1 top-1 rounded-md bg-purple-950/80 px-1 font-mono text-[6px] text-purple-100; }
.storage-scroll > p { @apply py-6 text-center font-mono text-[9px] text-dark-500; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
@media (min-width: 640px) { .storage-tree { @apply mb-4 rounded-[1.75rem] border-b; } }
</style>
