<template>
  <!-- Layout Preview Mode (Top Generator Controls + Bottom Apply Bar) -->
  <template v-if="store.layoutPreview">
    <div class="fixed top-[calc(52px+env(safe-area-inset-top,0px))] z-30 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[432px] max-w-[calc(100vw-16px)] ed-card p-2.5 sm:p-3 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button
            type="button"
            class="build-util-btn !h-9 disabled:opacity-40"
            :disabled="!previousLayouts.length"
            aria-label="Previous layout"
            title="Previous layout"
            @click="previousLayout"
          >←</button>
          <label class="flex items-center gap-1.5 min-w-0">
            <span class="text-[11px] font-semibold shrink-0" style="color: var(--ed-text-muted)">Seed</span>
            <input
              aria-label="Layout seed"
              class="ed-card-muted rounded-lg w-[92px] sm:w-[100px] px-2 py-1 text-xs font-mono-num font-bold outline-none"
              style="color: var(--ed-text)"
              type="number"
              min="0"
              max="4294967295"
              :value="store.layoutPreview.seed"
              @change="changeSeed"
            />
          </label>
        </div>
        <button type="button" class="ed-btn !py-1 !px-2.5 !min-h-[34px] shrink-0" @click="shuffleLayout()">
          Shuffle ↻
        </button>
      </div>

      <label class="flex items-center gap-2 text-xs font-semibold">
        <span class="ed-kicker shrink-0">Relief</span>
        <span class="text-[10px] font-medium uppercase tracking-wider shrink-0" style="color: var(--ed-text-muted)">Broad</span>
        <input
          aria-label="Terrain relief scale"
          class="ed-slider flex-1 min-w-0 cursor-pointer"
          type="range"
          min="0"
          max="100"
          step="5"
          :value="Math.round(store.layoutScale * 100)"
          @change="changeScale"
        />
        <span class="text-[10px] font-medium uppercase tracking-wider shrink-0" style="color: var(--ed-text-muted)">Intricate</span>
      </label>

      <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num">
        <span class="ed-pill-stone px-2 py-0.5">{{ previewStats.groveCount }} groves</span>
        <span class="ed-pill-stone px-2 py-0.5" style="color: var(--ed-water)">{{ previewStats.irrigatedGroveCount }} irrigated</span>
        <span class="ed-pill-stone px-2 py-0.5">{{ previewStats.flowingWaterTiles }} water tiles</span>
      </div>
    </div>

    <div class="fixed bottom-[calc(60px+var(--ed-safe-bottom))] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[432px] max-w-[calc(100vw-16px)] ed-card p-2.5 sm:p-3 z-30 space-y-2">
      <p
        class="text-xs leading-snug"
        :style="{ color: previewStats.groveCount < store.worldStats.plantedCount ? 'var(--ed-danger)' : 'var(--ed-text-muted)' }"
      >
        {{ previewStats.groveCount < store.worldStats.plantedCount
          ? `Too few groves (${previewStats.groveCount}) for your ${store.worldStats.plantedCount} living plants. Tap Shuffle for another layout.`
          : 'Your plants and unlocked parcels are preserved. Terrace blocks reshape to match this preview.' }}
      </p>
      <div class="flex items-center justify-between gap-2">
        <button type="button" class="ed-btn !min-h-[38px]" @click="store.layoutPreview = null">Cancel</button>
        <button
          type="button"
          class="ed-btn ed-btn-lapis uppercase tracking-wider flex-1 !min-h-[38px]"
          :disabled="previewStats.groveCount < store.worldStats.plantedCount"
          @click="store.generateNewProceduralWorld()"
        >
          Apply Layout
        </button>
      </div>
    </div>
  </template>

  <!-- Main Garden HUD: Slim Top Objective Chip + 1 Unified Bottom Context Dock -->
  <template v-else>
    <!-- 1. Slim Single-Line Active Objective / Royal Commission Chip below 48px Header -->
    <div
      v-if="topGuideBanner && !store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="pointer-events-none fixed top-[54px] inset-x-2 z-30 flex justify-center"
    >
      <div
        v-if="!chapterCollapsed"
        class="pointer-events-auto ed-card px-2.5 py-1.5 min-h-[38px] w-full max-w-[468px] flex items-center justify-between gap-1.5 shadow-sm"
        :style="topGuideBanner.claimable ? { borderColor: 'var(--ed-gold)' } : {}"
      >
        <span
          class="rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num uppercase tracking-wider shrink-0"
          :style="topGuideBanner.claimable
            ? { background: 'var(--ed-gold-tint)', color: 'var(--ed-gold)' }
            : { background: 'var(--ed-emerald-tint)', color: 'var(--ed-emerald)' }"
        >
          {{ topGuideBanner.tag }}
        </span>
        <span
          class="text-xs font-bold truncate min-w-0 flex-1"
          style="color: var(--ed-text)"
          :title="topGuideBanner.subtitle"
        >
          {{ topGuideBanner.title }}
        </span>
        <span
          v-if="topGuideBanner.progress"
          class="hidden sm:inline text-[10.5px] font-mono-num shrink-0"
          style="color: var(--ed-text-muted)"
        >
          {{ topGuideBanner.progress }}
        </span>
        <button
          v-if="topGuideBanner.claimable"
          type="button"
          class="ed-btn ed-btn-gold shrink-0 !py-1 !px-2.5 !min-h-[28px] !text-[11px] whitespace-nowrap"
          @click="store.claimRoyalCommission(topGuideBanner.id)"
        >
          Claim +{{ topGuideBanner.reward.stone }}◆
        </button>
        <button
          v-else
          type="button"
          class="ed-btn ed-btn-lapis shrink-0 !py-1 !px-2.5 !min-h-[28px] !text-[11px] whitespace-nowrap"
          @click="onFollowTopGuide"
        >
          {{ topGuideBanner.ctaLabel }} →
        </button>
        <button
          type="button"
          class="h-6 w-6 rounded-md flex items-center justify-center text-xs shrink-0 cursor-pointer"
          style="color: var(--ed-text-muted)"
          aria-label="Minimize objective bar"
          title="Minimize objective"
          @click="chapterCollapsed = true"
        >
          —
        </button>
      </div>

      <button
        v-else
        type="button"
        class="pointer-events-auto ed-surface rounded-full px-3 py-1 text-[11px] font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
        @click="chapterCollapsed = false"
      >
        <span
          class="h-2 w-2 rounded-full shrink-0"
          :style="{ background: topGuideBanner.claimable ? 'var(--ed-gold)' : 'var(--ed-emerald)' }"
          aria-hidden="true"
        />
        <span class="truncate max-w-[210px]">{{ topGuideBanner.tag }}: {{ topGuideBanner.title }}</span>
        <span class="opacity-60">▾</span>
      </button>
    </div>

    <!-- Planting Specimen Mode Banner (from Lab or Codex) -->
    <div
      v-if="store.pendingPlantNodeId"
      class="pointer-events-auto fixed top-[54px] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[440px] max-w-[calc(100vw-16px)] z-40 ed-card px-3 py-2 flex flex-wrap items-center justify-between gap-2"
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
            ? 'Tap any outlined empty Grove in the garden to root it (★ Kept).'
            : 'All Groves are occupied — build a new Botanical Grove first.' }}
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          v-if="!hasFreeGrove"
          type="button"
          class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px]"
          @click="store.beginBuildingGroveFromPlanting()"
        >
          + Build Grove
        </button>
        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !min-h-[32px]"
          @click="store.pendingPlantNodeId = null"
        >
          Cancel
        </button>
      </div>
    </div>

    <!-- ======================================================================
         2. UNIFIED BOTTOM CONTEXT DOCK (One Dock per Tile State — Zero Duplicate Popups)
         ====================================================================== -->
    <!-- 2A: Planted Grove -> PlantCare -->
    <PlantCare v-if="store.caring" />

    <!-- 2B: Spring Shrine -> ShrineChemistry -->
    <ShrineChemistry v-else-if="store.controllingShrine" />

    <!-- 2C: Empty Grove, Other Architecture, or Locked Outer Parcel Context Dock -->
    <section
      v-else-if="tile && store.inspectorOpen && !store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="context-dock"
      aria-label="Selected terrace context"
    >
      <div class="ed-card px-3 sm:px-3.5 py-2.5 sm:py-3 space-y-2.5 max-h-[46dvh] overflow-y-auto ed-scroll-y">
        <!-- Context Header -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <BlockIsoIcon :type="tile.unlocked ? tile.blockType : 'expand'" size="xs" />
            <div class="min-w-0 leading-tight">
              <div class="flex items-center gap-1.5 flex-wrap">
                <strong class="text-xs sm:text-sm font-bold truncate">
                  {{ tile.unlocked ? tile.def.name : 'Locked Outer Parcel' }}
                </strong>
                <span class="text-[10.5px] font-mono-num" style="color: var(--ed-text-muted)">
                  Tier {{ romanTier(tile.elevation) }} · ({{ tile.x + 1 }}, {{ tile.z + 1 }})
                </span>
              </div>
              <div v-if="tile.unlocked" class="flex flex-wrap items-center gap-1.5 text-[10.5px] mt-0.5">
                <span class="font-semibold font-mono-num" :style="{ color: irrigationStatus.color }">
                  💧 {{ Math.round(tile.irrigation * 100) }}% {{ irrigationStatus.label }}
                </span>
                <span class="font-mono-num" style="color: var(--ed-text-muted)">
                  · ☀ {{ Math.round(tile.sunlight * 100) }}%
                </span>
                <span
                  v-if="microclimateBadge"
                  class="rounded px-1.5 py-0 text-[10px] font-bold"
                  style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
                >
                  {{ microclimateBadge }}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            class="ed-btn !p-0 h-8 w-8 text-sm leading-none shrink-0"
            aria-label="Close terrace dock"
            @click="store.inspectorOpen = false"
          >
            ×
          </button>
        </div>

        <!-- EMPTY GROVE: Seed Library Picker + Forage Wild Seed + Nursery Bed Status -->
        <template v-if="tile.unlocked && tile.blockType === 'grove'">
          <div
            v-if="tile.irrigation >= 0.38"
            class="rounded-lg px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
            style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
          >
            <span style="color: var(--ed-text-muted)">
              <strong style="color: var(--ed-emerald)">✦ Active Nursery Bed</strong>
              — catches wild bee cross-seedlings on even seasons when left open.
            </span>
          </div>

          <!-- Saved Codex Lineages Quick-Plant Strip -->
          <div v-if="store.lineages.length" class="space-y-1">
            <span class="ed-kicker block">Plant from Codex</span>
            <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                v-for="lin in store.lineages.slice(0, 6)"
                :key="lin.nodeId"
                type="button"
                class="ed-card-muted px-2.5 py-1.5 rounded-lg text-left shrink-0 hover:border-[var(--ed-emerald)] transition-colors cursor-pointer max-w-[148px]"
                @click="plantFromDock(lin.nodeId)"
              >
                <div class="text-[11px] font-bold truncate">{{ lin.name }}</div>
                <div class="text-[10px] font-mono-num" style="color: var(--ed-text-muted)">
                  G{{ lin.generation }}{{ lin.guestStock ? ' · Guest' : '' }}
                </div>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
            <button
              type="button"
              class="ed-btn ed-btn-lapis !py-1.5 !px-3 !min-h-[36px] flex-1 whitespace-nowrap"
              :disabled="!store.canAfford(store.forageSeedCost)"
              @click="store.forageWildSeed({ plantOnTileIndex: tile.index })"
            >
              ✦ Forage &amp; Plant · {{ store.forageSeedCost.freeRescue ? 'Free' : `${store.forageSeedCost.pollen}✿` }}
            </button>
            <button
              type="button"
              class="ed-btn !py-1.5 !px-2.5 !min-h-[36px]"
              @click="sowQuickFounder"
            >
              Sow Founder
            </button>
            <button
              type="button"
              class="ed-btn !py-1.5 !px-2.5 !min-h-[36px]"
              @click="openBuildMode('blocks')"
            >
              Edit
            </button>
          </div>
        </template>

        <!-- OTHER UNLOCKED ARCHITECTURE / HYDROLOGY / MICROCLIMATE BLOCK -->
        <template v-else-if="tile.unlocked">
          <p class="text-xs leading-snug" style="color: var(--ed-text-muted)">
            {{ tile.def.description }}
          </p>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-if="tile.blockType === 'plaza'"
              type="button"
              class="ed-btn ed-btn-lapis !py-1 !px-3 !min-h-[34px] flex-1"
              @click="openBuildMode('blocks')"
            >
              Build on Terrace
            </button>
            <button
              v-else
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              @click="store.rotateSelectedBlock()"
            >
              ↻ Rotate
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              :disabled="tile.elevation <= 0 || !canAffordSculpt"
              @click="store.sculptSelectedElevation(-1)"
            >
              ▼ Lower 20◆
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              :disabled="tile.elevation >= MAX_ELEVATION || !canAffordSculpt"
              @click="store.sculptSelectedElevation(1)"
            >
              ▲ Raise 20◆
            </button>
            <button
              v-if="tile.blockType !== 'plaza' && !isLastShrine"
              type="button"
              class="ed-btn ed-btn-danger !py-1 !px-2.5 !min-h-[34px] ml-auto"
              title="Clear to open terrace (50% Stone refund)"
              @click="store.clearTileBlock(tile.index)"
            >
              ✕ Clear
            </button>
          </div>
        </template>

        <!-- LOCKED OUTER EXPANSION PARCEL -->
        <template v-else>
          <p class="text-xs leading-snug" style="color: var(--ed-text-muted)">
            Expand your Hanging Gardens outward to unlock new elevations, aqueduct routes, and grove beds.
          </p>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="ed-btn ed-btn-gold !py-1.5 !px-3 !min-h-[36px] flex-1"
              @click="store.unlockSelectedParcel(tile.index)"
            >
              Unlock Parcel · {{ formatCost(unlockCost) }}
            </button>
            <button
              v-if="plan.indices.length > 1"
              type="button"
              class="ed-btn ed-btn-lapis !py-1.5 !px-3 !min-h-[36px]"
              @click="store.autoExpand()"
            >
              Auto +{{ plan.indices.length }} · {{ formatCost(plan.cost) }}
            </button>
          </div>
        </template>
      </div>
    </section>

    <!-- 2D: Unselected Garden State -> Minimalist Floating [Build] [Shrine] Pill -->
    <div
      v-else-if="!store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="pointer-events-none fixed z-30 bottom-[calc(62px+var(--ed-safe-bottom))] inset-x-2 flex justify-center"
    >
      <div class="pointer-events-auto ed-surface rounded-2xl p-1.5 flex items-center justify-center gap-1.5 shadow-lg max-w-full">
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
          v-if="store.worldStats.plantedCount"
          type="button"
          class="garden-dock-btn"
          @click="store.showCare()"
        >
          <span class="text-xs" style="color: var(--ed-emerald)" aria-hidden="true">✿</span>
          <span>Groves</span>
          <span class="dock-count-pill font-mono-num">{{ store.worldStats.plantedCount }}</span>
        </button>
      </div>
    </div>

    <!-- ======================================================================
         2E: MODULAR BLOCK BUILD DOCK (7 Focused Progressive Blocks + Sculpt Tools)
         ====================================================================== -->
    <section
      v-if="!store.pendingPlantNodeId && store.gardenView === 'build'"
      class="pointer-events-none fixed bottom-[calc(58px+var(--ed-safe-bottom))] inset-x-0 z-30 flex justify-center px-1.5 sm:px-3"
      aria-label="Build Sanctuary"
    >
      <div ref="dock" class="pointer-events-auto relative w-[min(calc(100vw-12px),720px)] max-w-full ed-surface rounded-2xl border px-2.5 sm:px-3.5 pt-2 pb-2 shadow-lg overflow-hidden">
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

        <div class="build-tools" role="toolbar" aria-label="Direct build tools">
          <button
            v-for="[id, icon, label] in brushes"
            :key="id"
            type="button"
            :title="label"
            :aria-label="label"
            :aria-pressed="store.activeBuildTool === id"
            @click="store.selectBuildTool(id)"
          >
            <span aria-hidden="true">{{ icon }}</span>{{ label }}
          </button>
          <button type="button" title="Undo (Z)" :disabled="!store.canUndoBuild" @click="store.undoLastBuild()">↩ Undo</button>
        </div>

        <div class="flex items-center justify-between gap-1 my-1">
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="build-paint-btn"
              title="Paint (P)"
              :aria-pressed="store.buildPaintMode"
              :class="{ 'build-paint-active': store.buildPaintMode }"
              @click="store.toggleBuildPaintMode()"
            >
              ✎ Paint
            </button>
            <button
              type="button"
              class="build-util-btn"
              :aria-pressed="!store.activeBuildTool"
              title="Inspect (I)"
              @click="store.selectBuildTool(null)"
            >
              Inspect
            </button>
            <button
              v-if="tile && tile.unlocked && buildCards.some((b) => b.id === tile.blockType) && store.activeBuildTool !== tile.blockType"
              type="button"
              class="build-util-btn"
              :title="`Sample ${tile.def.name} brush`"
              @click="store.pickBuildBlock(tile.index)"
            >
              Pick {{ tile.def.shortLabel }}
            </button>
          </div>

          <div class="flex items-center gap-1">
            <button
              v-if="!store.simSpeed"
              type="button"
              class="build-util-btn"
              title="Advance one season"
              @click="store.stepSeason(1)"
            >
              +1<span class="hidden md:inline"> season</span>
            </button>
            <button
              type="button"
              class="build-util-btn"
              title="Preview procedural sanctuary layouts"
              @click="store.previewLayout()"
            >
              Layouts
            </button>
            <button
              type="button"
              class="build-done-btn"
              aria-label="Exit Build mode"
              @click="store.exitGardenSubmode()"
            >
              Done ×
            </button>
          </div>
        </div>

        <!-- Live Instruction & Microclimate / Hydrology Strip -->
        <div
          class="build-guide-strip mb-1.5"
          :class="{ 'build-guide-warn': Boolean(selectedBlockShortfall) || (isSculptBrush && !canAffordSculpt) || (store.activeBuildTool === 'skybridge' && !canAffordSkyBridge) }"
        >
          <template v-if="store.activeBuildTool === 'raise'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">▲</span>
              <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                <strong>Tap any terrace to lift +1 tier (20 ◆)</strong>
                <span style="color: var(--ed-text-muted)"> · Creates waterfall cascades &amp; higher sunlight.</span>
              </div>
            </div>
            <button v-if="!canAffordSculpt" type="button" class="build-mini-cta shrink-0" @click="uiStore.toggleStoneMenu()">+ Stone</button>
          </template>

          <template v-else-if="store.activeBuildTool === 'lower'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">▼</span>
              <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                <strong>Tap any terrace to lower -1 tier (20 ◆)</strong>
                <span style="color: var(--ed-text-muted)"> · Routes downhill channels from Spring Shrines.</span>
              </div>
            </div>
            <button v-if="!canAffordSculpt" type="button" class="build-mini-cta shrink-0" @click="uiStore.toggleStoneMenu()">+ Stone</button>
          </template>

          <template v-else-if="store.activeBuildTool === 'skybridge'">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="step-badge">⇪</span>
              <div class="text-[11px] sm:text-[11.5px] font-medium truncate">
                <strong>Tap a lower terrace to span a hanging Sky Deck 3 tiers above (65 ◆)</strong>
              </div>
            </div>
            <button v-if="!canAffordSkyBridge" type="button" class="build-mini-cta shrink-0" @click="uiStore.toggleStoneMenu()">+ Stone</button>
          </template>

          <template v-else-if="store.activeBuildTool === 'rotate'">
            <div class="flex items-center gap-2 min-w-0 flex-1 text-[11px] sm:text-[11.5px] font-medium truncate">
              <span class="step-badge">↻</span>
              <strong>Tap any structure to rotate 90° (Free).</strong>
            </div>
          </template>

          <template v-else-if="store.activeBuildTool === 'clear'">
            <div class="flex items-center gap-2 min-w-0 flex-1 text-[11px] sm:text-[11.5px] font-medium truncate">
              <span class="step-badge" style="background: var(--ed-danger)">✕</span>
              <span><strong>Tap any structure to clear</strong> (50% ◆ Stone refund; right-click also breaks/lowers).</span>
            </div>
          </template>

          <template v-else-if="store.activeBuildTool === 'expand'">
            <div class="min-w-0 flex-1 text-[11px]">
              <strong>{{ store.worldStats.unlockedCount }} / 49 parcels</strong>
              <span v-if="plan.nextCost" style="color: var(--ed-text-muted)"> · Next plot {{ formatCost(plan.nextCost) }}</span>
              <span v-else style="color: var(--ed-emerald)"> · All parcels unlocked</span>
            </div>
            <button v-if="plan.indices.length" class="ed-btn ed-btn-lapis !min-h-[32px] !py-1" @click="store.autoExpand()">
              Auto-Expand +{{ plan.indices.length }} · {{ formatCost(plan.cost) }}
            </button>
            <button v-else-if="plan.nextCost" class="build-mini-cta" @click="uiStore.toggleStoneMenu()">+ Stone</button>
          </template>

          <template v-else-if="selectedBuildDef">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <BlockIsoIcon :type="selectedBuildDef.id" size="xs" />
              <div class="min-w-0 flex-1 leading-tight">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <strong class="text-[11.5px] font-bold truncate">{{ selectedBuildDef.name }}</strong>
                  <span
                    class="rounded px-1.5 py-0.5 text-[10px] font-bold font-mono-num shrink-0"
                    :style="canAffordSelectedBlock && !selectedBuildDef.locked
                      ? { background: 'var(--ed-emerald-tint)', color: 'var(--ed-emerald)' }
                      : { background: 'color-mix(in srgb, var(--ed-danger) 14%, transparent)', color: 'var(--ed-danger)' }"
                  >
                    {{ selectedBuildDef.locked ? `Unlocks LV ${selectedBuildDef.unlockLevel}` : formatCost(selectedBuildDef.cost) }}
                  </span>
                  <span class="hidden sm:inline text-[11px] truncate" style="color: var(--ed-text-muted)">
                    · {{ selectedBuildDef.effect }}
                  </span>
                </div>
                <div
                  class="text-[10.5px] truncate mt-0.5 font-medium"
                  :style="{ color: selectedBlockShortfall || selectedBuildDef.locked ? 'var(--ed-danger)' : 'var(--ed-emerald)' }"
                >
                  <template v-if="selectedBuildDef.locked">
                    Reach Sanctuary Rank LV {{ selectedBuildDef.unlockLevel }} via Commissions &amp; Milestones
                  </template>
                  <template v-else-if="selectedBlockShortfall">
                    {{ selectedBlockShortfall }}
                  </template>
                  <template v-else>
                    {{ selectedBuildDef.effect }}
                  </template>
                </div>
              </div>
            </div>
            <button v-if="selectedBlockNeedsStone && !selectedBuildDef.locked" type="button" class="build-mini-cta shrink-0" @click="uiStore.toggleStoneMenu()">
              + Stone
            </button>
          </template>

          <template v-else>
            <div class="flex items-center gap-1.5 min-w-0 flex-1 text-[11px] sm:text-[11.5px] truncate">
              <span class="step-badge">1</span>
              <span>
                <strong>Select a block (1–7) or brush</strong>
                <span class="hidden sm:inline" style="color: var(--ed-text-muted)"> · Middle-click picks · Right-click breaks/lowers</span>
              </span>
            </div>
          </template>
        </div>

        <!-- 7 Progressive Functional & Microclimate Blocks (Lv 1 -> Lv 6) -->
        <div class="block-slots" role="group" aria-label="Block hotbar">
          <button
            v-for="(block, index) in buildCards"
            :key="block.id"
            type="button"
            :aria-label="(index + 1) + ' ' + block.name + ' ' + formatCost(block.cost)"
            :aria-pressed="store.activeBuildTool === block.id"
            :class="{ 'opacity-55': block.locked }"
            :title="block.name + ' · ' + (block.locked ? `Unlocks at LV ${block.unlockLevel}` : formatCost(block.cost)) + ' · ' + block.description"
            @click="onPickStructure(block.id)"
          >
            <b>{{ index + 1 }}</b>
            <BlockIsoIcon :type="block.id" size="xs" />
            <span class="hidden sm:block truncate max-w-full px-0.5">{{ block.shortName }}</span>
            <span :style="{ color: block.locked ? 'var(--ed-gold)' : (block.affordable ? 'var(--ed-text)' : 'var(--ed-danger)') }">
              {{ block.locked ? 'LV ' + block.unlockLevel : formatCostCompact(block.cost) }}
            </span>
          </button>
        </div>
      </div>
    </section>
  </template>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef, MAX_ELEVATION } from '../../world/blocks.js';
