<template>
  <!-- ==================== SCREEN 1: 3D HANGING GARDENS TERRACE INSPECTOR ==================== -->
  <aside
    v-if="uiStore.activeScreen === 'gardens'"
    class="pointer-events-auto fixed z-30 babylon-panel flex flex-col overflow-hidden
           left-2 right-2 bottom-2 h-[44dvh]
           lg:left-auto lg:right-4 lg:top-[72px] lg:bottom-4 lg:h-auto lg:w-[400px]"
  >
    <!-- Selected Terrace Header -->
    <div class="babylon-lapis-banner px-4 py-2.5 flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">
          {{ store.selectedPlotMeta.tierName }} · Basin {{ store.selectedPlotIndex + 1 }} of 14
        </div>
        <h2 class="font-babylon text-base font-bold text-white truncate">
          {{ telemetry ? telemetry.name : 'Empty Carved Stone Basin' }}
        </h2>
      </div>
      <span
        v-if="telemetry"
        class="shrink-0 rounded border border-amber-400/45 bg-[#1b1418] px-2 py-0.5 text-xs font-semibold text-amber-200"
      >
        Gen {{ telemetry.generation }}
      </span>
    </div>

    <!-- Scrollable Inspector & Clear Gardener Actions -->
    <div class="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-0">
      <!-- 14-Basin Stepped Ziggurat Map (Click here or click directly on the 3D Ziggurat) -->
      <div class="babylon-card p-2.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px]">
          <span class="font-semibold text-amber-200">Stepped Terrace Basins</span>
          <span class="text-[#b5a180]">Click basin or 3D stone pot</span>
        </div>

        <div v-for="tier in tierRows" :key="tier.id" class="flex items-center gap-2">
          <span class="w-24 shrink-0 text-[11px] text-[#d7c7aa] truncate" :title="tier.hint">
            {{ tier.shortName }}
          </span>
          <div
            class="flex-1 grid gap-1"
            :style="{ gridTemplateColumns: `repeat(${tier.slots.length}, minmax(0, 1fr))` }"
          >
            <button
              v-for="slot in tier.slots"
              :key="slot.plotIndex"
              type="button"
              class="relative h-7 rounded border flex items-center justify-center transition-all"
              :class="basinPillClass(slot)"
              :title="`Basin ${slot.plotIndex + 1}: ${slot.summary ? slot.summary.name : 'Empty Stone Basin'}`"
              @click="store.selectPlot(slot.plotIndex)"
            >
              <span
                v-if="slot.occupied"
                class="h-3 w-3 rounded-sm border border-black/40"
                :style="{ backgroundColor: slotDotColor(slot) }"
              />
              <span v-else class="text-xs text-[#8e7b5e]">+</span>
              <span
                v-if="slot.pinned"
                class="absolute -top-1.5 -right-1 text-[10px] text-amber-300 drop-shadow"
                title="Protected Royal Keeper"
              >
                ★
              </span>
            </button>
          </div>
        </div>
      </div>

      <!-- CASE A: LIVING PLANT IN SELECTED BASIN -->
      <template v-if="telemetry">
        <!-- Botanical Portrait & Vital Summary -->
        <div class="grid grid-cols-12 gap-2.5 items-stretch">
          <SpecimenMiniPreview
            class="col-span-6 h-28"
            :flower="store.selectedSlot?.flower || null"
            :revision="store.simRevision"
            :pixel-width="156"
            :pixel-height="108"
          />
          <div class="col-span-6 babylon-card p-2.5 flex flex-col justify-between text-xs">
            <div>
              <div class="font-semibold text-amber-200">{{ telemetry.formLabel }}</div>
              <div class="mt-0.5 text-[11px] text-[#c7b699]">
                Age {{ telemetry.age }} · {{ telemetry.cellCount }} Cells
              </div>
            </div>
            <div class="space-y-1 pt-1 border-t border-amber-500/15 text-[11px]">
              <div class="flex justify-between">
                <span class="text-[#b5a180]">Overall Vitality</span>
                <strong class="text-emerald-300 font-mono-num">{{ Math.round(telemetry.fitness.score * 100) }}%</strong>
              </div>
              <div class="flex justify-between">
                <span class="text-[#b5a180]">Genes Active</span>
                <strong class="text-amber-200 font-mono-num">{{ Math.round(telemetry.expressionRatio * 100) }}%</strong>
              </div>
            </div>
          </div>
        </div>

        <!-- Primary Royal Gardener Actions (Clear Plain-English Buttons) -->
        <div class="space-y-1.5">
          <button
            type="button"
            class="babylon-btn babylon-btn-gold w-full !py-2.5 !text-xs"
            @click="openNurseryWithSelected"
          >
            ✿ Crossbreed & Select Offspring in Nursery
          </button>

          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              class="babylon-btn babylon-btn-lapis !py-2"
              @click="store.growSelectedSpecimenBurst(6)"
            >
              ☀ Nurture (+6 Growth)
            </button>
            <button
              type="button"
              class="babylon-btn !py-2"
              :class="store.selectedSlot?.pinned ? 'babylon-btn-jade' : ''"
              @click="store.togglePinSelectedPlot()"
            >
              {{ store.selectedSlot?.pinned ? '★ Royal Keeper' : '☆ Protect Plant' }}
            </button>
          </div>

          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              class="babylon-btn !py-1.5 !text-[11px]"
              @click="store.saveSelectedToArchive()"
            >
              📜 Save to Herbarium
            </button>
            <button
              type="button"
              class="babylon-btn babylon-btn-danger !py-1.5 !text-[11px]"
              @click="store.pruneSelectedPlot()"
            >
              ✂ Uproot & Compost
            </button>
          </div>
        </div>

        <!-- Plain-English Ecological Adaptation Bars -->
        <div class="babylon-card p-3 space-y-2">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold text-amber-200">Terrace Adaptation</span>
            <span class="text-[11px] text-[#b5a180]">Natural selection forces</span>
          </div>
          <div v-for="bar in vitalBars" :key="bar.label" class="space-y-0.5">
            <div class="flex justify-between text-[11px]">
              <span class="text-[#d7c7aa]">{{ bar.label }}</span>
              <span class="font-mono-num text-white">{{ Math.round(bar.value * 100) }}%</span>
            </div>
            <div class="h-1.5 w-full rounded-full bg-[#151017] overflow-hidden">
              <div
                class="h-full rounded-full transition-all duration-300"
                :style="{ width: `${Math.round(bar.value * 100)}%`, backgroundColor: bar.color }"
              />
            </div>
          </div>

          <!-- Synthesized Molecular Pigments -->
          <div v-if="telemetry.spectrum.length" class="pt-1.5 border-t border-amber-500/15">
            <div class="text-[11px] text-[#b5a180] mb-1.5">Synthesized Plant Pigments</div>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="mol in telemetry.spectrum.slice(0, 4)"
                :key="mol.id"
                class="inline-flex items-center gap-1.5 rounded bg-[#181219] border border-amber-500/20 px-2 py-0.5 text-[11px]"
              >
                <span class="h-2.5 w-2.5 rounded-full" :style="{ backgroundColor: rgbToCss(mol.rgb) }" />
                <span class="text-[#ede3cf]">{{ mol.name }}</span>
              </span>
            </div>
          </div>
        </div>
      </template>

      <!-- CASE B: EMPTY STONE BASIN — SOW FOUNDER SEEDS OR BREED -->
      <template v-else>
        <div class="babylon-card p-3 space-y-2.5">
          <div class="text-xs text-[#ede3cf] leading-relaxed">
            This carved basin sits on the <strong>{{ store.selectedPlotMeta.tierName }}</strong>
            ({{ Math.round(store.selectedPlotMeta.baseLight * 100) }}% sunlight,
            {{ Math.round((store.selectedSlot?.soilEnrichment || 0) * 100) }}% compost bonus).
            Choose a Babylonian founder seed to sow here:
          </div>

          <div class="space-y-1.5">
            <div
              v-for="founder in store.founderCatalog"
              :key="founder.seedKey"
              class="flex items-center justify-between gap-2 rounded bg-[#19131a] border border-amber-500/20 px-2.5 py-2"
            >
              <div class="min-w-0">
                <div class="text-xs font-bold text-amber-100 truncate">{{ founder.name }}</div>
                <div class="text-[11px] text-[#b5a180] truncate">{{ founder.note }}</div>
              </div>
              <button
                type="button"
                class="babylon-btn babylon-btn-gold shrink-0 !py-1 !px-2.5 !text-xs"
                @click="store.sowFounderInPlot(founder.seedKey, store.selectedPlotIndex)"
              >
                Sow
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-1.5 pt-1">
            <button type="button" class="babylon-btn babylon-btn-lapis !text-xs" @click="openNurseryWithSelected">
              ✿ Breed Offspring
            </button>
            <button type="button" class="babylon-btn !text-xs" @click="uiStore.setScreen('herbarium')">
              📜 From Herbarium
            </button>
          </div>
        </div>
      </template>

      <!-- Natural Selection Rule Toggle & Garden Chronicle -->
      <div class="babylon-card p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-semibold text-amber-200">Natural Terrace Evolution</div>
            <div class="text-[11px] text-[#b5a180]">
              Fitter plants spread seeds; weak unpinned plants compost
            </div>
          </div>
          <button
            type="button"
            class="babylon-btn !py-1 !px-2.5 !text-xs shrink-0"
            :class="store.naturalSelectionEnabled ? 'babylon-btn-jade' : ''"
            @click="store.toggleNaturalSelection()"
          >
            {{ store.naturalSelectionEnabled ? 'Active' : 'Paused' }}
          </button>
        </div>

        <div v-if="store.recentEvents.length" class="border-t border-amber-500/15 pt-2 space-y-1">
          <div
            v-for="(ev, idx) in store.recentEvents.slice(0, 3)"
            :key="idx"
            class="text-[11px] text-[#d7c7aa] leading-snug"
          >
            <span class="text-amber-300 font-semibold">Season {{ ev.season }}:</span> {{ ev.message }}
          </div>
        </div>
      </div>
    </div>
  </aside>

  <!-- ==================== SCREEN 2: ROYAL NURSERY (HUMAN SELECTION & CROSSBREEDING) ==================== -->
  <section
    v-else-if="uiStore.activeScreen === 'nursery'"
    class="pointer-events-auto fixed inset-0 top-[96px] lg:top-[66px] z-30 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
  >
    <div class="babylon-panel w-full max-w-5xl max-h-full flex flex-col overflow-hidden">
      <div class="babylon-lapis-banner px-5 py-3 flex items-center justify-between gap-3">
        <div>
          <h2 class="font-babylon text-base sm:text-lg font-bold text-amber-200">
            Royal Nursery · Artificial Selection & Crossbreeding
          </h2>
          <p class="text-xs text-blue-100/80">
            Combine two terrace lineages or mutate a single parent, compare 4 grown seedlings, and plant your favorite heir.
          </p>
        </div>
        <button type="button" class="babylon-btn !py-1.5 !px-3" @click="uiStore.setScreen('gardens')">
          ← Back to 3D Terraces
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0">
        <!-- Left: Parent Selection & Mutation Controls -->
        <div class="lg:col-span-4 space-y-3.5">
          <div class="babylon-card p-3.5 space-y-3">
            <div>
              <label class="block text-xs font-semibold text-amber-200 mb-1">
                1. Seed Parent (Primary Lineage)
              </label>
              <select
                :value="store.selectedPlotIndex"
                class="w-full rounded bg-[#161118] border border-amber-500/35 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                @change="onPrimaryParentChange"
              >
                <option
                  v-for="slot in occupiedTerraceSlots"
                  :key="slot.plotIndex"
                  :value="slot.plotIndex"
                >
                  Basin {{ slot.plotIndex + 1 }} ({{ slot.tierName }}) — {{ slot.summary.name }} (Gen {{ slot.summary.generation }})
                </option>
              </select>
            </div>

            <div>
              <label class="block text-xs font-semibold text-amber-200 mb-1">
                2. Pollen Mate (Optional 2-Parent Cross)
              </label>
              <select
                :value="store.secondaryParentPlotIndex === null ? '' : store.secondaryParentPlotIndex"
                class="w-full rounded bg-[#161118] border border-amber-500/35 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                @change="onSecondaryParentChange"
              >
                <option value="">None — Single-Parent Variation</option>
                <option
                  v-for="slot in occupiedTerraceSlots.filter((s) => s.plotIndex !== store.selectedPlotIndex)"
                  :key="slot.plotIndex"
                  :value="slot.plotIndex"
                >
                  × Basin {{ slot.plotIndex + 1 }} — {{ slot.summary.name }} (Gen {{ slot.summary.generation }})
                </option>
              </select>
            </div>

            <div>
              <label class="block text-xs font-semibold text-amber-200 mb-1.5">
                3. Genetic Variation Strength
              </label>
              <div class="grid grid-cols-3 gap-1.5">
                <button
                  v-for="opt in strideOptions"
                  :key="opt.id"
                  type="button"
                  class="babylon-btn !py-1.5 !px-2 !text-xs"
                  :class="store.breeding.stride === opt.id ? 'babylon-btn-gold' : ''"
                  @click="store.breeding.stride = opt.id"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="space-y-1.5 pt-1">
              <label class="flex items-center gap-2 text-xs text-[#ede3cf] cursor-pointer">
                <input v-model="store.breeding.lockShape" type="checkbox" class="accent-amber-400" />
                <span>Preserve Growth Shape (lock morphogenesis genes)</span>
              </label>
              <label class="flex items-center gap-2 text-xs text-[#ede3cf] cursor-pointer">
                <input v-model="store.breeding.lockColor" type="checkbox" class="accent-amber-400" />
                <span>Preserve Blossom Pigments (lock catalytic color genes)</span>
              </label>
              <label class="flex items-center gap-2 text-xs text-[#ede3cf] cursor-pointer">
                <input v-model="store.breeding.mutateChemistry" type="checkbox" class="accent-amber-400" />
                <span>Co-evolve Summit Spring Minerals with chosen heir</span>
              </label>
            </div>

            <button
              type="button"
              class="babylon-btn babylon-btn-gold w-full !py-2.5 !text-sm"
              @click="store.generateBreedingBatch()"
            >
              ✿ Cultivate 4 Diverse Offspring
            </button>
          </div>
        </div>

        <!-- Right: 2x2 Spacious Cultivated Offspring Cards -->
        <div class="lg:col-span-8">
          <div v-if="store.breedingCandidates.length" class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div
              v-for="cand in store.breedingCandidates"
              :key="cand.id"
              class="babylon-card p-3.5 flex flex-col justify-between space-y-3"
            >
              <div class="relative h-36 w-full">
                <SpecimenMiniPreview
                  class="h-full w-full"
                  :flower="cand.flower"
                  :pixel-width="196"
                  :pixel-height="126"
                />
                <span class="absolute top-2 right-2 rounded bg-[#181219]/90 border border-amber-400/35 px-2 py-0.5 text-[11px] text-amber-200">
                  {{ cand.noveltyPercent }}% Novelty
                </span>
              </div>

              <div>
                <div class="flex items-center justify-between gap-2">
                  <h3 class="font-babylon text-sm font-bold text-white truncate">{{ cand.name }}</h3>
                  <span class="text-xs font-semibold text-emerald-300 font-mono-num">
                    Vitality {{ Math.round(cand.summary.fitness.score * 100) }}%
                  </span>
                </div>
                <div class="mt-1.5 flex flex-wrap gap-1.5">
                  <span
                    v-for="badge in cand.traitBadges"
                    :key="badge"
                    class="rounded bg-[#1a273b] border border-blue-300/25 px-2 py-0.5 text-[11px] text-blue-100"
                  >
                    {{ badge }}
                  </span>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  class="babylon-btn babylon-btn-gold !py-2 !text-xs"
                  @click="plantAndReturnToGardens(cand)"
                >
                  Plant on Terrace
                </button>
                <button
                  type="button"
                  class="babylon-btn babylon-btn-lapis !py-2 !text-xs"
                  @click="pickBasinOn3DMap(cand.slot)"
                >
                  Choose 3D Basin
                </button>
              </div>
            </div>
          </div>

          <div v-else class="babylon-card h-full min-h-[240px] p-6 flex flex-col items-center justify-center text-center space-y-3">
            <p class="text-sm text-[#d7c7aa] max-w-md">
              Click <strong>Cultivate 4 Diverse Offspring</strong> to grow a fresh generation of seedlings from your chosen terrace parent(s).
            </p>
            <button type="button" class="babylon-btn babylon-btn-gold" @click="store.generateBreedingBatch()">
              ✿ Cultivate 4 Offspring Now
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ==================== SCREEN 3: AQUEDUCT SPRING (PROCEDURAL MOLECULAR CHEMISTRY) ==================== -->
  <section
    v-else-if="uiStore.activeScreen === 'aqueduct'"
    class="pointer-events-auto fixed inset-0 top-[96px] lg:top-[66px] z-30 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
  >
    <div class="babylon-panel w-full max-w-5xl max-h-full flex flex-col overflow-hidden">
      <div class="babylon-lapis-banner px-5 py-3 flex items-center justify-between gap-3">
        <div>
          <h2 class="font-babylon text-base sm:text-lg font-bold text-amber-200">
            Summit Aqueduct Spring · Procedural Water Chemistry
          </h2>
          <p class="text-xs text-blue-100/80">
            Water and dissolved molecular graphs flow from the upper temple spring down all three terraces, fueling reactions and blossom pigments.
          </p>
        </div>
        <button type="button" class="babylon-btn !py-1.5 !px-3" @click="uiStore.setScreen('gardens')">
          ← Back to 3D Terraces
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0">
        <!-- Left: Babylonian Spring Infusions & Procedural Synthesis -->
        <div class="lg:col-span-5 space-y-3.5">
          <div class="babylon-card p-3.5 space-y-2.5">
            <div class="text-xs font-semibold text-amber-200">Signature Babylonian Waters</div>
            <div
              v-for="preset in presets"
              :key="preset.key"
              class="rounded border p-2.5 transition-all cursor-pointer"
              :class="store.aqueductSummary.title === preset.title
                ? 'border-amber-400 bg-amber-500/15'
                : 'border-amber-500/20 bg-[#181219] hover:border-amber-400/50'"
              @click="store.selectAqueductPreset(preset.key)"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-white">{{ preset.title }}</span>
                <span
                  v-if="store.aqueductSummary.title === preset.title"
                  class="text-[11px] font-semibold text-amber-300"
                >
                  Active Spring
                </span>
              </div>
              <div class="mt-0.5 text-[11px] text-[#c7b699]">{{ preset.subtitle }}</div>
            </div>
          </div>

          <div class="babylon-card p-3.5 space-y-3">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold text-amber-200">Aqueduct Flow Strength</span>
              <span class="font-mono-num text-amber-300">{{ Math.round(store.aqueductSummary.infusionRate * 100) }}%</span>
            </div>
            <input
              type="range"
              min="0.08"
              max="0.75"
              step="0.02"
              :value="store.aqueductSummary.infusionRate"
              class="w-full accent-amber-400 cursor-pointer"
              @input="onRateInput"
            />
            <div class="grid grid-cols-2 gap-2">
              <button type="button" class="babylon-btn babylon-btn-gold !text-xs" @click="store.brewProceduralAqueduct()">
                ⚗ Brew New Spring
              </button>
              <button type="button" class="babylon-btn babylon-btn-lapis !text-xs" @click="store.driftAqueductChemistry()">
                ∿ Shift Minerals
              </button>
            </div>
          </div>
        </div>

        <!-- Right: Live Molecular Covalent Graphs -->
        <div class="lg:col-span-7 space-y-2.5">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold text-amber-200">
              Dissolved Molecular Structures ({{ store.ecosystemRef.aqueductContext.molecules.length }} Species)
            </span>
            <span class="text-[#b5a180]">Atoms & charges strictly conserved in cell reactions</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <MoleculeGraphCard
              v-for="entry in store.ecosystemRef.aqueductContext.molecules"
              :key="entry.chemical.getStructuralKey()"
              :chemical="entry.chemical"
              :amount="entry.amount"
            />
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ==================== SCREEN 4: ROYAL HERBARIUM, SEED SCROLLS & TON BLOCKCHAIN ==================== -->
  <section
    v-else-if="uiStore.activeScreen === 'herbarium'"
    class="pointer-events-auto fixed inset-0 top-[96px] lg:top-[66px] z-30 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
  >
    <div class="babylon-panel w-full max-w-5xl max-h-full flex flex-col overflow-hidden">
      <div class="babylon-lapis-banner px-5 py-3 flex items-center justify-between gap-3">
        <div>
          <h2 class="font-babylon text-base sm:text-lg font-bold text-amber-200">
            Royal Herbarium · Saved Lineages, Seed Scrolls & TON DNA
          </h2>
          <p class="text-xs text-blue-100/80">
            Replant preserved lineages, exchange portable seed scrolls, or permanently inscribe DNA & spring chemistry on TON.
          </p>
        </div>
        <button type="button" class="babylon-btn !py-1.5 !px-3" @click="uiStore.setScreen('gardens')">
          ← Back to 3D Terraces
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0">
        <!-- Left: Saved Royal Herbarium Lineages -->
        <div class="lg:col-span-7 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-amber-200">
              Preserved Royal Lineages ({{ store.royalArchive.length }})
            </span>
            <button
              type="button"
              class="babylon-btn babylon-btn-danger !py-1 !px-2.5 !text-xs"
              @click="resetAndReturn"
            >
              Reset All Terraces to Founders
            </button>
          </div>

          <div class="space-y-2">
            <div
              v-for="item in store.royalArchive"
              :key="item.nodeId"
              class="babylon-card p-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-bold text-white truncate">{{ item.name }}</span>
                  <span class="text-xs text-amber-300">Gen {{ item.generation }}</span>
                  <span
                    v-if="item.tonDnaId !== null && item.tonDnaId !== undefined"
                    class="rounded bg-blue-950 border border-blue-400/40 px-1.5 py-0.5 text-[11px] text-blue-200"
                  >
                    TON #{{ item.tonDnaId }}
                  </span>
                </div>
                <div class="text-[11px] text-[#b5a180] truncate">
                  Spring: {{ item.context?.title || 'Euphrates Spring' }} · DNA {{ item.genotypeHex.slice(0, 18) }}…
                </div>
              </div>

              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="babylon-btn babylon-btn-gold !py-1 !px-2.5 !text-xs"
                  @click="plantFromHerbarium(item.nodeId)"
                >
                  Plant in Basin {{ store.selectedPlotIndex + 1 }}
                </button>
                <button
                  type="button"
                  class="babylon-btn !py-1 !px-2.5 !text-xs"
                  @click="copyArchiveItemSeed(item)"
                >
                  Copy Scroll
                </button>
                <button
                  v-if="item.tonDnaId === null || item.tonDnaId === undefined"
                  type="button"
                  class="babylon-btn babylon-btn-lapis !py-1 !px-2.5 !text-xs"
                  :disabled="store.mintBusyNodeId === item.nodeId"
                  @click="emitMint(item.nodeId)"
                >
                  {{ store.mintBusyNodeId === item.nodeId ? 'Minting…' : 'Inscribe TON' }}
                </button>
                <button
                  type="button"
                  class="babylon-btn babylon-btn-danger !py-1 !px-2 !text-xs"
                  title="Remove from Herbarium"
                  @click="store.deleteArchiveEntry(item.nodeId)"
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Right: Portable Seed Scrolls & TON Wallet Connection -->
        <div class="lg:col-span-5 space-y-3.5">
          <div class="babylon-card p-3.5 space-y-2.5">
            <div class="text-xs font-semibold text-amber-200">Portable Seed Scrolls</div>
            <p class="text-xs text-[#c7b699] leading-relaxed">
              Export your selected terrace plant (DNA bytecode + spring molecules) as a text scroll to share or back up locally.
            </p>
            <button
              type="button"
              class="babylon-btn babylon-btn-gold w-full !text-xs"
              :disabled="!telemetry"
              @click="copySelectedSeedCode"
            >
              Copy Selected Plant Seed Scroll
            </button>

            <div class="pt-2 border-t border-amber-500/15 space-y-2">
              <input
                v-model="seedInput"
                type="text"
                placeholder="Paste BABYLON1:... seed scroll here"
                class="w-full rounded bg-[#151017] border border-amber-500/30 px-2.5 py-2 text-xs text-white placeholder-[#7d6c55] focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                class="babylon-btn babylon-btn-lapis w-full !text-xs"
                :disabled="!seedInput.trim()"
                @click="handleImportSeed"
              >
                Import & Plant Seed Scroll
              </button>
            </div>
          </div>

          <div class="babylon-card p-3.5 space-y-2.5">
            <div class="text-xs font-semibold text-amber-200">TON Blockchain Sanctuary (DNA Store v5)</div>
            <p class="text-xs text-[#c7b699] leading-relaxed">
              Connect a TON wallet inside Telegram to permanently inscribe prized genotypes, canonical spring molecules, and botanical portraits on-chain.
            </p>
            <div class="pt-1">
              <TonConnectButton button-root-id="babylon-herbarium-ton-button" />
            </div>
            <div class="text-[11px] text-amber-200/80">
              Royal Amber Harvested: <strong class="font-mono-num">{{ store.profile.amber }}</strong> ·
              Inscribed Lineages: <strong class="font-mono-num">{{ store.profile.mintedLineages }}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { BABYLON_AQUEDUCT_PRESETS } from '../../flower/contextChemistry.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import MoleculeGraphCard from './MoleculeGraphCard.vue';
