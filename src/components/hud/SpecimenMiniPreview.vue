<template>
  <div
    class="ed-specimen-preview relative flex items-center justify-center overflow-hidden rounded-xl select-none"
    :class="{
      'ed-specimen-preview--interactive': interactive || canDrag,
      'ed-specimen-preview--dragging': isDragging,
    }"
  >
    <canvas
      ref="canvasRef"
      :width="pixelWidth"
      :height="pixelHeight"
      class="block h-full w-full object-contain"
      :class="canDrag ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''"
      :style="canDrag ? { touchAction: 'pan-y' } : undefined"
      aria-hidden="true"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @dblclick="onDoubleClick"
    />
    <span
      v-if="canDrag"
      class="ed-rotate-hint pointer-events-none absolute bottom-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold leading-none"
      :class="{ 'ed-rotate-hint--active': isDragging }"
      aria-hidden="true"
    >
      ↻
    </span>
    <div
      v-if="!flower"
      class="absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 text-center"
      style="color: var(--ed-text-muted)"
    >
      <svg
        viewBox="0 0 24 24"
        class="h-5 w-5 opacity-55"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 21V11" />
        <path d="M12 13C12 8.5 8 5.5 4.5 5.5C4.5 9.5 7.5 13 12 13Z" />
        <path d="M12 15C12 10.5 16 7.5 19.5 7.5C19.5 11.5 16.5 15 12 15Z" />
      </svg>
      <span class="text-[10.5px] font-semibold leading-tight">No preview</span>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  flower: { type: Object, default: null },
  revision: { type: Number, default: 0 },
  pixelWidth: { type: Number, default: 220 },
  pixelHeight: { type: Number, default: 140 },
  autoRotate: { type: Boolean, default: true },
  interactive: { type: Boolean, default: false },
  allowDrag: { type: Boolean, default: true },
});

const DEFAULT_PITCH = 0.37;
const MIN_PITCH = 0.12;
const MAX_PITCH = 0.65;
const IDLE_RESUME_MS = 2500;

const canvasRef = ref(null);
const isDragging = ref(false);
const canDrag = computed(() => Boolean(props.flower) && props.allowDrag);

let rafId = 0;
let angle = 0.55;
let pitch = DEFAULT_PITCH;
let velocityYaw = 0;
let lastInteractAt = 0;
let lastAutoTick = 0;
let cachedBuffers = null;
let cachedBounds = null;
let cachedSig = '';

let pointerActive = false;
let gestureCaptured = false;
let activePointerId = null;
let activePointerType = 'mouse';
let startX = 0;
let startY = 0;
let lastX = 0;
let lastY = 0;

function clampPitch(val) {
  return Math.max(MIN_PITCH, Math.min(MAX_PITCH, val));
}

