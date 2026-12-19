<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[54px] z-20 overflow-y-auto"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto max-w-6xl p-2.5 sm:p-4 space-y-2.5">
      <!-- Mobile-Only Organized 3-Tab Sub-Navigation (Interactions First!) -->
      <div class="ed-card p-1 grid grid-cols-3 gap-1 lg:hidden">
        <button
          v-for="tab in mobileTabs"
          :key="tab.id"
          type="button"
          class="rounded-xl py-1.5 px-2 text-xs font-extrabold transition-all"
          :class="mobileTab === tab.id ? 'ed-pill-lapis' : ''"
          :style="mobileTab !== tab.id ? { color: 'var(--ed-text-muted)' } : {}"
          @click="mobileTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <!-- Left Column: Saved Specimens + Quick Seed Import (Always First on Mobile) -->
        <div
          class="lg:col-span-7 flex flex-col gap-2.5"
          :class="mobileTab === 'specimens' ? 'flex' : 'hidden lg:flex'"
        >
          <!-- Compact Quick Seed Import Bar -->
          <div class="ed-card p-2.5 flex items-center gap-1.5">
            <input
              v-model="seedInput"
              type="text"
              placeholder="Paste EDENICA1:... seed code to import"
              class="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 text-xs font-mono-num outline-none"
              style="background: var(--ed-card-muted); color: var(--ed-text); border: 1px solid var(--ed-border)"
            />
            <button
              type="button"
              class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs shrink-0"
              :disabled="!seedInput.trim()"
              @click="onImportSeed"
            >
              Import
            </button>
          </div>

          <!-- Saved Lineage Specimen Cards (Immediate 1-Tap Interactions) -->
          <div class="space-y-2 pb-2">
            <div
              v-for="item in store.lineages"
              :key="item.nodeId"
              class="ed-card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-all"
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
                    ✦ TON #{{ item.tonDnaId }}
                  </span>
                </div>
                <div class="mt-0.5 text-[10.5px] font-mono-num truncate" style="color: var(--ed-text-muted)">
                  {{ Math.floor((item.genotypeHex.length - 4) / 2) }}B DNA · {{ item.parentNodeIds?.length || 0 }} parent(s)
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !py-1 !px-2.5 !text-[11px]"
                  @click.stop="store.openLineageInLab(item.nodeId)"
                >
                  Lab
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-terracotta !py-1 !px-2.5 !text-[11px]"
                  @click.stop="store.beginPlantingLineageInGarden(item.nodeId)"
                >
                  Plant
                </button>
                <button
                  type="button"
                  class="ed-btn !py-1 !px-2 !text-[11px]"
                  @click.stop="copyLineageSeed(item.nodeId)"
                >
                  Seed
                </button>
                <button
                  type="button"
                  class="ed-btn !py-1 !px-2 !text-[11px]"
                  title="Share seed"
                  @click.stop="store.shareSeedCode(item.nodeId)"
                >
                  Share
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-gold !py-1 !px-2 !text-[11px]"
                  :disabled="store.mintBusyNodeId === item.nodeId"
                  @click.stop="requestMint(item.nodeId)"
                >
                  {{ store.mintBusyNodeId === item.nodeId ? 'Minting…' : 'Mint' }}
                </button>
                <button
                  v-if="store.lineages.length > 1"
                  type="button"
                  class="ed-btn ed-btn-danger !py-1 !px-2 !text-[11px]"
                  title="Remove lineage"
                  @click.stop="onDeleteLineage(item.nodeId)"
                >
                  {{ confirmDeleteId === item.nodeId ? 'Sure?' : '✕' }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Right Column (Desktop) / Dedicated Tree & Goals Tabs (Mobile) -->
        <div class="lg:col-span-5 flex flex-col gap-3 pb-2">
          <!-- Interactive Phylogenetic Ancestry Tree -->
          <div
            class="ed-card p-3 space-y-2"
            :class="mobileTab === 'tree' ? 'block' : 'hidden lg:block'"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
                Ancestry Tree
              </div>
              <span class="ed-pill-stone px-2 py-0.5 text-[10.5px] font-mono-num">
                {{ store.lineages.length }} saved
              </span>
            </div>

            <div
              class="w-full overflow-x-auto rounded-xl p-2"
              style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
            >
              <svg
                :viewBox="`0 0 ${treeGraph.width} ${treeGraph.height}`"
                class="min-w-[380px] w-full"
                :style="{ height: `${Math.min(220, Math.max(135, treeGraph.height))}px` }"
              >
                <path
                  v-for="(edge, eIdx) in treeGraph.edges"
                  :key="eIdx"
                  :d="edge.d"
                  fill="none"
                  stroke="rgba(134, 108, 76, 0.48)"
                  stroke-width="1.8"
                />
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

            <!-- Quick Actions for Selected Tree Node -->
            <div v-if="selectedLineage" class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t" style="border-color: var(--ed-border)">
              <span class="text-xs font-extrabold truncate">G{{ selectedLineage.generation }} · {{ selectedLineage.name }}</span>
              <div class="flex items-center gap-1.5">
                <button type="button" class="ed-btn ed-btn-lapis !py-1 !px-2.5 !text-[11px]" @click="store.openLineageInLab(selectedLineage.nodeId)">Lab</button>
                <button type="button" class="ed-btn ed-btn-terracotta !py-1 !px-2.5 !text-[11px]" @click="store.beginPlantingLineageInGarden(selectedLineage.nodeId)">Plant</button>
                <button type="button" class="ed-btn !py-1 !px-2 !text-[11px]" @click="copyLineageSeed(selectedLineage.nodeId)">Seed</button>
              </div>
            </div>
          </div>

          <!-- Goals & TON Wallet Section -->
          <div
            class="flex flex-col gap-3"
            :class="mobileTab === 'goals' ? 'flex' : 'hidden lg:flex'"
          >
            <!-- Sanctuary Progression (5 CJM Chapters) -->
            <div class="ed-card p-3 space-y-2">
              <div class="flex items-center justify-between">
                <div class="text-xs font-extrabold">
                  Milestones · LVL {{ String(store.sanctuaryLevel).padStart(2, '0') }}
                </div>
                <span class="ed-pill-lapis px-2 py-0.5 text-[10.5px] font-mono-num">
                  {{ store.cjmState.completedCount }}/{{ store.cjmState.totalChapters }}
                </span>
              </div>

              <div class="space-y-1.5">
                <div
                  v-for="ch in store.cjmState.chapters"
                  :key="ch.id"
                  class="ed-card-muted px-2.5 py-2 flex items-center justify-between gap-2 text-xs transition-colors"
                  :style="store.cjmState.activeChapter?.id === ch.id ? { borderColor: 'var(--ed-lapis)' } : {}"
                >
                  <div class="min-w-0">
                    <div class="font-bold flex items-center gap-1.5">
                      <span :style="{ color: ch.completed ? 'var(--ed-emerald)' : 'var(--ed-lapis)' }">
                        {{ ch.completed ? '✓' : '○' }}
                      </span>
                      <span class="truncate">{{ ch.title }}</span>
                    </div>
                    <div class="mt-0.5 text-[11px] truncate" style="color: var(--ed-text-muted)">
                      {{ ch.completed ? 'Completed' : (ch.statusHint || ch.subtitle) }}
                      <span class="font-mono-num">
                        · +{{ ch.reward.pollen }}✿ +{{ ch.reward.stone }}◆
                      </span>
                    </div>
                  </div>
                  <button
                    v-if="!ch.completed"
                    type="button"
                    class="ed-btn !py-1 !px-2.5 !text-[10.5px] shrink-0"
                    :class="store.cjmState.activeChapter?.id === ch.id ? 'ed-btn-lapis' : ''"
                    @click="store.followChapter(ch)"
                  >
                    Go →
                  </button>
                </div>
              </div>

              <div
                v-if="!store.cjmState.activeChapter"
                class="ed-card-muted px-2.5 py-2 text-[11.5px] font-semibold flex items-center gap-1.5"
                style="border-color: var(--ed-gold); color: var(--ed-gold)"
              >
                <span aria-hidden="true">✦</span>
                <span>All sanctuary milestones complete. Breed rare lineages, share seeds, or mint on TON.</span>
              </div>
            </div>

            <!-- Invite & Earn Referral Card -->
            <div class="ed-card p-3 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
                  Invite Friends
                </div>
                <span class="ed-pill-stone px-2 py-0.5 text-[10.5px] font-mono-num">
                  {{ store.profile?.invitedCount || 0 }} joined
                </span>
              </div>
              <p class="text-[11.5px]" style="color: var(--ed-text-muted)">
                Earn <strong style="color: var(--ed-gold)">+50 ◆ Stone</strong> for each friend who enters Edenica; they start with <strong>+25 ◆</strong>.
              </p>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs flex-1"
                  @click="store.shareInviteLink()"
                >
                  Share Invite Link
                </button>
                <button
                  type="button"
                  class="ed-btn !py-1.5 !px-2.5 !text-xs"
                  @click="copyInviteLink"
                >
                  Copy
                </button>
              </div>
            </div>

            <!-- TON Blockchain DNA Store v5 Wallet & Inscription -->
            <div class="ed-card p-3 space-y-2">
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-gold)">
                TON DNA Store v5
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 ed-card-muted p-2.5">
                <div class="text-xs">
                  <div class="font-bold">
                    Wallet:
                    <span :style="{ color: store.tonProofStatus === 'ready' ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }">
                      {{ store.tonProofStatus === 'ready' ? 'Verified' : 'Not connected' }}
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
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const emit = defineEmits(['mint-lineage']);

