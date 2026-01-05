<template>
  <div class="debug-tab">
    <div class="debug-header">
      <h1>Debug & Testing</h1>
      <p>WebGPU Chemistry Performance</p>
    </div>
    
    <div class="debug-content">
      <!-- Controls -->
      <div class="controls">
        <button @click="testCPU" :disabled="isRunning" class="btn btn-primary">
          Test CPU (1000 cells)
        </button>
        <button @click="testGPU" :disabled="isRunning || !gpuAvailable" class="btn btn-gpu">
          Test GPU (1000 cells)
        </button>
      </div>
      
      <!-- Status -->
      <div v-if="!gpuAvailable" class="warning">
        ⚠️ WebGPU not available in this browser
      </div>
      
      <div v-if="isRunning" class="status">
        {{ statusText }}
      </div>
      
      <!-- Results -->
      <div v-if="results.length > 0" class="results">
        <h2>Results</h2>
        <div v-for="(result, i) in results" :key="i" class="result-item">
          <div class="result-header">
            <strong>{{ result.mode }}</strong>
            <span>{{ result.cells }} cells ({{ result.reactiveCells }} reactive)</span>
          </div>
          <div class="result-stats">
            Avg chemicals: {{ result.avgChemicals }}
          </div>
          <div class="result-time">
            Total: {{ result.totalTime }}ms | 
            Avg: {{ result.avgTime }}ms per grow()
          </div>
          <div v-if="result.speedup" class="result-speedup">
            🚀 {{ result.speedup }}x faster than CPU
          </div>
        </div>
      </div>
      
      <!-- Log -->
      <div class="log-container">
        <h3>Log</h3>
        <pre class="log">{{ log }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { Flower } from '../flower/flower.js'
import { Genotype } from '../flower/genotype.js'

const isRunning = ref(false)
const statusText = ref('')
const log = ref('')
const gpuAvailable = ref(false)
const gpuDevice = ref(null)
const results = ref([])

onMounted(async () => {
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter()
      if (adapter) {
        gpuDevice.value = await adapter.requestDevice()
        gpuAvailable.value = true
        addLog('✅ WebGPU initialized')
      }
    } catch (e) {
      addLog('❌ WebGPU init failed: ' + e.message)
    }
  } else {
    addLog('❌ WebGPU not supported')
  }
})

function addLog(msg: string) {
  const timestamp = new Date().toLocaleTimeString()
  log.value += `[${timestamp}] ${msg}\n`
}

async function createFlowerWithCells(targetCells: number, useGPU: boolean = false) {
  const genotype = new Genotype()
  genotype.generateRandomGenes()
  
  const device = useGPU ? gpuDevice.value : null
  const flower = new Flower(genotype, device)
  
  // Grow to target cells
  let iterations = 0
  while (flower.cells.length < targetCells && iterations < 20) {
    await flower.grow()
    iterations++
    if (iterations % 2 === 0) {
      addLog(`Growing... ${flower.cells.length} cells`)
    }
  }
  
  return flower
}

async function testCPU() {
  isRunning.value = true
  statusText.value = 'Creating flower...'
  log.value = ''
  
  try {
    addLog('🧪 Starting CPU test')
    addLog('Creating flower with ~1000 cells...')
    
    const flower = await createFlowerWithCells(1000, false)
    addLog(`✅ Created flower with ${flower.cells.length} cells`)
    
    // Snapshot state for comparison
    const initialCells = flower.cells.length
    const reactiveCells = flower.cells.filter(c => c.getDescriptorByte(2) > 0.1 * 255).length
    const avgChemicals = flower.cells.reduce((sum, c) => sum + c.chemicalContext.size, 0) / flower.cells.length
    
    addLog(`  Reactive cells: ${reactiveCells}/${initialCells}`)
    addLog(`  Avg chemicals per cell: ${avgChemicals.toFixed(1)}`)
    
    statusText.value = 'Running 5 grow() iterations...'
    addLog('Running 5 grow() iterations (CPU)...')
    
    const start = performance.now()
    for (let i = 0; i < 5; i++) {
      await flower.grow()
      addLog(`  Iteration ${i + 1}/5 complete - ${flower.cells.length} cells`)
    }
    const time = performance.now() - start
    
    const result = {
      mode: 'CPU',
      cells: initialCells,
      reactiveCells,
      avgChemicals: avgChemicals.toFixed(1),
      totalTime: Math.round(time),
      avgTime: Math.round(time / 5),
    }
    
    results.value.push(result)
    
    addLog(`✅ CPU Test complete`)
    addLog(`   Total: ${result.totalTime}ms`)
    addLog(`   Average: ${result.avgTime}ms per grow()`)
    
  } catch (e) {
    addLog(`❌ Error: ${e.message}`)
  } finally {
    isRunning.value = false
    statusText.value = ''
  }
}