function getSettledBuffers(flw) {
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}`;
  if (cachedBuffers && cachedBounds && cachedSig === sig) {
    return { buffers: cachedBuffers, bounds: cachedBounds };
  }
  cachedSig = sig;
  cachedBuffers = flw.toRenderBuffers(1.0);
  const pos = cachedBuffers.positions;
  const fCount = cachedBuffers.faceCount;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0.14;
  for (let i = 0; i < fCount * 9; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    const r = Math.hypot(x, z);
    if (r > maxR) maxR = r;
  }
  if (!Number.isFinite(minY)) {
    minY = 0;
    maxY = 0.4;
  }
  cachedBounds = {
    minY,
    maxY,
    height: Math.max(0.24, maxY - minY),
    maxR: Math.max(0.14, maxR),
  };
  return { buffers: cachedBuffers, bounds: cachedBounds };
}

function drawFrame() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = props.pixelWidth;
  const H = props.pixelHeight;
  ctx.clearRect(0, 0, W, H);

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const pitchCos = Math.cos(pitch);
  const pitchSin = Math.sin(pitch);

  // Subtle lithic pedestal disc with golden rim — reads cleanly on Light & Dark canvases
  const pedY = H - Math.max(11, Math.round(H * 0.12));
  const pedRx = W * 0.28;
  const pedRy = Math.max(3.5, H * (0.025 + pitchSin * 0.055));

  ctx.fillStyle = 'rgba(176, 142, 88, 0.2)';
  ctx.beginPath();
  ctx.ellipse(W * 0.5, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(194, 160, 94, 0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(W * 0.5, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  const flw = props.flower;
  if (!flw) return;

  const { buffers, bounds } = getSettledBuffers(flw);
  const pos = buffers.positions;
  const col = buffers.colors;
  const fCount = buffers.faceCount;
  if (!fCount) return;

  // Auto-frame the specimen cleanly on the pedestal disc while preserving smooth rotation.
  const topPad = Math.max(10, Math.round(H * 0.1));
  const availH = Math.max(24, pedY - topPad);
  const availW = Math.max(24, W - 24);
  const projSpanY = bounds.height * pitchCos + bounds.maxR * pitchSin * 1.15;
  const projSpanX = bounds.maxR * 2.15;
  const scale = Math.min(availW / Math.max(0.32, projSpanX), availH / Math.max(0.32, projSpanY));
  const cx = 0;
  const baseScreenY = pedY - 1;
  const baseY = bounds.minY * pitchCos;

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
      projY[pBase + k] = baseScreenY - (ry - baseY) * scale;
    }
    depths[f] = dSum;
    const ux = projX[pBase + 1] - projX[pBase];
    const uy = projY[pBase + 1] - projY[pBase];
    const vx = projX[pBase + 2] - projX[pBase];
    const vy = projY[pBase + 2] - projY[pBase];
    facings[f] = ux * vy - uy * vx >= 0 ? 1.08 : 0.82;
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
    const sy = baseScreenY - (ry - baseY) * scale;
    const r = Math.min(255, Math.round(anc.r * 255 + 45));
    const g = Math.min(255, Math.round(anc.g * 255 + 38));
    const b = Math.min(255, Math.round(anc.b * 255 + 45));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function tick(now) {
  if (isDragging.value) {
    rafId = 0;
    return;
  }

  if (Math.abs(velocityYaw) > 0.0008) {
    angle += velocityYaw;
    velocityYaw *= 0.9;
    if (Math.abs(velocityYaw) <= 0.0008) velocityYaw = 0;
    lastAutoTick = now;
    drawFrame();
    rafId = requestAnimationFrame(tick);
    return;
  }

  if (props.autoRotate && props.flower) {
    const idleReady = lastInteractAt === 0 || now - lastInteractAt >= IDLE_RESUME_MS;
    if (idleReady && now - lastAutoTick >= 60) {
      angle += 0.018;
      lastAutoTick = now;
      drawFrame();
    }
    rafId = requestAnimationFrame(tick);
    return;
  }

  rafId = 0;
}

function ensureLoop() {
  if (rafId || isDragging.value) return;
  if (Math.abs(velocityYaw) > 0.0008 || (props.autoRotate && props.flower)) {
    lastAutoTick = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

function onPointerDown(event) {
  if (!canDrag.value) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  pointerActive = true;
  activePointerId = event.pointerId;
  activePointerType = event.pointerType || 'mouse';
  startX = lastX = event.clientX;
  startY = lastY = event.clientY;
  velocityYaw = 0;

  if (activePointerType !== 'touch') {
    gestureCaptured = true;
    isDragging.value = true;
    stopLoop();
    canvasRef.value?.setPointerCapture?.(event.pointerId);
  }
}

function onPointerMove(event) {
  if (!pointerActive || event.pointerId !== activePointerId) return;

  if (!gestureCaptured) {
    const totalDx = event.clientX - startX;
    const totalDy = event.clientY - startY;
    if (Math.abs(totalDx) < 4 && Math.abs(totalDy) < 4) return;
    if (Math.abs(totalDx) >= Math.abs(totalDy) * 0.85) {
      gestureCaptured = true;
      isDragging.value = true;
      stopLoop();
      canvasRef.value?.setPointerCapture?.(event.pointerId);
      lastX = event.clientX;
      lastY = event.clientY;
    } else {
      // Allow vertical page scroll on touch without hijacking gesture
      pointerActive = false;
      activePointerId = null;
      return;
    }
  }

  const dx = event.clientX - lastX;
  const dy = event.clientY - lastY;
  lastX = event.clientX;
  lastY = event.clientY;

  const dYaw = -dx * 0.015;
  angle += dYaw;
  velocityYaw = velocityYaw * 0.5 + dYaw * 0.5;
  const pitchFactor = activePointerType === 'touch' ? 0.006 : 0.008;
  pitch = clampPitch(pitch + dy * pitchFactor);
  lastInteractAt = performance.now();
  drawFrame();
}

function onPointerUp(event) {
  if (!pointerActive || event.pointerId !== activePointerId) return;
  const wasCaptured = gestureCaptured;
  pointerActive = false;
  gestureCaptured = false;
  activePointerId = null;
  isDragging.value = false;

  if (wasCaptured) {
    try {
      if (canvasRef.value?.hasPointerCapture?.(event.pointerId)) {
        canvasRef.value.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors if pointer already detached
    }
    lastInteractAt = performance.now();
    // Clamp excess flick velocity so coasting feels refined
    velocityYaw = Math.max(-0.14, Math.min(0.14, velocityYaw));
    ensureLoop();
  }
}

function onDoubleClick() {
  if (!canDrag.value) return;
  pitch = DEFAULT_PITCH;
  velocityYaw = 0;
  lastInteractAt = performance.now();
  drawFrame();
  ensureLoop();
}

onMounted(() => {
  drawFrame();
  ensureLoop();
});

watch(
  () => [props.flower, props.revision, props.pixelWidth, props.pixelHeight],
  () => {
    cachedSig = '';
    drawFrame();
    ensureLoop();
  },
);

watch(
  () => props.autoRotate,
  (rotating) => {
    if (rotating) ensureLoop();
    else if (Math.abs(velocityYaw) <= 0.0008) stopLoop();
  },
);

onBeforeUnmount(() => {
  stopLoop();
});
</script>

<style scoped>
.ed-specimen-preview {
  background: var(--ed-canvas-bg, var(--ed-card-muted));
  border: 1px solid var(--ed-border);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.ed-specimen-preview--interactive:hover {
  border-color: var(--ed-border-strong);
  box-shadow: var(--ed-shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.ed-specimen-preview--dragging {
  border-color: var(--ed-emerald);
  box-shadow: 0 0 0 1px var(--ed-emerald-glow), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.ed-rotate-hint {
  background: color-mix(in srgb, var(--ed-surface) 84%, transparent);
  border: 1px solid var(--ed-border);
  color: var(--ed-text-muted);
  opacity: 0;
  transition: opacity 160ms ease, color 160ms ease, border-color 160ms ease, transform 160ms ease;
}

.ed-specimen-preview:hover .ed-rotate-hint {
  opacity: 0.92;
}

.ed-rotate-hint--active {
  opacity: 1 !important;
  color: var(--ed-emerald);
  border-color: var(--ed-emerald);
  transform: rotate(28deg);
}

@media (hover: none) {
  .ed-rotate-hint {
    opacity: 0.48;
  }
}
</style>
