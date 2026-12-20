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

// Explicit 6-face architectural socket alphabet.
export const SOCK = Object.freeze({
  AIR: 'AIR',               // open 3D void
  WALL: 'WALL',             // solid load-bearing masonry (mounts balconies, buttresses, bridges, arcades, loggias, stairs)
  BALCONY_MNT: 'BALC_MNT',  // cantilevered balcony root — ONLY compatible with solid WALL, NEVER ARCADE or AIR
  BUTTRESS_MNT: 'BUTT_MNT', // sloped flying-buttress root — ONLY compatible with solid WALL
  ARCADE: 'ARCADE',         // open vaulted gallery — springs from WALL, chains with ARCADE, NEVER mounts balconies
  BRIDGE: 'BRIDGE',         // spanning arch abutment — mounts into WALL or chains with BRIDGE
  LOGGIA_BACK: 'LOGG_BACK', // colonnaded loggia anchor — mounts onto WALL
  STAIR_BACK: 'STAIR_BACK', // 3D staircase uphill riser — anchors against solid WALL on its high side
});

// Explicit symmetric 6-face socket compatibility matrix.
export const SOCKET_COMPAT = Object.freeze({
  [SOCK.AIR]: new Set([SOCK.AIR, SOCK.WALL, SOCK.ARCADE]),
  [SOCK.WALL]: new Set([
    SOCK.AIR,
    SOCK.WALL,
    SOCK.BALCONY_MNT,
    SOCK.BUTTRESS_MNT,
    SOCK.ARCADE,
    SOCK.BRIDGE,
    SOCK.LOGGIA_BACK,
    SOCK.STAIR_BACK,
  ]),
  [SOCK.BALCONY_MNT]: new Set([SOCK.WALL]),
  [SOCK.BUTTRESS_MNT]: new Set([SOCK.WALL]),
  [SOCK.ARCADE]: new Set([SOCK.AIR, SOCK.WALL, SOCK.ARCADE]),
  [SOCK.BRIDGE]: new Set([SOCK.WALL, SOCK.BRIDGE]),
  [SOCK.LOGGIA_BACK]: new Set([SOCK.WALL]),
  [SOCK.STAIR_BACK]: new Set([SOCK.WALL]),
});

export function socketsCompatible(a, b) {
  return Boolean(SOCKET_COMPAT[a]?.has(b));
}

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

// Complete 17-prototype 3D WFC library across 7 architectural module families.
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
  // 1: Solid load-bearing wall / masonry cliff mass
  protos.push({
    id: 'wall',
    module: 'wall',
    facing: 0,
    sockets: [SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL, SOCK.WALL],
  });
  // 2..5: First-class cantilevered Balcony (facing = direction of mounting WALL)
  // Open AIR below (-Y), AIR above (+Y), WALL on mount side, AIR on 3 free cantilevered sides.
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
  // 6..9: Sloped Flying Buttress (facing = direction of braced WALL)
  // Rests on solid WALL/ground below (-Y), open AIR above (+Y), braces against WALL on `facing`,
  // open AIR on opposite sloped face.
  for (let dir = 0; dir < 4; dir++) {
    const h = [SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR];
    h[dir] = SOCK.BUTTRESS_MNT;
    protos.push({
      id: `buttress_${dir}`,
      module: 'buttress',
      facing: dir,
      sockets: [...h, SOCK.AIR, SOCK.WALL],
    });
  }
  // 10: Open Vaulted Arcade gallery (cannot mount balconies, cannot stack on another arcade)
  protos.push({
    id: 'arcade',
    module: 'arcade',
    facing: 0,
    sockets: [SOCK.ARCADE, SOCK.ARCADE, SOCK.ARCADE, SOCK.ARCADE, SOCK.WALL, SOCK.WALL],
  });
  // 11..12: Spanning Arch Skybridge (axis 0 = N-S span, axis 1 = E-W span)
  // Open AIR below (-Y), AIR above (+Y), BRIDGE sockets on opposite ends, AIR on sides.
  for (let axis = 0; axis < 2; axis++) {
    const h = rot4([SOCK.BRIDGE, SOCK.AIR, SOCK.BRIDGE, SOCK.AIR], axis);
    protos.push({
      id: `bridge_${axis}`,
      module: 'bridge',
      facing: axis,
      sockets: [...h, SOCK.AIR, SOCK.AIR],
    });
  }
  // 13..16: Colonnaded Loggia (facing = back WALL anchor; rests on WALL below, open sky AIR above)
  for (let dir = 0; dir < 4; dir++) {
    const h = [SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR];
    h[dir] = SOCK.LOGGIA_BACK;
    protos.push({
      id: `loggia_${dir}`,
      module: 'loggia',
      facing: dir,
      sockets: [...h, SOCK.AIR, SOCK.WALL],
    });
  }
  // 17..20: 3D Stepped Staircase (facing = uphill WALL riser side; rests on WALL/ground below,
  // open AIR above (+Y), AND open AIR safety zone at its downhill entry foot `opp(dir)`!)
  for (let dir = 0; dir < 4; dir++) {
    const h = [SOCK.AIR, SOCK.AIR, SOCK.AIR, SOCK.AIR];
    h[dir] = SOCK.STAIR_BACK;
    protos.push({
      id: `stair_${dir}`,
      module: 'stair',
      facing: dir,
      sockets: [...h, SOCK.AIR, SOCK.WALL],
    });
  }
  return protos;
}

