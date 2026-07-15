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
    <aside v-if="motifDisplayMode" class="motif-inspector fc-surface">
      <div class="motif-inspector-header">
        <div class="min-w-0">
          <b>Motif fingerprint</b>
          <small>Same source preview map as Lab context dropdown.</small>
        </div>
        <div class="flex gap-1">
          <button type="button" class="fc-control h-8 px-2" @click="refreshMotifSnapshot">Refresh</button>
          <button type="button" class="fc-icon-button !h-8 !w-8" aria-label="Close motif fingerprint display" @click="motifDisplayMode = false"><X :size="13" /></button>
        </div>
      </div>

      <div v-if="motifSnapshot" class="motif-inspector-body custom-scrollbar">
        <div class="motif-visual-row">
          <span class="motif-preview-map" role="img" aria-label="Chemical source preview from sparse graph motif fingerprint">
            <i
              v-for="cell in motifPreviewCells"
              :key="cell.key"
              class="motif-preview-cell"
              :class="`chemistry-${cell.color}`"
              :style="{ opacity: cell.opacity }"
            />
          </span>
          <div class="min-w-0">
            <b>{{ motifSnapshot.version }}</b>
            <small>{{ motifSnapshot.context.featureCount }} context features · {{ motifSnapshot.molecules.length }} molecules</small>
          </div>
        </div>

        <div class="motif-selected-preview">
          <Chemical3DPreview
            v-if="selectedMotifMolecule"
            :key="selectedMotifMolecule.id"
            :chemical="selectedMotifMolecule.chemical"
            :show-labels="1"
            :enable-physics="false"
            :enable-controls="false"
            :camera-distance="24"
          />
          <div v-else class="motif-context-selected">
            <span class="motif-preview-map large">
              <i
                v-for="cell in motifPreviewCells"
                :key="`large-${cell.key}`"
                class="motif-preview-cell"
                :class="`chemistry-${cell.color}`"
                :style="{ opacity: cell.opacity }"
              />
            </span>
          </div>
        </div>

        <div class="motif-scope-list">
          <button
            type="button"
            :class="{ active: selectedMotifScope === 'context' }"
            @click="selectMotifScope('context')"
          >
            <span>Context</span>
            <small>{{ motifSnapshot.context.featureCount }} features</small>
          </button>
          <button
            v-for="molecule in motifSnapshot.molecules"
            :key="molecule.id"
            type="button"
            :class="{ active: selectedMotifScope === molecule.id }"
            @click="selectMotifScope(molecule.id)"
          >
            <span>M{{ molecule.index + 1 }} · {{ molecule.atomCount }} atoms</span>
            <small>{{ molecule.notation }}</small>
          </button>
        </div>

        <div class="motif-family-list">
          <button type="button" :class="{ active: selectedMotifKind === 'all' }" @click="selectedMotifKind = 'all'">All</button>
          <button
            v-for="row in selectedMotifView.kindRows"
            :key="row.kind"
            type="button"
            :class="{ active: selectedMotifKind === row.kind }"
            @click="selectedMotifKind = row.kind"
          >
            {{ row.label }} <small>{{ row.count }}</small>
          </button>
        </div>

        <div class="motif-feature-list">
          <article v-for="feature in selectedMotifFeatures" :key="feature.key">
            <div>
              <span>{{ motifKindLabel(feature.kind) }}</span>
              <strong>{{ feature.weight.toFixed(5) }}</strong>
            </div>
            <p>{{ feature.description }}</p>
          </article>
        </div>
      </div>

      <div v-else class="motif-empty">
        <p>No motif snapshot yet.</p>
        <button type="button" class="fc-control fc-control-primary h-9 px-3" @click="refreshMotifSnapshot">Analyze current molecules</button>
      </div>
    </aside>
    <div class="absolute bottom-2 inset-x-2 pointer-events-auto fc-surface flex flex-col z-50 transition-[height] duration-300 overflow-hidden" :class="isFolded ? 'h-12' : 'h-[62%] max-h-[calc(100%_-_3.5rem)]'">
      <div class="flex items-center justify-between px-2 h-12 shrink-0 border-b border-glass-border bg-dark-950 cursor-pointer" @click="isFolded = !isFolded">
        <div class="fc-segmented flex-1" @click.stop>
          <button v-for="t in ['Builder', 'Registry', 'Logs']" :key="t" type="button" @click="activeTab = t" :class="{ active: activeTab === t }">{{ t }}</button>
        </div>
        <div class="ml-2 w-9 h-9 rounded-lg border border-glass-border bg-dark-800 flex-center text-dark-300 transition-transform duration-300" :class="{ 'rotate-180': isFolded }">
          <ChevronDown :size="16" />
        </div>
      </div>
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex flex-col animate-in fade-in duration-300">
        <div v-if="activeTab === 'Builder'" class="flex-1 flex flex-col overflow-hidden">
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
        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden">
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
        <div v-if="activeTab === 'Logs'" class="flex-1 flex flex-col overflow-hidden">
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
import {
  CHEMICAL_CONTEXT_PREVIEW_FAMILIES,
  chemicalContextPreviewCells,
} from "../flower/chemicalContextPreview.js";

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
      chemical: clone,
      ...summarizeMotifFingerprint(fingerprint),
    };
  });
  const contextFingerprint = buildChemicalMotifFingerprint(molecules.map((molecule) => ({
    chemical: molecule.chemical,
    amount: 1,
  })));
  motifSnapshot.value = {
    version: contextFingerprint.version,
    previewCells: chemicalContextPreviewCells(molecules.map((molecule) => ({
      molecule: molecule.chemical.serialize(),
      amount: 1,
    }))),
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

function selectMotifScope(scope) {
  selectedMotifScope.value = scope;
  selectedMotifKind.value = 'all';
}

function toggleMotifDisplay() {
  motifDisplayMode.value = !motifDisplayMode.value;
  if (motifDisplayMode.value) {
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

const selectedMotifMolecule = computed(() => {
  if (!motifSnapshot.value || selectedMotifScope.value === 'context') return null;
  return motifSnapshot.value.molecules.find((entry) => entry.id === selectedMotifScope.value) || null;
});

const motifPreviewCells = computed(() => (motifSnapshot.value?.previewCells || [])
  .map((cell, index) => {
    const value = Math.max(0, Math.min(1, Number(cell.value) || 0));
    return {
      key: index,
      color: cell.family || CHEMICAL_CONTEXT_PREVIEW_FAMILIES[index] || 'material',
      opacity: (0.06 + (value ** 0.55) * 0.94).toFixed(3),
    };
  }));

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
.motif-inspector {
  position: absolute;
  right: 0.5rem;
  top: 3.75rem;
  z-index: 55;
  display: flex;
  max-height: calc(100% - 8.5rem);
  width: min(22rem, calc(100vw - 1rem));
  flex-direction: column;
  overflow: hidden;
  pointer-events: auto;
}
.motif-inspector-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
  padding: 0.65rem;
}
.motif-inspector-header b,
.motif-visual-row b {
  display: block;
  color: rgba(255, 255, 255, 0.9);
  font-size: 0.72rem;
  line-height: 1.1;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.motif-inspector-header small,
.motif-visual-row small,
.motif-scope-list small {
  display: block;
  color: rgba(255, 255, 255, 0.45);
  font-size: 0.62rem;
  line-height: 1.2;
}
.motif-inspector-body {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.55rem;
  overflow: auto;
  padding: 0.65rem;
}
.motif-visual-row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}
.motif-preview-map {
  display: grid;
  height: 3.5rem;
  width: 3.5rem;
  flex-shrink: 0;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  grid-template-rows: repeat(8, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 0.375rem;
  background: #0d0d0d;
  padding: 0.25rem;
}
.motif-preview-map.large {
  height: 6.5rem;
  width: 6.5rem;
}
.motif-preview-cell {
  display: block;
  min-height: 0;
  min-width: 0;
  border-radius: 1px;
  background: currentColor;
}
.motif-selected-preview {
  position: relative;
  height: 9rem;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 0.75rem;
  background: rgba(0, 0, 0, 0.45);
}
.motif-context-selected {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
}
.motif-scope-list,
.motif-family-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.motif-scope-list button,
.motif-family-list button {
  max-width: 10rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 0.55rem;
  background: rgba(26, 26, 26, 0.86);
  padding: 0.4rem 0.5rem;
  text-align: left;
  color: rgba(255, 255, 255, 0.65);
}
.motif-family-list button {
  font-size: 0.65rem;
  line-height: 1.1;
}
.motif-family-list small {
  margin-left: 0.2rem;
  color: rgba(255, 255, 255, 0.35);
}
.motif-scope-list button.active,
.motif-family-list button.active {
  border-color: rgba(2, 254, 127, 0.65);
  background: rgba(2, 254, 127, 0.1);
  color: rgba(210, 255, 230, 0.95);
}
.motif-scope-list span {
  display: block;
  color: inherit;
  font-size: 0.67rem;
  line-height: 1.1;
}
.motif-scope-list small {
  max-width: 8.5rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.motif-feature-list {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.motif-feature-list article {
  border-left: 2px solid rgba(2, 254, 127, 0.35);
  background: rgba(0, 0, 0, 0.24);
  padding: 0.45rem 0.5rem;
}
.motif-feature-list article > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.motif-feature-list span {
  color: rgba(2, 254, 127, 0.8);
  font-size: 0.65rem;
}
.motif-feature-list strong {
  color: rgba(255, 255, 255, 0.8);
  font-family: monospace;
  font-size: 0.62rem;
}
.motif-feature-list p,
.motif-empty p {
  margin: 0.2rem 0 0;
  color: rgba(255, 255, 255, 0.64);
  font-size: 0.68rem;
  line-height: 1.35;
}
.motif-empty {
  padding: 0.75rem;
}
.chemistry-material { @apply text-chemistry-material; }
.chemistry-structure { @apply text-chemistry-structure; }
.chemistry-transport { @apply text-chemistry-transport; }
.chemistry-energy { @apply text-chemistry-energy; }
.chemistry-field { @apply text-chemistry-field; }
.chemistry-reaction { @apply text-chemistry-reaction; }
.chemistry-persistence { @apply text-chemistry-persistence; }
.chemistry-motif { @apply text-chemistry-motif; }
.chemistry-strain { @apply text-chemistry-strain; }
@media (max-width: 700px) {
  .motif-inspector {
    left: 0.5rem;
    right: 0.5rem;
    top: 6.5rem;
    width: auto;
    max-height: calc(100% - 11rem);
  }
}
</style>
