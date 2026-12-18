import * as THREE from 'three';
import { DeterministicRng } from '../../flower/determinism.js';
import { CARDINAL_DIRS } from '../../world/wfcGenerator.js';
import { architecturalParts } from './architecturalParts.js';

export const TILE_SIZE = 1.32;
export const TIER_HEIGHT = 0.94;
export const BASE_FOUNDATION = 0.52;

const half = TILE_SIZE / 2; // 0.66
const channelRadius = 0.22; // Normalized 0.44m water trench
const poolRadius = 0.48; // 0.96m canal basin framed by 0.18m stone coping walks
const springRadius = 0.17; // Shrine spring channel half-width
const bridgeDepth = 0.42;
const curb = 0.076;
const waterLevel = -0.045;
const springLevel = 0.085;
const troughDepth = 0.135;
const tau = Math.PI * 2;

/**
 * Builds one outward-oriented, collision-free colored triangle buffer per unlocked parcel.
 * Every architectural sub-element stays strictly within `[-half, +half]` (except waterfall sheets
 * spilling into a connected lower basin), preventing cross-parcel overlap and Z-fighting.
 */
export function terraceMesh(world, tile, palette, occupied, material) {
  const { x, z, elevation, blockType: kind } = tile;
  const rng = new DeterministicRng(world.seed + ':' + tile.index);
  const order = new DeterministicRng('order:' + world.seed);
  const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);

  // Court-wide normalized architectural proportions
  const columnSides = 8;
  const taper = order.range(0.82, 0.92);
  const rosettePetals = 4 * order.int(2, 3); // Strictly 8 or 12 (4-fold square symmetry!)

  const position = [];
  const color = [];
  const surface = [];
  let finish = 0;

  const top = BASE_FOUNDATION + elevation * TIER_HEIGHT;
  const stone = new THREE.Color(palette.stoneMain);
  const course = new THREE.Color(palette.stoneCourse);
  const trim = new THREE.Color(palette.trimFrieze);
  const cap = new THREE.Color(palette.stoneCap);
  const ivory = new THREE.Color(palette.pillarStone);
  const soil = new THREE.Color(palette.soil);
  const shade = (c, f) => c.clone().multiplyScalar(f);
  const water = new THREE.Color(tile.waterFlow ? palette.water : palette.stoneCourse);
  const troughBed = shade(course, tile.waterFlow ? 0.62 : 0.88);

  const neighbors = CARDINAL_DIRS.map(({ dx, dz }) => {
    const n = world.tiles[(z + dz) * world.size + x + dx];
    return n?.unlocked && n.x === x + dx ? n : null;
  });

  let dir = 2;
  function vertex([u, y, v, progress = 0], c) {
    const { dx, dz } = CARDINAL_DIRS[dir];
    position.push(u * dz + v * dx, y, v * dz - u * dx);
    color.push(c.r, c.g, c.b);
    surface.push(finish, finish === 3 ? Math.max(0, y - top - 0.04) : progress);
  }
  function tri(a, b, c, tint) {
    vertex(a, tint);
    vertex(b, tint);
    vertex(c, tint);
  }
  function quad(a, b, c, d, tint) {
    tri(a, b, c, tint);
    tri(c, d, a, tint);
  }

  function waterPlane(uMin, uMax, vStart, vEnd, y) {
    if (!tile.waterFlow || uMax <= uMin || vEnd <= vStart) return;
    finish = 1;
    // Outward +Y normal: (-u, v0) -> (-u, v1) -> (+u, v1) -> (+u, v0)
    quad([uMin, y, vStart], [uMin, y, vEnd], [uMax, y, vEnd], [uMax, y, vStart], water);
    finish = 0;
  }

  /**
   * Lofts concentric rings with strictly outward (+radial / +Y cap) triangle normals.
   */
  function loft(cx, cz, rings, sides = 0) {
    let prev;
    for (const [y, w, d, tint, bevel = 0.012] of rings) {
      const k = Math.min(bevel, w * 0.42, d * 0.42);
      // Ordered counter-clockwise from +Y (increasing angle sin(a), cos(a) is CW, so reverse to cos(a), -sin(a) or sin(-a), cos(-a))
      const points = sides
        ? Array.from({ length: sides }, (_, i) => {
          const a = (i / sides) * tau;
          const r = w * (i % 2 ? d : 1);
          return [r * Math.sin(a), r * Math.cos(a)];
        })
        : [
          [-w + k, d], [w - k, d], [w, d - k], [w, -d + k],
          [w - k, -d], [-w + k, -d], [-w, -d + k], [-w, d - k],
        ];
      const ring = points.map(([u, v]) => [cx + u, y, cz + v]);
      if (prev) {
        ring.forEach((p, i) => {
          const j = (i + 1) % ring.length;
          quad(prev[i], prev[j], ring[j], p, tint);
        });
      }
      prev = ring;
    }
    const last = rings[rings.length - 1];
    for (let i = 1; i < prev.length - 1; i++) {
      tri(prev[0], prev[i], prev[i + 1], last[3]);
    }
  }

  /**
   * Emits a clean 5-face architectural block (4 vertical sides + top face; no unseen bottom face)
   * with outward normals on every face.
   */
  function slab(u, y, v, w, h, d, tint, bevel = 0.004) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    if (bevel <= 0.006) {
      const hw = w * 0.5;
      const hd = d * 0.5;
      // CCW from +Y: (-x,+z) -> (+x,+z) -> (+x,-z) -> (-x,-z)
      const corners = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]];
      const ring = (level) => corners.map(([du, dv]) => [u + du, level, v + dv]);
      const low = ring(y);
      const high = ring(y + h);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        quad(low[i], low[j], high[j], high[i], tint);
      }
      quad(high[0], high[1], high[2], high[3], shade(tint, 1.06));
      return;
    }
    loft(u, v, [
      [y, w / 2, d / 2, tint, bevel],
      [y + h - bevel, w / 2, d / 2, tint, bevel],
      [y + h, w / 2 - bevel, d / 2 - bevel, shade(tint, 1.06), bevel],
    ]);
  }

  /**
   * Clean, low-poly architectural column (6 rings × 10 sides = 120 tris vs legacy 616 tris!).
   */
  function column(u, v, y, h, radius) {
    const profile = [
      [0.00, 1.36, course],
      [0.09, 1.32, cap],
      [0.13, 1.00, ivory],
      [0.78, taper, ivory],
      [0.83, 1.08, trim],
      [0.91, 1.28, ivory],
    ];
    loft(
      u,
      v,
      profile.map(([f, r, col]) => [y + f * h, r * radius, 0.96, col]),
      columnSides,
    );
    slab(u, y + 0.91 * h, v, 2.55 * radius, 0.09 * h, 2.55 * radius, cap, 0.004);
  }

  /**
   * Compact, proportional date-palm sapling that stays strictly inside its grove planter bed.
   */
  function palm(u, v, h) {
    const leanX = rng.range(-0.045, 0.045);
    const trunk = new THREE.Color(palette.palmTrunk);
    const leaf = new THREE.Color(palette.palmLeaf);
    const segs = 5;
    for (let i = 0; i < segs; i++) {
      const f0 = i / segs;
      const f1 = (i + 1) / segs;
      const y0 = top + 0.04 + f0 * h;
      const y1 = top + 0.04 + f1 * h + 0.008;
      const r = 0.036 - i * 0.0025;
      loft(
        u + leanX * f0 * f0,
        v,
        [
          [y0, r, 1, trunk],
          [y1, r * 1.12, 1, shade(trunk, 0.86 + rng.next() * 0.24)],
        ],
        6,
      );
    }
    const crownU = u + leanX;
    const crownY = top + 0.04 + h;
    const fronds = 8;
    for (let i = 0; i < fronds; i++) {
      const a = i * 2.39996 + rng.range(-0.1, 0.1);
      const maxClear = Math.min(
        0.44 - Math.abs(crownU),
        0.44 - Math.abs(v),
      );
      const reach = Math.min(h * rng.range(0.42, 0.56), Math.max(0.20, maxClear + 0.12));
      const lift = 0.52 - 0.032 * i;
      const frondPt = (t, side) => {
        const w = Math.sin(Math.PI * t) * side * reach * 0.14;
        return [
          crownU + Math.sin(a) * t * reach + Math.cos(a) * w,
          crownY + reach * (lift * t + 0.22 * Math.sin(t * Math.PI) - 0.52 * t * t) - Math.abs(w) * 0.45,
          v + Math.cos(a) * t * reach - Math.sin(a) * w,
        ];
      };
      const green = leaf.clone().lerp(new THREE.Color(0xb8bd58), rng.range(0, 0.35));
      const steps = 4;
      for (let j = 0; j < steps; j++) {
        const t = j / steps;
        const dt = 1 / steps;
        for (const s of [-1, 1]) {
          const p0 = frondPt(t, 0);
          const p1 = frondPt(t + dt, 0);
          const pm = frondPt(t + 0.55 * dt, s);
          if (s > 0) tri(p0, p1, pm, green);
          else tri(p0, pm, p1, shade(green, 0.80));
        }
      }
    }
  }

  const parts = architecturalParts(world.seed, {
    quad,
    tri,
    slab,
    finish: (value) => { finish = value; },
    ivory,
    trim,
  });
  const spans = new DeterministicRng('frame:' + world.seed + ':' + tile.index);
  const links = neighbors.map((n) => n?.elevation === elevation && n.blockType === kind);

  /**
   * Recessed 2-bay blind arcade carved strictly INSIDE `half` (`v <= half - 0.002`)
   * so retaining wall reliefs never protrude into neighboring parcels or collide at corners.
   */
  function arcade(bottom, ceiling) {
    const height = ceiling - bottom;
    if (height < 0.48) return;
    const bays = 2;
    const margin = 0.08;
    const usable = TILE_SIZE - margin * 2;
    const pitch = usable / bays;
    const radius = Math.min(pitch * 0.34, height * 0.36);
    const rise = radius * 0.78;
    const spring = ceiling - rise - 0.06;
    if (spring <= bottom + 0.10) return;

    const shadow = shade(course, 0.42);
    const recessZ = half - 0.028;
    const faceZ = half - 0.006;
    const segs = 7;

    for (let b = 0; b < bays; b++) {
      const center = -usable * 0.5 + (b + 0.5) * pitch;
      // Recessed dark niche backplane
      slab(center, bottom, recessZ - 0.006, radius * 2.02, spring + rise - bottom, 0.012, shadow, 0.001);
      // Flanking pilasters flush within parcel face
      const pierW = 0.058;
      for (const sign of [-1, 1]) {
        const px = center + sign * (radius + pierW * 0.5);
        slab(px, bottom, (recessZ + faceZ) * 0.5, pierW, spring - bottom, faceZ - recessZ, stone, 0.002);
        slab(px, spring - 0.036, (recessZ + faceZ) * 0.5 + 0.002, pierW * 1.22, 0.036, faceZ - recessZ + 0.004, cap, 0.002);
      }
      // 7-voussoir arch ring with terracotta keystone
      const archPt = (ang, r, zPos) => [center + Math.cos(ang) * r, spring + Math.sin(ang) * (rise * (r / radius)), zPos];
      for (let k = 0; k < segs; k++) {
        const a0 = (k * Math.PI) / segs;
        const a1 = ((k + 1) * Math.PI) / segs;
        const isKey = k * 2 + 1 === segs;
        const vCol = isKey ? trim : k % 2 ? cap : stone;
        const rOut = radius + pierW * (isKey ? 0.95 : 0.78);
        // Front face (+Z outward normal)
        quad(archPt(a1, radius, faceZ), archPt(a0, radius, faceZ), archPt(a0, rOut, faceZ), archPt(a1, rOut, faceZ), vCol);
        // Underside soffit
        quad(archPt(a0, radius, recessZ), archPt(a0, radius, faceZ), archPt(a1, radius, faceZ), archPt(a1, radius, recessZ), course);
      }
    }
  }

  const pool = kind === 'canal';
  const channel = kind === 'aqueduct' || kind === 'sluice';
  const stair = kind === 'stair';
  const grove = kind === 'grove';
  const floor = top - (pool || channel ? troughDepth : 0);

  // 1. Core parcel masonry foundation (recessed 0.024 inside half so ashlar & bands sit flush at <= half - 0.002!)
  const coreSpan = TILE_SIZE - 0.048;
  slab(0, 0, 0, coreSpan, Math.max(0.06, floor - 0.036), coreSpan, stone, 0.002);
  // Top deck collar bridging core to parcel seams right beneath floor
  slab(0, Math.max(0.02, floor - 0.06), 0, TILE_SIZE - 0.004, 0.024, TILE_SIZE - 0.004, stone, 0.002);

  for (dir = 0; dir < 4; dir++) {
    const n = neighbors[dir];
    if (n && n.elevation >= elevation) continue;
    const bottom = n ? BASE_FOUNDATION + n.elevation * TIER_HEIGHT : 0;
    const wallH = floor - bottom - 0.11;
    if (wallH > 0.08) {
      const rows = Math.max(1, Math.min(8, Math.round(wallH / 0.30)));
      const rowH = wallH / rows;
      const showArcade = wallH > 0.72 && !tile.waterConnections[dir] && n?.blockType !== 'stair'
        && (channel || wallH > 1.4 || detail.chance(0.42));

      const spanW = TILE_SIZE - 0.016;
      const zBack = half - 0.024;
      const zFront = half - 0.005;
      for (let j = 0; j < rows; j++) {
        const count = j % 2 ? 3 : 2;
        const w = spanW / count;
        const y0 = bottom + 0.048 + j * rowH;
        const y1 = y0 + rowH - 0.012;
        for (let k = 0; k < count; k++) {
          const u0 = -spanW * 0.5 + k * w + 0.004;
          const u1 = u0 + w - 0.008;
          const blockCol = shade(stone, rng.range(0.91, 1.03));
          // Visible front face (+Z) and top mortar ledge (+Y) only — zero buried back/side faces!
          quad([u0, y0, zFront], [u1, y0, zFront], [u1, y1, zFront], [u0, y1, zFront], blockCol);
          quad([u0, y1, zBack], [u0, y1, zFront], [u1, y1, zFront], [u1, y1, zBack], shade(blockCol, 1.05));
        }
      }
      if (showArcade) arcade(bottom + 0.06, floor - 0.13);
    }

    // Flush base plinth, terracotta frieze & cornice molding (strictly <= TILE_SIZE - 0.004 and v <= half - 0.001!)
    if (floor - bottom > 0.14) {
      slab(0, bottom, half - 0.018, TILE_SIZE - 0.006, 0.048, 0.032, course, 0.002);
      slab(0, floor - 0.105, half - 0.015, TILE_SIZE - 0.006, 0.036, 0.026, trim, 0.002);
    }
    slab(0, floor - 0.068, half - 0.018, TILE_SIZE - 0.004, 0.036, 0.034, cap, 0.002);

    // Clean low cliff parapet ONLY on dry terraces/pavilions/pillars (not blocking stairs, water, or grove planters)
    if (!tile.waterConnections[dir] && !stair && !pool && !channel && !grove && n?.blockType !== 'stair') {
      slab(0, top, half - 0.048, TILE_SIZE - 0.10, 0.058, 0.084, stone, 0.002);
      slab(0, top + 0.058, half - 0.048, TILE_SIZE - 0.09, 0.018, 0.092, cap, 0.002);
    }
  }
  dir = 2;

  // 2. Non-overlapping paved terrace border & surface deck (top surface strictly at `y = top`)
  if (!pool && !channel) {
    const inset = half * 0.68; // 0.4488
    const border = half - inset - 0.002; // ~0.209
    // 4 mitered border strips around [-inset, +inset] with ZERO corner overlap!
    for (dir = 0; dir < 4; dir++) {
      slab(border * 0.5, top - 0.036, inset + border * 0.5, half + inset - 0.004, 0.036, border, cap, 0.002);
    }
    dir = 2;
    if (kind !== 'plaza') {
      slab(0, top - 0.036, 0, inset * 2, 0.036, inset * 2, cap, 0.002);
    }
  }

  // 3. Block-Specific Parametric Architecture
  if (kind === 'plaza') {
    // Exact 4-fold symmetric Ishtar lotus-rosette stone inlay tessellating [-inset, +inset] at y = top
    // with ZERO overlapping coplanar faces and 100% +Y upward normals!
    const inset = half * 0.68;
    // Sub-backing under the mosaic seams (stops 0.004 below `top` so mosaic at `y = top` never Z-fights!)
    slab(0, top - 0.036, 0, inset * 2, 0.032, inset * 2, course, 0.001);

    const rOuter = inset * 0.88;
    const rRing = inset * 0.78;
    const rShoulder = inset * 0.56;
    const rWaist = inset * 0.36;
    const rBoss = inset * 0.19;
    const step = tau / rosettePetals;

    // Note: in local (u, y, v), [sin(a), y, cos(a)] rotates CW with increasing `a`,
    // so for +Y upward normal `(B - A) x (C - A) > 0`, angle must DECREASE or swap (A, C, B)!
    // Let pt(a, r) = [r * cos(a), top, r * sin(a)]; then pt(0)=(r,0), pt(da)=(r cos, r sin):
    // (pt(0) - O) x (pt(da) - O) = (r,0,0) x (rc,0,rs) = (0, -r^2 sin(da), 0).
    // Therefore `triUp(A, B, C, col)` emits `tri(A, C, B, col)` when A->B->C goes +angle!
    const pt = (a, r) => [r * Math.cos(a), top, r * Math.sin(a)];
    const sqEdge = (a) => {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const s = inset / Math.max(Math.abs(ca), Math.abs(sa));
      return [ca * s, top, sa * s];
    };
    const triCCW = (a, b, c, col) => tri(a, c, b, col);
    const quadCCW = (a, b, c, d, col) => {
      tri(a, c, b, col);
      tri(a, d, c, col);
    };

    const subPerPetal = 2;
    const totalSegs = rosettePetals * subPerPetal;
    const subStep = tau / totalSegs;

    // Square frame spandrels & circular medallion border ring (exact edge-to-edge match!)
    for (let s = 0; s < totalSegs; s++) {
      const a0 = s * subStep;
      const a1 = (s + 1) * subStep;
      // Outer square-to-circle spandrel
      quadCCW(pt(a0, rOuter), sqEdge(a0), sqEdge(a1), pt(a1, rOuter), cap);
      // Medallion border ring alternating course & terracotta/ivory accents
      const ringCol = Math.floor(s / subPerPetal) % 2 ? course : stone;
      quadCCW(pt(a0, rRing), pt(a0, rOuter), pt(a1, rOuter), pt(a1, rRing), ringCol);
    }

    // Broad sculpted lotus rosette petals + complementary inter-petal stone wedges + central boss
    const center = [0, top, 0];
    for (let k = 0; k < rosettePetals; k++) {
      const aMid = k * step;
      const aPrev = aMid - step * 0.5;
      const aNext = aMid + step * 0.5;
      const aL = aMid - step * 0.34;
      const aR = aMid + step * 0.34;

      // Central boss disc (2 sub-sectors matching the petal root vertices)
      triCCW(center, pt(aPrev, rBoss), pt(aMid, rBoss), k % 2 ? trim : ivory);
      triCCW(center, pt(aMid, rBoss), pt(aNext, rBoss), k % 2 ? ivory : trim);

      // Broad rounded lotus petal: root [aPrev..aMid..aNext at rBoss] -> waist -> wide shoulder -> tip at rRing
      const petalMain = trim;
      const petalShade = shade(trim, 0.88);
      const rootMid = pt(aMid, rBoss);
      const tip = pt(aMid, rRing);
      const waistL = pt(aL, rWaist);
      const waistR = pt(aR, rWaist);
      const shL = pt(aMid - step * 0.24, rShoulder);
      const shR = pt(aMid + step * 0.24, rShoulder);

      // Left half of lotus petal
      triCCW(rootMid, waistL, shL, petalMain);
      triCCW(rootMid, shL, tip, ivory);
      // Right half of lotus petal
      triCCW(rootMid, tip, shR, petalMain);
      triCCW(rootMid, shR, waistR, petalShade);

      // Exact complementary background spandrel inlays filling the sector out to rRing!
      const bgCol = cap;
      triCCW(pt(aPrev, rBoss), waistL, rootMid, course);
      triCCW(rootMid, waistR, pt(aNext, rBoss), course);
      triCCW(pt(aPrev, rBoss), pt(aPrev, rRing), waistL, bgCol);
      triCCW(waistL, pt(aPrev, rRing), shL, bgCol);
      triCCW(shL, pt(aPrev, rRing), tip, bgCol);
      triCCW(tip, pt(aNext, rRing), shR, bgCol);
      triCCW(shR, pt(aNext, rRing), waistR, bgCol);
      triCCW(waistR, pt(aNext, rRing), pt(aNext, rBoss), bgCol);
    }
  } else if (kind === 'shrine' || kind === 'pavilion') {
    dir = tile.facing;
    const temple = kind === 'shrine';
    const joinedHall = !temple && links.some(Boolean);
    const roofType = joinedHall
      ? 'terrace'
      : spans.pick(temple ? ['vault', 'terrace'] : ['vault', 'awning', 'terrace']);
    const timber = !temple && (roofType === 'awning' || spans.chance(0.35));
    const h = temple ? parts.joinHeight + 0.08 : parts.joinHeight; // Normalized ~0.70..0.88!
    const radius = temple ? 0.072 : 0.064;
    const inset = 0.46;
    const baseTop = top + 0.08;
    const roof = baseTop + h;

    // Stepped stylobate strictly inside parcel
    slab(0, top, 0, 1.18, 0.04, 1.18, course, 0.003);
    slab(0, top + 0.04, 0, 1.08, 0.04, 1.08, cap, 0.003);

    const placeSupport = (uPos, vPos = inset) => {
      if (!timber) {
        column(uPos, vPos, baseTop, h, radius);
        return;
      }
      slab(uPos, baseTop, vPos, 0.15, 0.06, 0.15, course, 0.003);
      parts.beam([uPos, baseTop + 0.06, vPos], [uPos, roof, vPos], 0.076, 0.076);
      for (const yBand of [baseTop + 0.08, roof - 0.09]) {
        parts.beam([uPos, yBand, vPos], [uPos, yBand + 0.04, vPos], 0.092, 0.092, parts.bronze);
      }
    };

    for (dir = 0; dir < 4; dir++) {
      const n = neighbors[dir];
      const joined = !temple && n?.blockType === 'pavilion' && n.elevation === elevation;
      const opp = CARDINAL_DIRS[dir].opp;
      const hasWaterOut = Boolean(tile.waterConnections[dir]);
      const entrance = hasWaterOut || Boolean(n?.waterConnections?.[opp]) || n?.blockType === 'stair' || dir === tile.facing;

      // 4 primary corner supports (one per rotated edge at u = -inset, v = +inset -> exact 4 corners!)
      placeSupport(-inset, inset);

      if (joined) {
        // Shared paving bridge across level pavilion seam; East & South own shared seam column
        slab(0, top + 0.04, 0.59, 1.04, 0.04, 0.13, cap, 0.002);
        if (dir === 1 || dir === 2) {
          placeSupport(0, half - 0.05);
        }
      } else {
        // Non-overlapping architrave beam between corner blocks (resting ON TOP of capitals at y = roof..roof+0.07)
        parts.beam([-inset + 0.07, roof + 0.036, inset], [inset - 0.07, roof + 0.036, inset], 0.072, 0.095);
        // Corner entablature block owned by (-inset, +inset)
        slab(-inset, roof, inset, 0.15, 0.072, 0.15, cap, 0.002);

        if (entrance && !temple && !hasWaterOut) {
          parts.arch(roof - 0.16, inset, (inset - 0.07) * 2, 0.16, 0.068);
        }
        if (!entrance && !hasWaterOut) {
          // Intermediate colonnade support + low perforated bronze screen
          placeSupport(0, inset);
          if (temple || spans.chance(0.65)) {
            parts.screen(-inset + 0.06, baseTop + 0.05, inset, (inset - 0.06) * 2, h * (temple ? 0.52 : 0.34));
          }
        }
      }
    }

    dir = tile.facing;
    if (temple) {
      // Compact inner sanctum cella centered at v = -0.04 (back at -0.25, leaving 0.21 clearance to back colonnade at -0.46!)
      slab(0, baseTop, -0.04, 0.44, h * 0.92, 0.42, course, 0.003);
      slab(0, baseTop, 0.175, 0.24, h * 0.68, 0.03, shade(course, 0.30), 0.001);
      slab(0, baseTop + 0.02, 0.186, 0.16, h * 0.60, 0.02, new THREE.Color(0xf2b857), 0.001);

      // Carved stone spring channels feeding every live water outlet direction without floating gaps
      for (dir = 0; dir < 4; dir++) {
        if (!tile.waterConnections[dir]) continue;
        // Continuous stone trough bed from sanctum plinth out to parcel edge `half`
        slab(0, top, 0.41, springRadius * 2 + 0.09, 0.08, half - 0.165, course, 0.002);
        slab(0, top + 0.055, 0.41, springRadius * 2, 0.016, half - 0.165, troughBed, 0.001);
        for (const side of [-1, 1]) {
          slab(side * (springRadius + 0.024), top + 0.075, 0.41, 0.046, 0.042, half - 0.165, trim, 0.002);
        }
        waterPlane(-springRadius, springRadius, 0.24, half, top + springLevel);
      }
      dir = tile.facing;
    }

    // Normalized low-profile roofs that never tower over behind-tiles in isometric view
    const roofBase = roof + 0.072;
    if (roofType === 'awning') {
      parts.cover(roofBase + 0.02, inset, inset, 0.05, true);
    } else if (roofType === 'vault') {
      slab(0, roofBase, 0, 1.06, 0.055, 1.06, cap, 0.003);
      for (dir = 0; dir < 4; dir++) parts.frieze(roofBase + 0.004, 0.532, 0.98, 0.048);
      dir = tile.facing;
      parts.cover(roofBase + 0.055, 0.47, 0.49, spans.range(0.15, 0.22), false);
    } else {
      slab(0, roofBase, 0, 1.08, 0.055, 1.08, stone, 0.003);
      for (dir = 0; dir < 4; dir++) {
        if (!links[dir]) parts.frieze(roofBase + 0.004, 0.542, 1.00, 0.046);
      }
      dir = tile.facing;
      slab(0, roofBase + 0.055, 0, 1.12, 0.032, 1.12, cap, 0.003);
      const tiers = temple ? 2 : detail.int(0, 1);
      for (let k = 0; k < tiers; k++) {
        const span = 0.80 - k * 0.22;
        slab(0, roofBase + 0.087 + k * 0.058, 0, span, 0.058, span, k === tiers - 1 ? cap : course, 0.003);
      }
    }
  } else if (kind === 'pillar') {
    // Uniform court-order pillar height & girth so paired columns always align cleanly
    const shaft = parts.joinHeight + 0.06;
    const radius = 0.086;
    slab(0, top, 0, 0.44, 0.075, 0.44, stone, 0.003);
    column(0, 0, top + 0.075, shaft, radius);

    const capTop = top + 0.075 + shaft;
    for (dir = 0; dir < 4; dir++) {
      if (!links[dir]) continue;
      // Half-beam spanning from center out to parcel seam so two linked pillars meet seamlessly
      slab(0, capTop, half * 0.5, 0.22, 0.085, half, course, 0.002);
      for (const side of [-1, 1]) {
        slab(side * 0.112, capTop + 0.03, half * 0.5, 0.024, 0.042, half, trim, 0.001);
      }
    }
    dir = tile.facing;
    const crownY = capTop + (links.some(Boolean) ? 0.085 : 0);
    loft(0, 0, [
      [crownY, 0.11, 1, course],
      [crownY + 0.065, 0.13, 0.82, trim],
      [crownY + 0.14, 0.035, 1, ivory],
    ], 8);
  } else if (grove) {
    // Rich dark soil bed + 4 mitered non-overlapping planter curbs
    const bedInner = 0.46;
    const curbW = 0.075;
    slab(0, top, 0, bedInner * 2, 0.042, bedInner * 2, soil, 0.002);
    for (dir = 0; dir < 4; dir++) {
      slab(
        curbW * 0.5,
        top,
        bedInner + curbW * 0.5,
        bedInner * 2 + curbW,
        0.068,
        curbW,
        course,
        0.003,
      );
      slab(
        curbW * 0.5,
        top + 0.068,
        bedInner + curbW * 0.5,
        bedInner * 2 + curbW,
        0.016,
        curbW + 0.008,
        cap,
        0.002,
      );
    }
    dir = 2;

    if (!occupied) {
      palm(-0.17, 0.13, rng.range(0.52, 0.68));
      palm(0.18, -0.14, rng.range(0.36, 0.48));
    }

    // Compact, optimized botanical ground tufts (8..16 tufts × 3 blades = ~80% fewer grass triangles)
    const green = new THREE.Color(palette.palmLeaf);
    const moisture = tile.irrigation;
    const shoots = Math.round(7 + 9 * moisture);
    finish = 3;
    for (let i = 0; i < shoots; i++) {
      const angle = detail.next() * tau;
      const r = detail.range(occupied ? 0.28 : 0.08, 0.41);
      const u = r * Math.sin(angle);
      const v = r * Math.cos(angle);
      const vigor = detail.range(0.055, 0.115) * (0.65 + moisture * 0.5);
      const tint = green.clone().lerp(trim, (1 - moisture) * detail.range(0.15, 0.45));
      for (let j = 0; j < 3; j++) {
        const a = angle + j * 2.0944;
        const h = vigor * detail.range(0.75, 1.15);
        const bend = Math.min(0.48 * h, 0.43 - r);
        const bladePt = (t, w) => [
          u + Math.sin(a) * bend * t * t + w * Math.cos(a),
          top + 0.042 + h * t,
          v + Math.cos(a) * bend * t * t - w * Math.sin(a),
        ];
        const bladeCol = shade(tint, detail.range(0.82, 1.18));
        // Outward normal blade triangle
        tri(bladePt(0, -0.013), bladePt(1, 0), bladePt(0, 0.013), bladeCol);
      }
    }
    finish = 0;
  } else if (stair) {
    // Orient toward higher neighbor (preferring back of tile.facing, or auto-aligning if rotated oddly)
    let stairDir = tile.facing;
    const preferredBack = neighbors[(stairDir + 2) % 4];
    if (!preferredBack || preferredBack.elevation <= elevation) {
      for (let d = 0; d < 4; d++) {
        const candBack = neighbors[(d + 2) % 4];
        if (candBack && candBack.elevation > elevation) {
          stairDir = d;
          break;
        }
      }
    }
    dir = stairDir;
    const back = neighbors[(dir + 2) % 4];
    const rise = back && back.elevation > elevation
      ? (back.elevation - elevation) * TIER_HEIGHT
      : 0.22; // Graceful low podium steps even when standalone on flat ground

    const steps = Math.max(3, Math.min(16, Math.round(rise / 0.1175)));
    const run = (TILE_SIZE - 0.008) / steps;
    const treadW = 0.84;

    // Exact non-overlapping stepped treads whose highest step finishes flush with `top + rise`
    for (let i = 0; i < steps; i++) {
      const stepTop = top + rise * ((steps - i) / steps);
      const stepH = Math.max(0.03, stepTop - top);
      const vCenter = -half + 0.004 + (i + 0.5) * run;
      slab(0, top, vCenter, treadW, stepH - 0.018, run - 0.001, stone, 0.002);
      slab(0, top + stepH - 0.018, vCenter, treadW + 0.016, 0.018, run, cap, 0.002);
    }

    // Stepped stone cheek balustrades flanking the treads (100% outward-oriented slabs, zero hollow tubes!)
    const cheekSegs = Math.min(steps, 8);
    const cheekRun = (TILE_SIZE - 0.016) / cheekSegs;
    for (const s of [-1, 1]) {
      const u = s * 0.49;
      for (let i = 0; i < cheekSegs; i++) {
        const h = rise * ((cheekSegs - i) / cheekSegs) + 0.085;
        const vCenter = -half + 0.008 + (i + 0.5) * cheekRun;
        slab(u, top, vCenter, 0.095, h, cheekRun - 0.001, course, 0.002);
        slab(u, top + h, vCenter, 0.105, 0.020, cheekRun, cap, 0.002);
      }
    }
  }

  // 4. Water Channels, Canal Basins, Footbridges & Outward-Normal Parabolic Waterfalls
  if (pool || channel || kind === 'shrine') {
    const spring = kind === 'shrine';
    const w = pool ? poolRadius : spring ? springRadius : channelRadius;
    const y = top + (spring ? springLevel : waterLevel);
    const ports = tile.waterConnections;

    const crossing = channel
      && ports.filter(Boolean).length === 2
      && ports[0] === ports[2]
      && ports[1] === ports[3]
      && neighbors.every((n, i) => ports[i] || (n?.elevation === elevation && ['plaza', 'pavilion'].includes(n.blockType)));

    if (!spring) {
      // Wet dark-stone basin bed beneath water surface so water has true depth
      dir = 2;
      slab(0, floor - 0.028, 0, TILE_SIZE - 0.008, 0.030, TILE_SIZE - 0.008, troughBed, 0.001);

      if (channel) {
        const reach = half - w;
        const middle = (half + w) * 0.5;
        // 4 quadrant stone banks around the central [-w, +w] water junction
        for (dir = 0; dir < 4; dir++) {
          slab(middle, floor, middle, reach - 0.002, troughDepth - 0.024, reach - 0.002, stone, 0.002);
          slab(middle, top - 0.024, middle, reach - 0.002, 0.024, reach - 0.002, cap, 0.002);

          // Inner channel corner coping block at (+w + curb/2, +w + curb/2)
          const cPos = w + curb * 0.5;
          const isBridgeBank = crossing && (!ports[dir] || !ports[(dir + 3) % 4]);
          if (!isBridgeBank || cPos > bridgeDepth * 0.5 + 0.02) {
            slab(cPos, top, cPos, curb, 0.052, curb, course, 0.002);
            slab(cPos, top + 0.052, cPos, curb + 0.006, 0.016, curb + 0.006, cap, 0.002);
          }

          // Ornamental corner bollard on 90-degree elbow / T / 4-way water junctions
          if (ports[dir] && ports[(dir + 3) % 4]) {
            const bPos = middle + 0.04;
            loft(bPos, bPos, [
              [top, 0.085, 1, course],
              [top + 0.11, 0.072, 1, trim],
              [top + 0.15, 0.084, 1, ivory],
            ], 8);
          }
        }
      }

      if (pool) {
        // Canal pool: 0.96m square basin framed by 0.18m stone coping walks, opening for incoming/outgoing ports
        const walkW = half - poolRadius; // 0.18
        const walkMid = poolRadius + walkW * 0.5; // 0.57
        for (dir = 0; dir < 4; dir++) {
          // Corner coping square
          slab(walkMid, floor, walkMid, walkW - 0.002, troughDepth + 0.045, walkW - 0.002, course, 0.002);
          slab(walkMid, top + 0.045, walkMid, walkW, 0.018, walkW, cap, 0.002);

          if (!ports[dir]) {
            // Closed pool side wall
            slab(0, floor, walkMid, poolRadius * 2, troughDepth + 0.045, walkW - 0.002, course, 0.002);
            slab(0, top + 0.045, walkMid, poolRadius * 2, 0.018, walkW, cap, 0.002);
          } else if (neighbors[dir]?.blockType !== 'canal') {
            // Narrow throat cheeks framing a channel entering the wider canal pool
            const throatLen = poolRadius - channelRadius;
            for (const side of [-1, 1]) {
              const uPos = side * (channelRadius + throatLen * 0.5);
              slab(uPos, floor, walkMid, throatLen, troughDepth + 0.045, walkW - 0.002, course, 0.002);
              slab(uPos, top + 0.045, walkMid, throatLen, 0.018, walkW, cap, 0.002);
            }
            waterPlane(-channelRadius, channelRadius, poolRadius, half, y);
          } else {
            waterPlane(-poolRadius, poolRadius, poolRadius, half, y);
          }
        }
      }

      dir = 2;
      waterPlane(-w, w, -w, w, y);
    }

    // Footbridge across straight channel with two level plaza/pavilion landings
    if (crossing) {
      dir = ports[0] ? 0 : 1;
      const abutX = w + 0.065;
      const postZ = bridgeDepth * 0.5 + 0.025;
      // Stone bridge abutment sills & 4 carved stone end-bollards
      for (const sx of [-1, 1]) {
        slab(sx * (abutX + 0.02), top, 0, 0.08, 0.022, bridgeDepth + 0.04, cap, 0.002);
        for (const sz of [-1, 1]) {
          slab(sx * (abutX + 0.03), top, sz * postZ, 0.072, 0.082, 0.072, course, 0.002);
          slab(sx * (abutX + 0.03), top + 0.082, sz * postZ, 0.082, 0.022, 0.082, cap, 0.002);
        }
      }
      parts.bridge(top + 0.004, 2 * (w + 0.085), bridgeDepth);
    }

    for (dir = 0; dir < 4; dir++) {
      if (!ports[dir]) {
        if (channel) {
          // Fill dry arm between quadrants with stone bank + paved `cap` surface
          const armDepth = half - w;
          const armMid = (half + w) * 0.5;
          slab(0, floor, armMid, w * 2, troughDepth - 0.024, armDepth - 0.002, stone, 0.002);
          slab(0, top - 0.024, armMid, w * 2, 0.024, armDepth - 0.002, cap, 0.002);

          // Channel-rim coping along v = w + curb/2 (interrupted cleanly when the bridge spans this bank!)
          if (!crossing) {
            slab(0, top, w + curb * 0.5, w * 2, 0.052, curb, course, 0.002);
            slab(0, top + 0.052, w + curb * 0.5, w * 2, 0.016, curb + 0.006, cap, 0.002);
          } else {
            const segLen = Math.max(0, w - bridgeDepth * 0.5 - 0.025);
            if (segLen > 0.015) {
              for (const side of [-1, 1]) {
                const u = side * (w - segLen * 0.5);
                slab(u, top, w + curb * 0.5, segLen, 0.052, curb, course, 0.002);
                slab(u, top + 0.052, w + curb * 0.5, segLen, 0.016, curb + 0.006, cap, 0.002);
              }
            }
          }

          // Low safety parapet on outer edge ONLY if this bank faces a cliff drop (never blocking level walkways!)
          const n = neighbors[dir];
          if (!n || n.elevation < elevation) {
            slab(0, top, half - 0.042, TILE_SIZE - 0.08, 0.052, 0.072, course, 0.002);
            slab(0, top + 0.052, half - 0.042, TILE_SIZE - 0.07, 0.016, 0.080, cap, 0.002);
          }
        }
        continue;
      }

      if (channel) {
        // Open water arm + side-bank copings flanking the arm out to `half`
        waterPlane(-w, w, w, half, y);
        const sideLen = half - w - curb - 0.002;
        const sideMid = w + curb + sideLen * 0.5;
        if (sideLen > 0.02) {
          for (const side of [-1, 1]) {
            const u = side * (w + curb * 0.5);
            slab(u, top, sideMid, curb, 0.052, sideLen, course, 0.002);
            slab(u, top + 0.052, sideMid, curb + 0.006, 0.016, sideLen, cap, 0.002);
          }
        }
      }

      // Cascade / Waterfall sheet when pouring down into a lower connected water parcel
      const target = neighbors[dir];
      if (!target) continue;
      const targetLevel = target.blockType === 'shrine' ? springLevel : waterLevel;
      const drop = y - (BASE_FOUNDATION + target.elevation * TIER_HEIGHT + targetLevel);
      if (drop < 0.001) continue;

      const targetW = target.blockType === 'canal'
        ? (pool ? poolRadius * 0.72 : channelRadius)
        : target.blockType === 'shrine'
          ? springRadius
          : channelRadius;
      const fallW = Math.min(w, targetW);
      const maxRun = target.blockType === 'canal' ? half - poolRadius + 0.06 : half - channelRadius - 0.03;
      const run = Math.min(Math.max(0.08, maxRun), Math.sqrt(drop) * 0.22);

      // Carved stone weir sill right under the water lip
      slab(0, y - 0.032, half - 0.016, fallW * 2 + 0.06, 0.028, 0.030, cap, 0.002);

      const fallTop = (side, t) => [side * fallW, y - drop * t * t, half + run * t, t * t];
      const fallBack = (side, t) => [
        side * fallW,
        Math.max(y - drop, y - drop * t * t - 0.022 * t * (1 - t) * 4),
        half + Math.max(0, run * t - 0.026 * Math.sin(Math.PI * t)),
        t * t,
      ];

      finish = 2;
      const segs = 8;
      for (let i = 0; i < segs; i++) {
        const a = i / segs;
        const b = (i + 1) / segs;
        // Front waterfall sheet: STRICTLY OUTWARD (+Y, +Z) NORMAL!
        quad(fallTop(-1, a), fallTop(-1, b), fallTop(1, b), fallTop(1, a), water);
        // Subtle 3D side ribbons so waterfall reads as a volumetric water sheet from isometric angles
        quad(fallBack(-1, a), fallBack(-1, b), fallTop(-1, b), fallTop(-1, a), water);
        quad(fallTop(1, a), fallTop(1, b), fallBack(1, b), fallBack(1, a), water);
      }
      finish = 0;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('surface', new THREE.Float32BufferAttribute(surface, 2));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.tileIndex = tile.index;
  return mesh;
}
