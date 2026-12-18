<template>
  <div class="hg-subcard p-2 flex items-center gap-2.5">
    <!-- 2D SVG Molecular Graph -->
    <div class="relative h-14 w-16 shrink-0 bg-[#060d15] border border-cyan-400/15 flex items-center justify-center">
      <svg viewBox="-26 -22 52 44" class="h-full w-full">
        <!-- Covalent single/double bonds -->
        <g v-for="(bond, bIdx) in layout.bonds" :key="bIdx">
          <line
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="rgba(165, 224, 255, 0.55)"
            :stroke-width="bond.order >= 2 ? 2.2 : 1.2"
          />
          <line
            v-if="bond.order >= 2"
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="#060d15"
            stroke-width="0.7"
          />
        </g>

        <!-- Element atoms -->
        <g v-for="atom in layout.atoms" :key="atom.id">
          <circle :cx="atom.x" :cy="atom.y" :r="atom.r" :fill="atom.color" />
          <text
            :x="atom.x"
            :y="atom.y + 1.3"
            text-anchor="middle"
            font-size="4.2"
            font-weight="700"
            fill="#04080e"
          >
            {{ atom.symbol }}
          </text>
        </g>
      </svg>
    </div>

    <!-- Molecule Telemetry -->
    <div class="min-w-0 flex-1">
      <div class="flex items-center justify-between gap-1">
        <span class="truncate text-[10px] font-bold text-slate-100">{{ chemical.name }}</span>
        <span class="text-[9px] font-semibold text-cyan-300 tabular-nums">{{ amount.toFixed(2) }}M</span>
      </div>
      <div class="mt-0.5 flex items-center justify-between text-[9px] text-slate-400">
        <span>{{ chemical.formula }}</span>
        <span>CHR {{ Math.round(chemical.optics.chromophore * 100) }}%</span>
      </div>
      <!-- True Graph-Orbital RGB Swatch Bar -->
      <div class="mt-1.5 h-1.5 w-full bg-slate-900 overflow-hidden">
        <div
          class="h-full"
          :style="{
            width: `${Math.max(18, Math.round(chemical.optics.chromophore * 100))}%`,
            backgroundColor: rgbCss,
            boxShadow: `0 0 8px ${rgbCss}`,
          }"
        />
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
  H: '#cbd5e1',
  C: '#64748b',
  N: '#38bdf8',
  O: '#fb7185',
  P: '#facc15',
  S: '#fde047',
  Mg: '#2dff9e',
  Fe: '#f97316',
  Cu: '#4be3ff',
  Si: '#d6a36c',
};

const rgbCss = computed(() => {
  const [r, g, b] = props.chemical.optics.rgb;
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
});

const layout = computed(() => {
  const nodes = props.chemical.nodes || [];
  const edges = props.chemical.edges || [];
  const n = nodes.length;
  if (!n) return { atoms: [], bonds: [] };

  // Deterministic circular-spring 2D layout
  const pos = nodes.map((_, i) => {
    if (n === 1) return { x: 0, y: 0 };
    const a = (i / n) * Math.PI * 2;
    const rad = Math.min(18, 7 + n * 1.15);
    return { x: Math.cos(a) * rad, y: Math.sin(a) * rad };
  });

  // 16 spring relaxation steps for clean planar bond geometry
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

  // Center & fit in viewBox [-22..22, -18..18]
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
      r: info.symbol === 'H' ? 2.5 : info.metal ? 4.3 : 3.5,
      color: ATOM_COLORS[info.symbol] || '#94a3b8',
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
