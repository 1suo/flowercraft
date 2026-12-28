import { DeterministicRng } from '../flower/determinism.js';
import { fbm3D } from './noise.js';
import { MAX_ELEVATION } from './blocks.js';
import { getLocationDef } from './locations.js';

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
  STAIR_SLOPE_CW: 'stair_slope_cw',   // Sloped stair flank rising toward cw(face)
  STAIR_SLOPE_CCW: 'stair_slope_ccw', // Sloped stair flank rising toward ccw(face)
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
    PROFILE.STAIR_SLOPE_CW,
    PROFILE.STAIR_SLOPE_CCW,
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
    PROFILE.STAIR_SLOPE_CW,
    PROFILE.STAIR_SLOPE_CCW,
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
    PROFILE.STAIR_SLOPE_CW,
    PROFILE.STAIR_SLOPE_CCW,
  ]),
  [PROFILE.COL_OPEN]: new Set([PROFILE.EMPTY, PROFILE.COL_OPEN, PROFILE.SOLID_WALL, PROFILE.STAIR_SLOPE_CW, PROFILE.STAIR_SLOPE_CCW]),
  [PROFILE.STAIR_UP]: new Set([PROFILE.SOLID_WALL, PROFILE.ARCH_PASS, PROFILE.DECK_SPAN]),
  [PROFILE.STAIR_SIDE]: new Set([PROFILE.EMPTY, PROFILE.SOLID_WALL, PROFILE.ARCH_PASS]),
  [PROFILE.STAIR_SLOPE_CW]: new Set([PROFILE.EMPTY, PROFILE.SOLID_WALL, PROFILE.ARCH_PASS, PROFILE.COL_OPEN, PROFILE.STAIR_SLOPE_CCW]),
  [PROFILE.STAIR_SLOPE_CCW]: new Set([PROFILE.EMPTY, PROFILE.SOLID_WALL, PROFILE.ARCH_PASS, PROFILE.COL_OPEN, PROFILE.STAIR_SLOPE_CW]),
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
  if (kind === 'stair') return proto.blockClass === 'stair';
  if (kind === 'open_or_stair') return proto.module === 'air' || proto.blockClass === 'stair';
  if (kind === 'walkable') return ['wall', 'arcade', 'platform', 'balcony', 'loggia'].includes(proto.module);
  if (kind === 'solid') return proto.module !== 'air';
  return false;
}

export function isStairModule(mod) {
  return mod === 'stair' || mod === 'stair_inner' || mod === 'stair_outer';
}

