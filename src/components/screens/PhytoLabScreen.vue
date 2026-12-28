<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto lg:overflow-hidden ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-7xl lg:h-full flex flex-col gap-2.5 sm:gap-3 p-2.5 sm:p-4 pb-24 lg:pb-4">
      <!-- Studio Header -->
      <header class="flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
        <div class="flex items-baseline gap-2 min-w-0">
          <h1 class="ed-title shrink-0">Phyto-Lab</h1>
          <span class="hidden sm:inline text-xs font-medium truncate" style="color: var(--ed-text-muted)">
            Emergent Ontogenesis &amp; Homologous Breeding Studio
          </span>
        </div>

        <button
          type="button"
          class="ed-card-muted px-2.5 py-1.5 min-h-[34px] inline-flex items-center gap-1.5 sm:gap-2 text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--ed-border-strong)] max-w-full min-w-0"
          title="Open Shrine in Garden to tune the spring chemistry feeding this specimen"
          @click="store.showShrine()"
        >
          <span class="inline-block h-2 w-2 rounded-full shrink-0" style="background: var(--ed-water)" aria-hidden="true" />
          <span class="truncate max-w-[38vw] sm:max-w-[220px]" style="color: var(--ed-text)">
            Spring: {{ activeSpringTitle }}
          </span>
          <span class="font-bold shrink-0 whitespace-nowrap" style="color: var(--ed-lapis)">
            Shrine ↗
          </span>
        </button>
      </header>

      <!-- Main Studio Split: Left 3D Pedestal Stage / Right Breeding & Emergent Observables -->
      <div class="flex min-h-0 flex-col lg:grid lg:grid-cols-12 lg:flex-1 gap-3 sm:gap-4">
        <!-- LEFT COLUMN: Hero 3D Specimen Pedestal Stage -->
        <div class="ed-card relative flex flex-col overflow-hidden shrink-0 lg:col-span-6 lg:h-full">
          <!-- Stage Header Bar: Active Specimen Picker, Forage Wild Seed & Biophysical Badges -->
          <div
            class="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 border-b shrink-0"
            style="border-color: var(--ed-border); background: var(--ed-surface)"
          >
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <select
                v-if="store.lineages.length"
                :value="store.labActiveNodeId"
                aria-label="Select active specimen"
                class="rounded-lg px-2 sm:px-2.5 py-1 min-h-[36px] text-xs font-bold outline-none cursor-pointer min-w-0 flex-1 max-w-[240px] truncate"
                style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                @change="onSwitchSpecimen($event)"
              >
                <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
                  G{{ lin.generation }} · {{ lin.name }}{{ lin.guestStock ? ' [Guest]' : '' }}
                </option>
              </select>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[36px] shrink-0 whitespace-nowrap"
                :disabled="!store.canAfford(store.forageSeedCost)"
                title="Forage an unbiased wild hg01 genome screened for thermodynamic survival"
                @click="store.forageWildSeed()"
              >
                + Forage · {{ store.forageSeedCost.freeRescue ? 'Free' : `${store.forageSeedCost.pollen}✿` }}
              </button>
            </div>

            <div v-if="telemetry" class="flex items-center gap-1.5 text-xs font-mono-num shrink-0">
              <span
                class="rounded-md px-1.5 sm:px-2 py-0.5 text-[11px] font-bold"
                style="background: var(--ed-emerald-tint); color: var(--ed-emerald); border: 1px solid color-mix(in srgb, var(--ed-emerald) 30%, transparent)"
                title="Metabolic vitality"
              >
                Vit {{ activeVitalityPct }}%
              </span>
              <span class="ed-pill-stone px-1.5 sm:px-2 py-0.5 text-[10.5px] sm:text-[11px]">
                Age {{ telemetry.age }} · {{ telemetry.cellCount }}c
              </span>
            </div>
          </div>

          <!-- Live 3D Specimen Pedestal Canvas -->
          <div
            ref="studioContainerRef"
            class="relative lg:flex-1 h-[38dvh] min-h-[240px] sm:h-[42dvh] lg:h-auto lg:min-h-[260px] w-full cursor-grab active:cursor-grabbing touch-none"
          >
            <canvas
              ref="studioCanvasRef"
              class="block h-full w-full"
              @pointerdown="onCanvasPointerDown"
              @click="pickCell"
            />

            <!-- Top-Left Canvas Status Pill -->
            <div class="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2">
              <div
                v-if="inspect"
                class="pointer-events-auto inline-flex items-center gap-2 rounded-lg px-2.5 py-1 text-xs font-semibold shadow-sm"
                style="background: var(--ed-surface); border: 1.5px solid var(--ed-emerald); color: var(--ed-text)"
              >
                <span>Inspect · Tap any cell vertex</span>
                <button
                  type="button"
                  class="font-bold underline cursor-pointer"
                  style="color: var(--ed-emerald)"
                  @click="inspect = false"
                >
                  Done
                </button>
              </div>
              <div
                v-else-if="labObs"
                class="ed-surface rounded-lg px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1.5"
                style="color: var(--ed-text-muted)"
              >
                <span
                  class="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
                  :style="{ background: rgbToCss(labObs.optics.dominantRgb) }"
                />
                <span>{{ labObs.optics.spectralLabel }}</span>
                <span v-if="labObs.biochemistry.novelCount" style="color: var(--ed-emerald)">
                  · ✦ {{ labObs.biochemistry.novelCount }} de novo
                </span>
              </div>

              <div
                v-if="!inspect"
                class="hidden sm:block ed-surface rounded-lg px-2 py-1 text-[10.5px] font-medium"
                style="color: var(--ed-text-muted)"
              >
                Drag to orbit · Scroll to zoom
              </div>
            </div>

            <div
              v-if="breeding && !inspect"
              class="pointer-events-none absolute bottom-2.5 left-2.5 ed-surface rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              style="color: var(--ed-text-muted)"
            >
              Growth paused while breeding · Press Play to resume
            </div>
          </div>

          <!-- Emergent Biophysical Cell Inspector Drawer -->
          <div
            v-if="inspect && selectedCell"
            class="px-3 py-2.5 text-xs space-y-2 border-t overflow-auto max-h-36 shrink-0"
            style="border-color: var(--ed-border); background: var(--ed-card-muted)"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span
                  class="rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0"
                  style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
                >
                  {{ selectedCell.contactLabel }}
                </span>
                <span class="font-bold truncate">Cell #{{ selectedCell.id }}</span>
              </div>
              <div class="flex items-center gap-2.5 text-[11px] font-mono-num shrink-0" style="color: var(--ed-text-muted)">
                <span>Turgor {{ selectedCell.turgor }}%</span>
                <span>Energy {{ selectedCell.energy }}%</span>
                <span>Mass {{ selectedCell.mass }}%</span>
                <span class="hidden sm:inline">Deg {{ selectedCell.neighbors }}</span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="font-semibold mr-0.5" style="color: var(--ed-text-muted)">Intracellular Species:</span>
              <span
                v-for="item in selectedCell.contents"
                :key="item.id"
                class="ed-card px-2 py-0.5 inline-flex items-center gap-1.5"
              >
                <i class="h-2.5 w-2.5 rounded-full border border-black/15 shrink-0" :style="{ background: item.color }" />
                <span class="font-mono-num font-semibold">{{ item.formula }}</span>
                <span class="font-mono-num" style="color: var(--ed-text-muted)">×{{ item.amount }}</span>
              </span>
              <span v-if="!selectedCell.contents.length" style="color: var(--ed-text-muted)">
                Trace solute levels
              </span>
            </div>
          </div>

          <!-- Bottom Pedestal Playback & Plant Toolbar -->
          <div
            class="flex flex-wrap items-center gap-1.5 sm:gap-2 p-2 sm:p-2.5 border-t shrink-0"
            style="border-color: var(--ed-border); background: var(--ed-surface)"
          >
            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              :class="isRunning ? 'ed-btn-lapis' : ''"
              :aria-pressed="isRunning"
              @click="toggleRun"
            >
              <span>{{ isRunning ? '⏸ Pause' : '▶ Play' }}</span>
            </button>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              title="Advance by 1 biological step"
              @click="growOneStep"
            >
              +1<span class="hidden sm:inline">&nbsp;Step</span>
            </button>

            <div
              class="inline-flex items-center rounded-lg p-0.5 border shrink-0"
              style="background: var(--ed-card-muted); border-color: var(--ed-border)"
              role="group"
              aria-label="Growth speed"
            >
              <button
                v-for="spd in LAB_SPEEDS"
                :key="spd"
                type="button"
                class="rounded-md px-2 py-1 text-xs font-bold font-mono-num transition-colors cursor-pointer min-h-[30px]"
                :class="labSpeed === spd ? 'ed-pill-lapis' : ''"
                :style="labSpeed !== spd ? { color: 'var(--ed-text-muted)' } : {}"
                :aria-pressed="labSpeed === spd"
                @click="setLabSpeed(spd)"
              >
                {{ spd }}×
              </button>
            </div>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              title="Reset specimen to age 0"
              @click="restartSpecimen"
            >
              Restart
            </button>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              :class="inspect ? 'ed-btn-lapis' : ''"
              :aria-pressed="inspect"
              @click="toggleInspect"
            >
              {{ inspect ? 'Exit Inspect' : 'Inspect' }}
            </button>

            <button
              type="button"
              class="ed-btn ed-btn-gold !px-3 !min-h-[36px] ml-auto whitespace-nowrap"
              @click="store.beginPlantingLineageInGarden()"
            >
              Plant<span class="hidden sm:inline">&nbsp;in Garden</span>
            </button>
          </div>
        </div>

        <!-- RIGHT COLUMN: Homologous Crossover, Unbiased Mutation & Emergent Observables -->
        <div class="flex flex-col gap-3 lg:col-span-6 lg:h-full lg:overflow-y-auto ed-scroll-y lg:pr-0.5 pb-2">
          <!-- Breeding Configuration Card -->
          <div class="ed-card p-2.5 sm:p-3.5 space-y-2.5 sm:space-y-3 shrink-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="ed-kicker">Homologous Crossover &amp; Mutation</div>
                <h2 class="font-display text-base sm:text-lg leading-tight">Cross &amp; Mutate</h2>
              </div>

              <!-- Self-Mutate vs Crossbreed Mode Switch -->
              <div class="ed-card-muted p-0.5 grid grid-cols-2 gap-0.5 w-full sm:w-auto" role="group" aria-label="Breeding method">
                <button
                  type="button"
                  class="rounded-md px-2.5 py-1.5 min-h-[34px] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  :class="!wantCrossbreed ? 'ed-pill-lapis' : ''"
                  :style="wantCrossbreed ? { color: 'var(--ed-text-muted)' } : {}"
                  :aria-pressed="!wantCrossbreed"
                  @click="selectSelfMutate"
                >
                  Self-Mutate (1)
                </button>
                <button
                  type="button"
                  class="rounded-md px-2.5 py-1.5 min-h-[34px] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  :class="wantCrossbreed ? 'ed-pill-lapis' : ''"
                  :style="!wantCrossbreed ? { color: 'var(--ed-text-muted)' } : {}"
                  :aria-pressed="wantCrossbreed"
                  @click="selectCrossbreed"
                >
                  Crossbreed (2)
                </button>
              </div>
            </div>

            <!-- Parent Pair Cards -->
            <div class="grid gap-2" :class="wantCrossbreed ? 'sm:grid-cols-2' : 'grid-cols-1'">
              <div class="ed-card-muted px-2.5 py-2 flex items-center justify-between gap-2" style="border-left: 3px solid var(--ed-emerald)">
                <div class="min-w-0">
                  <div class="ed-kicker">Parent A · On Stage</div>
                  <div class="truncate text-xs font-bold mt-0.5">
                    G{{ activeGeneration }} · {{ activeSpecimenName }}
                  </div>
                </div>
                <span
                  v-if="activeLineage?.guestStock"
                  class="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                  style="background: var(--ed-card); color: var(--ed-gold); border: 1px solid var(--ed-border)"
                  title="Breeding Guest Stock produces true Sanctuary offspring!"
                >
                  Guest → Sanctuary
                </span>
              </div>

              <div
                v-if="wantCrossbreed"
                class="ed-card-muted px-2.5 py-2 flex flex-col justify-center gap-1"
                style="border-left: 3px solid var(--ed-gold)"
              >
                <div class="ed-kicker">Parent B · Second Parent</div>
                <select
                  v-if="availableMates.length"
                  v-model="store.labMateNodeId"
                  aria-label="Select second parent for crossbreeding"
                  class="rounded-md px-2 py-1 text-xs font-bold outline-none w-full cursor-pointer"
                  style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                >
                  <option v-for="mate in availableMates" :key="mate.nodeId" :value="mate.nodeId">
                    G{{ mate.generation }} · {{ mate.name }}{{ mate.guestStock ? ' [Guest]' : '' }}
                  </option>
                </select>
                <div v-else class="flex items-center justify-between gap-2 text-[11px]" style="color: var(--ed-text-muted)">
                  <span>Need a 2nd lineage in Codex</span>
                  <button
                    type="button"
                    class="font-bold underline shrink-0 cursor-pointer"
                    style="color: var(--ed-lapis)"
                    @click="store.forageWildSeed()"
                  >
                    + Forage
                  </button>
                </div>
              </div>
            </div>

            <!-- Mutation Stride & Pollen Cost Selector -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold">Mutation Stride</span>
                <span class="text-[11px]" style="color: var(--ed-text-muted)">
                  4 mature seedlings grown to Age 34
                </span>
              </div>
              <div class="grid grid-cols-3 gap-1.5">
                <button
                  v-for="opt in strideOptions"
                  :key="opt.id"
                  type="button"
                  class="ed-build-card px-2 py-1.5 text-left"
                  :class="store.breeding.stride === opt.id ? 'ed-build-card-active' : ''"
                  :aria-pressed="store.breeding.stride === opt.id"
                  @click="store.breeding.stride = opt.id"
                >
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-xs font-bold leading-tight">{{ opt.label }}</span>
                    <span class="text-[10.5px] font-mono-num font-bold" style="color: var(--ed-emerald)">{{ opt.cost }}✿</span>
                  </div>
                  <div class="text-[10px] leading-tight mt-0.5 truncate" style="color: var(--ed-text-muted)">
                    {{ opt.hint }}
                  </div>
                </button>
              </div>
            </div>

            <!-- 2 Pure Biophysical Evolution Controls (No Hardcoded Trait Locks) -->
            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                class="ed-build-card px-2.5 py-2 flex items-center justify-between gap-2 text-left"
                :class="store.breeding.allowStructuralDrift !== false ? 'ed-build-card-active' : ''"
                :aria-pressed="store.breeding.allowStructuralDrift !== false"
                title="Allow gene duplication and deletion copy-number evolution alongside point mutations"
                @click="store.breeding.allowStructuralDrift = store.breeding.allowStructuralDrift === false"
              >
                <div class="min-w-0">
                  <div class="text-xs font-bold truncate">Genome Drift</div>
                  <div class="text-[10px] truncate" style="color: var(--ed-text-muted)">Gene copy +/- (+0✿)</div>
                </div>
                <span
                  class="text-[10px] font-bold shrink-0"
                  :style="{ color: store.breeding.allowStructuralDrift !== false ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                >
                  {{ store.breeding.allowStructuralDrift !== false ? 'ON' : 'OFF' }}
                </span>
              </button>

              <button
                type="button"
                class="ed-build-card px-2.5 py-2 flex items-center justify-between gap-2 text-left"
                :class="store.breeding.mutateChemistry ? 'ed-build-card-active' : ''"
                :aria-pressed="store.breeding.mutateChemistry"
                title="Test seedlings against shifted spring concentrations and novel solutes (+12 Pollen)"
                @click="store.breeding.mutateChemistry = !store.breeding.mutateChemistry"
              >
                <div class="min-w-0">
                  <div class="text-xs font-bold truncate">Vary Spring</div>
                  <div class="text-[10px] truncate" style="color: var(--ed-text-muted)">Shift solutes (+{{ BREED_CHEM_EXTRA_COST }}✿)</div>
                </div>
                <span
                  class="text-[10px] font-bold shrink-0"
                  :style="{ color: store.breeding.mutateChemistry ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                >
                  {{ store.breeding.mutateChemistry ? 'ON' : 'OFF' }}
                </span>
              </button>
            </div>

            <!-- Primary Breed 4 Seedlings CTA -->
            <button
              type="button"
              class="ed-btn ed-btn-lapis w-full !py-2.5 !min-h-[44px] flex items-center justify-center gap-2"
              :disabled="!canBreed || !canAffordBreed"
              @click="screenSeedlings"
            >
              <span class="font-bold">
                {{ store.breedingCandidates.length ? 'Breed New Batch ↻' : 'Breed 4 Seedlings' }}
              </span>
              <span class="rounded-md px-1.5 py-0.5 text-[11px] font-mono-num font-bold" style="background: rgba(0, 0, 0, 0.18)">
                {{ store.currentBreedCost }}✿ · G{{ nextOffspringGeneration }}
              </span>
            </button>
            <div v-if="!canAffordBreed" class="text-[11px] text-center font-semibold" style="color: var(--ed-terracotta)">
              Need {{ store.currentBreedCost - store.resources.pollen }} more ✿ Pollen — harvest from living Groves &amp; Apiary bees.
            </div>
          </div>

          <!-- 4-Seedling Comparison Tray -->
          <div ref="resultsRef" class="space-y-2 scroll-mt-3">
            <div class="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div>
                <div class="ed-kicker">Mature Phenotypes (Age 34)</div>
                <h2 class="font-display text-lg leading-tight">
                  {{ store.breedingCandidates.length ? 'Select Sanctuary Offspring' : '4-Seedling Tray' }}
                </h2>
              </div>

              <!-- Emergent Observable Highlight Lens -->
              <div v-if="store.breedingCandidates.length" class="flex flex-wrap items-center gap-1">
                <button
                  v-for="lens in OBSERVABLE_LENSES"
                  :key="lens.id"
                  type="button"
                  class="ed-goal-pill !min-h-[26px] !px-2 !py-0.5 !text-[10.5px]"
                  :class="{ 'ed-goal-pill--active': selectedLens === lens.id }"
                  @click="selectedLens = lens.id"
                >
                  {{ lens.label }}
                </button>
              </div>
            </div>

            <!-- Empty Tray Prompt -->
            <div
              v-if="!store.breedingCandidates.length"
              class="ed-card p-4 text-center space-y-1.5"
              style="border-style: dashed; border-color: var(--ed-border-strong)"
            >
              <div class="text-xs font-semibold" style="color: var(--ed-text)">
                Screen 4 mature seedlings via unbiased <code class="font-mono-num">hg01</code> mutation &amp; promoter-aligned crossover.
              </div>
              <div class="text-[11px]" style="color: var(--ed-text-muted)">
                Kept seedlings enter your Codex as <strong>Sanctuary</strong> stock eligible for Royal Commissions &amp; Atlas discoveries.
              </div>
            </div>

            <!-- Side-by-Side Parent vs Offspring Comparison Drawer -->
            <div
              v-if="comparedCandidate"
              ref="compareDrawerRef"
              class="ed-card ed-compare-drawer p-2.5 sm:p-3.5 space-y-2.5 scroll-mt-3"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="ed-kicker">Parent vs Seedling #{{ (comparedIndex ?? 0) + 1 }}</span>
                <button type="button" class="ed-btn ed-btn-sm !px-2 !min-h-[28px]" @click="comparedIndex = null">
                  Close ×
                </button>
              </div>

              <div class="grid grid-cols-2 gap-2 sm:gap-3">
                <div class="ed-card-muted p-2 space-y-1 min-w-0">
                  <div class="text-[10.5px] font-bold truncate" style="color: var(--ed-text-muted)">
                    Parent · G{{ activeGeneration }} {{ activeSpecimenName }}
                  </div>
                  <div class="h-28 sm:h-32 w-full">
                    <SpecimenMiniPreview
                      class="h-full w-full"
                      :flower="store.labFlowerRef"
                      :revision="store.simRevision"
                      :pixel-width="240"
                      :pixel-height="168"
                      :auto-rotate="true"
                      :allow-drag="true"
                      interactive
                    />
                  </div>
                </div>

                <div class="ed-card-muted p-2 space-y-1 min-w-0" style="border-color: var(--ed-emerald)">
                  <div class="text-[10.5px] font-bold truncate" style="color: var(--ed-emerald)">
                    Offspring · G{{ comparedCandidate.generation }} {{ comparedCandidate.flower.name }}
                  </div>
                  <div class="h-28 sm:h-32 w-full">
                    <SpecimenMiniPreview
                      class="h-full w-full"
                      :flower="comparedCandidate.flower"
                      :revision="(comparedIndex ?? 0) + 100"
                      :pixel-width="240"
                      :pixel-height="168"
                      :auto-rotate="true"
                      :allow-drag="true"
                      interactive
                    />
                  </div>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
                <div v-for="m in comparisonMetrics" :key="m.id" class="ed-card-muted px-2 py-1.5 flex items-center justify-between gap-1">
                  <span class="font-sans font-semibold" style="color: var(--ed-text-muted)">{{ m.label }}</span>
                  <span>{{ m.parentDisplay }} → <strong>{{ m.childDisplay }}</strong></span>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-1.5">
                <button type="button" class="ed-btn !py-1.5 !min-h-[36px]" @click="adoptComparedCandidate(false)">
                  Keep &amp; Inspect
                </button>
                <button type="button" class="ed-btn ed-btn-lapis !py-1.5 !min-h-[36px]" @click="adoptComparedCandidate(true)">
                  Keep &amp; Plant
                </button>
              </div>
            </div>

            <!-- 2x2 Mature Offspring Comparison Cards -->
            <div v-if="store.breedingCandidates.length" class="grid grid-cols-2 gap-2 sm:gap-2.5">
              <article
                v-for="(cand, idx) in store.breedingCandidates"
                :key="cand.genotypeHex.slice(0, 24) + idx"
                class="ed-card p-2 sm:p-2.5 flex flex-col gap-1.5 min-w-0 transition-all hover:border-[var(--ed-border-strong)]"
                :class="{
                  'ed-best-match-card': idx === bestCandidateIndex,
                  'ed-comparing-card': idx === comparedIndex,
                }"
              >
                <div class="flex items-center justify-between gap-1 min-w-0">
                  <span v-if="idx === bestCandidateIndex" class="ed-best-match-badge truncate">
                    ★ Top {{ activeLensLabel }}
                  </span>
                  <span v-else class="text-[10px] font-bold font-mono-num" style="color: var(--ed-text-muted)">
                    #{{ idx + 1 }} · G{{ cand.generation }}
                  </span>
                  <span class="text-[10px] font-mono-num font-bold" style="color: var(--ed-emerald)">
                    {{ candObservableCallout(cand) }}
                  </span>
                </div>

                <div class="truncate text-xs font-extrabold">{{ cand.flower.name }}</div>

                <div class="h-24 sm:h-32 w-full">
                  <SpecimenMiniPreview
                    class="h-full w-full"
                    :flower="cand.flower"
                    :revision="idx"
                    :pixel-width="240"
                    :pixel-height="156"
                    :auto-rotate="true"
                    :allow-drag="true"
                    interactive
                  />
                </div>

                <!-- Emergent Observable Badges -->
                <div class="flex flex-wrap items-center gap-1 min-h-[20px]">
                  <span
                    class="inline-block h-3 w-3 rounded-full border border-black/20 shrink-0"
                    :style="{ background: rgbToCss(cand.observables?.optics?.dominantRgb) }"
                    :title="cand.observables?.optics?.spectralLabel"
                  />
                  <span
                    v-for="tag in (cand.traitBadges || []).slice(0, 3)"
                    :key="tag"
                    class="rounded px-1.5 py-0.5 text-[9.5px] font-semibold truncate max-w-[108px]"
                    style="background: var(--ed-card-muted); color: var(--ed-text-muted)"
                  >
                    {{ tag }}
                  </span>
                </div>

                <button
                  type="button"
                  class="ed-compare-btn w-full"
                  :class="{ 'ed-compare-btn--active': comparedIndex === idx }"
                  @click="toggleCompareCandidate(idx)"
                >
                  {{ comparedIndex === idx ? '⇄ Comparing' : '⇄ Compare' }}
                </button>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-auto pt-0.5">
                  <button
                    type="button"
                    class="ed-btn !py-1.5 !px-2 !min-h-[34px] !text-[11.5px] w-full whitespace-nowrap"
                    @click="store.adoptBredCandidate(cand, false)"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    class="ed-btn ed-btn-lapis !py-1.5 !px-2 !min-h-[34px] !text-[11.5px] w-full whitespace-nowrap"
                    @click="store.adoptBredCandidate(cand, true)"
                  >
                    Keep &amp; Plant
                  </button>
                </div>
              </article>
            </div>
          </div>

          <!-- Emergent Observables & De Novo Synthesized Molecules Panel -->
          <div v-if="labObs" class="ed-card p-3 space-y-2.5 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="ed-kicker">First-Principles Biophysical Readout</div>
                <div class="text-xs font-bold mt-0.5">
                  {{ labObs.optics.spectralLabel }} · {{ labObs.spatial.cellCount }} Cells · {{ labObs.spatial.faceCount }} Triangles
                </div>
              </div>
              <span
                class="ed-chip font-mono-num"
                :class="labObs.biochemistry.novelCount ? 'ed-chip-active' : ''"
              >
                ✦ {{ labObs.biochemistry.novelCount }} de novo
              </span>
            </div>

            <div class="grid grid-cols-4 gap-1.5 text-center">
              <div class="ed-card-muted py-1.5 px-1">
                <div class="ed-kicker">Height</div>
                <div class="text-xs font-bold font-mono-num mt-0.5">{{ Math.round(labObs.spatial.height * 100) }}cm</div>
              </div>
              <div class="ed-card-muted py-1.5 px-1">
                <div class="ed-kicker">Radius</div>
                <div class="text-xs font-bold font-mono-num mt-0.5">{{ Math.round(labObs.spatial.radius * 100) }}cm</div>
              </div>
              <div class="ed-card-muted py-1.5 px-1">
                <div class="ed-kicker">Overhang</div>
                <div class="text-xs font-bold font-mono-num mt-0.5">
                  {{ Math.round(Math.max(labObs.spatial.overhang, labObs.spatial.cascadeDrop) * 100) }}cm
                </div>
              </div>
              <div class="ed-card-muted py-1.5 px-1">
                <div class="ed-kicker">Pollen Flux</div>
                <div class="text-xs font-bold font-mono-num mt-0.5">{{ labObs.biochemistry.surfaceExportFlux }}</div>
              </div>
            </div>

            <!-- De Novo Synthesized Molecules List -->
            <div v-if="labObs.biochemistry.novelSynthesizedMolecules.length" class="space-y-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
              <div class="text-[11px] font-bold" style="color: var(--ed-emerald)">
                De Novo Enzyme-Synthesized Molecules (absent from spring input)
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <MoleculeGraphCard
                  v-for="mol in labObs.biochemistry.novelSynthesizedMolecules.slice(0, 4)"
                  :key="mol.structuralKey"
                  :chemical="mol.chemical"
                  :amount="mol.amount"
                />
              </div>
            </div>
            <div v-else class="text-[11px]" style="color: var(--ed-text-muted)">
              No de novo intracellular products yet — grow further, crossbreed, or react solutes in the Shrine Crucible.
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createIdleCompute } from '../../flower/idleCompute.js';
import { BREED_CHEM_EXTRA_COST, BREED_COSTS, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../diorama/tissueMotion.js';
import MoleculeGraphCard from '../hud/MoleculeGraphCard.vue';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const compute = createIdleCompute();
const store = useStore();
const uiStore = useUiStore();

const studioContainerRef = ref(null);
const studioCanvasRef = ref(null);
const resultsRef = ref(null);
const compareDrawerRef = ref(null);

const OBSERVABLE_LENSES = Object.freeze([
  { id: 'vitality', label: 'Vitality' },
  { id: 'novel', label: 'De Novo' },
  { id: 'height', label: 'Height' },
  { id: 'cascade', label: 'Overhang' },
  { id: 'chroma', label: 'Chroma' },
]);

const selectedLens = ref('vitality');
const comparedIndex = ref(null);

const activeLensLabel = computed(() =>
  OBSERVABLE_LENSES.find((l) => l.id === selectedLens.value)?.label || 'Match',
);

const telemetry = computed(() => store.labTelemetry);
const labObs = computed(() => store.labObservables);
const inspect = ref(false);
const breeding = computed(() => store.labMode === 'breed');
const autoGrow = ref(true);
const LAB_SPEEDS = [1, 4, 24];
const labSpeed = ref(1);
const isRunning = computed(() => autoGrow.value && !inspect.value && !breeding.value);
const cellId = ref(1);
const wantCrossbreed = ref(Boolean(store.labMateNodeId));

const strideOptions = [
  { id: 'refine', label: 'Subtle', cost: BREED_COSTS.refine, hint: '0.45× point rate' },
  { id: 'explore', label: 'Balanced', cost: BREED_COSTS.explore, hint: '1.0× divergence' },
  { id: 'wild', label: 'Wild', cost: BREED_COSTS.wild, hint: '2.15× wide leaps' },
];

const availableMates = computed(() =>
  store.lineages.filter((x) => x.nodeId !== store.labActiveNodeId),
);

const activeLineage = computed(() =>
  store.lineages.find((x) => x.nodeId === store.labActiveNodeId) || null,
);

const activeSpecimenName = computed(() =>
  telemetry.value?.name || activeLineage.value?.name || store.labFlowerRef?.name || 'Active Specimen',
);

const activeGeneration = computed(() =>
  telemetry.value?.generation ?? activeLineage.value?.generation ?? store.labFlowerRef?.generation ?? 0,
);

const activeVitalityPct = computed(() =>
  Math.round((labObs.value?.metabolic?.vitality ?? telemetry.value?.fitness?.vitality ?? 0) * 100),
);

const activeSpringTitle = computed(() => {
  void store.simRevision;
  return store.labFlowerRef?.context?.title || store.activeShrineContext?.title || 'Geological Spring';
});

const nextOffspringGeneration = computed(() => {
  const mate = wantCrossbreed.value && store.labMateNodeId
    ? store.lineages.find((x) => x.nodeId === store.labMateNodeId)
    : null;
  return Math.max(activeGeneration.value, mate?.generation || 0) + 1;
});

const canBreed = computed(() =>
  Boolean(store.labFlowerRef) && (!wantCrossbreed.value || Boolean(store.labMateNodeId)),
);

const canAffordBreed = computed(() =>
  store.canAfford({ pollen: store.currentBreedCost, stone: 0 }),
);

function rgbToCss(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return '#7c877c';
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

const selectedCell = computed(() => {
  void store.simRevision;
  const plant = store.labFlowerRef;
  const cell = plant?.cells.get(cellId.value);
  if (!cell) return null;
  const pos = plant.physics?.getVertexPosition?.(cell.id) || { x: 0, y: 0.1, z: 0 };
  const inSubstrate = pos.y <= 0.085 && Math.hypot(pos.x, pos.z) <= (plant.physics?.ledgeRadius ?? 0.5) + 0.04;
  return {
    id: cell.id,
    contactLabel: inSubstrate ? 'Substrate Contact' : 'Aerial Tissue',
    age: cell.age,
    neighbors: plant.hypergraph.degree(cell.id),
    energy: Math.round(cell.energy * 100),
    turgor: Math.round(cell.turgor * 100),
    mass: Math.round(cell.structuralMass * 100),
    contents: [...cell.chemicals.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6)
      .map(({ chemical, amount }) => ({
        id: chemical.id,
        formula: chemical.formula,
        amount: Number(amount.toPrecision(2)),
        color: new THREE.Color(...chemical.optics.rgb).getStyle(),
      })),
  };
});

function scoreCandidateForLens(cand, lensId) {
  const o = cand?.observables;
  if (!o) return 0;
  switch (lensId) {
    case 'novel':
      return o.biochemistry.novelCount * 10 + o.metabolic.vitality;
    case 'height':
      return o.spatial.height;
    case 'cascade':
      return Math.max(o.spatial.overhang, o.spatial.cascadeDrop);
    case 'chroma':
      return o.optics.chromophoreMean + o.optics.maxLuminescence * 0.5;
    case 'vitality':
    default:
      return o.metabolic.vitality + o.biochemistry.surfaceExportFlux * 0.25;
  }
}

const bestCandidateIndex = computed(() => {
  const list = store.breedingCandidates;
  if (!list.length) return -1;
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const sc = scoreCandidateForLens(list[i], selectedLens.value);
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = i;
    }
  }
  return bestIdx;
});

