<template>
  <section class="context-editor">
    <div class="context-editor-tabs">
      <button type="button" :class="{ active: activeTab === 'builder' }" @click="activeTab = 'builder'">
        <Atom :size="13" aria-hidden="true" />
        Builder
      </button>
      <button type="button" :class="{ active: activeTab === 'registry' }" @click="activeTab = 'registry'">
        <FolderOpen :size="13" aria-hidden="true" />
        Registry
      </button>
      <button type="button" class="randomize-context" @click="emit('randomize-context')">
        <Shuffle :size="13" aria-hidden="true" />
        Random
      </button>
      <span>{{ contextMolecules.length }} context molecules</span>
    </div>

    <div v-if="activeTab === 'builder'" class="builder-layout">
      <div class="current-context-rail custom-scrollbar">
        <span>Current context</span>
        <button
          v-for="(entry, index) in contextMolecules"
          :key="`${entry.chemical.id || index}:builder:${index}`"
          type="button"
          title="Remove from current context"
          @click="removeContextMolecule(index)"
        >
          <ChemicalTag :chemical="entry.chemical" :amount="entry.amount" size="sm" />
          <X :size="11" aria-hidden="true" />
        </button>
        <p v-if="!contextMolecules.length">No active context molecules.</p>
      </div>

      <div class="sandbox-panel">
        <div class="sandbox-preview">
          <Chemical3DPreview
            :chemicals="sandboxMolecules"
            :show-labels="1"
            :camera-distance="38"
            :enable-controls="false"
          />
        </div>
        <div class="sandbox-actions">
          <button type="button" :disabled="sandboxMolecules.length < 2" @click="reactSandbox">
            <Zap :size="13" aria-hidden="true" />
            React
          </button>
          <button type="button" :disabled="!sandboxMolecules.length" @click="pushSandboxToContext">
            <ArrowDownToLine :size="13" aria-hidden="true" />
            Push
          </button>
          <button type="button" :disabled="!sandboxMolecules.length" @click="sandboxMolecules = []">
            <X :size="13" aria-hidden="true" />
            Clear
          </button>
        </div>
        <div class="molecule-strip custom-scrollbar">
          <button
            v-for="(molecule, index) in sandboxMolecules"
            :key="molecule.id || index"
            type="button"
            @click="sandboxMolecules.splice(index, 1)"
          >
            {{ moleculeLabel(molecule) }}
          </button>
        </div>
      </div>

      <PeriodicTable compact class="compact-periodic" @select-element="addAtomByType" />
    </div>

    <div v-else class="registry-layout custom-scrollbar">
      <div class="registry-section">
        <span>Current context</span>
        <button
          v-for="(entry, index) in contextMolecules"
          :key="`${entry.chemical.id || index}:${index}`"
          type="button"
          class="registry-item"
          @click="removeContextMolecule(index)"
        >
          <ChemicalTag :chemical="entry.chemical" :amount="entry.amount" size="sm" />
          <X :size="12" aria-hidden="true" />
        </button>
        <p v-if="!contextMolecules.length">No active context molecules.</p>
      </div>

      <div class="registry-section">
        <span>Saved contexts</span>
        <button
          v-for="context in chemicalStore.allContexts"
          :key="context.id"
          type="button"
          class="saved-context"
          @click="loadSavedContext(context.id)"
        >
          <strong>{{ context.name }}</strong>
          <small>{{ context.stats?.mols || context.molecules?.length || 0 }} molecules</small>
        </button>
        <p v-if="!chemicalStore.allContexts.length">No saved contexts.</p>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { ArrowDownToLine, Atom, FolderOpen, Shuffle, X, Zap } from 'lucide-vue-next';
import { Chemical } from '../../flower/chemical.js';
import { useFlowerStore } from '../../store/flowerStore';
import { useChemicalStore } from '../../store/chemicalStore';
import { useUiStore } from '../../store/uiStore';
import Chemical3DPreview from './Chemical3DPreview.vue';
import PeriodicTable from './PeriodicTable.vue';
import { ChemicalTag } from '../ui';

const emit = defineEmits(['context-updated', 'randomize-context']);
const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();
const uiStore = useUiStore();
const activeTab = ref('builder');
const sandboxMolecules = ref([]);

const activeSource = computed(() => (
  flowerStore.environmentContextSource
  || flowerStore.getSimulationSettings().contextSource
  || []
));

const contextMolecules = computed(() => activeSource.value
  .map((item) => {
    try {
      return { chemical: Chemical.fromSerialized(item.molecule), amount: item.amount };
    } catch {
      return null;
    }
  })
  .filter(Boolean));

const sourceFromMolecules = (molecules, amount = flowerStore.defaultContextAmount) => molecules.map((molecule) => ({
  molecule: molecule.serialize(),
  amount,
}));

const moleculeLabel = (molecule) => molecule.generateRationalNotation?.(0) || molecule.id || 'molecule';

function addAtomByType(element) {
  const atom = new Chemical(`atom_${Date.now()}`);
  atom.nodes = [{
    atomId: Math.floor(Math.random() * 10_000_000),
    type: element.type,
    id: 0,
    x: (Math.random() - 0.5) * 5,
    y: (Math.random() - 0.5) * 5,
    z: (Math.random() - 0.5) * 5,
  }];
  atom.edges = [];
  atom.initTopology();

  for (let index = 0; index < sandboxMolecules.value.length; index += 1) {
    const result = sandboxMolecules.value[index].reactWith(atom, { temperature: 298 });
    if (result.bondsFormed > 0 || result.bondsBroken > 0) {
      sandboxMolecules.value.splice(index, 1, ...result.products);
      return;
    }
  }

  sandboxMolecules.value.push(atom);
}

