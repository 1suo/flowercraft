<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-3xl p-3 sm:p-5 space-y-3.5 pb-20 sm:pb-10">
      <!-- Clean Rank Bar -->
      <div class="ed-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-sm font-bold">
            Level {{ store.sanctuaryLevel }} · {{ store.cjmState.currentRank?.title }}
          </div>
          <div v-if="store.cjmState.nextRank" class="text-xs" style="color: var(--ed-text-muted)">
            Next (Lv {{ store.cjmState.nextRank.level }}): {{ store.cjmState.nextRank.unlock }}
          </div>
        </div>
        <div class="flex items-center gap-1.5 text-xs font-mono-num">
          <span class="pill-stat">✦ {{ store.cjmState.atlas.discoveredCount }} compounds</span>
          <span class="pill-stat">{{ store.lineages.length }} plants</span>
        </div>
      </div>

      <!-- 3 Crisp Tabs -->
      <div class="ed-tab-strip grid-cols-3" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          class="ed-tab-pill !min-h-[38px]"
          :aria-pressed="tab === t.id"
          :aria-selected="tab === t.id"
          @click="selectTab(t.id)"
        >
          <span class="text-xs font-bold">{{ t.label }}</span>
          <span
            v-if="t.dot"
            class="h-2 w-2 rounded-full"
            :style="{ background: t.dot }"
          />
        </button>
      </div>

      <!-- ================================================================
           TAB 1: GOALS & DISCOVERIES
           ================================================================ -->
      <div v-if="tab === 'commissions'" class="space-y-3">
        <!-- Starter Steps (Front & center while incomplete; collapses once finished) -->
        <div v-if="store.cjmState.activeChapter" class="ed-card p-3 space-y-2">
          <div class="flex items-center justify-between text-xs">
            <strong class="uppercase tracking-wider" style="color: var(--ed-emerald)">Starter Steps</strong>
            <span class="font-mono-num" style="color: var(--ed-text-muted)">
              {{ store.cjmState.completedCount }} / {{ store.cjmState.totalChapters }}
            </span>
          </div>

          <div class="space-y-1.5">
            <div
              v-for="ch in store.cjmState.chapters"
              :key="ch.id"
              class="ed-card-muted px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span
                  class="step-dot font-mono-num"
                  :class="{ 'step-dot-done': ch.completed }"
                >
                  {{ ch.completed ? '✓' : ch.step }}
                </span>
                <div class="min-w-0">
                  <div class="font-bold truncate">{{ ch.title }}</div>
                  <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">{{ ch.subtitle }}</div>
                </div>
              </div>
              <button
                v-if="!ch.completed"
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[30px] !text-xs shrink-0"
                @click="store.followChapter(ch)"
              >
                {{ ch.ctaLabel }} →
              </button>
              <span v-else class="text-[11px] font-bold shrink-0" style="color: var(--ed-emerald)">+{{ ch.reward.stone }}◆</span>
            </div>
          </div>
        </div>

        <!-- 3 Rotating Royal Goals -->
        <div class="ed-card p-3 space-y-2.5">
          <div class="flex items-center justify-between">
            <strong class="text-sm font-display">Royal Goals</strong>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[30px] !text-xs"
              :disabled="!store.canRerollCommissions"
              @click="store.rerollRoyalCommissions()"
            >
              ↻ Reroll {{ store.canRerollCommissions ? '' : '(Next season)' }}
            </button>
          </div>

          <div class="space-y-2">
            <div
              v-for="comm in store.cjmState.commissions"
              :key="comm.id"
              class="ed-card-muted p-2.5 flex items-center justify-between gap-3"
              :style="comm.claimable ? { borderColor: 'var(--ed-gold)' } : {}"
            >
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <strong class="text-xs sm:text-sm font-bold">{{ comm.title }}</strong>
                  <span class="text-[11px] font-mono-num" style="color: var(--ed-text-muted)">{{ comm.progressLabel }}</span>
                </div>
                <p class="text-xs" style="color: var(--ed-text-muted)">{{ comm.subtitle }}</p>
                <div class="text-[11px] font-mono-num font-bold" style="color: var(--ed-gold-deep)">
                  +{{ comm.reward.stone }}◆ Stone · +{{ comm.reward.pollen }}✿ Pollen
                </div>
              </div>

              <button
                v-if="comm.claimable"
                type="button"
                class="ed-btn ed-btn-gold !py-1.5 !px-3 !min-h-[34px] !text-xs shrink-0"
                @click="store.claimRoyalCommission(comm.id)"
              >
                Claim ✦
              </button>
              <button
                v-else
                type="button"
                class="ed-btn !py-1.5 !px-3 !min-h-[34px] !text-xs shrink-0"
                @click="store.followChapter(comm)"
              >
                {{ comm.ctaLabel }} →
              </button>
            </div>
          </div>
        </div>

        <!-- Compact Discoveries & Best Records -->
        <div class="ed-card p-3 space-y-2.5">
          <div class="flex items-center justify-between text-xs">
            <strong class="text-sm font-display">Discoveries (+12◆ per new compound)</strong>
            <span class="font-mono-num font-bold" style="color: var(--ed-emerald)">
              {{ store.cjmState.atlas.discoveredCount }} found
            </span>
          </div>

          <div v-if="store.cjmState.atlas.discoveredMolecules.length" class="flex flex-wrap gap-1.5">
            <span
              v-for="mol in store.cjmState.atlas.discoveredMolecules"
              :key="mol.key"
              class="ed-card-muted px-2 py-1 inline-flex items-center gap-1.5 text-[11px] font-mono-num"
            >
              <i class="h-2.5 w-2.5 rounded-full border border-black/15" :style="{ background: rgbCss(mol.rgb) }" />
              <span>{{ mol.formula || 'Compound' }}</span>
            </span>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
            <div v-for="rec in topRecords" :key="rec.label" class="ed-card-muted px-2.5 py-1.5">
              <div class="text-[10.5px]" style="color: var(--ed-text-muted)">{{ rec.label }}</div>
              <div class="text-xs font-bold font-mono-num">{{ rec.value }}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           TAB 2: PLANTS & FAMILY TREE
           ================================================================ -->
      <div v-else-if="tab === 'specimens'" class="space-y-3">
        <div class="flex items-center justify-between">
          <div class="ed-card-muted p-0.5 inline-grid grid-cols-2 gap-0.5">
            <button
              type="button"
              class="rounded-md px-3 py-1 text-xs font-bold cursor-pointer"
              :class="{ 'ed-pill-lapis': specimenSubView === 'list' }"
              @click="specimenSubView = 'list'"
            >
              Grid ({{ store.lineages.length }})
            </button>
            <button
              type="button"
              class="rounded-md px-3 py-1 text-xs font-bold cursor-pointer"
              :class="{ 'ed-pill-lapis': specimenSubView === 'tree' }"
              @click="specimenSubView = 'tree'"
            >
              Family Tree
            </button>
          </div>
        </div>

        <!-- Clean 2-Column Plant Cards -->
        <div v-if="specimenSubView === 'list'" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <article
            v-for="item in specimenCards"
            :key="item.nodeId"
            class="ed-card p-3 flex flex-col gap-2"
          >
            <div class="flex items-center gap-2.5">
              <SpecimenMiniPreview
                class="h-16 w-16 shrink-0"
                :flower="item.preview.flower"
                :pixel-width="128"
                :pixel-height="128"
                :auto-rotate="false"
                interactive
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <strong class="font-display text-sm font-bold truncate">{{ item.name }}</strong>
                  <span class="pill-stat font-mono-num">G{{ item.generation }}</span>
                </div>
                <div class="text-[11px] mt-0.5 flex flex-wrap items-center gap-1.5" style="color: var(--ed-text-muted)">
                  <span v-if="item.isPlanted" style="color: var(--ed-emerald)">● In Garden</span>
                  <span v-if="item.guestStock">Guest</span>
                  <span v-if="item.tonDnaId != null" style="color: var(--ed-gold-deep)">TON #{{ item.tonDnaId }}</span>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !min-h-[34px] !text-xs"
                @click="store.beginPlantingLineageInGarden(item.nodeId)"
              >
                Plant
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !min-h-[34px] !text-xs"
                @click="store.openLineageInLab(item.nodeId, 18, { mode: 'breed' })"
              >
                Breed
              </button>
            </div>

            <div class="flex items-center justify-between gap-1 pt-1 border-t text-[11px]" style="border-color: var(--ed-border)">
              <button type="button" class="link-btn" @click="copyLineageSeed(item.nodeId)">
                {{ copiedSeedId === item.nodeId ? '✓ Copied' : 'Copy Seed' }}
              </button>
              <button
                type="button"
                class="link-btn"
                style="color: var(--ed-gold-deep)"
                :disabled="store.mintBusyNodeId === item.nodeId"
                @click="requestMint(item.nodeId)"
              >
                {{ store.mintBusyNodeId === item.nodeId ? 'Minting…' : item.tonDnaId != null ? `Minted #${item.tonDnaId}` : 'Mint TON' }}
              </button>
              <button
                v-if="store.lineages.length > 1"
                type="button"
                class="link-btn"
                style="color: var(--ed-danger)"
                @click="onDeleteLineage(item.nodeId)"
              >
                {{ confirmDeleteId === item.nodeId ? 'Sure?' : 'Delete' }}
              </button>
            </div>
          </article>
        </div>

        <!-- Family Tree SVG -->
        <div v-else class="ed-card p-3 space-y-2.5">
          <div
            class="ed-tree-canvas ed-scroll-y w-full overflow-auto max-h-[46dvh] rounded-xl p-2"
          >
            <svg
              :viewBox="`0 0 ${treeGraph.width} ${treeGraph.height}`"
              class="block w-full"
              :style="{ minWidth: `${treeGraph.width}px`, height: `${treeGraph.height}px` }"
            >
              <g v-for="col in treeGraph.columns" :key="'col-' + col.gen">
                <line :x1="col.x" y1="24" :x2="col.x" :y2="treeGraph.height - 10" stroke="var(--ed-border-strong)" stroke-opacity="0.3" stroke-dasharray="3 4" />
                <text :x="col.x" y="15" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--ed-text-muted)">G{{ col.gen }}</text>
              </g>
              <path
                v-for="(edge, eIdx) in treeGraph.edges"
                :key="'edge-' + eIdx"
                :d="edge.d"
                fill="none"
                :stroke="edge.highlighted ? 'var(--ed-emerald)' : 'var(--ed-gold)'"
                :stroke-opacity="edge.highlighted ? 0.95 : 0.42"
                :stroke-width="edge.highlighted ? 2.4 : 1.6"
              />
              <g
                v-for="node in treeGraph.nodes"
                :key="node.nodeId"
                class="cursor-pointer"
                @click="selectedNodeId = node.nodeId"
              >
                <circle :cx="node.x" :cy="node.y" r="18" fill="transparent" />
                <circle
                  :cx="node.x"
                  :cy="node.y"
                  :r="activeTreeNodeId === node.nodeId ? 13 : 10.5"
                  :fill="activeTreeNodeId === node.nodeId ? 'var(--ed-emerald)' : 'var(--ed-card-solid)'"
                  stroke="var(--ed-emerald)"
                  stroke-width="2"
                />
                <text
                  :x="node.x"
                  :y="node.y + 3.5"
                  text-anchor="middle"
                  font-size="9.5"
                  font-weight="800"
                  :fill="activeTreeNodeId === node.nodeId ? '#fff' : 'var(--ed-text)'"
                >
                  G{{ node.generation }}
                </text>
                <text :x="node.x" :y="node.y + 24" text-anchor="middle" font-size="10" font-weight="600" fill="var(--ed-text-muted)">
                  {{ node.shortName }}
                </text>
              </g>
            </svg>
          </div>

          <div v-if="selectedLineage" class="ed-card-muted p-2.5 flex items-center justify-between gap-2">
            <strong class="text-xs truncate">{{ selectedLineage.name }} (G{{ selectedLineage.generation }})</strong>
            <div class="flex gap-1.5">
              <button type="button" class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[30px] !text-xs" @click="store.beginPlantingLineageInGarden(selectedLineage.nodeId)">Plant</button>
              <button type="button" class="ed-btn !py-1 !px-2.5 !min-h-[30px] !text-xs" @click="store.openLineageInLab(selectedLineage.nodeId, 18, { mode: 'breed' })">Breed</button>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           TAB 3: SHARE SEEDS & TON GALLERY
           ================================================================ -->
      <div v-else-if="tab === 'market'" class="space-y-3">
        <!-- Seed Code Import / Export -->
        <div class="ed-card p-3 space-y-2">
          <div class="flex items-center justify-between">
            <strong class="text-sm font-display">Seed Codes</strong>
            <button
              v-if="store.lineages.length"
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[30px] !text-xs"
              @click="copyLineageSeed(store.labActiveNodeId || store.lineages[0].nodeId)"
            >
              Copy Active Seed
            </button>
          </div>
          <div class="flex gap-1.5">
            <input
              v-model="seedInput"
              type="text"
              placeholder="Paste EDENICA1:... seed code"
              class="ed-input font-mono-num flex-1 !min-h-[36px] !text-xs"
              @keydown.enter="onImportSeed"
            />
            <button
              type="button"
              class="ed-btn ed-btn-lapis !min-h-[36px] !text-xs shrink-0"
              :disabled="!seedInput.trim()"
              @click="onImportSeed"
            >
              Import
            </button>
          </div>
        </div>

        <!-- TON Gallery -->
        <div class="ed-card p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <strong class="text-sm font-display">TON On-Chain Gallery</strong>
            <TonConnectButton button-root-id="edenica-codex-ton-connect" />
          </div>

          <div
            v-if="!store.marketItems.length && !store.marketLoading"
            class="ed-card-muted p-4 text-center text-xs"
            style="color: var(--ed-text-muted)"
          >
            {{ store.marketStandalone
              ? 'Open inside Telegram to browse global TON plants, or mint any plant from the Plants tab.'
              : 'No minted plants yet — press Mint TON on any plant in your collection.' }}
          </div>

          <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div
              v-for="mItem in store.marketItems"
              :key="mItem.tonDnaId"
              class="ed-card-muted p-2.5 flex items-center justify-between gap-2"
            >
              <div class="min-w-0">
                <div class="text-xs font-bold font-mono-num">TON #{{ mItem.tonDnaId }} · G{{ mItem.generation }}</div>
                <div class="text-[10.5px] font-mono-num truncate" style="color: var(--ed-text-muted)">{{ shortAddr(mItem.ownerAddress) }}</div>
              </div>
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[30px] !text-xs shrink-0"
                @click="store.importMarketSpecimen(mItem)"
              >
                Load in Lab
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, markRaw, onBeforeUnmount, ref } from 'vue';
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const previewCache = new Map();
function getOrBuildCachedPreview(item, fallbackContext) {
  const key = `${item.nodeId}:${item.genotypeHex}`;
  if (previewCache.has(key)) return previewCache.get(key);
  try {
    const flw = new Flower({
      name: item.name,
      genotype: item.genotypeHex,
      context: item.context || fallbackContext,
      generation: item.generation,
      parentIds: item.parentNodeIds || [],
      ledgeRadius: 0.5,
    });
    flw.grow(14, { terraceLight: 0.9, terraceMoisture: 0.88, physicsStepsPerGrow: 4 });
    const entry = { flower: markRaw(flw) };
    if (previewCache.size >= 64) previewCache.delete(previewCache.keys().next().value);
    previewCache.set(key, entry);
    return entry;
  } catch {
    return { flower: null };
  }
}

