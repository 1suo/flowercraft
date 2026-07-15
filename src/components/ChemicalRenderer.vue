<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void flex flex-col font-mono text-xs">
    <!-- Top Control Bar: Stats + Buttons -->
    <div class="absolute top-2 inset-x-2 flex flex-col md:flex-row items-start gap-2 pointer-events-none z-[60]">
      <!-- Context Stats -->
      <div class="pointer-events-auto hidden md:block bg-glass-bg/20 border border-glass-border px-4 py-2 rounded-lg shadow-2xl flex-1 max-w-2xl w-full md:w-auto">
        <div class="flex items-center gap-x-4 gap-y-2 flex-wrap text-[10px]">
          <div v-for="(stat, label) in contextStats" :key="label" class="flex flex-col gap-0.5 shrink-0 min-w-[60px]">
            <div class="flex justify-between items-center gap-2">
              <span class="text-gray-500 capitalize text-[9px]">{{ label }}</span>
              <span class="text-primary-500 text-[10px]">{{ typeof stat.val === 'number' && stat.val < 1 ? stat.val.toFixed(2) : Math.round(stat.val) }}</span>
            </div>
            <div class="h-1 bg-membrane rounded-full overflow-hidden">
              <div class="h-full rounded-full transition-all" :class="`bg-${stat.color}-500`" :style="{ width: Math.min(100, (stat.val / stat.max) * 100) + '%' }"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Control Buttons -->
      <div class="flex gap-1.5 pointer-events-auto flex-wrap w-full justify-end md:w-auto md:shrink-0">
        <button type="button" @click="cycleLabels" class="fc-control h-9 px-3" aria-label="Change molecule labels">
          Labels: {{ ['Off', 'Topology', 'Full'][showLabels] }}
        </button>
        <button type="button" @click="toggleMotifDisplay" class="fc-control h-9 px-3" :class="{ 'fc-control-primary': motifDisplayMode }" aria-label="Toggle motif fingerprint display mode">
          Motifs: {{ motifDisplayMode ? 'On' : 'Off' }}
        </button>
        <button type="button" @click="reactRandomPair" class="fc-control fc-control-primary h-9 px-3"><Zap :size="13" />React</button>
        <button type="button" @click="addRandomChemicals" class="fc-control fc-control-accent h-9 px-3"><Shuffle :size="13" />Random</button>
        <button type="button" @click="saveCurrentContext" title="Keep session context" aria-label="Keep session context" class="fc-icon-button !h-9 !w-9 text-primary-300">
          <Save :size="14" />
        </button>
        <button type="button" @click="showLoadContextModal = true" title="Load session context" aria-label="Load session context" class="fc-icon-button !h-9 !w-9 text-primary-300">
          <FolderOpen :size="14" />
        </button>
        <button type="button" @click="showClearConfirm = true" title="Clear context" aria-label="Clear context" class="fc-icon-button !h-9 !w-9 border-red-500/20 text-red-300">
          <Trash2 :size="15" />
        </button>
      </div>
    </div>

    <!-- 3D Preview -->
    <Chemical3DPreview 
      ref="mainPreview"
      :chemicals="contextMolecules"
      :show-labels="showLabels"
      :enable-physics="true"
      class="absolute inset-0 w-full h-full z-10 touch-none"
    />
    <div class="absolute bottom-2 inset-x-2 pointer-events-auto fc-surface flex flex-col z-50 transition-[height] duration-300 overflow-hidden" :class="isFolded ? 'h-12' : 'h-[62%] max-h-[calc(100%_-_3.5rem)]'">
      <div class="flex items-center justify-between px-2 h-12 shrink-0 border-b border-glass-border bg-dark-950 cursor-pointer" @click="isFolded = !isFolded">
        <div v-if="motifDisplayMode" class="flex min-w-0 flex-1 items-center gap-2" @click.stop>
          <div class="min-w-0 flex-1">
            <b class="block truncate text-[11px] uppercase tracking-wider text-primary-200">Motif fingerprint display</b>
            <small class="block truncate text-[9px] text-white/40">Static snapshot from current molecules; refresh after edits.</small>
          </div>
          <button type="button" class="fc-control h-8 px-2" @click="refreshMotifSnapshot">Refresh</button>
          <button type="button" class="fc-control h-8 px-2" @click="motifDisplayMode = false">Close</button>
        </div>
        <div v-else class="fc-segmented flex-1" @click.stop>
          <button v-for="t in ['Builder', 'Registry', 'Logs']" :key="t" type="button" @click="activeTab = t" :class="{ active: activeTab === t }">{{ t }}</button>
        </div>
        <div class="ml-2 w-9 h-9 rounded-lg border border-glass-border bg-dark-800 flex-center text-dark-300 transition-transform duration-300" :class="{ 'rotate-180': isFolded }">
          <ChevronDown :size="16" />
        </div>
      </div>
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex flex-col animate-in fade-in duration-300">
        <div v-if="motifDisplayMode" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3">
            <p v-if="!contextMolecules.length" class="fc-empty">No molecules in this context.</p>
            <template v-else-if="motifSnapshot">
              <div class="grid grid-cols-3 gap-2">
                <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                  <small class="block text-[8px] uppercase tracking-wider text-white/40">Fingerprint</small>
                  <strong class="mt-1 block text-[11px] text-primary-300">{{ motifSnapshot.version }}</strong>
                </div>
                <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                  <small class="block text-[8px] uppercase tracking-wider text-white/40">Scope</small>
                  <strong class="mt-1 block text-[12px] text-white">{{ selectedMotifView.title }}</strong>
                </div>
                <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                  <small class="block text-[8px] uppercase tracking-wider text-white/40">Features</small>
                  <strong class="mt-1 block text-[13px] text-white">{{ selectedMotifView.featureCount }}</strong>
                </div>
              </div>

              <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                <div class="mb-2 flex items-center justify-between gap-2">
                  <h3 class="text-[11px] uppercase tracking-wider text-white/70">Analyzed molecules</h3>
                  <small class="text-[9px] text-white/40">{{ motifSnapshot.molecules.length }} molecules</small>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    class="rounded-lg border px-2.5 py-1.5 text-left"
                    :class="selectedMotifScope === 'context' ? 'border-primary-400 bg-primary-400/10 text-primary-200' : 'border-glass-border bg-dark-800 text-white/65'"
                    @click="selectedMotifScope = 'context'"
                  >
                    <span class="block text-[10px]">Context mixture</span>
                    <small class="block text-[8px] text-white/40">{{ motifSnapshot.context.featureCount }} features</small>
                  </button>
                  <button
                    v-for="molecule in motifSnapshot.molecules"
                    :key="molecule.id"
                    type="button"
                    class="rounded-lg border px-2.5 py-1.5 text-left"
                    :class="selectedMotifScope === molecule.id ? 'border-primary-400 bg-primary-400/10 text-primary-200' : 'border-glass-border bg-dark-800 text-white/65'"
                    @click="selectedMotifScope = molecule.id"
                  >
                    <span class="block text-[10px]">M{{ molecule.index + 1 }} · {{ molecule.atomCount }} atoms</span>
                    <small class="block max-w-[9rem] truncate text-[8px] text-white/40">{{ molecule.notation }}</small>
                  </button>
                </div>
              </div>

              <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                <div class="mb-2 flex items-center justify-between gap-2">
                  <h3 class="text-[11px] uppercase tracking-wider text-white/70">Feature families</h3>
                  <button type="button" class="text-[9px] text-primary-300" @click="selectedMotifKind = 'all'">All</button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="row in selectedMotifView.kindRows"
                    :key="row.kind"
                    type="button"
                    class="rounded-lg border px-2.5 py-1.5 text-left"
                    :class="selectedMotifKind === row.kind ? 'border-primary-400 bg-primary-400/10 text-primary-200' : 'border-glass-border bg-dark-800 text-white/65'"
                    @click="selectedMotifKind = row.kind"
                  >
                    <span class="block text-[10px]">{{ row.label }}</span>
                    <small class="block text-[8px] text-white/40">{{ row.count }} · {{ row.weight }}</small>
                  </button>
                </div>
              </div>

              <div class="rounded-xl border border-glass-border bg-dark-900 p-3">
                <div class="mb-2 flex items-center justify-between gap-2">
                  <h3 class="text-[11px] uppercase tracking-wider text-white/70">{{ selectedMotifKind === 'all' ? 'Strongest motif signals' : motifKindLabel(selectedMotifKind) }}</h3>
                  <small class="text-[9px] text-white/40">Snapshot weights; not live physics data</small>
                </div>
                <div class="space-y-2">
                  <article v-for="feature in selectedMotifFeatures" :key="feature.key" class="rounded-lg border border-white/10 bg-black/25 p-2.5">
                    <div class="mb-1 flex items-center justify-between gap-2">
                      <span class="text-[10px] text-primary-200">{{ motifKindLabel(feature.kind) }}</span>
                      <strong class="font-mono text-[10px] text-white">{{ feature.weight.toFixed(5) }}</strong>
                    </div>
                    <p class="text-[11px] leading-relaxed text-white/70">{{ feature.description }}</p>
                    <small class="mt-1 block break-all font-mono text-[8px] text-white/30">{{ feature.kind }}</small>
                  </article>
                </div>
              </div>
            </template>
            <div v-else class="rounded-xl border border-glass-border bg-dark-900 p-4">
              <p class="mb-3 text-[11px] leading-relaxed text-white/60">Motif display uses an explicit snapshot so molecule layout physics cannot recursively recompute the fingerprint.</p>
              <button type="button" class="fc-control fc-control-primary h-9 px-3" @click="refreshMotifSnapshot">Analyze current molecules</button>
            </div>
          </div>
        </div>
        <div v-else-if="activeTab === 'Builder'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 p-2 flex flex-col gap-2 overflow-y-auto custom-scrollbar">
            <div class="flex flex-col gap-2">
              <div class="h-40 rounded-xl bg-black/75 border border-glass-border relative overflow-hidden shrink-0 shadow-inner">
                <Chemical3DPreview 
                  ref="sandboxPreview"
                  :chemicals="sandboxMolecules"
                  :show-labels="showLabels"
                  :enable-physics="true"
                  :enable-controls="false"
                  :camera-distance="20"
                  class="absolute inset-0 z-10"
                />
                <div v-if="sandboxMolecules.length" class="absolute bottom-2 right-2 z-20 flex gap-1.5">
                  <button v-if="sandboxMolecules.length > 1" type="button" @click="reactSandbox" class="fc-control h-9 px-3">React</button>
                  <button type="button" @click="injectSandboxToMain" class="fc-control fc-control-primary h-9 px-3">Add</button>
                  <button type="button" @click="clearSandbox" class="fc-control fc-control-danger h-9 px-3">Reset</button>
                </div>
              </div>
              <div v-if="sandboxFragments.length" class="flex flex-wrap gap-2">
                <ChemicalTag
                  v-for="(mol, i) in sandboxFragments"
                  :key="i"
                  :chemical="mol"
                  :interactive="false"
                  @tap="() => {}"
                >
                  <button type="button" @click.stop="removeSandboxMolecule(i)" class="w-7 h-7 flex-center text-red-300 hover:text-red-200 ml-1 relative z-10" aria-label="Remove sandbox molecule"><X :size="12" /></button>
                </ChemicalTag>
              </div>
            </div>
            <div class="flex-1 min-h-[260px]"><PeriodicTable @select-element="addAtomByType" /></div>
          </div>
        </div>
        <div v-if="!motifDisplayMode && activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-3">
            <p v-if="!contextMolecules.length" class="fc-empty">No molecules in this context.</p>
            <div class="flex flex-wrap gap-2">
              <ChemicalTag
                v-for="(mol, idx) in contextMolecules"
                :key="idx"
                :chemical="mol"
                :interactive="false"
                @tap="() => {}"
              >
                <button type="button" @click.stop="saveMolecule(mol)" class="fc-icon-button !h-8 !w-8 text-primary-300 relative z-10" aria-label="Save molecule to library">
                  <Save :size="12" />
                </button>
                <button type="button" @click.stop="removeMolecule(idx)" class="fc-icon-button !h-8 !w-8 border-red-500/20 text-red-300 relative z-10" aria-label="Remove molecule from context">
                  <X :size="12" />
                </button>
              </ChemicalTag>
            </div>
          </div>
        </div>
        <div v-if="!motifDisplayMode && activeTab === 'Logs'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
            <p v-if="!reactionLogs.length" class="fc-empty">No reactions yet.</p>
            <div v-for="(log, lIdx) in reactionLogs" :key="lIdx" class="p-3 rounded-xl bg-dark-900 border border-glass-border flex flex-col gap-2">
              <p class="text-[13px] text-white/90 leading-relaxed">{{ log.reaction }}</p>
              <div class="flex gap-4 text-[10px] text-white/60">
                <span>{{ log.energy }}</span>
                <span>{{ log.stability }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Load Context Modal -->
    <div v-if="showLoadContextModal" class="absolute inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm" @click.self="showLoadContextModal = false">
      <div class="mx-3 fc-dialog">
        <div class="px-4 py-3 border-b border-glass-border flex justify-between items-center">
          <h3 class="text-[13px] font-medium text-white">Session contexts</h3>
          <button type="button" @click="showLoadContextModal = false" class="fc-icon-button" aria-label="Close session contexts"><X :size="15" /></button>
        </div>
        <div class="flex-1 overflow-y-auto custom-scrollbar p-4">
          <div v-if="chemicalStore.allContexts.length === 0" class="p-8 text-center text-white/40 text-[11px] uppercase ">
            No session contexts
          </div>
          <div v-else class="space-y-2">
            <div 
              v-for="ctx in chemicalStore.allContexts" 
              :key="ctx.id"
              class="p-3 rounded-xl bg-dark-900 border border-glass-border hover:bg-dark-800 cursor-pointer transition-colors flex justify-between items-start gap-2"
              @click="loadContext(ctx.id)"
            >
              <div class="flex-1">
                <div class="text-[13px] font-medium text-white mb-2">{{ ctx.name }}</div>
                <div class="flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-white/60">
                  <span>Molecules: {{ ctx.stats.mols }}</span>
                  <span>Mass: {{ ctx.stats.mass }}</span>
                  <span>Persistence: {{ ctx.stats.persist }}</span>
                  <span>Reactivity: {{ ctx.stats.react }}</span>
                </div>
                <div class="text-[9px] text-white/40 mt-1">{{ new Date(ctx.createdAt).toLocaleString() }}</div>
              </div>
              <button type="button" @click.stop="deleteContext(ctx.id)" class="fc-icon-button !h-9 !w-9 border-red-500/20 text-red-300" aria-label="Delete context">
                <X :size="13" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showClearConfirm" class="absolute inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm" @click.self="showClearConfirm = false">
      <div class="mx-3 fc-dialog">
        <div class="px-5 py-4 border-b border-glass-border flex justify-between items-center">
          <h3 class="text-[13px] font-medium uppercase text-white">Clear chemical context?</h3>
          <button type="button" @click="showClearConfirm = false" class="fc-icon-button" aria-label="Close clear confirmation"><X :size="15" /></button>
        </div>
        <div class="p-5 space-y-4">
          <p class="text-[11px] leading-relaxed text-white/50">This removes active molecules and reaction logs from the designer. Saved library molecules are not affected.</p>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" @click="showClearConfirm = false" class="fc-control h-10">Cancel</button>
            <button type="button" @click="cleanContext" class="fc-control fc-control-danger-primary h-10">Clear context</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref, computed, watch, nextTick, toRaw } from "vue";
