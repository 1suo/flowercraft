<template>
  <header class="pointer-events-none fixed top-0 left-0 right-0 z-40 w-full max-w-[100vw] overflow-x-clip">
    <!-- Row 1: Clean Neo-Mesopotamian Title & Settings Bar -->
    <div class="pointer-events-auto w-full max-w-full ed-surface border-x-0 border-t-0">
      <div class="mx-auto w-full max-w-4xl flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-4 h-[44px]">
        <div class="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
          <EdenicaEmblem :size="20" class="shrink-0" />
          <span class="hidden min-[380px]:inline text-[11.5px] sm:text-[13px] font-bold tracking-[0.09em] sm:tracking-[0.12em] uppercase truncate" style="color: var(--ed-text)">
            Edenica
          </span>
          <span
            class="shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-bold font-mono-num tracking-wide border"
            style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-gold)"
            :title="`Sanctuary Level ${store.sanctuaryLevel}`"
          >
            LV {{ store.sanctuaryLevel }}
          </span>
        </div>

        <div class="relative flex items-center gap-1 sm:gap-1.5 shrink-0">
          <!-- Compact Season Pause/Resume (visible on non-garden screens too) -->
          <button
            v-if="uiStore.activeScreen !== 'garden'"
            type="button"
            class="top-pill-btn"
            :class="{ 'top-pill-paused': store.simSpeed === 0 }"
            aria-label="Pause or resume seasons"
            :title="store.simSpeed ? `Seasons running at ${store.simSpeed}× · Tap to pause` : 'Seasons paused · Tap to resume'"
            :aria-pressed="store.simSpeed === 0"
            @click="store.togglePause()"
          >
            <span class="text-[10px]" :style="{ color: store.simSpeed ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }" aria-hidden="true">
              {{ store.simSpeed ? '❚❚' : '▶' }}
            </span>
            <span class="font-mono-num font-bold">S{{ store.worldStats.season }}</span>
            <span v-if="store.simSpeed > 1" class="text-[10px] font-mono-num" style="color: var(--ed-text-muted)">{{ store.simSpeed }}×</span>
          </button>

          <!-- 1-Tap Sanctuary Style & Architecture Quick-Popover Trigger -->
          <button
            v-if="uiStore.activeScreen === 'garden' && !store.caring && !store.controllingShrine"
            type="button"
            class="top-pill-btn"
            :class="{ 'top-pill-active': stylePopoverOpen || Boolean(store.layoutPreview) }"
            :title="`${activeLocationDef.name} · ${activeLocationDef.subtitle} · Tap to restyle castle or reshape layout`"
            aria-label="Customize sanctuary style and sky"
            :aria-expanded="stylePopoverOpen"
            @click="toggleStylePopover()"
          >
            <span class="flex items-center gap-0.5 shrink-0" aria-hidden="true">
              <span class="h-2.5 w-2.5 rounded-full border border-black/15" :style="{ background: activeLocationDef.swatch[1] }" />
              <span class="h-2.5 w-2.5 rounded-full border border-black/15 -ml-1" :style="{ background: activeLocationDef.swatch[2] }" />
            </span>
            <span class="max-w-[96px] sm:max-w-[132px] truncate">{{ activeLocationDef.shortName }}</span>
            <span class="text-[9px] opacity-70" aria-hidden="true">▾</span>
          </button>

          <!-- Settings / Menu Button -->
          <button
            type="button"
            class="top-pill-btn"
            :class="{ 'top-pill-active': uiStore.menuOpen }"
            :title="store.profile?.name || 'Sanctuary Settings'"
            aria-label="Account & Sanctuary Settings"
            :aria-expanded="uiStore.menuOpen"
            @click="stylePopoverOpen = false; uiStore.toggleMenu()"
          >
            <svg viewBox="0 0 24 24" class="w-[15px] h-[15px] shrink-0" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span class="hidden sm:inline text-[11px] font-semibold">Settings</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Row 2: Floating 4-Stat Resource & Biome Ring Strip (Garden HUD) -->
    <div
      v-if="uiStore.activeScreen === 'garden' && !store.layoutPreview && !store.caring && !store.controllingShrine"
      class="mx-auto w-full max-w-md px-2 sm:px-3 pt-1.5 sm:pt-2"
    >
      <div class="pointer-events-auto flex items-center justify-between gap-1 sm:gap-1.5 w-full min-w-0">
        <!-- Season Play/Pause Pill (Clearly Interactive) -->
        <button
          type="button"
          class="hud-stat-pill hud-stat-interactive flex-1"
          :class="{ 'hud-stat-paused': store.simSpeed === 0 }"
          aria-label="Pause or resume seasons"
          :title="store.simSpeed ? `Running at ${store.simSpeed}× · Tap to pause seasons` : 'Paused · Tap to resume seasons'"
          :aria-pressed="store.simSpeed === 0"
          @click="store.togglePause()"
        >
          <span
            class="h-5 w-5 sm:h-6 sm:w-6 rounded-md sm:rounded-lg flex items-center justify-center shrink-0 text-[9px] sm:text-[10px] font-bold"
            :style="store.simSpeed
              ? { background: 'var(--ed-emerald-tint)', color: 'var(--ed-emerald)' }
              : { background: 'color-mix(in srgb, var(--ed-terracotta) 16%, transparent)', color: 'var(--ed-terracotta)' }"
            aria-hidden="true"
          >
            {{ store.simSpeed ? '❚❚' : '▶' }}
          </span>
          <div class="leading-tight min-w-0 flex-1">
            <div class="flex items-baseline gap-0.5 sm:gap-1 min-w-0">
              <span class="text-[11px] sm:text-[12px] font-bold font-mono-num truncate">S{{ store.worldStats.season }}</span>
              <span v-if="store.simSpeed > 1" class="text-[9px] sm:text-[9.5px] font-mono-num font-semibold shrink-0" style="color: var(--ed-emerald)">
                {{ store.simSpeed }}×
              </span>
            </div>
            <div class="text-[7.5px] sm:text-[8.5px] font-bold tracking-[0.04em] sm:tracking-[0.08em] uppercase truncate" :style="{ color: store.simSpeed ? 'var(--ed-text-muted)' : 'var(--ed-terracotta)' }">
              {{ store.simSpeed ? 'Pause' : 'Resume' }}
            </div>
          </div>
        </button>

        <!-- Pollen Pill (Informational) -->
        <div
          class="hud-stat-pill flex-1"
          title="Pollen harvested by foraging bees · Used to tend plants and build wonders"
        >
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" fill="var(--ed-emerald)" aria-hidden="true">
            <path d="M17 8C8 10 5.9 16.17 3.82 21.34l1.89.66.95-2.3c.48.17.98.3 1.34.3C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75C7 8 17 8 17 8z" />
          </svg>
          <div class="leading-tight min-w-0 flex-1">
            <div class="text-[11px] sm:text-[12px] font-bold font-mono-num truncate">{{ formatResource(store.resources.pollen) }}</div>
            <div class="text-[7.5px] sm:text-[8.5px] font-bold tracking-[0.04em] sm:tracking-[0.08em] uppercase truncate" style="color: var(--ed-text-muted)">Pollen</div>
          </div>
        </div>

        <!-- Stone Pill (Clearly Interactive for Packs) -->
        <button
          type="button"
          class="hud-stat-pill hud-stat-interactive flex-1"
          :class="{ 'hud-stat-selected': uiStore.stoneMenuOpen }"
          title="Stone masonry currency · Tap to open Stone Packs"
          :aria-expanded="uiStore.stoneMenuOpen"
          @click="uiStore.toggleStoneMenu()"
        >
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" fill="var(--ed-gold)" aria-hidden="true">
            <path d="M12 2L4 7.5 6.5 18.5 12 22l5.5-3.5L20 7.5 12 2z" />
          </svg>
          <div class="leading-tight min-w-0 flex-1">
            <div class="text-[11px] sm:text-[12px] font-bold font-mono-num truncate">{{ formatResource(store.resources.stone) }}</div>
            <div class="text-[7.5px] sm:text-[8.5px] font-bold tracking-[0.04em] sm:tracking-[0.08em] uppercase truncate" style="color: var(--ed-text-muted)">Stone</div>
          </div>
          <span
            class="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full flex items-center justify-center text-[10px] sm:text-[11px] font-bold leading-none shrink-0"
            style="background: var(--ed-gold); color: var(--ed-gold-btn-text)"
            aria-hidden="true"
          >
            +
          </span>
        </button>

        <!-- Biome Water / Irrigation Ring -->
        <div
          class="ed-surface relative h-[38px] w-[38px] sm:h-[42px] sm:w-[42px] rounded-full flex items-center justify-center shrink-0"
          :title="`${store.worldStats.irrigatedGroveCount} of ${store.worldStats.groveCount} groves irrigated (${biomeHealthPct}%)`"
        >
          <svg viewBox="0 0 40 40" class="absolute inset-0 w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="20" cy="20" r="16.5" fill="none" stroke="var(--ed-border)" stroke-width="2.8" />
            <circle
              cx="20"
              cy="20"
              r="16.5"
              fill="none"
              :stroke="waterRingColor"
              stroke-width="2.8"
              stroke-linecap="round"
              :stroke-dasharray="103.67"
              :stroke-dashoffset="103.67 * (1 - biomeHealthPct / 100)"
            />
          </svg>
          <div class="text-center leading-none">
            <div class="text-[9.5px] sm:text-[10px] font-bold font-mono-num">{{ biomeHealthPct }}%</div>
            <div class="text-[6px] sm:text-[6.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">Water</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Top Popovers Layer (rendered outside Row 1's backdrop-filter stacking context so they float cleanly above Row 2 & Quest card!) -->
    <div
      v-if="uiStore.stoneMenuOpen || uiStore.menuOpen || stylePopoverOpen"
      class="pointer-events-auto fixed inset-0 z-40"
      @click="closeAllPopovers()"
    />

    <!-- Stone Packs (Telegram Stars) Popover -->
    <div
      v-if="uiStore.stoneMenuOpen"
      class="pointer-events-auto fixed right-2 sm:right-4 top-[48px] w-[min(calc(100vw-16px),268px)] max-h-[calc(100dvh-120px)] overflow-y-auto ed-scroll-y ed-card p-3 space-y-2 z-50"
      style="background: var(--ed-card-solid)"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="ed-kicker block">Stone Packs</span>
          <span class="text-[11px] truncate block" style="color: var(--ed-text-muted)">
            Balance: <strong class="font-mono-num" style="color: var(--ed-text)">{{ formatResource(store.resources.stone) }} ◆</strong>
          </span>
        </div>
        <button
          type="button"
          class="h-8 w-8 rounded-lg flex items-center justify-center border text-sm shrink-0 cursor-pointer"
          style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-text-muted)"
          aria-label="Close stone packs"
          @click="uiStore.closeMenus()"
        >
          ×
        </button>
      </div>
      <div class="space-y-1.5">
        <button
          v-for="pack in STONE_PACKS"
          :key="pack.id"
          type="button"
          class="ed-btn w-full !justify-between !py-1.5"
          @click="buyPack(pack.id)"
        >
          <span class="flex items-center gap-1.5">
            <span style="color: var(--ed-gold)">◆</span>
            <span>{{ pack.stone }} Stone</span>
          </span>
          <span class="rounded-md px-1.5 py-0.5 text-[11px] font-mono-num font-bold" style="background: var(--ed-emerald-tint); color: var(--ed-emerald)">
            {{ pack.stars }} ★
          </span>
        </button>
      </div>
    </div>

    <!-- Instant Castle Style & Sky Quick-Popover (Restyle in-place OR Reshape with Generator) -->
    <div
      v-if="stylePopoverOpen"
      class="pointer-events-auto fixed right-2 sm:right-4 top-[48px] w-[min(calc(100vw-16px),316px)] max-h-[calc(100dvh-116px)] overflow-y-auto ed-scroll-y ed-card p-3 space-y-3 z-50"
      style="background: var(--ed-card-solid)"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <span class="ed-kicker block">Castle Style</span>
          <span class="text-[11px] block leading-snug" style="color: var(--ed-text-muted)">
            Restyle architecture &amp; sky without losing custom blocks
          </span>
        </div>
        <button
          type="button"
          class="h-7 w-7 rounded-lg flex items-center justify-center border text-sm shrink-0 cursor-pointer"
          style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-text-muted)"
          aria-label="Close castle style menu"
          @click="stylePopoverOpen = false"
        >
          ×
        </button>
      </div>
      <div class="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Quick castle style">
        <button
          v-for="loc in SANCTUARY_LOCATIONS"
          :key="loc.id"
          type="button"
          role="radio"
          :aria-checked="uiStore.locationId === loc.id"
          class="loc-card"
          :class="{ 'loc-card-active': uiStore.locationId === loc.id }"
          :title="`${loc.name} · ${loc.subtitle}`"
          @click="pickQuickLocation(loc.id)"
        >
          <span class="loc-swatch-bar" aria-hidden="true">
            <span v-for="(hex, idx) in loc.swatch" :key="idx" class="loc-swatch-seg" :style="{ background: hex }" />
          </span>
          <span class="loc-card-name truncate">{{ loc.shortName }}</span>
          <span class="loc-card-sub truncate">{{ loc.badge }}</span>
        </button>
      </div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Sky Lighting</span>
          <span class="text-[10.5px] font-semibold capitalize" style="color: var(--ed-gold)">{{ uiStore.timeOfDay }}</span>
        </div>
        <div class="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Quick sky lighting">
          <button
            v-for="opt in TIME_OF_DAY_PRESETS"
            :key="opt.id"
            type="button"
            role="radio"
            :aria-checked="uiStore.timeOfDay === opt.id"
            class="sky-chip"
            :class="{ 'sky-chip-active': uiStore.timeOfDay === opt.id }"
            @click="uiStore.setTimeOfDay(opt.id)"
          >
            <span aria-hidden="true">{{ opt.icon }}</span>
            <span class="truncate">{{ opt.label }}</span>
          </button>
        </div>
      </div>
      <button
        type="button"
        class="ed-btn ed-btn-gold w-full !justify-center uppercase"
        @click="stylePopoverOpen = false; store.previewLayout(store.layoutPreview?.seed ?? store.ecosystemRef.seed, store.layoutScale, uiStore.locationId)"
      >
        ✦ Reshape Castle (Generator)
      </button>
    </div>

    <!-- Settings Dropdown -->
    <div
      v-if="uiStore.menuOpen"
      class="pointer-events-auto fixed right-2 sm:right-4 top-[48px] w-[min(calc(100vw-16px),308px)] max-h-[calc(100dvh-116px)] overflow-y-auto ed-scroll-y ed-card p-3 space-y-3 z-50"
      style="background: var(--ed-card-solid)"
    >
      <!-- Profile Header -->
      <div class="flex items-center justify-between gap-2.5 pb-2.5 border-b" style="border-color: var(--ed-border)">
        <div class="flex items-center gap-2.5 min-w-0">
          <div
            class="h-8 w-8 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-bold"
            style="background: var(--ed-emerald); color: #07190e"
          >
            <img
              v-if="store.profile?.photoUrl && !avatarFailed"
              :src="store.profile.photoUrl"
              :alt="store.profile.name || 'Account'"
              class="h-full w-full object-cover"
              @error="avatarFailed = true"
            />
            <span v-else>{{ avatarInitials }}</span>
          </div>
          <div class="min-w-0 leading-tight">
            <div class="text-xs font-bold truncate">{{ store.profile?.name || 'Royal Architect' }}</div>
            <div class="text-[10.5px] truncate" style="color: var(--ed-text-muted)">
              {{ store.authenticated ? (store.profile?.username ? `@${store.profile.username}` : `Telegram #${store.profile?.telegramId}`) : 'Local browser session' }}
            </div>
          </div>
        </div>
        <button
          type="button"
          class="h-7 w-7 rounded-lg flex items-center justify-center border text-sm shrink-0 cursor-pointer"
          style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-text-muted)"
          aria-label="Close settings"
          @click="uiStore.closeMenus()"
        >
          ×
        </button>
      </div>

      <!-- Season Speed -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Season Speed</span>
          <span class="text-[11px] font-mono-num font-bold" :style="{ color: store.simSpeed ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }">
            {{ store.simSpeed ? `${store.simSpeed}× Running` : 'Paused' }}
          </span>
        </div>
        <div class="grid grid-cols-6 gap-1" role="radiogroup" aria-label="Growth speed">
          <button
            v-for="preset in SPEED_PRESETS"
            :key="preset"
            type="button"
            role="radio"
            :aria-checked="store.simSpeed === preset"
            class="speed-chip font-mono-num"
            :class="store.simSpeed === preset ? 'speed-chip-active' : ''"
            @click="store.setSimSpeed(preset)"
          >
            {{ preset === 0 ? '❚❚' : `${preset}×` }}
          </button>
        </div>
      </div>

      <!-- Sanctuary Location Picker (4 Ref-Grade Themes & Biome Moods) -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="ed-kicker">Sanctuary Location</span>
          <span class="text-[10.5px] font-semibold truncate" style="color: var(--ed-gold)">
            {{ activeLocationDef.shortName }}
          </span>
        </div>
        <div class="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Sanctuary location">
          <button
            v-for="loc in SANCTUARY_LOCATIONS"
            :key="loc.id"
            type="button"
            role="radio"
            :aria-checked="uiStore.locationId === loc.id"
            class="loc-card"
            :class="{ 'loc-card-active': uiStore.locationId === loc.id }"
            :title="`${loc.name} · ${loc.subtitle} (instantly restyles your current castle)`"
            @click="uiStore.closeMenus(); store.setLocation(loc.id, { preview: Boolean(store.layoutPreview) })"
          >
            <span class="loc-swatch-bar" aria-hidden="true">
              <span
                v-for="(hex, idx) in loc.swatch"
                :key="idx"
                class="loc-swatch-seg"
                :style="{ background: hex }"
              />
            </span>
            <span class="loc-card-name truncate">{{ loc.shortName }}</span>
            <span class="loc-card-sub truncate">{{ loc.badge }}</span>
          </button>
        </div>
      </div>

      <!-- Sky & Time of Day -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Sky &amp; Time of Day</span>
          <span class="text-[10.5px] font-semibold capitalize" style="color: var(--ed-gold)">
            {{ uiStore.timeOfDay }}
          </span>
        </div>
        <div class="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Sky and time of day">
          <button
            v-for="opt in TIME_OF_DAY_PRESETS"
            :key="opt.id"
            type="button"
            role="radio"
            :aria-checked="uiStore.timeOfDay === opt.id"
            class="sky-chip"
            :class="{ 'sky-chip-active': uiStore.timeOfDay === opt.id }"
            @click="uiStore.setTimeOfDay(opt.id)"
          >
            <span aria-hidden="true">{{ opt.icon }}</span>
            <span class="truncate">{{ opt.label }}</span>
          </button>
        </div>
      </div>

      <!-- Sound FX & Water Ambience -->
      <div class="flex items-center justify-between gap-2">
        <span class="ed-kicker">Sound FX &amp; Water Ambience</span>
        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !min-h-[30px] shrink-0"
          :class="{ 'ed-btn-lapis': uiStore.soundEnabled }"
          :aria-pressed="uiStore.soundEnabled"
          @click="uiStore.toggleSound()"
        >
          <span aria-hidden="true">{{ uiStore.soundEnabled ? '🔊' : '🔇' }}</span>
          <span>{{ uiStore.soundEnabled ? 'On' : 'Muted' }}</span>
        </button>
      </div>

      <!-- Garden Mode -->
      <fieldset class="ed-card-muted p-2.5 space-y-2">
        <div class="flex items-center justify-between">
          <legend class="ed-kicker">Garden Mode</legend>
          <span class="text-[10px]" style="color: var(--ed-text-muted)">Pauses seasons</span>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="mode in ['Cultivation', 'Succession']"
            :key="mode"
            type="button"
            class="ed-btn !py-1 !px-2 !min-h-[32px]"
            :class="{ 'ed-btn-lapis': mode === store.worldStats.mode }"
            :aria-pressed="mode === store.worldStats.mode"
            @click="store.setGardenMode(mode)"
          >
            {{ mode }}
          </button>
        </div>
        <p v-if="store.worldStats.mode === 'Cultivation'" class="text-[11px] leading-snug" style="color: var(--ed-text-muted)">
          Safe manual gardening — plants grow without dying or self-seeding, and irrigated groves earn
          <strong style="color: var(--ed-text)">+{{ store.worldStats.irrigatedPlants * 2 }} ◆ stone/season</strong>.
        </p>
        <p v-else class="text-[11px] leading-snug" style="color: var(--ed-text-muted)">
          Natural turnover — unpinned plants age & compete; mature parents seed empty groves
          (<strong style="color: var(--ed-text)">{{ store.worldStats.nurserySlots }} open seed beds</strong>).
        </p>
      </fieldset>

      <!-- Layout Explorer Shortcut -->
      <button
        type="button"
        class="ed-btn ed-btn-gold w-full !justify-center uppercase"
        @click="uiStore.closeMenus(); store.previewLayout(Math.floor(Math.random() * 1000000), store.layoutScale, uiStore.locationId)"
      >
        Explore Sanctuary Layouts ↻
      </button>
    </div>
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatResource, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { SPEED_PRESETS } from '../../contracts/simSpeed.js';
import { STONE_PACKS } from '../../contracts/stonePacks.js';
import { getLocationDef, SANCTUARY_LOCATIONS } from '../../world/locations.js';
import EdenicaEmblem from './EdenicaEmblem.vue';

