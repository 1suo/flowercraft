import { DeterministicRng } from '../flower/determinism.js';
import { fbm3D } from './noise.js';
import { MAX_ELEVATION } from './blocks.js';

/**
 * 6-axis 3D neighbor directions (matching CARDINAL_DIRS 0..3 plus +Y=4, -Y=5).
 * Bitmask layout: N=1, E=2, S=4, W=8, UP=16, DOWN=32.
 */
export const DIRS_3D = Object.freeze([
  { dir: 0, name: 'N', dx: 0, dy: 0, dz: -1, opp: 2, bit: 1 },
  { dir: 1, name: 'E', dx: 1, dy: 0, dz: 0, opp: 3, bit: 2 },
  { dir: 2, name: 'S', dx: 0, dy: 0, dz: 1, opp: 0, bit: 4 },
  { dir: 3, name: 'W', dx: -1, dy: 0, dz: 0, opp: 1, bit: 8 },
  { dir: 4, name: 'UP', dx: 0, dy: 1, dz: 0, opp: 5, bit: 16 },
  { dir: 5, name: 'DOWN', dx: 0, dy: -1, dz: 0, opp: 4, bit: 32 },
]);

export const BIT_N = 1;
export const BIT_E = 2;
export const BIT_S = 4;
export const BIT_W = 8;
export const BIT_UP = 16;
export const BIT_DOWN = 32;

/**
 * Explicit 6-face Connection Profiles (Contracts).
 *
 * Every prototype declares a typed profile on each of its 6 faces.
 * Crucially, `EMPTY` (air) and `OPEN_AIR` (a block's open/uncovered face) ONLY
 * contract with each other — never silently colliding with solid walls or unhandled edges.
 */
export const PROFILE = Object.freeze({
  EMPTY: 'empty',                 // True empty air voxel face
  OPEN_AIR: 'open_air',           // Open/exposed block face that strictly requires EMPTY air neighbor
  SOLID_WALL: 'solid_wall',       // Full-width load-bearing stone wall face
  WALL_MOUNT: 'wall_mount',       // Hanging deck/balcony/bridge corbel or abutment mounting strictly into SOLID_WALL
  ARCH_PASS: 'arch_pass',         // Vaulted arcade face (pairs with EMPTY->arch portal, ARCH_PASS->vault, SOLID_WALL->pilaster respond)
  STAIR_UP: 'stair_up',           // Stair uphill riser face (strictly into SOLID_WALL with landing collar)
  STAIR_SIDE: 'stair_side',       // Stair flank face (pairs with EMPTY->balustrade or SOLID_WALL->flush stringer)
  BUTTRESS_BACK: 'buttress_back', // Flying buttress face bracing strictly into SOLID_WALL
  LOGGIA_BACK: 'loggia_back',     // Colonnaded loggia back screen anchoring strictly into SOLID_WALL
  ROOF_WALL: 'roof_wall',         // Top (+Y) of load-bearing wall (supports any grounded module or EMPTY sky)
  ROOF_ARCADE: 'roof_arcade',     // Top (+Y) of arcade (supports wall or EMPTY sky, NEVER another arcade!)
  ROOF_OPEN: 'roof_open',         // Top (+Y) requiring strict EMPTY headroom (hanging deck, stair, buttress, loggia)
  FLOOR_WALL: 'floor_wall',       // Bottom (-Y) of wall (rests on ROOF_WALL, ROOF_ARCADE, or y=0 ground)
  FLOOR_WALL_ONLY: 'floor_wall_only', // Bottom (-Y) requiring strictly ROOF_WALL (or y=0 ground): arcade, stair, buttress, loggia
  UNDERSIDE_OPEN: 'underside_open',   // Bottom (-Y) requiring strict EMPTY cantilever void: hanging balcony & skybridge
});

// Keep legacy alias `SOCK` exported for backwards compatibility with any caller/test importing it.
export const SOCK = PROFILE;

/**
 * Symmetric Connection Profile Contract Table.
 * Every allowed pair `(profileA, profileB)` is explicitly contracted here and handled
 * in `terraceMesh.js` either as a flush profile match or a generated architectural connector.
 */
