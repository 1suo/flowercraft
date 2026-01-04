<template>
  <div class="periodic-table-container">
    <h3 class="text-lg font-bold text-gray-200 mb-2">Artificial Periodic Table</h3>
    <div class="table-grid" :style="{ 'grid-template-columns': `repeat(${valenceColumnCount}, minmax(100px, 1fr))` }">
      <div v-for="(col, valence) in grid" :key="valence" class="main-col">
        <div v-for="(cell, radiusRow) in col" :key="radiusRow" class="main-cell">
          <div class="sub-grid">
            <div
              v-for="element in cell"
              :key="element.type"
              class="element"
              :style="{ backgroundColor: element.color, '--hover-color': element.hoverColor }"
              :title="`Type: ${element.type}\nSymbol: ${element.symbol}\nValence: ${element.valence}\nEN: ${element.en.toFixed(2)}\nRadius: ${element.radius}`"
            >
              <span class="type-id" :style="{ color: element.textColor }">{{ element.type }}</span>
              <span class="symbol" :style="{ color: element.textColor }">{{ element.symbol }}</span>
              <span class="en-value" :style="{ color: element.textColor }">{{ element.en.toFixed(2) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="legend">
      <div class="legend-item"><span class="font-bold">Columns:</span> Valence ({{ valenceRange.min }}-{{ valenceRange.max }})</div>
      <div class="legend-item"><span class="font-bold">Rows:</span> Atomic Radius</div>
      <div class="legend-item"><span class="font-bold">Color:</span> R=EN, G=Valence, B=Radius</div>
    </div>
  </div>
</template>

<script>
import { Chemical, ACTIVE_SCHEME } from '../../flower/chemical.js';

export default {
  name: 'PeriodicTable',
  data() {
    const vScheme = ACTIVE_SCHEME.valence;
    const valenceMin = vScheme.offset || 1;
    const valenceMax = valenceMin + Math.pow(2, vScheme.bits) - 1;

    return {
      grid: [], // A 2D array [valence][radiusRow]
      valenceColumnCount: valenceMax - valenceMin + 1,
      valenceRange: { min: valenceMin, max: valenceMax },
    };
  },
  created() {
    this.generateElementGrid();
  },
  methods: {
    generateElementGrid() {
      const vScheme = ACTIVE_SCHEME.valence;
      const eScheme = ACTIVE_SCHEME.en;
      const rScheme = ACTIVE_SCHEME.radius;

      const valenceMin = this.valenceRange.min;
      const valenceMax = this.valenceRange.max;
      
      const maxEN = eScheme.mask / eScheme.multiplier;
      const maxRad = (rScheme.mask * rScheme.multiplier) + rScheme.offset;

      const grid = Array.from({ length: valenceMax - valenceMin + 1 }, () => Array.from({ length: 4 }, () => []));
      
      // Radius rows mapping (dynamically built from bit possibilities)
      const radiusToRow = {};
      for (let i = 0; i <= rScheme.mask; i++) {
        const rad = (i * rScheme.multiplier) + rScheme.offset;
        radiusToRow[rad] = i;
      }

      for (let i = 0; i <= 255; i++) {
        const type = i & 0xff;
        const valence = Chemical.extractValence(type);
        const en = Chemical.extractEN(type);
        const radius = Chemical.extractRadius(type);

        const high = (type >> 4) & 0x0f;
        const low = type & 0x0f;
        const symbol = String.fromCharCode(65 + high) + String.fromCharCode(97 + low);

        const rNorm = en / maxEN;
        const gNorm = (valence - vScheme.offset) / vScheme.mask;
        const bNorm = (radius - rScheme.offset) / (maxRad - rScheme.offset);

        const r = Math.max(0, Math.min(255, Math.round(rNorm * 255)));
        const g = Math.max(0, Math.min(255, Math.round(gNorm * 255)));
        const b = Math.max(0, Math.min(255, Math.round(bNorm * 255)));

        const color = `rgb(${r}, ${g}, ${b})`;
        const hoverColor = `rgb(${Math.round(r * 0.8)}, ${Math.round(g * 0.8)}, ${Math.round(b * 0.8)})`;
        
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const textColor = luminance > 0.5 ? '#000000' : '#FFFFFF';

        const radiusRow = radiusToRow[radius];
        const valenceCol = valence - valenceMin;

        if (grid[valenceCol] && grid[valenceCol][radiusRow]) {
          grid[valenceCol][radiusRow].push({
            type,
            valence,
            en,
            radius,
            symbol,
            color,
            hoverColor,
            textColor,
          });
        }
      }
      this.grid = grid;
    },
  },
};
</script>

<style scoped>
.periodic-table-container {
  background-color: #1a202c;
  padding: 0.5rem;
  border-radius: 0.5rem;
  color: #e2e8f0;
  overflow-x: auto;
}

.table-grid {
  display: grid;
  gap: 4px;
}

.main-cell {
  border: 1px solid #2d3748;
  border-radius: 3px;
  min-height: 40px; /* Reduced from 100px to allow tighter grid */
  padding: 2px;
  background: rgba(255, 255, 255, 0.03); /* Subtle highlight to ensure visibility */
}

.sub-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  justify-content: center;
  align-items: center;
  height: 100%;
}

.element {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 42px; /* Consistent width */
  height: 42px; /* Consistent height */
  transition: transform 0.1s ease-in-out, box-shadow 0.1s;
  overflow: hidden;
  border-radius: 3px;
  cursor: default;
}

.element:hover {
  transform: scale(1.15);
  z-index: 10;
  box-shadow: 0 0 8px rgba(255, 255, 255, 0.7);
}

.symbol {
  font-size: 0.9rem;
  font-weight: bold;
  line-height: 1;
}

.type-id {
  position: absolute;
  top: 2px;
  left: 3px;
  font-size: 0.6rem;
  opacity: 0.8;
}

.en-value {
  font-size: 0.65rem;
  line-height: 1;
  margin-top: 2px;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem 1rem;
  font-size: 0.7rem;
  color: #a0aec0;
  margin-top: 0.75rem;
  text-align: center;
}
</style>
