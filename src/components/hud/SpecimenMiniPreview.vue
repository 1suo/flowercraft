<template>
  <div class="relative flex items-center justify-center overflow-hidden bg-[#071019] border border-cyan-400/20">
    <canvas
      ref="canvasRef"
      :width="pixelWidth"
      :height="pixelHeight"
      class="h-full w-full object-contain hg-pixel-canvas"
    />
    <div
      v-if="!flower"
      class="absolute inset-0 flex items-center justify-center text-[9px] uppercase tracking-widest text-slate-500"
    >
      Empty Basin
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  flower: { type: Object, default: null },
  revision: { type: Number, default: 0 },
  pixelWidth: { type: Number, default: 132 },
  pixelHeight: { type: Number, default: 84 },
  autoRotate: { type: Boolean, default: true },
});

const canvasRef = ref(null);
let rafId = 0;
let angle = 0.55;

function drawFrame() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = props.pixelWidth;
  const H = props.pixelHeight;
  ctx.clearRect(0, 0, W, H);

  // Subtle diegetic pixel telemetry grid lines
  ctx.fillStyle = 'rgba(75, 227, 255, 0.05)';
  for (let y = 12; y < H; y += 16) {
    ctx.fillRect(0, y, W, 1);
  }
  ctx.fillStyle = 'rgba(75, 227, 255, 0.14)';
  ctx.fillRect(10, H - 12, W - 20, 1);

  const flw = props.flower;
  if (!flw) return;

  const buffers = flw.toRenderBuffers();
  const pos = buffers.positions;
  const col = buffers.colors;
  const fCount = buffers.faceCount;
  if (!fCount) return;

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const pitchCos = 0.94;
  const pitchSin = 0.34;

  // Compute bounding box in rotated view space
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    const rx = x * cosA - z * sinA;
    const rz = x * sinA + z * cosA;
    const ry = y * pitchCos - rz * pitchSin;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }

  const spanX = Math.max(0.45, maxX - minX);
  const spanY = Math.max(0.45, maxY - minY);
  const scale = Math.min((W - 22) / spanX, (H - 18) / spanY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const tris = new Array(fCount);
  for (let f = 0; f < fCount; f++) {
    const b = f * 9;
    const pts = [0, 1, 2].map((k) => {
      const x = pos[b + k * 3];
      const y = pos[b + k * 3 + 1];
      const z = pos[b + k * 3 + 2];
      const rx = x * cosA - z * sinA;
      const rz = x * sinA + z * cosA;
      const ry = y * pitchCos - rz * pitchSin;
      const depth = rz * pitchCos + y * pitchSin;
      return {
        sx: Math.round(W * 0.5 + (rx - cx) * scale),
        sy: Math.round(H * 0.52 - (ry - cy) * scale),
        depth,
      };
    });

    // Face normal lighting in rotated view
    const ux = pts[1].sx - pts[0].sx;
    const uy = pts[1].sy - pts[0].sy;
    const vx = pts[2].sx - pts[0].sx;
    const vy = pts[2].sy - pts[0].sy;
    const facing = (ux * vy - uy * vx) >= 0 ? 1.05 : 0.78;

    const r = Math.min(255, Math.round(((col[b] + col[b + 3] + col[b + 6]) / 3) * 255 * facing));
    const g = Math.min(255, Math.round(((col[b + 1] + col[b + 4] + col[b + 7]) / 3) * 255 * facing));
    const bl = Math.min(255, Math.round(((col[b + 2] + col[b + 5] + col[b + 8]) / 3) * 255 * facing));

    tris[f] = {
      pts,
      z: (pts[0].depth + pts[1].depth + pts[2].depth) / 3,
      fill: `rgb(${r},${g},${bl})`,
    };
  }

  tris.sort((a, b) => a.z - b.z);

  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    ctx.fillStyle = t.fill;
    ctx.beginPath();
    ctx.moveTo(t.pts[0].sx, t.pts[0].sy);
    ctx.lineTo(t.pts[1].sx, t.pts[1].sy);
    ctx.lineTo(t.pts[2].sx, t.pts[2].sy);
    ctx.closePath();
    ctx.fill();
  }

  // Crisp glowing blossom pixels
  for (const anc of buffers.bloomAnchors) {
    const rx = anc.x * cosA - anc.z * sinA;
    const rz = anc.x * sinA + anc.z * cosA;
    const ry = anc.y * pitchCos - rz * pitchSin;
    const sx = Math.round(W * 0.5 + (rx - cx) * scale);
    const sy = Math.round(H * 0.52 - (ry - cy) * scale);
    const r = Math.min(255, Math.round(anc.r * 255 + 55));
    const g = Math.min(255, Math.round(anc.g * 255 + 45));
    const b = Math.min(255, Math.round(anc.b * 255 + 55));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(sx - 1, sy - 1, 3, 3);
  }
}

onMounted(() => {
  drawFrame();
  if (props.autoRotate) {
    let last = performance.now();
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (now - last >= 48) {
        angle += 0.035;
        last = now;
        drawFrame();
      }
    };
    rafId = requestAnimationFrame(tick);
  }
});

watch(
  () => [props.flower, props.revision],
  () => {
    if (!props.autoRotate) drawFrame();
  },
);

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
});
</script>