export const PROFILE_CONTRACTS = Object.freeze({
  [PROFILE.EMPTY]: new Set([
    PROFILE.EMPTY,
    PROFILE.OPEN_AIR,
    PROFILE.SOLID_WALL,
    PROFILE.ARCH_PASS,
    PROFILE.STAIR_SIDE,
    PROFILE.ROOF_WALL,
    PROFILE.ROOF_ARCADE,
    PROFILE.ROOF_OPEN,
    PROFILE.UNDERSIDE_OPEN,
  ]),
  [PROFILE.OPEN_AIR]: new Set([PROFILE.EMPTY]),
  [PROFILE.SOLID_WALL]: new Set([
    PROFILE.EMPTY,
    PROFILE.SOLID_WALL,
    PROFILE.WALL_MOUNT,
    PROFILE.ARCH_PASS,
    PROFILE.STAIR_UP,
    PROFILE.STAIR_SIDE,
    PROFILE.BUTTRESS_BACK,
    PROFILE.LOGGIA_BACK,
  ]),
  [PROFILE.WALL_MOUNT]: new Set([PROFILE.SOLID_WALL]),
  [PROFILE.ARCH_PASS]: new Set([PROFILE.EMPTY, PROFILE.ARCH_PASS, PROFILE.SOLID_WALL, PROFILE.STAIR_UP, PROFILE.STAIR_SIDE]),
  [PROFILE.STAIR_UP]: new Set([PROFILE.SOLID_WALL, PROFILE.ARCH_PASS]),
  [PROFILE.STAIR_SIDE]: new Set([PROFILE.EMPTY, PROFILE.SOLID_WALL, PROFILE.ARCH_PASS]),
  [PROFILE.BUTTRESS_BACK]: new Set([PROFILE.SOLID_WALL]),
  [PROFILE.LOGGIA_BACK]: new Set([PROFILE.SOLID_WALL]),
  [PROFILE.ROOF_WALL]: new Set([PROFILE.EMPTY, PROFILE.FLOOR_WALL, PROFILE.FLOOR_WALL_ONLY]),
  [PROFILE.ROOF_ARCADE]: new Set([PROFILE.EMPTY, PROFILE.FLOOR_WALL]),
  [PROFILE.ROOF_OPEN]: new Set([PROFILE.EMPTY]),
  [PROFILE.FLOOR_WALL]: new Set([PROFILE.ROOF_WALL, PROFILE.ROOF_ARCADE]),
  [PROFILE.FLOOR_WALL_ONLY]: new Set([PROFILE.ROOF_WALL]),
  [PROFILE.UNDERSIDE_OPEN]: new Set([PROFILE.EMPTY]),
});

export function socketsCompatible(a, b) {
  return Boolean(PROFILE_CONTRACTS[a]?.has(b) && PROFILE_CONTRACTS[b]?.has(a));
}

/**
 * Evaluates whether a prototype `proto` satisfies a 3D diagonal/offset pattern matcher.
 */
export function matchesPatternKind(proto, kind) {
  if (kind === 'air') return proto.module === 'air';
  if (kind === 'wall') return proto.module === 'wall';
  if (kind === 'solid') return proto.module !== 'air';
  return false;
}

/**
 * 25 strict 3D WFC prototypes driven purely by 6-face Connection Profiles + 3D Diagonal Patterns:
 *   0      : air
 *   1      : wall
 *   2..5   : hanging balcony (1-wall cantilever; 3 open air sides)
 *   6..9   : hanging corner balcony (2 adjacent walls; 2 open air sides)
 *   10..11 : hanging skybridge (2 opposite walls; 2 open arch sides)
 *   12     : arcade (vaulted gallery; never stacks on arcade, never mounts balcony)
 *   13..16 : buttress (sloped brace; 3 open air sides + diagonal upper wall pattern)
 *   17..20 : loggia (colonnaded pavilion; 3 open air sides)
 *   21..24 : stair (3D stepped flight + 3D diagonal uphill landing & downhill entry patterns)
 */