export const WFC_PROTOS = Object.freeze(buildPrototypes());
const PROTO_AIR = 0;
const PROTO_WALL = 1;
const PROTO_BALCONIES = [2, 3, 4, 5];
const PROTO_BUTTRESSES = [6, 7, 8, 9];
const PROTO_ARCADE = 10;
const PROTO_BRIDGES = [11, 12];
const PROTO_LOGGIAS = [13, 14, 15, 16];
const PROTO_STAIRS = [17, 18, 19, 20];

// Grounded modules require non-air below (-Y) when y > 0.
const NEEDS_SOLID_BELOW = new Set(['wall', 'arcade', 'buttress', 'loggia', 'stair']);

// Precompute strict 6-direction prototype compatibility sets.
export const COMPAT_TABLE = WFC_PROTOS.map((pa) =>
  DIRS_3D.map((d) => {
    const allowed = [];
    for (let j = 0; j < WFC_PROTOS.length; j++) {
      const pb = WFC_PROTOS[j];
      const sa = pa.sockets[d.dir];
      const sb = pb.sockets[d.opp];
      // 1. Socket compatibility law
      if (!socketsCompatible(sa, sb)) continue;
      // 2. No vertical arcade-on-arcade parking-garage stacks
      if ((d.dir === 4 || d.dir === 5) && pa.module === 'arcade' && pb.module === 'arcade') continue;
      // 3. Grounded modules cannot float directly above air
      if (d.dir === 5 && NEEDS_SOLID_BELOW.has(pa.module) && pb.module === 'air') continue;
      if (d.dir === 4 && pa.module === 'air' && NEEDS_SOLID_BELOW.has(pb.module)) continue;
      // 4. Buttress, Loggia, and Stair can only rest on solid wall (never on top of another non-wall module)
      const wallOnlyBase = pa.module === 'buttress' || pa.module === 'loggia' || pa.module === 'stair';
      const pbWallOnlyBase = pb.module === 'buttress' || pb.module === 'loggia' || pb.module === 'stair';
      if (d.dir === 5 && wallOnlyBase && pb.module !== 'wall') continue;
      if (d.dir === 4 && pbWallOnlyBase && pa.module !== 'wall') continue;
      // 5. Floating cantilevers & skybridges require true empty AIR below (-Y) and above (+Y)!
      if (d.dir === 5 && (pa.module === 'balcony' || pa.module === 'bridge') && pb.module !== 'air') continue;
      if (d.dir === 4 && (pb.module === 'balcony' || pb.module === 'bridge') && pa.module !== 'air') continue;
      if (d.dir === 4 && (pa.module === 'balcony' || pa.module === 'bridge') && pb.module !== 'air') continue;
      if (d.dir === 5 && (pb.module === 'balcony' || pb.module === 'bridge') && pa.module !== 'air') continue;
      // 6. Safety zone: stair, buttress, and loggia require true empty AIR above (+Y),
      //    and a stair's downhill entry face (`opp(facing)`) MUST face empty AIR (never dead-end into a wall!).
      const needsAirAbove = pa.module === 'stair' || pa.module === 'buttress' || pa.module === 'loggia';
      const pbNeedsAirAbove = pb.module === 'stair' || pb.module === 'buttress' || pb.module === 'loggia';
      if (d.dir === 4 && needsAirAbove && pb.module !== 'air') continue;
      if (d.dir === 5 && pbNeedsAirAbove && pa.module !== 'air') continue;
      if (pa.module === 'stair' && d.dir === ((pa.facing + 2) & 3) && pb.module !== 'air') continue;
      if (pb.module === 'stair' && d.opp === ((pb.facing + 2) & 3) && pa.module !== 'air') continue;
      allowed.push(j);
    }
    return new Set(allowed);
  }),
);

