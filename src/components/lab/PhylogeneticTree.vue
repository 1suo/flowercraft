<template>
  <section class="lineage-storage" :class="{ collapsed: !open }">
    <header>
      <button class="new-lineage" type="button" title="Preview a new lineage" aria-label="Preview a new lineage" @click="emit('new-lineage')">
        <Dices :size="15" aria-hidden="true" />
      </button>
      <button class="storage-heading" type="button" :aria-expanded="open" @click="open = !open">
        <span>Lineage storage</span>
        <small>{{ lineage.length }} flowers</small>
        <ChevronDown :size="14" :class="{ rotated: !open }" aria-hidden="true" />
      </button>
    </header>

    <div v-if="open" class="tree-scroll custom-scrollbar" role="tree" aria-label="Stored lineage tree">
      <article
        v-for="row in treeRows"
        :key="row.node.id"
        class="tree-node"
        :class="{ active: row.node.id === selectedNodeId }"
        :style="{ '--tree-depth': row.depth }"
        role="treeitem"
        :aria-level="row.depth + 1"
        :aria-selected="row.node.id === selectedNodeId"
      >
        <span v-if="row.depth" class="tree-link" aria-hidden="true" />
        <button class="node-select" type="button" :aria-label="`Open generation ${row.node.generationNum}`" @click="selectNode(row.node)">
          <FlowerThumbnail class="generation-thumbnail" :src="row.node.thumbnailUrl" :node-id="row.node.id" :fallback-size="15" />
          <span class="node-copy">
            <span class="node-title">
              <strong>G{{ row.node.generationNum }}</strong>
              <i v-if="row.node.tonDnaId !== null && row.node.tonDnaId !== undefined">#{{ row.node.tonDnaId }}</i>
              <i v-else>{{ row.childCount ? `${row.childCount} ${row.childCount === 1 ? 'child' : 'branches'}` : 'tip' }}</i>
            </span>
            <span class="context-badge"><Link2 :size="10" aria-hidden="true" />{{ contextLabel(row.node) }}</span>
            <span class="node-state">{{ row.node.syncState || 'stored' }}</span>
          </span>
        </button>

        <div v-if="row.node.id === selectedNodeId" class="node-actions">
          <button title="View genotype" aria-label="View genotype" @click.stop="emit('view-genotype')"><Dna :size="13" /></button>
          <button
            v-if="row.node.tonDnaId === null || row.node.tonDnaId === undefined"
            class="mint"
            title="Mint active lineage"
            aria-label="Mint active lineage"
            :disabled="minting"
            @click.stop="emit('mint')"
          >
            <span v-if="minting" class="generation-spinner" />
            <Wallet v-else :size="13" />
          </button>
          <button v-if="deletable" class="delete" title="Delete local subtree" aria-label="Delete local subtree" @click.stop="emit('delete-subtree')"><Trash2 :size="13" /></button>
        </div>
        <span v-if="minting && row.node.id === selectedNodeId && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
      </article>
      <p v-if="!treeRows.length">No stored lineages.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, Dices, Dna, Link2, Trash2, Wallet } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
  deletable: { type: Boolean, default: false },
});

const emit = defineEmits(['restore', 'new-lineage', 'mint', 'view-genotype', 'delete-subtree']);
const open = ref(true);

const treeRows = computed(() => {
  const nodes = [...props.lineage];
  const byId = new Map(nodes.map((node: any) => [node.id, node]));
  const children = new Map<string, any[]>();
  for (const node of nodes as any[]) {
    const parentId = node.primaryParentNodeId;
    if (parentId && byId.has(parentId)) {
      const list = children.get(parentId) || [];
      list.push(node);
      children.set(parentId, list);
    }
  }
  const sortNodes = (list: any[]) => list.sort((a, b) => Number(a.generation) - Number(b.generation) || Number(a.createdAt || 0) - Number(b.createdAt || 0));
  const rows: any[] = [];
  const visited = new Set<string>();
  const visit = (node: any, depth: number) => {
    if (!node || visited.has(node.id)) return;
    visited.add(node.id);
    const childNodes = sortNodes([...(children.get(node.id) || [])]);
    rows.push({ node, depth, childCount: childNodes.length });
    childNodes.forEach((child) => visit(child, depth + 1));
  };
  sortNodes(nodes.filter((node: any) => !node.primaryParentNodeId || !byId.has(node.primaryParentNodeId))).forEach((node: any) => visit(node, 0));
  sortNodes(nodes.filter((node: any) => !visited.has(node.id))).forEach((node: any) => visit(node, 0));
  return rows;
});

const selectNode = (node: any) => {
  if (node.id !== props.selectedNodeId) emit('restore', node.id);
};

const contextLabel = (node: any) => {
  if (!node.primaryParentNodeId) return 'Root context';
  return node.contextOverrideId ? 'Attached context' : 'Inherited context';
};
</script>

<style scoped>
.lineage-storage { @apply w-full max-w-[21rem] overflow-hidden rounded-2xl border border-white/10 bg-black/75 shadow-glass backdrop-blur-xl; }
.lineage-storage > header { @apply flex h-11 items-center gap-1 border-b border-white/10 p-1; }
.lineage-storage.collapsed > header { @apply border-b-0; }
.new-lineage { @apply flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20; }
.storage-heading { @apply flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left; }
.storage-heading span { @apply font-mono text-[9px] uppercase tracking-wider text-white; }
.storage-heading small { @apply ml-auto font-mono text-[8px] text-dark-500; }
.storage-heading svg { @apply text-dark-500 transition-transform; }
.storage-heading svg.rotated { @apply -rotate-90; }
.tree-scroll { @apply max-h-[38vh] overflow-y-auto p-1.5; }
.tree-node { margin-left: calc(var(--tree-depth) * 1rem); @apply relative mb-1 rounded-xl border border-transparent bg-white/[0.025] p-1 transition-colors; }
.tree-node.active { @apply border-primary-500/35 bg-primary-500/10; }
.tree-link { @apply absolute top-[-.4rem] h-[1.1rem] w-3 border-b border-l border-white/15; left: -.75rem; border-bottom-left-radius: .4rem; }
.node-select { @apply flex min-w-0 w-full items-center gap-2 pr-1 text-left; }
.generation-thumbnail { @apply h-14 w-14 shrink-0 rounded-xl; }
.node-copy { @apply flex min-w-0 flex-1 flex-col gap-1; }
.node-title { @apply flex items-baseline gap-1.5; }
.node-title strong { @apply font-mono text-xs font-normal text-white; }
.node-title i { @apply truncate font-mono text-[7px] not-italic uppercase text-dark-500; }
.context-badge { @apply flex w-fit max-w-full items-center gap-1 truncate rounded-full border border-cyan-500/20 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[7px] text-cyan-200; }
.node-state { @apply font-mono text-[7px] uppercase text-dark-600; }
.node-actions { @apply absolute bottom-1.5 right-1.5 flex gap-1; }
.node-actions button { @apply flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-black/70 text-dark-300; }
.node-actions .mint { @apply border-purple-500/30 bg-purple-500/15 text-purple-200; }
.node-actions .delete { @apply border-red-500/25 bg-red-500/10 text-red-300; }
.mint-progress { @apply absolute right-2 top-2 rounded-full bg-purple-500/20 px-1.5 py-0.5 font-mono text-[7px] text-purple-200; }
.generation-spinner { @apply h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent; }
.tree-scroll > p { @apply py-6 text-center font-mono text-[9px] text-dark-500; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
@media (max-width: 520px) { .lineage-storage { @apply max-w-[18rem]; } .tree-scroll { @apply max-h-[32vh]; } }
</style>
