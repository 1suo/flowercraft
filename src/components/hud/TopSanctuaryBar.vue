<template>
  <header class="pointer-events-none fixed top-0 left-0 right-0 z-40">
    <!-- Row 1: Clean Neo-Mesopotamian Title & Settings Bar -->
    <div class="pointer-events-auto ed-surface border-x-0 border-t-0">
      <div class="mx-auto max-w-4xl flex items-center justify-between gap-2 px-3 sm:px-5 h-[44px]">
        <div class="flex items-center gap-2 min-w-0">
          <EdenicaEmblem :size="22" />
          <span class="text-[12px] sm:text-[13px] font-bold tracking-[0.12em] uppercase truncate" style="color: var(--ed-text)">
            Edenica <span style="color: var(--ed-text-muted)">//</span> Babylon
            <span class="font-mono-num" style="color: var(--ed-gold)">· LVL 0{{ store.sanctuaryLevel }}</span>
          </span>
        </div>

        <div class="relative flex items-center gap-1.5 shrink-0">
          <!-- Backdrop to dismiss open popovers -->
          <div
            v-if="uiStore.stoneMenuOpen || uiStore.menuOpen"
            class="fixed inset-0 z-40"
            @click="uiStore.closeMenus()"
          />

          <!-- Stone Packs (Telegram Stars) Popover -->
          <div
            v-if="uiStore.stoneMenuOpen"
            class="absolute right-0 top-10 w-64 ed-card p-2.5 space-y-1.5 z-50"
          >
            <div class="flex items-center justify-between px-1">
              <span class="ed-kicker">Stone Packs</span>
              <button type="button" class="text-xs px-1 opacity-70" aria-label="Close stone packs" @click="uiStore.closeMenus()">×</button>
            </div>
            <button
              v-for="pack in STONE_PACKS"
              :key="pack.id"
              type="button"
              class="ed-btn w-full !justify-between text-xs"
              @click="buyPack(pack.id)"
            >
              <span><span style="color: var(--ed-gold)">◆</span> {{ pack.stone }} Stone</span>
              <span class="font-mono-num" style="color: var(--ed-emerald)">{{ pack.stars }} ★</span>
            </button>
          </div>

          <!-- Compact Season Pause/Resume (visible on non-garden screens too) -->
          <button
            v-if="uiStore.activeScreen !== 'garden'"
            type="button"
            class="ed-btn !py-0 !px-2 !min-h-[30px] !text-[11px] font-mono-num"
            aria-label="Pause or resume seasons"
            :aria-pressed="store.simSpeed === 0"
            @click="store.togglePause()"
          >
            <span class="text-[9px]" aria-hidden="true">{{ store.simSpeed ? '❚❚' : '▶' }}</span>
            <span>S{{ store.worldStats.season }}</span>
          </button>

          <!-- Settings / Account Gear Button -->
          <button
            type="button"
            class="h-8 w-8 rounded-full flex items-center justify-center border transition-colors"
            style="background: var(--ed-card); border-color: var(--ed-border); color: var(--ed-text-muted)"
            :title="store.profile?.name || 'Sanctuary Settings'"
            aria-label="Account & Sanctuary Menu"
            :aria-expanded="uiStore.menuOpen"
            @click="uiStore.toggleMenu()"
          >
            <svg viewBox="0 0 24 24" class="w-[17px] h-[17px]" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>

          <!-- Settings Dropdown -->
          <div
            v-if="uiStore.menuOpen"
            class="absolute right-0 top-10 w-72 max-h-[75dvh] overflow-y-auto ed-card p-3 space-y-2 z-50"
          >
            <div class="flex items-center gap-2.5 pb-2 border-b" style="border-color: var(--ed-border)">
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

            <div class="ed-kicker">Settings</div>

            <div class="text-[11px]" style="color: var(--ed-text-muted)">Growth speed</div>
            <div class="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Growth speed">
              <button
                v-for="preset in SPEED_PRESETS"
                :key="preset"
                type="button"
                role="radio"
                :aria-checked="store.simSpeed === preset"
                class="ed-btn !px-1 !min-h-[30px] text-xs font-mono-num"
                :class="store.simSpeed === preset ? 'ed-btn-lapis' : ''"
                @click="store.setSimSpeed(preset)"
              >
                {{ speedLabel(preset) }}
              </button>
            </div>

            <button
              type="button"
              class="ed-btn w-full !justify-between"
              @click="uiStore.toggleTheme()"
            >
              <span>Theme</span>
              <span style="color: var(--ed-gold)">
                {{ uiStore.theme === 'light' ? 'Light · Alabaster' : 'Dark · Obsidian' }}
              </span>
            </button>

            <fieldset class="py-1.5 text-xs">
              <legend class="font-bold">Garden mode · switching pauses auto-seasons</legend>
              <div class="grid grid-cols-2 gap-1.5 my-2">
                <button
                  v-for="mode in ['Cultivation', 'Succession']"
                  :key="mode"
                  class="ed-btn !px-1 !min-h-[32px]"
                  :class="{ 'ed-btn-lapis': mode === store.worldStats.mode }"
                  :aria-pressed="mode === store.worldStats.mode"
                  @click="store.setGardenMode(mode)"
                >
                  {{ mode }}
                </button>
              </div>
              <p class="text-[11.5px]" style="color: var(--ed-text-muted)" v-if="store.worldStats.mode === 'Cultivation'">
                Choose every planting. Plants grow without dying or self-seeding.
                Each occupied grove with at least 45% irrigation earns 2 extra stone per season.
                <strong style="color: var(--ed-text)">+{{ store.worldStats.irrigatedPlants * 2 }} stone next season.</strong>
              </p>
              <p class="text-[11.5px]" style="color: var(--ed-text-muted)" v-else>
                Unpinned plants can die of age or starvation. Pin keepers before advancing.
                Mature parents can seed one empty grove with at least 38% irrigation every even season.
                <strong style="color: var(--ed-text)">{{ store.worldStats.nurserySlots }} suitable beds.</strong>
              </p>
            </fieldset>

            <button
              type="button"
              class="ed-btn ed-btn-gold w-full !justify-center uppercase"
              @click="uiStore.closeMenus(); store.previewLayout()"
            >
              Explore layouts
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Row 2: Floating 4-Stat Resource & Biome Ring Strip (Garden HUD — matches Ref 2) -->
    <div
      v-if="uiStore.activeScreen === 'garden' && !store.layoutPreview && !store.caring && !store.controllingShrine"
      class="mx-auto max-w-md px-3 pt-2"
    >
      <div class="pointer-events-auto flex items-center justify-between gap-1.5">
        <!-- Season / Water Pill -->
        <button
          type="button"
          class="ed-surface flex-1 flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors"
          aria-label="Pause or resume seasons"
          :title="store.simSpeed ? 'Seasons running · Tap to pause' : 'Seasons paused · Tap to resume'"
          :aria-pressed="store.simSpeed === 0"
          @click="store.togglePause()"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="var(--ed-water)" aria-hidden="true">
            <path d="M12 2.5C12 2.5 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z" />
          </svg>
          <div class="leading-tight min-w-0">
            <div class="text-[12px] font-bold font-mono-num truncate">{{ store.worldStats.season }}</div>
            <div class="text-[8.5px] font-bold tracking-[0.09em] uppercase" style="color: var(--ed-text-muted)">
              {{ store.simSpeed ? 'Season' : 'Paused' }}
            </div>
          </div>
        </button>

        <!-- Pollen / Flora Pill -->
        <div
          class="ed-surface flex-1 flex items-center gap-2 rounded-xl px-2.5 py-1.5"
          title="Pollen harvested by foraging bees"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="var(--ed-emerald)" aria-hidden="true">
            <path d="M17 8C8 10 5.9 16.17 3.82 21.34l1.89.66.95-2.3c.48.17.98.3 1.34.3C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75C7 8 17 8 17 8z" />
          </svg>
          <div class="leading-tight min-w-0">
            <div class="text-[12px] font-bold font-mono-num truncate">{{ formatResource(store.resources.pollen) }}</div>
            <div class="text-[8.5px] font-bold tracking-[0.09em] uppercase" style="color: var(--ed-text-muted)">Pollen</div>
          </div>
        </div>

        <!-- Stone Pill (clickable for packs) -->
        <button
          type="button"
          class="ed-surface flex-1 flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors"
          title="Stone · Tap to get more with Stars"
          :aria-expanded="uiStore.stoneMenuOpen"
          @click="uiStore.toggleStoneMenu()"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="var(--ed-gold)" aria-hidden="true">
            <path d="M12 2L4 7.5 6.5 18.5 12 22l5.5-3.5L20 7.5 12 2z" />
          </svg>
          <div class="leading-tight min-w-0">
            <div class="text-[12px] font-bold font-mono-num truncate">{{ formatResource(store.resources.stone) }}</div>
            <div class="text-[8.5px] font-bold tracking-[0.09em] uppercase" style="color: var(--ed-text-muted)">Stone +</div>
          </div>
        </button>

        <!-- Biome Health Circular Ring (matches Ref 2 94% ring) -->
        <div
          class="ed-surface relative h-[42px] w-[42px] rounded-full flex items-center justify-center shrink-0"
          :title="`${biomeHealthPct}% of groves irrigated`"
        >
          <svg viewBox="0 0 40 40" class="absolute inset-0 w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="20" cy="20" r="16.5" fill="none" stroke="var(--ed-border)" stroke-width="2.6" />
            <circle
              cx="20"
              cy="20"
              r="16.5"
              fill="none"
              stroke="var(--ed-emerald)"
              stroke-width="2.6"
              stroke-linecap="round"
              :stroke-dasharray="103.67"
              :stroke-dashoffset="103.67 * (1 - biomeHealthPct / 100)"
            />
          </svg>
          <div class="text-center leading-none">
            <div class="text-[10px] font-bold font-mono-num">{{ biomeHealthPct }}%</div>
            <div class="text-[6.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">Biome</div>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatResource, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { SPEED_PRESETS, speedLabel } from '../../contracts/simSpeed.js';
import { STONE_PACKS } from '../../contracts/stonePacks.js';
import EdenicaEmblem from './EdenicaEmblem.vue';

const store = useStore();
const uiStore = useUiStore();
const avatarFailed = ref(false);

watch(() => store.profile?.photoUrl, () => {
  avatarFailed.value = false;
});

const biomeHealthPct = computed(() => {
  const total = store.worldStats.groveCount || 0;
  if (!total) return 100;
  return Math.round((store.worldStats.irrigatedGroveCount / total) * 100);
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
  if (event.key === 'Escape' && (uiStore.menuOpen || uiStore.stoneMenuOpen)) {
    uiStore.closeMenus();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>