const emit = defineEmits(['mint-lineage']);
const store = useStore();
const uiStore = useUiStore();
const { tonConnectUI } = useTonConnectUI();

const tab = ref('commissions');
const specimenSubView = ref('list');
const selectedNodeId = ref(store.labActiveNodeId || store.lineages[0]?.nodeId || null);
const seedInput = ref('');
const confirmDeleteId = ref(null);
const copiedSeedId = ref(null);

let deleteTimer = null;
let copySeedTimer = null;
onBeforeUnmount(() => {
  clearTimeout(deleteTimer);
  clearTimeout(copySeedTimer);
});

const tabs = computed(() => [
  {
    id: 'commissions',
    label: 'Goals',
    dot: store.cjmState.claimableCommission ? 'var(--ed-gold)' : store.cjmState.activeChapter ? 'var(--ed-emerald)' : null,
  },
  { id: 'specimens', label: `Plants (${store.lineages.length})`, dot: null },
  { id: 'market', label: 'Share & TON', dot: null },
]);

function selectTab(id) {
  tab.value = id;
  if (id === 'market') void store.fetchTonMarket();
}

function rgbCss(rgb) {
  const arr = Array.isArray(rgb) ? rgb : [0.5, 0.5, 0.5];
  return `rgb(${arr.map((c) => Math.round((Number(c) || 0) * 255)).join(',')})`;
}

