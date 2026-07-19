<template>
  <Teleport to="body">
    <div v-if="open" class="tree-backdrop" :class="variant" :style="dropdownStyle" @click.self="emit('close')">
      <aside class="tree-sheet" :class="variant" role="dialog" aria-modal="true" :aria-label="title">
        <span class="sheet-handle" aria-hidden="true" />
        <header>
          <div class="tree-title"><strong>{{ title }}</strong><small>{{ subtitle || `${nodes.length} retained flowers` }}</small></div>
          <div class="tree-header-actions">
            <button v-if="allowNewLineage" type="button" class="new fc-control" aria-label="Start new lineage" :disabled="!newLineageState.enabled" :title="newLineageState.reason || 'Start new lineage'" @click="requestNewLineage"><Dices :size="15" /><span>New</span></button>
            <button type="button" class="fc-icon-button" aria-label="Close lineage tree" @click="emit('close')"><X :size="15" /></button>
          </div>
        </header>
        <div class="tree-scroll custom-scrollbar" role="tree" :aria-label="title">
          <div v-if="treeLayout.nodes.length" class="lineage-canvas" :style="{ width: `${treeLayout.width}px`, height: `${treeLayout.height}px` }">
            <svg class="tree-connectors" :width="treeLayout.width" :height="treeLayout.height" aria-hidden="true">
              <path v-for="edge in treeLayout.edges" :key="edge.id" :d="edge.path" />
            </svg>
            <div
              v-for="entry in treeLayout.nodes"
              :key="entry.node.id"
              class="tree-node-entry"
              :style="{ transform: `translate3d(${entry.x}px, ${entry.y}px, 0)` }"
            >
              <button
                class="tree-node"
                :class="{ active: entry.node.id === selectedNodeId, disabled: !isSelectable(entry.node) }"
                role="treeitem"
                :aria-level="entry.column + 1"
                :aria-selected="entry.node.id === selectedNodeId"
                :disabled="!isSelectable(entry.node)"
                :title="nodeTitle(entry.node)"
                @click="select(entry.node)"
              >
                <FlowerThumbnail class="tree-thumbnail" :src="entry.node.thumbnailUrl" :node-id="entry.node.id" :context-id="entry.node.selectedContextId || entry.node.effectiveContextId" :fallback-size="13" />
                <span class="tree-generation">G{{ entry.node.generationNum ?? entry.node.generation ?? 0 }}</span>
                <span v-if="contextHashLabel(entry.node)" class="tree-context"><Link2 :size="8" />{{ contextHashLabel(entry.node) }}</span>
                <span v-if="entry.node.tonDnaId != null" class="tree-ton">#{{ entry.node.tonDnaId }}</span>
              </button>
              <button
                v-if="entry.node.id === selectedNodeId && allowDeleteSelected"
                type="button"
                class="tree-node-delete fc-icon-button fc-control-danger"
                aria-label="Delete selected lineage subtree"
                :disabled="!deleteState.enabled"
                :title="deleteState.reason || 'Delete selected lineage subtree'"
                @click.stop="requestDelete(entry.node.id)"
              ><Trash2 :size="14" aria-hidden="true" /></button>
            </div>
          </div>
          <p v-else>No retained lineages.</p>
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Dices, Link2, Trash2, X } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';

const props = withDefaults(defineProps<{
  open: boolean
  nodes?: any[]
  activePath?: any[]
  selectedNodeId?: string | null
  selectableNodeIds?: string[] | null
  title?: string
  subtitle?: string
  allowNewLineage?: boolean
  allowDeleteSelected?: boolean
  newLineageState?: { enabled: boolean; reason?: string }
  deleteState?: { enabled: boolean; reason?: string }
  variant?: 'sheet' | 'dropdown'
  dropdownTop?: string
}>(), {
  nodes: () => [],
  activePath: () => [],
  selectedNodeId: null,
  selectableNodeIds: null,
  title: 'Lineage tree',
  subtitle: '',
  allowNewLineage: false,
  allowDeleteSelected: false,
  newLineageState: () => ({ enabled: false, reason: 'Action state is unavailable.' }),
  deleteState: () => ({ enabled: false, reason: 'Action state is unavailable.' }),
  variant: 'sheet',
  dropdownTop: 'calc(13.25rem + env(safe-area-inset-top))',
});