import { ChevronDown, FolderOpen, Save, Shuffle, Trash2, X, Zap } from "lucide-vue-next";
import { Chemical } from "../flower/chemical.js";
import PeriodicTable from "./lab/PeriodicTable.vue";
import Chemical3DPreview from "./lab/Chemical3DPreview.vue";
import ChemicalTag from "./ui/ChemicalTag.vue";
import { useFlowerStore } from "../store/flowerStore";
import { useChemicalStore } from "../store/chemicalStore";
import { useUiStore } from "../store/uiStore";
import { buildChemicalMotifFingerprint } from "../flower/chemicalMotifFingerprint.js";

const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();
const uiStore = useUiStore();
const isFolded = ref(true);
const activeTab = ref('Builder');
const motifDisplayMode = ref(false);
const motifSnapshot = ref(null);
const selectedMotifScope = ref('context');
const selectedMotifKind = ref('all');
const showLabels = ref(1);
const showLoadContextModal = ref(false);
const showClearConfirm = ref(false);
const reactionLogs = ref([]);

const mainPreview = ref(null);
const sandboxPreview = ref(null);
const contextMolecules = ref([]);
const sandboxMolecules = ref([]);
const env = ref({ temperature: 298 });

const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) {
    return {
      mols: { val: 0, max: 10, color: 'primary' },
      mass: { val: 0, max: 100, color: 'primary' },
      stiff: { val: 0, max: 1, color: 'blue' },
      react: { val: 0, max: 1, color: 'red' },
      acid: { val: 0, max: 1, color: 'green' },
      energy: { val: 0, max: 100, color: 'yellow' },
      signal: { val: 0, max: 1, color: 'purple' }
    };
  }
  
  let count = contextMolecules.value.length;
  let totals = { mass: 0, stiff: 0, react: 0, energy: 0, acid: 0, signal: 0 };
  
  contextMolecules.value.forEach(m => {
    const d = m.deriveMolecularProperties();
    totals.mass += d.size;
    totals.stiff += d.stiffness;
    totals.react += d.reactivity;
    totals.energy += d.energyDensity;
    totals.acid += d.acidity;
    totals.signal += d.signalPotential;
  });
  
  return {
    mols: { val: count, max: 20, color: 'primary' },
    mass: { val: Math.round(totals.mass), max: 200, color: 'primary' },
    stiff: { val: totals.stiff / count, max: 1, color: 'blue' },
    react: { val: totals.react / count, max: 1, color: 'red' },
    acid: { val: totals.acid / count, max: 1, color: 'green' },
    energy: { val: totals.energy / count, max: 100, color: 'yellow' },
    signal: { val: totals.signal / count, max: 1, color: 'purple' }
  };
});

