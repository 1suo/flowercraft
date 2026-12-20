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

// Explicit 6-face architectural socket alphabet:
export const SOCK = Object.freeze({
  AIR: 'AIR',               // open 3D void
  WALL: 'WALL',             // solid load-bearing stone masonry (can mount balconies & spring arcades)
  BALCONY_MNT: 'BALC_MNT',  // cantilevered balcony root — ONLY compatible with solid WALL, NEVER ARCADE!
  ARCADE: 'ARCADE',         // open vaulted gallery face — compatible with WALL pier, ARCADE, or AIR (NEVER BALC_MNT!)
  BRIDGE: 'BRIDGE',         // spanning arch abutment — mounts into WALL or chains with BRIDGE
});

// Explicit symmetric 6-face socket compatibility matrix.
// Key architectural laws encoded directly in the WFC grammar:
// 1. BALC_MNT <-> WALL is ALLOWED (balcony is first-class, mounted onto solid wall).
// 2. BALC_MNT <-> ARCADE is FORBIDDEN (balconies can NEVER grow from arcades, nor arcades act as mounts).
// 3. BALC_MNT <-> AIR is FORBIDDEN (balcony cannot float without its mounting wall).
const SOCKET_COMPAT = Object.freeze({
  [SOCK.AIR]: new Set([SOCK.AIR, SOCK.WALL, SOCK.ARCADE]),
  [SOCK.WALL]: new Set([SOCK.AIR, SOCK.WALL, SOCK.BALCONY_MNT, SOCK.ARCADE, SOCK.BRIDGE]),
  [SOCK.BALCONY_MNT]: new Set([SOCK.WALL]),
  [SOCK.ARCADE]: new Set([SOCK.AIR, SOCK.WALL, SOCK.ARCADE]),
  [SOCK.BRIDGE]: new Set([SOCK.WALL, SOCK.BRIDGE]),
});

export function socketsCompatible(a, b) {
  return Boolean(SOCKET_COMPAT[a]?.has(b));
}

// Rotate horizontal 4-socket tuple [N, E, S, W] clockwise by `rot` (0..3).
function rot4(s, rot) {
  const out = [s[0], s[1], s[2], s[3]];
  for (let r = 0; r < rot; r++) {
    const tmp = out[3];
    out[3] = out[2];
    out[2] = out[1];
    out[1] = out[0];
    out[0] = tmp;
  }
  return out;
}

// Build the full 3D WFC module prototype library with explicit 6-face socket tuples:
// sockets = [N, E, S, W, UP, DOWN]
function buildPrototypes() {
  const protos = [];
  // 0: Air void
  protos.push({
    id: 'air',
    module: 'air',
    facing: 0,
    sockets: [SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR],
  });
  // 1: Solid load-bearing wall / masonry mass (mounts balconies, springs arcades & bridges)
  protos.push({
    id: 'wall',
    module: 'wall',
    facing: 0,
    sockets: [SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL],
  });
  // 2..5: First-class cantilevered Balcony (4 orientations: facing = direction of mounting WALL)
  // Requires AIR below (-Y), AIR above (+Y), WALL on mount side, AIR on 3 free cantilevered sides!
  for (let dir = 0; dir < 4; dir++) {
    const h = [SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR];
    h[dir] = SOCK.BALCONY_MNT;
    protos.push({
      id: `balcony_${dir}`,
      module: 'balcony',
      facing: dir,
      sockets: [...h, SOCK.AIR, SOCK.AIR],
    });
  }
  // 6: Vaulted Arcade gallery (open arched passage; CANNOT mount a balcony on any side!)
  // Must rest on WALL or ground below; can carry WALL or AIR above (never stacked 3+ high blindly).
  protos.push({
    id: 'arcade',
    module: 'arcade',
    facing: 0,
    sockets: [SOCK.ARCADE, SOCK.ARCADE, SOCK.ARCADE, SOCK.ARCADE, SOCK.WALL, SOCK.WALL],
  });
  // 7..8: Spanning Arch Bridge (E-W or N-S): AIR below (-Y), AIR above (+Y), BRIDGE abutments on opposite ends, AIR on sides!
  for (let axis = 0; axis < 2; axis++) {
    const h = rot4([SOCK.BRIDGE, SOCK.AIR, SOCK.BRIDGE, SOCK.AIR], axis);
    protos.push({
      id: `bridge_${axis}`,
      module: 'bridge',
      facing: axis,
      sockets: [...h, SOCK.AIR, SOCK.AIR],
    });
  }
  return protos;
}

const PROTOS = buildPrototypes();
const PROTO_AIR = 0;
const PROTO_WALL = 1;
const PROTO_BALCONIES = [2, 3, 4, 5];
const PROTO_ARCADE = 6;
const PROTO_BRIDGES = [7, 8];

