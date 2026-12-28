// Procedural WebAudio soundscape for Edenica's floating sanctuary.
// Pure WebAudio API — zero external assets, safe no-op in SSR/headless environments.

let ctx = null;
let noiseBuffer = null;
let ambienceNodes = null;
let gestureHooked = false;
let visibilityHooked = false;
let desiredWaterfalls = 0;
let desiredEnabled = true;

function getAudioContextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function isTabHidden() {
  return typeof document !== 'undefined' && Boolean(document.hidden);
}

function ensureContext(allowCreate = true) {
  if (ctx) return ctx;
  if (!allowCreate) return null;
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return null;
  try {
    ctx = new AudioCtx();
    hookVisibility();
    return ctx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(audioCtx) {
  if (noiseBuffer && noiseBuffer.sampleRate === audioCtx.sampleRate) return noiseBuffer;
  const length = Math.floor(audioCtx.sampleRate * 2.0);
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  // Soft pink-weighted noise for warm stone & soothing waterfall texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 0.72));
  }
  noiseBuffer = buffer;
  return buffer;
}

function applyAmbienceGain(rampSec = 0.4) {
  if (!ctx || !ambienceNodes) return;
  const now = ctx.currentTime;
  const active = desiredEnabled && desiredWaterfalls > 0 && !isTabHidden() && ctx.state === 'running';
  const countFactor = Math.min(1.0, 0.45 + 0.14 * Math.min(desiredWaterfalls, 6));
  const targetGain = active ? 0.022 * countFactor : 0.0;
  const gainParam = ambienceNodes.gain.gain;
  try {
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(gainParam.value, now);
    gainParam.linearRampToValueAtTime(targetGain, now + Math.max(0.05, rampSec));
  } catch {
    // Ignore scheduling errors on torn-down contexts
  }
}

function onVisibilityChange() {
  applyAmbienceGain(0.35);
}

function hookVisibility() {
  if (visibilityHooked || typeof document === 'undefined') return;
  visibilityHooked = true;
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function onFirstUserGesture() {
  const audioCtx = ensureContext(true);
  if (!audioCtx) return;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().then(() => {
      if (desiredEnabled && desiredWaterfalls > 0) {
        ensureAmbienceGraph(audioCtx);
        applyAmbienceGain(0.4);
      }
    }).catch(() => {});
  } else if (desiredEnabled && desiredWaterfalls > 0) {
    ensureAmbienceGraph(audioCtx);
    applyAmbienceGain(0.4);
  }
}

export function unlockAudio() {
  if (typeof window === 'undefined') return;
  if (!gestureHooked) {
    gestureHooked = true;
    window.addEventListener('pointerdown', onFirstUserGesture, { passive: true });
    window.addEventListener('keydown', onFirstUserGesture, { passive: true });
  }
  onFirstUserGesture();
}

function readyForSfx() {
  const audioCtx = ensureContext(true);
  if (!audioCtx) return null;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  if (audioCtx.state !== 'running') return null;
  return audioCtx;
}

function ensureAmbienceGraph(audioCtx) {
  if (ambienceNodes) return ambienceNodes;
  try {
    const src = audioCtx.createBufferSource();
    src.buffer = getNoiseBuffer(audioCtx);
    src.loop = true;

    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 620;
    bandpass.Q.value = 0.72;

    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1480;
    lowpass.Q.value = 0.5;

    const gain = audioCtx.createGain();
    gain.gain.value = 0.0;

    src.connect(bandpass);
    bandpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();

    ambienceNodes = { src, bandpass, lowpass, gain };
    return ambienceNodes;
  } catch {
    return null;
  }
}

function scheduleTone(audioCtx, {
  type = 'sine',
  freqStart = 440,
  freqEnd = freqStart,
  delay = 0,
  attack = 0.008,
  duration = 0.24,
  peak = 0.06,
}) {
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(30, freqStart), t0);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + duration);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function scheduleNoiseBurst(audioCtx, {
  freqStart = 900,
  freqEnd = 420,
  q = 1.2,
  filterType = 'bandpass',
  delay = 0,
  attack = 0.005,
  duration = 0.12,
  peak = 0.045,
}) {
  const t0 = audioCtx.currentTime + delay;
  const src = audioCtx.createBufferSource();
  src.buffer = getNoiseBuffer(audioCtx);
  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(Math.max(60, freqStart), t0);
  if (freqEnd !== freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), t0 + duration);
  }

  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(audioCtx.destination);
  src.start(t0, Math.random() * 0.9, duration + 0.03);
}