function buildPrototypes() {
  const protos = [];
  // 0: Air
  protos.push({
    id: 'air',
    module: 'air',
    blockClass: 'air',
    facing: 0,
    mountMask: 0,
    sockets: [PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY],
    pattern: [],
  });
  // 1: Solid Load-Bearing Wall
  protos.push({
    id: 'wall',
    module: 'wall',
    blockClass: 'wall',
    facing: 0,
    mountMask: 0,
    sockets: [
      PROFILE.SOLID_WALL, PROFILE.SOLID_WALL, PROFILE.SOLID_WALL, PROFILE.SOLID_WALL,
      PROFILE.ROOF_WALL, PROFILE.FLOOR_WALL,
    ],
    pattern: [],
  });
  // 2..5: Hanging Block -> 1-wall Cantilevered Balcony (1 WALL_MOUNT + 3 strict OPEN_AIR)
  for (let dir = 0; dir < 4; dir++) {
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[dir] = PROFILE.WALL_MOUNT;
    protos.push({
      id: `balcony_${dir}`,
      module: 'balcony',
      blockClass: 'hanging',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: [],
    });
  }
  // 6..9: Hanging Block -> 2-adjacent-wall Corner Balcony (2 WALL_MOUNT + 2 strict OPEN_AIR)
  for (let dir = 0; dir < 4; dir++) {
    const dir2 = (dir + 1) & 3;
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[dir] = PROFILE.WALL_MOUNT;
    h[dir2] = PROFILE.WALL_MOUNT;
    protos.push({
      id: `balcony_corner_${dir}`,
      module: 'balcony',
      blockClass: 'hanging',
      facing: dir,
      mountMask: (1 << dir) | (1 << dir2),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: [],
    });
  }
  // 10..11: Hanging Block -> 2-opposite-wall Arched Skybridge (2 opposite WALL_MOUNT + 2 strict OPEN_AIR)
  for (let axis = 0; axis < 2; axis++) {
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[axis] = PROFILE.WALL_MOUNT;
    h[axis + 2] = PROFILE.WALL_MOUNT;
    protos.push({
      id: `bridge_${axis}`,
      module: 'bridge',
      blockClass: 'hanging',
      facing: axis,
      mountMask: (1 << axis) | (1 << (axis + 2)),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: [],
    });
  }
  // 12..15: Vaulted Arcade (4 orientations: at least 1 strict OPEN_AIR exterior portal face so an arcade is NEVER buried!)
  for (let dir = 0; dir < 4; dir++) {
    const h = [PROFILE.ARCH_PASS, PROFILE.ARCH_PASS, PROFILE.ARCH_PASS, PROFILE.ARCH_PASS];
    h[dir] = PROFILE.OPEN_AIR;
    protos.push({
      id: `arcade_${dir}`,
      module: 'arcade',
      blockClass: 'arcade',
      facing: dir,
      mountMask: 0,
      sockets: [...h, PROFILE.ROOF_ARCADE, PROFILE.FLOOR_WALL_ONLY],
      pattern: [],
    });
  }
  // 16..19: Flying Buttress (braces wall on `dir`, front `opp` strictly OPEN_AIR, flanks STAIR_SIDE, + diagonal upper wall pattern)
  for (let dir = 0; dir < 4; dir++) {
    const d = DIRS_3D[dir];
    const h = [PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE];
    h[dir] = PROFILE.BUTTRESS_BACK;
    h[d.opp] = PROFILE.OPEN_AIR;
    protos.push({
      id: `buttress_${dir}`,
      module: 'buttress',
      blockClass: 'buttress',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.FLOOR_WALL_ONLY],
      // 3D diagonal pattern: the braced wall must continue upward at (dx, +1, dz)!
      pattern: [
        { dx: d.dx, dy: 1, dz: d.dz, match: 'wall', label: 'braced_upper_wall' },
      ],
    });
  }
  // 17..20: Colonnaded Loggia (backed against wall on `dir`, 3 strict OPEN_AIR panoramic sides)
  for (let dir = 0; dir < 4; dir++) {
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[dir] = PROFILE.LOGGIA_BACK;
    protos.push({
      id: `loggia_${dir}`,
      module: 'loggia',
      blockClass: 'loggia',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.FLOOR_WALL_ONLY],
      pattern: [],
    });
  }
  // 21..24: 3D Stepped Staircase with full 3D diagonal landing & entry pattern constraints!
  for (let dir = 0; dir < 4; dir++) {
    const d = DIRS_3D[dir];
    const opp = DIRS_3D[d.opp];
    const h = [PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE, PROFILE.STAIR_SIDE];
    h[dir] = PROFILE.STAIR_UP;
    h[d.opp] = PROFILE.OPEN_AIR;
    protos.push({
      id: `stair_${dir}`,
      module: 'stair',
      blockClass: 'stair',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.FLOOR_WALL],
      // 3D diagonal pattern constraints:
      // 1) Uphill landing headroom (dx, +1, dz) MUST be air so top step opens onto a walkable terrace!
      // 2) Downhill entry floor (-dx, -1, -dz) MUST be solid (or y=0 ground) so bottom step never drops into a cliff!
      pattern: [
        { dx: d.dx, dy: 1, dz: d.dz, match: 'air', label: 'uphill_landing_clear' },
        { dx: opp.dx, dy: -1, dz: opp.dz, match: 'solid', label: 'downhill_entry_floor' },
      ],
    });
  }
  return protos;
}

