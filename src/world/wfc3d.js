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
 * Every prototype declares a typed profile on each of its 6 faces:
 * - `EMPTY` / `OPEN_AIR`: strictly empty air only (zero unhandled collisions).
 * - `DECK_SPAN`: chainable floating hanging-platform / skybridge edge (connects flush to
 *   another `DECK_SPAN` OR anchors into `SOLID_WALL` / `ARCH_PASS`!).
 * - `COLUMN_TOP` / `COLUMN_SHAFT` / `COLUMN_BASE`: top-down colonnade dictation!
 *   An `arcade` sits at the TOP (`-Y = COLUMN_TOP`) and dictates `column` shafts downwards
 *   (`+Y = COLUMN_SHAFT`, `-Y = COLUMN_BASE` -> another `column`, `wall`, or `y=0` ground).
 *   A `column` NEVER stands bare topped by `EMPTY` air!
 */
export const PROFILE = Object.freeze({
  EMPTY: 'empty',
  OPEN_AIR: 'open_air',
  SOLID_WALL: 'solid_wall',
  WALL_MOUNT: 'wall_mount',
  DECK_SPAN: 'deck_span',
  ARCH_PASS: 'arch_pass',
  COL_OPEN: 'col_open',
  STAIR_UP: 'stair_up',
  STAIR_SIDE: 'stair_side',
  BUTTRESS_BACK: 'buttress_back',
  LOGGIA_BACK: 'loggia_back',
  ROOF_WALL: 'roof_wall',
  ROOF_ARCADE: 'roof_arcade',
  ROOF_OPEN: 'roof_open',
  FLOOR_WALL: 'floor_wall',
  FLOOR_WALL_ONLY: 'floor_wall_only',
  COLUMN_TOP: 'column_top',       // -Y of arcade: dictates column (or wall/ground) below!
  COLUMN_SHAFT: 'column_shaft',   // +Y of column: accepts ONLY arcade or another column above!
  COLUMN_BASE: 'column_base',     // -Y of column: rests on another column, wall, or y=0 ground!
  STAIR_BASE: 'stair_base',       // -Y of stair: can rest on ground/wall/arcade OR span open EMPTY air!
  UNDERSIDE_OPEN: 'underside_open',
});

export const SOCK = PROFILE;

/**
 * Symmetric Connection Profile Contract Table.
 */
export const PROFILE_CONTRACTS = Object.freeze({
  [PROFILE.EMPTY]: new Set([
    PROFILE.EMPTY,
    PROFILE.OPEN_AIR,
    PROFILE.SOLID_WALL,
    PROFILE.ARCH_PASS,
    PROFILE.COL_OPEN,
    PROFILE.STAIR_SIDE,
    PROFILE.ROOF_WALL,
    PROFILE.ROOF_ARCADE,
    PROFILE.ROOF_OPEN,
    PROFILE.STAIR_BASE,
    PROFILE.UNDERSIDE_OPEN,
  ]),
  [PROFILE.OPEN_AIR]: new Set([PROFILE.EMPTY]),
  [PROFILE.SOLID_WALL]: new Set([
    PROFILE.EMPTY,
    PROFILE.SOLID_WALL,
    PROFILE.WALL_MOUNT,
    PROFILE.DECK_SPAN,
    PROFILE.ARCH_PASS,
    PROFILE.COL_OPEN,
    PROFILE.STAIR_UP,
    PROFILE.STAIR_SIDE,
    PROFILE.BUTTRESS_BACK,
    PROFILE.LOGGIA_BACK,
  ]),
  [PROFILE.WALL_MOUNT]: new Set([PROFILE.SOLID_WALL]),
  [PROFILE.DECK_SPAN]: new Set([PROFILE.DECK_SPAN, PROFILE.SOLID_WALL, PROFILE.STAIR_UP]),
  [PROFILE.ARCH_PASS]: new Set([
    PROFILE.EMPTY,
    PROFILE.ARCH_PASS,
    PROFILE.SOLID_WALL,
    PROFILE.STAIR_UP,
    PROFILE.STAIR_SIDE,
  ]),
  [PROFILE.COL_OPEN]: new Set([PROFILE.EMPTY, PROFILE.COL_OPEN, PROFILE.SOLID_WALL]),
  [PROFILE.STAIR_UP]: new Set([PROFILE.SOLID_WALL, PROFILE.ARCH_PASS, PROFILE.DECK_SPAN]),
  [PROFILE.STAIR_SIDE]: new Set([PROFILE.EMPTY, PROFILE.SOLID_WALL, PROFILE.ARCH_PASS]),
  [PROFILE.BUTTRESS_BACK]: new Set([PROFILE.SOLID_WALL]),
  [PROFILE.LOGGIA_BACK]: new Set([PROFILE.SOLID_WALL]),
  // Vertical contracts
  [PROFILE.ROOF_WALL]: new Set([PROFILE.EMPTY, PROFILE.FLOOR_WALL, PROFILE.FLOOR_WALL_ONLY, PROFILE.COLUMN_TOP, PROFILE.COLUMN_BASE, PROFILE.STAIR_BASE]),
  [PROFILE.ROOF_ARCADE]: new Set([PROFILE.EMPTY, PROFILE.FLOOR_WALL, PROFILE.STAIR_BASE]),
  [PROFILE.ROOF_OPEN]: new Set([PROFILE.EMPTY]),
  [PROFILE.FLOOR_WALL]: new Set([PROFILE.ROOF_WALL, PROFILE.ROOF_ARCADE]),
  [PROFILE.FLOOR_WALL_ONLY]: new Set([PROFILE.ROOF_WALL]),
  [PROFILE.COLUMN_TOP]: new Set([PROFILE.COLUMN_SHAFT, PROFILE.ROOF_WALL]),
  [PROFILE.COLUMN_SHAFT]: new Set([PROFILE.COLUMN_TOP, PROFILE.COLUMN_BASE]),
  [PROFILE.COLUMN_BASE]: new Set([PROFILE.COLUMN_SHAFT, PROFILE.ROOF_WALL]),
  [PROFILE.STAIR_BASE]: new Set([PROFILE.EMPTY, PROFILE.ROOF_WALL, PROFILE.ROOF_ARCADE]),
  [PROFILE.UNDERSIDE_OPEN]: new Set([PROFILE.EMPTY]),
});