export function playBlockPlace(blockType = 'plaza') {
  const audioCtx = readyForSfx();
  if (!audioCtx) return;

  // Tactile warm travertine stone thud shared across placements
  scheduleTone(audioCtx, {
    type: 'triangle',
    freqStart: 158,
    freqEnd: 68,
    attack: 0.004,
    duration: 0.11,
    peak: 0.075,
  });
  scheduleNoiseBurst(audioCtx, {
    filterType: 'lowpass',
    freqStart: 540,
    freqEnd: 180,
    q: 0.8,
    attack: 0.003,
    duration: 0.075,
    peak: 0.042,
  });

  if (blockType === 'aqueduct' || blockType === 'canal' || blockType === 'sluice') {
    // Watery resonant droplet chord
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 420,
      freqEnd: 640,
      delay: 0.015,
      attack: 0.006,
      duration: 0.14,
      peak: 0.042,
    });
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 528,
      freqEnd: 528,
      delay: 0.025,
      attack: 0.01,
      duration: 0.30,
      peak: 0.034,
    });
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 792,
      freqEnd: 792,
      delay: 0.055,
      attack: 0.01,
      duration: 0.28,
      peak: 0.026,
    });
    return;
  }

  if (blockType === 'shrine') {
    // Warm Babylonian temple bell harmonic
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 432,
      delay: 0.015,
      attack: 0.008,
      duration: 0.62,
      peak: 0.048,
    });
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 868,
      delay: 0.02,
      attack: 0.008,
      duration: 0.44,
      peak: 0.022,
    });
    scheduleTone(audioCtx, {
      type: 'triangle',
      freqStart: 1296,
      delay: 0.024,
      attack: 0.01,
      duration: 0.30,
      peak: 0.012,
    });
    return;
  }

  if (blockType === 'apiary' || blockType === 'grove') {
    // Warm hollow woody tap
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 315,
      freqEnd: 270,
      delay: 0.008,
      attack: 0.004,
      duration: 0.12,
      peak: 0.055,
    });
    scheduleTone(audioCtx, {
      type: 'triangle',
      freqStart: 630,
      freqEnd: 590,
      delay: 0.012,
      attack: 0.004,
      duration: 0.09,
      peak: 0.024,
    });
    return;
  }

  if (blockType === 'skybridge') {
    // Airy elevated lapis-stone chime
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 587.3,
      delay: 0.015,
      attack: 0.008,
      duration: 0.36,
      peak: 0.038,
    });
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: 880,
      delay: 0.048,
      attack: 0.008,
      duration: 0.32,
      peak: 0.026,
    });
    return;
  }

  // Gentle ceramic stone chime for standard masonry blocks
  scheduleTone(audioCtx, {
    type: 'sine',
    freqStart: 392,
    freqEnd: 396,
    delay: 0.012,
    attack: 0.007,
    duration: 0.24,
    peak: 0.036,
  });
  scheduleTone(audioCtx, {
    type: 'sine',
    freqStart: 588,
    delay: 0.022,
    attack: 0.007,
    duration: 0.18,
    peak: 0.018,
  });
}

export function playSculpt(delta = 1) {
  const audioCtx = readyForSfx();
  if (!audioCtx) return;

  const rising = delta >= 0;
  const f1 = rising ? 310 : 392;
  const f2 = rising ? 440 : 278;

  scheduleTone(audioCtx, {
    type: 'triangle',
    freqStart: rising ? 132 : 168,
    freqEnd: rising ? 164 : 92,
    attack: 0.005,
    duration: 0.12,
    peak: 0.055,
  });
  scheduleTone(audioCtx, {
    type: 'sine',
    freqStart: f1,
    freqEnd: f2,
    delay: 0.01,
    attack: 0.012,
    duration: 0.24,
    peak: 0.042,
  });
  scheduleTone(audioCtx, {
    type: 'sine',
    freqStart: f2 * 1.5,
    delay: 0.045,
    attack: 0.01,
    duration: 0.20,
    peak: 0.018,
  });
}

export function playClear() {
  const audioCtx = readyForSfx();
  if (!audioCtx) return;

  // Soft dusty stone brush fade
  scheduleNoiseBurst(audioCtx, {
    filterType: 'bandpass',
    freqStart: 1750,
    freqEnd: 480,
    q: 1.1,
    attack: 0.012,
    duration: 0.22,
    peak: 0.042,
  });
  scheduleTone(audioCtx, {
    type: 'triangle',
    freqStart: 220,
    freqEnd: 118,
    delay: 0.02,
    attack: 0.01,
    duration: 0.16,
    peak: 0.032,
  });
}

export function playUndo() {
  const audioCtx = readyForSfx();
  if (!audioCtx) return;

  // Soft reverse-swelling shimmer chime
  const notes = [659.25, 523.25, 392.0];
  notes.forEach((freq, i) => {
    scheduleTone(audioCtx, {
      type: 'sine',
      freqStart: freq,
      freqEnd: freq * 0.985,
      delay: i * 0.045,
      attack: 0.035,
      duration: 0.22,
      peak: 0.026,
    });
  });
}

export function setAmbience(waterfallCount = 0, enabled = true) {
  desiredWaterfalls = Math.max(0, Number(waterfallCount) || 0);
  desiredEnabled = Boolean(enabled);

  if (typeof window === 'undefined') return;
  if (!gestureHooked) {
    gestureHooked = true;
    window.addEventListener('pointerdown', onFirstUserGesture, { passive: true });
    window.addEventListener('keydown', onFirstUserGesture, { passive: true });
  }

  const audioCtx = ensureContext(desiredEnabled && desiredWaterfalls > 0);
  if (!audioCtx) return;
  if (desiredEnabled && desiredWaterfalls > 0 && audioCtx.state === 'running') {
    ensureAmbienceGraph(audioCtx);
  }
  applyAmbienceGain(0.4);
}

export function disposeSoundscape() {
  desiredWaterfalls = 0;
  desiredEnabled = false;
  if (typeof window !== 'undefined' && gestureHooked) {
    window.removeEventListener('pointerdown', onFirstUserGesture);
    window.removeEventListener('keydown', onFirstUserGesture);
    gestureHooked = false;
  }
  if (typeof document !== 'undefined' && visibilityHooked) {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    visibilityHooked = false;
  }
  if (ambienceNodes) {
    try { ambienceNodes.src.stop(); } catch {}
    try { ambienceNodes.src.disconnect(); } catch {}
    try { ambienceNodes.bandpass.disconnect(); } catch {}
    try { ambienceNodes.lowpass.disconnect(); } catch {}
    try { ambienceNodes.gain.disconnect(); } catch {}
    ambienceNodes = null;
  }
  if (ctx) {
    try { ctx.close(); } catch {}
    ctx = null;
  }
  noiseBuffer = null;
}