import BlockIsoIcon from './BlockIsoIcon.vue';
import PlantCare from './PlantCare.vue';
import ShrineChemistry from './ShrineChemistry.vue';

const store = useStore();
const uiStore = useUiStore();

const dock = ref(null);
const emit = defineEmits(['dockHeight']);
watch(dock, (element, _, cleanup) => {
  if (!element) return;
  let frame;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => emit('dockHeight', element.offsetHeight));
  });
  observer.observe(element);
  cleanup(() => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  });
});

const chapterCollapsed = ref(false);
const lastPickedBlock = ref(null);
const DIRECT_BRUSH_IDS = new Set(['raise', 'lower', 'rotate', 'clear', 'skybridge']);

const brushes = [
  ['raise', '▲', 'Raise'],
  ['lower', '▼', 'Lower'],
  ['clear', '⛏', 'Break'],
  ['skybridge', '⇪', 'Sky Deck'],
  ['rotate', '↻', 'Rotate'],
  ['expand', '+', 'Expand'],
];

function buildShortcut(event) {
  if (
    uiStore.activeScreen !== 'garden'
    || store.caring
    || store.controllingShrine
    || store.pendingPlantNodeId
    || uiStore.menuOpen
    || uiStore.stoneMenuOpen
    || event.defaultPrevented
    || event.repeat
    || event.altKey
    || event.shiftKey
    || event.target?.closest?.('input, textarea, select, [contenteditable]')
  ) return;
  if (store.layoutPreview) {
    if (event.code !== 'Escape') return;
    store.layoutPreview = null;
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
  } else if (/^Digit[1-7]$/.test(event.code)) {
    const card = buildCards.value[Number(event.code.slice(-1)) - 1];
    if (card && store.activeBuildTool !== card.id) store.selectBuildTool(card.id);
  } else return;
  event.preventDefault();
}