/**
 * 45 strict 3D WFC prototypes driven purely by 6-face Connection Profiles + 3D Diagonal Patterns:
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
 *   33..36 : stair (straight 3D stepped flight + chiral STAIR_SLOPE_CW/CCW side joints)
 *   37..40 : stair_inner (concave L-shaped inner corner stair rising toward `dir` & `cw(dir)`)
 *   41..44 : stair_outer (convex mitered outer corner stair wrapping two perpendicular stair flights)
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
  // 33..36: Straight 3D Stepped Staircase with chiral slope flanks (enables wide double stairs & corner stair joins!)
  for (let dir = 0; dir < 4; dir++) {
    const d = DIRS_3D[dir];
    const opp = DIRS_3D[d.opp];
    const cw = (dir + 1) & 3;
    const ccw = (dir + 3) & 3;
    const h = [PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY];
    h[dir] = PROFILE.STAIR_UP;
    h[d.opp] = PROFILE.OPEN_AIR;
    h[cw] = PROFILE.STAIR_SLOPE_CCW;  // on cw(dir) face, rises toward dir = ccw(cw(dir))
    h[ccw] = PROFILE.STAIR_SLOPE_CW;  // on ccw(dir) face, rises toward dir = cw(ccw(dir))
    protos.push({
      id: `stair_${dir}`,
      module: 'stair',
      blockClass: 'stair',
      facing: dir,
      mountMask: 1 << dir,
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.STAIR_BASE],
      pattern: [
        { dx: 0, dy: 2, dz: 0, match: 'air', label: 'stair_headroom2' },
        { dx: d.dx, dy: 1, dz: d.dz, match: 'air', label: 'uphill_landing_clear' },
        { dx: d.dx, dy: 2, dz: d.dz, match: 'air', label: 'uphill_landing_headroom2' },
        { dx: opp.dx, dy: -1, dz: opp.dz, match: 'walkable', label: 'downhill_entry_floor' },
        { dx: opp.dx, dy: 1, dz: opp.dz, match: 'air', label: 'downhill_entry_headroom' },
      ],
    });
  }
  // 37..40: Inner Corner 3D Staircase (concave L-shaped steps rising toward BOTH `dir` and `cw(dir)`!)
  // Joins flush with straight `stair_${dir}` on `ccw(dir)` and straight `stair_${cw(dir)}` on `opp(dir)`,
  // or stands gracefully on its own inside a concave terrace corner!
  for (let dir = 0; dir < 4; dir++) {
    const cw = (dir + 1) & 3;
    const ccw = (dir + 3) & 3;
    const d0 = DIRS_3D[dir];
    const d1 = DIRS_3D[cw];
    const opp0 = DIRS_3D[d0.opp];
    const opp1 = DIRS_3D[d1.opp];
    const h = [PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY];
    h[dir] = PROFILE.STAIR_UP;
    h[cw] = PROFILE.STAIR_UP;
    h[d0.opp] = PROFILE.STAIR_SLOPE_CCW; // on opp(dir), rises toward cw(dir) = ccw(opp(dir))
    h[ccw] = PROFILE.STAIR_SLOPE_CW;     // on ccw(dir), rises toward dir = cw(ccw(dir))
    protos.push({
      id: `stair_inner_${dir}`,
      module: 'stair_inner',
      blockClass: 'stair',
      facing: dir,
      mountMask: (1 << dir) | (1 << cw),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.STAIR_BASE],
      pattern: [
        { dx: 0, dy: 2, dz: 0, match: 'air', label: 'stair_headroom2' },
        { dx: d0.dx, dy: 1, dz: d0.dz, match: 'air', label: 'uphill_landing_clear_0' },
        { dx: d0.dx, dy: 2, dz: d0.dz, match: 'air', label: 'uphill_landing_headroom2_0' },
        { dx: d1.dx, dy: 1, dz: d1.dz, match: 'air', label: 'uphill_landing_clear_1' },
        { dx: d1.dx, dy: 2, dz: d1.dz, match: 'air', label: 'uphill_landing_headroom2_1' },
        { dx: opp0.dx, dy: 0, dz: opp0.dz, match: 'open_or_stair', label: 'inner_approach_open_0' },
        { dx: opp1.dx, dy: 0, dz: opp1.dz, match: 'open_or_stair', label: 'inner_approach_open_1' },
        { dx: opp0.dx + opp1.dx, dy: -1, dz: opp0.dz + opp1.dz, match: 'walkable', label: 'inner_diag_entry_floor' },
        { dx: opp0.dx + opp1.dx, dy: 0, dz: opp0.dz + opp1.dz, match: 'air', label: 'inner_diag_entry_clear' },
        { dx: opp0.dx + opp1.dx, dy: 1, dz: opp0.dz + opp1.dz, match: 'air', label: 'inner_diag_entry_headroom' },
      ],
    });
  }
  // 41..44: Outer Corner 3D Staircase (convex pyramid-corner mitered steps wrapping around corner `(dir, cw(dir))`!)
  // Strictly pairs with perpendicular stair flights on `dir` (`STAIR_SLOPE_CW`) and `cw(dir)` (`STAIR_SLOPE_CCW`),
  // with open downhill approach on BOTH `opp(dir)` and `ccw(dir)`!
  for (let dir = 0; dir < 4; dir++) {
    const cw = (dir + 1) & 3;
    const ccw = (dir + 3) & 3;
    const d0 = DIRS_3D[dir];
    const d1 = DIRS_3D[cw];
    const opp0 = DIRS_3D[d0.opp];
    const opp1 = DIRS_3D[d1.opp];
    const h = [PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY, PROFILE.EMPTY];
    h[dir] = PROFILE.STAIR_SLOPE_CW;     // on dir face, rises toward cw(dir) = cw(dir)
    h[cw] = PROFILE.STAIR_SLOPE_CCW;     // on cw(dir) face, rises toward dir = ccw(cw(dir))
    h[d0.opp] = PROFILE.OPEN_AIR;
    h[ccw] = PROFILE.OPEN_AIR;
    protos.push({
      id: `stair_outer_${dir}`,
      module: 'stair_outer',
      blockClass: 'stair',
      facing: dir,
      mountMask: (1 << dir) | (1 << cw),
      sockets: [...h, PROFILE.ROOF_OPEN, PROFILE.STAIR_BASE],
      pattern: [
        { dx: 0, dy: 2, dz: 0, match: 'air', label: 'stair_headroom2' },
        { dx: d0.dx, dy: 0, dz: d0.dz, match: 'stair', label: 'outer_flank_stair_0' },
        { dx: d1.dx, dy: 0, dz: d1.dz, match: 'stair', label: 'outer_flank_stair_1' },
        { dx: d0.dx + d1.dx, dy: 0, dz: d0.dz + d1.dz, match: 'walkable', label: 'outer_diag_terrace' },
        { dx: d0.dx + d1.dx, dy: 1, dz: d0.dz + d1.dz, match: 'air', label: 'outer_diag_landing_clear' },
        { dx: d0.dx + d1.dx, dy: 2, dz: d0.dz + d1.dz, match: 'air', label: 'outer_diag_landing_headroom2' },
        { dx: opp0.dx, dy: -1, dz: opp0.dz, match: 'walkable', label: 'downhill_entry_floor_0' },
        { dx: opp1.dx, dy: -1, dz: opp1.dz, match: 'walkable', label: 'downhill_entry_floor_1' },
        { dx: opp0.dx, dy: 1, dz: opp0.dz, match: 'air', label: 'downhill_entry_headroom_0' },
        { dx: opp1.dx, dy: 1, dz: opp1.dz, match: 'air', label: 'downhill_entry_headroom_1' },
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
const PROTO_STAIRS_INNER = [37, 38, 39, 40];
const PROTO_STAIRS_OUTER = [41, 42, 43, 44];
const PROTO_ALL_STAIRS = [...PROTO_STAIRS, ...PROTO_STAIRS_INNER, ...PROTO_STAIRS_OUTER];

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
  noiseStrength = 0.55,
  floatingAiriness = 0.60,
  locationId,
  archetype: requestedArchetype,
} = {}) {
  if (![size, start, end, levels].every(Number.isInteger) || start < 0 || end >= size || end <= start || levels < 2 || levels > MAX_ELEVATION + 1) {
    throw new RangeError('WFC requires an in-bounds court with at least two cells per axis and supported elevations.');
  }
  const locDef = locationId ? getLocationDef(locationId) : null;
  const locWeights = locDef?.wfcProfile?.weights || null;
  const explicitArchetype = typeof requestedArchetype === 'string' && requestedArchetype !== 'auto'
    ? requestedArchetype
    : null;
  const modernMode = Boolean(locationId || explicitArchetype);
  // Keep legacy (locationId === undefined && !explicitArchetype) RNG bit-exact;
  // in modernMode keep a stable per-seed RNG base so switching Form morphs the same seed intentionally.
  const rngSeedKey = locationId
    ? `wfc3d-rich:${seed}:${start}:${end}:${locationId}`
    : `wfc3d-rich:${seed}:${start}:${end}`;
  const rng = new DeterministicRng(rngSeedKey);
  const spanX = end - start + 1;
  const spanZ = end - start + 1;
  const count = spanX * levels * spanZ;

  const idxOf = (lx, y, lz) => (y * spanZ + lz) * spanX + lx;
  const inLocal = (lx, y, lz) => lx >= 0 && lx < spanX && y >= 0 && y < levels && lz >= 0 && lz < spanZ;
  const owned = (x, z) => inLocal(x, 0, z) && (!parcels || parcels.has((z + start) * size + x + start));

  // Compute exact owned-footprint bounding box so every Form scales across the player's ACTUAL castle
  // (3x3, 4x4, 5x5, irregular, or full 7x7) instead of placing spires/rings outside owned land!
  let ownMinX = spanX - 1;
  let ownMaxX = 0;
  let ownMinZ = spanZ - 1;
  let ownMaxZ = 0;
  const ownedCells = [];
  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      if (!owned(lx, lz)) continue;
      if (lx < ownMinX) ownMinX = lx;
      if (lx > ownMaxX) ownMaxX = lx;
      if (lz < ownMinZ) ownMinZ = lz;
      if (lz > ownMaxZ) ownMaxZ = lz;
      ownedCells.push([lx, lz]);
    }
  }
  if (!ownedCells.length) {
    ownMinX = 0; ownMaxX = spanX - 1; ownMinZ = 0; ownMaxZ = spanZ - 1;
  }
  const ownCx = (ownMinX + ownMaxX) * 0.5;
  const ownCz = (ownMinZ + ownMaxZ) * 0.5;
  const ownHalfX = Math.max(1, (ownMaxX - ownMinX) * 0.5);
  const ownHalfZ = Math.max(1, (ownMaxZ - ownMinZ) * 0.5);
  const normX = (lx) => (lx - ownCx) / ownHalfX;
  const normZ = (lz) => (lz - ownCz) / ownHalfZ;

  // 1. Multi-octave 3D fBm density field sculpted with 360° architectural height envelopes
  //    (designed to read cleanly from all orbit angles with real negative space & zero blank back-wall).
  const density = new Float32Array(count);
  const ox = rng.range(2.0, 24.0);
  const oy = rng.range(2.0, 24.0);
  const oz = rng.range(2.0, 24.0);
  const ns = Math.max(0, Math.min(1, Number.isFinite(noiseScale) ? noiseScale : 0.5));
  const nr = Math.max(0, Math.min(1, Number.isFinite(noiseStrength) ? noiseStrength : 0.55));
  const fa = Math.max(0, Math.min(1, Number.isFinite(floatingAiriness) ? floatingAiriness : 0.60));
  const freqScale = Math.pow(2, (ns - 0.5) * 3.4);
  const octaves = ns < 0.25 ? 1 : ns > 0.75 ? 3 : 2;
  const fbmGain = 0.35 + ns * 0.32;
  const freqH = (spanX <= 3 ? 0.26 : 0.21) * freqScale;
  const freqV = 0.19 * freqScale;
  const cx = (spanX - 1) * 0.5;
  const cz = (spanZ - 1) * 0.5;
  const maxH = Math.max(1, levels - 1);
  const archetypes = locDef
    ? locDef.archetypes
    : ['citadel', 'twin_peaks', 'cloister', 'cascade_ridge'];
  const pickedArchetype = modernMode && locDef ? locDef.archetypes[0] : rng.pick(archetypes);
  const form = explicitArchetype || pickedArchetype;
  // Reuse summit, basin and bridge constraints for the corresponding brick courts.
  const archetype = form === 'brick_terrace' ? 'hanging_oasis'
    : form === 'brick_palace' ? 'imperial_ziggurat'
    : form === 'brick_bridge' ? 'twin_peaks' : form;
  const canyonAxisX = rng.next() < 0.5;
  const canyonSlot = spanX >= 4 ? rng.int(1, spanX - 2) : -1;
  const ridgeDiag = rng.next() < 0.5 ? 1 : -1;
  const peakOffX = rng.range(-0.32, 0.32);
  const peakOffZ = rng.range(-0.32, 0.32);
  // Keep noise centered on the board so changing scale zooms around the center rather than drifting off-grid.
  const n3Amp = modernMode ? (0.20 + nr * 0.48) : (0.24 + ns * 0.36);
  const mAmp = maxH * (0.95 + ns * 0.85);

  // Per-cell architectural silhouette targets & void masks for modernMode forms
  const formCeil = modernMode ? new Int8Array(spanX * spanZ).fill(maxH) : null;
  const formFloor = modernMode ? new Int8Array(spanX * spanZ).fill(0) : null;
  const formVoidMask = modernMode ? new Uint8Array(spanX * spanZ) : null;
  const formSpireCores = []; // { x, z, h } for secondary towers / spires

  // Helper: pick owned cell closest to a normalized target (tx, tz) with optional filter
  const pickOwnedNear = (tx, tz, excludeSet = null, extraScoreFn = null) => {
    let best = null;
    let bestScore = Infinity;
    for (const [lx, lz] of ownedCells) {
      const k = `${lx},${lz}`;
      if (excludeSet?.has(k)) continue;
      const d = Math.hypot(normX(lx) - tx, normZ(lz) - tz);
      const s = d + (extraScoreFn ? extraScoreFn(lx, lz) : 0);
      if (s < bestScore) {
        bestScore = s;
        best = [lx, lz];
      }
    }
    return best;
  };

  // Pre-select intentional spire cores for `cloud_spires` and second peak for `twin_peaks`
  const spireRot = (seed >>> 0) % 4;
  const rotNorm = (tx, tz, rot) => {
    if (rot === 1) return [-tz, tx];
    if (rot === 2) return [-tx, -tz];
    if (rot === 3) return [tz, -tx];
    return [tx, tz];
  };
  let modernCrown = null;
  let modernBasin = null;
  let modernWing = null;
  let modernCrossing = null;
  let modernCrossings = [];

  if (modernMode) {
    const usedAnchors = new Set();
    const markUsed = (p) => { if (p) usedAnchors.add(`${p[0]},${p[1]}`); };
    const cardNbs = (lx, lz) => DIRS_3D.slice(0, 4)
      .map((d) => [lx + d.dx, lz + d.dz, d.dir])
      .filter(([nx2, nz2]) => owned(nx2, nz2));

    // Only place the Summit Shrine (`modernCrown`) on an owned cell that connects cardinally into the
    // main sanctuary (>= 2 cardinal owned neighbors, fallback >= 1) so irregular player-expanded layouts
    // NEVER maroon the spring on a disconnected corner parcel with 0 wet tiles!
    const pickCrownNear = (tx, tz) => {
      const has2 = ownedCells.some(([lx, lz]) => cardNbs(lx, lz).length >= 2);
      const minDeg = has2 ? 2 : 1;
      return pickOwnedNear(tx, tz, null, (lx, lz) => (cardNbs(lx, lz).length < minDeg ? 20.0 : 0));
    };
    // Keep `modernBasin` inside the same cardinal connected component as `modernCrown`!
    const reachableOwned = new Set();
    const markReachableFrom = (startPt) => {
      reachableOwned.clear();
      if (!startPt) return;
      const q = [startPt];
      reachableOwned.add(`${startPt[0]},${startPt[1]}`);
      for (let h = 0; h < q.length; h++) {
        const [cx2, cz2] = q[h];
        for (const [nx2, nz2] of cardNbs(cx2, cz2)) {
          const k = `${nx2},${nz2}`;
          if (!reachableOwned.has(k)) {
            reachableOwned.add(k);
            q.push([nx2, nz2]);
          }
        }
      }
    };
    const pickBasinNear = (tx, tz, extraFn = null) => pickOwnedNear(tx, tz, usedAnchors, (lx, lz) => (
      (reachableOwned.size && !reachableOwned.has(`${lx},${lz}`) ? 30.0 : 0)
      + (extraFn ? extraFn(lx, lz) : 0)
    ));

    if (archetype === 'imperial_ziggurat') {
      // Summit strictly at the CENTER of the owned castle!
      modernCrown = pickCrownNear(peakOffX * 0.22, peakOffZ * 0.22);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      // Plunge basin on the front-most outer rim (+X/+Z) so water cascades cleanly down stepped tiers
      modernBasin = pickBasinNear(0.95, 0.95);
      markUsed(modernBasin);
    } else if (archetype === 'cloister') {
      // Summit perched on the back perimeter corner (-X, -Z); basin sunken inside the central courtyard!
      modernCrown = pickCrownNear(-0.95, -0.95);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      modernBasin = pickBasinNear(0.0, 0.0);
      markUsed(modernBasin);
    } else if (archetype === 'twin_peaks') {
      // Two opposing monumental towers left (-X,+Z) and right (+X,-Z) separated by a deep central canyon!
      const swapSides = (seed & 1) === 1;
      const p1Target = swapSides ? [0.85, -0.75] : [-0.85, 0.75];
      const p2Target = swapSides ? [-0.85, 0.75] : [0.85, -0.75];
      modernCrown = pickCrownNear(p1Target[0], p1Target[1]);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      const peak2 = pickBasinNear(p2Target[0], p2Target[1]);
      if (peak2) {
        markUsed(peak2);
        formSpireCores.push({ x: peak2[0], z: peak2[1], h: Math.max(2, maxH - (maxH >= 5 ? 1 : 0)), role: 'twin_peak' });
      }
      // Deep central canyon basin right along the middle split (nx - nz ≈ 0)
      modernBasin = pickBasinNear(0.18, 0.18, (lx, lz) => Math.abs(normX(lx) - normZ(lz)) * 2.0);
      markUsed(modernBasin);
    } else if (archetype === 'solar_amphitheater') {
      // Back-center apex (-X, -Z) descending down to an open front sunlit arena (+X, +Z)!
      modernCrown = pickCrownNear(-0.92, -0.92);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      modernBasin = pickBasinNear(0.75, 0.75, (lx, lz) => Math.abs(normX(lx) - normZ(lz)) * 1.2);
      markUsed(modernBasin);
    } else if (archetype === 'cloud_spires') {
      // 2-3 slender isolated sky-pinnacles rising sharply out of low misty plinths!
      const [t1x, t1z] = rotNorm(-0.80, -0.75, spireRot);
      const [t2x, t2z] = rotNorm(-0.75, 0.85, spireRot);
      const [t3x, t3z] = rotNorm(0.85, -0.35, spireRot);
      modernCrown = pickCrownNear(t1x, t1z);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      const s2 = pickBasinNear(t2x, t2z, (lx, lz) => (
        Math.hypot(lx - modernCrown[0], lz - modernCrown[1]) < 2 ? 4.0 : 0
      ));
      if (s2 && Math.hypot(s2[0] - modernCrown[0], s2[1] - modernCrown[1]) >= 2) {
        markUsed(s2);
        formSpireCores.push({ x: s2[0], z: s2[1], h: Math.max(2, maxH - 1), role: 'spire' });
      }
      if (ownedCells.length >= 14) {
        const s3 = pickBasinNear(t3x, t3z, (lx, lz) => {
          const d1 = Math.hypot(lx - modernCrown[0], lz - modernCrown[1]);
          const d2 = s2 ? Math.hypot(lx - s2[0], lz - s2[1]) : 9;
          return Math.min(d1, d2) < 2 ? 4.0 : 0;
        });
        if (s3) {
          markUsed(s3);
          formSpireCores.push({ x: s3[0], z: s3[1], h: Math.max(2, maxH - 2), role: 'spire' });
        }
      }
      // Misty basin nestled in the central chasm between the spires
      modernBasin = pickBasinNear(0.15, 0.25);
      markUsed(modernBasin);
    } else if (archetype === 'hanging_oasis') {
      // High back-corner spring cascading diagonally across cantilevered overhanging garden decks!
      const [hx, hz] = ridgeDiag > 0 ? [-0.90, -0.60] : [-0.60, -0.90];
      modernCrown = pickCrownNear(hx, hz);
      markUsed(modernCrown);
      markReachableFrom(modernCrown);
      modernBasin = pickBasinNear(-hx * 0.75, -hz * 0.75);
      markUsed(modernBasin);
    }

    if (modernCrown) {
      const nbs = cardNbs(modernCrown[0], modernCrown[1]).filter(([nx2, nz2]) => !modernBasin || nx2 !== modernBasin[0] || nz2 !== modernBasin[1]);
      if (nbs.length) modernWing = [nbs[0][0], nbs[0][1]];
    }
  }

  for (let lz = 0; lz < spanZ; lz++) {
    for (let lx = 0; lx < spanX; lx++) {
      const rx = (lx - cx) / Math.max(1, spanX * 0.52);
      const rz = (lz - cz) / Math.max(1, spanZ * 0.52);
      const rHoriz = Math.hypot(rx, rz);
      const sx = ox + (lx - cx) * freqH;
      const sz = oz + (lz - cz) * freqH;
      const macroM = fbm3D(seed, sx, oy + 1.7, sz, octaves, 2.05, fbmGain);
      const mOff = (macroM - 0.5) * mAmp;

      if (modernMode) {
        const ux = normX(lx);
        const uz = normZ(lz);
        const uCheb = Math.max(Math.abs(ux), Math.abs(uz));
        // Expressive Relief-controlled 3D sculptural noise (`nr` = Calm..Wild, `ns` = Broad..Intricate)
        const formNoise = (macroM - 0.5) * maxH * (0.14 + nr * 0.44);
        const colIdx = lz * spanX + lx;
        let targetY = maxH * 0.5;
        let hardCeil = maxH;
        let hardFloor = 0;
        let solidBias = 0.0;
        let isVoid = false;

        if (archetype === 'imperial_ziggurat') {
          // Floating Hanging-Gardens Ziggurat: stepped concentric pyramid rising to summit crown
          // with sculpted outer terraces & cantilevered overhangs over the clouds!
          const stepT = Math.max(0, 1.0 - uCheb * 0.84);
          const steps = Math.max(2, Math.min(4, maxH));
          const quantized = Math.round(stepT * steps) / steps;
          targetY = maxH * quantized + formNoise * 0.65;
          hardCeil = Math.min(maxH, Math.max(1, Math.round(maxH * Math.max(0.14, 1.0 - uCheb * 0.74) + nr * 0.65)));
          hardFloor = uCheb <= 0.62
            ? Math.max(1, Math.min(hardCeil, Math.floor(maxH * Math.max(0.24, 0.84 - uCheb * 0.84))))
            : 0;
          solidBias = 0.14 - fa * 0.10;
        } else if (archetype === 'cloister') {
          // Tall colonnaded perimeter ring enclosing a deep open sunlit central courtyard!
          const isFrontGate = ux > 0.45 && uz > 0.45;
          if (uCheb < 0.58) {
            targetY = 0.15 + (macroM - 0.5) * (0.25 + nr * 0.35);
            hardCeil = nr > 0.78 && uCheb > 0.38 ? 1 : 0;
            hardFloor = 0;
            solidBias = -0.26;
            isVoid = true;
          } else if (isFrontGate) {
            targetY = Math.max(1, maxH * 0.28) + formNoise * 0.45;
            hardCeil = Math.max(1, Math.round(maxH * 0.38 + nr * 0.4));
            hardFloor = 0;
            solidBias = -0.05;
          } else {
            const backLift = Math.max(0, -(ux + uz) * 0.14);
            targetY = maxH * (0.72 + backLift) + formNoise * 0.72;
            hardCeil = Math.min(maxH, Math.max(2, Math.round(maxH * (0.80 + backLift) + nr * 0.45)));
            hardFloor = Math.max(2, Math.min(hardCeil, Math.floor(maxH * 0.52)));
            solidBias = 0.10 - fa * 0.08;
          }
        } else if (archetype === 'twin_peaks') {
          // Two bold opposing towers on screen-left (-X,+Z) & screen-right (+X,-Z) split by a deep open canyon!
          const screenX = (ux - uz) * 0.5;
          const absSide = Math.abs(screenX);
          const p2 = formSpireCores[0];
          const d1 = modernCrown ? Math.hypot(lx - modernCrown[0], lz - modernCrown[1]) : 9;
          const d2 = p2 ? Math.hypot(lx - p2.x, lz - p2.z) : 9;
          const nearestPeak = Math.min(d1, d2);
          if (absSide < 0.32 && nearestPeak > 1.05) {
            targetY = 0.10 + (macroM - 0.5) * 0.25;
            hardCeil = nr > 0.82 ? 1 : 0;
            hardFloor = 0;
            solidBias = -0.28;
            isVoid = true;
          } else {
            const towerT = Math.max(0, 1.0 - nearestPeak * 0.34);
            const wingRamp = Math.max(0, (absSide - 0.24) / 0.76);
            targetY = maxH * (0.28 + 0.72 * Math.max(towerT, wingRamp * 0.82)) + formNoise * 0.72;
            hardCeil = Math.min(maxH, Math.max(1, Math.round(targetY + 0.55)));
            hardFloor = nearestPeak <= 1.15 ? Math.max(2, Math.min(hardCeil, Math.floor(maxH * 0.58))) : 0;
            solidBias = (nearestPeak <= 1.2 ? 0.16 : 0.02) - fa * 0.08;
          }
        } else if (archetype === 'solar_amphitheater') {
          // Classical U-shaped stepped amphitheater: high back crescent opening onto a low sunlit front stage (+X,+Z)!
          const depth = (ux + uz) * 0.5;
          const wing = Math.abs(ux - uz) * 0.5;
          const inFrontBowl = depth > -0.05 && wing < 0.58;
          if (inFrontBowl) {
            const bowlStep = Math.max(0, (0.35 - depth) * 0.55);
            targetY = maxH * (0.08 + bowlStep * 0.35) + formNoise * 0.38;
            hardCeil = depth > 0.32 ? 1 : Math.max(1, Math.round(maxH * 0.32));
            hardFloor = 0;
            solidBias = -0.16;
            isVoid = true;
          } else {
            const backCurve = Math.max(0, (0.55 - depth) / 1.55);
            const armCurve = wing * 0.36;
            const crescent = Math.min(1.0, backCurve * 0.82 + armCurve);
            targetY = maxH * (0.22 + crescent * 0.78) + formNoise * 0.70;
            hardCeil = Math.min(maxH, Math.max(1, Math.round(targetY + 0.55)));
            hardFloor = depth < -0.35 ? Math.max(2, Math.min(hardCeil, Math.floor(maxH * 0.50))) : 0;
            solidBias = 0.08 - fa * 0.08;
          }
        } else if (archetype === 'cloud_spires') {
          // Slender needle-like sky-spires separated by deep open air chasms!
          const allSpires = [
            ...(modernCrown ? [{ x: modernCrown[0], z: modernCrown[1], h: maxH }] : []),
            ...formSpireCores,
          ];
          let bestH = 0.15;
          let minD = 9;
          for (const sp of allSpires) {
            const d = Math.hypot(lx - sp.x, lz - sp.z);
            if (d < minD) minD = d;
            if (d < 0.01) bestH = Math.max(bestH, sp.h);
            else if (d <= 1.05) bestH = Math.max(bestH, Math.max(1, sp.h * 0.46));
          }
          if (minD > 1.15) {
            targetY = 0.15 + (macroM - 0.5) * 0.35;
            hardCeil = nr > 0.76 ? 1 : 0;
            hardFloor = 0;
            solidBias = -0.30;
            isVoid = true;
          } else if (minD > 0.2) {
            targetY = bestH + formNoise * 0.62;
            hardCeil = Math.max(1, Math.min(maxH - 1, Math.round(bestH + nr * 0.6)));
            hardFloor = 0;
            solidBias = -0.04;
          } else {
            targetY = bestH;
            hardCeil = Math.min(maxH, Math.round(bestH));
            hardFloor = Math.max(1, Math.round(bestH) - 1);
            solidBias = 0.22;
          }
        } else {
          // `hanging_oasis`: diagonal cascading waterfall spine with dramatic side overhangs & cantilevered decks!
          const diagProgress = (ux * 0.65 + uz * 0.65 * ridgeDiag + 1.3) / 2.6;
          const spineDist = Math.abs(ux - uz * ridgeDiag) * 0.5;
          const waveTerrace = Math.sin(diagProgress * Math.PI * 2.0) * 0.16;
          targetY = maxH * (0.94 - diagProgress * 0.70 - spineDist * 0.32 + waveTerrace) + formNoise * 1.05;
          hardCeil = Math.min(maxH, Math.max(1, Math.round(targetY + 0.85)));
          hardFloor = 0;
          solidBias = -0.08;
        }

        if (form !== archetype) {
          const footprint = form === 'brick_terrace' ? .58 - .25 * ux + .14 * uz * ridgeDiag
            : form === 'brick_palace' ? 1 - .57 * uCheb : .28 + .29 * Math.abs(ux - uz);
          const tier = 2 * Math.round((maxH * footprint + formNoise * .85) / 2);
          targetY = Math.max(1, Math.min(maxH, tier));
          hardCeil = targetY;
          hardFloor = Math.max(0, targetY - (form === 'brick_bridge' ? 2 : 1));
          solidBias = .12;
        }
        targetY = Math.max(0.1, Math.min(maxH + 0.35, targetY));
        formCeil[colIdx] = Math.max(0, Math.min(maxH, hardCeil));
        formFloor[colIdx] = Math.max(0, Math.min(formCeil[colIdx], hardFloor));
        formVoidMask[colIdx] = isVoid ? 1 : 0;

        for (let y = 0; y < levels; y++) {
          const rawN = fbm3D(seed, sx, oy + (y - maxH * 0.5) * freqV, sz, octaves, 2.05, fbmGain);
          const n3 = Math.max(0, Math.min(1, 0.5 + (rawN - 0.5) * 1.65));
          const delta = y - targetY;
          // Floating-island 3D overhang carving: open shaded air cavities at mid-altitudes beneath
          // upper dense shelves so cantilevered balconies, platforms & colonnades float over lower courts!
          const underCarve = (!isVoid && y >= 1 && y <= maxH - 2 && y > formFloor[colIdx] && n3 < 0.48)
            ? fa * (0.48 - n3) * 0.58
            : 0;
          const upperShelfLift = (!isVoid && y >= 2 && delta > 0 && delta <= 1.35 && n3 > 0.56)
            ? fa * (n3 - 0.56) * 0.55
            : 0;
          let val;
          if (y <= formFloor[colIdx]) {
            val = 0.70 + (n3 - 0.5) * (0.18 + nr * 0.14) + Math.max(0, solidBias * 0.35) - fa * 0.08;
          } else if (delta <= 0) {
            val = 0.55 + solidBias + (n3 - 0.5) * n3Amp + Math.min(0.16, -delta * 0.06) - underCarve;
          } else {
            val = 0.38 - delta * 0.28 + solidBias * 0.30 + (n3 - 0.5) * (n3Amp * 0.65) + upperShelfLift;
          }
          density[idxOf(lx, y, lz)] = Math.max(0.03, Math.min(0.98, val));
        }
        continue;
      }

      // Legacy (locationId === undefined && !explicitArchetype) exact path
      let targetY;
      if (archetype === 'solar_amphitheater') {
        const frontRamp = (rx + rz) * 0.34;
        const wingLift = Math.max(0, rHoriz - 0.38) * 0.62;
        targetY = maxH * (0.64 - frontRamp + wingLift) + mOff * 0.65;
        if (rx > -0.15 && rz > -0.15 && rHoriz < 0.72) {
          targetY = Math.min(targetY, maxH * 0.38 + mOff * 0.25);
        }
      } else if (archetype === 'imperial_ziggurat') {
        const cheb = Math.max(Math.abs(rx - peakOffX * 0.55), Math.abs(rz - peakOffZ * 0.55));
        const stepped = Math.round((1.05 - cheb * 0.78) * 4) / 4;
        targetY = maxH * stepped + mOff * 0.55;
      } else if (archetype === 'hanging_oasis') {
        const diag = (rx - rz * ridgeDiag) * 0.52;
        const spine = Math.abs((rx + ridgeDiag * rz) * 0.707);
        targetY = maxH * (0.86 - spine * 0.72 + diag * 0.22) + mOff * 0.90;
        if (canyonSlot >= 0 && ((canyonAxisX ? lx : lz) === canyonSlot)) {
          targetY = Math.min(targetY, 0.55);
        }
      } else if (archetype === 'cloud_spires') {
        const sp1 = Math.hypot(rx - 0.64, rz - 0.56);
        const sp2 = Math.hypot(rx + 0.64, rz - 0.42);
        const sp3 = Math.hypot(rx - 0.12, rz + 0.68);
        const nearest = Math.min(sp1, sp2, sp3);
        targetY = maxH * (1.06 - nearest * 1.05) + mOff * 0.72;
      } else if (archetype === 'citadel') {
        const rPeak = Math.hypot(rx - peakOffX, rz - peakOffZ);
        targetY = maxH * (1.02 - rPeak * 0.62) + mOff;
      } else if (archetype === 'twin_peaks') {
        const p1 = Math.hypot(rx - 0.62, rz - 0.48);
        const p2 = Math.hypot(rx + 0.62, rz + 0.48);
        targetY = maxH * (0.98 - Math.min(p1, p2) * 0.68) + mOff;
        if (canyonSlot >= 0) {
          const inCanyon = canyonAxisX ? lx === canyonSlot : lz === canyonSlot;
          if (inCanyon) targetY = Math.min(targetY, 0.4);
        }
      } else if (archetype === 'cloister') {
        const ringDist = Math.abs(rHoriz - 0.84);
        targetY = maxH * (0.90 - ringDist * 0.64) + mOff;
        if (rHoriz < 0.46) targetY = Math.min(targetY, 0.5);
      } else {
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

  let crownX = rng.int(0, Math.min(1, spanX - 1));
  let crownZ = rng.int(0, Math.min(1, spanZ - 1));
  let basinX = crownX + 1 < spanX ? crownX + 1 : crownX - 1;
  let basinZ = crownZ;
  let wingZ = crownZ + 1 < spanZ ? crownZ + 1 : crownZ - 1;
  let wingX = crownX;
  let crossing;
  if (modernMode && modernCrown && modernBasin) {
    crownX = modernCrown[0];
    crownZ = modernCrown[1];
    basinX = modernBasin[0];
    basinZ = modernBasin[1];
    if (modernWing) {
      wingX = modernWing[0];
      wingZ = modernWing[1];
    } else {
      wingX = crownX;
      wingZ = crownZ;
    }

    // Add a dramatic floating sky-gallery + colonnaded arcade pier across ALL forms (when floatingAiriness >= 0.2)
    // so every sanctuary retains true Hanging Gardens floating-island depth over shaded lower courts!
    const wantsCrossing = levels >= 4 && fa >= 0.20;
    if (wantsCrossing) {
      const crossings = [];
      for (const [mx, mz] of ownedCells) {
        if ((mx === crownX && mz === crownZ) || (mx === basinX && mz === basinZ)) continue;
        if (formSpireCores.some((s) => s.x === mx && s.z === mz)) continue;
        const mCol = mz * spanX + mx;
        // Respect each form's signature carved negative space:
        // - `twin_peaks`: bridge strictly across the central canyon (`|nx - nz| <= 0.38`)
        // - `cloister`: frame the tall colonnaded outer ring (keep inner sunken court open!)
        // - `solar_amphitheater`: keep the sunlit front arena bowl wide open!
        // - `cloud_spires`: stay off the low misty sea plinth (`ceil > 0` or directly linking two spires)
        const canyonFit = archetype === 'twin_peaks' ? Math.abs(normX(mx) - normZ(mz)) : 0;
        if (archetype === 'twin_peaks' && canyonFit > 0.38) continue;
        if ((archetype === 'cloister' || archetype === 'solar_amphitheater') && formVoidMask?.[mCol]) continue;
        // Search BOTH straight skybridges (`bridge`) AND 90° corner aerial galleries (`platform_l`),
        // just like the classic floating-island generator!
        for (const from of DIRS_3D.slice(0, 4)) {
          const ax = mx + from.dx, az = mz + from.dz;
          if (!owned(ax, az) || (ax === basinX && az === basinZ)) continue;
          if ((archetype === 'cloister' || archetype === 'solar_amphitheater') && formVoidMask?.[az * spanX + ax]) continue;
          for (const to of DIRS_3D.slice(0, 4)) {
            if (to.dir <= from.dir) continue;
            const bx = mx + to.dx, bz = mz + to.dz;
            if (!owned(bx, bz) || (bx === basinX && bz === basinZ)) continue;
            if ((archetype === 'cloister' || archetype === 'solar_amphitheater') && formVoidMask?.[bz * spanX + bx]) continue;
            if (archetype === 'twin_peaks') {
              const sA = normX(ax) - normZ(az);
              const sB = normX(bx) - normZ(bz);
              if (Math.abs(sA - sB) < 0.45) continue;
            }
            if (archetype === 'cloud_spires') {
              const aSpire = (ax === crownX && az === crownZ) || formSpireCores.some((s) => s.x === ax && s.z === az);
              const bSpire = (bx === crownX && bz === crownZ) || formSpireCores.some((s) => s.x === bx && s.z === bz);
              if (!aSpire && !bSpire) continue;
            }
            const mask = from.bit | to.bit;
            const deck = WFC_PROTOS.findIndex((p) => p.module === 'platform' && p.mountMask === mask);
            if (deck < 0) continue;
            const isStraight = to.dir === from.opp;
            const touchesTower = (ax === crownX && az === crownZ) || (bx === crownX && bz === crownZ)
              || formSpireCores.some((s) => (s.x === ax && s.z === az) || (s.x === bx && s.z === bz));
            const frontView = (!owned(mx + 1, mz) || !owned(mx, mz + 1)) ? 0.75 : 0;
            const zigguratInnerBonus = archetype === 'imperial_ziggurat'
              ? (Math.max(Math.abs(normX(mx)), Math.abs(normZ(mz))) <= 0.65 ? 1.2 : -1.0)
              : 0;
            crossings.push({
              mx, mz,
              ax, az, bx, bz,
              deck,
              portalA: from.opp,
              portalB: to.opp,
              score: (touchesTower ? 2.4 : 0.9) + (isStraight ? 0.55 : 0.25) + frontView + zigguratInnerBonus - canyonFit * 3.0 - Math.hypot(normX(mx), normZ(mz)) * 0.7 + rng.next() * 0.4,
            });
          }
        }
      }
      crossings.sort((a, b) => b.score - a.score);
      modernCrossings = crossings.slice(0, 8);
      if (modernCrossings.length) modernCrossing = modernCrossings[0];
    }
  } else if (parcels) {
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
    wingX = crownX;
  }

  // 1b. Two-pass 3D Cellular Automata macro-shaping (`B456/S23456`) — active in BOTH legacy & modernMode
  //     to sculpt organic floating-island ledges, overhangs, and coherent negative space!
  {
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
    const caStep = modernMode ? (0.045 + nr * 0.035) : 0.07;
    const caNeg = modernMode ? (0.045 + fa * 0.035) : 0.06;
    for (let y = 0; y < levels; y++) {
      for (let lz = 0; lz < spanZ; lz++) {
        for (let lx = 0; lx < spanX; lx++) {
          const id = idxOf(lx, y, lz);
          if (modernMode && formVoidMask?.[lz * spanX + lx] && y > 0) continue;
          const distCrown = Math.abs(lx - crownX) + Math.abs(lz - crownZ);
          const isBasinCol = lx === basinX && lz === basinZ;
          const anchorBoost = !isBasinCol && distCrown === 1 && y <= 4 ? (modernMode ? 0.09 : 0.14) : 0;
          density[id] = Math.max(0.04, Math.min(0.98, density[id] + (caSolid[id] ? caStep : -caNeg) + anchorBoost));
        }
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
      && proto.pattern.every(p => p.match === 'air' || p.match === 'open_or_stair' || owned(lx + p.dx, lz + p.dz));
  }

  const initDomains = neighbors.map(({ lx, y, lz }) => {
    if (parcels && !owned(lx, lz)) {
      const height = Math.min(2, plannedHeights?.[lz + start]?.[lx + start] ?? 0);
      return [y <= height ? PROTO_WALL : PROTO_AIR];
    }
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
        if (ty >= levels && (pat.match === 'air' || pat.match === 'open_or_stair' || pat.match === 'not_arcade')) continue;
        if (pat.match !== 'air' && pat.match !== 'open_or_stair') return false;
      }
      return true;
    };
    // Helper: ensure a straight, inner-corner, or outer-corner stair never lands on the summit shrine,
    // the y=0 plunge basin, or the primary water-distribution wing!
    const stairBlockedByAnchor = (proto, sx, sy, sz) => {
      const d0 = DIRS_3D[proto.facing];
      const opp0 = DIRS_3D[d0.opp];
      const d1 = DIRS_3D[(proto.facing + 1) & 3];
      const opp1 = DIRS_3D[d1.opp];
      const upTargets = proto.module === 'stair'
        ? [[sx + d0.dx, sz + d0.dz]]
        : proto.module === 'stair_inner'
          ? [[sx + d0.dx, sz + d0.dz], [sx + d1.dx, sz + d1.dz]]
          : [[sx + d0.dx + d1.dx, sz + d0.dz + d1.dz]];
      const dnTargets = proto.module === 'stair'
        ? [[sx + opp0.dx, sz + opp0.dz]]
        : proto.module === 'stair_inner'
          ? [[sx + opp0.dx, sz + opp0.dz], [sx + opp1.dx, sz + opp1.dz], [sx + opp0.dx + opp1.dx, sz + opp0.dz + opp1.dz]]
          : [[sx + opp0.dx, sz + opp0.dz], [sx + opp1.dx, sz + opp1.dz]];
      if (upTargets.some(([ux, uz]) => ux === crownX && uz === crownZ && sy === levels - 1)) return true;
      if (dnTargets.some(([dx2, dz2]) => dx2 === basinX && dz2 === basinZ && sy - 1 === 0)) return true;
      if (upTargets.some(([ux, uz]) => ux === basinX && uz === basinZ && sy === 0)) return true;
      if ((modernMode ? true : sy <= 1) && (
        (sx === wingX && sz === wingZ)
        || upTargets.some(([ux, uz]) => ux === wingX && uz === wingZ)
        || dnTargets.some(([dx2, dz2]) => dx2 === wingX && dz2 === wingZ)
      )) return true;
      return false;
    };

    // Guide each Form's architectural silhouette WITHOUT turning the castle into a solid brick slab:
    // - Inside carved form voids (`isVoidCol`: Cloister courtyard, Twin Peaks canyon, Amphitheater front stage,
    //   Cloud Spires misty sea), cap above `ceilY` to air + ramping stairs so the form silhouette stays crisp!
    // - Outside voids, allow floating cantilevered decks (`balcony`, `platform`, `bridge`, `loggia`) AND all
    //   three stair families (`stair`, `stair_inner`, `stair_outer`) to soar 1-2 tiers above `ceilY`, AND never
    //   lock `formFloor` to solid `[PROTO_WALL]` so open colonnades, arcades & floating overhangs flourish!
    let forbidAirHere = false;
    if (modernMode && formCeil) {
      const colIdx = lz * spanX + lx;
      const ceilY = formCeil[colIdx];
      const floorY = formFloor ? formFloor[colIdx] : 0;
      const isVoidCol = Boolean(formVoidMask?.[colIdx]);
      const isCrownCol = lx === crownX && lz === crownZ;
      const isBasinCol = lx === basinX && lz === basinZ;
      const isSpireCol = formSpireCores.some((s) => s.x === lx && s.z === lz);
      const isBridgeCol = Boolean(modernCrossing && (
        (lx === modernCrossing.mx && lz === modernCrossing.mz)
        || (lx === modernCrossing.ax && lz === modernCrossing.az)
        || (lx === modernCrossing.bx && lz === modernCrossing.bz)
      ));
      if (!isCrownCol && !isSpireCol && !isBridgeCol && y > ceilY) {
        const overhangReach = !isVoidCol && fa >= 0.45 ? 2 : 1;
        if (y <= ceilY + overhangReach && y >= 1 && y <= levels - 2 && !(archetype === 'cloud_spires' && ceilY === 0)) {
          const skyDom = [PROTO_AIR];
          if (y === ceilY + 1) {
            for (const st of PROTO_ALL_STAIRS) {
              const proto = WFC_PROTOS[st];
              if (!stairBlockedByAnchor(proto, lx, y, lz) && checkProtoBounds(st)) skyDom.push(st);
            }
          }
          if (!isVoidCol && fa >= 0.25) {
            for (const b of PROTO_BALCONIES) if (checkProtoBounds(b)) skyDom.push(b);
            for (const cb of PROTO_CORNER_BALCONIES) if (checkProtoBounds(cb)) skyDom.push(cb);
            for (const br of PROTO_BRIDGES) if (checkProtoBounds(br)) skyDom.push(br);
            for (const pl of PROTO_PLATFORMS_L) if (checkProtoBounds(pl)) skyDom.push(pl);
            for (const pt of PROTO_PLATFORMS_T) if (checkProtoBounds(pt)) skyDom.push(pt);
            if (y === ceilY + 1) {
              for (const lg of PROTO_LOGGIAS) if (checkProtoBounds(lg)) skyDom.push(lg);
            }
          }
          return skyDom;
        }
        return [PROTO_AIR];
      }
      // Inside a form's structural silhouette (`y <= floorY`), forbid empty `PROTO_AIR` ONLY while keeping
      // `column`, `arcade`, `balcony`, `platform`, `bridge`, `loggia`, and all stairs open so towers stay
      // tall & unmistakable WITHOUT turning into solid brick slabs!
      if (!isBasinCol && !isBridgeCol && floorY >= 1 && y <= floorY) {
        forbidAirHere = true;
      }
    }
    const dom = (parcels && y === 0) || forbidAirHere ? [PROTO_WALL] : [PROTO_AIR, PROTO_WALL];

    if (y <= levels - 2 && checkProtoBounds(PROTO_COLUMN)) dom.push(PROTO_COLUMN);
    if (y >= 1) {
      for (const b of PROTO_BALCONIES) if (checkProtoBounds(b)) dom.push(b);
      for (const cb of PROTO_CORNER_BALCONIES) if (checkProtoBounds(cb)) dom.push(cb);
      for (const br of PROTO_BRIDGES) if (checkProtoBounds(br)) dom.push(br);
      for (const pl of PROTO_PLATFORMS_L) if (checkProtoBounds(pl)) dom.push(pl);
      for (const pt of PROTO_PLATFORMS_T) if (checkProtoBounds(pt)) dom.push(pt);
    }
    if (y <= 4) {
      // Keep the summit's primary water-distribution wing (`wingX, wingZ`) free of sloped buttresses
      // in modernMode so the Summit Shrine ALWAYS has an unobstructed downhill waterfall cascade!
      const isModernWaterWing = modernMode && lx === wingX && lz === wingZ;
      if (!isModernWaterWing) {
        for (const bt of PROTO_BUTTRESSES) if (checkProtoBounds(bt)) dom.push(bt);
      }
    }
    if (y >= 1 && y <= levels - 2) {
      for (const ar of PROTO_ARCADES) if (checkProtoBounds(ar)) dom.push(ar);
      for (const lg of PROTO_LOGGIAS) if (checkProtoBounds(lg)) dom.push(lg);
    }
      // In location/customized floating castles, require y >= 1 for stairs so no stair ever steps
      // off the lowest floating terrace directly into empty cloud void!
      // Include all 3 stair families (`stair`, `stair_inner`, `stair_outer`) natively in AC-3 WFC
      // so the solver co-adapts terrace ledges, headroom, and chiral corner-stair joins!
      if ((modernMode ? y >= 1 : true) && y <= levels - 2) {
        const stairPool = modernMode ? PROTO_ALL_STAIRS : PROTO_STAIRS;
        for (const st of stairPool) {
          const proto = WFC_PROTOS[st];
          if (!stairBlockedByAnchor(proto, lx, y, lz) && checkProtoBounds(st)) dom.push(st);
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
  // Ensure the summit pier always connects into the main body via its ground wing.
  if (modernMode && modernWing) {
    const wCeil = formCeil ? formCeil[wingZ * spanX + wingX] : 1;
    for (let y = 0; y <= Math.max(1, wCeil); y++) {
      initDomains[idxOf(wingX, y, wingZ)] = [PROTO_WALL];
    }
  } else {
    initDomains[idxOf(wingX, 0, wingZ)] = [PROTO_WALL];
    initDomains[idxOf(wingX, 1, wingZ)] = [PROTO_WALL];
  }

  // Pin secondary architectural spire / twin-peak towers in modernMode!
  if (modernMode && formSpireCores.length > 0) {
    for (const sp of formSpireCores) {
      const h = Math.min(levels - 1, Math.max(1, Math.round(sp.h)));
      for (let y = 0; y < levels; y++) {
        initDomains[idxOf(sp.x, y, sp.z)] = [y <= h ? PROTO_WALL : PROTO_AIR];
      }
    }
  }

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

  // Form-specific architectural grammar weights — buoyant floating-island balance across ALL 6 forms
  // so every castle feels sculptural, cantilevered, and airy while keeping unmistakably distinct forms!
  const ARCHETYPE_MODULE_WEIGHTS = {
    imperial_ziggurat: { air: 0.90, wall: 1.50, column: 1.05, arcade: 1.15, bridge: 1.15, platform: 1.25, stair: 1.45, loggia: 1.05, balcony: 1.10, buttress: 1.30 },
    cloister:          { air: 1.02, wall: 0.95, column: 2.35, arcade: 2.55, bridge: 1.15, platform: 1.10, stair: 1.35, loggia: 2.10, balcony: 0.95, buttress: 0.45 },
    twin_peaks:        { air: 1.16, wall: 1.30, column: 1.40, arcade: 1.45, bridge: 2.45, platform: 1.95, stair: 1.45, loggia: 1.25, balcony: 1.15, buttress: 1.55 },
    solar_amphitheater:{ air: 1.06, wall: 0.98, column: 1.95, arcade: 2.15, bridge: 1.15, platform: 1.20, stair: 2.10, loggia: 1.85, balcony: 0.95, buttress: 0.55 },
    cloud_spires:      { air: 1.52, wall: 1.45, column: 1.85, arcade: 1.65, bridge: 1.35, platform: 1.15, stair: 1.05, loggia: 1.30, balcony: 1.15, buttress: 1.65 },
    hanging_oasis:     { air: 1.22, wall: 0.52, column: 1.35, arcade: 1.35, bridge: 3.30, platform: 3.50, stair: 1.45, loggia: 2.65, balcony: 2.95, buttress: 0.45 },
  };
  const archWeights = form !== archetype
    ? { ...ARCHETYPE_MODULE_WEIGHTS[archetype], wall: 2.8, stair: .8, balcony: .72 }
    : modernMode ? (ARCHETYPE_MODULE_WEIGHTS[archetype] || null) : null;
  const floatDeckMul = modernMode ? (0.55 + fa * 1.15) : 1.0;
  const floatWallMul = modernMode ? (1.30 - fa * 0.52) : 1.0;

  function protoWeight(id, pIdx, wave) {
    const d = density[id];
    const { lx, y, lz, list } = neighbors[id];
    const proto = WFC_PROTOS[pIdx];
    const mod = proto.module;
    const isExterior = lx === 0 || lx === spanX - 1 || lz === 0 || lz === spanZ - 1;
    const weightMod = isStairModule(mod) ? 'stair' : mod;
    const locMul = locWeights ? (locWeights[weightMod] ?? 1.0) : 1.0;
    const archMul = archWeights ? (archWeights[weightMod] ?? 1.0) : 1.0;
    const airMul = mod === 'wall'
      ? floatWallMul
      : (mod === 'bridge' || mod === 'platform' || mod === 'balcony' || mod === 'column' || mod === 'arcade' || mod === 'loggia')
        ? floatDeckMul
        : 1.0;
    let baseW = 0.1;
    if (mod === 'air') {
      baseW = d < 0.34 ? (3.4 + (0.34 - d) * 4.0) : (1.00 - d) * 1.35;
      if (modernMode && formFloor && y <= formFloor[lz * spanX + lx]) baseW *= (0.14 + fa * 0.14);
      if (modernMode && formCeil) {
        const ceilHere = formCeil[lz * spanX + lx];
        const isVoidCol = Boolean(formVoidMask?.[lz * spanX + lx]);
        if (y > ceilHere + (isVoidCol ? 1 : 2)) baseW *= 8.0;
        else if (y > ceilHere) baseW *= isVoidCol ? 1.55 : (1.45 - fa * 0.35);
      }
    } else if (mod === 'wall') {
      let w = y === 0 ? (0.34 + d * 0.80) : d * (y === 1 ? 1.00 : 0.88);
      if (wave && y > 0) {
        const belowDom = wave[idxOf(lx, y - 1, lz)];
        if (belowDom.length === 1 && WFC_PROTOS[belowDom[0]].module === 'arcade') w *= 0.52;
      }
      baseW = w;
    } else if (mod === 'column') {
      baseW = d * 0.64 + (y > 0 ? 0.16 : 0);
    } else if (mod === 'arcade') {
      if (!(d > 0.32 && y >= 1 && y <= levels - 2)) {
        baseW = 0.14;
      } else {
        let cloisterBonus = 0;
        if (wave) {
          for (const { nb, dir } of list) {
            if (dir < 4 && wave[nb].length === 1 && WFC_PROTOS[wave[nb][0]].module === 'arcade') {
              cloisterBonus = 0.30;
              break;
            }
          }
        }
        baseW = 0.42 + d * 0.52 + (isExterior ? 0.14 : 0) + cloisterBonus;
      }
    } else if (mod === 'bridge') {
      baseW = (d > 0.24 && y >= 1 && y <= levels - 2) ? (2.25 + d * 0.75) : 0.30;
    } else if (mod === 'platform') {
      baseW = (d > 0.24 && y >= 1 && y <= levels - 2) ? (2.30 + d * 0.78) : 0.30;
    } else if (mod === 'stair') {
      baseW = (d > 0.22 && y <= levels - 2) ? (3.6 + d * 0.72 + (isExterior ? 0.65 : 0)) : 0.45;
    } else if (mod === 'stair_inner') {
      const innerFormBoost = (archetype === 'cloister' || archetype === 'solar_amphitheater') ? 1.45 : 1.25;
      baseW = (y <= levels - 2) ? (5.2 + d * 0.75 + (isExterior ? 0.45 : 0.95)) * innerFormBoost : 0.45;
    } else if (mod === 'stair_outer') {
      const outerFormBoost = (archetype === 'imperial_ziggurat' || archetype === 'solar_amphitheater') ? 1.55 : 1.35;
      baseW = (y <= levels - 2) ? (5.8 + d * 0.72 + (isExterior ? 0.85 : 0.65)) * outerFormBoost : 0.45;
    } else if (mod === 'loggia') {
      baseW = (d > 0.30 && y >= 1) ? (2.45 + d * 0.75 + (isExterior ? 0.45 : 0)) : 0.24;
    } else if (mod === 'balcony') {
      const cornerBonus = proto.id.startsWith('balcony_corner') ? 0.28 : 0;
      baseW = d > 0.24 ? (2.05 + d * 0.72 + cornerBonus) : 0.32;
    } else if (mod === 'buttress') {
      baseW = (d > 0.28 && y <= 4) ? (2.65 + d * 0.70 + (isExterior ? 0.55 : 0)) : 0.24;
    }
    return baseW * locMul * archMul * airMul;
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

  // Contradiction-proof floating sky-gallery + cantilevered overhang seeding (AC-3 verified via `propagate(trial)`
  // before committing so floating decks & colonnaded piers NEVER trigger solver fallback!).
  if (modernMode) {
    let committedCrossing = null;
    const baseBridgeY = archetype === 'twin_peaks'
      ? levels - 2
      : Math.max(2, Math.min(levels - 2, Math.round((levels - 1) * (0.56 + fa * 0.14))));
    const bridgeHeights = [...new Set([
      Math.min(levels - 1, Math.max(2, baseBridgeY)),
      Math.min(levels - 1, Math.max(2, baseBridgeY - 1)),
      2,
    ])];
    outerCross: for (const cand of modernCrossings) {
      const { mx, mz, ax, az, bx, bz, deck, portalA, portalB } = cand;
      for (const bridgeY of bridgeHeights) {
        if (!initDomains[idxOf(mx, bridgeY, mz)].includes(deck)) continue;
        for (const tryColonnade of (fa >= 0.35 ? [true, false] : [false])) {
          const trial = initDomains.slice();
          for (let y = 0; y < levels; y++) {
            if (y === 0) trial[idxOf(mx, y, mz)] = [PROTO_WALL];
            else if (y === bridgeY) trial[idxOf(mx, y, mz)] = [deck];
            else trial[idxOf(mx, y, mz)] = [PROTO_AIR];
          }
          let usedColPier = false;
          for (const [px, pz, portal] of [[ax, az, portalA], [bx, bz, portalB]]) {
            if (px === crownX && pz === crownZ) continue;
            if (formSpireCores.some((s) => s.x === px && s.z === pz)) continue;
            const arcProto = PROTO_ARCADES[portal];
            const canCol = tryColonnade && !usedColPier && bridgeY >= 2
              && trial[idxOf(px, bridgeY - 1, pz)].includes(arcProto)
              && trial[idxOf(px, 0, pz)].includes(PROTO_COLUMN);
            if (canCol) {
              usedColPier = true;
              for (let y = 0; y < bridgeY - 1; y++) trial[idxOf(px, y, pz)] = [PROTO_COLUMN];
              trial[idxOf(px, bridgeY - 1, pz)] = [arcProto];
              trial[idxOf(px, bridgeY, pz)] = [PROTO_WALL];
            } else {
              for (let y = 0; y <= bridgeY; y++) trial[idxOf(px, y, pz)] = [PROTO_WALL];
            }
            for (let y = bridgeY + 1; y < levels; y++) trial[idxOf(px, y, pz)] = [PROTO_AIR];
          }
          const verify = trial.slice();
          if (propagate(verify)) {
            for (let k = 0; k < count; k++) initDomains[k] = trial[k];
            committedCrossing = cand;
            break outerCross;
          }
        }
      }
    }
    modernCrossing = committedCrossing;

    if (fa >= 0.35 && archetype !== 'cloud_spires' && levels >= 4 && ownedCells.length >= 9) {
      const targetCantilevers = archetype === 'hanging_oasis' || fa >= 0.72 ? 2 : 1;
      let placedCantilevers = 0;
      const usedCantCols = new Set();
      const bridgeDeckY = Math.min(levels - 2, Math.max(2, Math.round((levels - 1) * (0.50 + fa * 0.14))));
      const candCells = ownedCells.slice().sort((a, b) => {
        const fa1 = (!owned(a[0] + 1, a[1]) || !owned(a[0], a[1] + 1)) ? 1 : 0;
        const fa2 = (!owned(b[0] + 1, b[1]) || !owned(b[0], b[1] + 1)) ? 1 : 0;
        return (fa2 - fa1) || (rng.next() - 0.5);
      });
      for (const [bx, bz] of candCells) {
        if (placedCantilevers >= targetCantilevers) break;
        if ((bx === crownX && bz === crownZ) || (bx === basinX && bz === basinZ) || (bx === wingX && bz === wingZ)) continue;
        if (formVoidMask?.[bz * spanX + bx]) continue;
        if (usedCantCols.has(`${bx},${bz}`)) continue;
        if (modernCrossing && ((bx === modernCrossing.mx && bz === modernCrossing.mz)
          || (bx === modernCrossing.ax && bz === modernCrossing.az)
          || (bx === modernCrossing.bx && bz === modernCrossing.bz))) continue;
        for (const d of DIRS_3D.slice(0, 4)) {
          const wx2 = bx + d.dx, wz2 = bz + d.dz;
          if (!owned(wx2, wz2) || (wx2 === basinX && wz2 === basinZ)) continue;
          if (usedCantCols.has(`${wx2},${wz2}`)) continue;
          const balProto = PROTO_BALCONIES[d.dir];
          if (!initDomains[idxOf(bx, bridgeDeckY, bz)].includes(balProto)) continue;
          const trial = initDomains.slice();
          for (let y = 1; y < levels; y++) {
            trial[idxOf(bx, y, bz)] = [y === bridgeDeckY ? balProto : PROTO_AIR];
          }
          if (!(wx2 === crownX && wz2 === crownZ) && !formSpireCores.some((s) => s.x === wx2 && s.z === wz2)) {
            for (let y = 0; y <= bridgeDeckY; y++) trial[idxOf(wx2, y, wz2)] = [PROTO_WALL];
          }
          const verify = trial.slice();
          if (propagate(verify)) {
            for (let k = 0; k < count; k++) initDomains[k] = trial[k];
            usedCantCols.add(`${bx},${bz}`);
            usedCantCols.add(`${wx2},${wz2}`);
            placedCantilevers++;
            break;
          }
        }
      }
    }
  }

  let collapsed = solve(initDomains);
  if (!collapsed) {
    const fallbackDomains = neighbors.map(({ lx, y, lz }, id) => {
      if (lx === crownX && lz === crownZ) return [PROTO_WALL];
      if (modernMode) {
        const sp = formSpireCores.find((s) => s.x === lx && s.z === lz);
        if (sp) return [y <= sp.h ? PROTO_WALL : PROTO_AIR];
      }
      if (lx === basinX && lz === basinZ && y === 0) return [PROTO_WALL];
      if (lx === basinX && lz === basinZ && y >= 1) return [PROTO_AIR];
      if (parcels) {
        if (!owned(lx, lz) || y === 0) return initDomains[id];
        if (modernMode && formCeil && y > formCeil[lz * spanX + lx]) return [PROTO_AIR];
        return [PROTO_AIR, PROTO_WALL];
      }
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

  // 4b. Smart 3D Staircase & Corner-Staircase Placement Pass:
  //     Places contract-verified straight (`stair`), concave inner-corner (`stair_inner`),
  //     and convex wraparound outer-corner (`stair_outer`) staircases with full 6-face
  //     chiral slope matching (`STAIR_SLOPE_CW <-> STAIR_SLOPE_CCW`) and 3D diagonal checks!
  const minStairY = modernMode ? 1 : 0;
  const protoAt = (id, overrides) => (overrides?.has(id) ? overrides.get(id) : chosen[id]);
  const registerWatchersFor = (id, stIdx) => {
    const { lx, y, lz } = neighbors[id];
    for (const pat of WFC_PROTOS[stIdx].pattern) {
      const tx = lx + pat.dx;
      const ty = y + pat.dy;
      const tz = lz + pat.dz;
      if (!inLocal(tx, ty, tz)) continue;
      const tid = idxOf(tx, ty, tz);
      if (!patternWatchers[tid].includes(id)) patternWatchers[tid].push(id);
    }
  };
  const stairAnchorConflict = (proto, lx, y, lz) => {
    const d0 = DIRS_3D[proto.facing];
    const opp0 = DIRS_3D[d0.opp];
    const d1 = DIRS_3D[(proto.facing + 1) & 3];
    const opp1 = DIRS_3D[d1.opp];
    const upTargets = proto.module === 'stair'
      ? [[lx + d0.dx, lz + d0.dz]]
      : proto.module === 'stair_inner'
        ? [[lx + d0.dx, lz + d0.dz], [lx + d1.dx, lz + d1.dz]]
        : [[lx + d0.dx + d1.dx, lz + d0.dz + d1.dz]];
    const dnTargets = proto.module === 'stair'
      ? [[lx + opp0.dx, lz + opp0.dz]]
      : proto.module === 'stair_inner'
        ? [[lx + opp0.dx, lz + opp0.dz], [lx + opp1.dx, lz + opp1.dz], [lx + opp0.dx + opp1.dx, lz + opp0.dz + opp1.dz]]
        : [[lx + opp0.dx, lz + opp0.dz], [lx + opp1.dx, lz + opp1.dz]];
    if (upTargets.some(([ux, uz]) => ux === crownX && uz === crownZ && y === levels - 1)) return true;
    if (dnTargets.some(([dx2, dz2]) => dx2 === basinX && dz2 === basinZ && y - 1 === 0)) return true;
    if (upTargets.some(([ux, uz]) => ux === basinX && uz === basinZ && y === 0)) return true;
    if ((modernMode ? true : y <= 1) && (
      (lx === wingX && lz === wingZ)
      || upTargets.some(([ux, uz]) => ux === wingX && uz === wingZ)
      || dnTargets.some(([dx2, dz2]) => dx2 === wingX && dz2 === wingZ)
    )) return true;
    return false;
  };
  const canPlaceStair = (id, stIdx, overrides = null) => {
    if (chosen[id] !== PROTO_AIR) return false;
    const { lx, y, lz, list } = neighbors[id];
    if (y < minStairY || y > levels - 2) return false;
    if (lx === crossing?.mx && lz === crossing.mz) return false;
    if (lx === modernCrossing?.mx && lz === modernCrossing.mz) return false;
    if (!owned(lx, lz) || (lx === basinX && lz === basinZ)) return false;
    if (modernMode && formCeil) {
      const ceilHere = formCeil[lz * spanX + lx];
      // A staircase ramps smoothly FROM `y - 1` (<= formCeil) UP TO an already-legal higher
      // terrace at `y`, so allow `y <= ceilHere + 1` everywhere except Cloud Spires' misty floor plinths!
      const maxStairYHere = archetype === 'cloud_spires' && ceilHere === 0 ? 0 : ceilHere + 1;
      if (y > maxStairYHere) return false;
    }
    if (y + 1 < levels && protoAt(idxOf(lx, y + 1, lz), overrides) !== PROTO_AIR) return false;

    const proto = WFC_PROTOS[stIdx];
    if (!independentOfLockedLand(proto, lx, lz)) return false;
    if (stairAnchorConflict(proto, lx, y, lz)) return false;

    // 1. All 6 orthogonal faces against COMPAT_TABLE & grid boundaries
    const presentDirs = new Set(list.map((e) => e.dir));
    for (const { nb, dir } of list) {
      if (!COMPAT_TABLE[stIdx][dir].has(protoAt(nb, overrides))) return false;
    }
    for (const d of DIRS_3D) {
      if (presentDirs.has(d.dir)) continue;
      if (d.dir === 5 && y === 0) continue;
      if (!socketsCompatible(proto.sockets[d.dir], PROFILE.EMPTY)) return false;
    }

    // 2. All 3D diagonal pattern constraints (uphill landing headroom, downhill entry floor, corner flanks)
    for (const pat of proto.pattern) {
      const tx = lx + pat.dx;
      const ty = y + pat.dy;
      const tz = lz + pat.dz;
      if (ty < 0 && (pat.match === 'solid' || pat.match === 'walkable')) continue;
      const nbProto = inLocal(tx, ty, tz) ? WFC_PROTOS[protoAt(idxOf(tx, ty, tz), overrides)] : WFC_PROTOS[PROTO_AIR];
      if (!matchesPatternKind(nbProto, pat.match)) return false;
    }

    // 3. Ensure placing this stair does not violate any existing neighbor's diagonal pattern
    for (const wIdx of patternWatchers[id]) {
      const wp = protoAt(wIdx, overrides);
      if (wp === PROTO_AIR) continue;
      const wProto = WFC_PROTOS[wp];
      const wn = neighbors[wIdx];
      for (const pat of wProto.pattern) {
        if (wn.lx + pat.dx === lx && wn.y + pat.dy === y && wn.lz + pat.dz === lz) {
          if (!matchesPatternKind(proto, pat.match)) return false;
        }
      }
    }
    return true;
  };
  const commitStair = (id, stIdx) => {
    chosen[id] = stIdx;
    registerWatchersFor(id, stIdx);
  };

  const maxPlacedStairs = Math.max(7, Math.floor(spanX * 1.85));
  let placedStairs = 0;

  // Pass 4b-1 (modernMode): Convex Outer Corner Wraparound Trios (2 perpendicular flights + mitered `stair_outer`)!
  // Placed FIRST because a clean wraparound corner needs 3 coordinated adjacent voxels wrapping a terrace corner.
  if (modernMode) {
    const outerTrios = [];
    for (let y = minStairY; y <= levels - 2; y++) {
      for (let lz = 0; lz < spanZ; lz++) {
        for (let lx = 0; lx < spanX; lx++) {
          const cornerId = idxOf(lx, y, lz);
          if (chosen[cornerId] !== PROTO_AIR) continue;
          for (let d = 0; d < 4; d++) {
            const cw = (d + 1) & 3;
            const d0 = DIRS_3D[d];
            const d1 = DIRS_3D[cw];
            const fx0 = lx + d0.dx, fz0 = lz + d0.dz;
            const fx1 = lx + d1.dx, fz1 = lz + d1.dz;
            if (!inLocal(fx0, y, fz0) || !inLocal(fx1, y, fz1)) continue;
            const id0 = idxOf(fx0, y, fz0); // straight stair rising toward cw
            const id1 = idxOf(fx1, y, fz1); // straight stair rising toward d
            const stOuter = PROTO_STAIRS_OUTER[d];
            const st0 = PROTO_STAIRS[cw];
            const st1 = PROTO_STAIRS[d];
            const overrides = new Map([[cornerId, stOuter]]);
            const need0 = chosen[id0] === PROTO_AIR;
            const need1 = chosen[id1] === PROTO_AIR;
            if (need0) overrides.set(id0, st0);
            if (need1) overrides.set(id1, st1);
            if (!need0 && !COMPAT_TABLE[stOuter][d].has(chosen[id0])) continue;
            if (!need1 && !COMPAT_TABLE[stOuter][cw].has(chosen[id1])) continue;
            const okCorner = canPlaceStair(cornerId, stOuter, overrides);
            const ok0 = !need0 || canPlaceStair(id0, st0, overrides);
            const ok1 = !need1 || canPlaceStair(id1, st1, overrides);
            if (okCorner && ok0 && ok1) {
              const cost = 1 + (need0 ? 1 : 0) + (need1 ? 1 : 0);
              const existingBonus = (!need0 ? 1.5 : 0) + (!need1 ? 1.5 : 0);
              outerTrios.push({
                cornerId, stOuter,
                id0, st0, need0,
                id1, st1, need1,
                cost,
                score: existingBonus + (y <= 3 ? 2.4 : 1.3) + rng.next() * 0.5,
              });
            }
          }
        }
      }
    }
    outerTrios.sort((a, b) => b.score - a.score);
    let placedOuterCorners = 0;
    const maxOuterCorners = archetype === 'imperial_ziggurat' || archetype === 'solar_amphitheater' ? 2 : 1;
    for (const trio of outerTrios) {
      if (placedOuterCorners >= maxOuterCorners) break;
      if (placedStairs + trio.cost > maxPlacedStairs) continue;
      // Re-verify full legality atomically before committing
      const overrides = new Map([[trio.cornerId, trio.stOuter]]);
      const need0 = chosen[trio.id0] === PROTO_AIR;
      const need1 = chosen[trio.id1] === PROTO_AIR;
      if (need0) overrides.set(trio.id0, trio.st0);
      if (need1) overrides.set(trio.id1, trio.st1);
      const stillOk = canPlaceStair(trio.cornerId, trio.stOuter, overrides)
        && (!need0 || canPlaceStair(trio.id0, trio.st0, overrides))
        && (!need1 || canPlaceStair(trio.id1, trio.st1, overrides));
      if (!stillOk) continue;
      if (need0) { commitStair(trio.id0, trio.st0); placedStairs++; }
      if (need1) { commitStair(trio.id1, trio.st1); placedStairs++; }
      commitStair(trio.cornerId, trio.stOuter);
      placedStairs++;
      placedOuterCorners++;
    }

    // Pass 4b-2 (modernMode): Concave Inner Corner Stairs (`stair_inner_0..3`) nestled into L-shaped terrace corners
    const innerCands = [];
    for (let y = minStairY; y <= levels - 2; y++) {
      for (let lz = 0; lz < spanZ; lz++) {
        for (let lx = 0; lx < spanX; lx++) {
          const id = idxOf(lx, y, lz);
          if (chosen[id] !== PROTO_AIR) continue;
          for (const stIdx of PROTO_STAIRS_INNER) {
            if (canPlaceStair(id, stIdx)) {
              let joinBonus = 0;
              for (const { nb, dir } of neighbors[id].list) {
                if (dir < 4 && isStairModule(WFC_PROTOS[chosen[nb]].module)) joinBonus = 1.0;
              }
              innerCands.push({ id, stIdx, score: (y <= 3 ? 2.5 : 1.5) + joinBonus + rng.next() * 0.5 });
              break;
            }
          }
        }
      }
    }
    innerCands.sort((a, b) => b.score - a.score);
    for (const cand of innerCands) {
      if (placedStairs >= maxPlacedStairs) break;
      if (canPlaceStair(cand.id, cand.stIdx)) {
        commitStair(cand.id, cand.stIdx);
        placedStairs++;
      }
    }
  }

  // Pass 4b-3: Straight 3D Staircases (`stair_0..3`), preferring seamless connections to existing corner stairs
  const stairCandidates = [];
  for (let y = minStairY; y <= levels - 2; y++) {
    for (let lz = 0; lz < spanZ; lz++) {
      for (let lx = 0; lx < spanX; lx++) {
        const id = idxOf(lx, y, lz);
        if (chosen[id] !== PROTO_AIR) continue;
        for (const stIdx of PROTO_STAIRS) {
          if (canPlaceStair(id, stIdx)) {
            let cornerJoinBonus = 0;
            for (const { nb, dir } of neighbors[id].list) {
              if (dir < 4 && isStairModule(WFC_PROTOS[chosen[nb]].module)) cornerJoinBonus = 0.85;
            }
            stairCandidates.push({ id, stIdx, y, score: (y <= 3 ? 2 : 1) + cornerJoinBonus + rng.next() * 0.5 });
            break;
          }
        }
      }
    }
  }
  stairCandidates.sort((a, b) => b.score - a.score);
  for (const cand of stairCandidates) {
    if (placedStairs >= maxPlacedStairs) break;
    if (canPlaceStair(cand.id, cand.stIdx)) {
      commitStair(cand.id, cand.stIdx);
      placedStairs++;
    }
  }

  // Pass 4b-4: Final sweep for any single `stair_outer` that can now neatly close two adjacent straight stairs!
  if (modernMode && placedStairs < maxPlacedStairs) {
    for (let y = minStairY; y <= levels - 2 && placedStairs < maxPlacedStairs; y++) {
      for (let lz = 0; lz < spanZ && placedStairs < maxPlacedStairs; lz++) {
        for (let lx = 0; lx < spanX && placedStairs < maxPlacedStairs; lx++) {
          const id = idxOf(lx, y, lz);
          if (chosen[id] !== PROTO_AIR) continue;
          for (const stOuter of PROTO_STAIRS_OUTER) {
            if (canPlaceStair(id, stOuter)) {
              commitStair(id, stOuter);
              placedStairs++;
              break;
            }
          }
        }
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
    summit: { x: start + crownX, z: start + crownZ },
    secondaryPeaks: formSpireCores.map((s) => ({ x: start + s.x, z: start + s.z, h: s.h, role: s.role })),
    archetype,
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
