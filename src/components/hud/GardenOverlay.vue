<template>
  <PlantCare v-if="store.caring" />
  <ShrineChemistry v-else-if="store.controllingShrine" />

  <!-- Layout Generator Preview Mode (Top Architectural Controls + Bottom Apply Bar) -->
  <template v-else-if="store.layoutPreview">
    <div ref="previewPanel" class="fixed top-[calc(48px+env(safe-area-inset-top,0px))] z-30 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[548px] max-w-[calc(100vw-16px)] ed-card p-2.5 sm:p-3 space-y-2 max-h-[34dvh] overflow-y-auto ed-scroll-y">
      <!-- Row 1: Sanctuary Architectural Style Strip (Full unabbreviated names!) -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-1" role="radiogroup" aria-label="Preview sanctuary location">
        <button
          v-for="loc in SANCTUARY_LOCATIONS"
          :key="loc.id"
          type="button"
          role="radio"
          :aria-checked="uiStore.locationId === loc.id"
          class="preview-loc-chip"
          :class="{ 'preview-loc-chip-active': uiStore.locationId === loc.id }"
          :title="`${loc.name} · ${loc.subtitle}`"
          @click="pickPreviewLocation(loc.id)"
        >
          <span class="preview-loc-dots" aria-hidden="true">
            <span class="preview-loc-dot" :style="{ background: loc.swatch[1] }" />
            <span class="preview-loc-dot" :style="{ background: loc.swatch[2] }" />
          </span>
          <span class="whitespace-nowrap">{{ loc.shortName }}</span>
        </button>
      </div>

      <label class="flex items-center gap-2 text-xs">
        <span class="ed-kicker shrink-0">Reels</span>
        <select class="ed-card-muted flex-1 min-w-0 rounded-lg px-2 py-1.5" aria-label="Preview a castle from Reels"
          style="color: var(--ed-text)" @change="pickReel">
          <option value="">Explore 9 castles</option>
          <option v-for="(preset, i) in REEL_LAYOUTS" :key="preset.seed" :value="i">
            {{ i+1 }} · {{ CASTLE_ARCHETYPES.find(a => a.id === preset.form).label }} · {{ preset.phase }}
          </option>
        </select>
      </label>
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Castle silhouette archetype">
          <span class="ed-kicker shrink-0 mr-0.5">Form</span>
          <button
            v-for="arch in CASTLE_ARCHETYPES"
            :key="arch.id"
            type="button"
            role="radio"
            :aria-checked="store.layoutArchetype === arch.id"
            class="preview-arch-chip shrink-0 inline-flex items-center gap-0.5 !px-1.5"
            :class="{ 'preview-arch-chip-active': store.layoutArchetype === arch.id }"
            :title="arch.desc"
            @click="pickPreviewArchetype(arch.id)"
          >
            <span aria-hidden="true" class="opacity-85">{{ arch.icon }}</span>
            <span>{{ arch.label }}</span>
          </button>
        </div>
        <div class="text-[10.5px] leading-tight truncate px-0.5" style="color: var(--ed-text-muted)">
          <strong style="color: var(--ed-text)">{{ activeArchetypeInfo.icon }} {{ activeArchetypeInfo.label }}</strong>
          · {{ activeArchetypeInfo.desc }}
        </div>
      </div>

      <!-- Row 3: History, Seed, Height Preset & Shuffle -->
      <div class="flex items-center justify-between gap-1.5 flex-wrap">
        <div class="flex items-center gap-1.5 min-w-0">
          <button type="button" class="preview-back-btn"
            :disabled="!previousLayouts.length" aria-label="Previous layout" title="Previous layout"
            @click="previousLayout">←</button>
          <label class="flex items-center gap-1 min-w-0">
            <span class="text-[11px] font-semibold shrink-0" style="color: var(--ed-text-muted)">Seed</span>
            <input
              aria-label="Layout seed"
              class="ed-card-muted rounded-lg w-[84px] sm:w-[92px] px-2 py-1 text-xs font-mono-num font-bold outline-none"
              style="color: var(--ed-text)"
              type="number"
              min="0"
              max="4294967295"
              :value="store.layoutPreview.seed"
              @change="changeSeed"
            />
          </label>
          <div class="inline-flex items-center rounded-lg p-0.5 border shrink-0" style="background: var(--ed-card-muted); border-color: var(--ed-border)" role="radiogroup" aria-label="Castle height">
            <button
              v-for="hp in CASTLE_HEIGHT_PRESETS"
              :key="hp.id"
              type="button"
              role="radio"
              :aria-checked="store.layoutHeight === hp.id"
              class="preview-height-chip"
              :class="{ 'preview-height-chip-active': store.layoutHeight === hp.id }"
              @click="pickPreviewHeight(hp.id)"
            >
              {{ hp.label }}
            </button>
          </div>
        </div>
        <button type="button" class="ed-btn !py-1 !px-2.5 !min-h-[32px] shrink-0" @click="shuffleLayout()">
          Shuffle ↻
        </button>
      </div>

      <!-- Row 4: 3D Noise & Floating Island Sliders (all randomized on Shuffle ↻) + Live Capacity Counters -->
      <div class="space-y-1.5">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-x-2.5 gap-y-1">
          <label class="flex items-center gap-1.5 text-[11px] font-semibold min-w-0" title="3D fBm spatial frequency (Broad ↔ Intricate)">
            <span class="ed-kicker shrink-0">Scale</span>
            <input
              aria-label="Terrain noise scale"
              class="ed-slider flex-1 min-w-0 cursor-pointer"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="Math.round(store.layoutScale * 100)"
              @change="changeScale"
            />
            <span class="text-[10px] font-mono-num shrink-0 w-[28px] text-right" style="color: var(--ed-text-muted)">{{ Math.round(store.layoutScale * 100) }}%</span>
          </label>
          <label class="flex items-center gap-1.5 text-[11px] font-semibold min-w-0" title="3D noise relief amplitude & sculpted irregularity (Calm ↔ Wild)">
            <span class="ed-kicker shrink-0">Relief</span>
            <input
              aria-label="Terrain noise relief"
              class="ed-slider flex-1 min-w-0 cursor-pointer"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="Math.round(store.layoutNoiseStrength * 100)"
              @change="changeNoiseStrength"
            />
            <span class="text-[10px] font-mono-num shrink-0 w-[28px] text-right" style="color: var(--ed-text-muted)">{{ Math.round(store.layoutNoiseStrength * 100) }}%</span>
          </label>
          <label class="flex items-center gap-1.5 text-[11px] font-semibold min-w-0" title="Floating island overhangs, cantilevered decks & open colonnades (Grounded ↔ Floating)">
            <span class="ed-kicker shrink-0">Float</span>
            <input
              aria-label="Floating island overhangs"
              class="ed-slider flex-1 min-w-0 cursor-pointer"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="Math.round(store.layoutFloating * 100)"
              @change="changeFloating"
            />
            <span class="text-[10px] font-mono-num shrink-0 w-[28px] text-right" style="color: var(--ed-text-muted)">{{ Math.round(store.layoutFloating * 100) }}%</span>
          </label>
        </div>
        <div class="flex items-center justify-between gap-1.5 flex-wrap">
          <span class="text-[10px] leading-tight" style="color: var(--ed-text-muted)">Shuffle ↻ varies seed &amp; 3D noise</span>
          <div class="flex flex-wrap items-center gap-1 text-[10.5px] font-mono-num shrink-0">
            <span class="ed-pill-stone px-1.5 py-0.5">{{ previewStats.groveCount }} groves</span>
            <span class="ed-pill-stone px-1.5 py-0.5" style="color: var(--ed-water)">{{ previewStats.irrigatedGroveCount }} wet</span>
            <span class="ed-pill-stone px-1.5 py-0.5">{{ previewStats.flowingWaterTiles }} water</span>
          </div>
        </div>
      </div>
    </div>

    <div class="fixed bottom-[calc(60px+var(--ed-safe-bottom))] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[440px] max-w-[calc(100vw-16px)] ed-card p-2.5 z-30 space-y-1.5">
      <p
        class="text-[11.5px] leading-snug"
        :style="{ color: previewStats.groveCount < store.worldStats.plantedCount ? 'var(--ed-danger)' : 'var(--ed-text-muted)' }"
      >
        {{ previewStats.groveCount < store.worldStats.plantedCount
          ? `Too few groves (${previewStats.groveCount}) for your ${store.worldStats.plantedCount} living plants. Tap Shuffle for another layout.`
          : 'Your living plants and unlocked parcels are preserved. Terrace architecture reshapes to this preview.' }}
      </p>
      <div class="flex items-center justify-between gap-2">
        <button type="button" class="ed-btn !min-h-[36px]" @click="store.exitGardenSubmode()">Cancel</button>
        <button
          type="button"
          class="ed-btn ed-btn-lapis uppercase tracking-wider flex-1 !min-h-[36px]"
          :disabled="previewStats.groveCount < store.worldStats.plantedCount"
          @click="store.generateNewProceduralWorld()"
        >
          Apply Layout
        </button>
      </div>
    </div>
  </template>

  <!-- Main Garden + Build Overlays -->
  <template v-else>
    <!-- Top-Right / Floating Area: Tile Inspector OR CJM Guide Card -->
    <div
      v-if="!store.pendingPlantNodeId"
      class="pointer-events-none fixed top-[90px] md:top-[100px] inset-x-2 md:inset-x-auto md:right-3 z-30 md:w-[320px] max-w-[calc(100vw-16px)]"
    >
      <!-- 1. Action-Oriented Tile Inspector Card -->
      <div
        v-if="tile && store.inspectorOpen"
        class="pointer-events-auto ed-card px-2.5 py-2 md:px-3 md:py-2.5 space-y-1.5 md:space-y-2 overflow-y-auto ed-scroll-y max-h-[38dvh] md:max-h-[46dvh]"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <BlockIsoIcon :type="tile.unlocked ? tile.blockType : 'expand'" size="xs" />
            <div class="min-w-0 leading-tight">
              <div class="text-xs font-bold truncate">
                {{ tile.unlocked ? (tile.hasFlower ? tile.flowerName : tile.def.name) : 'Locked Outer Parcel' }}
              </div>
              <div class="text-[10.5px] font-mono-num" style="color: var(--ed-text-muted)">
                Terrace {{ romanTier(tile.elevation) }} · ({{ tile.x + 1 }}, {{ tile.z + 1 }})
              </div>
            </div>
          </div>
          <button
            type="button"
            class="h-7 w-7 rounded-lg flex items-center justify-center border text-sm shrink-0 cursor-pointer"
            style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-text-muted)"
            aria-label="Close inspector"
            @click="store.inspectorOpen = false"
          >
            ×
          </button>
        </div>

        <button v-if="store.gardenView === 'build' && tile.unlocked && buildCards.some(b => b.id === tile.blockType)"
          type="button" class="ed-btn w-full !min-h-[36px]" @click="store.pickBuildBlock(tile.index)">
          Use {{ tile.def.name }} as brush
        </button>
        <!-- Unlocked Tile Irrigation Status & Details -->
        <template v-if="tile.unlocked">
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[11px]">
              <span class="font-semibold" :style="{ color: irrigationStatus.color }">
                {{ irrigationStatus.label }}
              </span>
              <span class="font-mono-num font-bold" :style="{ color: irrigationStatus.color }">
                {{ Math.round(tile.irrigation * 100) }}%
              </span>
            </div>
            <div class="h-1.5 w-full rounded-full overflow-hidden" style="background: var(--ed-card-muted)">
              <div
                class="h-full rounded-full transition-all duration-300"
                :style="{
                  width: `${Math.round(tile.irrigation * 100)}%`,
                  background: irrigationStatus.color,
                }"
              />
            </div>
          </div>

          <div class="text-[11px] leading-snug" style="color: var(--ed-text-muted)">
            <template v-if="tile.hasFlower">
              Gen {{ tile.flowerGen }} · {{ tile.flowerSummary?.formLabel }} · Fit {{ Math.round((tile.flowerSummary?.fitness?.score || 0) * 100) }}%
              <template v-if="tile.effectiveSpringTitle"> · {{ tile.effectiveSpringTitle }}</template>
            </template>
            <template v-else-if="tile.blockType === 'shrine' && tile.shrineTitle">
              {{ tile.shrineTitle }} · {{ tile.def.description }}
            </template>
            <template v-else>
              {{ tile.def.description }}
            </template>
          </div>

          <!-- Contextual Tile Actions -->
          <div class="flex flex-wrap gap-1.5 pt-0.5">
            <!-- Living Flower Actions -->
            <template v-if="tile.hasFlower">
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] flex-1"
                @click="store.showCare(tile.index)"
              >
                Care &amp; Feed
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[32px]"
                @click="store.openTileInLab(tile.index)"
              >
                Lab
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !min-h-[32px]"
                @click="store.togglePinTile(tile.index)"
              >
                {{ tile.pinned ? '★ Kept' : '☆ Keep' }}
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-danger !py-1 !px-2 !min-h-[32px]"
                @click="store.uprootTileSpecimen(tile.index)"
              >
                Uproot
              </button>
            </template>

            <!-- Empty Grove Actions -->
            <template v-else-if="tile.blockType === 'grove'">
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] flex-1"
                @click="sowQuickFounder"
              >
                Sow Seed
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[32px]"
                @click="store.labMode = 'breed'; uiStore.setScreen('lab')"
              >
                Breed in Lab
              </button>
            </template>

            <!-- Open Terrace Actions -->
            <template v-else-if="tile.blockType === 'plaza'">
              <button
                v-if="selectedBuildDef"
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] flex-1"
                :disabled="!canAffordSelectedBlock"
                @click="store.buildBlockOnTile(tile.index, selectedBuildDef.id)"
              >
                Place {{ selectedBuildDef.shortLabel }} ({{ formatCost(selectedBuildDef.cost) }})
              </button>
              <button
                v-else
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] flex-1"
                @click="openBuildMode('blocks')"
              >
                Build Here
              </button>
            </template>

            <!-- Shrine & Other Architecture Actions -->
            <template v-else>
              <button
                v-if="tile.blockType === 'shrine'"
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] flex-1"
                @click="store.showShrine(tile.index)"
              >
                Tune Shrine
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[32px]"
                @click="store.rotateSelectedBlock()"
              >
                ↻ Rotate
              </button>
              <button
                v-if="store.gardenView !== 'build'"
                type="button"
                class="ed-btn !py-1 !px-2.5 !min-h-[32px]"
                @click="openBuildMode('blocks')"
              >
                Edit Terrace
              </button>
              <button
                v-else-if="!tile.hasFlower && !isLastShrine"
                type="button"
                class="ed-btn ed-btn-danger !py-1 !px-2.5 !min-h-[32px]"
                title="Clear back to open terrace (50% Stone refund)"
                @click="store.clearTileBlock(tile.index)"
              >
                ✕ Clear
              </button>
            </template>

            <!-- Quick Height Sculpting when inspecting inside Build mode -->
            <div v-if="store.gardenView === 'build'" class="flex items-center gap-1.5 w-full pt-1 border-t" style="border-color: var(--ed-border)">
              <button
                type="button"
                class="ed-btn !py-1 !min-h-[30px] flex-1"
                :disabled="tile.elevation <= 0 || !canAffordSculpt"
                @click="store.sculptSelectedElevation(-1)"
              >
                ▼ Lower
              </button>
              <span class="text-[11px] font-mono-num font-bold shrink-0" style="color: var(--ed-gold)">20 ◆</span>
              <button
                type="button"
                class="ed-btn !py-1 !min-h-[30px] flex-1"
                :disabled="tile.elevation >= MAX_ELEVATION || !canAffordSculpt"
                @click="store.sculptSelectedElevation(1)"
              >
                ▲ Raise
              </button>
            </div>
          </div>
        </template>

        <!-- Locked Outer Expansion Parcel -->
        <template v-else>
          <div class="text-[11px] leading-snug" style="color: var(--ed-text-muted)">
            Unlock this outer parcel to expand your sanctuary and build groves, aqueducts, or pavilions here.
          </div>
          <button
            type="button"
            class="ed-btn ed-btn-gold w-full !py-1.5"
            @click="store.unlockSelectedParcel(tile.index)"
          >
            Unlock Parcel · {{ formatCost(unlockCost) }}
          </button>
        </template>
      </div>

      <!-- 2. Guided Customer Journey Map (CJM) Quest Card (Collapsible) -->
      <div
        v-else-if="activeChapter && !store.activeBuildTool && store.gardenView !== 'build'"
        class="pointer-events-auto"
      >
        <!-- Mobile (< 768px): Ultra-Compact Single-Row Quest Strip (~42px tall, leaves 3D sanctuary clear) -->
        <div
          v-if="!chapterCollapsed"
          class="md:hidden ed-card px-2 py-1.5 min-h-[42px] w-full flex items-center justify-between gap-1.5"
        >
          <span
            class="rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num uppercase tracking-wider shrink-0"
            style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
          >
            Q{{ activeChapter.step }}/{{ store.cjmState.totalChapters }}
          </span>
          <span
            class="text-[12px] font-bold truncate min-w-0 flex-1"
            style="color: var(--ed-text)"
            :title="activeChapter.statusHint || activeChapter.subtitle"
          >
            {{ activeChapter.title }}
          </span>
          <button
            type="button"
            class="ed-btn ed-btn-lapis shrink-0 !py-1 !px-2.5 !min-h-[30px] !text-[11.5px] whitespace-nowrap"
            @click="store.followChapter(activeChapter)"
          >
            {{ chapterCtaLabel }} →
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-md flex items-center justify-center text-xs shrink-0 transition-colors cursor-pointer"
            style="color: var(--ed-text-muted)"
            aria-label="Minimize guide bar"
            title="Minimize guide"
            @click="chapterCollapsed = true"
          >
            —
          </button>
        </div>

        <!-- Desktop (>= 768px): Rich Editorial 2-Line Quest Card -->
        <div
          v-if="!chapterCollapsed"
          class="hidden md:block ed-card px-3 py-2.5 w-full space-y-2"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <span
                class="rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0"
                style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
              >
                Quest {{ activeChapter.step }}/{{ store.cjmState.totalChapters }}
              </span>
              <span class="text-[10.5px] font-mono-num font-semibold truncate" style="color: var(--ed-gold)">
                +{{ activeChapter.reward.pollen }}✿ +{{ activeChapter.reward.stone }}◆
              </span>
            </div>
            <button
              type="button"
              class="h-6 w-6 rounded-md flex items-center justify-center text-xs transition-colors cursor-pointer"
              style="color: var(--ed-text-muted)"
              aria-label="Minimize guide card"
              title="Minimize guide"
              @click="chapterCollapsed = true"
            >
              —
            </button>
          </div>

          <div class="flex items-center justify-between gap-2.5">
            <div class="min-w-0">
              <div class="font-display text-[17px] leading-tight">
                {{ activeChapter.title }}
              </div>
              <div class="text-xs mt-0.5 leading-snug" style="color: var(--ed-text-muted)">
                {{ activeChapter.statusHint || activeChapter.subtitle }}
              </div>
            </div>
            <button
              type="button"
              class="ed-btn ed-btn-lapis shrink-0 !py-1.5 !px-3"
              @click="store.followChapter(activeChapter)"
            >
              {{ chapterCtaLabel }} →
            </button>
          </div>
        </div>

        <!-- Minimized Quest Pill -->
        <div v-else class="flex justify-end">
          <button
            type="button"
            class="ed-surface rounded-full px-3 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors hover:border-[var(--ed-emerald)] max-w-full"
            @click="chapterCollapsed = false"
          >
            <span class="h-2 w-2 rounded-full shrink-0" style="background: var(--ed-emerald)" aria-hidden="true" />
            <span class="truncate max-w-[200px]">Q{{ activeChapter.step }}: {{ activeChapter.title }}</span>
            <span class="opacity-60">▾</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Planting Specimen Mode Banner (from Lab or Lineage) -->
    <div
      v-if="store.pendingPlantNodeId"
      class="pointer-events-auto fixed top-[90px] md:top-[100px] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[430px] max-w-[calc(100vw-16px)] z-40 ed-card px-3 py-2 flex flex-wrap items-center justify-between gap-2"
      style="border-color: var(--ed-emerald)"
    >
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full shrink-0" style="background: var(--ed-emerald)" aria-hidden="true" />
          <span class="text-xs font-bold truncate" style="color: var(--ed-emerald)">
            Planting {{ pendingSpecimenName }}
          </span>
        </div>
        <div class="text-[11px] mt-0.5 leading-snug" style="color: var(--ed-text-muted)">
          {{ hasFreeGrove
            ? 'Tap any outlined empty grove in the garden to root it.'
            : 'All groves are occupied — build a new Palm Grove first.' }}
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          v-if="!hasFreeGrove"
          type="button"
          class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[34px]"
          @click="store.beginBuildingGroveFromPlanting()"
        >
          + Build Grove
        </button>
        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
          @click="store.pendingPlantNodeId = null"
        >
          Cancel
        </button>
      </div>
    </div>

    <!-- Floating Bottom Action Bar (Default Garden Mode) -->
    <div
      v-if="!store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="pointer-events-none fixed z-30 bottom-[calc(62px+var(--ed-safe-bottom))] inset-x-2 flex justify-center"
    >
      <div class="pointer-events-auto ed-surface rounded-2xl p-1.5 flex items-center justify-center gap-1 sm:gap-1.5 shadow-lg max-w-full">
        <button
          v-if="store.worldStats.plantedCount"
          type="button"
          class="garden-dock-btn"
          @click="store.showCare()"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="var(--ed-emerald)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17" />
          </svg>
          <span>Plants</span>
          <span class="dock-count-pill font-mono-num">{{ store.worldStats.plantedCount }}</span>
        </button>

        <button
          v-if="store.unlockedShrines.length"
          type="button"
          class="garden-dock-btn"
          @click="store.showShrine()"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="var(--ed-water)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 2.5C12 2.5 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z" />
          </svg>
          <span>Shrine</span>
          <span v-if="store.unlockedShrines.length > 1" class="dock-count-pill font-mono-num">{{ store.unlockedShrines.length }}</span>
        </button>

        <button
          type="button"
          class="garden-dock-btn garden-dock-btn-build"
          @click="openBuildMode('blocks')"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3L3 8l9 5 9-5-9-5z" />
            <path d="M3 13l9 5 9-5" />
            <path d="M3 18l9 5 9-5" />
          </svg>
          <span>Build</span>
        </button>
      </div>
    </div>

    <!-- ======================================================================
         UNIFIED MODULAR BLOCK SYSTEM BUILD DOCK (Mobile-First & Desktop Responsive)
         ====================================================================== -->
    <section
      v-if="!store.pendingPlantNodeId && store.gardenView === 'build'"
      class="pointer-events-none fixed bottom-[calc(58px+var(--ed-safe-bottom))] inset-x-0 z-30 flex justify-center px-1.5 sm:px-3"
      aria-label="Build Sanctuary"
    >
      <div ref="dock" class="pointer-events-auto relative w-[min(calc(100vw-12px),760px)] max-w-full ed-surface rounded-2xl border px-2.5 sm:px-3.5 pt-2 pb-2 shadow-lg overflow-hidden">
        <!-- Crisp Stepped Mesopotamian Gold Top Cornice SVG -->
        <svg
          viewBox="0 0 400 14"
          preserveAspectRatio="none"
          class="pointer-events-none absolute -top-[1px] inset-x-0 w-full h-[12px]"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M0 11 H10 V6 H18 V1.5 H382 V6 H390 V11 H400"
            stroke="var(--ed-gold)"
            stroke-opacity="0.65"
            stroke-width="1.2"
            vector-effect="non-scaling-stroke"
          />
        </svg>

        <!-- Inline 1-Tap Castle Style & Sky Bar (instant live restyle while building!) -->
        <div v-if="buildStyleOpen" class="mb-1.5 p-1.5 rounded-xl border space-y-1.5" style="background: var(--ed-card-muted); border-color: var(--ed-border)">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1" role="radiogroup" aria-label="Instant castle style">
            <button
              v-for="loc in SANCTUARY_LOCATIONS"
              :key="loc.id"
              type="button"
              role="radio"
              :aria-checked="uiStore.locationId === loc.id"
              class="preview-loc-chip !h-[26px]"
              :class="{ 'preview-loc-chip-active': uiStore.locationId === loc.id }"
              @click="store.setLocation(loc.id, { preview: false })"
            >
              <span class="preview-loc-dots" aria-hidden="true">
                <span class="preview-loc-dot" :style="{ background: loc.swatch[1] }" />
                <span class="preview-loc-dot" :style="{ background: loc.swatch[2] }" />
              </span>
              <span class="whitespace-nowrap">{{ loc.shortName }}</span>
            </button>
          </div>
          <div class="flex items-center justify-between gap-1.5 flex-wrap">
            <div class="flex items-center gap-1" role="radiogroup" aria-label="Build sky lighting">
              <span class="ed-kicker mr-0.5">Sky</span>
              <button
                v-for="opt in BUILD_SKY_PRESETS"
                :key="opt.id"
                type="button"
                role="radio"
                :aria-checked="uiStore.timeOfDay === opt.id"
                class="preview-arch-chip"
                :class="{ 'preview-arch-chip-active': uiStore.timeOfDay === opt.id }"
                @click="uiStore.setTimeOfDay(opt.id)"
              >
                {{ opt.icon }} {{ opt.label }}
              </button>
            </div>
            <span class="text-[10px]" style="color: var(--ed-text-muted)">Restyles materials without erasing custom blocks</span>
          </div>
        </div>

        <div class="build-tools" role="toolbar" aria-label="Direct build tools">
          <button v-for="[id, icon, label] in brushes" :key="id" type="button"
            :title="label" :aria-label="label" :aria-pressed="store.activeBuildTool === id"
            @click="store.selectBuildTool(id)">
            <span aria-hidden="true">{{ icon }}</span>{{ label }}
          </button>
          <button type="button" title="Undo (Z)" :disabled="!store.canUndoBuild" @click="store.undoLastBuild()">↩ Undo</button>
        </div>
        <div class="flex items-center justify-between gap-1 my-1">
          <!-- Cohesive Left Interaction Mode Pair -->
          <div class="flex items-center gap-1">
            <button type="button" class="build-paint-btn" title="Paint (P)" :aria-pressed="store.buildPaintMode"
              :class="{ 'build-paint-active': store.buildPaintMode }" @click="store.toggleBuildPaintMode()">✎ Paint</button>
            <button type="button" class="build-util-btn" :aria-pressed="!store.activeBuildTool" title="Inspect (I)" @click="store.selectBuildTool(null)">Inspect</button>
          </div>
          <!-- Right Style, Generator & Exit Controls -->
          <div class="flex items-center gap-1">
            <button
              v-if="!store.simSpeed"
              type="button"
              class="build-util-btn"
              title="Advance one season to earn Stone & Pollen"
              aria-label="Advance one season"
              @click="store.stepSeason(1)"
            >
              +1<span class="hidden md:inline"> season</span>
            </button>
            <button
              type="button"
              class="build-util-btn"
              :aria-pressed="buildStyleOpen"
              title="Restyle castle architecture & sky lighting in place"
              @click="buildStyleOpen = !buildStyleOpen"
            >
              🎨 Style
            </button>
            <button
              type="button"
              class="build-util-btn"
              title="Open procedural castle generator (archetypes, height, seed, 3D noise)"
              aria-label="Open procedural castle generator"
              @click="openGeneratorPreview"
            >
              ✦ Layouts
            </button>
            <button
              type="button"
              class="build-done-btn"
              aria-label="Exit Build mode"
              @click="closeBuildMode"
            >
              Done ×
            </button>
          </div>
        </div>

        <!-- Row 2: Live Instruction & Hydrology Tip Strip -->
        <div
          class="build-guide-strip mb-1.5"
          :class="{ 'build-guide-warn': Boolean(selectedBlockShortfall) || (isSculptBrush && !canAffordSculpt) || (store.activeBuildTool === 'skybridge' && !canAffordSkyBridge) }"
        >
          <!-- Direct Brush: Raise -->
          <template v-if="store.activeBuildTool === 'raise'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">▲</span>
              <div class="min-w-0 flex-1 leading-tight">
                <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                  <strong style="color: var(--ed-text)">Tap any terrace to lift +1 tier (20 ◆)</strong>
                  <span style="color: var(--ed-text-muted)"> · Raise blocks to create dramatic waterfalls.</span>
                </div>
                <div v-if="!canAffordSculpt" class="text-[10.5px] font-semibold mt-0.5" style="color: var(--ed-danger)">
                  Need {{ 20 - store.resources.stone }} more Stone to sculpt
                </div>
                <div v-else-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
            <button
              v-if="!canAffordSculpt"
              type="button"
              class="build-mini-cta shrink-0"
              @click="uiStore.toggleStoneMenu()"
            >
              + Stone
            </button>
          </template>

          <!-- Direct Brush: Lower -->
          <template v-else-if="store.activeBuildTool === 'lower'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">▼</span>
              <div class="min-w-0 flex-1 leading-tight">
                <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                  <strong style="color: var(--ed-text)">Tap any terrace to lower -1 tier (20 ◆)</strong>
                  <span style="color: var(--ed-text-muted)"> · Lower channels so water flows downhill.</span>
                </div>
                <div v-if="!canAffordSculpt" class="text-[10.5px] font-semibold mt-0.5" style="color: var(--ed-danger)">
                  Need {{ 20 - store.resources.stone }} more Stone to sculpt
                </div>
                <div v-else-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
            <button
              v-if="!canAffordSculpt"
              type="button"
              class="build-mini-cta shrink-0"
              @click="uiStore.toggleStoneMenu()"
            >
              + Stone
            </button>
          </template>

          <!-- Direct Brush: Sky Deck -->
          <template v-else-if="store.activeBuildTool === 'skybridge'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">⇪</span>
              <div class="min-w-0 flex-1 leading-tight">
                <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                  <strong style="color: var(--ed-text)">Tap any lower terrace with headroom to span a Sky Deck (65 ◆)</strong>
                  <span style="color: var(--ed-text-muted)"> · Builds a hanging gallery 3 tiers above.</span>
                </div>
                <div v-if="!canAffordSkyBridge" class="text-[10.5px] font-semibold mt-0.5" style="color: var(--ed-danger)">
                  Need {{ 65 - store.resources.stone }} more Stone for a Sky Deck
                </div>
                <div v-else-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
            <button
              v-if="!canAffordSkyBridge"
              type="button"
              class="build-mini-cta shrink-0"
              @click="uiStore.toggleStoneMenu()"
            >
              + Stone
            </button>
          </template>

          <!-- Direct Brush: Rotate -->
          <template v-else-if="store.activeBuildTool === 'rotate'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">↻</span>
              <div class="min-w-0 flex-1 leading-tight">
                <span class="text-[11px] sm:text-[11.5px] font-medium truncate block">
                  <strong style="color: var(--ed-text)">Tap any structure to rotate 90° (Free).</strong>
                </span>
                <div v-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
          </template>

          <!-- Direct Brush: Clear -->
          <template v-else-if="store.activeBuildTool === 'clear'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge" style="background: var(--ed-danger)">✕</span>
              <div class="min-w-0 flex-1 leading-tight">
                <span class="text-[11px] sm:text-[11.5px] font-medium truncate block">
                  <strong style="color: var(--ed-text)">Tap any structure to clear back to an open terrace</strong>
                  <span style="color: var(--ed-text-muted)"> (50% ◆ stone refund).</span>
                </span>
                <div v-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
          </template>

          <!-- Expand Mode -->
          <template v-else-if="store.activeBuildTool === 'expand'">
            <div class="min-w-0 flex-1 text-[11px]">
              <strong>{{ store.worldStats.unlockedCount }} / 49 parcels</strong>
              <div v-if="plan.nextCost">Next plot · {{ formatCost(plan.nextCost) }}</div>
              <div v-else>All parcels unlocked</div>
            </div>
            <button v-if="plan.indices.length" class="ed-btn ed-btn-lapis !min-h-[34px]" @click="store.autoExpand()">
              Auto-Expand +{{ plan.indices.length }} · {{ formatCost(plan.cost) }}
            </button>
            <button v-else-if="plan.nextCost" class="build-mini-cta" @click="uiStore.toggleStoneMenu()">Get Stone</button>
          </template>

          <!-- Selected Modular Block Guidance -->
          <template v-else-if="selectedBuildDef">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <BlockIsoIcon :type="selectedBuildDef.id" size="xs" />
              <div class="min-w-0 flex-1 leading-tight">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <strong class="text-[11.5px] font-bold truncate">{{ selectedBuildDef.name }}</strong>
                  <span
                    class="rounded px-1.5 py-0.5 text-[10px] font-bold font-mono-num shrink-0"
                    :style="canAffordSelectedBlock
                      ? { background: 'var(--ed-emerald-tint)', color: 'var(--ed-emerald)' }
                      : { background: 'color-mix(in srgb, var(--ed-danger) 14%, transparent)', color: 'var(--ed-danger)' }"
                  >
                    {{ formatCost(selectedBuildDef.cost) }}
                  </span>
                  <span class="hidden sm:inline text-[11px] truncate" style="color: var(--ed-text-muted)">
                    · {{ selectedBuildDef.effect }}
                  </span>
                </div>
                <div
                  class="text-[10.5px] sm:text-[11px] truncate mt-0.5 font-medium"
                  :style="{ color: selectedBlockShortfall ? 'var(--ed-danger)' : 'var(--ed-emerald)' }"
                >
                  <template v-if="selectedBlockShortfall">
                    {{ selectedBlockShortfall }}
                  </template>
                  <template v-else-if="store.buildPaintMode">
                    Drag to paint · Turn Paint off to orbit
                  </template>
                  <template v-else>
                    Tap top to place · Side to extend · Tap again to rotate
                  </template>
                </div>
              </div>
            </div>
            <div v-if="selectedBlockNeedsStone" class="flex items-center shrink-0">
              <button
                type="button"
                class="build-mini-cta"
                @click="uiStore.toggleStoneMenu()"
              >
                + Stone
              </button>
            </div>
          </template>

          <!-- Idle / Pick a Block -->
          <template v-else>
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <span class="step-badge">1</span>
              <div class="min-w-0 flex-1 leading-tight">
                <span class="text-[11px] sm:text-[11.5px] font-medium truncate block">
                  <strong style="color: var(--ed-text)">Pick a block or tap a tile to inspect</strong>
                  <span class="hidden sm:inline" style="color: var(--ed-text-muted)"> · Middle-click picks · Right-click breaks</span>
                </span>
                <div v-if="store.buildPaintMode" class="text-[10.5px] font-semibold mt-0.5 truncate" style="color: var(--ed-emerald)">
                  Drag to paint · Turn Paint off to orbit
                </div>
              </div>
            </div>
          </template>
        </div>

        <div class="block-slots" role="group" aria-label="Block hotbar">
          <button v-for="(block, index) in buildCards" :key="block.id" type="button"
            :aria-label="(index+1) + ' ' + block.name + ' ' + formatCost(block.cost)"
            :aria-pressed="store.activeBuildTool === block.id"
            :title="block.name + ' · ' + formatCost(block.cost) + ' · ' + block.description"
            @click="onPickStructure(block.id)">
            <b>{{ index+1 }}</b>
            <BlockIsoIcon :type="block.id" size="xs" />
            <span class="hidden sm:block capitalize leading-tight">{{ block.id }}</span>
            <span class="leading-tight font-mono-num text-[9.5px] sm:text-[10px]" :style="{color: block.affordable ? 'var(--ed-text)' : 'var(--ed-danger)'}">
              <template v-if="block.locked">L{{ block.unlockLevel }}</template>
              <template v-else-if="block.cost.pollen">{{ block.cost.stone }}◆ {{ block.cost.pollen }}✿</template>
              <template v-else>{{ block.cost.stone }}◆</template>
            </span>
          </button>
        </div>

      </div>
    </section>
  </template>