const MOTIF_KIND_LABELS = Object.freeze({
  'atom.composition': 'Atom composition',
  'atom.field': 'Atom field sites',
  'bond.field': 'Bond fields',
  'context.scale': 'Source quantity',
  'molecule.composition': 'Whole composition',
  'molecule.field': 'Whole field/energy',
  'molecule.topology': 'Whole topology',
  'motif.exact': 'Exact local motifs',
  'motif.family': 'Local motif families',
  'motif.fragment': 'Fragment motifs',
  'motif.fragment.local': 'Fragment-local motifs',
  'opportunity.pair.distinct': 'Distinct-pair opportunities',
  'opportunity.pair.same': 'Same-species opportunities',
  'opportunity.unary': 'Unary opportunities',
  'stereo.candidate': 'Stereo candidates',
  'topology.articulation': 'Articulation sites',
  'topology.block': 'Block-cut topology',
  'topology.bridge': 'Bridge bonds',
  'topology.centrality': 'Centrality fields',
  'topology.distance': 'Graph-distance fields',
  'topology.fieldCorrelation': 'Field autocorrelation',
  'topology.fragment': 'Weak-bond fragments',
  'topology.pathState': 'Path state',
  'topology.repeat': 'Repeated fragments',
  'topology.ringSystem': 'Ring systems',
  'topology.role': 'Topology roles',
  'topology.spectrum': 'Graph spectrum',
});

