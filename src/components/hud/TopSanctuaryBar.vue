<template>
  <header class="pointer-events-auto fixed top-0 left-0 right-0 z-40 ed-surface border-x-0 border-t-0">
    <div class="mx-auto flex items-center justify-between gap-1.5 px-2.5 h-[48px] sm:px-5">
      <!-- Brand + Resource Pills -->
      <div class="resources flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        <!-- Brand Medallion & Sanctuary Level -->
        <div class="pr-0.5 sm:pr-2 flex items-center gap-1.5 shrink-0">
          <EdenicaEmblem :size="24" />
          <span class="hidden sm:inline font-display text-[15px] tracking-[0.12em] uppercase" style="color: var(--ed-gold-bright)">
            Edenica
          </span>
          <span class="hidden sm:inline text-[11px] opacity-40" style="color: var(--ed-gold)">//</span>
          <span
            aria-label="Level"
            class="font-mono-num text-[11px] font-bold tracking-[0.08em] uppercase"
            style="color: var(--ed-text-muted)"
          >
            Lv 0{{ store.sanctuaryLevel }}
          </span>
        </div>

        <!-- Pollen Resource Pill -->
        <div class="ed-res-pill" title="Pollen harvested by foraging bees">
          <span style="color: var(--ed-emerald)" aria-label="Pollen">✿</span>
          <span class="font-mono-num">{{ formatResource(store.resources.pollen) }}</span>
          <span class="hidden sm:inline text-[10px] uppercase tracking-wider opacity-70">Pollen</span>
        </div>

        <!-- Stone Resource Pill (clickable to buy Stone packs with Telegram Stars) -->
        <button
          type="button"
          class="ed-res-pill cursor-pointer"
          title="Stone · Tap to get more with Stars"
          :aria-expanded="uiStore.stoneMenuOpen"
          @click="uiStore.toggleStoneMenu()"
        >
          <span style="color: var(--ed-gold)">◆</span>
          <span class="font-mono-num">{{ formatResource(store.resources.stone) }}</span>
          <span class="hidden md:inline text-[10px] uppercase tracking-wider opacity-70">Stone</span>
          <span class="text-[10px] font-bold" style="color: var(--ed-gold)">+</span>
        </button>
      </div>

      <!-- Right: Live/Paused Season Pill + Sanctuary Options Menu -->
      <div class="relative flex items-center gap-1.5 shrink-0">
        <!-- Invisible backdrop to dismiss open popovers on outside click -->
        <div
          v-if="uiStore.stoneMenuOpen || uiStore.menuOpen"
          class="fixed inset-0 z-40"
          @click="uiStore.closeMenus()"
        />

        <!-- Stone Packs (Telegram Stars) Popover -->
        <div
          v-if="uiStore.stoneMenuOpen"
          class="absolute right-0 top-11 w-64 ed-card p-2.5 space-y-1.5 z-50"
        >
          <div class="flex items-center justify-between px-1">
            <span class="text-[11px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">Stone Packs</span>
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
            <span class="font-mono-num" style="color: var(--ed-lapis)">{{ pack.stars }} ★</span>
          </button>
        </div>

        <button
          type="button"
          class="ed-btn !py-1 !px-2 !text-xs whitespace-nowrap"
          aria-label="Pause or resume seasons"
          :title="store.simSpeed ? 'Seasons running · Tap to pause' : 'Seasons paused · Tap to resume'"
          :aria-pressed="store.simSpeed === 0"
          @click="store.togglePause()"
        >
          <span class="text-[10px]" aria-hidden="true">{{ store.simSpeed ? '❚❚' : '▶' }}</span>
          <span class="font-mono-num"><span class="hidden sm:inline">Season </span><span class="sm:hidden">S</span>{{ store.worldStats.season }}</span>
        </button>

        <button
          type="button"
          class="relative h-8 w-8 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-extrabold border transition-transform active:scale-95"
          :style="store.profile?.photoUrl && !avatarFailed
            ? { borderColor: 'var(--ed-lapis)' }
            : { background: 'var(--ed-action)', color: '#fff', borderColor: 'var(--ed-lapis)' }"
          :title="store.profile?.name || 'Sanctuary Menu'"
          aria-label="Account & Sanctuary Menu"
          :aria-expanded="uiStore.menuOpen"
          @click="uiStore.toggleMenu()"
        >
          <img
            v-if="store.profile?.photoUrl && !avatarFailed"
            :src="store.profile.photoUrl"
            :alt="store.profile.name || 'Account'"
            class="h-full w-full object-cover"
            @error="avatarFailed = true"
          />
          <span v-else>{{ avatarInitials }}</span>
        </button>

        <!-- Clean Dropdown Menu -->
        <div
          v-if="uiStore.menuOpen"
          class="absolute right-0 top-11 w-72 max-h-[75dvh] overflow-y-auto ed-card p-2.5 space-y-1.5 z-50"
        >
          <div class="flex items-center gap-2.5 px-2 py-1.5 border-b" style="border-color: var(--ed-border)">
            <div
              class="h-8 w-8 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-extrabold"
              :style="{ background: 'var(--ed-action)', color: '#fff' }"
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
              <div class="text-xs font-extrabold truncate">{{ store.profile?.name || 'Royal Architect' }}</div>
              <div class="text-[10.5px] truncate" style="color: var(--ed-text-muted)">
                {{ store.authenticated ? (store.profile?.username ? `@${store.profile.username}` : `Telegram #${store.profile?.telegramId}`) : 'Local browser session' }}
              </div>
            </div>
          </div>

          <div class="px-2 pt-0.5 text-[11px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
            Settings
          </div>

          <div class="px-2 pt-1 text-[11px]" style="color: var(--ed-text-muted)">Growth speed</div>
          <div class="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Growth speed">
            <button
              v-for="preset in SPEED_PRESETS"
              :key="preset"
              type="button"
              role="radio"
              :aria-checked="store.simSpeed === preset"
              class="ed-btn !px-1 text-xs font-mono-num"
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
            <span style="color: var(--ed-terracotta)">
              {{ uiStore.theme === 'light' ? 'Light' : 'Dark' }}
            </span>
          </button>

          <fieldset class="px-1 py-2 text-xs">
            <legend class="font-bold">Garden mode · switching pauses auto-seasons</legend>
            <div class="grid grid-cols-2 gap-1 my-2">
              <button v-for="mode in ['Cultivation', 'Succession']" :key="mode"
                class="ed-btn !px-1" :class="{ 'ed-btn-lapis': mode === store.worldStats.mode }"
                :aria-pressed="mode === store.worldStats.mode" @click="store.setGardenMode(mode)">
                {{ mode }}
              </button>
            </div>
            <p v-if="store.worldStats.mode === 'Cultivation'">
              Choose every planting. Plants grow without dying or self-seeding.
              Each occupied grove with at least 45% irrigation earns 2 extra stone per season.
              <strong>+{{ store.worldStats.irrigatedPlants * 2 }} stone next season.</strong>
            </p>
            <p v-else>
              Unpinned plants can die of age or starvation. Pin keepers before advancing.
              Mature parents can seed one empty grove with at least 38% irrigation every even season.
              <strong>{{ store.worldStats.nurserySlots }} suitable beds.</strong>
            </p>
          </fieldset>

          <button
            type="button"
            class="ed-btn ed-btn-gold w-full !justify-center mt-1"
            @click="uiStore.closeMenus(); store.previewLayout()"
          >
            Explore layouts
          </button>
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

<style scoped>
@media (max-width: 639px) {
  .resources > * { padding: 5px 6px; font-size: 11px; gap: 3px; white-space: nowrap; }
}
@media (max-width: 359px) {
  .resources > * { padding-inline: 3px; font-size: 10px; }
}
</style>
