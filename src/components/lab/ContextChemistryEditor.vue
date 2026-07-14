<template>
  <section class="context-editor">
    <div class="editor-status">
      <Atom :size="13" aria-hidden="true" />
      <span>{{ contextMolecules.length }} context molecules</span>
    </div>

    <div class="builder-layout">
      <div class="molecule-panel">
        <div class="context-strip">
          <span>Context</span>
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
          <p v-if="!contextMolecules.length">No molecules.</p>
        </div>

        <div class="saved-strip">
          <span>Saved</span>
          <button
            v-for="saved in flowerStore.customChemicals"
            :key="saved.notation || saved.id"
            type="button"
            @click="pushSavedMoleculeToContext(saved)"
          >
            {{ saved.name || saved.notation || saved.id || 'molecule' }}
          </button>
          <p v-if="!flowerStore.customChemicals.length">No saved molecules.</p>
        </div>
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
          <button type="button" class="fc-control" :disabled="sandboxMolecules.length < 2" @click="reactSandbox">
            <Zap :size="13" aria-hidden="true" />
            React
          </button>
          <button type="button" class="fc-control fc-control-primary" :disabled="!sandboxMolecules.length" @click="pushSandboxToContext">
            <ArrowDownToLine :size="13" aria-hidden="true" />
            Add
          </button>
          <button type="button" class="fc-control fc-control-danger" :disabled="!sandboxMolecules.length" @click="sandboxMolecules = []">
            <X :size="13" aria-hidden="true" />
            Clear
          </button>
        </div>
        <div class="molecule-strip">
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
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { ArrowDownToLine, Atom, X, Zap } from 'lucide-vue-next';
import { Chemical } from '../../flower/chemical.js';
import { useFlowerStore } from '../../store/flowerStore';
import Chemical3DPreview from './Chemical3DPreview.vue';
import PeriodicTable from './PeriodicTable.vue';
import { ChemicalTag } from '../ui';

const emit = defineEmits(['context-updated']);
const flowerStore = useFlowerStore();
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
    message: `${pushed.length} molecule${pushed.length === 1 ? '' : 's'} added to the selected context.`,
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

function pushSavedMoleculeToContext(saved) {
  const molecule = Chemical.fromSerialized(saved);
  const nextSource = [...activeSource.value, ...sourceFromMolecules([molecule])];
  flowerStore.setEnvironmentContextSource(nextSource, 'editor');
  emit('context-updated', {
    title: 'Context edited',
    message: 'Saved molecule added to the selected context.',
  });
}
</script>

<style scoped>
.context-editor { @apply flex h-full min-h-0 flex-col gap-2 overflow-hidden; }
.editor-status { @apply flex h-8 shrink-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/90 px-2 font-mono text-[8px] uppercase text-dark-400 backdrop-blur-xl; }
.editor-status span { @apply min-w-0 truncate; }
.builder-layout { @apply grid min-h-0 flex-1 grid-rows-[4.75rem_minmax(5.5rem,0.8fr)_minmax(6.25rem,1.2fr)] gap-2 overflow-hidden; }
.molecule-panel { @apply grid min-h-0 grid-rows-2 gap-1.5 overflow-hidden rounded-lg border border-white/10 bg-black/35 p-1.5; }
.context-strip,
.saved-strip { @apply flex min-w-0 flex-wrap items-center gap-1 overflow-hidden; }
.context-strip > span,
.saved-strip > span { @apply shrink-0 rounded-md bg-black/60 px-1.5 py-1 font-mono text-[7px] uppercase text-dark-500; }
.context-strip button,
.saved-strip button { @apply flex h-6 max-w-28 shrink-0 items-center gap-1 truncate rounded-md border border-white/10 bg-white/5 px-1.5 font-mono text-[7px] text-dark-300; }
.context-strip p,
.saved-strip p { @apply shrink-0 font-mono text-[7px] text-dark-500; }
.sandbox-panel { @apply grid min-h-0 overflow-hidden grid-cols-[minmax(0,1fr)_4.75rem] grid-rows-[minmax(0,1fr)_1.75rem] gap-1.5 rounded-lg border border-white/10 bg-black/35 p-1.5; }
.sandbox-preview { @apply min-h-0 overflow-hidden rounded-md bg-black/50; }
.sandbox-actions { @apply flex flex-col gap-1; }
.sandbox-actions button { @apply flex h-9 items-center justify-center gap-1 px-1 text-[7px] disabled:opacity-35; }
.molecule-strip { @apply col-span-2 flex min-w-0 flex-wrap gap-1 overflow-hidden; }
.molecule-strip button { @apply h-6 max-w-28 shrink-0 truncate rounded-md border border-white/10 bg-white/5 px-2 font-mono text-[7px] text-dark-300; }
.compact-periodic { @apply h-full min-h-0 max-h-full overflow-hidden; }

@media (min-width: 640px) {
  .builder-layout { @apply grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] grid-rows-[4.75rem_minmax(0,1fr)]; }
  .molecule-panel { @apply col-span-2; }
  .compact-periodic { @apply h-full; }
}
</style>