const topRecords = computed(() => {
  const r = store.cjmState.atlas.records;
  return [
    { label: 'Tallest', value: `${Math.round((r.maxHeight?.value || 0) * 100)} cm` },
    { label: 'Biggest', value: `${Math.round(r.maxCells?.value || 0)} cells` },
    { label: 'Overhang', value: `${Math.round((r.maxCascade?.value || 0) * 100)} cm` },
    { label: 'Highest Gen', value: `G${Math.round(r.maxGeneration?.value || 0)}` },
  ];
});

const plantedFlowerByNodeId = computed(() => {
  void store.simRevision;
  const map = new Map();
  for (const slot of store.ecosystemRef?.specimensByTile?.values() || []) {
    if (slot?.nodeId && slot?.flower && !map.has(slot.nodeId)) map.set(slot.nodeId, slot.flower);
  }
  return map;
});

function resolvePreview(item) {
  if (!item) return { flower: null };
  const live = plantedFlowerByNodeId.value.get(item.nodeId);
  if (live && live.age >= 4) return { flower: live };
  if (store.labActiveNodeId === item.nodeId && store.labFlowerRef && store.labFlowerRef.age >= 4) {
    return { flower: store.labFlowerRef };
  }
  return getOrBuildCachedPreview(item, store.activeShrineContext);
}

