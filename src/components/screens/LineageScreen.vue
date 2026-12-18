<template>
  <section
    class="fixed inset-x-0 top-[54px] bottom-[52px] z-20 overflow-y-auto"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-4 p-3 sm:p-5">
      <!-- Left Column: Phylogenetic Ancestry Tree (SVG DAG) & Saved Lineages -->
      <div class="lg:col-span-7 flex flex-col gap-3.5">
        <!-- Interactive Phylogenetic Ancestry Tree -->
        <div class="ed-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
                Phylogenetic Lineage Tree
              </div>
              <div class="text-xs" style="color: var(--ed-text-muted)">
                Click any node to inspect ancestry, plant on terraces, or mint on TON
              </div>
            </div>
            <span class="ed-pill-stone px-2.5 py-0.5 text-[11px] font-mono-num">
              {{ store.lineages.length }} Lineages
            </span>
          </div>

          <div
            class="w-full overflow-x-auto rounded-xl p-2"
            style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
          >
            <svg
              :viewBox="`0 0 ${treeGraph.width} ${treeGraph.height}`"
              class="min-w-[440px] w-full"
              :style="{ height: `${Math.min(230, Math.max(135, treeGraph.height))}px` }"
            >
              <!-- Parent -> Offspring Bezier Edges -->
              <path
                v-for="(edge, eIdx) in treeGraph.edges"
                :key="eIdx"
                :d="edge.d"
                fill="none"
                stroke="rgba(134, 108, 76, 0.48)"
                stroke-width="1.8"
              />

              <!-- Lineage Nodes -->
              <g
                v-for="node in treeGraph.nodes"
                :key="node.nodeId"
                class="cursor-pointer"
                @click="selectedNodeId = node.nodeId"
              >
                <circle
                  :cx="node.x"
                  :cy="node.y"
                  :r="selectedNodeId === node.nodeId ? 13 : 10.5"
                  :fill="node.tonDnaId !== null ? '#c69244' : selectedNodeId === node.nodeId ? '#264b82' : '#fcf9f3'"
                  :stroke="node.tonDnaId !== null ? '#9d6e27' : '#264b82'"
                  stroke-width="2.2"
                />
                <text
                  :x="node.x"
                  :y="node.y + 3.5"
                  text-anchor="middle"
                  font-size="8.5"
                  font-weight="800"
                  :fill="node.tonDnaId !== null || selectedNodeId === node.nodeId ? '#ffffff' : '#2c2319'"
                >
                  G{{ node.generation }}
                </text>
                <text
                  :x="node.x"
                  :y="node.y + 23"
                  text-anchor="middle"
                  font-size="8.5"
                  font-weight="700"
                  fill="currentColor"
                >
                  {{ node.shortName }}
                </text>
              </g>
            </svg>
          </div>
        </div>

        <!-- Saved Lineage Specimen Cards -->
        <div class="space-y-2 pb-3">
          <div
            v-for="item in store.lineages"
            :key="item.nodeId"
            class="ed-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all"
            :style="selectedNodeId === item.nodeId ? { borderColor: 'var(--ed-lapis)' } : {}"
            @click="selectedNodeId = item.nodeId"
          >
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="ed-pill-lapis px-2 py-0.5 text-[10px] font-mono-num">
                  G{{ item.generation }}
                </span>
                <span class="text-xs font-extrabold truncate">{{ item.name }}</span>
                <span
                  v-if="item.tonDnaId !== null && item.tonDnaId !== undefined"
                  class="rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                  style="background: rgba(198, 146, 68, 0.2); color: var(--ed-gold)"
                >
                  ✦ TON DNA #{{ item.tonDnaId }}
                </span>
              </div>
              <div class="mt-1 text-[11px] font-mono-num truncate" style="color: var(--ed-text-muted)">
                {{ item.genotypeHex.slice(0, 26) }}… · {{ Math.floor((item.genotypeHex.length - 4) / 2) }}B DNA · {{ item.parentNodeIds?.length || 0 }} parent(s)
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !text-[11px]"
                @click.stop="store.openLineageInLab(item.nodeId)"
              >
                🧬 Lab
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-terracotta !py-1 !px-2.5 !text-[11px]"
                @click.stop="store.beginPlantingLineageInGarden(item.nodeId)"
              >
                🌱 Plant
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !text-[11px]"
                @click.stop="copyLineageSeed(item.nodeId)"
              >
                ⎘ Seed
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-gold !py-1 !px-2.5 !text-[11px]"
                :disabled="store.mintBusyNodeId === item.nodeId"
                @click.stop="requestMint(item.nodeId)"
              >
                {{ store.mintBusyNodeId === item.nodeId ? 'Minting…' : '💎 Mint TON' }}
              </button>
              <button
                v-if="store.lineages.length > 1"
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                title="Remove lineage"
                @click.stop="store.deleteLineage(item.nodeId)"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Right Column: Sanctuary CJM Milestones, EDENICA1 Seed Exchange & TON DNA Store v5 -->
      <div class="lg:col-span-5 flex flex-col gap-3.5 pb-3">
        <!-- Sanctuary Progression (5 CJM Chapters) -->
        <div class="ed-card p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <div>
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
                Sanctuary Architect Journey
              </div>
              <div class="text-sm font-extrabold">
                EDENICA · LVL {{ String(store.sanctuaryLevel).padStart(2, '0') }}
              </div>
            </div>
            <span class="ed-pill-lapis px-2.5 py-0.5 text-[11px] font-mono-num">
              {{ store.cjmState.completedCount }}/{{ store.cjmState.totalChapters }}
            </span>
          </div>

          <div class="space-y-1.5">
            <div
              v-for="ch in store.cjmState.chapters"
              :key="ch.id"
              class="ed-card-muted px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div class="min-w-0">
                <div class="font-bold flex items-center gap-1.5">
                  <span :style="{ color: ch.completed ? 'var(--ed-emerald)' : 'var(--ed-lapis)' }">
                    {{ ch.completed ? '✓' : '○' }}
                  </span>
                  <span class="truncate">{{ ch.title }}</span>
                </div>
                <div class="text-[10.5px] truncate" style="color: var(--ed-text-muted)">
                  {{ ch.subtitle }}
                </div>
              </div>
              <button
                v-if="!ch.completed"
                type="button"
                class="ed-btn !py-1 !px-2 !text-[10.5px] shrink-0"
                @click="uiStore.setScreen(ch.targetScreen)"
              >
                Go →
              </button>
            </div>
          </div>
        </div>

        <!-- Portable EDENICA1: Genotype + Chemistry Seed Exchange -->
        <div class="ed-card p-4 space-y-2.5">
          <div class="text-xs font-extrabold uppercase tracking-wider">
            Portable EDENICA1 Seed Exchange
          </div>
          <p class="text-xs" style="color: var(--ed-text-muted)">
            Share deterministic `hg01` DNA + `hg-chem-1` spring chemistry in a single offline-verifiable seed string.
          </p>

          <div class="flex gap-1.5">
            <input
              v-model="seedInput"
              type="text"
              placeholder="Paste EDENICA1:... seed code here"
              class="flex-1 rounded-xl px-3 py-1.5 text-xs font-mono-num outline-none"
              style="background: var(--ed-card-muted); color: var(--ed-text); border: 1px solid var(--ed-border)"
            />
            <button
              type="button"
              class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs"
              :disabled="!seedInput.trim()"
              @click="onImportSeed"
            >
              Import
            </button>
          </div>
        </div>

        <!-- TON Blockchain DNA Store v5 Wallet & Inscription -->
        <div class="ed-card p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-gold)">
                TON DNA Store v5 Inscription
              </div>
              <div class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                Inscribe `hg01` genotype, canonical `hg-chem-1` spring hash, and 256×256 WebP portrait permanently on TON.
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 ed-card-muted p-3">
            <div class="text-xs">
              <div class="font-bold">
                Wallet Proof:
                <span
                  :style="{
                    color: store.tonProofStatus === 'ready' ? 'var(--ed-emerald)' : 'var(--ed-text-muted)',
                  }"
                >
                  {{ store.tonProofStatus === 'ready' ? 'Verified' : 'Connect Wallet' }}
                </span>
              </div>
              <div v-if="store.tonProofError" class="text-[11px]" style="color: var(--ed-terracotta)">
                {{ store.tonProofError }}
              </div>
            </div>
            <TonConnectButton button-root-id="edenica-ton-connect" />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const emit = defineEmits(['mint-lineage']);

