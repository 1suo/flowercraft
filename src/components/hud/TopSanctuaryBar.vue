<template>
  <header class="pointer-events-none fixed top-0 left-0 right-0 z-40 w-full max-w-[100vw] overflow-x-clip">
    <!-- Single-Row 48px Sanctuary Header -->
    <div class="pointer-events-auto w-full max-w-full ed-surface border-x-0 border-t-0">
      <div class="mx-auto w-full max-w-5xl flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-4 h-[48px]">
        <!-- Brand Emblem & Sanctuary Rank -->
        <div class="flex items-center gap-1.5 min-w-0 shrink">
          <EdenicaEmblem :size="20" class="shrink-0" />
          <span
            class="hidden min-[420px]:inline text-[11.5px] sm:text-[13px] font-bold tracking-[0.09em] sm:tracking-[0.12em] uppercase truncate"
            style="color: var(--ed-text)"
          >
            Edenica
          </span>
          <span
            class="shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] sm:text-[10.5px] font-bold font-mono-num tracking-wide border"
            style="background: var(--ed-card-muted); border-color: var(--ed-border); color: var(--ed-gold)"
            :title="`Sanctuary Rank ${store.sanctuaryLevel} · ${store.cjmState.currentRank?.title || ''}`"
          >
            LV {{ store.sanctuaryLevel }}
          </span>
        </div>

        <!-- Unified Resource, Season & Profile Controls -->
        <div class="relative flex items-center gap-1 sm:gap-1.5 shrink-0">
          <!-- Backdrop to dismiss open popovers -->
          <div
            v-if="uiStore.stoneMenuOpen || uiStore.menuOpen"
            class="fixed inset-0 z-40"
            @click="uiStore.closeMenus()"
          />

          <!-- Pollen Balance Pill -->
          <div
            class="top-res-pill"
            title="Pollen harvested from living Groves & foraging Apiary bees · Fuels Lab breeding, Shrine reactions & tending"
          >
            <span class="text-[11px] leading-none" style="color: var(--ed-emerald)" aria-hidden="true">✿</span>
            <span class="font-mono-num font-bold text-[11px] sm:text-xs">{{ formatResource(store.resources.pollen) }}</span>
          </div>

          <!-- Stone Balance Pill (+ Stars Packs Popover) -->
          <button
            type="button"
            class="top-res-pill top-pill-interactive"
            :class="{ 'top-pill-selected': uiStore.stoneMenuOpen }"
            :title="`Stone masonry currency (+${seasonStoneIncome}/season) · Tap for Stone Packs`"
            :aria-expanded="uiStore.stoneMenuOpen"
            @click="uiStore.toggleStoneMenu()"
          >
            <span class="text-[10.5px] leading-none" style="color: var(--ed-gold)" aria-hidden="true">◆</span>
            <span class="font-mono-num font-bold text-[11px] sm:text-xs">{{ formatResource(store.resources.stone) }}</span>
            <span
              class="h-3.5 w-3.5 rounded-full flex items-center justify-center text-[10px] font-bold leading-none shrink-0"
              style="background: var(--ed-gold); color: var(--ed-gold-btn-text)"
              aria-hidden="true"
            >+</span>
          </button>

          <!-- Interactive Season / Speed Pill -->
          <button
            type="button"
            class="top-pill-btn"
            :class="{ 'top-pill-paused': store.simSpeed === 0 }"
            aria-label="Pause or resume seasons"
            :title="store.simSpeed ? `Season ${store.worldStats.season} running at ${store.simSpeed}× · Tap to pause` : 'Seasons paused · Tap to resume'"
            :aria-pressed="store.simSpeed === 0"
            @click="store.togglePause()"
          >
            <span
              class="text-[9.5px]"
              :style="{ color: store.simSpeed ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }"
              aria-hidden="true"
            >
              {{ store.simSpeed ? '❚❚' : '▶' }}
            </span>
            <span class="font-mono-num font-bold text-[11px] sm:text-xs">S{{ store.worldStats.season }}</span>
            <span v-if="store.simSpeed > 1" class="text-[10px] font-mono-num font-semibold" style="color: var(--ed-emerald)">
              {{ store.simSpeed }}×
            </span>
          </button>

          <!-- Profile & Settings Button -->
          <button
            type="button"
            class="top-pill-btn"
            :class="{ 'top-pill-active': uiStore.menuOpen }"
            :title="store.profile?.name || 'Profile & Sanctuary Settings'"
            aria-label="Profile & Sanctuary Settings"
            :aria-expanded="uiStore.menuOpen"
            @click="uiStore.toggleMenu()"
          >
            <svg viewBox="0 0 24 24" class="w-[15px] h-[15px] shrink-0" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span class="hidden md:inline text-[11px] font-semibold">Settings</span>
          </button>

          <!-- Stone Packs (Telegram Stars) Popover -->
          <div
            v-if="uiStore.stoneMenuOpen"
            class="fixed right-2 sm:right-4 top-[52px] w-[min(calc(100vw-16px),276px)] max-h-[calc(100dvh-120px)] overflow-y-auto ed-scroll-y ed-card p-3 space-y-2 z-50"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <span class="ed-kicker block">Stone Packs</span>
                <span class="text-[11px] truncate block" style="color: var(--ed-text-muted)">
                  Balance: <strong class="font-mono-num" style="color: var(--ed-text)">{{ formatResource(store.resources.stone) }} ◆</strong>
                  · +{{ seasonStoneIncome }}◆/season
                </span>
              </div>
              <button
                type="button"
                class="h-7 w-7 rounded-lg flex items-center justify-center border text-sm shrink-0 cursor-pointer"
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

          <!-- Unified Profile, Environment, TON Wallet & Invite Sheet -->
          <div
            v-if="uiStore.menuOpen"
            class="fixed right-2 sm:right-4 top-[52px] w-[min(calc(100vw-16px),324px)] max-h-[calc(100dvh-118px)] overflow-y-auto ed-scroll-y ed-card p-3 space-y-3 z-50"
          >
            <!-- Profile & Rank Header -->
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
                    LV {{ store.sanctuaryLevel }} · {{ store.cjmState.currentRank?.title || 'Initiate Court' }}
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

            <!-- Season Speed & +1 Step -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="ed-kicker">Season Speed</span>
                <div class="flex items-center gap-1.5">
                  <button
                    v-if="store.simSpeed === 0"
                    type="button"
                    class="rounded px-1.5 py-0.5 text-[10px] font-bold cursor-pointer border"
                    style="background: var(--ed-card-muted); border-color: var(--ed-border-strong); color: var(--ed-text)"
                    @click="store.stepSeason(1)"
                  >
                    +1 Season
                  </button>
                  <span class="text-[11px] font-mono-num font-bold" :style="{ color: store.simSpeed ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }">
                    {{ store.simSpeed ? `${store.simSpeed}× Running` : 'Paused' }}
                  </span>
                </div>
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
              <div class="text-[10.5px] flex items-center justify-between" style="color: var(--ed-text-muted)">
                <span>Upkeep: <strong class="font-mono-num" style="color: var(--ed-gold)">+{{ seasonStoneIncome }}◆/season</strong></span>
                <span>Nursery Beds: <strong class="font-mono-num" style="color: var(--ed-text)">{{ store.worldStats.nurserySlots }}</strong></span>
              </div>
            </div>

            <!-- Sky & Time of Day (drives live circadian & phototropic plant muscles) -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="ed-kicker">Sky &amp; Solar Stimulus</span>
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

            <!-- Theme & Sound Row -->
            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !min-h-[32px] !text-[11px]"
                @click="uiStore.toggleTheme()"
              >
                <span aria-hidden="true">{{ uiStore.theme === 'light' ? '☀' : '☾' }}</span>
                <span class="truncate">{{ uiStore.theme === 'light' ? 'Solar Lithic' : 'Obsidian Luxe' }}</span>
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !min-h-[32px] !text-[11px]"
                :class="{ 'ed-btn-lapis': uiStore.soundEnabled }"
                :aria-pressed="uiStore.soundEnabled"
                @click="uiStore.toggleSound()"
              >
                <span aria-hidden="true">{{ uiStore.soundEnabled ? '🔊' : '🔇' }}</span>
                <span>{{ uiStore.soundEnabled ? 'Sound On' : 'Muted' }}</span>
              </button>
            </div>

            <!-- TON Wallet & DNA Store v5 -->
            <div class="ed-card-muted p-2.5 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="ed-kicker">TON DNA Store v5</span>
                <span
                  class="text-[10px] font-bold"
                  :style="{ color: store.tonProofStatus === 'ready' ? 'var(--ed-emerald)' : 'var(--ed-text-muted)' }"
                >
                  {{ store.tonProofStatus === 'ready' ? '● Verified' : store.tonProofStatus === 'verifying' ? 'Verifying…' : 'Not connected' }}
                </span>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-[10.5px] font-mono-num truncate" style="color: var(--ed-text-muted)">
                  {{ shortWalletAddress || 'Connect wallet to mint on TON' }}
                </span>
                <TonConnectButton button-root-id="edenica-ton-connect" />
              </div>
              <div v-if="store.tonProofError" class="text-[10.5px] font-semibold" style="color: var(--ed-danger)">
                {{ store.tonProofError }}
              </div>
            </div>

            <!-- Invite Friends (+50 Stone) -->
            <div class="ed-card-muted p-2.5 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="ed-kicker">Invite Friends (+50 ◆)</span>
                <span class="text-[10px] font-mono-num font-bold" style="color: var(--ed-gold)">
                  {{ store.profile?.invitedCount || 0 }} joined
                </span>
              </div>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[32px] !text-[11px] flex-1"
                  :disabled="!store.inviteLink"
                  @click="store.shareInviteLink()"
                >
                  Share Invite Link
                </button>
                <button
                  v-if="store.inviteLink"
                  type="button"
                  class="ed-btn !py-1 !px-2.5 !min-h-[32px] !text-[11px]"
                  @click="copyInvite"
                >
                  {{ inviteCopied ? '✓' : 'Copy' }}
                </button>
              </div>
            </div>

            <!-- Layout Explorer Shortcut -->
            <button
              type="button"
              class="ed-btn ed-btn-gold w-full !justify-center !min-h-[34px] uppercase !text-[11px]"
              @click="uiStore.closeMenus(); store.previewLayout()"
            >
              Explore Sanctuary Layouts ↻
            </button>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { TonConnectButton } from '../../tonconnect';