// Precompute 6-direction prototype compatibility bitsets for fast AC-3 WFC propagation.
const COMPAT_TABLE = PROTOS.map((pa) =>
  DIRS_3D.map((d) => {
    const allowed = [];
    for (let j = 0; j < PROTOS.length; j++) {
      const pb = PROTOS[j];
      const sa = pa.sockets[d.dir];
      const sb = pb.sockets[d.opp];
      // Prevent vertical parking-garage arcade stacks (arcade directly on arcade).
      if ((d.dir === 4 || d.dir === 5) && pa.module === 'arcade' && pb.module === 'arcade') continue;
      // Wall cannot float over air: -Y of wall must be ground (y===0) or non-air.
      if (d.dir === 5 && pa.module === 'wall' && pb.module === 'air') continue;
      if (d.dir === 4 && pa.module === 'air' && pb.module === 'wall') continue;
      // Arcade cannot float over air.
      if (d.dir === 5 && pa.module === 'arcade' && pb.module === 'air') continue;
      if (d.dir === 4 && pa.module === 'air' && pb.module === 'arcade') continue;
      if (socketsCompatible(sa, sb)) allowed.push(j);
    }
    return new Set(allowed);
  }),
);

/**
 * True 3D fBm noise + explicit 6-face socket WFC solver.
 * - No forced flat y=0 floor: empty columns stay real open 3D void.
 * - Explicit socket compatibility matrix (`SOCKET_COMPAT`) enforces:
 *   * Balconies are first-class cantilevers that mount ONLY onto solid `wall` blocks.
 *   * Arcades can NEVER be created as a balcony's mounting element (nor stack endlessly).
 *   * Bridges span open air (`-Y` AIR) between opposite `wall` / `bridge` sockets.
 * - Converges to one single 6-connected 3D architectural structure.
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

  // 1. Sample 3D fBm density field across (x, y, z) — no flat base floor.
  const density = new Float32Array(count);
  const ox = rng.range(2.0, 24.0);
  const oy = rng.range(2.0, 24.0);
  const oz = rng.range(2.0, 24.0);
  const freqH = spanX <= 3 ? 0.54 : 0.44;
  const freqV = 0.42;
  const cx = (spanX - 1) * 0.5;
  const cz = (spanZ - 1) * 0.5;
  const cy = (levels - 1) * 0.46;

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const n = fbm3D(seed, ox + lx * freqH, oy + y * freqV, oz + lz * freqH, 3);
        const rx = (lx - cx) / Math.max(1, spanX * 0.58);
        const rz = (lz - cz) / Math.max(1, spanZ * 0.58);
        const ry = (y - cy) / Math.max(1, levels * 0.58);
        density[idxOf(lx, y, lz)] = n - Math.hypot(rx, ry * 0.85, rz) * 0.22;
      }
    }
  }

  // 2. Build 6-neighbor adjacency table + boundary-constrained initial domains.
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
        list.push({ nb: idxOf(nx, ny, nz), dir: d.dir });
      }
    }
    return { lx, y, lz, list };
  });

  const initDomains = neighbors.map(({ lx, y, lz }) => {
    const dom = [PROTO_AIR, PROTO_WALL];
    if (y >= 1) {
      // Balconies can only exist if their mounting face points inside the grid.
      for (const b of PROTO_BALCONIES) {
        const d = DIRS_3D[PROTOS[b].facing];
        if (inLocal(lx + d.dx, y, lz + d.dz)) dom.push(b);
      }
      // Bridges require both opposite abutment faces inside the grid.
      for (const br of PROTO_BRIDGES) {
        const axis = PROTOS[br].facing;
        const d0 = DIRS_3D[axis];
        const d1 = DIRS_3D[axis + 2];
        if (inLocal(lx + d0.dx, y, lz + d0.dz) && inLocal(lx + d1.dx, y, lz + d1.dz)) {
          dom.push(br);
        }
      }
    }
    // Arcades only at y === 0..3 (vaulted ground/lower galleries, never tall parking-garage stacks).
    if (y <= 3) dom.push(PROTO_ARCADE);
    return dom;
  });

  // Seed one grounded structural summit column so water can enter at MAX_ELEVATION.
  const crownX = rng.int(0, Math.min(1, spanX - 1));
  const crownZ = rng.int(0, Math.min(1, spanZ - 1));
  for (let y = 0; y < levels; y++) {
    initDomains[idxOf(crownX, y, crownZ)] = [PROTO_WALL];
  }

  // Noise-driven module preference weights.
  function protoWeight(id, pIdx) {
    const d = density[id];
    const { y } = neighbors[id];
    const mod = PROTOS[pIdx].module;
    if (mod === 'air') return (0.98 - d) * 1.12;
    if (mod === 'wall') return d * (y <= 1 ? 1.05 : 0.88);
    if (mod === 'balcony') return d > 0.36 ? (0.82 + d * 0.75) : 0.25;
    if (mod === 'bridge') return d > 0.38 ? (0.78 + d * 0.70) : 0.18;
    if (mod === 'arcade') return (d > 0.40 && y <= 2) ? (0.68 + d * 0.55) : 0.12;
    return 0.1;
  }

  // 3. AC-3 arc-consistency propagation + min-entropy WFC collapse with backtracking.
  function propagate(wave) {
    const queue = [];
    for (let i = 0; i < count; i++) queue.push(i);
    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      const domI = wave[i];
      for (const { nb, dir } of neighbors[i].list) {
        const domJ = wave[nb];
        const filtered = domJ.filter((pj) => domI.some((pi) => COMPAT_TABLE[pi][dir].has(pj)));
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

    const choices = wave[bestIdx]
      .map((p) => ({ p, w: protoWeight(bestIdx, p) + rng.next() * 0.22 }))
      .sort((a, b) => b.w - a.w);

    for (const { p } of choices) {
      const branch = wave.slice();
      branch[bestIdx] = [p];
      const res = solve(branch);
      if (res) return res;
      if (++backtracks > 160) return null;
    }
    return null;
  }

  let collapsed = solve(initDomains);
  if (!collapsed) {
    collapsed = initDomains.map((dom, id) => {
      const best = dom.slice().sort((a, b) => protoWeight(id, b) - protoWeight(id, a))[0];
      return [best ?? PROTO_AIR];
    });
  }

  const chosen = collapsed.map((d) => d[0]);

  // 4. Keep the single largest 6-connected component (converged, zero detached debris).
  const compId = new Int32Array(count).fill(-1);
  let bestComp = -1;
  let bestSize = 0;
  let nextComp = 0;
  for (let i = 0; i < count; i++) {
    if (chosen[i] === PROTO_AIR || compId[i] !== -1) continue;
    const cid = nextComp++;
    const q = [i];
    compId[i] = cid;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      for (const { nb } of neighbors[cur].list) {
        if (chosen[nb] !== PROTO_AIR && compId[nb] === -1) {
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
    if (chosen[i] !== PROTO_AIR && compId[i] !== bestComp) chosen[i] = PROTO_AIR;
  }

  // 5. Emit converged 3D voxels with exact 6-face sockets, reciprocal conn6, and cap6.
  const voxels = [];
  const playableSurfaces = [];
  const topElevation = new Int8Array(spanX * spanZ).fill(-1);

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        const pIdx = chosen[id];
        if (pIdx === PROTO_AIR) continue;
        const proto = PROTOS[pIdx];

        let conn6 = 0;
        for (const { nb, dir } of neighbors[id].list) {
          if (chosen[nb] !== PROTO_AIR) conn6 |= DIRS_3D[dir].bit;
        }
        if (y === 0 && (proto.module === 'wall' || proto.module === 'arcade')) {
          conn6 |= BIT_DOWN;
        }
        const cap6 = (~conn6) & 0x3f;

        let airAbove = 0;
        for (let yy = y + 1; yy < levels; yy++) {
          if (chosen[idxOf(lx, yy, lz)] === PROTO_AIR) airAbove++;
          else break;
        }
        const isTopOfColumn = (y + airAbove) === levels - 1;

        const voxel = {
          x: start + lx,
          y,
          z: start + lz,
          kind: proto.module,
          module: proto.module,
          facing: proto.facing,
          sockets: proto.sockets,
          conn6,
          cap6,
          airAbove,
          isTopOfColumn,
        };
        voxels.push(voxel);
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
 * Reconciles 3D WFC voxels with finalized playable tiles and recomputes exact
 * reciprocal 6-axis `conn6` and `cap6` bitmasks while preserving each voxel's
 * WFC `module` (`wall`, `balcony`, `arcade`, `bridge`) and `facing`.
 */
