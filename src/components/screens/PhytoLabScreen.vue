<template>
  <section
    class="fixed inset-x-0 top-[44px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto lg:overflow-hidden ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-7xl lg:h-full flex flex-col gap-2.5 sm:gap-3 p-2.5 sm:p-4 pb-24 lg:pb-4">
      <!-- Top Studio Header: Purpose + Active Spring Chemistry -->
      <header class="flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
        <div class="flex items-baseline gap-2 min-w-0">
          <h1 class="ed-title shrink-0">Phyto-Lab</h1>
          <span class="hidden sm:inline text-xs font-medium truncate" style="color: var(--ed-text-muted)">
            Artificial Selection &amp; Breeding Studio
          </span>
        </div>

        <button
          type="button"
          class="ed-card-muted px-2.5 py-1.5 min-h-[34px] inline-flex items-center gap-1.5 sm:gap-2 text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--ed-border-strong)] max-w-full min-w-0"
          title="Open Shrine in Garden to tune the spring chemistry feeding this specimen"
          @click="store.showShrine()"
        >
          <span
            class="inline-block h-2 w-2 rounded-full shrink-0"
            style="background: var(--ed-water)"
            aria-hidden="true"
          />
          <span class="truncate max-w-[38vw] sm:max-w-[220px]" style="color: var(--ed-text)">
            Spring: {{ activeSpringTitle }}
          </span>
          <span class="font-bold shrink-0 whitespace-nowrap" style="color: var(--ed-lapis)">
            Tune<span class="hidden sm:inline"> Shrine</span> ↗
          </span>
        </button>
      </header>

      <!-- Main Studio Split: Left Hero 3D Pedestal Stage / Right Selection & Breeding Workbench -->
      <div class="flex min-h-0 flex-col lg:grid lg:grid-cols-12 lg:flex-1 gap-3 sm:gap-4">
        <!-- LEFT COLUMN: Hero 3D Specimen Pedestal Stage -->
        <div class="ed-card relative flex flex-col overflow-hidden shrink-0 lg:col-span-6 lg:h-full">
          <!-- Stage Header Bar: Active Specimen Picker, + New Seed & Key Botanical Badges -->
          <div
            class="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 border-b shrink-0"
            style="border-color: var(--ed-border); background: var(--ed-surface)"
          >
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <select
                v-if="store.lineages.length"
                :value="store.labActiveNodeId"
                aria-label="Select active specimen"
                class="rounded-lg px-2 sm:px-2.5 py-1 min-h-[36px] text-xs font-bold outline-none cursor-pointer min-w-0 flex-1 max-w-[260px] truncate"
                style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                @change="onSwitchSpecimen($event)"
              >
                <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
                  G{{ lin.generation }} · {{ lin.name }}
                </option>
              </select>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[36px] shrink-0 whitespace-nowrap"
                title="Generate a brand-new random seed and open it on the pedestal"
                @click="store.createRandomSeed()"
              >
                + <span class="hidden sm:inline">New&nbsp;</span>Seed
              </button>
            </div>

            <div
              v-if="telemetry"
              class="flex items-center gap-1.5 text-xs font-mono-num shrink-0"
            >
              <span
                class="rounded-md px-1.5 sm:px-2 py-0.5 text-[11px] font-bold"
                style="background: var(--ed-emerald-tint); color: var(--ed-emerald); border: 1px solid color-mix(in srgb, var(--ed-emerald) 30%, transparent)"
                title="Overall botanical fitness score"
              >
                Fit {{ activeFitnessPct }}%
              </span>
              <span
                class="ed-pill-stone px-1.5 sm:px-2 py-0.5 text-[10.5px] sm:text-[11px]"
                title="Current biological age and living cell count"
              >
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
                <span>Inspect mode · Tap any part of the plant</span>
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
                v-else-if="telemetry"
                class="ed-surface rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                style="color: var(--ed-text-muted)"
              >
                {{ telemetry.formLabel }}
              </div>

              <div
                v-if="!inspect"
                class="hidden sm:block ed-surface rounded-lg px-2 py-1 text-[10.5px] font-medium"
                style="color: var(--ed-text-muted)"
              >
                Drag to rotate · Scroll to zoom
              </div>
            </div>

            <!-- Subtle Growth-Paused Indicator during Selection -->
            <div
              v-if="breeding && !inspect"
              class="pointer-events-none absolute bottom-2.5 left-2.5 ed-surface rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              style="color: var(--ed-text-muted)"
            >
              Growth paused while selecting · Press Play to resume
            </div>
          </div>

          <!-- Clean Botanical Cell Inspector Drawer (only when Inspect Cell is active) -->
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
                  {{ selectedCell.role }}
                </span>
                <span class="font-bold truncate">
                  Cell #{{ selectedCell.id }}
                </span>
              </div>
              <div class="flex items-center gap-2.5 text-[11px] font-mono-num shrink-0" style="color: var(--ed-text-muted)">
                <span>Age {{ selectedCell.age }}</span>
                <span>Turgor {{ selectedCell.turgor }}%</span>
                <span>Energy {{ selectedCell.energy }}%</span>
                <span class="hidden sm:inline">{{ selectedCell.neighbors }} links</span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="font-semibold mr-0.5" style="color: var(--ed-text-muted)">Pigments:</span>
              <span
                v-for="item in selectedCell.contents"
                :key="item.id"
                class="ed-card px-2 py-0.5 inline-flex items-center gap-1.5"
              >
                <i
                  class="h-2.5 w-2.5 rounded-full border border-black/15 shrink-0"
                  :style="{ background: item.color }"
                />
                <span class="font-semibold">{{ item.name }}</span>
                <span class="font-mono-num" style="color: var(--ed-text-muted)">×{{ item.amount }}</span>
              </span>
              <span v-if="!selectedCell.contents.length" style="color: var(--ed-text-muted)">
                No stored pigments yet
              </span>
            </div>
          </div>

          <!-- Unmistakable Bottom Pedestal Action Toolbar -->
          <div
            class="flex flex-wrap items-center gap-1.5 sm:gap-2 p-2 sm:p-2.5 border-t shrink-0"
            style="border-color: var(--ed-border); background: var(--ed-surface)"
          >
            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              :class="isRunning ? 'ed-btn-lapis' : ''"
              :aria-pressed="isRunning"
              :title="isRunning ? 'Pause automatic specimen growth' : 'Play automatic specimen growth'"
              @click="toggleRun"
            >
              <span>{{ isRunning ? '⏸ Pause' : '▶ Play' }}</span>
            </button>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              title="Grow specimen forward by 1 biological step"
              @click="growOneStep"
            >
              +1<span class="hidden sm:inline">&nbsp;Step</span>
            </button>

            <!-- Speed Selector (1x, 4x, 24x) -->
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
                :title="`Set lab growth speed to ${spd}×`"
                @click="setLabSpeed(spd)"
              >
                {{ spd }}×
              </button>
            </div>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              title="Reset specimen to age 0 and regrow from seed"
              @click="restartSpecimen"
            >
              Restart
            </button>

            <button
              type="button"
              class="ed-btn !px-2.5 !min-h-[36px] whitespace-nowrap"
              :class="inspect ? 'ed-btn-lapis' : ''"
              :aria-pressed="inspect"
              title="Toggle cell inspection mode to sample tissue pigments and turgor"
              @click="toggleInspect"
            >
              {{ inspect ? 'Exit Inspect' : 'Inspect' }}
            </button>

            <button
              type="button"
              class="ed-btn ed-btn-gold !px-3 !min-h-[36px] ml-auto whitespace-nowrap"
              title="Place this specimen into an empty grove in your Hanging Garden"
              @click="store.beginPlantingLineageInGarden()"
            >
              Plant<span class="hidden sm:inline">&nbsp;in Garden</span>
            </button>
          </div>
        </div>

        <!-- RIGHT COLUMN: Main Selection & Breeding Studio Workbench -->
        <div class="flex flex-col gap-3 lg:col-span-6 lg:h-full lg:overflow-y-auto ed-scroll-y lg:pr-0.5 pb-2">
          <!-- STEP 1: Parents, Mutation Controls & Primary Breed CTA -->
          <div class="ed-card p-2.5 sm:p-3.5 space-y-2.5 sm:space-y-3 shrink-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="ed-kicker">Step 1 · Configure Parents</div>
                <h2 class="font-display text-base sm:text-lg leading-tight">Selection &amp; Breeding</h2>
              </div>

              <!-- Self-Mutate vs Crossbreed Mode Switch -->
              <div
                class="ed-card-muted p-0.5 grid grid-cols-2 gap-0.5 w-full sm:w-auto"
                role="group"
                aria-label="Breeding method"
              >
                <button
                  type="button"
                  class="rounded-md px-2.5 py-1.5 min-h-[34px] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  :class="!wantCrossbreed ? 'ed-pill-lapis' : ''"
                  :style="wantCrossbreed ? { color: 'var(--ed-text-muted)' } : {}"
                  :aria-pressed="!wantCrossbreed"
                  title="Mutate the active specimen on its own into 4 variants"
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
                  title="Crossbreed the active specimen with a second parent from your library"
                  @click="selectCrossbreed"
                >
                  Crossbreed (2)
                </button>
              </div>
            </div>

            <!-- Parent Pair Cards -->
            <div class="grid gap-2" :class="wantCrossbreed ? 'sm:grid-cols-2' : 'grid-cols-1'">
              <!-- Parent A (Current Specimen on 3D Stage) -->
              <div
                class="ed-card-muted px-2.5 py-2 flex items-center justify-between gap-2"
                style="border-left: 3px solid var(--ed-emerald)"
              >
                <div class="min-w-0">
                  <div class="ed-kicker">Parent A · On Stage</div>
                  <div class="truncate text-xs font-bold mt-0.5">
                    G{{ activeGeneration }} · {{ activeSpecimenName }}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <div v-if="activeSwatches.length" class="flex items-center -space-x-1">
                    <span
                      v-for="sw in activeSwatches"
                      :key="sw.id"
                      class="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                      :style="{ background: sw.css }"
                      :title="sw.name"
                    />
                  </div>
                  <span
                    class="rounded px-1.5 py-0.5 text-[11px] font-bold font-mono-num"
                    style="background: var(--ed-card); color: var(--ed-emerald); border: 1px solid var(--ed-border)"
                  >
                    {{ activeFitnessPct }}%
                  </span>
                </div>
              </div>

              <!-- Parent B (Optional Cross Mate) -->
              <div
                v-if="wantCrossbreed"
                class="ed-card-muted px-2.5 py-2 flex flex-col justify-center gap-1"
                style="border-left: 3px solid var(--ed-gold)"
              >
                <div class="ed-kicker">Parent B · Mate</div>
                <select
                  v-if="availableMates.length"
                  v-model="store.labMateNodeId"
                  aria-label="Select second parent for crossbreeding"
                  class="rounded-md px-2 py-1 text-xs font-bold outline-none w-full cursor-pointer"
                  style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                >
                  <option
                    v-for="mate in availableMates"
                    :key="mate.nodeId"
                    :value="mate.nodeId"
                  >
                    G{{ mate.generation }} · {{ mate.name }}
                  </option>
                </select>
                <div v-else class="flex items-center justify-between gap-2 text-[11px]" style="color: var(--ed-text-muted)">
                  <span>Need a 2nd specimen in Library</span>
                  <button
                    type="button"
                    class="font-bold underline shrink-0 cursor-pointer"
                    style="color: var(--ed-lapis)"
                    @click="store.createRandomSeed()"
                  >
                    + New Seed
                  </button>
                </div>
              </div>
            </div>

            <!-- Selection Goal Preset Strip -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-bold">Selection Goal</span>
                <span class="text-[11px] truncate" style="color: var(--ed-text-muted)">
                  Crowns top seedling match
                </span>
              </div>
              <div
                class="flex flex-wrap items-center gap-1.5 pb-0.5"
                role="radiogroup"
                aria-label="Selection breeding goal"
              >
                <button
                  v-for="goal in SELECTION_GOALS"
                  :key="goal.id"
                  type="button"
                  role="radio"
                  :aria-checked="selectedGoal === goal.id"
                  class="ed-goal-pill shrink-0 whitespace-nowrap"
                  :class="{ 'ed-goal-pill--active': selectedGoal === goal.id }"
                  :title="goal.summary"
                  @click="selectedGoal = goal.id"
                >
                  <span aria-hidden="true">{{ goal.icon }}</span>
                  <span>{{ goal.label }}</span>
                </button>
              </div>
              <div
                v-if="activeGoalHint"
                class="flex flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-[11px]"
                style="background: var(--ed-card-muted); border: 1px solid var(--ed-border); color: var(--ed-text-muted)"
              >
                <span class="min-w-0 leading-snug">{{ activeGoalHint.text }}</span>
                <button
                  v-if="activeGoalHint.actionLabel"
                  type="button"
                  class="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold cursor-pointer transition-colors"
                  style="background: var(--ed-emerald-tint); color: var(--ed-emerald); border: 1px solid color-mix(in srgb, var(--ed-emerald) 35%, transparent)"
                  @click="applyGoalHintAction(activeGoalHint)"
                >
                  {{ activeGoalHint.actionLabel }}
                </button>
              </div>
            </div>

            <!-- Mutation Step Selector -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold">Mutation Step</span>
                <span class="text-[11px]" style="color: var(--ed-text-muted)">
                  How far offspring diverge from parent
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
                  <div class="text-xs font-bold leading-tight">{{ opt.label }}</div>
                  <div class="text-[10.5px] leading-tight mt-0.5 truncate" style="color: var(--ed-text-muted)">
                    {{ opt.hint }}
                  </div>
                </button>
              </div>
            </div>

            <!-- Tactile Trait Lock & Chemistry Chips -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs gap-2">
                <span class="font-bold">Trait Locks</span>
                <span class="text-[11px] truncate" style="color: var(--ed-text-muted)">
                  Tap to lock or drift traits
                </span>
              </div>
              <div class="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  class="ed-build-card px-2 py-1.5 min-h-[48px] flex flex-col justify-between gap-0.5 text-left min-w-0"
                  :class="store.breeding.lockShape ? 'ed-build-card-active' : ''"
                  :aria-pressed="store.breeding.lockShape"
                  title="Preserve the parent's silhouette and mesh architecture"
                  @click="store.breeding.lockShape = !store.breeding.lockShape"
                >
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="text-xs leading-none" aria-hidden="true">🔒</span>
                    <span
                      class="text-[10px] font-bold leading-none"
                      :style="{ color: store.breeding.lockShape ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                    >
                      {{ store.breeding.lockShape ? 'ON' : 'OFF' }}
                    </span>
                  </div>
                  <span class="text-[11px] sm:text-xs font-bold leading-tight truncate w-full">Lock Shape</span>
                </button>

                <button
                  type="button"
                  class="ed-build-card px-2 py-1.5 min-h-[48px] flex flex-col justify-between gap-0.5 text-left min-w-0"
                  :class="store.breeding.lockColor ? 'ed-build-card-active' : ''"
                  :aria-pressed="store.breeding.lockColor"
                  title="Keep the parent's current pigment palette"
                  @click="store.breeding.lockColor = !store.breeding.lockColor"
                >
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="text-xs leading-none" aria-hidden="true">🎨</span>
                    <span
                      class="text-[10px] font-bold leading-none"
                      :style="{ color: store.breeding.lockColor ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                    >
                      {{ store.breeding.lockColor ? 'ON' : 'OFF' }}
                    </span>
                  </div>
                  <span class="text-[11px] sm:text-xs font-bold leading-tight truncate w-full">Lock Color</span>
                </button>

                <button
                  type="button"
                  class="ed-build-card px-2 py-1.5 min-h-[48px] flex flex-col justify-between gap-0.5 text-left min-w-0"
                  :class="store.breeding.mutateChemistry ? 'ed-build-card-active' : ''"
                  :aria-pressed="store.breeding.mutateChemistry"
                  title="Allow offspring to adapt to slightly shifted spring compounds"
                  @click="store.breeding.mutateChemistry = !store.breeding.mutateChemistry"
                >
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span class="text-xs leading-none" aria-hidden="true">⚗️</span>
                    <span
                      class="text-[10px] font-bold leading-none"
                      :style="{ color: store.breeding.mutateChemistry ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                    >
                      {{ store.breeding.mutateChemistry ? 'ON' : 'OFF' }}
                    </span>
                  </div>
                  <span class="text-[11px] sm:text-xs font-bold leading-tight truncate w-full">Drift Chem</span>
                </button>
              </div>
            </div>

            <!-- Prominent Primary CTA -->
            <button
              type="button"
              class="ed-btn ed-btn-lapis w-full !py-2.5 !min-h-[44px] flex items-center justify-center gap-2"
              :disabled="!canBreed"
              @click="screenSeedlings"
            >
              <span class="font-bold">
                {{ store.breedingCandidates.length ? 'Breed New Batch ↻' : 'Breed 4 Offspring' }}
              </span>
              <span
                class="rounded-md px-1.5 py-0.5 text-[11px] font-mono-num font-bold"
                style="background: rgba(0, 0, 0, 0.16)"
              >
                → 4 × G{{ nextOffspringGeneration }}
              </span>
            </button>
          </div>

          <!-- STEP 2: 4-Offspring Selection Grid -->
          <div ref="resultsRef" class="space-y-2 scroll-mt-3">
            <div class="flex items-center justify-between gap-2 px-0.5">
              <div>
                <div class="ed-kicker">Compare &amp; Select</div>
                <h2 class="font-display text-lg leading-tight">
                  {{ store.breedingCandidates.length ? 'Choose Your Next Generation' : '4-Offspring Selection Tray' }}
                </h2>
              </div>
              <span
                v-if="store.breedingCandidates.length"
                class="ed-pill-stone px-2 py-0.5 text-[11px] font-mono-num shrink-0"
              >
                {{ store.breedingCandidates.length }} grown · G{{ store.breedingCandidates[0]?.generation }}
              </span>
            </div>

            <!-- Empty State Prompt -->
            <div
              v-if="!store.breedingCandidates.length"
              class="ed-card p-4 sm:p-5 text-center space-y-2.5"
              style="border-style: dashed; border-color: var(--ed-border-strong)"
            >
              <div class="text-xs font-semibold leading-relaxed max-w-md mx-auto" style="color: var(--ed-text)">
                Choose <strong>1 parent</strong> to mutate or <strong>2 parents</strong> to crossbreed above, then click
                <strong>Breed 4 Offspring</strong> to compare seedlings side by side.
              </div>
              <div class="flex flex-wrap items-center justify-center gap-2 text-[11px]" style="color: var(--ed-text-muted)">
                <span class="ed-card-muted px-2 py-0.5">1. Pick parent &amp; locks</span>
                <span>→</span>
                <span class="ed-card-muted px-2 py-0.5">2. Breed 4 seedlings</span>
                <span>→</span>
                <span class="ed-card-muted px-2 py-0.5">3. Keep to evolve or Plant</span>
              </div>
            </div>

            <!-- Inline Side-by-Side Parent vs Offspring Comparison Drawer -->
            <div
              v-if="comparedCandidate"
              ref="compareDrawerRef"
              class="ed-card ed-compare-drawer p-2.5 sm:p-3.5 space-y-2.5 sm:space-y-3 scroll-mt-3"
            >
              <!-- Drawer Header -->
              <div class="flex items-center justify-between gap-2 min-w-0">
                <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span class="ed-kicker shrink-0">Parent vs Offspring</span>
                  <span
                    v-if="comparedIndex === bestCandidateIndex"
                    class="ed-best-match-badge shrink-0"
                  >
                    ★ Best Match
                  </span>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <div
                    v-if="store.breedingCandidates.length > 1"
                    class="hidden sm:inline-flex items-center rounded-lg p-0.5 border"
                    style="background: var(--ed-card-muted); border-color: var(--ed-border)"
                    role="group"
                    aria-label="Switch compared offspring"
                  >
                    <button
                      v-for="(cItem, cIdx) in store.breedingCandidates"
                      :key="'cmp-tab-' + cIdx"
                      type="button"
                      class="rounded px-1.5 py-0.5 text-[10.5px] font-bold font-mono-num cursor-pointer transition-colors"
                      :class="comparedIndex === cIdx ? 'ed-pill-lapis' : ''"
                      :style="comparedIndex !== cIdx ? { color: 'var(--ed-text-muted)' } : {}"
                      :title="`Compare #${cIdx + 1}: ${cItem.flower.name}`"
                      @click="comparedIndex = cIdx"
                    >
                      #{{ cIdx + 1 }}
                    </button>
                  </div>
                  <button
                    type="button"
                    class="ed-btn ed-btn-sm !px-2 !min-h-[30px]"
                    aria-label="Close side-by-side comparison"
                    @click="comparedIndex = null"
                  >
                    Close ×
                  </button>
                </div>
              </div>

              <!-- Side-by-Side Interactive 3D Pedestals -->
              <div class="grid grid-cols-2 gap-2 sm:gap-3">
                <!-- Left: Current Parent -->
                <div class="ed-card-muted p-1.5 sm:p-2 space-y-1.5 min-w-0">
                  <div class="flex items-center justify-between gap-1 min-w-0">
                    <span
                      class="rounded px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider shrink-0"
                      style="background: var(--ed-card); color: var(--ed-text-muted); border: 1px solid var(--ed-border)"
                    >
                      Parent
                    </span>
                    <span class="text-[10.5px] font-bold font-mono-num shrink-0" style="color: var(--ed-text-muted)">
                      G{{ activeGeneration }}
                    </span>
                  </div>
                  <div class="truncate text-[11.5px] sm:text-xs font-extrabold">
                    {{ activeSpecimenName }}
                  </div>
                  <div class="h-28 sm:h-36 w-full">
                    <SpecimenMiniPreview
                      class="h-full w-full"
                      :flower="store.labFlowerRef"
                      :revision="store.simRevision"
                      :pixel-width="260"
                      :pixel-height="180"
                      :auto-rotate="true"
                      :allow-drag="true"
                      interactive
                    />
                  </div>
                </div>

                <!-- Right: Selected Offspring -->
                <div
                  class="ed-card-muted p-1.5 sm:p-2 space-y-1.5 min-w-0"
                  style="border-color: color-mix(in srgb, var(--ed-emerald) 45%, var(--ed-border))"
                >
                  <div class="flex items-center justify-between gap-1 min-w-0">
                    <span
                      class="rounded px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider shrink-0"
                      style="background: var(--ed-emerald-tint); color: var(--ed-emerald); border: 1px solid color-mix(in srgb, var(--ed-emerald) 35%, transparent)"
                    >
                      Offspring
                    </span>
                    <span class="text-[10.5px] font-bold font-mono-num shrink-0" style="color: var(--ed-emerald)">
                      G{{ comparedCandidate.generation }}
                    </span>
                  </div>
                  <div class="truncate text-[11.5px] sm:text-xs font-extrabold">
                    {{ comparedCandidate.flower.name }}
                  </div>
                  <div class="h-28 sm:h-36 w-full">
                    <SpecimenMiniPreview
                      class="h-full w-full"
                      :flower="comparedCandidate.flower"
                      :revision="(comparedIndex ?? 0) + 100"
                      :pixel-width="260"
                      :pixel-height="180"
                      :auto-rotate="true"
                      :allow-drag="true"
                      interactive
                    />
                  </div>
                </div>
              </div>

              <!-- Side-by-Side Metric Comparison Bars with +/- Deltas -->
              <div class="space-y-2 pt-0.5">
                <div
                  v-for="metric in comparisonMetrics"
                  :key="metric.id"
                  class="space-y-1"
                >
                  <div class="flex items-center justify-between gap-2 text-[11px] min-w-0">
                    <span class="font-bold truncate">{{ metric.label }}</span>
                    <div class="flex items-center gap-1.5 font-mono-num shrink-0">
                      <span style="color: var(--ed-text-muted)">{{ metric.parentDisplay }}</span>
                      <span class="opacity-55" aria-hidden="true">→</span>
                      <span class="font-bold">{{ metric.childDisplay }}</span>
                      <span
                        class="rounded px-1 py-0.5 text-[10px] font-bold leading-none"
                        :style="metricDeltaStyle(metric.deltaRaw)"
                      >
                        {{ metric.deltaDisplay }}
                      </span>
                    </div>
                  </div>
                  <div class="space-y-0.5">
                    <div
                      class="h-1.5 w-full rounded-full overflow-hidden"
                      style="background: color-mix(in srgb, var(--ed-text-muted) 16%, transparent)"
                      :title="`Parent ${metric.label}: ${metric.parentDisplay}`"
                    >
                      <div
                        class="h-full rounded-full transition-all duration-300"
                        :style="{
                          width: `${metric.parentPct}%`,
                          background: 'color-mix(in srgb, var(--ed-text-muted) 62%, transparent)',
                        }"
                      />
                    </div>
                    <div
                      class="h-1.5 w-full rounded-full overflow-hidden"
                      style="background: color-mix(in srgb, var(--ed-text-muted) 16%, transparent)"
                      :title="`Offspring ${metric.label}: ${metric.childDisplay}`"
                    >
                      <div
                        class="h-full rounded-full transition-all duration-300"
                        :style="{
                          width: `${metric.childPct}%`,
                          background: metricBarColor(metric.deltaRaw),
                        }"
                      />
                    </div>
                  </div>
                </div>

                <!-- Pigment Swatches Comparison Row -->
                <div
                  class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px]"
                  style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
                >
                  <span class="font-bold shrink-0">Pigment Swatches</span>
                  <div class="flex items-center gap-2 min-w-0 flex-wrap justify-end">
                    <div class="flex items-center gap-1" title="Parent pigments">
                      <span
                        v-for="sw in activeSwatches"
                        :key="'cmp-p-' + sw.id"
                        class="inline-block h-3 w-3 rounded-full border border-black/20"
                        :style="{ background: sw.css }"
                        :title="`Parent: ${sw.name}`"
                      />
                      <span v-if="!activeSwatches.length" class="text-[10px]" style="color: var(--ed-text-muted)">—</span>
                    </div>
                    <span class="text-[10px] font-bold opacity-60" aria-hidden="true">→</span>
                    <div class="flex items-center gap-1" title="Offspring pigments">
                      <span
                        v-for="sw in comparedSwatches"
                        :key="'cmp-c-' + sw.id"
                        class="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                        :style="{ background: sw.css }"
                        :title="`Offspring: ${sw.name}`"
                      />
                      <span v-if="!comparedSwatches.length" class="text-[10px]" style="color: var(--ed-text-muted)">—</span>
                    </div>
                    <span
                      v-if="comparedPigmentNote"
                      class="ed-chip ed-chip-gold !text-[10px] !py-0 !px-1.5"
                    >
                      {{ comparedPigmentNote }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Direct 1-Tap Actions inside Comparison Drawer -->
              <div class="grid grid-cols-2 sm:flex sm:items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  class="ed-btn !py-1.5 !px-2.5 !min-h-[36px] !text-[12px] w-full sm:flex-1 whitespace-nowrap"
                  title="Save offspring to Library and load onto the 3D stage"
                  @click="adoptComparedCandidate(false)"
                >
                  Keep &amp; Inspect
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !py-1.5 !px-2.5 !min-h-[36px] !text-[12px] w-full sm:flex-1 whitespace-nowrap"
                  title="Save offspring to Library and plant directly into your Garden"
                  @click="adoptComparedCandidate(true)"
                >
                  Keep &amp; Plant
                </button>
                <button
                  type="button"
                  class="ed-btn !py-1.5 !px-2.5 !min-h-[36px] !text-[12px] col-span-2 sm:col-span-1 sm:w-auto whitespace-nowrap"
                  @click="comparedIndex = null"
                >
                  Close ×
                </button>
              </div>
            </div>

            <!-- Populated 2x2 Offspring Comparison Cards -->
            <div v-if="store.breedingCandidates.length" class="grid grid-cols-2 gap-2 sm:gap-2.5">
              <article
                v-for="(cand, idx) in store.breedingCandidates"
                :key="cand.genotypeHex.slice(0, 24) + idx"
                class="ed-card p-2 sm:p-2.5 flex flex-col gap-1.5 sm:gap-2 min-w-0 transition-all hover:border-[var(--ed-border-strong)]"
                :class="{
                  'ed-best-match-card': idx === bestCandidateIndex,
                  'ed-comparing-card': idx === comparedIndex,
                }"
              >
                <!-- Top Goal Crown / Goal Metric Strip -->
                <div
                  v-if="idx === bestCandidateIndex || selectedGoal !== 'balanced'"
                  class="flex items-center justify-between gap-1 min-w-0"
                >
                  <span
                    v-if="idx === bestCandidateIndex"
                    class="ed-best-match-badge truncate"
                    :title="`Top candidate for ${activeGoalObj.label}`"
                  >
                    ★ Best Match
                  </span>
                  <span v-else class="text-[9.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
                    #{{ idx + 1 }}
                  </span>
                  <span
                    v-if="candGoalCallout(cand)"
                    class="text-[9.5px] sm:text-[10px] font-bold font-mono-num shrink-0"
                    :style="{ color: idx === bestCandidateIndex ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                  >
                    {{ candGoalCallout(cand) }}
                  </span>
                </div>

                <!-- Offspring Header: Name, Gen, Fitness % & Delta -->
                <div class="flex items-start justify-between gap-1">
                  <div class="min-w-0">
                    <div class="truncate text-[11.5px] sm:text-xs font-extrabold">{{ cand.flower.name }}</div>
                    <div class="text-[10.5px] sm:text-[11px] truncate" style="color: var(--ed-text-muted)">
                      G{{ cand.generation }} · {{ cand.summary.formLabel }}
                    </div>
                  </div>
                  <div class="flex flex-col items-end gap-0.5 shrink-0 font-mono-num">
                    <span
                      class="rounded-md px-1.5 py-0.5 text-[10.5px] sm:text-[11px] font-bold leading-none"
                      style="background: var(--ed-card-muted); color: var(--ed-lapis); border: 1px solid var(--ed-border)"
                    >
                      {{ candFitnessPct(cand) }}%
                    </span>
                    <span
                      v-if="candFitnessDelta(cand) !== null"
                      class="text-[9.5px] sm:text-[10px] font-bold leading-none"
                      :style="{ color: deltaColor(candFitnessDelta(cand)) }"
                      title="Fitness change compared to active parent"
                    >
                      {{ formatDelta(candFitnessDelta(cand)) }}
                    </span>
                  </div>
                </div>

                <!-- Offspring Interactive 3D Visual Preview -->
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

                <!-- Dominant Pigment Swatches & Distinctive Trait Tags -->
                <div class="flex items-center justify-between gap-1 min-h-[18px] min-w-0">
                  <div class="flex items-center gap-1 shrink-0">
                    <span
                      v-for="sw in candSwatches(cand)"
                      :key="sw.id"
                      class="inline-block h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full border border-black/20"
                      :style="{ background: sw.css }"
                      :title="sw.name"
                    />
                  </div>
                  <div class="flex flex-wrap justify-end gap-1 min-w-0">
                    <span
                      v-for="tag in candTraitTags(cand)"
                      :key="tag"
                      class="rounded px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-semibold truncate max-w-[92px] sm:max-w-[110px]"
                      style="background: var(--ed-card-muted); color: var(--ed-text-muted)"
                    >
                      {{ tag }}
                    </span>
                  </div>
                </div>

                <!-- Side-by-Side Compare Toggle -->
                <button
                  type="button"
                  class="ed-compare-btn w-full"
                  :class="{ 'ed-compare-btn--active': comparedIndex === idx }"
                  :aria-pressed="comparedIndex === idx"
                  title="Compare this seedling side by side against the current parent"
                  @click="toggleCompareCandidate(idx)"
                >
                  {{ comparedIndex === idx ? '⇄ Comparing' : '⇄ Compare' }}
                </button>

                <!-- Unmistakable Actions: Keep & Inspect / Keep & Plant -->
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5 mt-auto pt-0.5">
                  <button
                    type="button"
                    class="ed-btn !py-1.5 !px-2 !min-h-[36px] !text-[11.5px] sm:!text-[12.5px] w-full whitespace-nowrap"
                    title="Save to Library and load onto the 3D stage to inspect or breed the next generation"
                    @click="store.adoptBredCandidate(cand, false)"
                  >
                    Keep &amp; Inspect
                  </button>
                  <button
                    type="button"
                    class="ed-btn ed-btn-lapis !py-1.5 !px-2 !min-h-[36px] !text-[11.5px] sm:!text-[12.5px] w-full whitespace-nowrap"
                    title="Save to Library and plant directly into your Garden"
                    @click="store.adoptBredCandidate(cand, true)"
                  >
                    Keep &amp; Plant
                  </button>
                </div>
              </article>
            </div>
          </div>

          <!-- Compact Collapsible Specimen Botanical Summary -->
          <div v-if="telemetry" class="ed-card overflow-hidden shrink-0">
            <button
              type="button"
              class="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
              :aria-expanded="detailsOpen"
              @click="detailsOpen = !detailsOpen"
            >
              <div class="min-w-0">
                <div class="ed-kicker">Active Specimen Summary</div>
                <div class="text-xs font-bold truncate mt-0.5">
                  {{ telemetry.formLabel }} · Fit {{ activeFitnessPct }}%
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <div v-if="activeSwatches.length" class="hidden sm:flex items-center -space-x-1">
                  <span
                    v-for="sw in activeSwatches"
                    :key="sw.id"
                    class="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                    :style="{ background: sw.css }"
                    :title="sw.name"
                  />
                </div>
                <span class="text-xs font-bold" style="color: var(--ed-lapis)">
                  {{ detailsOpen ? 'Hide ▴' : 'Details ▾' }}
                </span>
              </div>
            </button>

            <div
              v-if="detailsOpen"
              class="px-3 pb-3 pt-2.5 border-t space-y-3"
              style="border-color: var(--ed-border)"
            >
              <!-- Fitness Breakdown -->
              <div class="grid grid-cols-2 gap-2.5">
                <div v-for="bar in fitnessBars" :key="bar.label">
                  <div class="flex items-center justify-between text-[11px] font-bold mb-1">
                    <span>{{ bar.label }}</span>
                    <span class="font-mono-num">{{ Math.round(bar.value * 100) }}%</span>
                  </div>
                  <div class="h-1.5 w-full rounded-full overflow-hidden" style="background: rgba(150, 124, 90, 0.2)">
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :style="{ width: `${Math.round(bar.value * 100)}%`, background: bar.color }"
                    />
                  </div>
                </div>
              </div>

              <!-- Morphology Dimensions -->
              <div v-if="telemetry.span" class="grid grid-cols-3 gap-1.5 text-center">
                <div class="ed-card-muted py-1.5 px-2">
                  <div class="ed-kicker">Height</div>
                  <div class="text-xs font-bold font-mono-num mt-0.5">{{ telemetry.span.height }}</div>
                </div>
                <div class="ed-card-muted py-1.5 px-2">
                  <div class="ed-kicker">Spread</div>
                  <div class="text-xs font-bold font-mono-num mt-0.5">{{ telemetry.span.radius }}</div>
                </div>
                <div class="ed-card-muted py-1.5 px-2">
                  <div class="ed-kicker">Cascade</div>
                  <div class="text-xs font-bold font-mono-num mt-0.5">{{ telemetry.span.cascade }}</div>
                </div>
              </div>

              <!-- Synthesized Tissue Pigments -->
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-bold">Tissue Pigments</span>
                  <button
                    type="button"
                    class="text-[11px] font-bold underline cursor-pointer"
                    style="color: var(--ed-lapis)"
                    @click="store.showShrine()"
                  >
                    Tune Shrine ↗
                  </button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <div
                    v-for="mol in telemetry.spectrum"
                    :key="mol.id"
                    class="ed-card-muted px-2 py-1 flex items-center gap-1.5 text-[11px]"
                  >
                    <span
                      class="inline-block h-3 w-3 rounded-full border border-black/15 shrink-0"
                      :style="{ background: rgbToCss(mol.rgb) }"
                    />
                    <span class="font-bold">{{ mol.name }}</span>
                    <span class="font-mono-num text-[10px]" style="color: var(--ed-text-muted)">
                      {{ mol.formula }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { createIdleCompute } from '../../flower/idleCompute.js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../diorama/tissueMotion.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const compute = createIdleCompute();
const store = useStore();
const uiStore = useUiStore();

const studioContainerRef = ref(null);
const studioCanvasRef = ref(null);
const resultsRef = ref(null);
const compareDrawerRef = ref(null);

const SELECTION_GOALS = [
  { id: 'balanced', icon: '✦', label: 'Balanced', summary: 'Prioritizes overall ecological fitness & vitality' },
  { id: 'taller', icon: '↑', label: 'Taller', summary: 'Prioritizes vertical stem height & upright silhouette' },
  { id: 'lush', icon: '❀', label: 'Lush Crown', summary: 'Prioritizes foliage face count, canopy spread & structure' },
  { id: 'vivid', icon: '◈', label: 'Vivid Contrast', summary: 'Prioritizes pigment diversity & floral chromatic contrast' },
  { id: 'pollen', icon: '✿', label: 'Rich Pollen', summary: 'Prioritizes pollinator pollen export & floral yield' },
];

const selectedGoal = ref('balanced');
const comparedIndex = ref(null);

const activeGoalObj = computed(() =>
  SELECTION_GOALS.find((g) => g.id === selectedGoal.value) || SELECTION_GOALS[0],
);

const activeGoalHint = computed(() => {
  const b = store.breeding;
  switch (selectedGoal.value) {
    case 'taller':
      if (b.lockShape) {
        return {
          text: 'Tip: Shape is locked — unlock it to explore taller stem silhouettes.',
          actionLabel: 'Unlock Shape',
          apply: () => { store.breeding.lockShape = false; },
        };
      }
      if (!b.lockColor) {
        return {
          text: 'Focus on height: optionally lock color to preserve your current palette.',
          actionLabel: 'Lock Color',
          apply: () => { store.breeding.lockColor = true; },
        };
      }
      return { text: 'Ranking offspring by vertical stem reach & upright profile.' };
    case 'lush':
      if (b.lockShape) {
        return {
          text: 'Tip: Unlock Shape so foliage faces and canopy spread can expand.',
          actionLabel: 'Unlock Shape',
          apply: () => { store.breeding.lockShape = false; },
        };
      }
      return { text: 'Ranking offspring by foliage face density, spread & structure.' };
    case 'vivid':
      if (b.lockColor) {
        return {
          text: 'Tip: Color is locked — unlock it to evolve richer floral contrast.',
          actionLabel: 'Unlock Color',
          apply: () => { store.breeding.lockColor = false; },
        };
      }
      if (!b.mutateChemistry) {
        return {
          text: 'Tip: Drift Chem unlocks fresh pigment compounds alongside color shifts.',
          actionLabel: 'Enable Drift',
          apply: () => { store.breeding.mutateChemistry = true; },
        };
      }
      return { text: 'Ranking offspring by pigment diversity, saturation & contrast.' };
    case 'pollen':
      if (!b.mutateChemistry) {
        return {
          text: 'Tip: Drift Chem can help seedlings discover higher pollen export.',
          actionLabel: 'Enable Drift',
          apply: () => { store.breeding.mutateChemistry = true; },
        };
      }
      return { text: 'Ranking offspring by pollinator pollen export & vigor.' };
    default:
      return null;
  }
});

function applyGoalHintAction(hint) {
  if (typeof hint?.apply === 'function') hint.apply();
}

const telemetry = computed(() => store.labTelemetry);
const inspect = ref(false);
const breeding = computed(() => store.labMode === 'breed');
const autoGrow = ref(true);
const LAB_SPEEDS = [1, 4, 24];
const labSpeed = ref(1);
const isRunning = computed(() => autoGrow.value && !inspect.value && !breeding.value);
const cellId = ref(1);
const detailsOpen = ref(false);

const wantCrossbreed = ref(Boolean(store.labMateNodeId));

const strideOptions = [
  { id: 'refine', label: 'Subtle', hint: 'Fine-tune form' },
  { id: 'explore', label: 'Balanced', hint: 'Steady evolution' },
  { id: 'wild', label: 'Bold', hint: 'Wild leaps' },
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

const activeFitnessPct = computed(() =>
  Math.round((telemetry.value?.fitness?.score || 0) * 100),
);

const activeSpringTitle = computed(() => {
  void store.simRevision;
  return store.labFlowerRef?.context?.title || store.activeShrineContext?.title || 'Aqueduct Spring';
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

function rgbToCss(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return '#6f8f6b';
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

const activeSwatches = computed(() =>
  (telemetry.value?.spectrum || []).slice(0, 4).map((mol) => ({
    id: mol.id,
    name: mol.name,
    css: rgbToCss(mol.rgb),
  })),
);

const fitnessBars = computed(() => {
  const f = telemetry.value?.fitness;
  if (!f) return [];
  return [
    { label: 'Light', value: f.solarCapture || 0, color: '#d49a3c' },
    { label: 'Hydration', value: f.hydraulicBalance || 0, color: '#355f9c' },
    { label: 'Structure', value: f.structuralIntegrity || 0, color: '#3a874c' },
    { label: 'Pollen', value: f.pollenExport || 0, color: '#c46d52' },
  ];
});

function describeCellRole(cell) {
  if (cell.id === 0) return 'Root Base';
  const app = cell.getAppearance();
  if (app.luminescence >= 0.2) return 'Luminous Petal';
  if (cell.lignification >= 0.56) return 'Woody Stem';
  if ((cell.state8?.[5] || 0) >= 0.78) return 'Growing Tip';
  if (cell.lightExposure >= 0.62 && cell.turgor >= 0.48) return 'Canopy Leaf';
  return 'Vascular Tissue';
}

const selectedCell = computed(() => {
  void store.simRevision;
  const plant = store.labFlowerRef;
  const cell = plant?.cells.get(cellId.value);
  if (!cell) return null;
  return {
    id: cell.id,
    role: describeCellRole(cell),
    age: cell.age,
    neighbors: plant.hypergraph.degree(cell.id),
    energy: Math.round(cell.energy * 100),
    turgor: Math.round(cell.turgor * 100),
    contents: [...cell.chemicals.values()]
      .sort((a, b) => b.amount - a.amount)
      .map(({ chemical, amount }) => ({
        id: chemical.id,
        name: chemical.name,
        amount: Number(amount.toPrecision(2)),
        color: new THREE.Color(...chemical.optics.rgb).getStyle(),
      })),
  };
});

function candFitnessPct(cand) {
  return Math.round((cand?.summary?.fitness?.score || 0) * 100);
}

function candFitnessDelta(cand) {
  const parentScore = telemetry.value?.fitness?.score;
  const childScore = cand?.summary?.fitness?.score;
  if (!Number.isFinite(parentScore) || !Number.isFinite(childScore)) return null;
  return Math.round((childScore - parentScore) * 100);
}

function formatDelta(delta) {
  if (delta > 0) return `+${delta}%`;
  if (delta < 0) return `${delta}%`;
  return '±0%';
}

function deltaColor(delta) {
  if (delta > 0) return 'var(--ed-emerald)';
  if (delta < 0) return 'var(--ed-terracotta)';
  return 'var(--ed-text-muted)';
}

function candSwatches(cand) {
  return (cand?.summary?.spectrum || []).slice(0, 4).map((mol) => ({
    id: mol.id,
    name: mol.name,
    css: rgbToCss(mol.rgb),
  }));
}

function candTraitTags(cand) {
  const form = cand?.summary?.formLabel || '';
  return (cand?.traitBadges || [])
    .filter((tag) => tag && tag !== form && !/^[+-]?\d+%\s*Fit$/i.test(tag))
    .slice(0, 2);
}

function computePigmentContrast(spectrum) {
  const list = Array.isArray(spectrum) ? spectrum.slice(0, 5) : [];
  if (!list.length) return 0;
  let chromaSum = 0;
  let lumBonus = 0;
  for (const mol of list) {
    const rgb = Array.isArray(mol?.rgb) ? mol.rgb : [0.4, 0.5, 0.4];
    const spread = Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
    chromaSum += spread * 0.65 + (mol?.chromophore || 0) * 0.35;
    lumBonus = Math.max(lumBonus, mol?.luminescence || 0);
  }
  let maxDist = 0;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]?.rgb;
    if (!Array.isArray(a)) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]?.rgb;
      if (!Array.isArray(b)) continue;
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 1.732;
      if (d > maxDist) maxDist = d;
    }
  }
  const diversity = Math.min(1, list.length / 5);
  return maxDist * 0.45 + (chromaSum / list.length) * 0.3 + diversity * 0.17 + Math.min(1, lumBonus) * 0.08;
}

function scoreCandidateForGoal(cand, goalId) {
  const s = cand?.summary || {};
  const fit = s.fitness || {};
  const span = s.span || {};
  switch (goalId) {
    case 'taller': {
      const heightScore = Math.min(1.5, (span.height || 0) / 1.6);
      const uprightRatio = Math.min(1.2, (span.height || 0) / Math.max(0.24, (span.radius || 0.24) * 1.35));
      return heightScore * 0.68 + uprightRatio * 0.17 + (fit.score || 0) * 0.15;
    }
    case 'lush': {
      const faceScore = Math.min(1.4, (s.faceCount || 0) / 68);
      const spreadScore = Math.min(1.4, (span.radius || 0) / 0.95);
      const cellScore = Math.min(1.2, (s.cellCount || 0) / 44);
      return faceScore * 0.38 + spreadScore * 0.3 + (fit.structuralIntegrity || 0) * 0.2 + cellScore * 0.12;
    }
    case 'vivid': {
      const contrast = computePigmentContrast(s.spectrum);
      const badgeBoost = (cand?.traitBadges || []).some((t) => /contrast|bioluminescent/i.test(t)) ? 0.08 : 0;
      return contrast * 0.78 + (cand?.aestheticScore || 0) * 0.14 + badgeBoost;
    }
    case 'pollen':
      return (fit.pollenExport || 0) * 0.76 + (fit.score || 0) * 0.16 + Math.min(1, (s.spectrum?.[0]?.luminescence || 0) * 1.4) * 0.08;
    case 'balanced':
    default:
      return (fit.score || 0) * 0.74 + (cand?.aestheticScore || 0) * 0.16 + (fit.vitality || 0) * 0.1;
  }
}

const bestCandidateIndex = computed(() => {
  const list = store.breedingCandidates;
  if (!list.length) return -1;
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const score = scoreCandidateForGoal(list[i], selectedGoal.value);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
});

function candGoalCallout(cand) {
  const s = cand?.summary;
  if (!s) return '';
  switch (selectedGoal.value) {
    case 'taller':
      return `H ${Number(s.span?.height || 0).toFixed(2)}`;
    case 'lush':
      return `${s.faceCount || 0}f · R ${Number(s.span?.radius || 0).toFixed(2)}`;
    case 'vivid':
      return `${(s.spectrum || []).length} pigments`;
    case 'pollen':
      return `Pollen ${Math.round((s.fitness?.pollenExport || 0) * 100)}%`;
    default:
      return '';
  }
}

const comparedCandidate = computed(() => {
  const idx = comparedIndex.value;
  if (idx === null || idx < 0 || idx >= store.breedingCandidates.length) return null;
  return store.breedingCandidates[idx];
});

const comparedSwatches = computed(() =>
  comparedCandidate.value ? candSwatches(comparedCandidate.value) : [],
);

const comparedPigmentNote = computed(() => {
  if (!comparedCandidate.value) return '';
  const parentIds = new Set((telemetry.value?.spectrum || []).map((m) => m.id));
  const childSpectrum = comparedCandidate.value.summary?.spectrum || [];
  const novelCount = childSpectrum.filter((m) => !parentIds.has(m.id)).length;
  if (novelCount > 0) return `+${novelCount} new`;
  const diff = childSpectrum.length - parentIds.size;
  if (diff > 0) return `+${diff} tones`;
  if (diff < 0) return `${diff} tones`;
  return 'Matched';
});

const comparisonMetrics = computed(() => {
  const p = telemetry.value;
  const c = comparedCandidate.value?.summary;
  if (!p || !c) return [];

  const pFit = Math.round((p.fitness?.score || 0) * 100);
  const cFit = Math.round((c.fitness?.score || 0) * 100);
  const dFit = cFit - pFit;

  const pHeight = Number(p.span?.height || 0);
  const cHeight = Number(c.span?.height || 0);
  const dHeight = Number((cHeight - pHeight).toFixed(2));
  const heightCeiling = Math.max(1.4, pHeight, cHeight);

  const pStruct = Math.round((p.fitness?.structuralIntegrity || 0) * 100);
  const cStruct = Math.round((c.fitness?.structuralIntegrity || 0) * 100);
  const dStruct = cStruct - pStruct;

  const pPollen = Math.round((p.fitness?.pollenExport || 0) * 100);
  const cPollen = Math.round((c.fitness?.pollenExport || 0) * 100);
  const dPollen = cPollen - pPollen;

  return [
    {
      id: 'fitness',
      label: 'Overall Fit %',
      parentDisplay: `${pFit}%`,
      childDisplay: `${cFit}%`,
      parentPct: Math.max(4, Math.min(100, pFit)),
      childPct: Math.max(4, Math.min(100, cFit)),
      deltaRaw: dFit,
      deltaDisplay: formatDelta(dFit),
    },
    {
      id: 'height',
      label: 'Height',
      parentDisplay: pHeight.toFixed(2),
      childDisplay: cHeight.toFixed(2),
      parentPct: Math.max(6, Math.min(100, Math.round((pHeight / heightCeiling) * 100))),
      childPct: Math.max(6, Math.min(100, Math.round((cHeight / heightCeiling) * 100))),
      deltaRaw: dHeight,
      deltaDisplay: dHeight > 0 ? `+${dHeight.toFixed(2)}` : dHeight < 0 ? dHeight.toFixed(2) : '±0.00',
    },
    {
      id: 'structure',
      label: `Structure / Form (${p.faceCount || 0}f → ${c.faceCount || 0}f)`,
      parentDisplay: `${pStruct}%`,
      childDisplay: `${cStruct}%`,
      parentPct: Math.max(4, Math.min(100, pStruct)),
      childPct: Math.max(4, Math.min(100, cStruct)),
      deltaRaw: dStruct,
      deltaDisplay: formatDelta(dStruct),
    },
    {
      id: 'pollen',
      label: 'Pollen Export',
      parentDisplay: `${pPollen}%`,
      childDisplay: `${cPollen}%`,
      parentPct: Math.max(4, Math.min(100, pPollen)),
      childPct: Math.max(4, Math.min(100, cPollen)),
      deltaRaw: dPollen,
      deltaDisplay: formatDelta(dPollen),
    },
  ];
});

function metricDeltaStyle(delta) {
  if (delta > 0) {
    return {
      background: 'var(--ed-emerald-tint)',
      color: 'var(--ed-emerald)',
      border: '1px solid color-mix(in srgb, var(--ed-emerald) 35%, transparent)',
    };
  }
  if (delta < 0) {
    return {
      background: 'var(--ed-terracotta-tint)',
      color: 'var(--ed-terracotta)',
      border: '1px solid color-mix(in srgb, var(--ed-terracotta) 35%, transparent)',
    };
  }
  return {
    background: 'var(--ed-card-muted)',
    color: 'var(--ed-text-muted)',
    border: '1px solid var(--ed-border)',
  };
}

function metricBarColor(delta) {
  if (delta > 0) return 'var(--ed-emerald)';
  if (delta < 0) return 'var(--ed-terracotta)';
  return 'var(--ed-gold)';
}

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
  store.generateLabBreedingBatch();
  await nextTick();
  resultsRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function onSwitchSpecimen(event) {
  const nodeId = event.target?.value;
  if (nodeId) store.openLineageInLab(nodeId);
}

watch(
  () => store.labMateNodeId,
  (val) => {
    if (val) wantCrossbreed.value = true;
  },
);

watch(
  () => store.labActiveNodeId,
  () => {
    wantCrossbreed.value = Boolean(store.labMateNodeId);
  },
);

watch(
  () => store.breedingCandidates,
  () => {
    comparedIndex.value = null;
  },
);

watch(
  () => store.labFlowerRef,
  () => {
    cellId.value = 1;
    inspect.value = false;
    comparedIndex.value = null;
  },
);

// Track pointer down to avoid picking a different cell when dragging to orbit in Inspect mode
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

  // Auto-growth fires every (2.2 / labSpeed) s: unfold over nearly that whole interval.
  const activeRate = isRunning.value ? labSpeed.value : 1;
  const lerp = growthProgress(flw, now, (2200 / labSpeed.value) * 0.95);
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}:${flw._stateMutationRev}`;
  const moved = flw.physics.relax(dt, compute, { rate: activeRate });
  if (sig === lastSignature && flowerMesh) {
    // Keep easing a few frames after motion stops so the low-pass settles.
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
  // Draw through the per-vertex low-pass so divisions stay continuous.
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

watch(
  () => uiStore.theme,
  () => {
    rebuildPedestalScene();
    lastSignature = '';
  },
);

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
  min-height: 32px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.1;
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
  border: 1px solid var(--ed-border);
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, color 140ms ease, box-shadow 140ms ease, transform 110ms ease;
}

.ed-goal-pill:hover {
  color: var(--ed-text);
  border-color: var(--ed-border-strong);
}

.ed-goal-pill:active {
  transform: scale(0.975);
}

.ed-goal-pill--active {
  background: linear-gradient(
    135deg,
    var(--ed-emerald-tint) 0%,
    var(--ed-gold-tint) 100%
  );
  color: var(--ed-text);
  border-color: var(--ed-emerald);
  box-shadow: 0 0 0 1px var(--ed-emerald-glow), var(--ed-shadow-sm);
}

.ed-best-match-card {
  border-color: var(--ed-gold) !important;
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--ed-gold) 45%, transparent),
    0 6px 18px color-mix(in srgb, var(--ed-gold) 18%, transparent),
    var(--ed-shadow);
}

.ed-comparing-card {
  border-color: var(--ed-emerald) !important;
  box-shadow:
    0 0 0 1.5px var(--ed-emerald-glow),
    var(--ed-shadow);
}

.ed-best-match-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.14rem 0.48rem;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.03em;
  line-height: 1.25;
  background: linear-gradient(135deg, var(--ed-gold-tint) 0%, var(--ed-emerald-tint) 100%);
  color: var(--ed-gold-deep);
  border: 1px solid color-mix(in srgb, var(--ed-gold) 65%, var(--ed-emerald));
}

:global([data-theme='dark']) .ed-best-match-badge {
  color: var(--ed-gold-bright);
}

.ed-compare-drawer {
  border-color: color-mix(in srgb, var(--ed-emerald) 55%, var(--ed-gold));
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--ed-emerald) 24%, transparent),
    var(--ed-shadow);
}

.ed-compare-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-height: 30px;
  padding: 0.25rem 0.5rem;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ed-card-muted);
  color: var(--ed-text);
  border: 1px solid var(--ed-border);
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
}

.ed-compare-btn:hover {
  border-color: var(--ed-border-strong);
  background: color-mix(in srgb, var(--ed-card-muted) 75%, var(--ed-gold-tint));
}

.ed-compare-btn--active {
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
  border-color: color-mix(in srgb, var(--ed-emerald) 55%, transparent);
}
</style>
