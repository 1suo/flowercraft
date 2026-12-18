<template>
  <div
    class="relative flex items-center justify-center overflow-hidden rounded-xl"
    style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
  >
    <canvas
      ref="canvasRef"
      :width="pixelWidth"
      :height="pixelHeight"
      class="h-full w-full object-contain"
    />
    <div
      v-if="!flower"
      class="absolute inset-0 flex items-center justify-center text-xs font-medium"
      style="color: var(--ed-text-muted)"
    >
      No specimen
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  flower: { type: Object, default: null },
  revision: { type: Number, default: 0 },
  pixelWidth: { type: Number, default: 220 },
  pixelHeight: { type: Number, default: 140 },
  autoRotate: { type: Boolean, default: true },
});

const canvasRef = ref(null);
let rafId = 0;
let angle = 0.55;
let cachedBuffers = null;
let cachedSig = '';

function getSettledBuffers(flw) {
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}`;
  if (cachedBuffers && cachedSig === sig) return cachedBuffers;
  cachedSig = sig;
  cachedBuffers = flw.toRenderBuffers(1.0);
  return cachedBuffers;
}

function drawFrame() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = props.pixelWidth;
  const H = props.pixelHeight;
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(182, 146, 98, 0.24)';
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H - 13, W * 0.26, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  const flw = props.flower;
  if (!flw) return;

  const buffers = getSettledBuffers(flw);
  const pos = buffers.positions;
  const col = buffers.colors;
  const fCount = buffers.faceCount;
  if (!fCount) return;

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const pitchCos = 0.93;
  const pitchSin = 0.36;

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

  const spanX = Math.max(0.46, maxX - minX);
  const spanY = Math.max(0.46, maxY - minY);
  const scale = Math.min((W - 26) / spanX, (H - 24) / spanY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const order = new Int32Array(fCount);
  const depths = new Float32Array(fCount);
  const projX = new Float32Array(fCount * 3);
  const projY = new Float32Array(fCount * 3);
  const facings = new Float32Array(fCount);

  for (let f = 0; f < fCount; f++) {
    order[f] = f;
    const b = f * 9;
    const pBase = f * 3;
    let dSum = 0;
    for (let k = 0; k < 3; k++) {
      const x = pos[b + k * 3];
      const y = pos[b + k * 3 + 1];
      const z = pos[b + k * 3 + 2];
      const rx = x * cosA - z * sinA;
      const rz = x * sinA + z * cosA;
      const ry = y * pitchCos - rz * pitchSin;
      dSum += rz * pitchCos + y * pitchSin;
      projX[pBase + k] = W * 0.5 + (rx - cx) * scale;
      projY[pBase + k] = H * 0.52 - (ry - cy) * scale;
    }
    depths[f] = dSum;
    const ux = projX[pBase + 1] - projX[pBase];
    const uy = projY[pBase + 1] - projY[pBase];
    const vx = projX[pBase + 2] - projX[pBase];
    const vy = projY[pBase + 2] - projY[pBase];
    facings[f] = ux * vy - uy * vx >= 0 ? 1.07 : 0.82;
  }

  order.sort((a, b) => depths[a] - depths[b]);

  for (let i = 0; i < fCount; i++) {
    const f = order[i];
    const b = f * 9;
    const pBase = f * 3;
    const fac = facings[f];
    const r = Math.min(255, Math.round(((col[b] + col[b + 3] + col[b + 6]) / 3) * 255 * fac));
    const g = Math.min(255, Math.round(((col[b + 1] + col[b + 4] + col[b + 7]) / 3) * 255 * fac));
    const bl = Math.min(255, Math.round(((col[b + 2] + col[b + 5] + col[b + 8]) / 3) * 255 * fac));
    ctx.fillStyle = `rgb(${r},${g},${bl})`;
    ctx.beginPath();
    ctx.moveTo(projX[pBase], projY[pBase]);
    ctx.lineTo(projX[pBase + 1], projY[pBase + 1]);
    ctx.lineTo(projX[pBase + 2], projY[pBase + 2]);
    ctx.closePath();
    ctx.fill();
  }

  for (const anc of buffers.bloomAnchors) {
    const rx = anc.x * cosA - anc.z * sinA;
    const rz = anc.x * sinA + anc.z * cosA;
    const ry = anc.y * pitchCos - rz * pitchSin;
    const sx = W * 0.5 + (rx - cx) * scale;
    const sy = H * 0.52 - (ry - cy) * scale;
    const r = Math.min(255, Math.round(anc.r * 255 + 45));
    const g = Math.min(255, Math.round(anc.g * 255 + 38));
    const b = Math.min(255, Math.round(anc.b * 255 + 45));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

onMounted(() => {
  drawFrame();
  if (props.autoRotate) {
    let last = performance.now();
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (now - last >= 60) {
        angle += 0.018;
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
    cachedSig = '';
    drawFrame();
  },
);

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
});
</script>