function candObservableCallout(cand) {
  const o = cand?.observables;
  if (!o) return '';
  switch (selectedLens.value) {
    case 'novel':
      return `${o.biochemistry.novelCount} novel`;
    case 'height':
      return `${Math.round(o.spatial.height * 100)}cm`;
    case 'cascade':
      return `${Math.round(Math.max(o.spatial.overhang, o.spatial.cascadeDrop) * 100)}cm`;
    case 'chroma':
      return `${Math.round(o.optics.chromophoreMean * 100)}%`;
    default:
      return `${Math.round(o.metabolic.vitality * 100)}% vit`;
  }
}

const comparedCandidate = computed(() => {
  const idx = comparedIndex.value;
  if (idx === null || idx < 0 || idx >= store.breedingCandidates.length) return null;
  return store.breedingCandidates[idx];
});

const comparisonMetrics = computed(() => {
  const p = labObs.value;
  const c = comparedCandidate.value?.observables;
  if (!p || !c) return [];
  return [
    {
      id: 'vit',
      label: 'Vitality',
      parentDisplay: `${Math.round(p.metabolic.vitality * 100)}%`,
      childDisplay: `${Math.round(c.metabolic.vitality * 100)}%`,
    },
    {
      id: 'height',
      label: 'Height',
      parentDisplay: `${Math.round(p.spatial.height * 100)}cm`,
      childDisplay: `${Math.round(c.spatial.height * 100)}cm`,
    },
    {
      id: 'cells',
      label: 'Cells',
      parentDisplay: `${p.spatial.cellCount}`,
      childDisplay: `${c.spatial.cellCount}`,
    },
    {
      id: 'novel',
      label: 'De Novo',
      parentDisplay: `${p.biochemistry.novelCount}`,
      childDisplay: `${c.biochemistry.novelCount}`,
    },
  ];
});