export function sync3DVoxelsWithTiles(voxels, tiles, size = 7, levels = MAX_ELEVATION + 1) {
  const occupied = new Map();
  const keyOf = (x, y, z) => `${x},${y},${z}`;

  for (const v of voxels || []) {
    occupied.set(keyOf(v.x, v.y, v.z), {
      x: v.x,
      y: v.y,
      z: v.z,
      module: v.module || v.kind || 'wall',
      facing: v.facing || 0,
    });
  }

  for (const t of tiles) {
    if (!t.unlocked) continue;
    const slotKey = keyOf(t.x, t.elevation, t.z);
    if (!occupied.has(slotKey)) {
      occupied.set(slotKey, {
        x: t.x,
        y: t.elevation,
        z: t.z,
        module: t.voxelKind || 'wall',
        facing: t.facing || 0,
      });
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
    if (v.y === 0 && (v.module === 'wall' || v.module === 'arcade')) {
      conn6 |= BIT_DOWN;
    }
    const cap6 = (~conn6) & 0x3f;
    out.push({
      x: v.x,
      y: v.y,
      z: v.z,
      kind: v.module,
      module: v.module,
      facing: v.facing,
      conn6,
      cap6,
    });
  }
  out.sort((a, b) => (a.z - b.z) || (a.x - b.x) || (a.y - b.y));
  return out;
}
