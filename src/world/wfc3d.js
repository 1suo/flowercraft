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

// 3D WFC module states.
// Each state defines structural legality in 6D:
// - 'air': empty 3D void
// - 'core': load-bearing vaulted pier/chamber (must be grounded via -Y or y===0)
// - 'gallery': hollow arched chamber (connected horizontally, grounded or supported)
// - 'bridge': floating horizontal span (open -Y air below, >=2 horizontal links)
// - 'cantilever': hanging balcony (open -Y air below, >=1 horizontal link to core/gallery)
const STATES = Object.freeze(['air', 'core', 'gallery', 'bridge', 'cantilever']);

function bitCount4(m) {
  return ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0) + ((m & 8) ? 1 : 0);
}

/**
 * Generates a true 3D voxel structure inside [start..end] x [0..MAX_ELEVATION] x [start..end]
 * using 3D fBm noise + 6-neighbor Wave Function Collapse (arc consistency & backtracking)
 * and computes exact 6-direction connection & cap bitmasks for every converged block.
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

  // 1. Sample 3D fBm noise density field engineered for multi-story 3D overhang layers:
  //    - Base floor layer (y = 0..1)
  //    - Open 3D air gallery carved in mid-levels (y = 2..3) where lower flowers grow
  //    - Upper hanging bridge / cantilevered canopy layer (y = 4..7) directly above open lower courts!
  const density = new Float32Array(count);
  const ox = rng.range(1.5, 19.5);
  const oy = rng.range(1.5, 19.5);
  const oz = rng.range(1.5, 19.5);
  const freqH = spanX <= 3 ? 0.65 : 0.54;
  const freqV = 0.62;

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const nPrimary = fbm3D(seed, ox + lx * freqH, oy + y * freqV, oz + lz * freqH, 3);
        const nCarve = fbm3D(seed + 7919, ox * 0.7 + lx * 0.78, oy * 0.7 + y * 0.85, oz * 0.7 + lz * 0.78, 2);
        // Strong 3D band structure: base floor (y=0), carved open-air gallery (y=1..2),
        // floating mid-upper hanging bridges/terraces (y=3..5), high crown (y=6..7).
        const layerBias = y === 0 ? 0.28
          : (y === 1 || y === 2) ? -0.24
            : (y === 3 || y === 4) ? 0.16
              : (y === 5) ? 0.04
                : -0.14;
        const cavity = (y >= 1 && y <= 3 && nCarve < 0.56) ? -0.22 : 0;
        density[idxOf(lx, y, lz)] = nPrimary + layerBias + cavity;
      }
    }
  }

  // Grounded vertical structural piers so upper hanging layers converge back to y === 0
  // through real 3D arches & cantilevers (never disconnected floating chunks).
  const crownX = 0;
  const crownZ = 0;
  for (let y = 0; y < levels; y++) {
    density[idxOf(crownX, y, crownZ)] = 0.96;
  }
  const pier2X = spanX - 1;
  const pier2Z = 0;
  for (let y = 0; y <= Math.min(levels - 2, 5); y++) {
    density[idxOf(pier2X, y, pier2Z)] = 0.90;
  }
  if (spanX >= 4) {
    const pier3X = 0;
    const pier3Z = spanZ - 1;
    for (let y = 0; y <= Math.min(levels - 3, 4); y++) {
      density[idxOf(pier3X, y, pier3Z)] = 0.88;
    }
  }

  // 2. Build 6-neighbor adjacency table for the 3D WFC solver.
  const neighbors = Array.from({ length: count }, (_, id) => {
    const lx = id % spanX;
    const rem = Math.floor(id / spanX);
    const lz = rem % spanZ;
    const y = Math.floor(rem / spanZ);
    const list = [];
    for (const d of DIRS_3D) {
      const nx = lx + d.dx;
      const ny = y + d.dy;
      const nz = lz + d.dz;
      if (inLocal(nx, ny, nz)) {
        list.push({ nb: idxOf(nx, ny, nz), dir: d.dir, opp: d.opp, bit: d.bit });
      }
    }
    return { lx, y, lz, list };
  });

  // 3. Initial 3D WFC domains constrained by boundary & 3D noise bias.
  const initDomains = neighbors.map(({ lx, y, lz }, id) => {
    if (lx === crownX && lz === crownZ) return ['core'];
    if (lx === pier2X && lz === pier2Z && y <= Math.min(levels - 2, 5)) return ['core'];
    if (y === 0) return density[id] >= 0.44 ? ['core', 'gallery', 'air'] : ['air', 'gallery', 'core'];
    if (y === levels - 1) return density[id] >= 0.55 ? ['core', 'cantilever', 'air'] : ['air', 'cantilever'];
    return ['air', 'core', 'gallery', 'bridge', 'cantilever'];
  });

  // Pairwise 6-direction WFC compatibility between state A and neighbor state B along `dir`.
  function compatible(a, b, dir) {
    if (a === 'air' || b === 'air') {
      // A floating bridge or cantilever specifically wants air below (dir === 5).
      // A core above air is forbidden so cores always rest on y===0 or another solid/gallery below!
      if (dir === 5 && b === 'air' && a === 'core') return false;
      if (dir === 4 && a === 'air' && b === 'core') return false;
      return true;
    }
    // Bridge and cantilever cannot stack directly on top of a core below (that's a gallery/core, not a bridge!).
    if (dir === 5 && (a === 'bridge' || a === 'cantilever') && b !== 'air') return false;
    if (dir === 4 && (b === 'bridge' || b === 'cantilever') && a !== 'air') return false;
    // Cantilever cannot support a core above it.
    if (dir === 4 && a === 'cantilever' && b === 'core') return false;
    if (dir === 5 && b === 'cantilever' && a === 'core') return false;
    return true;
  }

  // State preference weight driven by 3D noise density at that voxel.
  function stateWeight(id, state) {
    const d = density[id];
    const { y } = neighbors[id];
    if (state === 'air') return (1.08 - d) * 1.15;
    if (state === 'core') return d * (y <= 2 ? 1.15 : 0.85);
    if (state === 'gallery') return d * 1.05;
    if (state === 'bridge') return d > 0.48 ? d * 1.25 : 0.12;
    if (state === 'cantilever') return d > 0.46 ? d * 1.18 : 0.15;
    return 0.1;
  }

  // 4. Arc-consistency propagation (AC-3) + minimum-entropy WFC collapse with bounded backtracking.
  function propagate(wave) {
    const queue = [];
    for (let i = 0; i < count; i++) queue.push(i);
    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      const domI = wave[i];
      for (const { nb, dir } of neighbors[i].list) {
        const domJ = wave[nb];
        const filtered = domJ.filter((b) => domI.some((a) => compatible(a, b, dir)));
        if (filtered.length === 0) return false;
        if (filtered.length < domJ.length) {
          wave[nb] = filtered;
          queue.push(nb);
        }
      }
    }
    return true;
  }

  let backtracks = 0;
  function solve(wave) {
    if (!propagate(wave)) return null;
    let bestIdx = -1;
    let bestLen = Infinity;
    for (let i = 0; i < count; i++) {
      const len = wave[i].length;
      if (len > 1 && len < bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return wave;

    const options = wave[bestIdx]
      .map((s) => ({ s, w: stateWeight(bestIdx, s) + rng.next() * 0.18 }))
      .sort((a, b) => b.w - a.w);

    for (const { s } of options) {
      const next = wave.slice();
      next[bestIdx] = [s];
      const res = solve(next);
      if (res) return res;
      if (++backtracks > 120) return null;
    }
    return null;
  }

  let collapsed = solve(initDomains);
  if (!collapsed) {
    // Fallback deterministic collapse if backtrack budget hit.
    collapsed = initDomains.map((dom, id) => {
      const best = dom.slice().sort((a, b) => stateWeight(id, b) - stateWeight(id, a))[0];
      return [best || 'air'];
    });
  }

  const grid = collapsed.map((d) => d[0]);

  // 5. Structural convergence pass:
  //    a) Every non-air voxel must reach y === 0 through 6-connected solid/vault/bridge/cantilever graph.
  //    b) Prune any unsupported floating islands (disconnected from ground) to 'air'.
  //    c) Ensure every unlocked (x, z) column has at least one grounded voxel at y === 0 so the garden stays playable.
  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      let hasAny = false;
      for (let y = 0; y < levels; y++) {
        if (grid[idxOf(lx, y, lz)] !== 'air') {
          hasAny = true;
          break;
        }
      }
      if (!hasAny) grid[idxOf(lx, 0, lz)] = 'gallery';
    }
  }

  const grounded = new Uint8Array(count);
  const bfs = [];
  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      const id = idxOf(lx, 0, lz);
      if (grid[id] !== 'air') {
        grounded[id] = 1;
        bfs.push(id);
      }
    }
  }
  for (let h = 0; h < bfs.length; h++) {
    const cur = bfs[h];
    for (const { nb } of neighbors[cur].list) {
      if (!grounded[nb] && grid[nb] !== 'air') {
        grounded[nb] = 1;
        bfs.push(nb);
      }
    }
  }
  for (let i = 0; i < count; i++) {
    if (grid[i] !== 'air' && !grounded[i]) grid[i] = 'air';
  }

  // Re-ensure each column still has a grounded floor if a floating island was pruned.
  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      let hasAny = false;
      for (let y = 0; y < levels; y++) {
        if (grid[idxOf(lx, y, lz)] !== 'air') {
          hasAny = true;
          break;
        }
      }
      if (!hasAny) grid[idxOf(lx, 0, lz)] = 'core';
    }
  }

  // 6. Compute exact 6-direction connection bitmasks (`conn6`), cap bitmasks (`cap6`),
  //    and headroom (`airAbove`) for every converged 3D voxel across ALL 6 dimensions.
  const voxels = [];
  const playableSurfaces = [];
  const topElevation = new Int8Array(spanX * spanZ).fill(0);

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        const state = grid[id];
        if (state === 'air') continue;

        let conn6 = 0;
        for (const { nb, bit } of neighbors[id].list) {
          if (grid[nb] !== 'air') conn6 |= bit;
        }
        // Ground contact counts as supported on -Y when y === 0.
        if (y === 0) conn6 |= BIT_DOWN;

        // Count consecutive empty air slots directly above this 3D block.
        let airAbove = 0;
        for (let yy = y + 1; yy < levels; yy++) {
          if (grid[idxOf(lx, yy, lz)] === 'air') airAbove++;
          else break;
        }
        const isTopOfColumn = (y + airAbove) === levels - 1;

        const cap6 = (~conn6) & 0x3f;
        const hCount = bitCount4(conn6 & HORIZ_MASK);
        const floatingBelow = Boolean(cap6 & BIT_DOWN);

        // Refine converged kind from actual 6-neighbor topology.
        let kind = state;
        if (floatingBelow) {
          kind = hCount >= 2 ? 'bridge' : 'cantilever';
        } else if (conn6 & BIT_UP) {
          kind = hCount >= 2 ? 'gallery' : 'core';
        }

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
        // Any 3D block with open sky OR >= 2 levels of clear 3D headroom underneath an overhang
        // is a real playable 3D terrace (plants, water, shrines, building)!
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
 * Reconciles a 3D voxel set with finalized playable tile elevations (e.g. after
 * water route & stair placement) and recomputes exact reciprocal 6-axis `conn6`
 * and `cap6` bitmasks across all occupied 3D slots.
 */
