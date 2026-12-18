import { clamp, clamp01, hashCombine, stableHashUint } from '../flower/determinism.js';

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function grad2D(seed, ix, iz, dx, dz) {
  let h = hashCombine(seed, (ix * 374761393 + iz * 668265263) >>> 0);
  h &= 7;
  switch (h) {
    case 0: return dx + dz;
    case 1: return -dx + dz;
    case 2: return dx - dz;
    case 3: return -dx - dz;
    case 4: return dx * 1.4142;
    case 5: return -dx * 1.4142;
    case 6: return dz * 1.4142;
    default: return -dz * 1.4142;
  }
}

/**
 * Deterministic 2D gradient noise in [-1, 1].
 */
export function noise2D(seedNum, x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const n00 = grad2D(seedNum, ix, iz, fx, fz);
  const n10 = grad2D(seedNum, ix + 1, iz, fx - 1, fz);
  const n01 = grad2D(seedNum, ix, iz + 1, fx, fz - 1);
  const n11 = grad2D(seedNum, ix + 1, iz + 1, fx - 1, fz - 1);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

/**
 * Multi-octave fractional Brownian motion normalized to [0, 1].
 */
export function fbm2D(seed, x, z, octaves = 3, lacunarity = 2.05, gain = 0.5) {
  const baseSeed = typeof seed === 'number' ? (seed >>> 0) : stableHashUint(String(seed));
  let amp = 1.0;
  let freq = 1.0;
  let sum = 0;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2D(hashCombine(baseSeed, o * 101), x * freq, z * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }

  return clamp01((sum / Math.max(1e-6, norm)) * 0.5 + 0.5);
}

/**
 * Generates a stepped ziggurat elevation grid (`0..3`) combining an asymmetric acropolis
 * slope (high summit corner -> stepped mid terraces -> low river canal basin) with 2D fBm noise.
 */
export function generateSteppedElevationGrid(size = 7, seed = 2026) {
  const seedUint = typeof seed === 'number' ? (seed >>> 0) : stableHashUint(String(seed));
  const cornerRotation = seedUint & 3;
  const grid = Array.from({ length: size }, () => new Int8Array(size));

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let nx = x / Math.max(1, size - 1);
      let nz = z / Math.max(1, size - 1);
      if (cornerRotation === 1) {
        const tmp = nx; nx = 1 - nz; nz = tmp;
      } else if (cornerRotation === 2) {
        nx = 1 - nx; nz = 1 - nz;
      } else if (cornerRotation === 3) {
        const tmp = nx; nx = nz; nz = 1 - tmp;
      }

      // Acropolis rises toward (nx=0, nz=0) and descends toward the front river basin (nx=1, nz=1)
      const acropolisSlope = 1 - (nx * 0.52 + nz * 0.48);
      const organicNoise = fbm2D(seedUint, x * 0.42 + 3.1, z * 0.42 + 7.7, 3);
      const blended = acropolisSlope * 0.72 + organicNoise * 0.28;

      let tier = 0;
      if (blended >= 0.74) tier = 3;
      else if (blended >= 0.52) tier = 2;
      else if (blended >= 0.30) tier = 1;
      else tier = 0;

      grid[z][x] = clamp(tier, 0, 3);
    }
  }

  // Smooth isolated 2+ cliff jumps inside the core so stairs & sluices have natural 1-step transitions
  for (let pass = 0; pass < 2; pass++) {
    for (let z = 1; z < size - 1; z++) {
      for (let x = 1; x < size - 1; x++) {
        const cur = grid[z][x];
        const nbrs = [grid[z - 1][x], grid[z + 1][x], grid[z][x - 1], grid[z][x + 1]];
        const maxN = Math.max(...nbrs);
        const minN = Math.min(...nbrs);
        if (cur > maxN + 1) grid[z][x] = maxN + 1;
        else if (cur < minN - 1) grid[z][x] = minN - 1;
      }
    }
  }

  return { grid, cornerRotation };
}