export const WFC_PROTOS = Object.freeze(buildPrototypes());
const PROTO_AIR = 0;
const PROTO_WALL = 1;
const PROTO_BALCONIES = [2, 3, 4, 5];
const PROTO_CORNER_BALCONIES = [6, 7, 8, 9];
const PROTO_BRIDGES = [10, 11];
const PROTO_ARCADES = [12, 13, 14, 15];
const PROTO_BUTTRESSES = [16, 17, 18, 19];
const PROTO_LOGGIAS = [20, 21, 22, 23];
const PROTO_STAIRS = [24, 25, 26, 27];

const NEEDS_SOLID_BELOW = new Set(['wall', 'arcade', 'buttress', 'loggia', 'stair']);

/**
 * Pure Profile-Contract 6-direction compatibility matrix (zero ad-hoc module hacks!).
 * Two prototypes `(pa, pb)` are compatible along `dir` iff `PROFILE_CONTRACTS` allows
 * `(pa.sockets[dir], pb.sockets[opp])`.
 */
export const COMPAT_TABLE = WFC_PROTOS.map((pa) =>
  DIRS_3D.map((d) => {
    const allowed = [];
    for (let j = 0; j < WFC_PROTOS.length; j++) {
      const pb = WFC_PROTOS[j];
      if (socketsCompatible(pa.sockets[d.dir], pb.sockets[d.opp])) {
        allowed.push(j);
      }
    }
    return new Set(allowed);
  }),
);

/**
 * Verifies BOTH:
 * 1) Strict 6-face Profile Contract compatibility for every voxel and out-of-bounds face.
 * 2) Strict 3D diagonal/offset `pattern` constraints (stair uphill landing, downhill floor/headroom, buttress upper wall).
 */
export function verify3DWfcConvergence(voxels) {
  const byKey = new Map();
  for (const v of voxels) byKey.set(`${v.x},${v.y},${v.z}`, v);

  const findProto = (v) => {
    if (v.protoId) {
      const exact = WFC_PROTOS.find((p) => p.id === v.protoId);
      if (exact) return exact;
    }
    if (v.module === 'balcony' && typeof v.mountMask === 'number') {
      const exact = WFC_PROTOS.find((p) => p.module === 'balcony' && p.mountMask === v.mountMask);
      if (exact) return exact;
    }
    return WFC_PROTOS.find((p) => p.module === v.module && p.facing === (v.facing || 0)) || WFC_PROTOS[PROTO_WALL];
  };

  const violations = [];
  for (const v of voxels) {
    const pa = findProto(v);
    const pi = WFC_PROTOS.indexOf(pa);

    // 1. Check all 6 orthogonal faces against PROFILE_CONTRACTS
    for (const d of DIRS_3D) {
      const nx = v.x + d.dx;
      const ny = v.y + d.dy;
      const nz = v.z + d.dz;
      const nb = byKey.get(`${nx},${ny},${nz}`);
      if (!nb) {
        if (d.dir === 5 && v.y === 0 && NEEDS_SOLID_BELOW.has(v.module)) continue;
        if (!socketsCompatible(pa.sockets[d.dir], PROFILE.EMPTY)) {
          violations.push({ at: `${v.x},${v.y},${v.z}`, proto: pa.id, dir: d.dir, reason: 'open_required_profile' });
        }
        continue;
      }
      const pb = findProto(nb);
      const pj = WFC_PROTOS.indexOf(pb);
      if (!COMPAT_TABLE[pi][d.dir].has(pj)) {
        violations.push({
          at: `${v.x},${v.y},${v.z}`,
          proto: pa.id,
          nb: `${nb.x},${nb.y},${nb.z}`,
          nbProto: pb.id,
          dir: d.dir,
          reason: 'incompatible_profile_pair',
        });
      }
    }

    // 2. Check all 3D diagonal/offset pattern constraints
    for (const pat of pa.pattern || []) {
      const tx = v.x + pat.dx;
      const ty = v.y + pat.dy;
      const tz = v.z + pat.dz;
      if (ty < 0 && pat.match === 'solid') continue; // y=0 ground plane satisfies solid floor
      const nb = byKey.get(`${tx},${ty},${tz}`);
      const nbProto = nb ? findProto(nb) : WFC_PROTOS[PROTO_AIR];
      if (!matchesPatternKind(nbProto, pat.match)) {
        violations.push({
          at: `${v.x},${v.y},${v.z}`,
          proto: pa.id,
          target: `${tx},${ty},${tz}`,
          targetProto: nbProto.id,
          rule: pat.label,
          reason: 'diagonal_pattern_violation',
        });
      }
    }
  }
  return violations;
}

