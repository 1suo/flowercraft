<template>
  <section class="care" aria-label="Plant care">
    <div class="tools">
      <button @click="store.gardenView = 'garden'">‹ Terraces</button>
      <button @click="store.simSpeed = store.simSpeed ? 0 : 1">{{ store.simSpeed ? 'Pause' : 'Resume' }}</button>
    </div>
    <div class="identity">
      <button aria-label="Previous plant" :disabled="plants.length < 2" @click="cycle(-1)">‹</button>
      <div>
        <h1>{{ tile.flowerName }}</h1>
        <p>Age {{ stats.age }} · Generation {{ tile.flowerGen }} · {{ current + 1 }} of {{ plants.length }}</p>
      </div>
      <button aria-label="Next plant" :disabled="plants.length < 2" @click="cycle(1)">›</button>
    </div>
    <div class="portrait">
      <canvas ref="canvas" :aria-label="tile.flowerName + ' in its planter'"
        @pointerdown="startDrag" @pointermove="rotate" />
    </div>
    <div class="care-panel">
      <p class="response" role="status">{{ response || message }}</p>
      <div class="meters">
        <label v-for="meter in meters" :key="meter.name">
          {{ meter.name }} <b>{{ Math.round(meter.value*100) }}%</b>
          <span><i :style="{width: meter.value*100+'%', background: meter.color}"></i></span>
        </label>
      </div>
      <div class="meal">
        <label>
          <span class="sample" :style="{background: tint}"></span>
          <select v-model="choice" aria-label="Spring compound">
            <option v-for="m in menu" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </label>
        <button class="feed" :disabled="!compound || !store.canAfford(store.feedCost)" @click="feed">
          Feed · {{ store.feedCost.flora }} ✿
        </button>
      </div>
      <p class="traits" v-if="compound">
        Light capture {{ percent(compound.traits.photosynthetic) }} · Mobility {{ percent(compound.traits.mobility) }} · Rigidity {{ percent(compound.traits.rigidity) }}
      </p>
      <div class="links">
        <button @click="store.openTileInLab(tile.index)">Study in Lab</button>
        <button @click="store.togglePinTile(tile.index)" :aria-pressed="tile.pinned">{{ tile.pinned ? '★ Kept' : '☆ Keep' }}</button>
        <button @click="store.createRandomSeed()">Random seed</button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useStore } from '../../store/index.js';
import { createCarePortrait } from '../diorama/carePortrait.js';

const store = useStore();
const canvas = ref(null);
const tile = computed(() => store.selectedTile);
const stats = computed(() => tile.value.flowerSummary);
const plants = computed(() => store.tilesView.filter(t => t.hasFlower));
const current = computed(() => plants.value.findIndex(t => t.index === tile.value.index));
const menu = computed(() => store.selectedSpecimenSlot.flower.context.molecules.map(m => m.chemical));
const choice = ref('');
const compound = computed(() => menu.value.find(m => m.id === choice.value));
const response = ref('');
const percent = value => Math.round(value*100)+'%';
const tint = computed(() => compound.value ? 'rgb('+compound.value.optics.rgb.map(v=>Math.round(255*Math.sqrt(v))).join(',')+')' : 'transparent');
const meters = computed(() => [
  {name:'Energy',value:stats.value.energy,color:'#cc8740'},
  {name:'Vitality',value:stats.value.fitness.vitality,color:'#388575'},
  {name:'Bloom',value:stats.value.fitness.reproductiveBloom,color:'#b55f78'},
]);
const message = computed(() => {
  if (!store.canAfford(store.feedCost)) return 'Collect more flora next season.';
  if (stats.value.energy < .3) return 'Low energy. Try a compound with high light capture.';
  if (stats.value.fitness.reproductiveBloom > .25) return 'In bloom';
  return 'Growing · ' + stats.value.cellCount + ' cells';
});
let portrait, frame, timeout, previousX;
watch(() => store.selectedSpecimenSlot?.flower, flower => {
  if (!flower) return;
  response.value = '';
  choice.value = [...menu.value].sort((a,b) => b.traits.photosynthetic-a.traits.photosynthetic)[0]?.id;
}, {immediate:true});
function cycle(step) {
  const count = plants.value.length;
  if (count) store.showCare(plants.value[(current.value+step+count)%count].index);
}
function feed() {
  response.value = store.tendPlant(choice.value)
    ? 'Absorbed ' + store.lastCare.accepted.toFixed(2) + ' units of ' + compound.value.name
    : 'No uptake. Try another compound.';
  clearTimeout(timeout);
  timeout = setTimeout(() => { response.value = ''; }, 2500);
}
function startDrag(e) {
  e.target.setPointerCapture(e.pointerId);
  previousX = e.clientX;
}
function rotate(e) {
  if (!e.target.hasPointerCapture(e.pointerId)) return;
  portrait.turn(e.clientX-previousX);
  previousX = e.clientX;
}
onMounted(() => {
  portrait = createCarePortrait(canvas.value);
  let previous = performance.now();
  function draw(now) {
    const flower = store.selectedSpecimenSlot?.flower;
    if (flower) portrait.render(flower,store.simRevision,now,Math.min(.08,(now-previous)/1000),
      store.lastCare?.index === tile.value.index ? store.lastCare : null,store.simSpeed);
    previous = now;
    frame = requestAnimationFrame(draw);
  }
  frame = requestAnimationFrame(draw);
});
onBeforeUnmount(() => {
  clearTimeout(timeout);
  cancelAnimationFrame(frame);
  portrait?.dispose();
});
</script>