const specimenCards = computed(() => store.lineages.map((item) => ({
  ...item,
  preview: resolvePreview(item),
  isPlanted: plantedFlowerByNodeId.value.has(item.nodeId),
})));

const selectedLineage = computed(() =>
  store.lineages.find((item) => item.nodeId === selectedNodeId.value) || store.lineages[0] || null,
);
const activeTreeNodeId = computed(() => selectedLineage.value?.nodeId || null);

const treeGraph = computed(() => {
  const items = store.lineages;
  if (!items.length) return { width: 420, height: 180, columns: [], nodes: [], edges: [] };
  const byGen = new Map();
  let maxGen = 0;
  for (const item of items) {
    const g = Math.max(0, Number(item.generation) || 0);
    if (g > maxGen) maxGen = g;
    if (!byGen.has(g)) byGen.set(g, []);
    byGen.get(g).push(item);
  }
  const colSpacing = 120;
  const rowSpacing = 58;
  let maxRows = 1;
  for (const list of byGen.values()) if (list.length > maxRows) maxRows = list.length;
  const width = Math.max(280, (maxGen + 1) * colSpacing + 32);
  const height = Math.max(168, 32 + maxRows * rowSpacing + 24);
  const startX = (width - maxGen * colSpacing) / 2;
  const columns = Array.from({ length: maxGen + 1 }, (_, g) => ({ gen: g, x: startX + g * colSpacing }));

  const nodes = [];
  const posById = new Map();
  for (const [gen, list] of [...byGen.entries()].sort((a, b) => a[0] - b[0])) {
    const x = startX + gen * colSpacing;
    const usable = height - 56;
    list.forEach((item, idx) => {
      const y = 32 + (usable / (list.length + 1)) * (idx + 1);
      const node = {
        nodeId: item.nodeId,
        generation: gen,
        shortName: item.name.length > 13 ? `${item.name.slice(0, 12)}…` : item.name,
        x,
        y,
      };
      nodes.push(node);
      posById.set(item.nodeId, node);
    });
  }

  const focusedId = activeTreeNodeId.value;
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
        highlighted: focusedId === item.nodeId || focusedId === pid,
      });
    }
  }
  return { width, height, columns, nodes, edges };
});