function motifKindLabel(kind) {
  return MOTIF_KIND_LABELS[kind] || kind;
}

function motifKindRowsFor(features) {
  const rows = new Map();
  for (const feature of features || []) {
    const row = rows.get(feature.kind) || { kind: feature.kind, label: motifKindLabel(feature.kind), count: 0, weight: 0 };
    row.count += 1;
    row.weight += feature.weight;
    rows.set(feature.kind, row);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, weight: row.weight.toFixed(4) }))
    .sort((left, right) => Number(right.weight) - Number(left.weight) || left.label.localeCompare(right.label));
}

function cloneChemicalForMotif(source, index) {
  const raw = toRaw(source);
  const clone = new Chemical(`motif_snapshot_${index}`);
  clone.nodes = (raw.nodes || []).map((node, nodeIndex) => ({
    id: Number.isFinite(node.id) ? node.id : nodeIndex,
    atomId: `motif_snapshot_${index}_${nodeIndex}`,
    type: node.type,
    charge: node.charge || 0,
    chirality: node.chirality || 0,
  }));
  clone.edges = (raw.edges || []).map((edge) => {
    if (Array.isArray(edge)) return [edge[0], edge[1], edge[2] || 0];
    return [edge.a, edge.b, edge.type || 0];
  });
  clone.topology = [];
  clone.initTopology?.();
  return clone;
}

