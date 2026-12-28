<template>
  <header class="pointer-events-none fixed top-0 left-0 right-0 z-40 w-full">
    <div class="pointer-events-auto w-full ed-surface border-x-0 border-t-0">
      <div class="mx-auto w-full max-w-5xl flex items-center justify-between gap-2 px-2.5 sm:px-4 h-[48px]">
        <!-- Brand + Clickable Level Pill -->
        <button
          type="button"
          class="flex items-center gap-1.5 min-w-0 cursor-pointer hover:opacity-85 transition-opacity"
          title="View Goals & Unlocks"
          @click="openGoals"
        >
          <EdenicaEmblem :size="20" class="shrink-0" />
          <span class="hidden min-[400px]:inline text-xs sm:text-[13px] font-bold tracking-[0.1em] uppercase truncate">
            Edenica
          </span>
          <span
            class="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold font-mono-num border"
            style="background: var(--ed-gold-tint); border-color: var(--ed-gold); color: var(--ed-gold-deep)"
          >
            Lv {{ store.sanctuaryLevel }}
          </span>
        </button>

        <!-- Resources, Season & Settings -->
        <div class="relative flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div
            v-if="uiStore.stoneMenuOpen || uiStore.menuOpen"
            class="fixed inset-0 z-40"
            @click="uiStore.closeMenus()"
          />

          <!-- Pollen -->
          <div class="pill" title="Pollen — earned from living plants & bees. Spent on breeding, seeds & water mixing.">
            <span style="color: var(--ed-emerald)" aria-hidden="true">✿</span>
            <span class="font-mono-num font-bold">{{ formatResource(store.resources.pollen) }}</span>
          </div>

          <!-- Stone -->
          <button
            type="button"
            class="pill pill-btn"
            :class="{ 'pill-gold': uiStore.stoneMenuOpen }"
            :title="`Stone (+${seasonStoneIncome}/season) · Tap for Stone Packs`"
            @click="uiStore.toggleStoneMenu()"
          >
            <span style="color: var(--ed-gold)" aria-hidden="true">◆</span>
            <span class="font-mono-num font-bold">{{ formatResource(store.resources.stone) }}</span>
            <span class="plus-dot" aria-hidden="true">+</span>
          </button>

          <!-- Play / Pause Season -->
          <button
            type="button"
            class="pill pill-btn"
            :class="{ 'pill-paused': store.simSpeed === 0 }"
            :title="store.simSpeed ? 'Tap to pause seasons' : 'Paused · Tap to resume'"
            @click="store.togglePause()"
          >
            <span :style="{ color: store.simSpeed ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }" class="text-[10px]">
              {{ store.simSpeed ? '❚❚' : '▶' }}
            </span>
            <span class="font-mono-num font-bold">S{{ store.worldStats.season }}</span>
          </button>

          <!-- Menu Gear -->
          <button
            type="button"
            class="pill pill-btn !px-2"
            :class="{ 'pill-active': uiStore.menuOpen }"
            aria-label="Settings"
            @click="uiStore.toggleMenu()"
          >
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>

          <!-- Stone Packs Sheet -->
          <div
            v-if="uiStore.stoneMenuOpen"
            class="fixed right-2 sm:right-4 top-[52px] w-[min(calc(100vw-16px),256px)] ed-card p-3 space-y-2 z-50"
          >
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold">Get Stone (+{{ seasonStoneIncome }}◆/season)</span>
              <button type="button" class="text-sm px-1.5 cursor-pointer" @click="uiStore.closeMenus()">×</button>
            </div>
            <button
              v-for="pack in STONE_PACKS"
              :key="pack.id"
              type="button"
              class="ed-btn w-full !justify-between !py-1.5"
              @click="buyPack(pack.id)"
            >
              <span>◆ {{ pack.stone }} Stone</span>
              <span class="text-xs font-bold" style="color: var(--ed-emerald)">{{ pack.stars }} ★</span>
            </button>
          </div>

          <!-- Compact Settings Popover -->
          <div
            v-if="uiStore.menuOpen"
            class="fixed right-2 sm:right-4 top-[52px] w-[min(calc(100vw-16px),288px)] ed-card p-3 space-y-2.5 z-50"
          >
            <div class="flex items-center justify-between">
              <div class="text-xs font-bold truncate">
                {{ store.profile?.name || 'Sanctuary' }} · Lv {{ store.sanctuaryLevel }}
              </div>
              <button type="button" class="text-sm px-1.5 cursor-pointer" @click="uiStore.closeMenus()">×</button>
            </div>

            <!-- Speed -->
            <div class="space-y-1">
              <div class="flex items-center justify-between text-[11px]" style="color: var(--ed-text-muted)">
                <span>Speed</span>
                <button
                  v-if="store.simSpeed === 0"
                  type="button"
                  class="font-bold underline cursor-pointer"
                  style="color: var(--ed-emerald)"
                  @click="store.stepSeason(1)"
                >
                  +1 Season
                </button>
              </div>
              <div class="grid grid-cols-4 gap-1">
                <button
                  v-for="spd in [0, 1, 2, 4]"
                  :key="spd"
                  type="button"
                  class="seg-btn font-mono-num"
                  :class="{ 'seg-btn-on': store.simSpeed === spd }"
                  @click="store.setSimSpeed(spd)"
                >
                  {{ spd === 0 ? 'Pause' : `${spd}×` }}
                </button>
              </div>
            </div>

            <!-- Time of Day -->
            <div class="grid grid-cols-4 gap-1">
              <button
                v-for="opt in TIME_OF_DAY_PRESETS"
                :key="opt.id"
                type="button"
                class="seg-btn"
                :class="{ 'seg-btn-on': uiStore.timeOfDay === opt.id }"
                @click="uiStore.setTimeOfDay(opt.id)"
              >
                {{ opt.icon }} {{ opt.label }}
              </button>
            </div>

            <!-- Theme & Sound -->
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" class="ed-btn !min-h-[32px] !py-1 !text-xs" @click="uiStore.toggleTheme()">
                {{ uiStore.theme === 'light' ? '☀ Light' : '☾ Dark' }}
              </button>
              <button
                type="button"
                class="ed-btn !min-h-[32px] !py-1 !text-xs"
                :class="{ 'ed-btn-lapis': uiStore.soundEnabled }"
                @click="uiStore.toggleSound()"
              >
                {{ uiStore.soundEnabled ? '🔊 Sound' : '🔇 Muted' }}
              </button>
            </div>

            <!-- Wallet + Invite -->
            <div class="pt-2 border-t flex items-center justify-between gap-2" style="border-color: var(--ed-border)">
              <TonConnectButton button-root-id="edenica-ton-connect" />
              <button
                v-if="store.inviteLink"
                type="button"
                class="ed-btn !min-h-[32px] !py-1 !px-2.5 !text-xs shrink-0"
                @click="store.shareInviteLink()"
              >
                Invite +50◆
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { TonConnectButton } from '../../tonconnect';
import { STONE_PACKS } from '../../contracts/stonePacks.js';
import { formatResource, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import EdenicaEmblem from './EdenicaEmblem.vue';

const store = useStore();
const uiStore = useUiStore();

const TIME_OF_DAY_PRESETS = Object.freeze([
  { id: 'dawn', icon: '🌅', label: 'Dawn' },
  { id: 'noon', icon: '☀', label: 'Noon' },
  { id: 'sunset', icon: '🌇', label: 'Dusk' },
  { id: 'night', icon: '🌙', label: 'Night' },
]);

const seasonStoneIncome = computed(() => 3 + (store.worldStats.irrigatedPlants || 0) * 3);

function openGoals() {
  uiStore.closeMenus();
  uiStore.setScreen('lineage');
}

async function buyPack(packId) {
  uiStore.closeMenus();
  await store.buyStonePack(packId);
}

function onKeyDown(event) {
  if (event.key === 'Escape' && (uiStore.menuOpen || uiStore.stoneMenuOpen)) {
    event.preventDefault();
    uiStore.closeMenus();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>

<style scoped>
.pill {
  display: inline-flex;
  align-items: center;
  gap: 0.28rem;
  height: 32px;
  padding: 0 0.52rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11.5px;
  white-space: nowrap;
}

.pill-btn {
  cursor: pointer;
  transition: border-color 140ms ease, transform 120ms ease;
}

.pill-btn:hover {
  border-color: var(--ed-border-strong);
}

.pill-btn:active {
  transform: scale(0.97);
}

.pill-gold {
  border-color: var(--ed-gold);
}

.pill-active {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}

.pill-paused {
  border-color: var(--ed-terracotta);
}

.plus-dot {
  height: 14px;
  width: 14px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 800;
  background: var(--ed-gold);
  color: var(--ed-gold-btn-text);
}

.seg-btn {
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.seg-btn-on {
  background: var(--ed-emerald);
  border-color: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .seg-btn-on {
  color: #06180d;
}
</style>
