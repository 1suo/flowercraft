import { DeterministicRng } from '../flower/determinism.js';
import { MAX_ELEVATION } from './blocks.js';
import { fbm3D } from './noise.js';

// 6-direction 3D neighborhood:
// 0 = North (-Z), 1 = East (+X), 2 = South (+Z), 3 = West (-X), 4 = Up (+Y), 5 = Down (-Y)
export const DIRS_3D = Object.freeze([
  { dir: 0, dx: 0, dy: 0, dz: -1, opp: 2, bit: 1 },
  { dir: 1, dx: 1, dy: 0, dz: 0, opp: 3, bit: 2 },
  { dir: 2, dx: 0, dy: 0, dz: 1, opp: 0, bit: 4 },
  { dir: 3, dx: -1, dy: 0, dz: 0, opp: 1, bit: 8 },
  { dir: 4, dx: 0, dy: 1, dz: 0, opp: 5, bit: 16 },
  { dir: 5, dx: 0, dy: -1, dz: 0, opp: 4, bit: 32 },
]);

export const BIT_N = 1;
export const BIT_E = 2;
export const BIT_S = 4;
export const BIT_W = 8;
export const BIT_UP = 16;
export const BIT_DOWN = 32;
export const HORIZ_MASK = BIT_N | BIT_E | BIT_S | BIT_W;

function bitCount4(m) {
  return ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0) + ((m & 8) ? 1 : 0);
}

/**
 * True 3D noise + 6-neighbor connectivity WFC generator.
 * - No forced flat y=0 floor: empty columns remain real open 3D void.
 * - Samples smooth 3D fBm noise across (x, y, z) to sculpt 3D overhangs,
 *   bridges, arches, and multi-tier platforms.
 * - Converges to one single 6-connected 3D structure (no detached floating chunks)
 *   and computes exact reciprocal 6-axis `conn6` and `cap6` bitmasks for every block.
 */
