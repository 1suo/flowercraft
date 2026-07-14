<template>
  <div class="genotype-viewer font-mono w-full" :class="{ 'compact': compact }">
    <div v-if="!compact" class="mb-3 border-b border-glass-border pb-3">
      <div class="text-label mb-1">Genome</div>
      <div class="text-sm text-dark-300">{{ genes.length }} genes · {{ totalOpcodes }} opcodes</div>
    </div>
    
    <div class="space-y-2 pr-1 w-full" :class="!compact ? 'max-h-[65vh] overflow-y-auto' : ''">
      <div 
        v-for="(gene, index) in filteredGenes" 
        :key="gene.originalIndex"
        class="fc-surface-strong w-full overflow-hidden transition-colors"
        :class="{ 
          '!border-primary-500/45': !compact && selectedGene === gene.originalIndex,
          'p-3': !compact,
          'p-2': compact
        }"
      >
        <button
          type="button"
          class="flex min-h-9 w-full items-center justify-between text-left"
          :disabled="compact && initialGeneIndex !== null"
          @click="selectGene(gene.originalIndex)"
        >
          <div class="flex items-center gap-2">
            <span class="text-[10px] text-primary-300">Gene {{ gene.originalIndex }}</span>
            <span v-if="compact && isExecuting(gene.originalIndex)" class="fc-chip !border-primary-500/25 !text-primary-300">Running</span>
          </div>
          <span class="text-[9px] text-dark-500">{{ Math.floor(gene.sequence.length / 2) }} ops</span>
        </button>
        
        <div v-if="selectedGene === gene.originalIndex" class="mt-3 space-y-1">
          <div v-if="cellState" class="mb-3 grid grid-cols-5 gap-1 rounded-lg border border-glass-border bg-dark-950 p-2">
            <div v-for="(val, reg) in vm.reg" :key="reg" class="flex flex-col items-center rounded border border-glass-border bg-dark-800 py-1">
              <span class="mb-0.5 text-[7px] text-dark-500">{{ reg }}</span>
              <pre class="text-[10px] font-mono font-normal leading-none" :class="val !== 0 ? 'text-primary-300' : 'text-dark-600'">{{
                ['X', 'P', 'L'].includes(reg) ? Math.floor(val) : 
                reg === 'F' ? (val ? 'T' : 'F') : 
                val.toFixed(2) 
              }}</pre>
            </div>
          </div>

          <!-- Opcode List -->
          <div class="space-y-0.5 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
            <div 
              v-for="(opcode, opIndex) in executionTrace" 
              :key="opIndex"
              class="flex items-center gap-2 py-1 px-2 rounded text-[10px] transition-colors relative group"
              :class="[
                getOpcodeColorClass(opcode.code),
                vm.reg.P === opIndex * 2 ? 'bg-primary-500/15 border-l-2 border-primary-500' : 'bg-dark-950 border-l-2 border-transparent'
              ]"
            >
              <span class="min-w-[20px] font-normal text-primary-300">{{ opcode.code }}</span>
              <span class="truncate text-dark-300 transition-colors group-hover:text-white">{{ opcodeDescription(opcode.code) }}</span>
              
              <!-- Mini trace values -->
              <div v-if="opcode.trace" class="ml-auto flex gap-1">
                <div v-if="opcode.trace.R !== undefined" class="bg-orange-500/10 border border-orange-500/20 px-1 rounded">
                  <pre class="text-[8px] text-orange-400">R:{{ opcode.trace.R.toFixed(2) }}</pre>
                </div>
                <div v-if="opcode.trace.X !== undefined" class="bg-purple-500/10 border border-purple-500/20 px-1 rounded">
                  <pre class="text-[8px] text-purple-400">X:{{ Math.floor(opcode.trace.X) }}</pre>
                </div>
              </div>
            </div>
          </div>

          <!-- Step Controls -->
          <div v-if="cellState" class="mt-3 flex gap-2">
            <button 
              @click.stop="stepVM" 
              class="fc-control fc-control-primary min-h-10 flex-1"
            >Step</button>
            <button 
              @click.stop="resetVM" 
              class="fc-control min-h-10 px-3"
            >Reset</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { config } from '../../config.js';

const props = defineProps({
  genotype: {
    type: Object,
    required: true
  },
  initialGeneIndex: {
    type: Number,
    default: null
  },
  cellState: {
    type: Object,
    default: null
  },
  compact: {
    type: Boolean,
    default: false
  }
});

const selectedGene = ref(props.initialGeneIndex !== null ? props.initialGeneIndex % props.genotype.genes.length : null);

const genes = computed(() => props.genotype.genes);

const filteredGenes = computed(() => {
  if (props.compact && props.initialGeneIndex !== null) {
    const idx = props.initialGeneIndex % genes.value.length;
    return [{ ...genes.value[idx], originalIndex: idx }];
  }
  return genes.value.map((g, i) => ({ ...g, originalIndex: i }));
});