</template>

<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef, MAX_ELEVATION } from '../../world/blocks.js';
import { CASTLE_ARCHETYPES, CASTLE_HEIGHT_PRESETS, REEL_LAYOUTS, SANCTUARY_LOCATIONS } from '../../world/locations.js';
import PlantCare from './PlantCare.vue';
import ShrineChemistry from './ShrineChemistry.vue';
import BlockIsoIcon from './BlockIsoIcon.vue';

const store = useStore();
const uiStore = useUiStore();

const dock = ref(null);
const previewPanel = ref(null);
const emit = defineEmits(['dockHeight', 'previewBottom']);
watch([dock, previewPanel], ([bar, panel], _, cleanup) => {
  const element = panel || bar;
  if (!element) return;
  let frame;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (panel) emit('previewBottom', Math.ceil(panel.getBoundingClientRect().bottom) + 4);
      else emit('dockHeight', bar.offsetHeight);
    });
  });
  observer.observe(element);
  cleanup(() => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  });
});

const chapterCollapsed = ref(false);
const buildStyleOpen = ref(false);
const BUILD_SKY_PRESETS = Object.freeze([
  { id: 'dawn', icon: '🌅', label: 'Dawn' },
  { id: 'noon', icon: '☀', label: 'Noon' },
  { id: 'sunset', icon: '🌇', label: 'Sunset' },
  { id: 'night', icon: '🌙', label: 'Night' },
]);