const store = useStore();
const uiStore = useUiStore();
const avatarFailed = ref(false);
const stylePopoverOpen = ref(false);
const activeLocationDef = computed(() => getLocationDef(uiStore.locationId));

function closeAllPopovers() {
  stylePopoverOpen.value = false;
  uiStore.closeMenus();
}

function toggleStylePopover() {
  const next = !stylePopoverOpen.value;
  uiStore.closeMenus();
  stylePopoverOpen.value = next;
}

function pickQuickLocation(locId) {
  store.setLocation(locId, { preview: Boolean(store.layoutPreview) });
}

const TIME_OF_DAY_PRESETS = Object.freeze([
  { id: 'dawn', icon: '🌅', label: 'Dawn' },
  { id: 'noon', icon: '☀', label: 'Noon' },
  { id: 'sunset', icon: '🌇', label: 'Sunset' },
  { id: 'night', icon: '🌙', label: 'Night' },
]);

watch(() => store.profile?.photoUrl, () => {
  avatarFailed.value = false;
});

const biomeHealthPct = computed(() => {
  const total = store.worldStats.groveCount || 0;
  if (!total) return 100;
  return Math.round((store.worldStats.irrigatedGroveCount / total) * 100);
});

const waterRingColor = computed(() => {
  if (biomeHealthPct.value >= 70) return 'var(--ed-emerald)';
  if (biomeHealthPct.value >= 45) return 'var(--ed-water)';
  return 'var(--ed-terracotta)';
});

