<template>
  <div class="cell-viewer">
    <div class="section">
      <h4 class="section-title">Cell Info</h4>
      <div class="info-grid">
        <div class="info-item">
          <span class="label">ID:</span>
          <span class="value">{{ cell.id }}</span>
        </div>
        <div class="info-item">
          <span class="label">Generation:</span>
          <span class="value">{{ cell.generation }}</span>
        </div>
        <div class="info-item">
          <span class="label">Age:</span>
          <span class="value">{{ cell.metrics.age }} ticks</span>
        </div>
        <div class="info-item">
          <span class="label">Mass:</span>
          <span class="value">{{ cell.metrics.mass.toFixed(2) }}</span>
        </div>
      </div>
    </div>
    
    <div class="section">
      <h4 class="section-title">Descriptor (64-bit)</h4>
      <code class="descriptor-hex">{{ descriptorHex }}</code>
      <div class="descriptor-bytes">
        <div v-for="(byte, index) in descriptorBytes" :key="index" class="byte-item">
          <span class="byte-label">{{ byteLabels[index] }}</span>
          <div class="byte-bar" :style="{ width: (byte / 255 * 100) + '%' }"></div>
          <span class="byte-value">{{ byte }}</span>
        </div>
      </div>
    </div>
    
    <div class="section">
      <h4 class="section-title">Active Gene</h4>
      <div class="gene-info">
        <span class="gene-index">Gene {{ cell.activeGeneIndex }}</span>
        <div v-if="activeGene" class="opcodes">
          <span 
            v-for="(op, i) in activeGeneOpcodes" 
            :key="i"
            class="opcode"
            :title="op"
          >{{ op }}</span>
        </div>
      </div>
    </div>
    
    <div class="section">
      <h4 class="section-title">Chemistry ({{ cell.chemicalContext.size }} chemicals)</h4>
      <div class="chemicals-list">
        <div 
          v-for="[id, item] in Array.from(cell.chemicalContext.entries()).slice(0, 10)" 
          :key="id"
          class="chemical-item"
        >
          <span class="chem-notation">{{ item.chemical.generateRationalNotation(0) }}</span>
          <span class="chem-amount">{{ Math.floor(item.amount) }}</span>
        </div>
        <div v-if="cell.chemicalContext.size > 10" class="more-indicator">
          +{{ cell.chemicalContext.size - 10 }} more...
        </div>
      </div>
    </div>
    
    <div v-if="cell.history.length > 0" class="section">
      <h4 class="section-title">Growth History ({{ cell.history.length }} snapshots)</h4>
      <div class="history-list">
        <div 
          v-for="(snapshot, index) in cell.history.slice(-5).reverse()" 
          :key="index"
          class="history-item"
        >
          <span class="history-tick">Tick {{ snapshot.tick }}</span>
          <span class="history-chems">{{ snapshot.chemicalCount }} chemicals</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  cell: {
    type: Object,
    required: true
  }
});

const descriptorHex = computed(() => {
  return '0x' + props.cell.descriptor.toString(16).padStart(16, '0');
});

const descriptorBytes = computed(() => {
  const bytes = [];
  for (let i = 0; i < 8; i++) {
    bytes.push(Number((props.cell.descriptor >> BigInt(i * 8)) & 0xFFn));
  }
  return bytes;
});

const byteLabels = [
  'Stiffness',
  'Fluidity',
  'Reactivity',
  'Energy',
  'Signal',
  'Permeability',
  'Visual',
  'Mass'
];

const activeGene = computed(() => {
  const index = props.cell.activeGeneIndex % props.cell.genotype.genes.length;
  return props.cell.genotype.genes[index];
});

const activeGeneOpcodes = computed(() => {
  if (!activeGene.value) return [];
  const seq = activeGene.value.sequence;
  const opcodes = [];
  for (let i = 0; i < seq.length - 1; i += 2) {
    opcodes.push(seq.substr(i, 2));
  }
  return opcodes;
});
</script>

<style scoped>
.cell-viewer {
  padding: 1rem;
  max-height: 70vh;
  overflow-y: auto;
}

.section {
  margin-bottom: 1.5rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #333;
}

.section:last-child {
  border-bottom: none;
}

.section-title {
  font-size: 0.875rem;
  font-weight: 600;
  color: #00aaff;
  margin-bottom: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
}

.info-item {
  display: flex;
  justify-content: space-between;
  padding: 0.5rem;
  background: #222;
  border-radius: 4px;
}

.label {
  color: #888;
  font-size: 0.75rem;
}

.value {
  color: #fff;
  font-weight: 600;
  font-size: 0.875rem;
}

.descriptor-hex {
  display: block;
  padding: 0.5rem;
  background: #111;
  border: 1px solid #333;
  border-radius: 4px;
  font-family: monospace;
  font-size: 0.75rem;
  color: #8cf;
  margin-bottom: 0.75rem;
}

.descriptor-bytes {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.byte-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.byte-label {
  width: 100px;
  font-size: 0.75rem;
  color: #888;
}

.byte-bar {
  height: 12px;
  background: linear-gradient(90deg, #00aaff, #00ffaa);
  border-radius: 2px;
  transition: width 0.3s;
}

.byte-value {
  font-size: 0.75rem;
  color: #00aaff;
  font-weight: 600;
  min-width: 30px;
  text-align: right;
}

.gene-info {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.gene-index {
  font-weight: 600;
  color: #00aaff;
}

.opcodes {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.opcode {
  padding: 0.25rem 0.5rem;
  background: #1a2a3a;
  border: 1px solid #00aaff;
  border-radius: 3px;
  font-family: monospace;
  font-size: 0.625rem;
  color: #8cf;
}

.chemicals-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.chemical-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.5rem;
  background: #222;
  border-radius: 4px;
}

.chem-notation {
  font-family: monospace;
  font-size: 0.75rem;
  color: #8fb;
}

.chem-amount {
  font-weight: 600;
  color: #fc8;
  font-size: 0.875rem;
}

.more-indicator {
  text-align: center;
  color: #666;
  font-size: 0.75rem;
  padding: 0.5rem;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.history-item {
  display: flex;
  justify-content: space-between;
  padding: 0.5rem;
  background: #1a1a1a;
  border-left: 3px solid #00aaff;
  font-size: 0.75rem;
}

.history-tick {
  color: #00aaff;
  font-weight: 600;
}

.history-chems {
  color: #888;
}
</style>
