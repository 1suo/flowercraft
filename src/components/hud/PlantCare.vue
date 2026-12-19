<template>
  <section class="plant-tools ed-card" aria-label="Selected plant">
    <div class="row">
      <button aria-label="Previous plant" :disabled="plants.length < 2" @click="cycle(-1)">‹</button>
      <div class="name">
        <strong>{{ tile.flowerName }}</strong>
        <small>Age {{ stats.age }} · {{ verts }}v · Energy {{ percent(stats.energy) }} · Pollen {{ percent(stats.fitness.pollenExport || 0) }}</small>
      </div>
      <button aria-label="Next plant" :disabled="plants.length < 2" @click="cycle(1)">›</button>
      <button aria-label="Return to garden" @click="store.gardenView='garden'">×</button>
    </div>
    <div class="row">
      <span class="dot" :style="{background:tint}"></span>
      <select v-model="choice" aria-label="Spring compound">
        <option v-for="m in menu" :key="m.id" :value="m.id">{{ m.name }} · {{ percent(m.traits.photosynthetic) }} light</option>
      </select>
      <button class="ed-btn ed-btn-lapis" :disabled="!compound || !store.canAfford(store.feedCost)" @click="feed">Feed · {{ store.feedCost.pollen }} ✿</button>
    </div>
    <div class="row actions">
      <button @click="store.openTileInLab(tile.index)">Lab</button>
      <button @click="saveToLib">{{ inLibrary ? '✓ Lib' : '+ Lib' }}</button>
      <button @click="store.togglePinTile(tile.index)" :aria-pressed="tile.pinned">{{ tile.pinned ? '★ Kept' : '☆ Keep' }}</button>
      <button @click="store.togglePause()">{{ store.simSpeed ? 'Pause' : 'Play' }}</button>
      <button class="danger" @click="removePlant">{{ confirmRemove ? 'Confirm?' : 'Remove' }}</button>
    </div>
    <small v-if="response" class="result ed-card" role="status">{{ response }}</small>
  </section>
</template>

<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useStore} from '../../store/index.js';
const store=useStore();
const tile = computed(() => store.selectedTile);
const stats = computed(() => tile.value.flowerSummary);
const verts = computed(() => store.selectedSpecimenSlot?.flower?.physics?.count || 0);
const inLibrary = computed(() => {
  const hex = store.selectedSpecimenSlot?.flower?.genotype?.toHexString?.();
  return Boolean(hex && store.lineages.some((l) => l.genotypeHex === hex));
});
const confirmRemove = ref(false);
const plants = computed(() => store.tilesView.filter(t => t.hasFlower));
const current = computed(() => plants.value.findIndex(t => t.index === tile.value.index));
const menu = computed(() => store.selectedSpecimenSlot.flower.context.molecules.map(m => m.chemical));
const choice = ref('');
const compound = computed(() => menu.value.find(m => m.id === choice.value));
const response = ref('');
const percent = value => Math.round(value*100)+'%';
const tint = computed(() => compound.value ? 'rgb('+compound.value.optics.rgb.map(v=>Math.round(255*Math.sqrt(v))).join(',')+')' : 'transparent');
let timeout;
let removeTimeout;
onBeforeUnmount(() => { clearTimeout(timeout); clearTimeout(removeTimeout); });
watch(() => store.selectedSpecimenSlot?.flower, flower => {
  if (!flower) return;
  response.value = '';
  confirmRemove.value = false;
  choice.value = [...menu.value].sort((a,b) => b.traits.photosynthetic-a.traits.photosynthetic)[0]?.id;
}, {immediate:true});
function cycle(step) {
  const count = plants.value.length;
  if (count) store.showCare(plants.value[(current.value+step+count)%count].index);
}
function saveToLib() {
  store.saveTileToLibrary(tile.value.index);
}
function removePlant() {
  if (!confirmRemove.value) {
    confirmRemove.value = true;
    clearTimeout(removeTimeout);
    removeTimeout = setTimeout(() => { confirmRemove.value = false; }, 3000);
    return;
  }
  confirmRemove.value = false;
  store.uprootTileSpecimen(tile.value.index);
}
function feed() {
  response.value = store.tendPlant(choice.value)
    ? 'Absorbed ' + store.lastCare.accepted.toFixed(2) + ' units of ' + compound.value.name
    : 'No uptake. Try another compound.';
  clearTimeout(timeout);
  timeout = setTimeout(() => { response.value = ''; }, 2500);
}
</script>

<style scoped>
.plant-tools {position:fixed;bottom:64px;left:50%;transform:translateX(-50%);width:min(94vw,420px);padding:8px 12px 4px;z-index:30}
.row {display:flex;align-items:center;gap:6px;min-height:42px}
.name,select {flex:1;min-width:0}
.name strong,small {display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.name strong {font:500 19px Georgia,serif}
small {font-size:11px;color:var(--ed-text-muted)}
button {min-width:34px;min-height:36px;font-weight:600}
.row:first-child button {font:24px Georgia,serif}
.dot {width:12px;height:12px;border-radius:50%}
select {background:transparent;font-size:12px;height:38px;text-overflow:ellipsis}
.actions {justify-content:space-between;font-size:12px;border-top:1px solid var(--ed-border)}
.actions button.danger {color:#b91c1c}
.result {position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);padding:6px 12px;max-width:100%}
</style>
