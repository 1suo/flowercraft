<template>
  <aside
    class="pointer-events-auto fixed z-30 hg-tablet flex flex-col transition-all duration-200
           left-2 right-2 bottom-2 md:left-auto md:right-4 md:top-16 md:bottom-4 md:w-[364px]"
    :class="mobileExpanded ? 'max-h-[72dvh] md:max-h-none' : 'max-h-[146px] md:max-h-none'"
  >
    <!-- Top Specimen Header (always visible, tap on mobile to expand/collapse) -->
    <div
      class="flex items-center justify-between gap-2 border-b border-cyan-400/20 px-3 py-2 cursor-pointer md:cursor-default"
      @click="toggleMobileSheet"
    >
      <div class="flex items-center gap-2.5 min-w-0">
        <div
          class="flex h-7 w-8 shrink-0 items-center justify-center border text-xs font-bold tabular-nums"
          :style="{
            borderColor: primaryAccentCss,
            color: primaryAccentCss,
            backgroundColor: 'rgba(12, 24, 38, 0.9)',
          }"
        >
          {{ String(store.selectedPlotIndex + 1).padStart(2, '0') }}
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="truncate text-[11px] font-bold uppercase tracking-wider text-white">
              {{ telemetry ? telemetry.name : 'Open Terrace Basin' }}
            </span>
            <span
              v-if="store.selectedSlot?.pinned"
              class="text-[10px] text-amber-300"
              title="Royal Keeper — protected from natural turnover"
            >
              ♛
            </span>
          </div>
          <div class="text-[9px] uppercase tracking-wider text-cyan-300/80 truncate">
            {{ store.selectedPlotMeta.code }} · {{ store.selectedPlotMeta.tierName }}
            <template v-if="telemetry"> · G{{ telemetry.generation }} · {{ telemetry.formLabel }}</template>
          </div>
        </div>
      </div>

      <button
        type="button"
        class="md:hidden hg-btn !px-2 !py-0.5 text-[9px]"
        @click.stop="mobileExpanded = !mobileExpanded"
      >
        {{ mobileExpanded ? '▼' : '▲ HUD' }}
      </button>
    </div>

    <!-- Navigation Sub-Tabs -->
    <nav class="grid grid-cols-4 border-b border-cyan-400/20 bg-[#071019]/80 text-[9px] font-bold uppercase tracking-wider">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="py-1.5 text-center transition-colors border-b-2"
        :class="uiStore.hudTab === tab.id
          ? 'border-cyan-300 text-cyan-200 bg-cyan-400/10'
          : 'border-transparent text-slate-400 hover:text-slate-200'"
        @click="selectTab(tab.id)"
      >
        {{ tab.label }}
      </button>
    </nav>

    <!-- Scrollable Body -->
    <div class="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
      <!-- ==================== TAB 1: INSPECT ==================== -->
      <template v-if="uiStore.hudTab === 'inspect'">
        <!-- Hero Rotating Pixel Specimen Viewport -->
        <div class="relative h-[96px] w-full">
          <SpecimenMiniPreview
            class="h-full w-full"
            :flower="store.selectedSlot?.flower || null"
            :revision="store.simRevision"
            :pixel-width="172"
            :pixel-height="92"
          />
          <div
            v-if="telemetry"
            class="pointer-events-none absolute top-1.5 left-2 flex gap-2 text-[8px] uppercase text-cyan-200/80 tabular-nums"
          >
            <span>AGE {{ telemetry.age }}</span>
            <span>CELLS {{ telemetry.cellCount }}</span>
            <span>FACES {{ telemetry.faceCount }}</span>
          </div>
          <div
            v-if="telemetry && telemetry.span.cascade > 0.1"
            class="pointer-events-none absolute bottom-1.5 right-2 bg-cyan-950/80 border border-cyan-400/30 px-1.5 py-0.5 text-[8px] text-cyan-200"
          >
            DRAPE {{ telemetry.span.cascade }}m
          </div>
        </div>

        <!-- Middle Row: Cyan Ecosystem Waveform Sparkline + Segmented Fitness Ring Gauge -->
        <div class="grid grid-cols-12 gap-2">
          <!-- Cyan Area/Line Ecosystem Sparkline -->
          <div class="col-span-7 hg-subcard p-2 flex flex-col justify-between">
            <div class="flex items-center justify-between text-[8px] uppercase tracking-wider text-slate-400">
              <span>TERRACE FITNESS FLOW</span>
              <span class="text-cyan-300 tabular-nums">DIV {{ Math.round(store.ecosystemStats.diversity * 100) }}%</span>
            </div>
            <svg viewBox="0 0 140 42" class="mt-1 h-11 w-full overflow-visible">
              <polygon
                v-if="sparklineAreaPoints"
                :points="sparklineAreaPoints"
                fill="rgba(75, 227, 255, 0.16)"
              />
              <polyline
                v-if="sparklinePoints"
                :points="sparklinePoints"
                fill="none"
                stroke="#4be3ff"
                stroke-width="1.6"
              />
            </svg>
          </div>

          <!-- Color-Matched Segmented Ring Gauge -->
          <div class="col-span-5 hg-subcard p-2 flex flex-col items-center justify-center">
            <div class="relative h-14 w-14 flex items-center justify-center">
              <svg viewBox="0 0 44 44" class="h-full w-full -rotate-90">
                <circle
                  cx="22"
                  cy="22"
                  r="17"
                  fill="none"
                  stroke="rgba(75, 227, 255, 0.12)"
                  stroke-width="4.2"
                  stroke-dasharray="4 2"
                />
                <circle
                  cx="22"
                  cy="22"
                  r="17"
                  fill="none"
                  :stroke="primaryAccentCss"
                  stroke-width="4.2"
                  stroke-linecap="butt"
                  :stroke-dasharray="`${fitnessArcLength} 120`"
                />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
                <span class="text-[11px] font-bold text-white">
                  {{ telemetry ? Math.round(telemetry.fitness.score * 100) : 0 }}
                </span>
                <span class="text-[7px] uppercase text-slate-400">FIT</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Lower Row: Chromophore Equalizer Chart + 4 Horizontal Vital Bars -->
        <div v-if="telemetry" class="grid grid-cols-12 gap-2">
          <!-- Equalizer Chromophore Bars -->
          <div class="col-span-6 hg-subcard p-2 flex flex-col justify-between">
            <div class="text-[8px] uppercase tracking-wider text-slate-400">
              MOLECULAR SPECTRUM
            </div>
            <div class="mt-1.5 flex h-14 items-end gap-1.5 pt-1">
              <div
                v-for="mol in telemetry.spectrum"
                :key="mol.id"
                class="flex-1 flex flex-col items-center gap-0.5 h-full justify-end"
                :title="`${mol.name} (${mol.formula}): ${mol.amount}M`"
              >
                <div
                  class="w-full transition-all duration-200"
                  :style="{
                    height: `${Math.max(14, Math.min(100, Math.round(mol.amount * 36)))}%`,
                    backgroundColor: rgbToCss(mol.rgb),
                    boxShadow: mol.luminescence > 0.2 ? `0 0 6px ${rgbToCss(mol.rgb)}` : 'none',
                  }"
                />
                <span class="text-[6.5px] text-slate-400 truncate max-w-full">{{ mol.formula.slice(0, 3) }}</span>
              </div>
            </div>
          </div>

          <!-- 4 Horizontal Vital Bars -->
          <div class="col-span-6 hg-subcard p-2 flex flex-col justify-between space-y-1.5">
            <div
              v-for="bar in vitalBars"
              :key="bar.label"
              class="space-y-0.5"
            >
              <div class="flex justify-between text-[7.5px] uppercase tracking-wider">
                <span class="text-slate-400">{{ bar.label }}</span>
                <span class="text-slate-200 tabular-nums">{{ Math.round(bar.value * 100) }}%</span>
              </div>
              <div class="h-1.5 w-full bg-slate-900">
                <div
                  class="h-full transition-all duration-200"
                  :style="{ width: `${Math.round(bar.value * 100)}%`, backgroundColor: bar.color }"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Royal Gardener Actions -->
        <div v-if="telemetry" class="grid grid-cols-5 gap-1">
          <button type="button" class="hg-btn hg-btn-cyan !px-1" title="Grow +6 ticks" @click="store.growSelectedSpecimenBurst(6)">
            +GROW
          </button>
          <button
            type="button"
            class="hg-btn !px-1"
            :class="store.selectedSlot?.pinned ? 'hg-btn-amber' : ''"
            title="Protect Royal Keeper from natural turnover"
            @click="store.togglePinSelectedPlot()"
          >
            ♛ KEEP
          </button>
          <button
            type="button"
            class="hg-btn !px-1"
            :class="store.secondaryParentPlotIndex === store.selectedPlotIndex ? 'hg-btn-magenta' : ''"
            title="Select as Pollen Co-Parent for 2-parent crossbreeding"
            @click="store.setSecondaryParent(store.selectedPlotIndex)"
          >
            × MATE
          </button>
          <button type="button" class="hg-btn !px-1" title="Save to Royal Archive" @click="store.saveSelectedToArchive()">
            ❖ SAVE
          </button>
          <button type="button" class="hg-btn !px-1 hover:!border-red-400/70" title="Compost plant into basin nutrients" @click="store.pruneSelectedPlot()">
            ✂ CULL
          </button>
        </div>
        <div v-else class="hg-subcard p-2.5 text-center space-y-2">
          <div class="text-[10px] text-slate-300">
            Soil enrichment: <span class="text-emerald-300 font-bold">{{ Math.round((store.selectedSlot?.soilEnrichment || 0) * 100) }}%</span>
          </div>
          <div class="flex justify-center gap-2">
            <button type="button" class="hg-btn hg-btn-cyan" @click="openBreedFromEmpty">
              Breed Offspring
            </button>
            <button type="button" class="hg-btn" @click="uiStore.hudTab = 'archive'">
              Plant From Archive
            </button>
          </div>
        </div>

        <!-- Bottom 3-Tier Babylon Terrace Selector Matrix -->
        <div class="hg-subcard p-2 space-y-1.5">
          <div class="flex items-center justify-between text-[8px] uppercase tracking-wider text-slate-400">
            <span>ZIGGURAT TERRACE BASINS</span>
            <button type="button" class="text-cyan-300 hover:underline" @click="store.toggleNaturalSelection()">
              NATURAL: {{ store.naturalSelectionEnabled ? 'ON' : 'OFF' }}
            </button>
          </div>
          <div v-for="tierId in [3, 2, 1]" :key="tierId" class="flex items-center gap-1">
            <span class="w-5 text-[8px] font-bold text-slate-400">T{{ tierId }}</span>
            <div class="flex-1 grid gap-1" :style="{ gridTemplateColumns: `repeat(${plotsByTier(tierId).length}, minmax(0, 1fr))` }">
              <button
                v-for="slot in plotsByTier(tierId)"
                :key="slot.plotIndex"
                type="button"
                class="relative h-6 border flex items-center justify-center transition-all"
                :class="basinButtonClass(slot)"
                :title="`${slot.code}: ${slot.summary ? slot.summary.name : 'Empty Basin'}`"
                @click="store.selectPlot(slot.plotIndex)"
              >
                <span
                  v-if="slot.occupied"
                  class="h-2.5 w-2.5"
                  :style="{ backgroundColor: slotDotColor(slot) }"
                />
                <span v-else class="text-[8px] text-slate-600">·</span>
                <span v-if="slot.pinned" class="absolute -top-1 -right-0.5 text-[7px] text-amber-300">♛</span>
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- ==================== TAB 2: BREED (ARTIFICIAL SELECTION) ==================== -->
      <template v-else-if="uiStore.hudTab === 'breed'">
        <div class="hg-subcard p-2.5 space-y-2">
          <div class="flex items-center justify-between text-[9px]">
            <span class="uppercase text-slate-400">PRIMARY PARENT</span>
            <span class="font-bold text-cyan-200 truncate max-w-[190px]">
              {{ telemetry ? `${telemetry.name} (${store.selectedPlotMeta.code})` : 'Auto-pick fittest' }}
            </span>
          </div>
          <div class="flex items-center justify-between text-[9px]">
            <span class="uppercase text-slate-400">POLLEN CO-PARENT</span>
            <div v-if="mateSummary" class="flex items-center gap-1.5">
              <span class="font-bold text-pink-300 truncate max-w-[155px]">{{ mateSummary }}</span>
              <button type="button" class="text-slate-400 hover:text-white" @click="store.setSecondaryParent(null)">×</button>
            </div>
            <span v-else class="text-slate-500">Self / Click × MATE in Inspect</span>
          </div>

          <!-- Mutation Stride -->
          <div class="grid grid-cols-3 gap-1 pt-1">
            <button
              v-for="s in ['refine', 'explore', 'wild']"
              :key="s"
              type="button"
              class="hg-btn !py-1"
              :class="store.breeding.stride === s ? 'hg-btn-cyan' : ''"
              @click="store.breeding.stride = s"
            >
              {{ s }}
            </button>
          </div>

          <!-- Trait Locks -->
          <div class="grid grid-cols-3 gap-1">
            <button
              type="button"
              class="hg-btn !py-1 !text-[8.5px]"
              :class="store.breeding.lockShape ? 'hg-btn-amber' : ''"
              @click="store.breeding.lockShape = !store.breeding.lockShape"
            >
              Lock Form
            </button>
            <button
              type="button"
              class="hg-btn !py-1 !text-[8.5px]"
              :class="store.breeding.lockColor ? 'hg-btn-amber' : ''"
              @click="store.breeding.lockColor = !store.breeding.lockColor"
            >
              Lock Color
            </button>
            <button
              type="button"
              class="hg-btn !py-1 !text-[8.5px]"
              :class="store.breeding.mutateChemistry ? 'hg-btn-magenta' : ''"
              @click="store.breeding.mutateChemistry = !store.breeding.mutateChemistry"
            >
              Drift Chem
            </button>
          </div>

          <button
            type="button"
            class="hg-btn hg-btn-cyan w-full !py-2 !text-[10px]"
            @click="store.generateBreedingBatch()"
          >
            ✦ Synthesize 4 Diverse Offspring
          </button>
        </div>

        <!-- 2x2 Screened Offspring Candidates -->
        <div v-if="store.breedingCandidates.length" class="grid grid-cols-2 gap-2">
          <div
            v-for="cand in store.breedingCandidates"
            :key="cand.id"
            class="hg-subcard p-1.5 flex flex-col justify-between space-y-1.5"
            :class="store.plantingCandidateSlot === cand.slot ? '!border-emerald-400' : ''"
          >
            <div class="relative h-20 w-full">
              <SpecimenMiniPreview
                class="h-full w-full"
                :flower="cand.flower"
                :pixel-width="112"
                :pixel-height="74"
              />
              <span class="absolute top-1 right-1 bg-slate-950/85 px-1 text-[7.5px] text-cyan-300 tabular-nums">
                NOV {{ cand.noveltyPercent }}%
              </span>
            </div>

            <div>
              <div class="truncate text-[9.5px] font-bold text-white">{{ cand.name }}</div>
              <div class="mt-0.5 flex flex-wrap gap-1">
                <span
                  v-for="badge in cand.traitBadges"
                  :key="badge"
                  class="bg-cyan-950/80 border border-cyan-400/25 px-1 py-0.5 text-[7px] uppercase text-cyan-200"
                >
                  {{ badge }}
                </span>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-1">
              <button
                type="button"
                class="hg-btn hg-btn-cyan !px-1 !py-1 !text-[8.5px]"
                title="Plant into selected or nearest empty basin"
                @click="store.plantCandidateInPlot(cand)"
              >
                Plant
              </button>
              <button
                type="button"
                class="hg-btn !px-1 !py-1 !text-[8.5px]"
                :class="store.plantingCandidateSlot === cand.slot ? 'hg-btn-amber' : ''"
                title="Click any 3D terrace basin on the Ziggurat to place"
                @click="togglePickBasin(cand.slot)"
              >
                {{ store.plantingCandidateSlot === cand.slot ? 'Pick...' : 'Target' }}
              </button>
            </div>
          </div>
        </div>
        <div v-else class="hg-subcard p-4 text-center text-[9.5px] text-slate-400">
          Synthesize a batch to screen 8 mutated/crossbred genotypes down to 4 mature, phenotypically distinct royal heirs.
        </div>
      </template>

      <!-- ==================== TAB 3: AQUEDUCT CHEMISTRY ==================== -->
      <template v-else-if="uiStore.hudTab === 'aqueduct'">
        <div class="hg-subcard p-2.5 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[9px] uppercase text-slate-400">SUMMIT INFUSION PRESETS</span>
            <span class="text-[9px] text-cyan-300 tabular-nums">
              FLOW {{ Math.round(store.aqueductSummary.infusionRate * 100) }}%
            </span>
          </div>

          <div class="grid grid-cols-2 gap-1.5">
            <button
              v-for="preset in presets"
              :key="preset.key"
              type="button"
              class="hg-btn !justify-start !text-left !py-1.5 !px-2"
              :class="store.aqueductSummary.title === preset.title ? 'hg-btn-cyan' : ''"
              @click="store.selectAqueductPreset(preset.key)"
            >
              <span class="truncate text-[9px]">{{ preset.title }}</span>
            </button>
          </div>

          <div class="grid grid-cols-2 gap-1.5 pt-0.5">
            <button
              type="button"
              class="hg-btn hg-btn-amber !py-1.5"
              @click="store.brewProceduralAqueduct()"
            >
              ⚗ Brew New Source
            </button>
            <button
              type="button"
              class="hg-btn hg-btn-magenta !py-1.5"
              @click="store.driftAqueductChemistry()"
            >
              ∿ Mineral Drift
            </button>
          </div>

          <div class="pt-1">
            <input
              type="range"
              min="0.08"
              max="0.75"
              step="0.02"
              :value="store.aqueductSummary.infusionRate"
              class="w-full accent-cyan-400 cursor-pointer"
              @input="onRateInput"
            />
          </div>
        </div>

        <!-- Live Molecular Graphs in the Summit Aqueduct -->
        <div class="space-y-1.5">
          <div class="text-[8.5px] uppercase tracking-wider text-slate-400">
            ACTIVE MOLECULAR GRAPHS ({{ store.ecosystemRef.aqueductContext.molecules.length }} SPECIES)
          </div>
          <MoleculeGraphCard
            v-for="entry in store.ecosystemRef.aqueductContext.molecules"
            :key="entry.chemical.getStructuralKey()"
            :chemical="entry.chemical"
            :amount="entry.amount"
          />
        </div>
      </template>

      <!-- ==================== TAB 4: ARCHIVE, SEED CODES & TON DNA ==================== -->
      <template v-else-if="uiStore.hudTab === 'archive'">
        <!-- Portable Seed Share Code -->
        <div class="hg-subcard p-2.5 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[9px] uppercase text-slate-400">DNA + CHEMISTRY SEED CODE</span>
            <button
              type="button"
              class="hg-btn hg-btn-cyan !py-0.5 !px-2 !text-[8.5px]"
              :disabled="!telemetry"
              @click="copySelectedSeedCode"
            >
              Copy Active Seed
            </button>
          </div>
          <div class="flex gap-1">
            <input
              v-model="seedInput"
              type="text"
              placeholder="Paste BABYLON1:... seed code"
              class="min-w-0 flex-1 bg-[#050b12] border border-cyan-400/25 px-2 py-1 text-[9.5px] text-white placeholder-slate-600 focus:outline-none focus:border-cyan-300"
            />
            <button
              type="button"
              class="hg-btn !py-1"
              :disabled="!seedInput.trim()"
              @click="handleImportSeed"
            >
              Plant
            </button>
          </div>
        </div>

        <!-- Saved Royal Lineages -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[8.5px] uppercase tracking-wider text-slate-400">
            <span>ROYAL ARCHIVE ({{ store.royalArchive.length }})</span>
            <button type="button" class="text-amber-300 hover:underline" @click="store.resetHangingGardens()">
              Reseed Sanctuary
            </button>
          </div>

          <div
            v-for="item in store.royalArchive.slice(0, 16)"
            :key="item.nodeId"
            class="hg-subcard p-2 flex items-center justify-between gap-2"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-[10px] font-bold text-white">{{ item.name }}</span>
                <span class="text-[8.5px] text-cyan-300">G{{ item.generation }}</span>
                <span
                  v-if="item.tonDnaId !== null && item.tonDnaId !== undefined"
                  class="bg-purple-950 border border-purple-400/40 px-1 text-[7.5px] text-purple-200"
                >
                  TON #{{ item.tonDnaId }}
                </span>
              </div>
              <div class="text-[8px] text-slate-400 truncate">
                {{ item.context?.title || 'Aqueduct Flora' }} · {{ item.genotypeHex.slice(0, 16) }}…
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="hg-btn hg-btn-cyan !px-1.5 !py-0.5 !text-[8px]"
                title="Plant into selected terrace basin"
                @click="store.plantArchiveEntry(item.nodeId)"
              >
                Plant
              </button>
              <button
                type="button"
                class="hg-btn !px-1.5 !py-0.5 !text-[8px]"
                title="Copy portable BABYLON1 seed code"
                @click="copyArchiveItemSeed(item)"
              >
                Seed
              </button>
              <button
                v-if="item.tonDnaId === null || item.tonDnaId === undefined"
                type="button"
                class="hg-btn !px-1.5 !py-0.5 !text-[8px] !border-purple-400/45 !text-purple-200"
                :disabled="store.mintBusyNodeId === item.nodeId"
                title="Inscribe DNA & Aqueduct Chemistry onto TON DNA Store v5"
                @click="emitMint(item.nodeId)"
              >
                {{ store.mintBusyNodeId === item.nodeId ? '...' : 'TON' }}
              </button>
              <button
                type="button"
                class="hg-btn !px-1.5 !py-0.5 !text-[8px] text-slate-400 hover:text-red-300"
                @click="store.deleteArchiveEntry(item.nodeId)"
              >
                ×
              </button>
            </div>
          </div>
        </div>

        <!-- Recent Ecological Chronicle -->
        <div v-if="store.recentEvents.length" class="hg-subcard p-2 space-y-1">
          <div class="text-[8px] uppercase tracking-wider text-slate-400">SANCTUARY CHRONICLE</div>
          <div
            v-for="(ev, idx) in store.recentEvents.slice(0, 5)"
            :key="idx"
            class="text-[8.5px] text-slate-300 leading-tight"
          >
            <span class="text-cyan-400 tabular-nums">[S{{ ev.season }}]</span> {{ ev.message }}
          </div>
        </div>
      </template>
    </div>
  </aside>
