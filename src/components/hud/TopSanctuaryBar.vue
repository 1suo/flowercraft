<template>
  <header class="pointer-events-none fixed top-0 left-0 right-0 z-30 flex flex-wrap items-center justify-between gap-2 p-2.5 sm:px-4 sm:py-3">
    <!-- Left Crest & Sanctuary Ecology Telemetry -->
    <div class="pointer-events-auto hg-tablet flex items-center gap-3 px-3 py-1.5">
      <div class="flex items-center gap-2">
        <span class="inline-block h-2.5 w-2.5 bg-cyan-400 shadow-[0_0_8px_#4be3ff]" />
        <div>
          <div class="text-[11px] font-bold uppercase tracking-[0.14em] text-white leading-none">
            Babylon Gardens
          </div>
          <div class="mt-0.5 text-[9px] uppercase tracking-wider text-cyan-300/80 leading-none">
            {{ store.aqueductSummary.title }}
          </div>
        </div>
      </div>

      <div class="hidden sm:flex items-center gap-3 border-l border-cyan-400/20 pl-3 text-[10px] tabular-nums">
        <div>
          <span class="text-slate-400">SEASON </span>
          <span class="font-bold text-white">{{ store.ecosystemStats.season }}</span>
        </div>
        <div>
          <span class="text-slate-400">FLORA </span>
          <span class="font-bold text-emerald-300">{{ store.ecosystemStats.occupiedCount }}/{{ store.ecosystemStats.totalPlots }}</span>
        </div>
        <div>
          <span class="text-slate-400">FIT </span>
          <span class="font-bold text-cyan-300">{{ Math.round(store.ecosystemStats.meanFitness * 100) }}%</span>
        </div>
        <div title="Royal Amber yielded by blooming terraces">
          <span class="text-amber-300">✦ {{ store.profile.amber }}</span>
        </div>
      </div>
    </div>

    <!-- Right Simulation Transport, Shader Controls & TonConnect -->
    <div class="pointer-events-auto flex items-center gap-1.5">
      <div class="hg-tablet flex items-center gap-1 p-1">
        <button
          type="button"
          class="hg-btn !px-2 !py-1"
          :class="{ 'hg-btn-cyan': store.simSpeed === 0 }"
          title="Pause Simulation"
          @click="store.simSpeed = 0"
        >
          ⏸
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1"
          :class="{ 'hg-btn-cyan': store.simSpeed === 1 }"
          title="Normal Life Flow"
          @click="store.simSpeed = 1"
        >
          1×
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1"
          :class="{ 'hg-btn-cyan': store.simSpeed === 3 }"
          title="Fast Multi-Season Evolution"
          @click="store.simSpeed = 3"
        >
          3×
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1"
          title="Advance 1 Ecological Season"
          @click="store.stepEcosystemSeason(1)"
        >
          +1S
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1 hidden md:inline-flex"
          :class="store.naturalSelectionEnabled ? 'hg-btn-amber' : ''"
          title="Toggle Autonomous Natural Selection (Culling & Seed Dispersal)"
          @click="store.toggleNaturalSelection()"
        >
          ECO:{{ store.naturalSelectionEnabled ? 'AUTO' : 'HOLD' }}
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1"
          title="Cycle Three.js Pixel-Art Dither Resolution"
          @click="uiStore.cyclePixelScale()"
        >
          PX {{ uiStore.pixelScale }}×
        </button>
        <button
          type="button"
          class="hg-btn !px-2 !py-1 hidden sm:inline-flex"
          :class="uiStore.hologramEnabled ? 'hg-btn-cyan' : ''"
          title="Toggle Summit Specimen Hologram Projector"
          @click="uiStore.hologramEnabled = !uiStore.hologramEnabled"
        >
          HOLO
        </button>
      </div>

      <!-- Singleton TonConnect Wallet Root (only active/needed when user wants on-chain DNA) -->
      <div class="hidden sm:flex items-center scale-90 origin-right">
        <TonConnectButton button-root-id="babylon-ton-connect-root" />
      </div>
    </div>
  </header>
</template>

<script setup>
import { TonConnectButton } from '../../tonconnect';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();
</script>