onMounted(() => window.addEventListener('keydown', buildShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', buildShortcut));

const activeChapter = computed(() => store.cjmState.activeChapter);
const claimableCommission = computed(() => store.cjmState.claimableCommission);
const leadCommission = computed(() => store.cjmState.commissions?.[0] || null);

const hasFreeGrove = computed(() => store.tilesView.some((t) => t.unlocked && t.blockType === 'grove' && !t.hasFlower));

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

const topGuideBanner = computed(() => {
  if (claimableCommission.value) {
    const c = claimableCommission.value;
    return {
      id: c.id,
      tag: '✦ Ready',
      title: c.title,
      subtitle: c.subtitle,
      progress: c.progressLabel,
      reward: c.reward,
      claimable: true,
      ctaLabel: 'Claim',
      item: c,
    };
  }
  if (activeChapter.value) {
    const ch = activeChapter.value;
    return {
      id: ch.id,
      tag: `Act I · ${ch.step}/${store.cjmState.totalChapters}`,
      title: ch.title,
      subtitle: ch.statusHint || ch.subtitle,
      progress: ch.statusHint || `+${ch.reward.stone}◆`,
      reward: ch.reward,
      claimable: false,
      ctaLabel: chapterCtaLabel.value,
      item: ch,
    };
  }
  if (leadCommission.value) {
    const c = leadCommission.value;
    return {
      id: c.id,
      tag: 'Commission',
      title: c.title,
      subtitle: c.subtitle,
      progress: c.progressLabel,
      reward: c.reward,
      claimable: false,
      ctaLabel: 'Codex',
      isCodexLink: true,
      item: c,
    };
  }
  return null;
});

watch(() => topGuideBanner.value?.id, () => {
  chapterCollapsed.value = false;
});

function onFollowTopGuide() {
  const b = topGuideBanner.value;
  if (!b) return;
  if (b.isCodexLink) {
    uiStore.setScreen('lineage');
    return;
  }
  store.followChapter(b.item);
}

watch(() => store.activeBuildTool, (tool) => {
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

const previousLayouts = ref([]);
watch(() => store.layoutPreview, (preview) => {
  if (!preview) previousLayouts.value = [];
});

function shuffleLayout(seed) {
  previousLayouts.value.push({ seed: store.layoutPreview.seed, scale: store.layoutScale });
  if (previousLayouts.value.length > 12) previousLayouts.value.shift();
  store.previewLayout(seed);
}

function previousLayout() {
  const prior = previousLayouts.value.pop();
  if (prior) store.previewLayout(prior.seed, prior.scale);
}

function changeSeed(event) {
  const seed = event.target.valueAsNumber;
  if (Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 && seed !== store.layoutPreview.seed) shuffleLayout(seed);
  else event.target.value = store.layoutPreview.seed;
}

function changeScale(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(store.layoutPreview.seed, pct / 100);
  }
}

const tile = computed(() => store.selectedTile);
const pendingSpecimenName = computed(() => {
  if (!store.pendingPlantNodeId) return 'Specimen';
  return store.lineages.find((l) => l.nodeId === store.pendingPlantNodeId)?.name || 'Specimen';
});

const slots = [
  ['grove', 'Grove', 'Plant 1 specimen or leave irrigated as Nursery Bed'],
  ['aqueduct', 'Aqueduct', 'Routes spring water across level/lower terraces'],
  ['apiary', 'Apiary', 'Bees forage surface pollen (+✿) & cross-pollinate beds'],
  ['sluice', 'Sluice', 'Waterfall mist (+22% reach) & 75% root-exudate cascade'],
  ['shrine', 'Shrine', 'New spring source — blends where channels meet'],
  ['pillar', 'Sun Pillar', 'Reflective microclimate (+22% adjacent sunlight)'],
  ['pavilion', 'Pavilion', 'Shade microclimate (-18% sun · +20% moisture · +25% aura)'],
];

const buildCards = computed(() => slots.map(([id, shortName, effect]) => {
  const block = getBlockDef(id);
  return {
    ...block,
    shortName,
    effect,
    locked: block.unlockLevel > store.sanctuaryLevel,
    affordable: store.canAfford(block.cost),
  };
}));

const selectedBuildDef = computed(() => {
  const id = store.activeBuildTool;
  if (!id || id === 'expand' || DIRECT_BRUSH_IDS.has(id)) return null;
  return buildCards.value.find((block) => block.id === id) || null;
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
  return parts.length ? `Need ${parts.join(' & ')}` : '';
});

const canAffordSculpt = computed(() => store.canAfford({ stone: 20, pollen: 0 }));
const canAffordSkyBridge = computed(() => store.canAfford({ stone: 65, pollen: 0 }));
const isLastShrine = computed(() => (
  tile.value?.blockType === 'shrine' && store.unlockedShrines.length <= 1
));

const microclimateBadge = computed(() => {
  const t = tile.value;
  if (!t?.unlocked) return '';
  const parts = [];
  const sunD = Math.round((t.microclimate?.sunDelta || 0) * 100);
  const moistD = Math.round((t.microclimate?.moistureDelta || 0) * 100);
  if (sunD > 0) parts.push(`+${sunD}% Sun`);
  else if (sunD < 0) parts.push(`${sunD}% Shade`);
  if (moistD > 0) parts.push(`+${moistD}% Moist`);
  const activeShrines = (t.shrineSources || []).filter((s) => s.weight >= 0.15).length;
  if (activeShrines >= 2) parts.push(`${activeShrines}-Spring Blend`);
  return parts.join(' · ');
});

const irrigationStatus = computed(() => {
  const t = tile.value;
  if (!t || !t.unlocked) return { label: 'Locked', color: 'var(--ed-text-muted)' };
  if (t.blockType === 'shrine') return { label: 'Source', color: 'var(--ed-water)' };
  if (t.irrigation >= 0.45) return { label: 'Irrigated', color: 'var(--ed-emerald)' };
  if (t.irrigation >= 0.38) return { label: 'Moist', color: 'var(--ed-water)' };
  return { label: 'Dry', color: 'var(--ed-terracotta)' };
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

function formatCostCompact(cost) {
  if (!cost) return 'Free';
  if (cost.stone && cost.pollen) return `${cost.stone}◆ ${cost.pollen}✿`;
  if (cost.stone) return `${cost.stone}◆`;
  if (cost.pollen) return `${cost.pollen}✿`;
  return 'Free';
}

function plantFromDock(nodeId) {
  if (!tile.value) return;
  store.plantLineageOnTile(nodeId, tile.value.index);
}

function sowQuickFounder() {
  if (!tile.value) return;
  const pick = store.founderCatalog[(store.ecosystemRef.seed + tile.value.index + store.worldStats.season) % store.founderCatalog.length] || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
  store.showCare(tile.value.index);
}
</script>

<style scoped>
.context-dock {
  position: fixed;
  bottom: calc(62px + var(--ed-safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: min(calc(100vw - 16px), 468px);
  max-width: calc(100vw - 16px);
  z-index: 30;
}

.build-tools, .block-slots {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 3px;
}

.build-tools button, .block-slots button {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 42px;
  padding: 2px 0;
  background: var(--ed-card-muted);
  color: var(--ed-text);
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

.block-slots button {
  padding-top: 9px;
}

.block-slots b {
  position: absolute;
  left: 3px;
  top: 0;
  font-size: 9.5px;
}

.build-tools button[aria-pressed=true], .block-slots button[aria-pressed=true] {
  background: var(--ed-emerald-tint);
  border-color: var(--ed-emerald);
  box-shadow: inset 0 -3px var(--ed-emerald);
}

.build-tools button:disabled {
  opacity: 0.45;
}

@media (max-width: 639px) {
  .build-tools, .block-slots { gap: 2px; }
  .build-tools button, .block-slots button { font-size: 9.5px; }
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
  padding: 0 0.72rem;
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
}

.build-util-btn[aria-pressed=true] {
  border-color: var(--ed-emerald);
  color: var(--ed-emerald);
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
}

.build-guide-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.38rem 0.6rem;
  border-radius: 9px;
  background: var(--ed-card-muted);
  border: 1px solid var(--ed-border);
  min-height: 36px;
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
</style>