const emit = defineEmits<{ close: []; select: [node: any]; 'new-lineage': []; 'delete-selected': [nodeId: string] }>();
const selectable = computed(() => props.selectableNodeIds ? new Set(props.selectableNodeIds) : null);
const dropdownStyle = computed(() => props.variant === 'dropdown' ? { '--tree-dropdown-top': props.dropdownTop } : undefined);
const isSelectable = (node: any) => !selectable.value || selectable.value.has(node.id);
const requestNewLineage = () => { if (props.newLineageState.enabled) emit('new-lineage'); };
const requestDelete = (nodeId: string) => { if (props.deleteState.enabled) emit('delete-selected', nodeId); };

const TREE_COLUMN_WIDTH = 82;
const TREE_ROW_HEIGHT = 78;
const TREE_CARD_SIZE = 60;
const TREE_PADDING_X = 12;
const TREE_PADDING_Y = 10;

const treeLayout = computed(() => {
  const nodes = [...props.nodes];
  const byId = new Map(nodes.map((node: any) => [node.id, node]));
  const children = new Map<string, any[]>();
  for (const node of nodes) {
    if (!node.primaryParentNodeId || !byId.has(node.primaryParentNodeId)) continue;
    const list = children.get(node.primaryParentNodeId) || [];
    list.push(node);
    children.set(node.primaryParentNodeId, list);
  }
  const activeIds = new Set(props.activePath.map((node: any) => node.id));
  const sort = (list: any[]) => list.sort((a, b) => Number(activeIds.has(b.id)) - Number(activeIds.has(a.id)) || Number(a.createdAt || 0) - Number(b.createdAt || 0));
  const positioned: any[] = [];
  const visited = new Set<string>();
  let nextRow = 0;
  const layoutRow = (start: any, row: number) => {
    let node = start;
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      const column = Math.max(0, Number(node.generation) || 0);
      positioned.push({ node, row, column, x: TREE_PADDING_X + column * TREE_COLUMN_WIDTH, y: TREE_PADDING_Y + row * TREE_ROW_HEIGHT });
      const childNodes = sort([...(children.get(node.id) || [])].filter((child) => !visited.has(child.id)));
      for (const branch of childNodes.slice(1)) layoutRow(branch, nextRow++);
      node = childNodes[0] || null;
    }
  };
  for (const root of sort(nodes.filter((node: any) => !node.primaryParentNodeId || !byId.has(node.primaryParentNodeId)))) {
    if (!visited.has(root.id)) layoutRow(root, nextRow++);
  }
  for (const orphan of sort(nodes.filter((node: any) => !visited.has(node.id)))) layoutRow(orphan, nextRow++);
  const positionById = new Map(positioned.map((entry) => [entry.node.id, entry]));
  const edges = positioned.flatMap((child) => {
    const parent: any = child.node.primaryParentNodeId ? positionById.get(child.node.primaryParentNodeId) : null;
    if (!parent) return [];
    const parentRight = parent.x + TREE_CARD_SIZE;
    const parentY = parent.y + TREE_CARD_SIZE / 2;
    const childY = child.y + TREE_CARD_SIZE / 2;
    const junctionX = parentRight + Math.max(8, (child.x - parentRight) / 2);
    return [{ id: `${parent.node.id}:${child.node.id}`, path: parent.row === child.row ? `M ${parentRight} ${parentY} H ${child.x}` : `M ${parentRight} ${parentY} H ${junctionX} V ${childY} H ${child.x}` }];
  });
  return {
    nodes: positioned,
    edges,
    width: Math.max(320, ...positioned.map((entry) => entry.x + TREE_CARD_SIZE + TREE_PADDING_X)),
    height: Math.max(92, ...positioned.map((entry) => entry.y + TREE_CARD_SIZE + TREE_PADDING_Y)),
  };
});

const contextHashLabel = (node: any) => {
  const value = String(node.contextOverrideId || node.effectiveContextId || '');
  return /^[0-9a-f]{8,}$/i.test(value) ? value.slice(0, 8) : '';
};
const nodeTitle = (node: any) => `${contextHashLabel(node) ? `Context ${contextHashLabel(node)}` : 'Context'} · ${node.tonDnaId != null ? `TON #${node.tonDnaId}` : (node.syncState || 'local')}`;
const select = (node: any) => { if (isSelectable(node)) emit('select', node); };
</script>