/**
 * Verifies strict 6-face socket compatibility for every pair of adjacent cells in a collapsed 3D grid.
 */
export function verify3DWfcConvergence(voxels) {
  const byKey = new Map();
  for (const v of voxels) byKey.set(`${v.x},${v.y},${v.z}`, v);

  const violations = [];
  for (const v of voxels) {
    const pa = WFC_PROTOS.find((p) => p.module === v.module && p.facing === (v.facing || 0)) || WFC_PROTOS[PROTO_WALL];
    for (const d of DIRS_3D) {
      const nx = v.x + d.dx;
      const ny = v.y + d.dy;
      const nz = v.z + d.dz;
      const nb = byKey.get(`${nx},${ny},${nz}`);
      if (!nb) {
        // Empty neighbor is AIR; check if face is allowed to face AIR (except y===0 bottom face on grounded modules).
        if (d.dir === 5 && v.y === 0 && NEEDS_SOLID_BELOW.has(v.module)) continue;
        if (!socketsCompatible(pa.sockets[d.dir], SOCK.AIR)) {
          violations.push({ at: `${v.x},${v.y},${v.z}`, module: v.module, dir: d.dir, reason: 'open_required_socket' });
        }
        continue;
      }
      const pb = WFC_PROTOS.find((p) => p.module === nb.module && p.facing === (nb.facing || 0)) || WFC_PROTOS[PROTO_WALL];
      const pi = WFC_PROTOS.indexOf(pa);
      const pj = WFC_PROTOS.indexOf(pb);
      if (!COMPAT_TABLE[pi][d.dir].has(pj)) {
        violations.push({
          at: `${v.x},${v.y},${v.z}`,
          module: v.module,
          nb: `${nb.x},${nb.y},${nb.z}`,
          nbModule: nb.module,
          dir: d.dir,
          reason: 'incompatible_pair',
        });
      }
    }
  }
  return violations;
}

/**
 * Generates a rich, strictly converged 3D architectural WFC structure across
 * `(x, y, z)` driven by 3D fBm noise and 6-face socket propagation:
 * - Modules: `wall`, `balcony`, `buttress`, `arcade`, `bridge`, `loggia`, `air`
 * - Zero forced flat `y = 0` floor (empty columns remain genuine open 3D void)
 * - 100% reciprocal 6-face socket compatibility verified after component convergence!
 */