<style scoped>
.care {
  position:fixed; inset:54px 0 56px; z-index:20; display:grid;
  grid-template-rows:auto auto minmax(160px,1fr) auto; overflow:auto;
  padding:0 14px 10px; text-align:center; font-size:13px;
  background:radial-gradient(ellipse at 50% 34%,#fffdf4 0%,transparent 61%),var(--ed-bg);
}
[data-theme=dark] .care { background:radial-gradient(ellipse at 50% 34%,#294049,transparent 65%),var(--ed-bg) }
.tools,.identity,.links,.meal { display:flex; align-items:center; justify-content:space-between; gap:8px }
.tools,.identity,.care-panel { width:100%; margin:auto; max-width:490px }
button,select { cursor:pointer; font:inherit; font-weight:700; color:inherit; background:none; border:0 }
button { min-height:40px; padding:0 8px; border-radius:14px }
button:hover { background:var(--ed-card-muted) }
button:disabled { opacity:.45 }
.identity { justify-content:center; gap:18px }
.identity div { min-width:0 }
.identity button { flex:none; width:42px; border:1px solid var(--ed-border); font:24px Georgia,serif }
h1 { margin:0; font:500 clamp(26px,4vh,40px)/1.2 Georgia,serif; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
p { margin:0 }
.identity p,.traits { font-size:11px; color:var(--ed-text-muted); margin-top:5px }
.portrait { position:relative; min-height:0 }
.portrait:before { content:""; position:absolute; inset:0; margin:auto; height:87%; max-width:89vw; aspect-ratio:1; border-radius:50%; background:linear-gradient(150deg,#d9aa552c,transparent 76%); border:1px solid #ca954b33 }
canvas { position:relative; width:100%; height:100%; touch-action:none; cursor:grab }
canvas:active { cursor:grabbing }
.care-panel { border-radius:23px; padding:14px 18px 4px; background:var(--ed-surface); border:1px solid var(--ed-border); box-shadow:var(--ed-shadow) }
.response { font-weight:600; line-height:1.35 }
.meters { display:grid; grid-template-columns:repeat(3,1fr); gap:16px; text-align:left; font-size:12px; margin:14px 0 18px }
.meters b { float:right }
.meters span,.meters i { display:block; height:6px; border-radius:8px; background:var(--ed-border); margin-top:6px }
.meters i { transition:width .45s }
.meal label { flex:1; display:flex; align-items:center; min-width:0; padding:0 10px; border:1px solid var(--ed-border); border-radius:14px; background:var(--ed-card) }
.sample { width:13px; height:13px; border-radius:50%; flex:none; margin-right:4px; box-shadow:inset 0 0 0 1px #0001 }
select { min-width:0; width:100%; height:42px }
option { background:var(--ed-card) }
.feed,.feed:hover { background:#17685e; color:white; padding:0 18px; min-height:44px }
.feed:hover { filter:brightness(1.12) }
.traits { margin:9px 0 }
.links { border-top:1px solid var(--ed-border); font-size:12px }
@media(max-width:390px){.care-panel{padding:10px 10px 2px}.meters{gap:9px;font-size:11px}.links button{padding:0 3px}.traits{font-size:10px}}
</style>