function reactSandbox() {
  if (sandboxMolecules.value.length < 2) return;
  const [first, second] = sandboxMolecules.value;
  const result = first.reactWith(second, { temperature: 298 });
  if (result.bondsFormed <= 0 && result.bondsBroken <= 0) return;
  sandboxMolecules.value.splice(0, 2, ...result.products);
}

function pushSandboxToContext() {
  if (!sandboxMolecules.value.length) return;
  const pushed = sourceFromMolecules(sandboxMolecules.value);
  const nextSource = [...activeSource.value, ...pushed];
  flowerStore.setEnvironmentContextSource(nextSource, 'editor');
  sandboxMolecules.value = [];
  emit('context-updated', {
    title: 'Context edited',
    message: `${pushed.length} molecule${pushed.length === 1 ? '' : 's'} pushed to the selected context.`,
  });
}

function removeContextMolecule(index) {
  const nextSource = activeSource.value.filter((_, itemIndex) => itemIndex !== index);
  flowerStore.setEnvironmentContextSource(nextSource, 'editor');
  emit('context-updated', {
    title: 'Context edited',
    message: 'Selected context molecule removed.',
  });
}

function loadSavedContext(contextId) {
  const molecules = chemicalStore.loadContext(contextId);
  if (!molecules?.length) {
    uiStore.addToast({ type: 'warning', title: 'Context unavailable', message: 'Saved context could not be loaded.' });
    return;
  }
  const amount = flowerStore.defaultContextAmount * flowerStore.contextMultiplier;
  flowerStore.setEnvironmentContextSource(sourceFromMolecules(molecules, amount), 'saved');
  emit('context-updated', {
    title: 'Context loaded',
    message: `${molecules.length} saved molecule${molecules.length === 1 ? '' : 's'} loaded into context.`,
  });
}
</script>

<style scoped>
.context-editor { @apply flex h-full min-h-0 flex-col gap-3 overflow-hidden; }
.context-editor-tabs { @apply flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-black/35 p-1; }
.context-editor-tabs button { @apply flex h-8 items-center gap-1 rounded-md px-2 font-mono text-[8px] uppercase text-dark-300 transition-colors; }
.context-editor-tabs button.active { @apply bg-primary-500/20 text-primary-200; }
.context-editor-tabs .randomize-context { @apply border border-cyan-500/25 bg-cyan-500/10 text-cyan-200; }
.context-editor-tabs span { @apply ml-auto truncate px-2 font-mono text-[8px] text-dark-500; }
.builder-layout { @apply grid min-h-0 flex-1 grid-rows-[4.75rem_12rem_minmax(0,1fr)] gap-3; }
.current-context-rail { @apply flex min-w-0 items-center gap-1.5 overflow-x-auto rounded-lg border border-white/10 bg-black/35 p-2; }
.current-context-rail > span { @apply sticky left-0 z-10 shrink-0 rounded-md bg-black/70 px-2 py-1 font-mono text-[8px] uppercase text-dark-500; }
.current-context-rail button { @apply flex h-11 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 transition-colors hover:border-cyan-500/30 hover:bg-cyan-500/10; }
.current-context-rail p { @apply shrink-0 px-2 font-mono text-[8px] text-dark-500; }
.sandbox-panel { @apply grid min-h-0 grid-cols-[minmax(0,1fr)_4.5rem] grid-rows-[minmax(0,1fr)_2rem] gap-2 rounded-lg border border-white/10 bg-black/35 p-2; }
.sandbox-preview { @apply min-h-0 overflow-hidden rounded-md bg-black/50; }
.sandbox-actions { @apply flex flex-col gap-1; }
.sandbox-actions button { @apply flex h-8 items-center justify-center gap-1 rounded-md border border-white/10 bg-white/5 font-mono text-[7px] uppercase text-dark-200 disabled:opacity-35; }
.molecule-strip { @apply col-span-2 flex min-w-0 gap-1 overflow-x-auto; }
.molecule-strip button { @apply h-7 max-w-32 shrink-0 truncate rounded-md border border-white/10 bg-white/5 px-2 font-mono text-[7px] text-dark-300; }
.compact-periodic { @apply min-h-0; }
.registry-layout { @apply min-h-0 flex-1 space-y-3 overflow-y-auto pr-1; }
.registry-section { @apply flex flex-col gap-2 rounded-lg border border-white/10 bg-black/35 p-2; }
.registry-section > span { @apply font-mono text-[8px] uppercase text-dark-500; }
.registry-section p { @apply py-3 text-center font-mono text-[8px] text-dark-500; }
.registry-item { @apply flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 p-1.5 text-left; }
.saved-context { @apply flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left transition-colors hover:border-primary-500/35 hover:bg-primary-500/10; }
.saved-context strong { @apply min-w-0 truncate font-mono text-[9px] font-normal text-white; }
.saved-context small { @apply shrink-0 font-mono text-[8px] text-dark-500; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; height: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 999px; }
</style>
