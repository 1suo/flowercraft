<template>
  <div class="ed-card p-2.5 flex items-center gap-3">
    <!-- 2D Molecular Graph -->
    <div
      class="relative h-14 w-18 shrink-0 rounded-xl flex items-center justify-center"
      style="width: 4.5rem; background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
    >
      <svg viewBox="-26 -22 52 44" class="h-full w-full">
        <g v-for="(bond, bIdx) in layout.bonds" :key="bIdx">
          <line
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="rgba(128, 104, 72, 0.68)"
            :stroke-width="bond.order >= 2 ? 2.4 : 1.35"
          />
          <line
            v-if="bond.order >= 2"
            :x1="bond.x1"
            :y1="bond.y1"
            :x2="bond.x2"
            :y2="bond.y2"
            stroke="var(--ed-card-muted)"
            stroke-width="0.8"
          />
        </g>

        <g v-for="atom in layout.atoms" :key="atom.id">
          <circle
            :cx="atom.x"
            :cy="atom.y"
            :r="atom.r"
            :fill="atom.color"
            stroke="rgba(36, 28, 20, 0.25)"
            stroke-width="0.45"
          />
          <text
            :x="atom.x"
            :y="atom.y + 1.3"
            text-anchor="middle"
            font-size="3.9"
            font-weight="800"
            fill="#1f1810"
          >
            {{ atom.symbol }}
          </text>
        </g>
      </svg>
    </div>

    <!-- Formula, Amount & Optical Pigment -->
    <div class="min-w-0 flex-1">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span
            class="inline-block h-3 w-3 rounded-full border border-black/15 shrink-0"
            :style="{ backgroundColor: rgbCss }"
          />
          <span class="truncate text-xs font-extrabold font-mono-num">{{ chemical.formula }}</span>
        </div>
        <span
          class="rounded-full px-2 py-0.5 text-[10.5px] font-bold font-mono-num shrink-0"
          style="background: var(--ed-card-muted); color: var(--ed-lapis)"
        >
          × {{ amount.toFixed(2) }}
        </span>
      </div>

      <div class="mt-1 flex items-center justify-between text-[11px]" style="color: var(--ed-text-muted)">
        <span>{{ chemical.atomCount }} sites{{ chemical.ringCount ? ` · ${chemical.ringCount} ring${chemical.ringCount > 1 ? 's' : ''}` : '' }}</span>
        <span>{{ chemical.freeValence ? `${chemical.freeValence} open` : 'Saturated' }}</span>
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

const rgbCss = computed(() => {
  const [r, g, b] = props.chemical.optics.rgb;
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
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

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pos) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const scale = Math.min(1.18, 34 / Math.max(12, maxX - minX), 28 / Math.max(12, maxY - minY));

  const atoms = nodes.map((node, idx) => {
    const info = elementInfo(node.type);
    return {
      id: idx,
      symbol: info.symbol,
      x: (pos[idx].x - cx) * scale,
      y: (pos[idx].y - cy) * scale,
      r: info.symbol === 'H' ? 2.8 : 4.0,
      color: `hsl(${Math.round(info.en * 78 + 18)} 46% 66%)`,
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
