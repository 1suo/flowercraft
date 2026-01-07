<template>
  <div class="inline-block relative">
    <button 
      class="chemical-tag group transition-all duration-300 relative overflow-hidden flex items-center gap-2 border"
      :class="[
        variantClasses,
        sizeClasses,
        { 'cursor-default': !interactive || disabled },
        { 'active:scale-95': interactive && !disabled }
      ]"
      :style="tagStyle"
      @click="handleTap"
      :disabled="disabled"
    >
      <span class="notation font-black tracking-tight leading-none truncate max-w-[120px]">
        {{ chemical.generateRationalNotation(0) }}
      </span>
      
      <div v-if="amount !== undefined" class="w-px h-3 bg-white/10 mx-0.5 shrink-0"></div>
      
      <span v-if="amount !== undefined" class="amount font-black tabular-nums leading-none">
        {{ Math.round(amount) }}
      </span>

      <!-- Hover Glow Detail -->
      <div v-if="interactive && !disabled" class="absolute inset-0 bg-primary-500/0 group-hover:bg-primary-500/5 transition-colors duration-300"></div>
    </button>

    <!-- Detailed Insight Modal -->
    <Transition name="fade">
      <div v-if="showModal && interactive" class="fixed inset-0 z-[200] flex-center p-6 pointer-events-auto">
        <div class="absolute inset-0 bg-void/90 backdrop-blur-md" @click="showModal = false"></div>
        <div class="relative w-full max-w-xs panel-glass rounded-[2.5rem] flex flex-col overflow-hidden animate-in zoom-in duration-300 border-primary-500/20 shadow-glow-green/10">
          
          <!-- Modal Header -->
          <div class="p-5 border-b border-white/5 flex justify-between items-center bg-white/2">
            <div class="flex flex-col">
              <span class="text-tiny text-primary-500 mb-1 tracking-[0.2em]">Molecular Geometry</span>
              <h3 class="text-xl font-black text-white tracking-tighter leading-none">{{ chemical.generateRationalNotation(0) }}</h3>
            </div>
            <button @click="showModal = false" class="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex-center text-dark-400 hover:text-white transition-all hover:rotate-90">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <!-- Immersive Preview -->
          <div class="aspect-square w-full relative bg-black/40 shadow-inner">
            <MoleculePreview :chemical="chemical" />
          </div>

          <!-- Semantic Stats Grid -->
          <div class="p-5 bg-black/40 grid grid-cols-2 gap-3 border-t border-white/5">
            <div v-for="(val, label) in molecularProps" :key="label" class="flex flex-col p-2.5 rounded-2xl bg-white/2 border border-white/5">
              <span class="text-tiny text-dark-500 mb-1 leading-none">{{ label }}</span>
              <span class="text-xs font-black text-white leading-none">{{ val }}</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Chemical } from '../../flower/chemical.js';
import MoleculePreview from '../lab/MoleculePreview.vue';

const props = defineProps({
  chemical: { type: Object, required: true },
  amount: { type: Number, default: undefined },
  variant: { type: String, default: 'default' }, // 'default', 'ghost', 'solid'
  size: { type: String, default: 'md' }, // 'sm', 'md', 'lg'
  interactive: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false }
});

const emit = defineEmits(['tap']);
const showModal = ref(false);

const handleTap = () => {
  if (props.disabled) return;
  emit('tap', props.chemical);
  if (props.interactive) showModal.value = true;
};

const tagStyle = computed(() => {
  const p = props.chemical.deriveMolecularProperties();
  const hue = Math.round(((p.avgElectronegativity - 1.0) / 2.5) * 360);
  const saturation = 30 + Math.round(p.stability * 40);
  const lightness = 12;
  
  return {
    backgroundColor: `hsla(${hue}, ${saturation}%, ${lightness}%, 0.8)`,
    borderColor: p.polarity > 0.4 ? `hsla(${hue}, 100%, 70%, 0.3)` : 'rgba(255,255,255,0.08)',
    boxShadow: p.reactivity > 0.6 ? `0 0 15px hsla(${hue}, 100%, 50%, 0.1)` : 'none'
  };
});

const variantClasses = computed(() => {
  if (props.variant === 'ghost') return '!bg-transparent border-white/10 hover:border-primary-500/40';
  if (props.variant === 'solid') return '!bg-black/60 border-primary-500/20';
  return 'backdrop-blur-md';
});

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'px-2 py-1 rounded-lg text-[8px]',
    md: 'px-3 py-1.5 rounded-xl text-[10px]',
    lg: 'px-4 py-2 rounded-2xl text-xs'
  };
  return sizes[props.size];
});

const molecularProps = computed(() => {
  const p = props.chemical.deriveMolecularProperties();
  return {
    'Size': `${p.size} Atoms`,
    'Stability': `${(p.stability * 100).toFixed(0)}%`,
    'Reactivity': p.reactivity.toFixed(2),
    'Polarity': p.polarity.toFixed(2),
    'Energy': p.energyDensity.toFixed(2),
    'Type': p.notation0.substring(0, 4)
  };
});
</script>

<style scoped>
.chemical-tag {
  @apply font-mono uppercase transition-all duration-300;
}

.notation {
  @apply text-white group-hover:text-primary-500 transition-colors;
}

.amount {
  @apply text-primary-500;
}

.fade-enter-active, .fade-leave-active { transition: opacity 0.3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.animate-in { animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }
</style>