function summarizeMotifFingerprint(fingerprint) {
  return {
    version: fingerprint.version,
    featureCount: fingerprint.features.length,
    features: fingerprint.features.slice(0, 96),
    kindRows: motifKindRowsFor(fingerprint.features),
  };
}

function refreshMotifSnapshot() {
  const molecules = contextMolecules.value.map((chemical, index) => {
    const clone = cloneChemicalForMotif(chemical, index);
    const fingerprint = buildChemicalMotifFingerprint([{ chemical: clone, amount: 1 }]);
    return {
      id: `molecule:${index}`,
      index,
      notation: clone.generateRationalNotation(0),
      atomCount: clone.nodes.length,
      bondCount: clone.edges.length,
      ...summarizeMotifFingerprint(fingerprint),
    };
  });
  const contextFingerprint = buildChemicalMotifFingerprint(molecules.map((molecule) => ({
    chemical: cloneChemicalForMotif(contextMolecules.value[molecule.index], molecule.index),
    amount: 1,
  })));
  motifSnapshot.value = {
    version: contextFingerprint.version,
    context: {
      id: 'context',
      title: 'Context mixture',
      ...summarizeMotifFingerprint(contextFingerprint),
    },
    molecules,
  };
  selectedMotifScope.value = 'context';
  selectedMotifKind.value = 'all';
}

