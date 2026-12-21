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

const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function grad3D(seed, ix, iy, iz, dx, dy, dz) {
  const h = hashCombine(
    seed,
    ((ix * 374761393) ^ (iy * 668265263) ^ (iz * 2147483647)) >>> 0,
  ) % 12;
  const g = GRAD3[h];
  return g[0] * dx + g[1] * dy + g[2] * dz;
}

/**
 * Deterministic 3D gradient noise in [-1, 1].
 */
export function noise3D(seedNum, x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);

  const n000 = grad3D(seedNum, ix, iy, iz, fx, fy, fz);
  const n100 = grad3D(seedNum, ix + 1, iy, iz, fx - 1, fy, fz);
  const n010 = grad3D(seedNum, ix, iy + 1, iz, fx, fy - 1, fz);
  const n110 = grad3D(seedNum, ix + 1, iy + 1, iz, fx - 1, fy - 1, fz);
  const n001 = grad3D(seedNum, ix, iy, iz + 1, fx, fy, fz - 1);
  const n101 = grad3D(seedNum, ix + 1, iy, iz + 1, fx - 1, fy, fz - 1);
  const n011 = grad3D(seedNum, ix, iy + 1, iz + 1, fx, fy - 1, fz - 1);
  const n111 = grad3D(seedNum, ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1);

  const x00 = lerp(n000, n100, u);
  const x10 = lerp(n010, n110, u);
  const x01 = lerp(n001, n101, u);
  const x11 = lerp(n011, n111, u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

/**
 * Multi-octave 3D fractional Brownian motion normalized to [0, 1].
 */
export function fbm3D(seed, x, y, z, octaves = 3, lacunarity = 2.05, gain = 0.5) {
  const baseSeed = typeof seed === 'number' ? (seed >>> 0) : stableHashUint(String(seed));
  let amp = 1.0;
  let freq = 1.0;
  let sum = 0;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3D(hashCombine(baseSeed, o * 131 + 17), x * freq, y * freq, z * freq);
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
  const grid = Array.from({ length: size }, () => new Int8Array(size));

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      // Keep high terrain behind the playable foreground in the initial camera.
      const nx = x / Math.max(1, size - 1);
      const nz = z / Math.max(1, size - 1);
      // Acropolis rises toward (nx=0, nz=0) and descends toward the front river basin (nx=1, nz=1)
      const acropolisSlope = 1 - (nx * 0.52 + nz * 0.48);
      const organicNoise = fbm2D(seedUint, x * 0.24 + 3.1, z * 0.24 + 7.7, 2, 2.0, 0.45);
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

  return { grid, cornerRotation: 0 };
}
