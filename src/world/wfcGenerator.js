import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { getBlockDef } from './blocks.js';
import { generateSteppedElevationGrid } from './noise.js';

export const WORLD_GRID_SIZE = 7;

// Cardinal directions: 0 = North (-Z), 1 = East (+X), 2 = South (+Z), 3 = West (-X)
export const CARDINAL_DIRS = Object.freeze([
  { dir: 0, dx: 0, dz: -1, opp: 2 },
  { dir: 1, dx: 1, dz: 0, opp: 3 },
  { dir: 2, dx: 0, dz: 1, opp: 0 },
  { dir: 3, dx: -1, dz: 0, opp: 1 },
]);

function inBounds(x, z, size) {
  return x >= 0 && z >= 0 && x < size && z < size;
}

// Construct the catchment and circulation before allocating planting beds.
// Distances here are in plots from the high corner of the unlocked court.
export function generateModularWorld({ seed = 2026, size = WORLD_GRID_SIZE, initialUnlockedRadius = 2 } = {}) {
  const rng = new DeterministicRng(seed);
  if (size !== WORLD_GRID_SIZE || initialUnlockedRadius !== 2) throw new RangeError('The sanctuary requires a 5 by 5 court in a 7 by 7 world.');
  const center = Math.floor(size / 2);
  const start = center - initialUnlockedRadius;
  const end = center + initialUnlockedRadius;
  const relief = generateSteppedElevationGrid(size, seed).grid;
  const tiles = Array.from({ length: size * size }, (_, index) => {
    const x = index % size;
    const z = Math.floor(index / size);
    const unlocked = x >= start && x <= end && z >= start && z <= end;
    const ring = Math.max(x - start, z - start);
    const elevation = unlocked ? Math.min(3, end - start - ring) : relief[z][x];
    return { index, x, z, elevation, unlocked, blockType: 'plaza', facing: 2 };
  });
  const world = { version: 'edenica-world-1', seed, size, tiles };
  const mirror = rng.chance(0.5);
  const at = (u, v) => tiles[(mirror ? u : v) * size + (mirror ? v : u)];
  const set = (u, v, block, facing = 2) => {
    const tile = at(u, v);
    tile.blockType = block;
    tile.facing = mirror ? [3, 2, 1, 0][facing] : facing;
  };

  // Set out a stair axis from a raised pavilion. Its length determines the
  // ascent. Grow each contour sideways with seeded setbacks and promontories.
  const lane = rng.int(start + 1, end - 1);
  const landing = rng.int(start + 1, end - 2);
  const bank = rng.int(start, landing - 1);
  for (let u = start; u <= end; u++) {
    const setback = rng.int(-1, 1);
    for (let v = start; v <= end; v++) {
      const t = at(u, v);
      const westSlope = end - v + setback;
      const eastSlope = end - u + relief[t.z][t.x] - 2;
      t.elevation = Math.max(0, Math.min(3, westSlope, eastSlope));
    }
  }
  set(lane, landing, 'pavilion');
  for (let v = landing; v <= end; v++) {
    at(lane, v).elevation = end - v;
    if (v !== landing) set(lane, v, 'stair');
  }

  // Route the race around the stair reserve. It can bend, split off a pool,
  // or continue on a level aqueduct before dropping to the next catchment.
  const route = [at(start, bank)];
  let row = bank;
  for (let u = start + 1; u <= end; u++) {
    route.push(at(u, row));
    const maxRow = u <= lane ? landing - 1 : end - 1;
    if (u < end && row < maxRow && rng.chance(0.55)) {
      route.push(at(u, ++row));
    }
  }
  const drops = new Set();
  while (drops.size < 3) drops.add(rng.int(0,route.length - 2));
  let level = 3;
  route.forEach((t,i) => {
    t.elevation = level;
    t.blockType = !i ? 'shrine' : !level ? 'canal' : drops.has(i) ? 'sluice' : 'aqueduct';
    if (drops.has(i)) level--;
    const next = route[i+1];
    if (next) t.facing = next.x > t.x ? 1 : 2;
  });
  const pool = route.filter(t => t.elevation === 0);
  const targetSize = rng.int(3, 6);
  while (pool.length < targetSize) {
    const rim = pool.flatMap(t => CARDINAL_DIRS.map(d => tiles[t.index+d.dx+d.dz*size]))
      .filter(n => n?.unlocked && n.blockType === 'plaza' && n.elevation <= 1);
    if (!rim.length) break;
    const t = rng.pick(rim);
    t.elevation = 0;
    t.blockType = 'canal';
    pool.push(t);
  }
  // Soften the edges of the stairway and lift neighboring gardens up to
  // meet the watercourse. Leave the water and pedestrian routes intact.
  for (const t of tiles.filter(t => t.unlocked && t.blockType === 'plaza')) {
    const adjacent = CARDINAL_DIRS.map(d => tiles[t.index+d.dx+d.dz*size])
      .filter(n => n?.unlocked && n.blockType !== 'plaza');
    if (adjacent.length) {
      const mean = adjacent.reduce((s,n) => s+n.elevation,0) / adjacent.length;
      t.elevation = Math.round((t.elevation + 2*mean)/3);
    }
  }
  recomputeWorldHydrology(world);
  const space = tiles.filter(t => t.unlocked && t.blockType === 'plaza');
  const beds = space.map(t => ({ t, score: t.irrigation + rng.next() * 0.6 }));
  beds.sort((a, b) => b.score - a.score);
  const wet = beds.filter(b => b.t.irrigation >= 0.45).slice(0,2);
  const bedCount = Math.min(space.length - 2, rng.int(7, 9));
  const planting = new Set([...wet, ...beds]);
  for (const { t } of [...planting].slice(0,bedCount)) t.blockType = 'grove';
  if (space.length > bedCount+2 && rng.chance(0.5)) {
    rng.pick(space.filter(t => t.blockType === 'plaza')).blockType = 'pillar';
  }
  // Keep the remaining forecourt clear for construction.
  recomputeWorldHydrology(world);
  return world;
}