const totalOpcodes = computed(() => {
  return genes.value.reduce((sum, gene) => sum + Math.floor(gene.sequence.length / 2), 0);
});

// VM State for Tracing
const vm = ref({
  reg: { R: 0, X: 0, F: false, P: 0, L: 0 },
  sequence: ""
});

const executionTrace = computed(() => {
  if (selectedGene.value === null) return [];
  const gene = genes.value[selectedGene.value % genes.value.length];
  const sequence = gene.sequence;
  const ops = [];
  for (let i = 0; i < sequence.length - 1; i += 2) {
    ops.push({
      code: sequence.substr(i, 2),
      pos: i
    });
  }
  return ops;
});

const selectGene = (index) => {
  if (props.compact && props.initialGeneIndex !== null) return;
  selectedGene.value = selectedGene.value === index ? null : index;
};

const isExecuting = (index) => {
  return props.initialGeneIndex !== null && (props.initialGeneIndex % genes.value.length) === index;
};

// VM Logic
const resetVM = () => {
  vm.value.reg = { R: 0, X: 0, F: false, P: 0, L: 0 };
  if (selectedGene.value !== null) {
    vm.value.sequence = genes.value[selectedGene.value % genes.value.length].sequence;
  }
};

const stepVM = () => {
  if (!vm.value.sequence || vm.value.reg.P >= vm.value.sequence.length) {
    resetVM();
    return;
  }
  
  const opcode = vm.value.sequence.substr(vm.value.reg.P, 2);
  let nextP = vm.value.reg.P + 2;
  
  const r = vm.value.reg;
  const cell = props.cellState;
  const maxL = config.vm.maxLoops || 16;
  const registerUnit = () => Math.abs(Math.floor(r.X)) % 16 / 15;
  
  switch (opcode) {
    case "AA": r.R = registerUnit(); break;
    case "AT": r.X = Math.floor(Math.max(0, Math.min(1, r.R)) * 15); break;
    case "AG": r.R = Math.min(1.0, r.R + registerUnit()); break;
    case "AC": r.R = Math.max(0.0, r.R - registerUnit()); break;
    case "TT": r.F = r.R < registerUnit(); break;
    case "TG": r.X += 1; break;
    case "TC": r.R = Math.min(1.0, r.R + 0.1); break;
    case "TA": r.R = Math.max(0.0, r.R - 0.1); break;
    case "GT": r.R = 0; r.X = 0; break;
    case "GC": {
      if (cell && r.F) {
        const index = Math.floor(Math.abs(r.X)) % 8;
        r.R = (cell.topologyBytes?.[index] || 0) / 255;
        r.F = false;
      } else if (cell) {
        const lobe = Math.floor(Math.abs(r.X)) % 4;
        r.R = cell.receptorResponses?.[lobe] || 0;
      }
      break;
    }
    // Control flow matching genevm.js
    case "CC": 
      if (r.L < maxL) {
        nextP = (nextP + Math.floor(r.X) * 2) % vm.value.sequence.length;
        r.L += 1;
      }
      break;
    case "CA": 
      if (r.F && r.L < maxL) {
        nextP = (nextP + Math.floor(r.X) * 2) % vm.value.sequence.length;
        r.L += 1;
      }
      r.F = false;
      break;
    case "CT": 
      if (r.L < maxL) {
        const offset = Math.floor(r.X) * 2;
        nextP = (nextP - offset + vm.value.sequence.length * 100) % vm.value.sequence.length;
        r.L += 1;
      }
      break;
    case "CG": 
      if (r.L < maxL) {
        nextP = (Math.floor(r.X) * 2) % vm.value.sequence.length;
        r.L += 1;
      }
      break;
  }
  
  vm.value.reg.P = nextP;
  
  // Halt if sequence ended or max loops reached
  if (vm.value.reg.P >= vm.value.sequence.length || r.L >= maxL) {
    // Optionally stay at the end or reset? Staying for now to show results.
  }
};

watch(() => selectedGene.value, resetVM);
onMounted(resetVM);

// UI Helpers
const opcodeType = (code) => {
  const opcodes = config.vm.opcodes;
  if (opcodes.setup.includes(code)) return 'setup';
  if (opcodes.adjust.includes(code)) return 'adjust';
  if (opcodes.control.includes(code)) return 'control';
  if (opcodes.action.includes(code)) return 'action';
  if (opcodes.compare.includes(code)) return 'compare';
  return 'unknown';
};

const getOpcodeColorClass = (code) => {
  const type = opcodeType(code);
  const colors = {
    'setup': 'border-primary-500',
    'adjust': 'border-orange-500',
    'control': 'border-purple-500',
    'action': 'border-pink-500',
    'compare': 'border-blue-500',
  };
  return colors[type] || 'border-gray-700';
};

const opcodeDescription = (code) => {
  return config.vm.descriptions[code] || '?';
};
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 3px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 10px;
}

.genotype-viewer.compact {
  @apply bg-transparent;
}
</style>
