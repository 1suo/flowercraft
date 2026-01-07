<template>
  <div class="generation-tabs-container p-1 bg-black/40 rounded-xl border border-white/5 flex gap-1">
    <button 
      v-for="tab in ['Garden', 'Gen 1', 'Minted', 'Gen 3', 'Random']" 
      :key="tab"
      class="gen-button flex-1 py-2 px-3 rounded-lg text-[9px] font-black capitalize transition-all tracking-wider"
      :class="activeTab === tab ? 'bg-primary-500 text-dark-950 shadow-glow-green' : 'text-dark-400 hover:text-white/60 hover:bg-white/5'"
      @click="activeTab = tab"
    >
      {{ tab }}
    </button>
  </div>
</template>

<script setup>
import { ref } from 'vue';
const activeTab = ref('Minted');
</script>

<style scoped>
.gen-button {
  @apply whitespace-nowrap overflow-hidden text-ellipsis;
}
</style>