export function generate3DWfcStructure({
  seed = 2026,
  size = 7,
  start = 1,
  end = 5,
  levels = MAX_ELEVATION + 1,
} = {}) {
  const rng = new DeterministicRng(`wfc3d-rich:${seed}:${start}:${end}`);
  const spanX = end - start + 1;
  const spanZ = end - start + 1;
  const count = spanX * levels * spanZ;

  const idxOf = (lx, y, lz) => (y * spanZ + lz) * spanX + lx;
  const inLocal = (lx, y, lz) => lx >= 0 && lx < spanX && y >= 0 && y < levels && lz >= 0 && lz < spanZ;

  // 1. Multi-octave 3D fBm density field sculpted into distinct vertical piers separated
  //    by an open-air architectural canyon (never a single solid wall monolith!).
  const density = new Float32Array(count);
  const ox = rng.range(2.0, 24.0);
  const oy = rng.range(2.0, 24.0);
  const oz = rng.range(2.0, 24.0);
  const freqH = spanX <= 3 ? 0.56 : 0.48;
  const freqV = 0.46;
  const cx = (spanX - 1) * 0.5;
  const cz = (spanZ - 1) * 0.5;
  const cy = (levels - 1) * 0.46;
  // Seed an open-air canyon axis (X or Z) through the middle of 5x5 courts so bridges,
  // balconies, stairs, and vaulted arcades open into visible 3D space!
  const canyonAxisX = rng.next() < 0.5;
  const canyonSlot = spanX >= 4 ? rng.int(1, spanX - 2) : -1;

  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const n = fbm3D(seed, ox + lx * freqH, oy + y * freqV, oz + lz * freqH, 3);
        const rx = (lx - cx) / Math.max(1, spanX * 0.58);
        const rz = (lz - cz) / Math.max(1, spanZ * 0.58);
        const ry = (y - cy) / Math.max(1, levels * 0.58);
        let val = n - Math.hypot(rx, ry * 0.82, rz) * 0.21;
        // Carve open air along the mid-court canyon at y >= 1 so skybridges & balconies span real voids.
        if (canyonSlot >= 0 && y >= 1) {
          const inCanyon = canyonAxisX ? lx === canyonSlot : lz === canyonSlot;
          if (inCanyon) val -= 0.16;
        }
        density[idxOf(lx, y, lz)] = val;
      }
    }
  }

  // Pick summit pier column first so 3D CA and density cohesion anchor cleanly around it.
  const crownX = rng.int(0, Math.min(1, spanX - 1));
  const crownZ = rng.int(0, Math.min(1, spanZ - 1));
  const basinX = crownX + 1 < spanX ? crownX + 1 : crownX - 1;
  const basinZ = crownZ;

  // 1b. Two-pass 3D Cellular Automata macro-shaping on the density field:
  //     Smooths single-voxel noise pinholes and jagged teeth into coherent 3D volumes
  //     and open architectural galleries BEFORE 6-face socket WFC collapses modules.
  const sortedDensity = Float32Array.from(density).sort();
  const caThreshold = Math.min(0.42, sortedDensity[Math.floor(count * 0.56)]);
  const caSolid = new Uint8Array(count);
  for (let i = 0; i < count; i++) caSolid[i] = density[i] >= caThreshold ? 1 : 0;
  for (let y = 0; y < levels; y++) caSolid[idxOf(crownX, y, crownZ)] = 1;
  for (let pass = 0; pass < 2; pass++) {
    const nextCa = new Uint8Array(count);
    for (let y = 0; y < levels; y++) {
      for (let lz = 0; lz < spanZ; lz++) {
        for (let lx = 0; lx < spanX; lx++) {
          const id = idxOf(lx, y, lz);
          let nbSolid = 0;
          for (const d of DIRS_3D) {
            const nx = lx + d.dx;
            const ny = y + d.dy;
            const nz = lz + d.dz;
            if (inLocal(nx, ny, nz) && caSolid[idxOf(nx, ny, nz)]) nbSolid++;
          }
          // 3D CA rule B456/S23456: fills tiny pinholes and prunes single-voxel dust while keeping solid cores intact.
          nextCa[id] = caSolid[id] ? (nbSolid >= 2 ? 1 : 0) : (nbSolid >= 4 ? 1 : 0);
        }
      }
    }
    caSolid.set(nextCa);
    for (let y = 0; y < levels; y++) caSolid[idxOf(crownX, y, crownZ)] = 1;
  }
  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        const distCrown = Math.abs(lx - crownX) + Math.abs(lz - crownZ);
        const anchorBoost = distCrown === 1 && y <= 3 ? 0.08 : 0;
        density[id] = Math.max(0.05, Math.min(0.98, density[id] + (caSolid[id] ? 0.08 : -0.05) + anchorBoost));
      }
    }
  }

  // 2. Build 6-neighbor adjacency table + boundary-legal initial WFC domains.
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
      // Balconies require mounting wall inside bounds.
      for (const b of PROTO_BALCONIES) {
        const d = DIRS_3D[WFC_PROTOS[b].facing];
        if (inLocal(lx + d.dx, y, lz + d.dz)) dom.push(b);
      }
      // Skybridges require both opposite abutment sockets inside bounds.
      for (const br of PROTO_BRIDGES) {
        const axis = WFC_PROTOS[br].facing;
        const d0 = DIRS_3D[axis];
        const d1 = DIRS_3D[axis + 2];
        if (inLocal(lx + d0.dx, y, lz + d0.dz) && inLocal(lx + d1.dx, y, lz + d1.dz)) {
          dom.push(br);
        }
      }
    }
    // Sloped flying buttresses brace walls at y = 0..4.
    if (y <= 4) {
      for (const bt of PROTO_BUTTRESSES) {
        const d = DIRS_3D[WFC_PROTOS[bt].facing];
        if (inLocal(lx + d.dx, y, lz + d.dz)) dom.push(bt);
      }
    }
    // Vaulted arcades can pierce any story y = 0..levels-3 (COMPAT_TABLE still forbids arcade-on-arcade stacks!).
    if (y <= levels - 3) dom.push(PROTO_ARCADE);
    // Colonnaded loggias at y = 1..levels-2 backed against a wall.
    if (y >= 1 && y <= levels - 2) {
      for (const lg of PROTO_LOGGIAS) {
        const d = DIRS_3D[WFC_PROTOS[lg].facing];
        if (inLocal(lx + d.dx, y, lz + d.dz)) dom.push(lg);
      }
    }
    // 3D stepped staircases at y = 0..levels-2 climbing against a wall.
    if (y <= levels - 2) {
      for (const st of PROTO_STAIRS) {
        const d = DIRS_3D[WFC_PROTOS[st].facing];
        if (inLocal(lx + d.dx, y, lz + d.dz)) dom.push(st);
      }
    }
    return dom;
  });

  // Seed one grounded structural summit column (y = 0..MAX_ELEVATION) AND an adjacent
  // grounded low basin (y = 0, with AIR above) INSIDE the WFC domain so summit & basin
  // converge natively with ZERO post-WFC elevation teleports!
  for (let y = 0; y < levels; y++) {
    initDomains[idxOf(crownX, y, crownZ)] = [PROTO_WALL];
  }
  initDomains[idxOf(basinX, 0, basinZ)] = [PROTO_WALL];
  initDomains[idxOf(basinX, 1, basinZ)] = [PROTO_AIR];
  if (levels > 2) initDomains[idxOf(basinX, 2, basinZ)] = [PROTO_AIR];

  // On 5x5 courts, seed a second offset structural pier so skybridges can span open air between them!
  if (spanX >= 4) {
    const p2x = spanX - 1 - crownX;
    const p2z = Math.min(spanZ - 1, crownZ + rng.int(0, 1));
    if (p2x !== basinX || p2z !== basinZ) {
      const p2h = rng.int(4, Math.min(6, levels - 1));
      for (let y = 0; y <= p2h; y++) {
        initDomains[idxOf(p2x, y, p2z)] = [PROTO_WALL];
      }
    }
  }

  // Noise-driven module weights tuned for rich open 3D architecture across all 7 families
  // (keeping solid `wall` to structural piers while elevating arcades, bridges, stairs, loggias, buttresses & balconies).
  function protoWeight(id, pIdx) {
    const d = density[id];
    const { lx, y, lz } = neighbors[id];
    const mod = WFC_PROTOS[pIdx].module;
    const isExterior = lx === 0 || lx === spanX - 1 || lz === 0 || lz === spanZ - 1;
    if (mod === 'air') return (1.02 - d) * 1.24;
    if (mod === 'wall') return d * (y <= 1 ? 0.80 : 0.56);
    if (mod === 'arcade') return (d > 0.30 && y <= levels - 3) ? (1.16 + d * 0.68 + (isExterior ? 0.25 : 0)) : 0.16;
    if (mod === 'bridge') return (y >= 1 && y <= levels - 2) ? (1.38 + d * 0.72) : 0.22;
    if (mod === 'stair') return (d > 0.26 && y <= levels - 2) ? (1.42 + d * 0.70 + (isExterior ? 0.25 : 0)) : 0.18;
    if (mod === 'loggia') return (d > 0.28 && y >= 1) ? (1.40 + d * 0.72 + (isExterior ? 0.28 : 0)) : 0.18;
    if (mod === 'balcony') return d > 0.28 ? (1.08 + d * 0.68) : 0.24;
    if (mod === 'buttress') return (d > 0.28 && y <= 4) ? (1.32 + d * 0.68 + (isExterior ? 0.26 : 0)) : 0.16;
    return 0.1;
  }

  // 3. AC-3 propagation + min-entropy WFC collapse with backtracking.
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
      if (++backtracks > 400) return null;
    }
    return null;
  }

  let collapsed = solve(initDomains);
  if (!collapsed) {
    // Retry with relaxed summit+basin seed (unpinning secondary pier) if backtracking hit budget.
    const fallbackDomains = neighbors.map(({ lx, y, lz }, id) => {
      if (lx === crownX && lz === crownZ) return [PROTO_WALL];
      if (lx === basinX && lz === basinZ && y === 0) return [PROTO_WALL];
      if (lx === basinX && lz === basinZ && (y === 1 || y === 2)) return [PROTO_AIR];
      return initDomains[id].length === 1 ? [PROTO_AIR, PROTO_WALL] : initDomains[id];
    });
    backtracks = 0;
    collapsed = solve(fallbackDomains);
  }
  const chosen = collapsed
    ? collapsed.map((d) => d[0])
    : initDomains.map((_, id) => (neighbors[id].lx === crownX && neighbors[id].lz === crownZ ? PROTO_WALL : PROTO_AIR));

  // 4. Converge to the single largest 6-connected component AND iteratively repair/prune
  //    any voxel whose required socket neighbor was removed during pruning, guaranteeing
  //    100% strict 6-face socket satisfaction!
  let stabilized = false;
  let guard = 0;
  while (!stabilized && guard++ < 16) {
    stabilized = true;

    // 4a. Keep only the single largest 6-connected component (containing crown).
    const crownId = idxOf(crownX, 0, crownZ);
    const reachable = new Uint8Array(count);
    const q = [crownId];
    reachable[crownId] = 1;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      for (const { nb } of neighbors[cur].list) {
        if (chosen[nb] !== PROTO_AIR && !reachable[nb]) {
          reachable[nb] = 1;
          q.push(nb);
        }
      }
    }
    for (let i = 0; i < count; i++) {
      if (chosen[i] !== PROTO_AIR && !reachable[i]) {
        chosen[i] = PROTO_AIR;
        stabilized = false;
      }
    }

    // 4b. Verify every non-air voxel against COMPAT_TABLE; prune any invalid cell to AIR.
    for (let i = 0; i < count; i++) {
      const pi = chosen[i];
      if (pi === PROTO_AIR) continue;
      const { y, list } = neighbors[i];
      let valid = true;
      for (const { nb, dir } of list) {
        const pj = chosen[nb];
        if (!COMPAT_TABLE[pi][dir].has(pj)) {
          valid = false;
          break;
        }
      }
      // Also check out-of-bounds faces (treated as AIR except y===0 ground support).
      if (valid) {
        const presentDirs = new Set(list.map((e) => e.dir));
        for (const d of DIRS_3D) {
          if (presentDirs.has(d.dir)) continue;
          if (d.dir === 5 && y === 0 && NEEDS_SOLID_BELOW.has(WFC_PROTOS[pi].module)) continue;
          if (!socketsCompatible(WFC_PROTOS[pi].sockets[d.dir], SOCK.AIR)) {
            valid = false;
            break;
          }
        }
      }
      if (!valid) {
        chosen[i] = PROTO_AIR;
        stabilized = false;
      }
    }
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
        const proto = WFC_PROTOS[pIdx];

        let conn6 = 0;
        for (const { nb, dir } of neighbors[id].list) {
          if (chosen[nb] !== PROTO_AIR) conn6 |= DIRS_3D[dir].bit;
        }
        if (y === 0 && NEEDS_SOLID_BELOW.has(proto.module)) {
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
        // Any exposed top surface (open sky OR >= 2 levels of clear headroom) is emitted so
        // playable terraces AND sloped structural buttresses all appear in the 3D scene.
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
 * converged WFC `module` (`wall`, `balcony`, `buttress`, `arcade`, `bridge`, `loggia`).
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
    if (v.y === 0 && NEEDS_SOLID_BELOW.has(v.module)) {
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