const lastPickedBlock = ref(null);
const DIRECT_BRUSH_IDS = new Set(['raise', 'lower', 'rotate', 'clear', 'skybridge']);

const brushes = [
  ['raise','▲','Raise'], ['lower','▼','Lower'], ['clear','⛏','Break'],
  ['skybridge','⇪','Sky Deck'], ['rotate','↻','Rotate'], ['expand','+','Expand'],
];

function buildShortcut(event) {
  if (uiStore.activeScreen !== 'garden' || store.caring || store.controllingShrine || store.pendingPlantNodeId
    || uiStore.menuOpen || uiStore.stoneMenuOpen || event.defaultPrevented || event.repeat
    || event.altKey || event.shiftKey || event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
  if (store.layoutPreview) {
    if (event.code !== 'Escape') return;
    store.exitGardenSubmode();
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyB' && !event.ctrlKey && !event.metaKey) {
    if (store.gardenView === 'build') store.exitGardenSubmode();
    else openBuildMode();
    event.preventDefault();
    return;
  }
  if (store.gardenView !== 'build') return;
  if (event.code === 'KeyZ') {
    if (store.canUndoBuild) store.undoLastBuild();
  } else if (event.ctrlKey || event.metaKey) return;
  else if (event.code === 'Escape') store.exitGardenSubmode();
  else if (event.code === 'KeyI') store.selectBuildTool(null);
  else if (event.code === 'KeyP') store.toggleBuildPaintMode();
  else if (event.code === 'KeyR') {
    if (store.activeBuildTool !== 'rotate') store.selectBuildTool('rotate');
  } else if (/^Digit[1-9]$/.test(event.code)) {
    const id = buildCards.value[Number(event.code.slice(-1)) - 1].id;
    if (store.activeBuildTool !== id) store.selectBuildTool(id);
  } else return;
  event.preventDefault();
}
onMounted(() => window.addEventListener('keydown', buildShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', buildShortcut));

const activeChapter = computed(() => store.cjmState.activeChapter);
watch(() => activeChapter.value?.id, () => {
  chapterCollapsed.value = false;
});

watch(() => store.activeBuildTool, tool => {
  if (tool && tool !== 'expand' && !DIRECT_BRUSH_IDS.has(tool)) lastPickedBlock.value = tool;
});
const isSculptBrush = computed(() => (
  store.activeBuildTool === 'raise' || store.activeBuildTool === 'lower'
));

function openBuildMode(mode = 'blocks') {
  store.gardenView = 'build';
  store.inspectorOpen = false;
  if (mode === 'expand') {
    if (store.activeBuildTool !== 'expand') store.selectBuildTool('expand');
    return;
  }
  if (DIRECT_BRUSH_IDS.has(mode)) {
    if (store.activeBuildTool !== mode) store.selectBuildTool(mode);
    return;
  }
  if (store.activeBuildTool === 'expand' || DIRECT_BRUSH_IDS.has(store.activeBuildTool)) {
    store.selectBuildTool(lastPickedBlock.value || null);
  }
}


function onPickStructure(blockId) {
  store.selectBuildTool(blockId);
}

const plan = computed(() => store.expansionPlan);
const previewStats = computed(() => store.layoutPreview?.getStats());
const activeArchetypeInfo = computed(() => {
  const chosen = CASTLE_ARCHETYPES.find((a) => a.id === store.layoutArchetype) || CASTLE_ARCHETYPES[0];
  if (chosen.id !== 'auto') return chosen;
  const loc = SANCTUARY_LOCATIONS.find((l) => l.id === uiStore.locationId) || SANCTUARY_LOCATIONS[0];
  const sigId = loc?.archetypes?.[0];
  const sig = CASTLE_ARCHETYPES.find((a) => a.id === sigId);
  return sig
    ? { id: 'auto', icon: sig.icon, label: `Auto (${sig.label})`, desc: sig.desc }
    : chosen;
});

// Store parameters only. Regenerating a preview keeps live plants isolated.
const previousLayouts = ref([]);
watch(() => store.layoutPreview, preview => {
  if (!preview) previousLayouts.value = [];
});
function openGeneratorPreview() {
  buildStyleOpen.value = false;
  store.previewLayout(
    store.ecosystemRef.seed,
    store.layoutScale,
    uiStore.locationId,
    store.layoutArchetype,
    store.layoutHeight,
    store.layoutNoiseStrength,
    store.layoutFloating,
  );
}
function closeBuildMode() {
  buildStyleOpen.value = false;
  store.exitGardenSubmode();
}
function pushPreviewHistory() {
  if (!store.layoutPreview) return;
  previousLayouts.value.push({
    seed: store.layoutPreview.seed,
    scale: store.layoutScale,
    strength: store.layoutNoiseStrength,
    floating: store.layoutFloating,
    locationId: uiStore.locationId,
    timeOfDay: uiStore.timeOfDay,
    archetype: store.layoutArchetype,
    heightPreset: store.layoutHeight,
  });
  if (previousLayouts.value.length > 12) previousLayouts.value.shift();
}
function randomNoiseStep(minPct, maxPct) {
  const steps = Math.max(1, Math.round((maxPct - minPct) / 5));
  return (minPct + Math.floor(Math.random() * (steps + 1)) * 5) / 100;
}
function shuffleLayout(seed) {
  pushPreviewHistory();
  const isManualSeed = Number.isInteger(seed);
  // Every Shuffle ↻ click varies seed AND 3D noise settings (Scale, Relief, Floating) so each roll
  // explores fresh floating-island silhouettes, overhangs & corner-stair layouts; manual seed entry
  // preserves the current sliders deterministically.
  const nextScale = isManualSeed ? store.layoutScale : randomNoiseStep(15, 90);
  const nextStrength = isManualSeed ? store.layoutNoiseStrength : randomNoiseStep(30, 95);
  const nextFloating = isManualSeed ? store.layoutFloating : randomNoiseStep(45, 95);
  store.previewLayout(
    seed,
    nextScale,
    uiStore.locationId,
    store.layoutArchetype,
    store.layoutHeight,
    nextStrength,
    nextFloating,
  );
}
function pickReel(event) {
  const selector = event.target;
  const preset = REEL_LAYOUTS[selector.value];
  selector.value = '';
  if (!preset || !store.layoutPreview) return;
  pushPreviewHistory();
  uiStore.setLocation(preset.locationId);
  uiStore.setTimeOfDay(preset.phase);
  store.previewLayout(preset.seed, .82, preset.locationId, preset.form, 'towering', .86, .85);
}

function pickPreviewLocation(locId) {
  if (!store.layoutPreview) return;
  pushPreviewHistory();
  store.setLocation(locId, { preview: true, seed: store.layoutPreview.seed });
}
function pickPreviewArchetype(archetype) {
  if (!store.layoutPreview || store.layoutArchetype === archetype) return;
  pushPreviewHistory();
  store.previewLayout(
    store.layoutPreview.seed,
    store.layoutScale,
    uiStore.locationId,
    archetype,
    store.layoutHeight,
    store.layoutNoiseStrength,
    store.layoutFloating,
  );
}
function pickPreviewHeight(heightPreset) {
  if (!store.layoutPreview || store.layoutHeight === heightPreset) return;
  pushPreviewHistory();
  store.previewLayout(
    store.layoutPreview.seed,
    store.layoutScale,
    uiStore.locationId,
    store.layoutArchetype,
    heightPreset,
    store.layoutNoiseStrength,
    store.layoutFloating,
  );
}
function previousLayout() {
  const prior = previousLayouts.value.pop();
  if (prior) {
    if (prior.locationId) uiStore.setLocation(prior.locationId);
    if (prior.timeOfDay) uiStore.setTimeOfDay(prior.timeOfDay);
    store.previewLayout(
      prior.seed,
      prior.scale,
      prior.locationId,
      prior.archetype || 'auto',
      prior.heightPreset || 'balanced',
      prior.strength ?? store.layoutNoiseStrength,
      prior.floating ?? store.layoutFloating,
    );
  }
}

function changeSeed(event) {
  const seed = event.target.valueAsNumber;
  if (Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 && seed !== store.layoutPreview.seed) shuffleLayout(seed);
  else event.target.value = store.layoutPreview.seed;
}

function changeScale(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(
      store.layoutPreview.seed,
      pct / 100,
      uiStore.locationId,
      store.layoutArchetype,
      store.layoutHeight,
      store.layoutNoiseStrength,
      store.layoutFloating,
    );
  }
}
function changeNoiseStrength(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(
      store.layoutPreview.seed,
      store.layoutScale,
      uiStore.locationId,
      store.layoutArchetype,
      store.layoutHeight,
      pct / 100,
      store.layoutFloating,
    );
  }
}
function changeFloating(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(
      store.layoutPreview.seed,
      store.layoutScale,
      uiStore.locationId,
      store.layoutArchetype,
      store.layoutHeight,
      store.layoutNoiseStrength,
      pct / 100,
    );
  }
}