const store = useStore();
const uiStore = useUiStore();
const { tonConnectUI } = useTonConnectUI();

const selectedNodeId = ref(store.labActiveNodeId || store.lineages[0]?.nodeId || null);
const seedInput = ref('');
const confirmDeleteId = ref(null);
let deleteTimer = null;
onBeforeUnmount(() => clearTimeout(deleteTimer));

function onDeleteLineage(nodeId) {
  if (confirmDeleteId.value !== nodeId) {
    confirmDeleteId.value = nodeId;
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(() => { confirmDeleteId.value = null; }, 3000);
    return;
  }
  confirmDeleteId.value = null;
  store.deleteLineage(nodeId);
  if (selectedNodeId.value === nodeId) {
    selectedNodeId.value = store.lineages[0]?.nodeId || null;
  }
}
const mobileTab = ref('specimens');
const mobileTabs = [
  { id: 'specimens', label: 'Specimens' },
  { id: 'tree', label: 'Tree' },
  { id: 'goals', label: 'Goals & TON' },
];
const selectedLineage = computed(() =>
  store.lineages.find((item) => item.nodeId === selectedNodeId.value) || store.lineages[0] || null,
);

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

async function copyInviteLink() {
  const url = store.inviteLink;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    uiStore.addToast({
      type: 'success',
      title: 'Invite Link Copied',
      message: 'Share it to earn +50 Stone per friend.',
    });
  } catch {
    uiStore.addToast({
      type: 'info',
      title: 'Invite Link',
      message: url,
    });
  }
}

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