export function generate3DWfcStructure({
  seed = 2026,
  size = 7,
  start = 1,
  end = 5,
  levels = MAX_ELEVATION + 1,
} = {}) {
  const rng = new DeterministicRng(`wfc3d:${seed}:${start}:${end}`);
  const spanX = end - start + 1;
  const spanZ = end - start + 1;
  const count = spanX * levels * spanZ;

  const idxOf = (lx, y, lz) => (y * spanZ + lz) * spanX + lx;
  const inLocal = (lx, y, lz) => lx >= 0 && lx < spanX && y >= 0 && y < levels && lz >= 0 && lz < spanZ;

  const ox = rng.range(2.0, 24.0);
  const oy = rng.range(2.0, 24.0);
  const oz = rng.range(2.0, 24.0);
  const freqH = spanX <= 3 ? 0.52 : 0.42;
  const freqV = 0.40;

  // 1. Sample true 3D fBm density field (no flat base floor!).
  const density = new Float32Array(count);
  const cx = (spanX - 1) * 0.5;
  const cz = (spanZ - 1) * 0.5;
  const cy = (levels - 1) * 0.48;

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const n = fbm3D(seed, ox + lx * freqH, oy + y * freqV, oz + lz * freqH, 3);
        // Soft 3D sculptural envelope so the form clusters in 3D space without filling y=0 flat.
        const rx = (lx - cx) / Math.max(1, spanX * 0.58);
        const rz = (lz - cz) / Math.max(1, spanZ * 0.58);
        const ry = (y - cy) / Math.max(1, levels * 0.58);
        const radialFalloff = Math.hypot(rx, ry * 0.85, rz) * 0.24;
        density[idxOf(lx, y, lz)] = n - radialFalloff;
      }
    }
  }

  // Pick adaptive threshold so ~30-38% of the 3D volume is solid (airy, sculptural, lots of 3D voids).
  const sorted = Array.from(density).sort((a, b) => b - a);
  const targetFilled = Math.max(spanX * spanZ, Math.round(count * (spanX <= 3 ? 0.36 : 0.32)));
  const threshold = sorted[Math.min(sorted.length - 1, targetFilled)];

  const occupied = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (density[i] >= threshold) occupied[i] = 1;
  }

  // 2. 6-neighbor WFC structural convergence:
  //    Keep the largest single 6-connected 3D component so every block connects
  //    coherently in 3D space (zero disconnected floating debris).
  const compId = new Int32Array(count).fill(-1);
  let bestComp = -1;
  let bestSize = 0;
  let nextComp = 0;

  for (let i = 0; i < count; i++) {
    if (!occupied[i] || compId[i] !== -1) continue;
    const cid = nextComp++;
    const q = [i];
    compId[i] = cid;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      const lx = cur % spanX;
      const rem = Math.floor(cur / spanX);
      const lz = rem % spanZ;
      const y = Math.floor(rem / spanZ);
      for (const d of DIRS_3D) {
        const nx = lx + d.dx;
        const ny = y + d.dy;
        const nz = lz + d.dz;
        if (!inLocal(nx, ny, nz)) continue;
        const nb = idxOf(nx, ny, nz);
        if (occupied[nb] && compId[nb] === -1) {
          compId[nb] = cid;
          q.push(nb);
        }
      }
    }
    if (q.length > bestSize) {
      bestSize = q.length;
      bestComp = cid;
    }
  }

  for (let i = 0; i < count; i++) {
    if (occupied[i] && compId[i] !== bestComp) occupied[i] = 0;
  }

  // Prune thin 1-voxel dangling spikes that have only 1 connection downward and nothing else
  // (keeps overhangs/bridges clean and architectural).
  let changed = true;
  let passes = 0;
  while (changed && passes++ < 3) {
    changed = false;
    for (let i = 0; i < count; i++) {
      if (!occupied[i]) continue;
      const lx = i % spanX;
      const rem = Math.floor(i / spanX);
      const lz = rem % spanZ;
      const y = Math.floor(rem / spanZ);
      let deg = 0;
      let hasDown = false;
      for (const d of DIRS_3D) {
        const nx = lx + d.dx;
        const ny = y + d.dy;
        const nz = lz + d.dz;
        if (inLocal(nx, ny, nz) && occupied[idxOf(nx, ny, nz)]) {
          deg++;
          if (d.dir === 5) hasDown = true;
        }
      }
      if (deg === 1 && !hasDown && y > 0 && bestSize > 14) {
        // Keep clean horizontal cantilevers, prune lone upside-down stalactites (connected only on +Y).
        const hasUp = inLocal(lx, y + 1, lz) && occupied[idxOf(lx, y + 1, lz)];
        if (hasUp) {
          occupied[i] = 0;
          changed = true;
        }
      }
    }
  }

  // 3. Compute exact 6-direction reciprocal connection & cap bitmasks across ALL 6 faces.
  const voxels = [];
  const playableSurfaces = [];
  const topElevation = new Int8Array(spanX * spanZ).fill(-1);

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        if (!occupied[id]) continue;

        let conn6 = 0;
        for (const d of DIRS_3D) {
          const nx = lx + d.dx;
          const ny = y + d.dy;
          const nz = lz + d.dz;
          if (inLocal(nx, ny, nz) && occupied[idxOf(nx, ny, nz)]) {
            conn6 |= d.bit;
          }
        }
        const cap6 = (~conn6) & 0x3f;

        let airAbove = 0;
        for (let yy = y + 1; yy < levels; yy++) {
          if (!occupied[idxOf(lx, yy, lz)]) airAbove++;
          else break;
        }
        const isTopOfColumn = (y + airAbove) === levels - 1;
        const hCount = bitCount4(conn6 & HORIZ_MASK);
        const floatingBelow = Boolean(cap6 & BIT_DOWN);
        const kind = floatingBelow
          ? (hCount >= 2 ? 'bridge' : 'cantilever')
          : ((conn6 & BIT_UP) ? 'core' : 'terrace');

        const voxel = {
          x: start + lx,
          y,
          z: start + lz,
          kind,
          conn6,
          cap6,
          airAbove,
          isTopOfColumn,
        };
        voxels.push(voxel);
        // Any exposed 3D top face (open sky OR >= 2 air levels beneath an overhang) is playable!
        if (isTopOfColumn || airAbove >= 2) {
          playableSurfaces.push(voxel);
        }
        const colIdx = lz * spanX + lx;
        if (y > topElevation[colIdx]) topElevation[colIdx] = y;
      }
    }
  }

  return {
    voxels,
    playableSurfaces,
    topElevation,
    spanX,
    spanZ,
    start,
    end,
    levels,
  };
}

/**
 * Reconciles a 3D voxel set with playable tiles and recomputes exact reciprocal
 * 6-axis `conn6` and `cap6` bitmasks across all occupied 3D slots.
 */
export function sync3DVoxelsWithTiles(voxels, tiles, size = 7, levels = MAX_ELEVATION + 1) {
  const occupied = new Map();
  const keyOf = (x, y, z) => `${x},${y},${z}`;

  for (const v of voxels || []) {
    occupied.set(keyOf(v.x, v.y, v.z), { x: v.x, y: v.y, z: v.z, kind: v.kind || 'core' });
  }

  for (const t of tiles) {
    if (!t.unlocked) continue;
    const slotKey = keyOf(t.x, t.elevation, t.z);
    if (!occupied.has(slotKey)) {
      occupied.set(slotKey, { x: t.x, y: t.elevation, z: t.z, kind: 'terrace' });
    }
  }

  const out = [];
  for (const v of occupied.values()) {
    let conn6 = 0;
    for (const d of DIRS_3D) {
      if (occupied.has(keyOf(v.x + d.dx, v.y + d.dy, v.z + d.dz))) {
        conn6 |= d.bit;
      }
    }
    const cap6 = (~conn6) & 0x3f;
    const hCount = bitCount4(conn6 & HORIZ_MASK);
    const floatingBelow = Boolean(cap6 & BIT_DOWN);
    const kind = floatingBelow
      ? (hCount >= 2 ? 'bridge' : 'cantilever')
      : ((conn6 & BIT_UP) ? 'core' : 'terrace');
    out.push({ x: v.x, y: v.y, z: v.z, kind, conn6, cap6 });
  }
  out.sort((a, b) => (a.z - b.z) || (a.x - b.x) || (a.y - b.y));
  return out;
}
