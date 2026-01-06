<template>
  <div class="genotype-viewer">
    <div class="header">
      <h3 class="text-lg font-bold">Genotype Structure</h3>
      <div class="text-sm text-gray-400">{{ genes.length }} genes, {{ totalOpcodes }} opcodes</div>
    </div>
    
    <div class="genes-list">
      <div 
        v-for="(gene, index) in genes" 
        :key="index"
        class="gene-card"
        :class="{ 'active': selectedGene === index }"
        @click="selectGene(index)"
      >
        <div class="gene-header">
          <span class="gene-number">Gene {{ index }}</span>
          <span class="gene-length">{{ Math.floor(gene.sequence.length / 2) }} ops</span>
        </div>
        
        <div v-if="selectedGene === index" class="gene-details">
          <div class="opcodes-grid">
            <div 
              v-for="(opcode, opIndex) in parseOpcodes(gene.sequence)" 
              :key="opIndex"
              class="opcode-item"
              :class="opcodeClass(opcode.code)"
              :title="opcodeDescription(opcode.code)"
            >
              <span class="opcode-text">{{ opcode.code }}</span>
              <span class="opcode-desc">{{ opcodeShortDesc(opcode.code) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    
    <div v-if="selectedGene !== null" class="gene-analysis">
      <h4 class="text-md font-semibold mb-2">Gene {{ selectedGene }} Analysis</h4>
      <div class="analysis-grid">
        <div class="analysis-item">
          <span class="label">Setup ops:</span>
          <span class="value">{{ countByType(selectedGene, 'setup') }}</span>
        </div>
        <div class="analysis-item">
          <span class="label">Adjust ops:</span>
          <span class="value">{{ countByType(selectedGene, 'adjust') }}</span>
        </div>
        <div class="analysis-item">
          <span class="label">Control ops:</span>
          <span class="value">{{ countByType(selectedGene, 'control') }}</span>
        </div>
        <div class="analysis-item">
          <span class="label">Action ops:</span>
          <span class="value">{{ countByType(selectedGene, 'action') }}</span>
        </div>
      </div>
      
      <div class="sequence-view">
        <h5 class="text-sm font-semibold mt-3 mb-1">Raw Sequence:</h5>
        <code class="sequence-code">{{ genes[selectedGene].sequence }}</code>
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

const opcodeClass = (code) => {
  return `opcode-${opcodeType(code)}`;
};

const opcodeShortDesc = (code) => {
  const descriptions = {
    'AA': 'X→R',
    'AT': 'R→X',
    'AG': 'R+X',
    'AC': 'R-X',
    'TT': 'R<X?',
    'TG': 'X++',
    'TC': 'R++',
    'TA': 'R--',
    'CC': 'JMP+',
    'CA': 'JMPF',
    'CT': 'JMP-',
    'CG': 'GOTO',
    'GT': 'ZERO',
    'GC': 'SENSE',
    'GG': 'GRAPH',
    'GA': 'CHEM'
  };
  return descriptions[code] || '?';
};

const opcodeDescription = (code) => {
  const descriptions = {
    'AA': 'Move X to R (scaled to 0-1)',
    'AT': 'Move R to X (cast to int)',
    'AG': 'Add X to R (clamped)',
    'AC': 'Subtract X from R (clamped)',
    'TT': 'Compare R to X, set flag F',
    'TG': 'Increment X',
    'TC': 'Increment R',
    'TA': 'Decrement R',
    'CC': 'Jump forward by X opcodes',
    'CA': 'Conditional jump forward if F',
    'CT': 'Jump backward by X opcodes',
    'CG': 'Set P to X (direct jump)',
    'GT': 'Zero R and X',
    'GC': 'Read Descriptor Byte by index X%8 into R',
    'GG': 'Modify hypergraph structure',
    'GA': 'Chemistry action (X%4: bond/break/synth/react, X>=4: seed)'
  };
  return descriptions[code] || 'Unknown opcode';
};

const countByType = (geneIndex, type) => {
  const gene = genes.value[geneIndex];
  const opcodes = parseOpcodes(gene.sequence);
  return opcodes.filter(op => opcodeType(op.code) === type).length;
};

const selectGene = (index) => {
  selectedGene.value = selectedGene.value === index ? null : index;
};
</script>

<style scoped>
.genotype-viewer {
  padding: 1rem;
  background: #1a1a1a;
  border-radius: 8px;
  max-height: 80vh;
  overflow-y: auto;
}

.header {
  margin-bottom: 1rem;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid #333;
}

.genes-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.gene-card {
  background: #222;
  border: 1px solid #333;
  border-radius: 4px;
  padding: 0.75rem;
  cursor: pointer;
  transition: all 0.2s;
}

.gene-card:hover {
  border-color: #555;
  background: #252525;
}

.gene-card.active {
  border-color: #00aaff;
  background: #1a2530;
}

.gene-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.gene-number {
  font-weight: 600;
  color: #00aaff;
}

.gene-length {
  font-size: 0.875rem;
  color: #888;
}

.gene-details {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid #333;
}

.opcodes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
  gap: 0.5rem;
}

.opcode-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.5rem;
  border-radius: 4px;
  font-size: 0.75rem;
  border: 1px solid;
}

.opcode-setup {
  background: #1a2a1a;
  border-color: #4a8;
  color: #8fb;
}

.opcode-adjust {
  background: #2a2a1a;
  border-color: #a84;
  color: #fc8;
}

.opcode-control {
  background: #2a1a2a;
  border-color: #a48;
  color: #f8c;
}

.opcode-action {
  background: #1a1a2a;
  border-color: #48a;
  color: #8cf;
}

.opcode-compare {
  background: #2a2a2a;
  border-color: #888;
  color: #ccc;
}

.opcode-text {
  font-weight: 700;
  font-family: monospace;
}

.opcode-desc {
  font-size: 0.625rem;
  opacity: 0.7;
  margin-top: 0.25rem;
}

.gene-analysis {
  margin-top: 1.5rem;
  padding: 1rem;
  background: #1a1a1a;
  border: 1px solid #333;
  border-radius: 4px;
}

.analysis-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.75rem;
}

.analysis-item {
  display: flex;
  justify-content: space-between;
  padding: 0.5rem;
  background: #222;
  border-radius: 4px;
}

.analysis-item .label {
  color: #888;
  font-size: 0.875rem;
}

.analysis-item .value {
  color: #00aaff;
  font-weight: 600;
}

.sequence-view {
  margin-top: 1rem;
}

.sequence-code {
  display: block;
  padding: 0.75rem;
  background: #111;
  border: 1px solid #333;
  border-radius: 4px;
  font-family: monospace;
  font-size: 0.75rem;
  color: #8cf;
  word-break: break-all;
  max-height: 150px;
  overflow-y: auto;
}
</style>