const store = useStore();
const uiStore = useUiStore();
const { tonConnectUI } = useTonConnectUI();

const selectedNodeId = ref(store.labActiveNodeId || store.lineages[0]?.nodeId || null);
const seedInput = ref('');

const treeGraph = computed(() => {
  const items = store.lineages;
  if (!items.length) return { width: 460, height: 140, nodes: [], edges: [] };

  const byGen = new Map();
  let maxGen = 0;
  for (const item of items) {
    const g = Math.max(0, Number(item.generation) || 0);
    if (g > maxGen) maxGen = g;
    if (!byGen.has(g)) byGen.set(g, []);
    byGen.get(g).push(item);
  }

  const colSpacing = 118;
  const rowSpacing = 48;
  let maxRows = 1;
  for (const list of byGen.values()) {
    if (list.length > maxRows) maxRows = list.length;
  }

  const width = Math.max(460, (maxGen + 1) * colSpacing + 70);
  const height = Math.max(140, maxRows * rowSpacing + 42);

  const nodes = [];
  const posById = new Map();

  for (const [gen, list] of [...byGen.entries()].sort((a, b) => a[0] - b[0])) {
    const x = 48 + gen * colSpacing;
    list.forEach((item, idx) => {
      const y = (height / (list.length + 1)) * (idx + 1);
      const node = {
        nodeId: item.nodeId,
        generation: gen,
        tonDnaId: item.tonDnaId ?? null,
        shortName: item.name.length > 14 ? `${item.name.slice(0, 13)}…` : item.name,
        x,
        y,
      };
      nodes.push(node);
      posById.set(item.nodeId, node);
    });
  }

  const edges = [];
  for (const item of items) {
    const child = posById.get(item.nodeId);
    if (!child || !Array.isArray(item.parentNodeIds)) continue;
    for (const pid of item.parentNodeIds) {
      const parent = posById.get(pid);
      if (!parent) continue;
      const mx = (parent.x + child.x) * 0.5;
      edges.push({
        d: `M ${parent.x + 11} ${parent.y} C ${mx} ${parent.y}, ${mx} ${child.y}, ${child.x - 11} ${child.y}`,
      });
    }
  }

  return { width, height, nodes, edges };
});

async function copyLineageSeed(nodeId) {
  const code = store.exportSeedCode(nodeId);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    uiStore.addToast({
      type: 'success',
      title: 'EDENICA1 Seed Copied',
      message: 'Share this seed code or paste it into any Edenica sanctuary.',
    });
  } catch {
    seedInput.value = code;
    uiStore.addToast({
      type: 'info',
      title: 'Seed Placed in Input Box',
      message: 'Copy the EDENICA1 seed code from the exchange input.',
    });
  }
}

function onImportSeed() {
  try {
    store.importSeedCode(seedInput.value);
    seedInput.value = '';
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'Invalid Seed Code',
      message: err instanceof Error ? err.message : 'Could not decode EDENICA1 seed.',
    });
  }
}

function requestMint(nodeId) {
  emit('mint-lineage', { nodeId, tonConnectUI });
}
</script>