<style scoped>
.tree-backdrop { @apply fixed inset-0 z-[1200] flex items-end justify-center bg-black/55 backdrop-blur-sm; }
.tree-sheet { @apply relative mb-0 w-full max-w-xl overflow-hidden rounded-t-2xl border border-b-0 border-glass-border bg-dark-950 shadow-glass; max-height: min(72vh, 42rem); padding-bottom: env(safe-area-inset-bottom); }
.tree-backdrop.dropdown { @apply items-start justify-start bg-transparent backdrop-blur-0; padding-top: var(--tree-dropdown-top, calc(13.25rem + env(safe-area-inset-top))); padding-left: calc(.95rem + env(safe-area-inset-left)); padding-right: .75rem; }
.tree-sheet.dropdown { @apply mb-0 rounded-2xl border-b shadow-glass; width: min(34rem, calc(100vw - 1.7rem)); max-height: min(60vh, 32rem); padding-bottom: 0; }
.sheet-handle { @apply mx-auto mt-2 block h-1 w-10 rounded-full bg-white/15; }
.tree-sheet > header { @apply flex min-h-14 items-center justify-between border-b border-glass-border px-3 py-2; }
.tree-title { @apply flex min-w-0 flex-col; }
.tree-sheet > header strong { @apply font-mono text-[10px] font-normal uppercase tracking-wider text-white; }
.tree-sheet > header small { @apply mt-0.5 font-mono text-[7px] text-dark-500; }
.tree-header-actions { @apply flex shrink-0 flex-row items-center gap-1; }
.tree-sheet > header .tree-header-actions button { @apply flex h-10 min-w-10 items-center justify-center gap-1 px-2; }
.tree-sheet > header .tree-header-actions button:disabled { @apply cursor-not-allowed opacity-35; }
.tree-sheet > header .tree-header-actions button span { @apply font-mono text-[7px] font-normal uppercase; }
.tree-sheet > header .tree-header-actions .new { @apply border-pink-500/25 bg-pink-950/35 text-pink-200; }
.tree-scroll { @apply overflow-auto p-2; max-height: calc(min(72vh, 42rem) - 4.5rem - env(safe-area-inset-bottom)); }
.lineage-canvas { @apply relative min-w-full; }
.tree-connectors { @apply pointer-events-none absolute inset-0 overflow-visible; }
.tree-connectors path { fill: none; stroke: rgb(255 255 255 / .18); stroke-width: 1.25; vector-effect: non-scaling-stroke; }
.tree-node-entry { @apply absolute left-0 top-0 h-[60px] w-[60px] overflow-visible; }
.tree-node { @apply relative h-full w-full overflow-hidden rounded-xl border border-glass-border bg-dark-900 text-left shadow-md transition-[border-color,filter] hover:border-white/25 hover:brightness-110; }
.tree-node.active { @apply border-primary-400/55 ring-1 ring-primary-400/20; }
.tree-node.disabled { @apply cursor-not-allowed grayscale opacity-35; }
.tree-node-delete { @apply absolute -bottom-2 -right-2 z-10 h-10 w-10 border-red-400/30 bg-dark-950 text-red-200 shadow-md; }
.tree-thumbnail { @apply h-full w-full rounded-xl; }
.tree-generation { @apply absolute left-1 top-1 rounded-md bg-black/65 px-1 font-mono text-[7px] text-white; }
.tree-context { @apply absolute bottom-1 left-1 flex max-w-[3.25rem] items-center gap-0.5 truncate rounded-full bg-black/70 px-1 py-0.5 font-mono text-[6px] text-primary-100; }
.tree-ton { @apply absolute right-1 top-1 rounded-md bg-purple-950/80 px-1 font-mono text-[6px] text-purple-100; }
.tree-scroll > p { @apply py-6 text-center font-mono text-[9px] text-dark-500; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
@media (min-width: 640px) { .tree-sheet.sheet { @apply mb-4 rounded-[1.75rem] border-b; } }
</style>
