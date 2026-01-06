<template>
  <div class="genotype-viewer font-mono">
    <div class="mb-4 pb-3 border-b border-glass-border">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-1">Genome</div>
      <div class="text-sm text-gray-400">{{ genes.length }} genes · {{ totalOpcodes }} opcodes</div>
    </div>
    
    <div class="space-y-2 max-h-[65vh] overflow-y-auto pr-2">
      <div 
        v-for="(gene, index) in genes" 
        :key="index"
        class="bg-glass-bg border border-glass-border backdrop-blur-glass rounded-lg p-3 cursor-pointer transition-all"
        :class="{ 'border-primary-500 bg-primary-500/5': selectedGene === index }"
        @click="selectGene(index)"
      >
        <div class="flex items-center justify-between mb-2">
          <span class="text-[10px] text-primary-500 uppercase tracking-widest font-black">Gene {{ index }}</span>
          <span class="text-[9px] text-gray-500">{{ Math.floor(gene.sequence.length / 2) }} ops</span>
        </div>
        
        <div v-if="selectedGene === index" class="mt-3 space-y-1">
          <div 
            v-for="(opcode, opIndex) in parseOpcodes(gene.sequence)" 
            :key="opIndex"
            class="flex items-start gap-3 py-1.5 px-2 bg-membrane rounded text-[11px] border-l-2"
            :class="getOpcodeColorClass(opcode.code)"
          >
            <span class="font-black text-[10px] min-w-[24px] text-primary-500">{{ opcode.code }}</span>
            <code class="text-gray-300 leading-tight font-mono">{{ opcodeDescription(opcode.code) }}</code>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { config } from '../../config.js';

const props = defineProps({
  genotype: {
    type: Object,
    required: true
  }
});

const selectedGene = ref(null);

const genes = computed(() => props.genotype.genes);

const totalOpcodes = computed(() => {
  return genes.value.reduce((sum, gene) => sum + Math.floor(gene.sequence.length / 2), 0);
});

const parseOpcodes = (sequence) => {
  const opcodes = [];
  for (let i = 0; i < sequence.length - 1; i += 2) {
    opcodes.push({
      code: sequence.substr(i, 2),
      position: i / 2
    });
  }
  return opcodes;
};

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
    'compare': 'border-gray-500',
  };
  return colors[type] || 'border-gray-700';
};

const opcodeClass = (code) => {
  return `opcode-${opcodeType(code)}`;
};

const opcodeDescription = (code) => {
  return config.vm.descriptions[code] || '?';
};

const countByType = (geneIndex, type) => {
  const gene = genes.value[geneIndex];
  const opcodes = parseOpcodes(gene.sequence);
  return opcodes.filter(op => opcodeType(op.code) === type).length;
};

const selectGene = (index) => {
  selectedGene.value = selectedGene.value === index ? null : index;
};

const geneSummary = (sequence) => {
  const opcodes = parseOpcodes(sequence);
  
  // Simulate execution to understand what gene does
  let R = 0, X = 0, F = false;
  let registerOps = [];
  let actions = [];
  
  for (const op of opcodes) {
    const code = op.code;
    
    // Track register manipulation
    if (code === 'AA') registerOps.push('load X into R');
    else if (code === 'AT') registerOps.push('convert R to X');
    else if (code === 'AG') registerOps.push('accumulate R');
    else if (code === 'AC') registerOps.push('decrease R');
    else if (code === 'TG') registerOps.push('increment counter');
    else if (code === 'TC' || code === 'TA') registerOps.push('adjust R');
    
    // Track sensing
    else if (code === 'GC') actions.push('sense cell state');
    
    // Track control flow
    else if (code === 'TT') registerOps.push('compare values');
    else if (['CC', 'CA', 'CT', 'CG'].includes(code)) actions.push('loop/branch');
    
    // Track external actions
    else if (code === 'GG') actions.push('DIVIDE cell');
    else if (code === 'GA') actions.push('react chemicals');
    else if (code === 'GT') registerOps.push('reset registers');
  }
  
  // Build meaningful description
  const parts = [];
  
  if (actions.includes('sense cell state')) {
    parts.push('Reads descriptor');
  }
  
  if (registerOps.length > 3) {
    parts.push('computes value');
  }
  
  if (actions.includes('loop/branch')) {
    parts.push('conditional logic');
  }
  
  if (actions.includes('DIVIDE cell')) {
    parts.push('→ TRIGGERS DIVISION');
  }
  
  if (actions.includes('react chemicals')) {
    parts.push('→ modifies chemistry');
  }
  
  if (parts.length === 0) {
    return 'Internal register manipulation only (no effect)';
  }
  
  return parts.join(', ') + '.';
};
</script>

<style scoped>
/* Minimal additional styling - most handled by Tailwind */
</style>