function toggleMotifDisplay() {
  motifDisplayMode.value = !motifDisplayMode.value;
  if (motifDisplayMode.value) {
    isFolded.value = false;
    refreshMotifSnapshot();
  }
}

const selectedMotifView = computed(() => {
  const snapshot = motifSnapshot.value;
  if (!snapshot) return { title: 'No snapshot', featureCount: 0, features: [], kindRows: [] };
  if (selectedMotifScope.value === 'context') return snapshot.context;
  const molecule = snapshot.molecules.find((entry) => entry.id === selectedMotifScope.value);
  if (!molecule) return snapshot.context;
  return {
    ...molecule,
    title: `M${molecule.index + 1} · ${molecule.atomCount} atoms / ${molecule.bondCount} bonds`,
  };
});

const selectedMotifFeatures = computed(() => selectedMotifView.value.features
  .filter((feature) => selectedMotifKind.value === 'all' || feature.kind === selectedMotifKind.value)
  .slice(0, 48));

function initDefaultMolecules() {
  if (contextMolecules.value.length === 0) {
    for (let i = 0; i < 4; i++) {
      const c = new Chemical(`init_${i}`);
      c.generateRandom(Math.floor(4 + Math.random() * 4));
      contextMolecules.value.push(c);
    }
  }
}

function saveCurrentContext() {
  if (contextMolecules.value.length === 0) return;
  const name = `Context ${new Date().toLocaleString()}`;
  chemicalStore.saveContext(name, contextMolecules.value);
  uiStore.addToast({ type: 'success', title: 'Context saved for this session', message: `${contextMolecules.value.length} molecules are available until this app session ends.` });
}

function loadContext(contextId) {
  const loaded = chemicalStore.loadContext(contextId);
  if (loaded) {
    contextMolecules.value = loaded;
    showLoadContextModal.value = false;
    uiStore.addToast({ type: 'success', title: 'Session context loaded', message: `${loaded.length} molecules loaded into the designer.` });
    nextTick(() => {
      if (mainPreview.value) {
        mainPreview.value.updateScene();
        mainPreview.value.updatePhysics();
      }
    });
  }
}