export function socketsCompatible(a, b) {
  return Boolean(PROFILE_CONTRACTS[a]?.has(b) && PROFILE_CONTRACTS[b]?.has(a));
}

export function matchesPatternKind(proto, kind) {
  if (kind === 'air') return proto.module === 'air';
  if (kind === 'wall') return proto.module === 'wall';
  if (kind === 'not_arcade') return proto.module !== 'arcade';
  if (kind === 'walkable') return ['wall', 'arcade', 'platform', 'balcony', 'loggia'].includes(proto.module);
  if (kind === 'solid') return proto.module !== 'air';
  return false;
}

/**
 * 37 strict 3D WFC prototypes driven purely by 6-face Connection Profiles + 3D Diagonal Patterns:
 *   0      : air
 *   1      : wall (load-bearing pier)
 *   2      : column (open 4-shaft colonnade bay dictated downwards by arcade!)
 *   3..6   : hanging balcony (1-wall cantilever; 3 open air sides)
 *   7..10  : hanging corner balcony (2 adjacent walls; 2 open air sides)
 *   11..12 : hanging skybridge (2 opposite DECK_SPAN; chainable into multi-tile spans!)
 *   13..16 : hanging floating L-platform (2 adjacent DECK_SPAN; forms floating corners & plazas!)
 *   17..20 : hanging floating T-platform (3 DECK_SPAN; forms branching aerial decks!)
 *   21..24 : arcade (top vaulted arch header; dictates `column` downwards, >=1 OPEN_AIR face)
 *   25..28 : buttress (sloped brace + diagonal upper wall pattern)
 *   29..32 : loggia (colonnaded panoramic pavilion; 3 OPEN_AIR sides)
 *   33..36 : stair (3D stepped flight + diagonal uphill landing & downhill floor patterns)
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
  // 2: Open Monumental Column Bay (dictated downwards by `arcade` or another `column` above!)
  protos.push({
    id: 'column',
    module: 'column',
    blockClass: 'column',
    facing: 0,
    mountMask: 0,
    sockets: [
      PROFILE.COL_OPEN, PROFILE.COL_OPEN, PROFILE.COL_OPEN, PROFILE.COL_OPEN,
      PROFILE.COLUMN_SHAFT, PROFILE.COLUMN_BASE,
    ],
    pattern: [],
  });
  const deckHeadroom2 = [{ dx: 0, dy: 2, dz: 0, match: 'air', label: 'deck_headroom2' }];
  // 3..6: Hanging Block -> 1-wall Cantilevered Balcony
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
      pattern: deckHeadroom2,
    });
  }
  // 7..10: Hanging Block -> 2-adjacent-wall Corner Balcony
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
      pattern: deckHeadroom2,
    });
  }
  // 11..12: Hanging Block -> Straight Floating Platform Span (2 opposite DECK_SPAN + 2 OPEN_AIR)
  for (let axis = 0; axis < 2; axis++) {
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[axis] = PROFILE.DECK_SPAN;
    h[axis + 2] = PROFILE.DECK_SPAN;
    protos.push({
      id: `platform_span_${axis}`,
      module: 'platform',
      blockClass: 'hanging',
      facing: axis,
      mountMask: (1 << axis) | (1 << (axis + 2)),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: deckHeadroom2,
    });
  }
  // 13..16: Hanging Block -> Floating L-Platform (2 adjacent DECK_SPAN + 2 OPEN_AIR)
  for (let dir = 0; dir < 4; dir++) {
    const dir2 = (dir + 1) & 3;
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[dir] = PROFILE.DECK_SPAN;
    h[dir2] = PROFILE.DECK_SPAN;
    protos.push({
      id: `platform_l_${dir}`,
      module: 'platform',
      blockClass: 'hanging',
      facing: dir,
      mountMask: (1 << dir) | (1 << dir2),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: deckHeadroom2,
    });
  }
  // 17..20: Hanging Block -> Floating T-Platform (3 DECK_SPAN + 1 OPEN_AIR)
  for (let openDir = 0; openDir < 4; openDir++) {
    const h = [PROFILE.DECK_SPAN, PROFILE.DECK_SPAN, PROFILE.DECK_SPAN, PROFILE.DECK_SPAN];
    h[openDir] = PROFILE.OPEN_AIR;
    protos.push({
      id: `platform_t_${openDir}`,
      module: 'platform',
      blockClass: 'hanging',
      facing: openDir,
      mountMask: 0x0f ^ (1 << openDir),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.UNDERSIDE_OPEN],
      pattern: deckHeadroom2,
    });
  }
  // 21..24: Vaulted Arcade Header (dictates `column` downwards via COLUMN_TOP; >=1 OPEN_AIR portal!)
  for (let dir = 0; dir < 4; dir++) {
    const h = [PROFILE.ARCH_PASS, PROFILE.ARCH_PASS, PROFILE.ARCH_PASS, PROFILE.ARCH_PASS];
    h[dir] = PROFILE.OPEN_AIR;
    protos.push({
      id: `arcade_${dir}`,
      module: 'arcade',
      blockClass: 'arcade',
      facing: dir,
      mountMask: 0,
      sockets: [...h, PROFILE.ROOF_ARCADE, PROFILE.COLUMN_TOP],
      pattern: [
        { dx: 0, dy: 2, dz: 0, match: 'not_arcade', label: 'no_arcade_sandwich' },
      ],
    });
  }
  // 25..28: Flying Buttress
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
      pattern: [
        { dx: d.dx, dy: 1, dz: d.dz, match: 'wall', label: 'braced_upper_wall' },
      ],
    });
  }
  // 29..32: Colonnaded Loggia
  for (let dir = 0; dir < 4; dir++) {
    const h = [PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR, PROFILE.OPEN_AIR];
    h[dir] = PROFILE.LOGGIA_BACK;
    protos.push({
      id: `loggia_${dir}`,
      module: 'loggia',
      blockClass: 'loggia',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.FLOOR_WALL],
      pattern: deckHeadroom2,
    });
  }
  // 33..36: 3D Stepped Staircase with 3D diagonal landing & entry floor patterns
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
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.STAIR_BASE],
      // 3D diagonal pattern constraints (guaranteeing >= 2-block headroom on BOTH uphill & downhill landings!):
      // 1) Uphill landing (dx, +1, dz) & (dx, +2, dz) MUST be air -> guaranteed playable terrace!
      // 2) Downhill entry floor (-dx, -1, -dz) MUST be flat walkable surface (NEVER stair/buttress/column/cliff!)
      // 3) Downhill entry headroom (-dx, +1, -dz) MUST be air -> guaranteed playable terrace!
      pattern: [
        { dx: 0, dy: 2, dz: 0, match: 'air', label: 'stair_headroom2' },
        { dx: d.dx, dy: 1, dz: d.dz, match: 'air', label: 'uphill_landing_clear' },
        { dx: d.dx, dy: 2, dz: d.dz, match: 'air', label: 'uphill_landing_headroom2' },
        { dx: opp.dx, dy: -1, dz: opp.dz, match: 'walkable', label: 'downhill_entry_floor' },
        { dx: opp.dx, dy: 1, dz: opp.dz, match: 'air', label: 'downhill_entry_headroom' },
      ],
    });
  }
  return protos;
}

export const WFC_PROTOS = Object.freeze(buildPrototypes());
const PROTO_AIR = 0;
const PROTO_WALL = 1;
const PROTO_COLUMN = 2;
const PROTO_BALCONIES = [3, 4, 5, 6];
const PROTO_CORNER_BALCONIES = [7, 8, 9, 10];
const PROTO_BRIDGES = [11, 12];
const PROTO_PLATFORMS_L = [13, 14, 15, 16];
const PROTO_PLATFORMS_T = [17, 18, 19, 20];
const PROTO_ARCADES = [21, 22, 23, 24];
const PROTO_BUTTRESSES = [25, 26, 27, 28];
const PROTO_LOGGIAS = [29, 30, 31, 32];
const PROTO_STAIRS = [33, 34, 35, 36];

const NEEDS_SOLID_BELOW = new Set(['wall', 'column', 'arcade', 'buttress', 'loggia']);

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

export function verify3DWfcConvergence(voxels) {
  const byKey = new Map();
  for (const v of voxels) byKey.set(`${v.x},${v.y},${v.z}`, v);

  const findProto = (v) => {
    if (v.protoId) {
      const exact = WFC_PROTOS.find((p) => p.id === v.protoId);
      if (exact) return exact;
    }
    if ((v.module === 'balcony' || v.module === 'platform') && typeof v.mountMask === 'number') {
      const exact = WFC_PROTOS.find((p) => p.module === v.module && p.mountMask === v.mountMask);
      if (exact) return exact;
    }
    return WFC_PROTOS.find((p) => p.module === v.module && p.facing === (v.facing || 0)) || WFC_PROTOS[PROTO_WALL];
  };

  const violations = [];
  for (const v of voxels) {
    const pa = findProto(v);
    const pi = WFC_PROTOS.indexOf(pa);
    let expected = v.y === 0 && NEEDS_SOLID_BELOW.has(pa.module) ? BIT_DOWN : 0;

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
      expected |= d.bit;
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

    if ((v.conn6 != null && v.conn6 !== expected) || (v.cap6 != null && v.cap6 !== (63 ^ expected))) {
      violations.push({ at: `${v.x},${v.y},${v.z}`, reason: 'incorrect_face_masks', expected });
    }
    for (const pat of pa.pattern || []) {
      const tx = v.x + pat.dx;
      const ty = v.y + pat.dy;
      const tz = v.z + pat.dz;
      if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable')) continue;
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

export function generate3DWfcStructure({
  seed = 2026,
  size = 7,
  start = 1,
  end = 5,
  levels = MAX_ELEVATION + 1,
  parcels,
  plannedHeights,
  noiseScale = 0.5,
} = {}) {
  if (![size, start, end, levels].every(Number.isInteger) || start < 0 || end >= size || end <= start || levels < 2 || levels > MAX_ELEVATION + 1) {
    throw new RangeError('WFC requires an in-bounds court with at least two cells per axis and supported elevations.');
  }
  const rng = new DeterministicRng(`wfc3d-rich:${seed}:${start}:${end}`);
  const spanX = end - start + 1;
  const spanZ = end - start + 1;
  const count = spanX * levels * spanZ;

  const idxOf = (lx, y, lz) => (y * spanZ + lz) * spanX + lx;
  const inLocal = (lx, y, lz) => lx >= 0 && lx < spanX && y >= 0 && y < levels && lz >= 0 && lz < spanZ;

  // 1. Multi-octave 3D fBm density field sculpted with 360° architectural height envelopes
  //    (designed to read cleanly from all orbit angles with real negative space & zero blank back-wall).
  const density = new Float32Array(count);
  const ox = rng.range(2.0, 24.0);
  const oy = rng.range(2.0, 24.0);
  const oz = rng.range(2.0, 24.0);
  const ns = Math.max(0, Math.min(1, Number.isFinite(noiseScale) ? noiseScale : 0.5));
  const freqScale = Math.pow(2, (ns - 0.5) * 3.4);
  const octaves = ns < 0.25 ? 1 : ns > 0.75 ? 3 : 2;
  const fbmGain = 0.35 + ns * 0.32;
  const freqH = (spanX <= 3 ? 0.26 : 0.21) * freqScale;
  const freqV = 0.19 * freqScale;
  const cx = (spanX - 1) * 0.5;
  const cz = (spanZ - 1) * 0.5;
  const maxH = Math.max(1, levels - 1);
  const archetypes = ['citadel', 'twin_peaks', 'cloister', 'cascade_ridge'];
  const archetype = rng.pick(archetypes);
  const canyonAxisX = rng.next() < 0.5;
  const canyonSlot = spanX >= 4 ? rng.int(1, spanX - 2) : -1;
  const ridgeDiag = rng.next() < 0.5 ? 1 : -1;
  const peakOffX = rng.range(-0.32, 0.32);
  const peakOffZ = rng.range(-0.32, 0.32);
  // Keep noise centered on the board so changing scale zooms around the center rather than drifting off-grid.
  const n3Amp = 0.24 + ns * 0.36;
  const mAmp = maxH * (0.95 + ns * 0.85);

  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      const rx = (lx - cx) / Math.max(1, spanX * 0.52);
      const rz = (lz - cz) / Math.max(1, spanZ * 0.52);
      const rHoriz = Math.hypot(rx, rz);
      const sx = ox + (lx - cx) * freqH;
      const sz = oz + (lz - cz) * freqH;
      const macroM = fbm3D(seed, sx, oy + 1.7, sz, octaves, 2.05, fbmGain);
      const mOff = (macroM - 0.5) * mAmp;

      let targetY;
      if (archetype === 'citadel') {
        // 360° stepped ziggurat: off-center peak descending cleanly on all four facades
        const rPeak = Math.hypot(rx - peakOffX, rz - peakOffZ);
        targetY = maxH * (1.02 - rPeak * 0.62) + mOff;
      } else if (archetype === 'twin_peaks') {
        // Two opposing sculptural piers split by a deep open through-view canyon
        const p1 = Math.hypot(rx - 0.62, rz - 0.48);
        const p2 = Math.hypot(rx + 0.62, rz + 0.48);
        targetY = maxH * (0.98 - Math.min(p1, p2) * 0.68) + mOff;
        if (canyonSlot >= 0) {
          const inCanyon = canyonAxisX ? lx === canyonSlot : lz === canyonSlot;
          if (inCanyon) targetY = Math.min(targetY, 0.4);
        }
      } else if (archetype === 'cloister') {
        // Ringed perimeter galleries framing a sunlit open central court
        const ringDist = Math.abs(rHoriz - 0.84);
        targetY = maxH * (0.90 - ringDist * 0.64) + mOff;
        if (rHoriz < 0.46) targetY = Math.min(targetY, 0.5);
      } else {
        // Diagonal stepped ridge descending on both opposing flanks
        const perp = Math.abs((rx + ridgeDiag * rz) * 0.707);
        targetY = maxH * (0.96 - perp * 0.76) + mOff;
      }
      targetY = Math.max(0.2, Math.min(maxH + 0.4, targetY));

      for (let y = 0; y < levels; y++) {
        const rawN = fbm3D(seed, sx, oy + (y - maxH * 0.5) * freqV, sz, octaves, 2.05, fbmGain);
        const n3 = Math.max(0, Math.min(1, 0.5 + (rawN - 0.5) * 1.65));
        const delta = y - targetY;
        const val = delta <= 0
          ? 0.55 + (n3 - 0.5) * n3Amp + Math.min(0.18, -delta * 0.05)
          : 0.44 - delta * 0.26 + (n3 - 0.5) * (n3Amp * 0.75);
        density[idxOf(lx, y, lz)] = val;
      }
    }
  }

  const owned = (x, z) => inLocal(x, 0, z) && (!parcels || parcels.has((z + start) * size + x + start));
  let crownX = rng.int(0, Math.min(1, spanX - 1));
  let crownZ = rng.int(0, Math.min(1, spanZ - 1));
  let basinX = crownX + 1 < spanX ? crownX + 1 : crownX - 1;
  let basinZ = crownZ;
  let wingZ = crownZ + 1 < spanZ ? crownZ + 1 : crownZ - 1;
  let crossing;
  if (parcels) {
    // Keep the entire spring, plunge basin and distribution wing on purchased land.
    const anchors = [];
    for (let z = 0; z < spanZ; z++) for (let x = 0; x < spanX; x++) {
      if (!owned(x, z)) continue;
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        if (owned(x + dx, z) && owned(x, z + dz)) anchors.push([x, z, x + dx, z, z + dz]);
      }
    }
    if (!anchors.length) throw new RangeError('The spring needs three adjoining parcels forming a corner.');
    // Route a straight or corner gallery from the spring to a second pier.
    // Prefer a crossing with a lower court visible from the initial camera.
    const crossings = [];
    for (const anchor of anchors) {
      const [x, z, bx, bz] = anchor;
      for (const from of DIRS_3D.slice(0, 4)) {
        const mx = x + from.dx, mz = z + from.dz;
        if (!owned(mx, mz) || (mx === bx && mz === bz)) continue;
        for (const to of DIRS_3D.slice(0, 4)) {
          const px = mx + to.dx, pz = mz + to.dz;
          if (to.dir === from.opp || !owned(px, pz)) continue;
          const mask = DIRS_3D[from.opp].bit | to.bit;
          const deck = WFC_PROTOS.findIndex(p => p.module === 'platform' && p.mountMask === mask);
          crossings.push({ anchor, mx, mz, px, pz, deck, portal: to.opp });
        }
      }
    }
    const front = crossings.filter(c => !owned(c.mx + 1, c.mz) || !owned(c.mx, c.mz + 1));
    const unobstructed = front.filter(({ anchor, mx, mz }) => anchor[0] + anchor[1] < mx + mz);
    if (crossings.length) crossing = rng.pick(unobstructed.length ? unobstructed : front.length ? front : crossings);
    [crownX, crownZ, basinX, basinZ, wingZ] = crossing?.anchor ?? rng.pick(anchors);
  }

  // 1b. Two-pass 3D Cellular Automata macro-shaping (`B456/S23456`).
  const sortedDensity = Float32Array.from(density).sort();
  const caThreshold = Math.min(0.42, sortedDensity[Math.floor(count * 0.58)]);
  const caSolid = new Uint8Array(count);
  for (let i = 0; i < count; i++) caSolid[i] = density[i] >= caThreshold ? 1 : 0;
  function pinAnchors() {
    for (let y = 0; y < levels; y++) {
      caSolid[idxOf(crownX, y, crownZ)] = 1;
      caSolid[idxOf(basinX, y, basinZ)] = y === 0 ? 1 : 0;
    }
  }
  pinAnchors();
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
    pinAnchors();
  }
  for (let y = 0; y < levels; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        const distCrown = Math.abs(lx - crownX) + Math.abs(lz - crownZ);
        const isBasinCol = lx === basinX && lz === basinZ;
        const anchorBoost = !isBasinCol && distCrown === 1 && y <= 4 ? 0.14 : 0;
        density[id] = Math.max(0.05, Math.min(0.98, density[id] + (caSolid[id] ? 0.07 : -0.06) + anchorBoost));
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

  // Locked columns solve as solid foundations. Every boundary must also work
  // with that column absent, including diagonal landing and brace requirements.
  function independentOfLockedLand(proto, lx, lz) {
    if (!parcels) return true;
    return DIRS_3D.slice(0, 4).every(d => owned(lx + d.dx, lz + d.dz)
      || socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY))
      && proto.pattern.every(p => p.match === 'air' || owned(lx + p.dx, lz + p.dz));
  }

  const initDomains = neighbors.map(({ lx, y, lz }) => {
    if (parcels && !owned(lx, lz)) {
      const height = Math.min(2, plannedHeights?.[lz + start]?.[lx + start] ?? 0);
      return [y <= height ? PROTO_WALL : PROTO_AIR];
    }
    const dom = parcels && y === 0 ? [PROTO_WALL] : [PROTO_AIR, PROTO_WALL];
    const checkProtoBounds = (pIdx) => {
      const proto = WFC_PROTOS[pIdx];
      if (!independentOfLockedLand(proto, lx, lz)) return false;
      for (const d of DIRS_3D) {
        const nx = lx + d.dx;
        const ny = y + d.dy;
        const nz = lz + d.dz;
        if (inLocal(nx, ny, nz)) continue;
        if (d.dir === 5 && y === 0 && NEEDS_SOLID_BELOW.has(proto.module)) continue;
        if (!socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY)) return false;
      }
      for (const pat of proto.pattern) {
        const tx = lx + pat.dx;
        const ty = y + pat.dy;
        const tz = lz + pat.dz;
        if (inLocal(tx, ty, tz)) continue;
        if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable' || pat.match === 'not_arcade')) continue;
        if (ty >= levels && (pat.match === 'air' || pat.match === 'not_arcade')) continue;
        if (pat.match !== 'air') return false;
      }
      return true;
    };

    if (y <= levels - 2 && checkProtoBounds(PROTO_COLUMN)) dom.push(PROTO_COLUMN);
    if (y >= 1) {
      for (const b of PROTO_BALCONIES) if (checkProtoBounds(b)) dom.push(b);
      for (const cb of PROTO_CORNER_BALCONIES) if (checkProtoBounds(cb)) dom.push(cb);
      for (const br of PROTO_BRIDGES) if (checkProtoBounds(br)) dom.push(br);
      for (const pl of PROTO_PLATFORMS_L) if (checkProtoBounds(pl)) dom.push(pl);
      for (const pt of PROTO_PLATFORMS_T) if (checkProtoBounds(pt)) dom.push(pt);
    }
    if (y <= 4) {
      for (const bt of PROTO_BUTTRESSES) if (checkProtoBounds(bt)) dom.push(bt);
    }
    if (y >= 1 && y <= levels - 2) {
      for (const ar of PROTO_ARCADES) if (checkProtoBounds(ar)) dom.push(ar);
      for (const lg of PROTO_LOGGIAS) if (checkProtoBounds(lg)) dom.push(lg);
    }
      if (y <= levels - 2) {
        for (const st of PROTO_STAIRS) {
          const proto = WFC_PROTOS[st];
          const d = DIRS_3D[proto.facing];
          const opp = DIRS_3D[d.opp];
          // Never let a stair land on the summit shrine (crown, y=levels-1), the y=0 plunge basin,
          // or the summit's primary water-distribution wing (crownX, wingZ)!
          const hitsCrownUp = (lx + d.dx === crownX && lz + d.dz === crownZ && y === levels - 1);
          const hitsBasinDown = (lx + opp.dx === basinX && lz + opp.dz === basinZ && y - 1 === 0);
          const hitsBasinUp = (lx + d.dx === basinX && lz + d.dz === basinZ && y === 0);
          const hitsWing = y <= 1 && ((lx + d.dx === crownX && lz + d.dz === wingZ) || (lx + opp.dx === crownX && lz + opp.dz === wingZ));
          if (!hitsCrownUp && !hitsBasinDown && !hitsBasinUp && !hitsWing && checkProtoBounds(st)) dom.push(st);
        }
      }
    return dom;
  });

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
  // Allow lower stories of the summit pier (y=0..4) to be EITHER wall or column-supported arcade!
  for (let y = 0; y < levels; y++) {
    initDomains[idxOf(crownX, y, crownZ)] = [PROTO_WALL];
  }
  // Seed grounded basin at y = 0 with a completely open sky-well above (y = 1..levels-1)
  // so 3D waterfalls ALWAYS have an unobstructed physical plunge path to y = 0 (never piercing roofs!).
  initDomains[idxOf(basinX, 0, basinZ)] = [PROTO_WALL];
  for (let y = 1; y < levels; y++) {
    initDomains[idxOf(basinX, y, basinZ)] = [PROTO_AIR];
  }
  // Ensure the summit pier always connects into the main body via its perpendicular ground wing.
  initDomains[idxOf(crownX, 0, wingZ)] = [PROTO_WALL];
  initDomains[idxOf(crownX, 1, wingZ)] = [PROTO_WALL];

  if (crossing) {
    // Constrain the wave before collapse. The gallery must have a playable
    // floor beneath it, clear headroom and an arch opening into the lower court.
    const { mx, mz, px, pz, deck, portal } = crossing;
    const height = rng.int(3, Math.max(3, levels - 2));
    for (let y = 0; y < levels; y++) {
      initDomains[idxOf(mx, y, mz)] = [y === 0 ? PROTO_WALL : y === height ? deck : PROTO_AIR];
      if (y < height - 1) initDomains[idxOf(px, y, pz)] = [PROTO_COLUMN];
      else if (y === height - 1) initDomains[idxOf(px, y, pz)] = [PROTO_ARCADES[portal]];
      else if (y === height) initDomains[idxOf(px, y, pz)] = [PROTO_WALL];
    }
  }

  // On 5x5 courts, seed a second colonnaded pier: an arcade header at y = p2h dictating
  // open `column` shafts straight down to y = 0!
  if (!parcels && spanX >= 4 && levels >= 6) {
    const p2x = spanX - 1 - crownX;
    const p2z = Math.min(spanZ - 1, crownZ + rng.int(0, 1));
    if (p2x !== basinX || p2z !== basinZ) {
      const p2h = rng.int(4, Math.min(5, levels - 2));
      const legalArcs = PROTO_ARCADES.filter((a) => initDomains[idxOf(p2x, p2h, p2z)].includes(a));
      if (legalArcs.length > 0) {
        initDomains[idxOf(p2x, p2h, p2z)] = legalArcs;
        for (let y = 0; y < p2h; y++) {
          initDomains[idxOf(p2x, y, p2z)] = [PROTO_COLUMN];
        }
      }
    }
  }

  function protoWeight(id, pIdx, wave) {
    const d = density[id];
    const { lx, y, lz, list } = neighbors[id];
    const proto = WFC_PROTOS[pIdx];
    const mod = proto.module;
    const isExterior = lx === 0 || lx === spanX - 1 || lz === 0 || lz === spanZ - 1;
    if (mod === 'air') {
      return d < 0.34 ? (3.4 + (0.34 - d) * 4.0) : (1.00 - d) * 1.35;
    }
    if (mod === 'wall') {
      let w = y === 0 ? (0.34 + d * 0.80) : d * (y === 1 ? 1.00 : 0.88);
      if (wave && y > 0) {
        const belowDom = wave[idxOf(lx, y - 1, lz)];
        if (belowDom.length === 1 && WFC_PROTOS[belowDom[0]].module === 'arcade') w *= 0.52;
      }
      return w;
    }
    if (mod === 'column') return d * 0.58 + (y > 0 ? 0.14 : 0);
    if (mod === 'arcade') {
      if (!(d > 0.36 && y >= 1 && y <= levels - 2)) return 0.12;
      let cloisterBonus = 0;
      if (wave) {
        for (const { nb, dir } of list) {
          if (dir < 4 && wave[nb].length === 1 && WFC_PROTOS[wave[nb][0]].module === 'arcade') {
            cloisterBonus = 0.28;
            break;
          }
        }
      }
      return 0.36 + d * 0.48 + (isExterior ? 0.12 : 0) + cloisterBonus;
    }
    if (mod === 'bridge') return (d > 0.34 && y >= 1 && y <= levels - 2) ? (2.05 + d * 0.72) : 0.20;
    if (mod === 'platform') return (d > 0.34 && y >= 1 && y <= levels - 2) ? (2.10 + d * 0.75) : 0.20;
    if (mod === 'stair') return (d > 0.28 && y <= levels - 2) ? (4.0 + d * 0.72 + (isExterior ? 0.85 : 0)) : 0.35;
    if (mod === 'loggia') return (d > 0.34 && y >= 1) ? (2.35 + d * 0.75 + (isExterior ? 0.45 : 0)) : 0.20;
    if (mod === 'balcony') {
      const cornerBonus = proto.id.startsWith('balcony_corner') ? 0.22 : 0;
      return d > 0.32 ? (1.75 + d * 0.68 + cornerBonus) : 0.22;
    }
    if (mod === 'buttress') return (d > 0.28 && y <= 4) ? (2.85 + d * 0.72 + (isExterior ? 0.55 : 0)) : 0.24;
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
      .map((p) => ({ p, w: protoWeight(bestIdx, p, wave) + rng.next() * 0.22 }))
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
      if (lx === basinX && lz === basinZ && y >= 1) return [PROTO_AIR];
      if (parcels) return !owned(lx, lz) || y === 0 ? initDomains[id] : [PROTO_AIR, PROTO_WALL];
      return initDomains[id].length === 1 ? [PROTO_AIR, PROTO_WALL] : initDomains[id];
    });
    backtracks = 0;
    collapsed = solve(fallbackDomains);
  }
  const chosen = collapsed
    ? collapsed.map((d) => d[0])
    : initDomains.map((_, id) => ((parcels && neighbors[id].y === 0) || (neighbors[id].lx === crownX && neighbors[id].lz === crownZ) ? PROTO_WALL : PROTO_AIR));

  // 4. Converge to the single largest 6-connected component AND iteratively verify
  //    BOTH 6-face Profile Contracts AND 3D diagonal pattern constraints!
  let stabilized = false;
  // Each changing pass removes at least one voxel, including cascading support losses.
  while (!stabilized) {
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
          if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable')) continue;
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

    // 4c. Structural cantilever stability: every floating `platform` MUST be anchored via
    //     at most 2 horizontal `platform` hops to a load-bearing `wall` (never suspended only by stairs
    //     or forming unsupported 6-tile floating islands!).
    const wallDist = new Int8Array(count).fill(-1);
    const wq = [];
    for (let i = 0; i < count; i++) {
      if (WFC_PROTOS[chosen[i]].module === 'wall') {
        wallDist[i] = 0;
        wq.push(i);
      }
    }
    for (let h = 0; h < wq.length; h++) {
      const cur = wq[h];
      const dCur = wallDist[cur];
      if (dCur >= 2) continue;
      for (const { nb, dir } of neighbors[cur].list) {
        if (dir >= 4) continue; // horizontal hops only
        if (wallDist[nb] === -1 && WFC_PROTOS[chosen[nb]].module === 'platform') {
          wallDist[nb] = dCur + 1;
          wq.push(nb);
        }
      }
    }
    for (let i = 0; i < count; i++) {
      if (WFC_PROTOS[chosen[i]].module === 'platform' && wallDist[i] === -1) {
        chosen[i] = PROTO_AIR;
        stabilized = false;
      }
    }
  }

  // 4b. Smart 3D Staircase Placement Pass:
  //     Scan for natural 1-story elevation steps between adjacent walkable terraces where
  //     an AIR cell sits on solid support (y=0, wall, or arcade) with an unobstructed uphill
  //     terrace at (x+dx, y, z+dz) [with AIR above] and an unobstructed downhill entry AIR
  //     at (x-dx, y, z-dz) standing on a walkable floor at (x-dx, y-1, z-dz).
  //     Only places a stair if ALL 6-face Profile Contracts & 3D diagonal patterns hold strictly!
  const stairCandidates = [];
  for (let y = 0; y <= levels - 2; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        if (lx === crossing?.mx && lz === crossing.mz) continue;
        if (!owned(lx, lz) || (lx === basinX && lz === basinZ)) continue; // never block the open basin waterfall chute!
        const id = idxOf(lx, y, lz);
        if (chosen[id] !== PROTO_AIR) continue;
        // Must have open AIR above (+Y)
        if (y + 1 < levels && chosen[idxOf(lx, y + 1, lz)] !== PROTO_AIR) continue;
        // Check each of the 4 stair prototypes
        for (const stIdx of PROTO_STAIRS) {
          const proto = WFC_PROTOS[stIdx];
          if (!independentOfLockedLand(proto, lx, lz)) continue;
          const upD = DIRS_3D[proto.facing];
          const dnD = DIRS_3D[upD.opp];
          if (
            (lx + upD.dx === crownX && lz + upD.dz === crownZ && y === levels - 1)
            || (lx + dnD.dx === basinX && lz + dnD.dz === basinZ && y - 1 === 0)
            || (lx + upD.dx === basinX && lz + upD.dz === basinZ && y === 0)
            || (y <= 1 && ((lx + upD.dx === crownX && lz + upD.dz === wingZ)
            || (lx + dnD.dx === crownX && lz + dnD.dz === wingZ)))
          ) continue;
          let legal = true;
          // Check all 6 orthogonal faces against COMPAT_TABLE & out-of-bounds
          const { list } = neighbors[id];
          const presentDirs = new Set(list.map((e) => e.dir));
          for (const { nb, dir } of list) {
            if (!COMPAT_TABLE[stIdx][dir].has(chosen[nb])) {
              legal = false;
              break;
            }
          }
          if (legal) {
            for (const d of DIRS_3D) {
              if (presentDirs.has(d.dir)) continue;
              if (d.dir === 5 && y === 0) continue;
              if (!socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY)) {
                legal = false;
                break;
              }
            }
          }
          // Check all 3D diagonal pattern constraints (uphill landing clear + downhill floor walkable)
          // AND ensure the uphill landing has >= 2 blocks of headroom (is a real playable surface, not a crawlspace!)
          if (legal) {
            const upD = DIRS_3D[proto.facing];
            const ux = lx + upD.dx;
            const uz = lz + upD.dz;
            if (inLocal(ux, y + 2, uz) && chosen[idxOf(ux, y + 2, uz)] !== PROTO_AIR) {
              legal = false;
            }
            for (const pat of proto.pattern) {
              if (!legal) break;
              const tx = lx + pat.dx;
              const ty = y + pat.dy;
              const tz = lz + pat.dz;
              if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable')) continue;
              const nbProto = inLocal(tx, ty, tz) ? WFC_PROTOS[chosen[idxOf(tx, ty, tz)]] : WFC_PROTOS[PROTO_AIR];
              if (!matchesPatternKind(nbProto, pat.match)) {
                legal = false;
                break;
              }
            }
          }
          // Also ensure placing this stair doesn't violate any existing neighbor's diagonal pattern
          if (legal) {
            for (const wIdx of patternWatchers[id]) {
              const wp = chosen[wIdx];
              if (wp === PROTO_AIR) continue;
              const wProto = WFC_PROTOS[wp];
              const wn = neighbors[wIdx];
              for (const pat of wProto.pattern) {
                if (wn.lx + pat.dx === lx && wn.y + pat.dy === y && wn.lz + pat.dz === lz) {
                  if (!matchesPatternKind(proto, pat.match)) {
                    legal = false;
                    break;
                  }
                }
              }
              if (!legal) break;
            }
          }
          if (legal) {
            stairCandidates.push({ id, stIdx, y, score: (y <= 3 ? 2 : 1) + rng.next() * 0.5 });
            break;
          }
        }
      }
    }
  }
  stairCandidates.sort((a, b) => b.score - a.score);
  const maxPlacedStairs = Math.max(5, Math.floor(spanX * 1.4));
  let placedStairs = 0;
  for (const cand of stairCandidates) {
    if (placedStairs >= maxPlacedStairs) break;
    // Re-verify legality since an earlier placed stair might neighbor this cell
    const { id, stIdx } = cand;
    const proto = WFC_PROTOS[stIdx];
    const { lx, y, lz, list } = neighbors[id];
    let stillLegal = chosen[id] === PROTO_AIR;
    if (stillLegal) {
      for (const { nb, dir } of list) {
        if (!COMPAT_TABLE[stIdx][dir].has(chosen[nb])) { stillLegal = false; break; }
      }
    }
    if (stillLegal) {
      for (const pat of proto.pattern) {
        const tx = lx + pat.dx;
        const ty = y + pat.dy;
        const tz = lz + pat.dz;
        if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable')) continue;
        const nbProto = inLocal(tx, ty, tz) ? WFC_PROTOS[chosen[idxOf(tx, ty, tz)]] : WFC_PROTOS[PROTO_AIR];
        if (!matchesPatternKind(nbProto, pat.match)) { stillLegal = false; break; }
      }
    }
    if (stillLegal) {
      for (const wIdx of patternWatchers[id]) {
        const wp = chosen[wIdx];
        if (wp === PROTO_AIR) continue;
        const wProto = WFC_PROTOS[wp];
        const wn = neighbors[wIdx];
        for (const pat of wProto.pattern) {
          if (wn.lx + pat.dx === lx && wn.y + pat.dy === y && wn.lz + pat.dz === lz) {
            if (!matchesPatternKind(proto, pat.match)) { stillLegal = false; break; }
          }
        }
        if (!stillLegal) break;
      }
    }
    if (stillLegal) {
      chosen[id] = stIdx;
      placedStairs++;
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
    summit: { x: start + crownX, z: start + crownZ },
    topElevation,
    spanX,
    spanZ,
    start,
    end,
    levels,
  };
}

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