</template>

<script setup>
import { computed, ref } from 'vue';
import { BABYLON_AQUEDUCT_PRESETS } from '../../flower/contextChemistry.js';
import { TERRACE_PLOTS } from '../../flower/terraceEcology.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { useTonConnectUI } from '../../tonconnect';
import MoleculeGraphCard from './MoleculeGraphCard.vue';
import SpecimenMiniPreview from './SpecimenMiniPreview.vue';

const emit = defineEmits(['mint-lineage']);

const store = useStore();
const uiStore = useUiStore();
const [tonConnectUI] = useTonConnectUI();

function emitMint(nodeId) {
  emit('mint-lineage', { nodeId, tonConnectUI });
}

const presets = BABYLON_AQUEDUCT_PRESETS;
const mobileExpanded = ref(false);
const seedInput = ref('');

const tabs = [
  { id: 'inspect', label: 'Inspect' },
  { id: 'breed', label: 'Breed' },
  { id: 'aqueduct', label: 'Aqueduct' },
  { id: 'archive', label: 'Archive' },
];

const telemetry = computed(() => store.selectedTelemetry);

function rgbToCss(rgb = [0.3, 0.88, 1.0]) {
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

const primaryAccentCss = computed(() => {
  const top = telemetry.value?.spectrum?.[0];
  if (top && top.chromophore > 0.12) return rgbToCss(top.rgb);
  return '#4be3ff';
});

const fitnessArcLength = computed(() => {
  const score = telemetry.value?.fitness?.score || 0;
  const circumference = 2 * Math.PI * 17; // ~106.8
  return Number((score * circumference).toFixed(1));
});

const vitalBars = computed(() => {
  const f = telemetry.value?.fitness;
  if (!f) return [];
  return [
    { label: 'SOLAR', value: f.solarCapture, color: '#ffb833' },
    { label: 'HYDRO', value: f.hydraulicBalance, color: '#4be3ff' },
    { label: 'TURGOR', value: f.structuralIntegrity, color: '#2dff9e' },
    { label: 'BLOOM', value: Math.max(f.reproductiveBloom, telemetry.value?.expressionRatio || 0), color: '#ff4d8d' },
  ];
});

const sparklinePoints = computed(() => {
  const hist = store.ecosystemHistory;
  if (!hist.length) return '0,30 140,30';
  if (hist.length === 1) {
    const y = 38 - hist[0].meanFitness * 32;
    return `0,${y} 140,${y}`;
  }
  return hist
    .map((pt, idx) => {
      const x = (idx / (hist.length - 1)) * 140;
      const y = 38 - pt.meanFitness * 32;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
});

const sparklineAreaPoints = computed(() => {
  if (!sparklinePoints.value) return '';
  return `0,42 ${sparklinePoints.value} 140,42`;
});

const mateSummary = computed(() => {
  const idx = store.secondaryParentPlotIndex;
  if (idx === null) return '';
  const slot = store.ecosystemRef.slots[idx];
  if (!slot?.flower) return '';
  return `${slot.flower.name} (${TERRACE_PLOTS[idx].code})`;
});

function plotsByTier(tierId) {
  return store.terraceSlots.filter((s) => s.tierId === tierId);
}

function slotDotColor(slot) {
  const top = slot.summary?.spectrum?.[0];
  return top ? rgbToCss(top.rgb) : '#2dff9e';
}

function basinButtonClass(slot) {
  if (store.selectedPlotIndex === slot.plotIndex) {
    return 'border-cyan-300 bg-cyan-400/20 shadow-[0_0_8px_rgba(75,227,255,0.35)]';
  }
  if (store.secondaryParentPlotIndex === slot.plotIndex) {
    return 'border-pink-400 bg-pink-500/20';
  }
  return 'border-cyan-400/20 bg-[#060d15]/80 hover:border-cyan-400/55';
}

function selectTab(tabId) {
  uiStore.hudTab = tabId;
  mobileExpanded.value = true;
  if (tabId === 'breed' && store.breedingCandidates.length === 0) {
    store.generateBreedingBatch();
  }
}

function toggleMobileSheet() {
  if (window.innerWidth < 768) {
    mobileExpanded.value = !mobileExpanded.value;
  }
}

function openBreedFromEmpty() {
  uiStore.hudTab = 'breed';
  mobileExpanded.value = true;
  store.generateBreedingBatch();
}

function togglePickBasin(slot) {
  store.plantingCandidateSlot = store.plantingCandidateSlot === slot ? null : slot;
}

function onRateInput(event) {
  store.setAqueductInfusionRate(Number(event.target.value));
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    uiStore.addToast({ type: 'success', title: `${label} Copied`, message: 'Ready to share or re-import.' });
  } catch {
    seedInput.value = text;
    uiStore.addToast({ type: 'info', title: label, message: 'Seed placed into input field for copying.' });
  }
}

function copySelectedSeedCode() {
  const code = store.exportSeedCode();
  if (code) void copyText(code, 'BABYLON1 Seed');
}

function copyArchiveItemSeed(item) {
  const code = store.exportSeedCode(item);
  if (code) void copyText(code, 'Archive Seed');
}

function handleImportSeed() {
  try {
    store.importSeedCode(seedInput.value, true);
    seedInput.value = '';
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'Invalid Seed Code',
      message: err instanceof Error ? err.message : 'Could not decode BABYLON1 seed.',
    });
  }
}
</script>