function shortAddr(addrRaw) {
  const addr = String(addrRaw || '').trim();
  if (!addr) return '';
  return addr.length <= 16 ? addr : `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

function onDeleteLineage(nodeId) {
  if (confirmDeleteId.value !== nodeId) {
    confirmDeleteId.value = nodeId;
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(() => { confirmDeleteId.value = null; }, 3000);
    return;
  }
  confirmDeleteId.value = null;
  store.deleteLineage(nodeId);
  if (selectedNodeId.value === nodeId) selectedNodeId.value = store.lineages[0]?.nodeId || null;
}

async function copyLineageSeed(nodeId) {
  const code = store.exportSeedCode(nodeId);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    copiedSeedId.value = nodeId;
    clearTimeout(copySeedTimer);
    copySeedTimer = setTimeout(() => { copiedSeedId.value = null; }, 2000);
  } catch {
    tab.value = 'market';
    seedInput.value = code;
  }
}

function onImportSeed() {
  if (!seedInput.value.trim()) return;
  try {
    const newId = store.importSeedCode(seedInput.value);
    seedInput.value = '';
    if (newId) selectedNodeId.value = newId;
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'Invalid Seed',
      message: err instanceof Error ? err.message : 'Could not decode seed code.',
    });
  }
}

function requestMint(nodeId) {
  emit('mint-lineage', { nodeId, tonConnectUI });
}
</script>

<style scoped>
.pill-stat {
  border-radius: 6px;
  padding: 2px 7px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ed-card-muted);
  border: 1px solid var(--ed-border);
}

.step-dot {
  height: 22px;
  width: 22px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 800;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text-muted);
  flex-shrink: 0;
}

.step-dot-done {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

.link-btn {
  background: none;
  border: none;
  font-weight: 700;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
  color: var(--ed-text);
}

.ed-tree-canvas {
  background: var(--ed-canvas-bg, var(--ed-card-muted));
  border: 1px solid var(--ed-border);
}
</style>