function deleteContext(contextId) {
  chemicalStore.deleteContext(contextId);
  uiStore.addToast({ type: 'warning', title: 'Session context deleted', message: 'The session-only chemical context was removed.' });
}

function addRandomChemicals() {
  const count = Math.floor(Math.random() * 3) + 2; // 2-4 random chemicals
  for (let i = 0; i < count; i++) {
    const c = new Chemical(`rand_${Date.now()}_${i}`);
    c.generateRandom(Math.floor(3 + Math.random() * 6)); // 3-8 atoms
    contextMolecules.value.push(c);
  }
  nextTick(() => {
    if (mainPreview.value) {
      mainPreview.value.updateScene();
      mainPreview.value.updatePhysics();
    }
  });
  uiStore.addToast({ type: 'info', title: 'Random molecules', message: `${count} molecules added.` });
}

function cycleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
}

const sandboxFragments = computed(() => {
  return sandboxMolecules.value;
});

function addAtomByType(element) {
  const newNode = {
    atomId: Math.floor(Math.random() * 10000000),
    type: element.type,
    id: 0,
    x: (Math.random() - 0.5) * 5,
    y: (Math.random() - 0.5) * 5,
    z: (Math.random() - 0.5) * 5
  };
  
  // Create new single-atom chemical
  const newAtom = new Chemical(`atom_${Date.now()}`);
  newAtom.nodes = [newNode];
  newAtom.edges = [];
  newAtom.initTopology();
  
  // Try to react with all existing sandbox molecules
  let reacted = false;
  for (let i = 0; i < sandboxMolecules.value.length; i++) {
    const result = sandboxMolecules.value[i].reactWith(newAtom, { temperature: env.value.temperature });
    // Check if reaction actually happened (bonds formed or broken)
    if (result.bondsFormed > 0 || result.bondsBroken > 0) {
      // Replace reacted molecule with products
      sandboxMolecules.value.splice(i, 1, ...result.products);
      reacted = true;
      break;
    }
  }
  
  // If no reaction, add as new molecule
  if (!reacted) {
    sandboxMolecules.value.push(newAtom);
  }
  
  nextTick(() => {
    if (sandboxPreview.value) {
      sandboxPreview.value.updateScene();
      sandboxPreview.value.updatePhysics();
    }
  });
}

function injectSandboxToMain() {
  if (sandboxMolecules.value.length === 0) return;
  const count = sandboxMolecules.value.length;
  contextMolecules.value.push(...sandboxMolecules.value);
  clearSandbox();
  uiStore.addToast({ type: 'success', title: 'Molecules added', message: `${count} molecules moved to the active context.` });
}

function clearSandbox() {
  sandboxMolecules.value = [];
}

function removeSandboxMolecule(idx) {
  sandboxMolecules.value.splice(idx, 1);
  if (sandboxPreview.value) {
    sandboxPreview.value.updateScene();
  }
}

function reactSandbox() {
  if (sandboxMolecules.value.length < 2) return;
  
  const i = 0;
  const j = 1;
  const molA = sandboxMolecules.value[i];
  const molB = sandboxMolecules.value[j];
  
  const posMap = new Map();
  molA.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
  molB.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
  
  const result = molA.reactWith(molB, { temperature: env.value.temperature });
  
  if (result.bondsFormed > 0 || result.bondsBroken > 0) {
    const allProducts = [];
    result.products.forEach(p => {
      p.nodes.forEach(n => {
        const saved = posMap.get(n.atomId);
        if (saved) {
          n.x = saved.x;
          n.y = saved.y;
          n.z = saved.z;
        }
      });
      allProducts.push(...p.splitIntoFragments());
    });
    
    sandboxMolecules.value.splice(0, 2, ...allProducts);
    uiStore.addToast({ type: 'success', title: 'Reaction complete', message: `${allProducts.length} product fragments generated.` });
    nextTick(() => {
      if (sandboxPreview.value) {
        sandboxPreview.value.updateScene();
        sandboxPreview.value.updatePhysics();
      }
    });
  } else {
    uiStore.addToast({ type: 'info', title: 'No reaction', message: 'The selected molecules did not form new bonds.' });
  }
}