import SpecimenMiniPreview from './SpecimenMiniPreview.vue';

const emit = defineEmits(['mint-lineage']);

const store = useStore();
const uiStore = useUiStore();
const [tonConnectUI] = useTonConnectUI();

const presets = BABYLON_AQUEDUCT_PRESETS;
const seedInput = ref('');

const strideOptions = [
  { id: 'refine', label: 'Subtle' },
  { id: 'explore', label: 'Balanced' },
  { id: 'wild', label: 'Wild' },
];

const telemetry = computed(() => store.selectedTelemetry);

const occupiedTerraceSlots = computed(() => store.terraceSlots.filter((s) => s.occupied && s.summary));

const tierRows = computed(() => [
  {
    id: 3,
    shortName: 'Upper Sun (3)',
    hint: '100% Sunlight · Pure summit spring water',
    slots: store.terraceSlots.filter((s) => s.tierId === 3),
  },
  {
    id: 2,
    shortName: 'Mid Arcade (5)',
    hint: '76% Sunlight · Receives upper terrace cascades',
    slots: store.terraceSlots.filter((s) => s.tierId === 2),
  },
  {
    id: 1,
    shortName: 'Lotus Canal (6)',
    hint: '52% Sunlight · Deep canal moisture & rich mineral runoff',
    slots: store.terraceSlots.filter((s) => s.tierId === 1),
  },
]);