/**
 * Generates a strictly converged 3D architectural WFC structure across `(x, y, z)` driven by:
 * 1) Multi-pier 3D fBm density field with open-air canyon carving
 * 2) 2-pass 3D Cellular Automata macro-shaping (`B456/S23456`)
 * 3) AC-3 WFC solver over 6-face Connection Profiles AND 3D diagonal pattern constraints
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

  // 1b. Two-pass 3D Cellular Automata macro-shaping (`B456/S23456`) on the density field.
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

  // 2. Build 6-neighbor adjacency table + reverse 3D diagonal pattern watcher table.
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

  // Precompute boundary-legal initial WFC domains (checking both 6-face bounds AND diagonal pattern bounds!).
  const initDomains = neighbors.map(({ lx, y, lz }) => {
    const dom = [PROTO_AIR, PROTO_WALL];
    const checkProtoBounds = (pIdx) => {
      const proto = WFC_PROTOS[pIdx];
      // Check 6 orthogonal faces against out-of-bounds EMPTY
      for (const d of DIRS_3D) {
        const nx = lx + d.dx;
        const ny = y + d.dy;
        const nz = lz + d.dz;
        if (inLocal(nx, ny, nz)) continue;
        if (d.dir === 5 && y === 0 && NEEDS_SOLID_BELOW.has(proto.module)) continue;
        if (!socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY)) return false;
      }
      // Check 3D diagonal pattern constraints against out-of-bounds
      for (const pat of proto.pattern) {
        const tx = lx + pat.dx;
        const ty = y + pat.dy;
        const tz = lz + pat.dz;
        if (inLocal(tx, ty, tz)) continue;
        if (ty < 0 && pat.match === 'solid') continue; // y=0 ground plane
        if (pat.match !== 'air') return false;
      }
      return true;
    };

    if (y >= 1) {
      for (const b of PROTO_BALCONIES) if (checkProtoBounds(b)) dom.push(b);
      for (const cb of PROTO_CORNER_BALCONIES) if (checkProtoBounds(cb)) dom.push(cb);
      for (const br of PROTO_BRIDGES) if (checkProtoBounds(br)) dom.push(br);
    }
    if (y <= 4) {
      for (const bt of PROTO_BUTTRESSES) if (checkProtoBounds(bt)) dom.push(bt);
    }
    if (y <= levels - 3) {
      for (const ar of PROTO_ARCADES) if (checkProtoBounds(ar)) dom.push(ar);
    }
    if (y >= 1 && y <= levels - 2) {
      for (const lg of PROTO_LOGGIAS) if (checkProtoBounds(lg)) dom.push(lg);
    }
    if (y <= levels - 2) {
      for (const st of PROTO_STAIRS) if (checkProtoBounds(st)) dom.push(st);
    }
    return dom;
  });

  // Reverse index: when cell `t` narrows, which cells `i` have a diagonal pattern referencing `t`?
  const patternWatchers = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i++) {
    const { lx, y, lz } = neighbors[i];
    const seenTargets = new Set();
    for (const pIdx of initDomains[i]) {
      for (const pat of WFC_PROTOS[pIdx].pattern) {
        const tx = lx + pat.dx;
        const ty = y + pat.dy;
        const tz = lz + pat.dz;
        if (!inLocal(tx, ty, tz)) continue;
        const tid = idxOf(tx, ty, tz);
        if (!seenTargets.has(tid)) {
          seenTargets.add(tid);
          patternWatchers[tid].push(i);
        }
      }
    }
  }

  // Seed summit pier column & grounded basin inside WFC domains.
  for (let y = 0; y < levels; y++) {
    initDomains[idxOf(crownX, y, crownZ)] = [PROTO_WALL];
  }
  initDomains[idxOf(basinX, 0, basinZ)] = [PROTO_WALL];
  initDomains[idxOf(basinX, 1, basinZ)] = [PROTO_AIR];
  if (levels > 2) initDomains[idxOf(basinX, 2, basinZ)] = [PROTO_AIR];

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

  function protoWeight(id, pIdx) {
    const d = density[id];
    const { lx, y, lz } = neighbors[id];
    const proto = WFC_PROTOS[pIdx];
    const mod = proto.module;
    const isExterior = lx === 0 || lx === spanX - 1 || lz === 0 || lz === spanZ - 1;
    if (mod === 'air') return (1.02 - d) * 1.22;
    if (mod === 'wall') return d * (y <= 1 ? 0.80 : 0.56);
    if (mod === 'arcade') return (d > 0.30 && y <= levels - 3) ? (1.16 + d * 0.68 + (isExterior ? 0.24 : 0)) : 0.16;
    if (mod === 'bridge') return (y >= 1 && y <= levels - 2) ? (1.42 + d * 0.72) : 0.22;
    if (mod === 'stair') return (d > 0.10 && y <= levels - 2) ? (4.4 + d * 0.72 + (isExterior ? 0.85 : 0)) : 0.55;
    if (mod === 'loggia') return (d > 0.28 && y >= 1) ? (1.42 + d * 0.70 + (isExterior ? 0.26 : 0)) : 0.18;
    if (mod === 'balcony') {
      const cornerBonus = proto.id.startsWith('balcony_corner') ? 0.18 : 0;
      return d > 0.26 ? (1.12 + d * 0.68 + cornerBonus) : 0.24;
    }
    if (mod === 'buttress') return (d > 0.14 && y <= 4) ? (2.55 + d * 0.72 + (isExterior ? 0.55 : 0)) : 0.32;
    return 0.1;
  }

  // 3. AC-3 propagation over BOTH 6-face Profile Contracts AND 3D diagonal pattern constraints!
  function propagate(wave) {
    const queue = [];
    const inQueue = new Uint8Array(count);
    const enqueue = (idx) => {
      if (!inQueue[idx]) {
        inQueue[idx] = 1;
        queue.push(idx);
      }
    };
    for (let i = 0; i < count; i++) enqueue(i);

    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      inQueue[i] = 0;
      const domI = wave[i];
      const { lx, y, lz, list } = neighbors[i];

      // 3a. 6-face Profile Contract arc propagation
      for (const { nb, dir } of list) {
        const domJ = wave[nb];
        const filtered = domJ.filter((pj) => domI.some((pi) => COMPAT_TABLE[pi][dir].has(pj)));
        if (filtered.length === 0) return false;
        if (filtered.length < domJ.length) {
          wave[nb] = filtered;
          enqueue(nb);
          for (const wIdx of patternWatchers[nb]) enqueue(wIdx);
        }
      }

      // 3b. Forward 3D diagonal pattern propagation:
      //     (1) prune any `pi` in `wave[i]` whose diagonal target currently has NO matching prototype;
      //     (2) if `wave[i]` is collapsed to a single prototype `[pi]`, enforce its diagonal targets!
      const keptI = domI.filter((pi) => {
        const pats = WFC_PROTOS[pi].pattern;
        if (pats.length === 0) return true;
        for (const pat of pats) {
          const tx = lx + pat.dx;
          const ty = y + pat.dy;
          const tz = lz + pat.dz;
          if (!inLocal(tx, ty, tz)) continue;
          const tid = idxOf(tx, ty, tz);
          if (!wave[tid].some((pt) => matchesPatternKind(WFC_PROTOS[pt], pat.match))) {
            return false;
          }
        }
        return true;
      });
      if (keptI.length === 0) return false;
      if (keptI.length < domI.length) {
        wave[i] = keptI;
        enqueue(i);
        for (const wIdx of patternWatchers[i]) enqueue(wIdx);
      }

      const activeDomI = wave[i];
      if (activeDomI.length === 1) {
        const pats = WFC_PROTOS[activeDomI[0]].pattern;
        for (const pat of pats) {
          const tx = lx + pat.dx;
          const ty = y + pat.dy;
          const tz = lz + pat.dz;
          if (!inLocal(tx, ty, tz)) continue;
          const tid = idxOf(tx, ty, tz);
          const domT = wave[tid];
          const filteredT = domT.filter((pt) => matchesPatternKind(WFC_PROTOS[pt], pat.match));
          if (filteredT.length === 0) return false;
          if (filteredT.length < domT.length) {
            wave[tid] = filteredT;
            enqueue(tid);
            for (const wIdx of patternWatchers[tid]) enqueue(wIdx);
          }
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
      if (++backtracks > 450) return null;
    }
    return null;
  }

  let collapsed = solve(initDomains);
  if (!collapsed) {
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

  // 4. Converge to the single largest 6-connected component AND iteratively verify
  //    BOTH 6-face Profile Contracts AND 3D diagonal pattern constraints!
  let stabilized = false;
  let guard = 0;
  while (!stabilized && guard++ < 20) {
    stabilized = true;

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

    for (let i = 0; i < count; i++) {
      const pi = chosen[i];
      if (pi === PROTO_AIR) continue;
      const proto = WFC_PROTOS[pi];
      const { lx, y, lz, list } = neighbors[i];
      let valid = true;

      for (const { nb, dir } of list) {
        if (!COMPAT_TABLE[pi][dir].has(chosen[nb])) {
          valid = false;
          break;
        }
      }
      if (valid) {
        const presentDirs = new Set(list.map((e) => e.dir));
        for (const d of DIRS_3D) {
          if (presentDirs.has(d.dir)) continue;
          if (d.dir === 5 && y === 0 && NEEDS_SOLID_BELOW.has(proto.module)) continue;
          if (!socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY)) {
            valid = false;
            break;
          }
        }
      }
      if (valid && proto.pattern.length > 0) {
        for (const pat of proto.pattern) {
          const tx = lx + pat.dx;
          const ty = y + pat.dy;
          const tz = lz + pat.dz;
          if (ty < 0 && pat.match === 'solid') continue;
          const nbProto = inLocal(tx, ty, tz) ? WFC_PROTOS[chosen[idxOf(tx, ty, tz)]] : WFC_PROTOS[PROTO_AIR];
          if (!matchesPatternKind(nbProto, pat.match)) {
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

  // 5. Emit converged 3D voxels with exact protoId, mountMask, 6-face profiles, conn6, and cap6.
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
          protoId: proto.id,
          kind: proto.module,
          module: proto.module,
          blockClass: proto.blockClass,
          facing: proto.facing,
          mountMask: proto.mountMask,
          sockets: proto.sockets,
          conn6,
          cap6,
          airAbove,
          isTopOfColumn,
        };
        voxels.push(voxel);

        const colIdx = lz * spanX + lx;
        if (y > topElevation[colIdx]) topElevation[colIdx] = y;
        if (isTopOfColumn || airAbove >= 2) {
          playableSurfaces.push(voxel);
        }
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
 * converged WFC `module` and `protoId`.
 */
export function sync3DVoxelsWithTiles(voxels, tiles, size = 7, levels = MAX_ELEVATION + 1) {
  const occupied = new Map();
  const keyOf = (x, y, z) => `${x},${y},${z}`;

  for (const v of voxels || []) {
    occupied.set(keyOf(v.x, v.y, v.z), {
      x: v.x,
      y: v.y,
      z: v.z,
      protoId: v.protoId || null,
      module: v.module || v.kind || 'wall',
      facing: v.facing || 0,
      mountMask: v.mountMask || 0,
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
        protoId: t.protoId || null,
        module: t.voxelKind || 'wall',
        facing: t.facing || 0,
        mountMask: t.mountMask || 0,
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
      protoId: v.protoId,
      kind: v.module,
      module: v.module,
      facing: v.facing,
      mountMask: v.mountMask,
      conn6,
      cap6,
    });
  }
  out.sort((a, b) => (a.z - b.z) || (a.x - b.x) || (a.y - b.y));
  return out;
}