const tile = computed(() => store.selectedTile);
const hasFreeGrove = computed(() => store.tilesView.some((t) => t.unlocked && t.blockType === 'grove' && !t.hasFlower));
const pendingSpecimenName = computed(() => {
  if (!store.pendingPlantNodeId) return 'Specimen';
  return store.lineages.find((l) => l.nodeId === store.pendingPlantNodeId)?.name || 'Specimen';
});

const chapterCtaLabel = computed(() => {
  const ch = activeChapter.value;
  if (!ch) return '';
  if (ch.id === 'hanging-grandeur' && store.cjmProgress.parcelsUnlocked >= 1 && store.worldStats.season < 3) {
    return store.simSpeed ? '+1 Season' : 'Resume';
  }
  if (ch.step === 1 && !store.worldStats.plantedCount) {
    return hasFreeGrove.value ? 'Sow Seed' : 'Build Grove';
  }
  return ch.ctaLabel;
});

const slots = [
  ['grove', 'Plant 1 flower · needs nearby water'],
  ['aqueduct', 'Carries water at or below Shrine height'],
  ['canal', 'Irrigates adjacent groves · +2✿/s'],
  ['sluice', 'Cascades water to lower terraces · +3✿/s'],
  ['stair', 'Connects terrace tiers · strong stone yield'],
  ['pillar', 'Links level pillars · steady resource yield'],
  ['pavilion', 'Shelters nearby groves · royal colonnade'],
  ['apiary', 'Bees harvest Pollen & cross-pollinate'],
  ['shrine', 'Creates a new spring & chemistry hub'],
];
const buildCards = computed(() => slots.map(([id, effect]) => {
  const block = getBlockDef(id);
  return {
    ...block, effect,
    locked: block.unlockLevel > store.sanctuaryLevel,
    affordable: store.canAfford(block.cost),
  };
}));

