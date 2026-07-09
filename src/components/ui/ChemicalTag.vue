<template>
  <button 
    class="chemical-tag group transition-all duration-300 relative overflow-hidden flex items-center gap-2 border shadow-sm"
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
    <span v-if="formalSummary.label" class="font-bold text-white/50 text-[8px] uppercase tracking-wider mr-1">
      {{ formalSummary.label }}
    </span>
    <span class="notation font-normal  leading-none truncate max-w-[120px]">
      {{ chemical.generateRationalNotation(0) }}
    </span>
    
    <div v-if="amount !== undefined" class="w-px h-3 bg-white/10 mx-0.5 shrink-0"></div>
    
    <span v-if="amount !== undefined" class="amount font-normal tabular-nums leading-none">
      {{ Math.round(amount) }}
    </span>

    <!-- Custom slot content -->
    <slot></slot>

    <!-- Subtle interactive indicator -->
    <div v-if="interactive && !disabled" class="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors"></div>
  </button>
</template>

<script setup>
import { computed } from 'vue';
import { Chemical } from '../../flower/chemical.js';
import { useUiStore } from '../../store/uiStore';

const uiStore = useUiStore();

const props = defineProps({
  chemical: { type: Object, required: true },
  amount: { type: Number, default: undefined },
  variant: { type: String, default: 'default' }, // 'default', 'ghost', 'solid'
  size: { type: String, default: 'md' }, // 'sm', 'md', 'lg'
  interactive: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false }
});

const emit = defineEmits(['tap']);

const handleTap = () => {
  if (props.disabled) return;
  emit('tap', props.chemical);
  if (props.interactive) {
    uiStore.openChemicalModal(props.chemical);
  }
};

const tagStyle = computed(() => {
  const p = formalSummary.value;
  const hue = Math.round((p.hue || 0) * 360);
  const saturation = 32 + Math.round((p.saturation || 0) * 58);
  const lightness = 12 + Math.round((p.value || 0) * 12);
  
  return {
    backgroundColor: `hsla(${hue}, ${saturation}%, ${lightness}%, 0.7)`,
    borderColor: p.field > 0.4 || p.reactiveSites > 0.4 ? `hsla(${hue}, 100%, 70%, 0.22)` : 'rgba(255,255,255,0.05)',
  };
});

const formalSummary = computed(() => props.chemical.getFormalSummary?.() || {
  label: props.chemical.deriveMolecularProperties?.().archetype || 'CHEM',
  hue: 0,
  saturation: 0,
  value: 0,
  field: 0,
  reactiveSites: 0,
});

const variantClasses = computed(() => {
  if (props.variant === 'ghost') return '!bg-transparent border-white/5 hover:border-white/20';
  if (props.variant === 'solid') return '!bg-black/60 border-white/5';
  return 'backdrop-blur-md border-white/5';
});

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'px-2 py-1 min-h-7 rounded-md text-[9px]',
    md: 'px-3 py-1.5 min-h-8 rounded-lg text-[10px]',
    lg: 'px-4 py-2 min-h-9 rounded-lg text-[11px]'
  };
  return sizes[props.size];
});
</script>

<style scoped>
.chemical-tag {
  @apply font-mono transition-all duration-300;
}

.notation { @apply text-white/90; }
.amount { @apply text-primary-500; }
</style>
