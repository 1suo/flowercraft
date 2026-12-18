<template>
  <div class="babylon-card p-3 flex items-center gap-3">
    <!-- 2D SVG Molecular Graph -->
    <div class="relative h-16 w-20 shrink-0 rounded bg-[#151017] border border-amber-500/20 flex items-center justify-center">
      <svg viewBox="-26 -22 52 44" class="h-full w-full">
        <g v-for="(bond, bIdx) in layout.bonds" :key="bIdx">
          <line
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="rgba(235, 205, 155, 0.55)"
            :stroke-width="bond.order >= 2 ? 2.2 : 1.3"
          />
          <line
            v-if="bond.order >= 2"
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="#151017"
            stroke-width="0.7"
          />
        </g>

        <g v-for="atom in layout.atoms" :key="atom.id">
          <circle :cx="atom.x" :cy="atom.y" :r="atom.r" :fill="atom.color" />
          <text
            :x="atom.x"
            :y="atom.y + 1.35"
            text-anchor="middle"
            font-size="4.2"
            font-weight="700"
            fill="#120c08"
          >
            {{ atom.symbol }}
          </text>
        </g>
      </svg>
    </div>

    <!-- Plain-English Molecule Role & Botanical Pigment -->
    <div class="min-w-0 flex-1">
      <div class="flex items-center justify-between gap-2">
        <span class="truncate text-xs font-bold text-[#f7eedc]">{{ chemical.name }}</span>
        <span class="text-xs font-semibold text-amber-300 font-mono-num">{{ amount.toFixed(2) }}</span>
      </div>
      <div class="mt-0.5 flex items-center justify-between text-[11px] text-[#b9a789]">
        <span class="font-mono-num">{{ chemical.formula }}</span>
        <span>{{ roleLabel }}</span>
      </div>
      <div class="mt-2 flex items-center gap-2">
        <span class="text-[10px] text-[#9c8b70]">Pigment</span>
        <div class="h-2 flex-1 rounded-full bg-[#140f15] overflow-hidden">
          <div
            class="h-full rounded-full"
            :style="{
              width: `${Math.max(22, Math.round(chemical.optics.chromophore * 100))}%`,
              backgroundColor: rgbCss,
            }"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { elementInfo } from '../../flower/chemical.js';

const props = defineProps({
  chemical: { type: Object, required: true },
  amount: { type: Number, default: 1.0 },
});

const ATOM_COLORS = {
  H: '#e2d9c8',
  C: '#9c8b75',
  N: '#5b97e8',
  O: '#e86a7c',
  P: '#f2b949',
  S: '#ebd45e',
  Mg: '#48c78e',
  Fe: '#d97736',
  Cu: '#3fb5c9',
  Si: '#c99b68',
};

const rgbCss = computed(() => {
  const [r, g, b] = props.chemical.optics.rgb;
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
});

const roleLabel = computed(() => {
  const tr = props.chemical.traits;
  if (props.chemical.formula === 'H2O') return 'Hydration & Turgor';
  if (tr.photosynthetic >= 0.45) return 'Sunlight Capture';
  if (tr.luminescence >= 0.25) return 'Twilight Glow';
  if (tr.chromophore >= 0.35) return 'Blossom Pigment';
  if (tr.rigidity >= 0.45) return 'Woody Stem Strength';
  return 'Growth Nutrient';
});

const layout = computed(() => {
  const nodes = props.chemical.nodes || [];
  const edges = props.chemical.edges || [];
  const n = nodes.length;
  if (!n) return { atoms: [], bonds: [] };

  const pos = nodes.map((_, i) => {
    if (n === 1) return { x: 0, y: 0 };
    const a = (i / n) * Math.PI * 2;
    const rad = Math.min(18, 7 + n * 1.15);
    return { x: Math.cos(a) * rad, y: Math.sin(a) * rad };
  });

  for (let step = 0; step < 16; step++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[j].x - pos[i].x;
        const dy = pos[j].y - pos[i].y;
        const d = Math.hypot(dx, dy) || 0.1;
        if (d < 11) {
          const push = ((11 - d) / d) * 0.25;
          pos[i].x -= dx * push;
          pos[i].y -= dy * push;
          pos[j].x += dx * push;
          pos[j].y += dy * push;
        }
      }
    }
    for (const e of edges) {
      const a = pos[e.a];
      const b = pos[e.b];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.1;
      const pull = ((d - 10) / d) * 0.28;
      a.x += dx * pull;
      a.y += dy * pull;
      b.x -= dx * pull;
      b.y -= dy * pull;
    }
  }

  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const p of pos) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const scale = Math.min(1.2, 34 / Math.max(12, maxX - minX), 28 / Math.max(12, maxY - minY));

  const atoms = nodes.map((node, idx) => {
    const info = elementInfo(node.type);
    return {
      id: idx,
      symbol: info.symbol,
      x: (pos[idx].x - cx) * scale,
      y: (pos[idx].y - cy) * scale,
      r: info.symbol === 'H' ? 2.5 : info.metal ? 4.3 : 3.6,
      color: ATOM_COLORS[info.symbol] || '#cbb89d',
    };
  });

  const bonds = edges.map((e) => ({
    x1: atoms[e.a]?.x || 0,
    y1: atoms[e.a]?.y || 0,
    x2: atoms[e.b]?.x || 0,
    y2: atoms[e.b]?.y || 0,
    order: e.order || 1,
  }));

  return { atoms, bonds };
});
</script>