const selectedBuildDef = computed(() => {
  const id = store.activeBuildTool;
  if (!id || id === 'expand' || DIRECT_BRUSH_IDS.has(id)) return null;
  return buildCards.value.find(block => block.id === id);
});

const canAffordSelectedBlock = computed(() => (
  selectedBuildDef.value ? store.canAfford(selectedBuildDef.value.cost) : false
));

const selectedBlockNeedsStone = computed(() => {
  const def = selectedBuildDef.value;
  if (!def) return false;
  return (def.cost.stone || 0) > store.resources.stone;
});

const selectedBlockShortfall = computed(() => {
  const def = selectedBuildDef.value;
  if (!def) return '';
  const needStone = Math.max(0, (def.cost.stone || 0) - store.resources.stone);
  const needPollen = Math.max(0, (def.cost.pollen || 0) - store.resources.pollen);
  const parts = [];
  if (needStone > 0) parts.push(`${needStone} more Stone`);
  if (needPollen > 0) parts.push(`${needPollen} more Pollen`);
  return parts.length ? `Need ${parts.join(' & ')} to build` : '';
});

const canAffordSculpt = computed(() => store.canAfford({ stone: 20, pollen: 0 }));
const canAffordSkyBridge = computed(() => store.canAfford({ stone: 65, pollen: 0 }));
const isLastShrine = computed(() => (
  tile.value?.blockType === 'shrine' && store.unlockedShrines.length <= 1
));