import { SPEED_PRESETS } from '../../contracts/simSpeed.js';
import { STONE_PACKS } from '../../contracts/stonePacks.js';
import { formatResource, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import EdenicaEmblem from './EdenicaEmblem.vue';

const store = useStore();
const uiStore = useUiStore();
const avatarFailed = ref(false);
const inviteCopied = ref(false);
let inviteTimer = null;

const TIME_OF_DAY_PRESETS = Object.freeze([
  { id: 'dawn', icon: '🌅', label: 'Dawn' },
  { id: 'noon', icon: '☀', label: 'Noon' },
  { id: 'sunset', icon: '🌇', label: 'Sunset' },
  { id: 'night', icon: '🌙', label: 'Night' },
]);

watch(() => store.profile?.photoUrl, () => {
  avatarFailed.value = false;
});

const seasonStoneIncome = computed(() => 3 + (store.worldStats.irrigatedPlants || 0) * 3);

const shortWalletAddress = computed(() => {
  const addr = String(store.profile?.walletAddress || '').trim();
  if (!addr) return '';
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 5)}…${addr.slice(-5)}`;
});

const avatarInitials = computed(() => {
  const raw = String(store.profile?.name || store.profile?.username || 'E').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase();
});

async function copyInvite() {
  if (!store.inviteLink) return;
  try {
    await navigator.clipboard.writeText(store.inviteLink);
    inviteCopied.value = true;
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => { inviteCopied.value = false; }, 1800);
  } catch {
    await store.shareInviteLink();
  }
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
onBeforeUnmount(() => {
  clearTimeout(inviteTimer);
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<style scoped>
.top-res-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.26rem;
  height: 32px;
  padding: 0 0.48rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  white-space: nowrap;
}

.top-pill-interactive {
  cursor: pointer;
  transition: border-color 140ms ease, transform 120ms ease;
}

.top-pill-interactive:hover {
  border-color: var(--ed-border-strong);
}

.top-pill-interactive:active {
  transform: scale(0.97);
}

.top-pill-selected {
  border-color: var(--ed-gold);
}

.top-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.26rem;
  height: 32px;
  min-width: 32px;
  padding: 0 0.48rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11px;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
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
  border-color: color-mix(in srgb, var(--ed-terracotta) 48%, var(--ed-border));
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
  transition: border-color 140ms ease, background 140ms ease;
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
  transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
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
</style>