async function testGPU() {
  isRunning.value = true
  statusText.value = 'Creating flower...'
  
  try {
    addLog('🚀 Starting GPU test')
    
    // Use same genotype/seed as CPU test for fair comparison
    const cpuResult = results.value.find(r => r.mode === 'CPU')
    if (!cpuResult) {
      addLog('⚠️ Run CPU test first for fair comparison')
    }
    
    addLog('Creating flower with ~1000 cells...')
    
    const flower = await createFlowerWithCells(1000, true)
    addLog(`✅ Created flower with ${flower.cells.length} cells (GPU enabled)`)
    
    // Snapshot state for comparison
    const initialCells = flower.cells.length
    const reactiveCells = flower.cells.filter(c => c.getDescriptorByte(2) > 0.1 * 255).length
    const avgChemicals = flower.cells.reduce((sum, c) => sum + c.chemicalContext.size, 0) / flower.cells.length
    
    addLog(`  Reactive cells: ${reactiveCells}/${initialCells}`)
    addLog(`  Avg chemicals per cell: ${avgChemicals.toFixed(1)}`)
    
    statusText.value = 'Running 5 grow() iterations (GPU)...'
    addLog('Running 5 grow() iterations (GPU)...')
    
    const start = performance.now()
    for (let i = 0; i < 5; i++) {
      await flower.grow()
      addLog(`  Iteration ${i + 1}/5 complete - ${flower.cells.length} cells`)
    }
    const time = performance.now() - start
    
    const result = {
      mode: 'GPU',
      cells: initialCells,
      reactiveCells,
      avgChemicals: avgChemicals.toFixed(1),
      totalTime: Math.round(time),
      avgTime: Math.round(time / 5),
    }
    
    // Calculate speedup if CPU test exists
    if (cpuResult) {
      result.speedup = (cpuResult.avgTime / result.avgTime).toFixed(1)
    }
    
    results.value.push(result)
    
    addLog(`✅ GPU Test complete`)
    addLog(`   Total: ${result.totalTime}ms`)
    addLog(`   Average: ${result.avgTime}ms per grow()`)
    if (result.speedup) {
      addLog(`   🚀 ${result.speedup}x faster than CPU!`)
    }
    
  } catch (e) {
    addLog(`❌ Error: ${e.message}`)
    console.error(e)
  } finally {
    isRunning.value = false
    statusText.value = ''
  }
}
</script>

<style scoped>
.debug-tab {
  @apply h-full w-full flex flex-col bg-void overflow-hidden;
}

.debug-header {
  @apply px-6 py-4 border-b border-membrane bg-substrate;
}

.debug-header h1 {
  @apply text-xl font-bold text-primary-500 font-mono;
}

.debug-header p {
  @apply text-sm text-dark-400 mt-1;
}

.debug-content {
  @apply flex-1 overflow-y-auto px-6 py-4 space-y-4;
}

.controls {
  @apply flex gap-3;
}

.btn {
  @apply px-4 py-2 rounded font-mono text-sm font-bold transition-all;
}

.btn-primary {
  @apply bg-primary-500 text-substrate hover:bg-primary-400 disabled:opacity-50 disabled:cursor-not-allowed;
}

.btn-gpu {
  @apply bg-purple-500 text-substrate hover:bg-purple-400 disabled:opacity-50 disabled:cursor-not-allowed;
}

.warning {
  @apply p-3 bg-amber-900/30 border border-amber-500/30 rounded text-amber-300 text-sm;
}

.status {
  @apply p-3 bg-primary-500/20 border border-primary-500/30 rounded text-primary-300 text-sm animate-pulse;
}

.results {
  @apply space-y-3;
}

.results h2 {
  @apply text-lg font-bold text-primary-400 font-mono;
}

.result-item {
  @apply p-4 bg-substrate border border-membrane rounded space-y-2;
}

.result-header {
  @apply flex justify-between items-center;
}

.result-header strong {
  @apply text-primary-400 font-mono text-lg;
}

.result-header span {
  @apply text-dark-400 text-sm;
}

.result-stats {
  @apply text-dark-400 text-xs font-mono;
}

.result-time {
  @apply text-dark-300 text-sm font-mono;
}

.result-speedup {
  @apply text-purple-400 text-sm font-bold;
}

.log-container {
  @apply mt-6;
}

.log-container h3 {
  @apply text-sm font-bold text-dark-400 font-mono mb-2;
}

.log {
  @apply bg-black/50 border border-membrane rounded p-3 text-xs font-mono text-dark-300 max-h-64 overflow-y-auto;
  white-space: pre-wrap;
  word-wrap: break-word;
}
</style>