export function sync3DVoxelsWithTiles(voxels, tiles, size = 7, levels = MAX_ELEVATION + 1) {
  const occupied = new Map();
  const keyOf = (x, y, z) => `${x},${y},${z}`;

  for (const v of voxels || []) {
    occupied.set(keyOf(v.x, v.y, v.z), { x: v.x, y: v.y, z: v.z, kind: v.kind || 'core' });
  }

  // Track the highest playable tile elevation per (x, z) column so multi-layer
  // lower tiles never erase upper stacked playable tiles in the same column!
  const maxElByCol = new Map();
  for (const t of tiles) {
    if (!t.unlocked) continue;
    const ck = `${t.x},${t.z}`;
    const prev = maxElByCol.get(ck);
    if (prev === undefined || t.elevation > prev) maxElByCol.set(ck, t.elevation);
  }

  for (const t of tiles) {
    if (!t.unlocked) continue;
    const maxEl = maxElByCol.get(`${t.x},${t.z}`) ?? t.elevation;
    for (let y = maxEl + 1; y < levels; y++) {
      occupied.delete(keyOf(t.x, y, t.z));
    }
    const slotKey = keyOf(t.x, t.elevation, t.z);
    if (!occupied.has(slotKey)) {
      occupied.set(slotKey, { x: t.x, y: t.elevation, z: t.z, kind: t.elevation === 0 ? 'core' : 'cantilever' });
    }
    // Stairs and summit shrines need continuous vertical support below them when not upper-floating.
    if ((t.blockType === 'stair' || t.blockType === 'shrine') && !t.isUpperLayer) {
      for (let y = 0; y < t.elevation; y++) {
        const k = keyOf(t.x, y, t.z);
        if (!occupied.has(k)) occupied.set(k, { x: t.x, y, z: t.z, kind: 'core' });
      }
    }
  }

  // Recompute exact 6-direction reciprocal connection & cap bitmasks.
  const out = [];
  for (const v of occupied.values()) {
    let conn6 = 0;
    for (const d of DIRS_3D) {
      if (occupied.has(keyOf(v.x + d.dx, v.y + d.dy, v.z + d.dz))) {
        conn6 |= d.bit;
      }
    }
    if (v.y === 0) conn6 |= BIT_DOWN;
    const cap6 = (~conn6) & 0x3f;
    const hCount = bitCount4(conn6 & HORIZ_MASK);
    const floatingBelow = Boolean(cap6 & BIT_DOWN);
    let kind = v.kind;
    if (floatingBelow) {
      kind = hCount >= 2 ? 'bridge' : 'cantilever';
    } else if (conn6 & BIT_UP) {
      kind = hCount >= 2 ? 'gallery' : 'core';
    }
    out.push({ x: v.x, y: v.y, z: v.z, kind, conn6, cap6 });
  }
  out.sort((a, b) => (a.z - b.z) || (a.x - b.x) || (a.y - b.y));
  return out;
}