const irrigationStatus = computed(() => {
  const t = tile.value;
  if (!t || !t.unlocked) return { label: 'Locked', color: 'var(--ed-text-muted)' };
  if (t.blockType === 'shrine') return { label: 'Water Source', color: 'var(--ed-water)' };
  const pct = Math.round((t.irrigation || 0) * 100);
  if (t.irrigation >= 0.45) return { label: `Irrigated`, color: 'var(--ed-emerald)' };
  if (pct > 0) return { label: 'Low water — connect aqueducts', color: 'var(--ed-terracotta)' };
  return { label: 'Dry — connect water from Shrine', color: 'var(--ed-terracotta)' };
});

const unlockCost = computed(() => {
  const t = tile.value;
  if (!t) return { stone: 60, pollen: 0 };
  return store.ecosystemRef.parcelCost(t.index, store.worldStats.unlockedCount);
});

function romanTier(elev) {
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][elev] || 'I';
}

function formatCost(cost) {
  if (!cost) return 'Free';
  const parts = [];
  if (cost.stone) parts.push(`${cost.stone}◆`);
  if (cost.pollen) parts.push(`${cost.pollen}✿`);
  return parts.length ? parts.join(' ') : 'Free';
}

function sowQuickFounder() {
  if (!tile.value) return;
  const pick = store.founderCatalog[(store.ecosystemRef.seed + tile.value.index + store.worldStats.season) % store.founderCatalog.length] || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
}
</script>

