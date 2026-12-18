import { Color } from 'three';
import { DeterministicRng } from '../../flower/determinism.js';

/**
 * Shared parametric architectural sub-assemblies in the owning parcel's local edge frame.
 * Every surface emits consistent outward-oriented triangles and restores finish = 0.
 */
export function architecturalParts(seed, { quad, tri, slab, finish, ivory, trim }) {
  const order = new DeterministicRng('spans:' + seed);
  const wood = new Color(0x8a5633);
  const woodDark = new Color(0x6e4225);
  const bronze = new Color(0xc9934b);
  const glaze = new Color().setHSL(order.range(0.53, 0.61), order.range(0.50, 0.72), order.range(0.28, 0.40));
  const fabric = new Color().setHSL(order.range(0.04, 0.11), 0.52, 0.72);
  const unit = 0.15;
  const joinHeight = Number(order.range(0.70, 0.80).toFixed(3));

  /**
   * Extrudes a closed rectangular timber or bronze member from 3D point `a` to `b`
   * with outward-pointing face normals on all 6 sides.
   */
  function beam(a, b, width, depth, material = wood) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1e-4;
    const nx = -dy / len * (width * 0.5);
    const ny = dx / len * (width * 0.5);
    const hz = depth * 0.5;

    const ring = ([x, y, z]) => [
      [x - nx, y - ny, z - hz],
      [x - nx, y - ny, z + hz],
      [x + nx, y + ny, z + hz],
      [x + nx, y + ny, z - hz],
    ];
    const start = ring(a);
    const end = ring(b);
    finish(material === bronze ? 5 : 4);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(start[i], start[j], end[j], end[i], material);
    }
    quad(start[0], start[3], start[2], start[1], material);
    quad(end[0], end[1], end[2], end[3], material);
    finish(0);
  }

  /**
   * Perforated bronze lattice screen framed by top and bottom cedar rails.
   */
  function screen(x, y, z, width, height) {
    const cols = Math.max(2, Math.min(5, Math.round(width / 0.18)));
    const rows = Math.max(1, Math.min(3, Math.round(height / 0.18)));
    const dx = width / cols;
    const dy = height / rows;
    for (const level of [y, y + height]) {
      beam([x, level, z], [x + width, level, z], 0.032, 0.038);
    }
    finish(5);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const u = x + i * dx;
        const v = y + j * dy;
        quad([u, v, z], [u + 0.014, v, z], [u + dx, v + dy, z], [u + dx - 0.014, v + dy, z], bronze);
        quad([u, v + dy, z], [u + 0.014, v + dy, z], [u + dx, v, z], [u + dx - 0.014, v, z], bronze);
      }
    }
    finish(0);
  }

  /**
   * Glazed lapis/turquoise Babylonian frieze inset cleanly within parcel boundaries.
   */
  function frieze(y, z, span, height) {
    const count = Math.max(3, Math.min(7, Math.round(span / 0.17)));
    const pitch = span / count;
    finish(6);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) * pitch - span / 2;
      slab(u, y, z, pitch - 0.006, height, 0.022, glaze, 0.002);
      const pt = (ox, oy) => [u + pitch * ox, y + height * oy, z + 0.013];
      quad(pt(-0.30, 0.5), pt(0, 0.14), pt(0.30, 0.5), pt(0, 0.86), i % 2 ? bronze : ivory);
    }
    finish(0);
  }

  function arch(y, z, span, rise, depth) {
    const steps = 6;
    const pt = (i) => [
      Math.cos((i * Math.PI) / steps) * (span / 2),
      y + rise * Math.sin((i * Math.PI) / steps),
      z,
    ];
    for (let i = 0; i < steps; i++) {
      beam(pt(i), pt(i + 1), 0.048, depth, i === 2 || i === 3 ? bronze : wood);
    }
  }

  /**
   * Low-poly architectural roof cover:
   * - tensioned = true: catenary linen awning (finish = 7) resting directly on corner posts
   * - tensioned = false: glazed barrel vault (finish = 6) with end-arch ribs
   */
  function cover(y, radius, depth, rise, tensioned) {
    const steps = tensioned ? 6 : 8;
    const bays = tensioned ? 4 : 3;
    const point = (i, j) => {
      const u = (2 * i) / steps - 1;
      const v = (2 * j) / bays - 1;
      const lift = tensioned
        ? -(1 - u * u * v * v) * rise
        : Math.sqrt(Math.max(0, 1 - u * u)) * rise;
      return [u * radius, y + lift, v * depth];
    };
    finish(tensioned ? 7 : 6);
    for (let i = 0; i < steps; i++) {
      const tint = tensioned ? (i % 2 ? fabric : trim) : (i % 4 === 0 ? bronze : glaze);
      for (let j = 0; j < bays; j++) {
        // Outward +Y normal winding: (u0,v0) -> (u0,v1) -> (u1,v1) -> (u1,v0)
        quad(point(i, j), point(i, j + 1), point(i + 1, j + 1), point(i + 1, j), tint);
      }
      if (tensioned) {
        for (const j of [0, bays]) {
          const a = point(i, j);
          const b = point(i + 1, j);
          const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 - 0.05, a[2]];
          if (j === bays) tri(a, mid, b, tint);
          else tri(b, mid, a, tint);
        }
      }
    }
    finish(0);
    if (!tensioned) {
      for (const z of [-depth, depth]) arch(y, z, radius * 2, rise, 0.044);
    }
  }

  /**
   * Cambered cedar-and-bronze footbridge spanning cleanly between stone channel abutments.
   * Preserves exact deck floor height `y` (`min Y = y`) and span `< TILE_SIZE` while
   * keeping outward normals on all deck, curb-stringer, post, and handrail faces.
   */
  function bridge(y, span, depth) {
    const steps = 6;
    const rise = 0.046;
    const endThick = 0.026;
    const midThick = 0.036;
    const railHeight = 0.115;
    const railSize = 0.026;
    const railZOff = depth * 0.5 - railSize * 0.7;

    const archLift = (t) => 4 * rise * t * (1 - t);
    const deckThick = (t) => endThick + (midThick - endThick) * 4 * t * (1 - t);

    function ribbon(zCenter, width, liftFn, heightFn, tintA, tintB, tag) {
      finish(tag);
      const section = (t) => {
        const x = span * (t - 0.5);
        const bot = y + liftFn(t);
        const topY = bot + heightFn(t);
        const hw = width * 0.5;
        return [
          [x, bot, zCenter - hw],
          [x, topY, zCenter - hw],
          [x, topY, zCenter + hw],
          [x, bot, zCenter + hw],
        ];
      };
      let prev = section(0);
      // Start cap (-X outward normal)
      quad(prev[0], prev[3], prev[2], prev[1], tintA);
      for (let i = 1; i <= steps; i++) {
        const next = section(i / steps);
        const segTint = i % 2 ? tintA : tintB;
        // k=0 (-Z side), k=1 (+Y top), k=2 (+Z side), k=3 (-Y underside): all outward wound!
        for (let k = 0; k < 4; k++) {
          const j = (k + 1) % 4;
          quad(prev[k], prev[j], next[j], next[k], segTint);
        }
        prev = next;
      }
      // End cap (+X outward normal)
      quad(prev[0], prev[1], prev[2], prev[3], tintA);
      finish(0);
    }

    // Cambered planked cedar deck (alternating subtle plank tone, finish = 4)
    ribbon(0, depth, archLift, deckThick, wood, woodDark, 4);

    // Dual cedar edge stringers + bronze top handrails & posts
    for (const side of [-1, 1]) {
      const z = side * railZOff;
      // Top bronze handrail following camber
      ribbon(
        z,
        railSize,
        (t) => archLift(t) + deckThick(t) + railHeight,
        () => railSize,
        bronze,
        bronze,
        5,
      );
      // Mid bronze tie bar
      ribbon(
        z,
        railSize * 0.7,
        (t) => archLift(t) + deckThick(t) + railHeight * 0.52,
        () => railSize * 0.65,
        bronze,
        bronze,
        5,
      );
      // Vertical timber posts at abutments and third-points
      for (const i of [0, 2, 4, 6]) {
        const t = i / steps;
        const x = span * (t - 0.5);
        const base = y + archLift(t) + deckThick(t);
        const postSize = (i === 0 || i === steps) ? railSize * 1.25 : railSize * 0.92;
        beam([x, base, z], [x, base + railHeight, z], postSize, postSize, woodDark);
      }
    }
  }

  return { beam, screen, frieze, arch, cover, bridge, joinHeight, unit, bronze, wood };
}