function saveMolecule(m) {
  flowerStore.addCustomChemical({
    ...m.serialize(),
    descriptor: m.getDescriptor().toString(16)
  });
  uiStore.addToast({ type: 'success', title: 'Molecule saved', message: m.generateRationalNotation(0) });
}

function reactRandomPair() {
  if (contextMolecules.value.length < 2) {
    uiStore.addToast({ type: 'info', title: 'Reaction needs molecules', message: 'Add at least two molecules first.' });
    return;
  }
  
  // Find all possible reaction pairs with their reactivity scores
  const possibleReactions = [];
  
  for (let i = 0; i < contextMolecules.value.length; i++) {
    for (let j = i + 1; j < contextMolecules.value.length; j++) {
      const molA = contextMolecules.value[i];
      const molB = contextMolecules.value[j];
      
      // Calculate reactivity score (simplified - based on free valence electrons)
      const propsA = molA.deriveMolecularProperties();
      const propsB = molB.deriveMolecularProperties();
      const reactivity = (propsA.reactivity || 0) + (propsB.reactivity || 0);
      
      possibleReactions.push({ i, j, reactivity, molA, molB });
    }
  }
  
  // Sort by reactivity (most reactive pairs first)
  possibleReactions.sort((a, b) => b.reactivity - a.reactivity);
  
  // React optimal pairs
  const reacted = new Set();
  const toAdd = [];
  const logs = [];
  
  for (const { i, j, molA, molB } of possibleReactions) {
    if (reacted.has(i) || reacted.has(j)) continue;
    
    const posMap = new Map();
    molA.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
    molB.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
    
    const res = molA.reactWith(molB, { temperature: env.value.temperature });
    if (res.thermodynamics) {
      const thermo = res.thermodynamics;
      
      logs.push({
        reaction: `${molA.generateRationalNotation(0)} + ${molB.generateRationalNotation(0)} ➔ ${res.products.map(p => p.generateRationalNotation(0)).join(' + ')}`,
        energy: thermo.isExothermic ? `Exothermic (ΔE: ${thermo.energyDelta.toFixed(1)})` : `Endothermic (ΔE: ${thermo.energyDelta.toFixed(1)})`,
        stability: `Stability ${thermo.stabilityDelta > 0 ? '↑' : '↓'}${Math.abs(thermo.stabilityDelta * 100).toFixed(0)}%`
      });
      
      reacted.add(i);
      reacted.add(j);
      
      res.products.forEach(p => {
        p.nodes.forEach(n => {
          const saved = posMap.get(n.atomId);
          if (saved) {
            n.x = saved.x;
            n.y = saved.y;
            n.z = saved.z;
          }
        });
        toAdd.push(...p.splitIntoFragments());
      });
    }
  }
  
  // Remove reacted molecules (from end to start)
  const toRemove = Array.from(reacted).sort((a, b) => b - a);
  toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
  
  // Add products
  contextMolecules.value.push(...toAdd);
  
  // Add logs
  logs.forEach(log => reactionLogs.value.unshift(log));
  uiStore.addToast({
    type: logs.length ? 'success' : 'info',
    title: logs.length ? 'Context reacted' : 'No viable reaction',
    message: logs.length ? `${logs.length} reactions applied.` : 'No reactive pair was found.'
  });
  
  if (mainPreview.value) {
    mainPreview.value.updatePhysics(0.1);
  }
}

function removeMolecule(idx) {
  contextMolecules.value.splice(idx, 1);
  uiStore.addToast({ type: 'warning', title: 'Molecule removed', message: 'Context molecule deleted.' });
}

function cleanContext() {
  contextMolecules.value = [];
  reactionLogs.value = [];
  showClearConfirm.value = false;
  uiStore.addToast({ type: 'warning', title: 'Context cleared', message: 'Designer molecules and logs were removed.' });
}

onMounted(async () => {
  await nextTick();
  initDefaultMolecules();
});

watch(activeTab, (t) => {
  if (t === 'Builder') {
    nextTick(() => {
      if (sandboxPreview.value) {
        sandboxPreview.value.updateScene();
      }
    });
  }
});
</script>

<style>
.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.2); }
</style>