const avatarInitials = computed(() => {
  const raw = String(store.profile?.name || store.profile?.username || 'E').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase();
});

async function buyPack(packId) {
  uiStore.closeMenus();
  await store.buyStonePack(packId);
}

function onKeyDown(event) {
  if (event.key === 'Escape' && (uiStore.menuOpen || uiStore.stoneMenuOpen || stylePopoverOpen.value)) {
    event.preventDefault();
    closeAllPopovers();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>

<style scoped>
.top-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  height: 34px;
  min-width: 34px;
  padding: 0 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11px;
  cursor: pointer;
  transition: border-color 140ms ease, transform 110ms ease;
}

@media (min-width: 640px) {
  .top-pill-btn {
    padding: 0 0.65rem;
  }
}

.top-pill-btn:hover {
  border-color: var(--ed-border-strong);
}

.top-pill-btn:active {
  transform: scale(0.97);
}

.top-pill-active {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}

.top-pill-paused {
  border-color: color-mix(in srgb, var(--ed-terracotta) 45%, var(--ed-border));
}

.hud-stat-pill {
  display: flex;
  align-items: center;
  gap: 0.28rem;
  height: 38px;
  padding: 0 0.38rem;
  border-radius: 10px;
  background: var(--ed-surface);
  border: 1px solid var(--ed-border);
  backdrop-filter: blur(14px);
  text-align: left;
  min-width: 0;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
}

@media (min-width: 640px) {
  .hud-stat-pill {
    gap: 0.45rem;
    height: 42px;
    padding: 0 0.6rem;
    border-radius: 12px;
  }
}

.hud-stat-interactive {
  cursor: pointer;
}

.hud-stat-interactive:hover {
  border-color: var(--ed-border-strong);
}

.hud-stat-interactive:active {
  transform: scale(0.98);
}

.hud-stat-paused {
  border-color: color-mix(in srgb, var(--ed-terracotta) 50%, var(--ed-border));
}

.hud-stat-selected {
  border-color: var(--ed-gold);
}

.speed-chip {
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 140ms ease;
}

.speed-chip:hover {
  border-color: var(--ed-border-strong);
}

.speed-chip-active {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .speed-chip-active {
  color: #06180d;
}

.sky-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  height: 30px;
  padding: 0 0.25rem;
  border-radius: 7px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 10.5px;
  font-weight: 700;
  min-width: 0;
  cursor: pointer;
  transition: border-color 140ms ease;
}

.sky-chip:hover {
  border-color: var(--ed-border-strong);
}

.sky-chip-active {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .sky-chip-active {
  color: #06180d;
}

.loc-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.22rem;
  padding: 0.36rem 0.44rem;
  border-radius: 9px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  text-align: left;
  min-width: 0;
  cursor: pointer;
  transition: border-color 140ms ease, box-shadow 140ms ease, transform 110ms ease;
}

.loc-card:hover {
  border-color: var(--ed-border-strong);
}

.loc-card:active {
  transform: scale(0.98);
}

.loc-card-active {
  background: var(--ed-emerald-tint);
  border-color: var(--ed-emerald);
  box-shadow: 0 0 0 1px var(--ed-emerald-glow);
}

.loc-swatch-bar {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  width: 100%;
  height: 7px;
  border-radius: 999px;
  overflow: hidden;
  border: 1px solid rgba(128, 128, 128, 0.24);
}

.loc-swatch-seg {
  display: block;
  height: 100%;
}

.loc-card-name {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.15;
  width: 100%;
}

.loc-card-sub {
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--ed-text-muted);
  width: 100%;
}
</style>