function rgbToCss(rgb = [0.85, 0.65, 0.25]) {
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

const vitalBars = computed(() => {
  const f = telemetry.value?.fitness;
  if (!f) return [];
  return [
    { label: 'Sunlight Capture', value: f.solarCapture, color: '#dfa239' },
    { label: 'Water & Leaf Turgor', value: f.hydraulicBalance, color: '#38a3b8' },
    { label: 'Stem & Arch Strength', value: f.structuralIntegrity, color: '#48c78e' },
    { label: 'Blossom & Seed Readiness', value: f.reproductiveBloom, color: '#e14b6e' },
  ];
});

function slotDotColor(slot) {
  const top = slot.summary?.spectrum?.[0];
  return top ? rgbToCss(top.rgb) : '#48c78e';
}

function basinPillClass(slot) {
  if (store.selectedPlotIndex === slot.plotIndex) {
    return 'border-amber-300 bg-amber-400/25 shadow-[0_0_8px_rgba(223,162,57,0.35)]';
  }
  if (store.secondaryParentPlotIndex === slot.plotIndex) {
    return 'border-rose-400 bg-rose-500/20';
  }
  return 'border-amber-500/20 bg-[#151017]/90 hover:border-amber-400/60';
}

function openNurseryWithSelected() {
  uiStore.setScreen('nursery');
  store.generateBreedingBatch();
}

function onPrimaryParentChange(event) {
  store.selectPlot(Number(event.target.value));
  store.generateBreedingBatch();
}

function onSecondaryParentChange(event) {
  const val = event.target.value;
  store.setSecondaryParent(val === '' ? null : Number(val));
  store.generateBreedingBatch();
}

function plantAndReturnToGardens(cand) {
  store.plantCandidateInPlot(cand);
  uiStore.setScreen('gardens');
}

function pickBasinOn3DMap(slot) {
  store.plantingCandidateSlot = slot;
  uiStore.setScreen('gardens');
}

function plantFromHerbarium(nodeId) {
  store.plantArchiveEntry(nodeId, store.selectedPlotIndex);
  uiStore.setScreen('gardens');
}

function resetAndReturn() {
  store.resetHangingGardens();
  uiStore.setScreen('gardens');
}

function onRateInput(event) {
  store.setAqueductInfusionRate(Number(event.target.value));
}

function emitMint(nodeId) {
  emit('mint-lineage', { nodeId, tonConnectUI });
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    uiStore.addToast({ type: 'success', title: `${label} Copied`, message: 'Ready to share or re-import.' });
  } catch {
    seedInput.value = text;
    uiStore.addToast({ type: 'info', title: label, message: 'Placed into input box for copying.' });
  }
}

function copySelectedSeedCode() {
  const code = store.exportSeedCode();
  if (code) void copyText(code, 'Seed Scroll');
}

function copyArchiveItemSeed(item) {
  const code = store.exportSeedCode(item);
  if (code) void copyText(code, 'Seed Scroll');
}

function handleImportSeed() {
  try {
    store.importSeedCode(seedInput.value, true);
    seedInput.value = '';
    uiStore.setScreen('gardens');
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'Invalid Seed Scroll',
      message: err instanceof Error ? err.message : 'Could not decode BABYLON1 scroll.',
    });
  }
}
</script>
