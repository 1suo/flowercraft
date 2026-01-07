<template>
  <div class="p-6 text-dark-200 custom-scrollbar overflow-y-auto h-full space-y-12 pb-24">
    <PeriodicTable />

    <div class="space-y-12">
      <section class="space-y-6">
        <h3 class="text-header text-primary-500">Molecular Analysis</h3>
        
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="card-organic p-6 space-y-3">
            <h4 class="text-xs font-bold text-orange-400 capitalize tracking-widest">Saturated Chains</h4>
            <p class="text-[10px] text-dark-400 leading-relaxed">Most common at low temperatures (250K). These are simple addition products forming stable, linear chains. Valence-1 atoms act as chain terminators.</p>
            <div class="flex gap-2">
              <Badge variant="glass" size="sm">Ad-Ad</Badge>
              <Badge variant="glass" size="sm">Kl-Kk-Kl</Badge>
            </div>
          </div>

          <div class="card-organic p-6 space-y-3">
            <h4 class="text-xs font-bold text-purple-400 capitalize tracking-widest">Cyclic Aromatics</h4>
            <p class="text-[10px] text-dark-400 leading-relaxed">Require high energy to form (300K+). Built from network-forming atoms (valence ≥ 3). Exceptionally stable once formed via ring closure.</p>
            <div class="flex gap-2">
              <Badge variant="glass" size="sm">τ1S6[Ad6]φ...</Badge>
            </div>
          </div>
        </div>
      </section>

      <section class="space-y-6">
        <h3 class="text-header text-primary-500">Emergent Classes</h3>
        <p class="text-[10px] text-dark-400 max-w-2xl">Colors are physically determined: <span class="text-red-400 font-bold capitalize">Red (EN)</span>, <span class="text-green-400 font-bold capitalize">Green (Valence)</span>, <span class="text-blue-400 font-bold capitalize">Blue (Radius)</span>.</p>
        
        <div class="space-y-4">
          <div v-for="cls in atomicClasses" :key="cls.name" class="flex gap-4 items-start">
            <Badge variant="glass" size="md" class="w-32 shrink-0">{{ cls.name }}</Badge>
            <p class="text-[10px] text-dark-300 leading-relaxed">{{ cls.desc }}</p>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import PeriodicTable from '../lab/PeriodicTable.vue';

const atomicClasses = [
  { name: 'Inert Gases', desc: 'Valence 0. Chemically inert, do not form bonds. Appear muted green/blue.' },
  { name: 'Halogens', desc: 'Valence 1. Highly reactive chain terminators. Distinct green component.' },
  { name: 'Alkalines', desc: 'Low electronegativity donors. Appear blue/green with minimal red.' },
  { name: 'Chalcogens', desc: 'Valence 2. Ideal for building long structural chains and bridges.' },
  { name: 'Networkers', desc: 'Valence ≥ 3. The energetic backbone of complex molecular machines.' }
];
</script>