<style scoped>
.build-tools, .block-slots {
  display: grid;
  grid-template-columns: repeat(7, minmax(0,1fr));
  gap: 3px;
}
.block-slots { grid-template-columns: repeat(9, minmax(0,1fr)); }
.build-tools button, .block-slots button {
  position: relative; display: flex; flex-direction: column; align-items: center;
  justify-content: center; min-width: 0; min-height: 36px; padding: 2px 0;
  background: var(--ed-card-muted); color: var(--ed-text); border-radius: 8px;
  border: 1px solid var(--ed-border); font-size: 11px; font-weight: 600;
}
.block-slots button { padding-top: 9px; }
.block-slots b { position: absolute; left: 3px; top: 0; font-size: 10px; }
.build-tools button[aria-pressed=true], .block-slots button[aria-pressed=true] {
  background: var(--ed-emerald-tint); border-color: var(--ed-emerald);
  box-shadow: inset 0 -3px var(--ed-emerald);
}
.build-tools button:disabled { opacity: .48; }
@media (max-width: 639px) {
  .build-tools, .block-slots { gap: 2px; }
  .build-tools button, .block-slots button { font-size: 10px; }
  .build-tools button { letter-spacing: -0.035em; }
  .build-guide-strip .truncate { white-space: normal; overflow-wrap: anywhere; }
}
@media (min-width: 640px) {
  .build-tools button { flex-direction: row; gap: 5px; }
}