async function toggleCompareCandidate(idx) {
  if (comparedIndex.value === idx) {
    comparedIndex.value = null;
    return;
  }
  comparedIndex.value = idx;
  await nextTick();
  compareDrawerRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function adoptComparedCandidate(plantImmediately) {
  const cand = comparedCandidate.value;
  if (!cand) return;
  comparedIndex.value = null;
  store.adoptBredCandidate(cand, plantImmediately);
}

function setLabSpeed(spd) {
  labSpeed.value = spd;
  store.labMode = 'ontogenesis';
  inspect.value = false;
  autoGrow.value = true;
}

function toggleRun() {
  if (isRunning.value) {
    autoGrow.value = false;
    store.flushLabUi?.();
  } else {
    store.labMode = 'ontogenesis';
    inspect.value = false;
    autoGrow.value = true;
  }
}

function growOneStep() {
  store.labMode = 'ontogenesis';
  inspect.value = false;
  autoGrow.value = false;
  store.growLabSpecimen(1);
}

function restartSpecimen() {
  store.labMode = 'ontogenesis';
  inspect.value = false;
  store.regrowLabSpecimen();
}

function toggleInspect() {
  inspect.value = !inspect.value;
}

function selectSelfMutate() {
  wantCrossbreed.value = false;
  store.labMateNodeId = null;
}

function selectCrossbreed() {
  wantCrossbreed.value = true;
  if (!store.labMateNodeId && availableMates.value.length) {
    store.labMateNodeId = availableMates.value[0].nodeId;
  }
}

async function screenSeedlings() {
  if (!canBreed.value) return;
  inspect.value = false;
  if (store.generateLabBreedingBatch()) {
    await nextTick();
    resultsRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function onSwitchSpecimen(event) {
  const nodeId = event.target?.value;
  if (nodeId) store.openLineageInLab(nodeId);
}

watch(() => store.labMateNodeId, (val) => {
  if (val) wantCrossbreed.value = true;
});

watch(() => store.labActiveNodeId, () => {
  wantCrossbreed.value = Boolean(store.labMateNodeId);
});

watch(() => store.breedingCandidates, () => {
  comparedIndex.value = null;
});

watch(() => store.labFlowerRef, () => {
  cellId.value = 1;
  inspect.value = false;
  comparedIndex.value = null;
});

let pointerDownX = 0;
let pointerDownY = 0;
function onCanvasPointerDown(event) {
  pointerDownX = event.clientX;
  pointerDownY = event.clientY;
}

function pickCell(event) {
  if (!inspect.value || !flowerMesh || !store.labFlowerRef) return;
  const dx = event.clientX - pointerDownX;
  const dy = event.clientY - pointerDownY;
  if (dx * dx + dy * dy > 36) return;
  const rect = studioCanvasRef.value.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(
    new THREE.Vector2(
      ((event.clientX - rect.left) * 2) / rect.width - 1,
      1 - ((event.clientY - rect.top) * 2) / rect.height,
    ),
    camera,
  );
  const hit = ray.intersectObject(flowerMesh, false)[0];
  if (!hit || !hit.face) return;
  const vertices = flowerMesh.geometry.attributes.position;
  const cornerAttrs = [hit.face.a, hit.face.b, hit.face.c];
  const distances = cornerAttrs.map((attrIdx) =>
    new THREE.Vector3().fromBufferAttribute(vertices, attrIdx).distanceToSquared(hit.point),
  );
  const bestCorner = distances.indexOf(Math.min(...distances));
  const phys = store.labFlowerRef.physics;
  cellId.value =
    phys.indexToId[cornerAttrs[bestCorner]]
    ?? store.labFlowerRef.hypergraph.getFaceVertices(hit.faceIndex)[bestCorner];
}

// --- Dedicated 3D Close-Up Pedestal Renderer ---
let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let resizeObserver = null;
let rafId = 0;
let flowerMesh = null;
let wire = null;
let marker = null;
let bloomPoints = null;
let lastSignature = '';
let unfolded = true;
let easeFrames = 0;

function rebuildPedestalScene() {
  if (!scene) return;
  const dark = uiStore.theme === 'dark';
  scene.background = new THREE.Color(dark ? 0x161920 : 0xf4ede0);

  const oldPlinth = scene.getObjectByName('edenica-plinth');
  if (oldPlinth) scene.remove(oldPlinth);

  const plinth = new THREE.Group();
  plinth.name = 'edenica-plinth';

  const stoneMat = new THREE.MeshStandardMaterial({
    color: dark ? 0x2a2f3a : 0xe9dec9,
    roughness: 0.78,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: dark ? 0xd59f48 : 0x977647,
    roughness: 0.62,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x54897e,
    roughness: 0.18,
    transparent: true,
    opacity: 0.85,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x5c4734,
    roughness: 0.92,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  base.receiveShadow = true;
  plinth.add(base);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.06, 32), friezeMat);
  band.position.y = -0.04;
  plinth.add(band);

  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  plinth.add(waterRing);

  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  soilCore.receiveShadow = true;
  plinth.add(soilCore);

  plinth.scale.set(0.55, 1, 0.55);
  scene.add(plinth);
}

function syncStudioSpecimen(now, dt = 0) {
  if (!scene) return;
  const flw = store.labFlowerRef;
  if (!flw) return;

  const activeRate = isRunning.value ? labSpeed.value : 1;
  const lerp = growthProgress(flw, now, (2200 / labSpeed.value) * 0.95);
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}:${flw._stateMutationRev}`;
  const moved = flw.physics.relax(dt, compute, { rate: activeRate });
  if (sig === lastSignature && flowerMesh) {
    if (moved || !unfolded) easeFrames = 30;
    if (easeFrames > 0) {
      easeFrames--;
      updateTissuePositions(flw.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
    }
    unfolded = lerp >= 1;
    return;
  }
  lastSignature = sig;
  unfolded = lerp >= 1;

  const existingGeo = flowerMesh?.geometry;
  const existingPos = existingGeo?.getAttribute('position');
  const existingCol = existingGeo?.getAttribute('color');
  const existingIdx = existingGeo?.getIndex();
  const vFloats = Math.max(12, flw.hypergraph.vertexCount * 3);
  const cornerCount = flw.hypergraph.faceCount * 3;
  const canReuse = Boolean(
    existingPos && existingCol && existingIdx
    && existingPos.array.length >= vFloats
    && existingIdx.array.length >= cornerCount,
  );
  let targetPos = canReuse ? existingPos.array : null;
  let targetCol = canReuse ? existingCol.array : null;
  let targetIdx = canReuse ? existingIdx.array : null;
  if (!canReuse) {
    let vCap = Math.max(192, existingPos ? existingPos.array.length : 192);
    while (vCap < vFloats) vCap *= 2;
    let iCap = Math.max(384, existingIdx ? existingIdx.array.length : 384);
    while (iCap < cornerCount) iCap *= 2;
    targetPos = new Float32Array(vCap);
    targetCol = new Float32Array(vCap);
    targetIdx = new Uint16Array(iCap);
  } else if (cornerCount < targetIdx.length) {
    const prevDrawn = existingGeo.userData.lastIndexCount || 0;
    if (cornerCount < prevDrawn) targetIdx.fill(0, cornerCount, prevDrawn);
  }
  const buffers = flw.toIndexedRenderBuffers(lerp, {
    positions: targetPos,
    colors: targetCol,
    indices: targetIdx,
    skipPositions: true,
  });
  const activeVFloats = buffers.vertexCount * 3;
  const activeIndices = buffers.indexCount;
  flw.physics.displayProgress = growthEase(lerp);

  if (!flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.04,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    flowerMesh = new THREE.Mesh(geo, mat);
    flowerMesh.castShadow = true;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);
    wire = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: 0.6,
        color: 0xfff3cc,
      }),
    );
    wire.frustumCulled = false;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1;
    mat.polygonOffsetUnits = 1;
    marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.047, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffcb38, depthTest: false }),
    );
    marker.renderOrder = 2;
    bloomPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ size: 0.055, vertexColors: true, transparent: true, opacity: 0.9 }),
    );
    bloomPoints.visible = false;
    scene.add(wire, marker, bloomPoints);
  }

  let geo = flowerMesh.geometry;
  const topologySig = `${flw.id}:${flw.hypergraph.topologyRevision}`;
  if (!canReuse) {
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(targetPos, 3).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(targetCol, 3).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setIndex(new THREE.BufferAttribute(targetIdx, 1).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setDrawRange(0, activeIndices);
    nextGeo.userData.lastIndexCount = activeIndices;
    nextGeo.userData.topologySig = topologySig;
    flowerMesh.geometry = nextGeo;
    if (wire) wire.geometry = nextGeo;
    geo.dispose();
    geo = nextGeo;
  } else {
    geo.setDrawRange(0, activeIndices);
    geo.userData.lastIndexCount = activeIndices;
    const colAttr = geo.getAttribute('color');
    const idxAttr = geo.getIndex();
    if (activeVFloats < colAttr.array.length && colAttr.clearUpdateRanges) {
      colAttr.clearUpdateRanges();
      colAttr.addUpdateRange(0, activeVFloats);
    }
    colAttr.needsUpdate = true;
    if (geo.userData.topologySig !== topologySig) {
      if (activeIndices < idxAttr.array.length && idxAttr.clearUpdateRanges) {
        idxAttr.clearUpdateRanges();
        idxAttr.addUpdateRange(0, activeIndices);
      }
      idxAttr.needsUpdate = true;
      geo.userData.topologySig = topologySig;
    }
  }

  const n = buffers.bloomAnchors.length;
  if (n > 0) {
    const pGeo = bloomPoints.geometry;
    const bPosAttr = pGeo.getAttribute('position');
    const bColAttr = pGeo.getAttribute('color');
    const reuse = bPosAttr && bColAttr && bPosAttr.array.length === n * 3;
    const pArr = reuse ? bPosAttr.array : new Float32Array(n * 3);
    const cArr = reuse ? bColAttr.array : new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = buffers.bloomAnchors[i];
      pArr[i * 3] = a.x;
      pArr[i * 3 + 1] = a.y + 0.03;
      pArr[i * 3 + 2] = a.z;
      cArr[i * 3] = Math.min(1, a.r + 0.25);
      cArr[i * 3 + 1] = Math.min(1, a.g + 0.22);
      cArr[i * 3 + 2] = Math.min(1, a.b + 0.25);
    }
    if (!reuse) {
      pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    } else {
      bPosAttr.needsUpdate = true;
      bColAttr.needsUpdate = true;
    }
    pGeo.computeBoundingSphere();
    bloomPoints.userData.indices = buffers.bloomAnchors.map((a) => a.index);
    bloomPoints.visible = true;
  } else {
    bloomPoints.visible = false;
  }
  updateTissuePositions(flw.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
  easeFrames = 30;
}

function updateStudioSize() {
  if (!studioContainerRef.value || !renderer || !camera) return;
  const w = Math.max(64, studioContainerRef.value.clientWidth);
  const h = Math.max(64, studioContainerRef.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

watch(() => uiStore.theme, () => {
  rebuildPedestalScene();
  lastSignature = '';
});

onMounted(() => {
  const container = studioContainerRef.value;
  const canvas = studioCanvasRef.value;
  if (!container || !canvas) return;

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
  camera.position.set(1.35, 1.04, 1.45);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.29, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.1;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xfffaf0, 0xd8c3a3, 1.25));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.75);
  sun.position.set(3.5, 6, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xd9eff8, 0.5);
  rim.position.set(-3, 3, -3);
  scene.add(rim);

  rebuildPedestalScene();
  updateStudioSize();
  syncStudioSpecimen(performance.now());

  resizeObserver = new ResizeObserver(() => updateStudioSize());
  resizeObserver.observe(container);

  let previous = performance.now();
  let elapsed = 0;
  let growing = null;
  let lastLabHudMs = 0;
  const loop = (now) => {
    const dt = Math.min(0.08, (now - previous) / 1000);
    previous = now;
    if (growing !== store.labFlowerRef) {
      growing = store.labFlowerRef;
      elapsed = 0;
    }
    if (isRunning.value && store.labFlowerRef) {
      const interval = 2.2 / labSpeed.value;
      elapsed += dt;
      if (elapsed >= interval) {
        elapsed = Math.min(elapsed - interval, interval);
        const silentUi = labSpeed.value >= 4 && now - lastLabHudMs < 220;
        if (!silentUi) lastLabHudMs = now;
        store.growLabSpecimen(1, { silentUi });
      }
    } else {
      elapsed = 0;
    }
    rafId = requestAnimationFrame(loop);
    controls.update();
    syncStudioSpecimen(now, dt);
    if (wire && store.labFlowerRef) {
      wire.visible = marker.visible = inspect.value;
      if (inspect.value) {
        const physics = store.labFlowerRef.physics;
        const vIdx = physics._idToIdx
          ? physics._idToIdx[cellId.value]
          : (physics.idToIndex?.get(cellId.value) ?? -1);
        marker.visible = vIdx >= 0 && vIdx < physics.count;
        if (marker.visible) {
          marker.position.fromBufferAttribute(flowerMesh.geometry.attributes.position, vIdx);
        }
      }
    }
    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  compute.dispose();
  if (rafId) cancelAnimationFrame(rafId);
  if (resizeObserver) resizeObserver.disconnect();
  if (controls) controls.dispose();
  if (flowerMesh) {
    flowerMesh.geometry.dispose();
    flowerMesh.material.dispose();
    wire.material.dispose();
    marker.geometry.dispose();
    marker.material.dispose();
  }
  if (bloomPoints) {
    bloomPoints.geometry.dispose();
    bloomPoints.material.dispose();
  }
  if (renderer) renderer.dispose();
});
</script>

<style scoped>
.ed-goal-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.32rem 0.62rem;
  min-height: 30px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
  border: 1px solid var(--ed-border);
  cursor: pointer;
}

.ed-goal-pill--active {
  background: linear-gradient(135deg, var(--ed-emerald-tint) 0%, var(--ed-gold-tint) 100%);
  color: var(--ed-text);
  border-color: var(--ed-emerald);
}

.ed-best-match-card {
  border-color: var(--ed-gold) !important;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ed-gold) 45%, transparent), var(--ed-shadow);
}

.ed-comparing-card {
  border-color: var(--ed-emerald) !important;
}

.ed-best-match-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.12rem 0.45rem;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 800;
  background: linear-gradient(135deg, var(--ed-gold-tint) 0%, var(--ed-emerald-tint) 100%);
  color: var(--ed-gold-deep);
  border: 1px solid color-mix(in srgb, var(--ed-gold) 65%, var(--ed-emerald));
}

:global([data-theme='dark']) .ed-best-match-badge {
  color: var(--ed-gold-bright);
}

.ed-compare-drawer {
  border-color: color-mix(in srgb, var(--ed-emerald) 55%, var(--ed-gold));
}

.ed-compare-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  padding: 0.2rem 0.5rem;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ed-card-muted);
  color: var(--ed-text);
  border: 1px solid var(--ed-border);
  cursor: pointer;
}

.ed-compare-btn--active {
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
  border-color: var(--ed-emerald);
}
</style>
