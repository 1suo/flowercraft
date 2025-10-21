<template>
  <div class="p-2 text-gray-300">
    <PeriodicTable class="mb-6" />

    <div class="space-y-6">
      <div>
        <h3 class="text-2xl font-bold mb-2 text-green-400">Molecular Analysis</h3>
        
        <div class="space-y-4">
          <div>
            <h4 class="text-xl font-semibold text-yellow-400">Simple Saturated Molecules (The "Alkanes")</h4>
            <p class="text-gray-400"><strong>Examples:</strong> <code class="bg-gray-700 p-1 rounded">Ma-Ma</code>, <code class="bg-gray-700 p-1 rounded">Kl-Kk-Kl</code></p>
            <p>These molecules are the most common at low temperatures (250K). They are simple addition products, forming stable, saturated chains. Atoms with a valence of 1 (like <code class="bg-gray-700 p-1 rounded">{{ examples.alkaneTerminator }}</code>) act as chain terminators, defining the molecule's ends.</p>
          </div>

          <div>
            <h4 class="text-xl font-semibold text-yellow-400">Complex Cyclic Molecules (The "Aromatics")</h4>
            <p class="text-gray-400"><strong>Examples:</strong> <code class="bg-gray-700 p-1 rounded">Lo(Loa)LlLl</code></p>
            <p>Appearing at 300K, these ring structures require higher energy to form. They are built from "network former" atoms (valence ≥ 3, like <code class="bg-gray-700 p-1 rounded">{{ examples.networkFormer1 }}</code> and <code class="bg-gray-700 p-1 rounded">{{ examples.networkFormer2 }}</code>) and are very stable once formed, representing a distinct class of substances analogous to cycloalkanes and aromatics.</p>
          </div>

          <div>
            <h4 class="text-xl font-semibold text-yellow-400">Small, High-Energy Fragments (The "Radicals")</h4>
            <p class="text-gray-400"><strong>Examples:</strong> Isolated atoms like <code class="bg-gray-700 p-1 rounded">{{ examples.highEnergyRadical1 }}</code>, <code class="bg-gray-700 p-1 rounded">{{ examples.highEnergyRadical2 }}</code></p>
            <p>These dominate at high temperatures (400K). The intense thermal energy causes most bonds to break, favoring a chaotic soup of single atoms and highly stable dimers that can withstand the heat.</p>
          </div>
        </div>
      </div>

      <div>
        <h3 class="text-2xl font-bold mb-2 text-green-400">Emergent Atomic Classes</h3>
        <p class="text-gray-400 mb-4">The color of each element in the table is determined by its core properties: the <span class="text-red-400 font-bold">Red</span> channel corresponds to its Electronegativity, <span class="text-green-400 font-bold">Green</span> to its Valence, and <span class="text-blue-400 font-bold">Blue</span> to its Atomic Radius. This creates a visual map of chemical behavior.</p>
        <div class="space-y-4">
          <p><strong class="text-blue-400">"Inert Gases" (e.g., {{ examples.inertGas1 }}, {{ examples.inertGas2 }}):</strong> Valence 0. Chemically inert, they do not form bonds. Their color is typically muted green/blue.</p>
          <p><strong class="text-blue-400">"Halogens" (e.g., {{ examples.halogen1 }}, {{ examples.halogen2 }}):</strong> Valence 1. Highly reactive, they act as chain terminators. Their color has a noticeable green component.</p>
          <p><strong class="text-blue-400">"Alkaline Metals" (e.g., {{ examples.alkalineMetal1 }}, {{ examples.alkalineMetal2 }}):</strong> Low electronegativity. Act as electron donors in polar bonds. They appear less red and more blue/green.</p>
          <p><strong class="text-blue-400">"Chalcogens" (e.g., {{ examples.chalcogen1 }}, {{ examples.chalcogen2 }}):</strong> Valence 2. Excellent for forming chains and bridges. They have a stronger green component.</p>
          <p><strong class="text-blue-400">"Network Formers" (e.g., {{ examples.networkFormer3 }}, {{ examples.networkFormer4 }}):</strong> Valence ≥ 3. The backbone of complex molecules. They are brightly colored with high green and red values, indicating high valence and electronegativity.</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import PeriodicTable from '../lab/PeriodicTable.vue';
import { Chemical } from '../../flower/chemical.js';

const examples = ref({
  alkaneTerminator: 'Xx',
  networkFormer1: 'Xx',
  networkFormer2: 'Xx',
  networkFormer3: 'Xx',
  networkFormer4: 'Xx',
  highEnergyRadical1: 'Xx',
  highEnergyRadical2: 'Xx',
  inertGas1: 'Xx',
  inertGas2: 'Xx',
  halogen1: 'Xx',
  halogen2: 'Xx',
  alkalineMetal1: 'Xx',
  alkalineMetal2: 'Xx',
  chalcogen1: 'Xx',
  chalcogen2: 'Xx',
});

const getSymbol = (type) => {
  if (type === null || type === undefined) return "Xx";
  const high = Math.floor(type / 16) % 26;
  const low = type % 26;
  return String.fromCharCode(65 + high) + String.fromCharCode(97 + low);
};

const findExamples = () => {
  const found = {
    alkaneTerminator: [],
    networkFormer: [],
    highEnergyRadical: [],
    inertGas: [],
    halogen: [],
    alkalineMetal: [],
    chalcogen: []
  };

  for (let type = 0; type < 256; type++) {
    const valence = Chemical.extractValence(type);
    const en = Chemical.extractEN(type);
    const radius = Chemical.extractRadius(type);

    if (valence === 1) found.halogen.push(type);
    if (valence === 3) found.networkFormer.push(type);
    if (en > 3.5 && radius > 2.0) found.highEnergyRadical.push(type);
    if (valence === 0) found.inertGas.push(type);
    if (en < 1.5) found.alkalineMetal.push(type);
    if (valence === 2) found.chalcogen.push(type);
  }

  // Populate examples, picking different ones to show variety
  examples.value.alkaneTerminator = getSymbol(found.halogen[5] || 0);
  examples.value.networkFormer1 = getSymbol(found.networkFormer[0] || 0);
  examples.value.networkFormer2 = getSymbol(found.networkFormer[1] || 0);
  examples.value.networkFormer3 = getSymbol(found.networkFormer[2] || 0);
  examples.value.networkFormer4 = getSymbol(found.networkFormer[3] || 0);
  examples.value.highEnergyRadical1 = getSymbol(found.highEnergyRadical[0] || 0);
  examples.value.highEnergyRadical2 = getSymbol(found.highEnergyRadical[1] || 0);
  examples.value.inertGas1 = getSymbol(found.inertGas[0] || 0);
  examples.value.inertGas2 = getSymbol(found.inertGas[1] || 0);
  examples.value.halogen1 = getSymbol(found.halogen[0] || 0);
  examples.value.halogen2 = getSymbol(found.halogen[1] || 0);
  examples.value.alkalineMetal1 = getSymbol(found.alkalineMetal[0] || 0);
  examples.value.alkalineMetal2 = getSymbol(found.alkalineMetal[1] || 0);
  examples.value.chalcogen1 = getSymbol(found.chalcogen[0] || 0);
  examples.value.chalcogen2 = getSymbol(found.chalcogen[1] || 0);
};

findExamples();
</script>