.garden-dock-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  height: 38px;
  padding: 0 0.65rem;
  border-radius: 11px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
}

@media (min-width: 640px) {
  .garden-dock-btn {
    height: 40px;
    padding: 0 0.85rem;
    font-size: 12.5px;
    gap: 0.4rem;
  }
}

.garden-dock-btn:hover {
  border-color: var(--ed-border-strong);
}

.garden-dock-btn:active {
  transform: scale(0.97);
}

.garden-dock-btn-build {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
  font-weight: 700;
}

:global([data-theme='dark']) .garden-dock-btn-build {
  color: #06180d;
}

.garden-dock-btn-build:hover {
  background: var(--ed-lapis-soft);
  border-color: var(--ed-lapis-soft);
}

.dock-count-pill {
  border-radius: 999px;
  padding: 0.05rem 0.38rem;
  font-size: 10.5px;
  font-weight: 700;
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
}


.build-paint-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.22rem;
  height: 30px;
  padding: 0 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border-strong);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 140ms ease, transform 100ms ease;
}

.build-paint-btn:hover {
  border-color: var(--ed-emerald);
}

.build-paint-btn:active {
  transform: scale(0.96);
}

.build-paint-active {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .build-paint-active {
  color: #06180d;
}


.build-util-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  min-width: 30px;
  padding: 0 0.5rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 140ms ease;
}

.build-util-btn[aria-pressed=true] {
  border-color: var(--ed-emerald);
  color: var(--ed-emerald);
}
.build-tools button:focus-visible, .block-slots button:focus-visible, .build-util-btn:focus-visible {
  outline: 2px solid var(--ed-emerald);
  outline-offset: -2px;
}
.build-util-btn:hover {
  border-color: var(--ed-border-strong);
}

.build-done-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 0.6rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border-strong);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 140ms ease;
}

.build-done-btn:hover {
  border-color: var(--ed-gold);
}

/* Live Instruction Strip */
.build-guide-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.28rem 0.55rem;
  border-radius: 9px;
  background: var(--ed-card-muted);
  border: 1px solid var(--ed-border);
  min-height: 30px;
}

.build-guide-warn {
  border-color: color-mix(in srgb, var(--ed-danger) 45%, var(--ed-border));
}

.step-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  width: 18px;
  border-radius: 999px;
  background: var(--ed-emerald);
  color: #ffffff;
  font-size: 10px;
  font-weight: 800;
  flex-shrink: 0;
}

:global([data-theme='dark']) .step-badge {
  color: #06180d;
}

.build-mini-cta {
  height: 24px;
  padding: 0 0.5rem;
  border-radius: 6px;
  background: var(--ed-gold-btn-bg);
  border: 1px solid var(--ed-gold);
  color: var(--ed-gold-btn-text);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.preview-loc-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.26rem;
  height: 29px;
  padding: 0 0.42rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 10.5px;
  font-weight: 700;
  min-width: 0;
  cursor: pointer;
  transition: border-color 140ms ease;
}

.preview-loc-chip:hover {
  border-color: var(--ed-border-strong);
}

.preview-loc-chip-active {
  background: var(--ed-emerald-tint);
  border-color: var(--ed-emerald);
  color: var(--ed-text);
  box-shadow: 0 0 0 1px var(--ed-emerald-glow);
}

.preview-arch-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 25px;
  padding: 0 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.preview-arch-chip:hover {
  border-color: var(--ed-border-strong);
  color: var(--ed-text);
}

.preview-arch-chip-active {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .preview-arch-chip-active {
  color: #06180d;
}

.preview-height-chip {
  height: 26px;
  padding: 0 0.45rem;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}

.preview-height-chip-active {
  background: var(--ed-card);
  color: var(--ed-text);
  box-shadow: var(--ed-shadow-sm);
}

.preview-back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  width: 32px;
  border-radius: 8px;
  border: 1px solid var(--ed-border-strong);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}

.preview-back-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.preview-loc-dots {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.preview-loc-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.22);
}

</style>