/**
 * Traces live water flow from every unlocked `shrine` (Spring Source) downhill/across connected
 * `aqueduct`, `sluice`, and `canal` blocks, then computes per-tile irrigation, sunlight,
 * architectural prestige aura, and upstream metabolite cascade links!
 */
export function recomputeWorldHydrology(world) {
  const { size, tiles } = world;
  const tileAt = (x, z) => (inBounds(x, z, size) ? tiles[z * size + x] : null);

  for (const t of tiles) {
    t.waterFlow = 0;
    t.waterConnections = [false, false, false, false];
    t.waterfallDrop = 0;
    t.irrigation = 0.24;
    t.sunlight = clamp01(0.52 + t.elevation * 0.16);
    t.prestigeBonus = 0;
    t.upstreamIndices = [];
  }

  // 1. BFS downhill/level water propagation from all unlocked `shrine` spring blocks
  const queue = [];
  for (const t of tiles) {
    if (t.unlocked && getBlockDef(t.blockType).waterSource) {
      t.waterFlow = 1.0;
      queue.push(t);
    }
  }

  // Fallback: if player demolished every shrine, high aqueduct/canal basins retain residual 0.45 spring moisture
  if (queue.length === 0) {
    for (const t of tiles) {
      if (t.unlocked && t.blockType === 'canal') {
        t.waterFlow = 0.45;
      }
    }
  }

  while (queue.length) {
    const cur = queue.shift();
    for (const d of CARDINAL_DIRS) {
      const nb = tileAt(cur.x + d.dx, cur.z + d.dz);
      if (!nb || !nb.unlocked) continue;
      const nbDef = getBlockDef(nb.blockType);
      if (!nbDef.waterConductive) continue;

      // Water can flow across equal elevation OR drop downhill (never uphill!)
      if (nb.elevation <= cur.elevation) {
        cur.waterConnections[d.dir] = true;
        nb.waterConnections[d.opp] = true;

        if (cur.elevation - nb.elevation > cur.waterfallDrop) {
          cur.waterfallDrop = cur.elevation - nb.elevation;
          cur.facing = d.dir;
        }

        const nextFlow = Math.max(0.35, cur.waterFlow * 0.94);
        if (nextFlow > nb.waterFlow + 0.02) {
          nb.waterFlow = nextFlow;
          queue.push(nb);
        }
      }
    }
  }

  // 2. Compute Grove irrigation, architectural prestige aura, shading, and upstream cascade links
  for (const t of tiles) {
    let bestWater = t.elevation === 0 ? 0.35 : 0.22;
    let aura = 0;
    let shade = 0;

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nb = tileAt(t.x + dx, t.z + dz);
        if (!nb || !nb.unlocked) continue;
        const dist = Math.hypot(dx, dz);
        const nbDef = getBlockDef(nb.blockType);

        if (nb.waterFlow > 0 && dist <= 1.5) {
          const splashBonus = nb.blockType === 'sluice' ? 0.22 : 0;
          const contrib = (nb.waterFlow * (dist <= 1.05 ? 0.88 : 0.55)) + splashBonus;
          if (contrib > bestWater) bestWater = contrib;
        }

        if (nbDef.prestigeAura > 0 && dist <= 1.5) {
          aura += nbDef.prestigeAura * (dist <= 1.05 ? 1.0 : 0.5);
        }

        if (dist <= 1.05 && nb.elevation > t.elevation) {
          shade += 0.06;
        }

        // Upstream groves at higher elevation near flowing water leach metabolites down into lower groves!
        if (
          t.blockType === 'grove'
          && nb.blockType === 'grove'
          && nb.elevation > t.elevation
          && dist <= 2.3
        ) {
          t.upstreamIndices.push(nb.index);
        }
      }
    }

    t.irrigation = Number(clamp01(bestWater).toFixed(3));
    t.prestigeBonus = Number(Math.min(0.65, aura).toFixed(3));
    t.sunlight = Number(clamp01(t.sunlight - shade + (t.blockType === 'shrine' ? 0.1 : 0)).toFixed(3));
  }

  return world;
}
