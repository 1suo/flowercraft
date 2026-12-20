import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { getBlockDef, MAX_ELEVATION } from './blocks.js';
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

// A dry site has mask zero. Wet masks specify every open edge, including
// confluences. A descending distance to the spine proves source reachability.
function collapseChannels(world, route, rng) {
  const { tiles, size } = world;
  const sites = tiles.filter(t => t.unlocked && (t.blockType === 'plaza' || route.includes(t)));
  const index = new Map(sites.map((t,i) => [t.index,i]));
  const links = sites.map(t => CARDINAL_DIRS.flatMap(d => {
    const j = index.get(t.index + d.dx + size*d.dz);
    return j == null ? [] : [{ j, out: 1 << d.dir, back: 1 << d.opp }];
  }));
  const distance = sites.map(t => route.includes(t) ? 0 : Infinity);
  const queue = route.map(t => index.get(t.index));
  for (const i of queue) {
    for (const { j } of links[i]) {
      if (distance[j] === Infinity && sites[j].elevation <= sites[i].elevation) {
        distance[j] = distance[i]+1;
        queue.push(j);
      }
    }
  }
  const limit = Math.min(sites.length-8, route.length+rng.int(2,5));
  const domains = sites.map((t,i) => {
    const masks = distance[i] ? [0] : [];
    const available = links[i].reduce((bits,l) => bits | l.out,0);
    for (let mask=1; mask<16; mask++) {
      if (mask & ~available) continue;
      if (!distance[i] || links[i].some(({j,out}) => (mask & out)
        && distance[j] < distance[i] && sites[j].elevation >= t.elevation)) masks.push(mask);
    }
    return masks;
  });

  function solve(wave) {
    let changed;
    do {
      changed = false;
      const wet = wave.filter(options => !options.includes(0)).length;
      if (wet > limit) return null;
      for (let i=0; i<wave.length; i++) {
        const valid = wave[i].filter(mask => {
          if (mask && wet === limit && wave[i].includes(0)) return false;
          return links[i].every(({j,out,back}) => wave[j].some(other =>
            Boolean(mask & out) === Boolean(other & back)
            && Boolean(mask & out) === Boolean(mask && other)));
        });
        if (!valid.length) return null;
        if (valid.length < wave[i].length) {
          wave[i] = valid;
          changed = true;
        }
      }
    } while (changed);
    const entropy = Math.min(...wave.map(d => d.length > 1 ? d.length : Infinity));
    if (entropy === Infinity) return wave;
    const i = rng.pick(wave.flatMap((d,i) => d.length === entropy ? [i] : []));
    const choices = wave[i].map(mask => ({
      mask, weight: rng.next() * (mask ? 1 : 0.65),
    })).sort((a,b) => b.weight-a.weight);
    for (const {mask} of choices) {
      const branch = wave.slice();
      branch[i] = [mask];
      const result = solve(branch);
      if (result) return result;
    }
    return null;
  }

  const result = solve(domains);
  if (!result) throw new Error('No consistent channel layout');
  sites.forEach((t,i) => {
    if (!result[i][0] || !distance[i]) return;
    const drop = links[i].some(({j,out}) => (result[i][0] & out) && sites[j].elevation < t.elevation);
    t.blockType = !t.elevation ? 'canal' : drop ? 'sluice' : 'aqueduct';
  });
}

// Construct the catchment and circulation before allocating planting beds.
// Distances here are in plots from the high corner of the unlocked court.
// Default starter court is a 3x3 (radius 1 = 9 tiles) inside the 7x7 world so
// players start intimate and expand outward sequentially; radius 2 (5x5) stays
// supported for larger previews/tests.
export const INITIAL_UNLOCKED_RADIUS = 1;
export const INITIAL_UNLOCKED_COUNT = (INITIAL_UNLOCKED_RADIUS * 2 + 1) ** 2;

export function generateModularWorld({ seed = 2026, vertical = false, size = WORLD_GRID_SIZE, initialUnlockedRadius = INITIAL_UNLOCKED_RADIUS } = {}) {
  const rng = new DeterministicRng(seed);
  if (size !== WORLD_GRID_SIZE || (initialUnlockedRadius !== 1 && initialUnlockedRadius !== 2)) {
    throw new RangeError('The sanctuary requires a 3 by 3 or 5 by 5 court in a 7 by 7 world.');
  }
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
  const world = { version: 'edenica-world-1', seed, size, tiles, vertical };
  const mirror = rng.chance(0.5);
  const at = (u, v) => tiles[(mirror ? u : v) * size + (mirror ? v : u)];
  const set = (u, v, block, facing = 2) => {
    const tile = at(u, v);
    tile.blockType = block;
    tile.facing = mirror ? [3, 2, 1, 0][facing] : facing;
  };

  // Compact 3x3 starter sanctuary: 1 summit shrine, 1 cascading sluice -> canal,
  // 2 irrigated grove beds (1 planted at start, 1 open for first propagation),
  // and open plazas for building.
  if (initialUnlockedRadius === 1) {
    if (vertical) {
      // Coherent vertical starter: back citadel spine (7 -> 5 -> 3) with
      // cantilevered hanging balconies projecting over a sunken reflecting pool (0).
      const archetype = rng.int(0, 2);
      const pattern = archetype === 0
        ? [ // Spiral Ziggurat
          [7, 6, 4],
          [5, 3, 2],
          [2, 0, 0],
        ]
        : archetype === 1
          ? [ // Twin-Cliff Aqueduct Gorge
            [7, 4, 6],
            [5, 0, 4],
            [2, 0, 2],
          ]
          : [ // Cantilevered Cliff Citadel
            [7, 6, 5],
            [4, 3, 2],
            [0, 0, 0],
          ];
      for (let du = 0; du <= 2; du++) {
        for (let dv = 0; dv <= 2; dv++) {
          at(start + du, start + dv).elevation = pattern[dv][du];
        }
      }
      set(start, start, 'shrine', 1);
      at(start, start).elevation = MAX_ELEVATION;
      set(start + 1, start, 'sluice', 2);
      at(start + 1, start).elevation = Math.min(at(start + 1, start).elevation, 5);
      set(start + 1, start + 1, 'canal', 2);
      at(start + 1, start + 1).elevation = archetype === 1 ? 0 : Math.min(at(start + 1, start + 1).elevation, 2);
      if (archetype !== 1) {
        set(start + 1, start + 2, 'canal', 2);
        at(start + 1, start + 2).elevation = 0;
      }
      set(start, start + 1, 'grove', 2);
      set(start + 2, start + 1, 'grove', 2);
      recomputeWorldHydrology(world);
      return world;
    }
    const topEl = 2;
    const midEl = 1;
    for (let u = start; u <= end; u++) {
      for (let v = start; v <= end; v++) {
        const dist = (u - start) + (v - start);
        at(u, v).elevation = dist === 0 ? topEl : dist <= 2 ? midEl : 0;
      }
    }
    set(start, start, 'shrine', 1);
    at(start, start).elevation = topEl;
    set(start + 1, start, 'sluice', 2);
    at(start + 1, start).elevation = midEl;
    set(start + 1, start + 1, 'canal', 2);
    at(start + 1, start + 1).elevation = 0;

    // 2 grove beds adjacent to the watercourse (1 high, 1 low) + open plazas.
    set(start, start + 1, 'grove', 2);
    at(start, start + 1).elevation = midEl;
    set(start + 2, start + 1, 'grove', 2);
    at(start + 2, start + 1).elevation = 0;

    recomputeWorldHydrology(world);
    return world;
  }

  // Set out a stair axis from a raised pavilion. Its length determines the
  // ascent. Grow each contour sideways with seeded setbacks and promontories.
  const lane = rng.int(start + 1, end - 1);
  const landing = rng.int(start + 1, end - 2);
  const bank = rng.int(start, landing - 1);
  const verticalArchetype = vertical ? rng.int(0, 2) : -1;
  const span = end - start;
  for (let u = start; u <= end; u++) {
    const setback = rng.int(-1, 1);
    for (let v = start; v <= end; v++) {
      const t = at(u, v);
      if (vertical) {
        const du = u - start;
        const dv = v - start;
        const n = (relief[t.z][t.x] % 3) - 1;
        let el = 0;
        if (verticalArchetype === 0) {
          // Archetype 0: Spiral Ziggurat wrapping down around an offset summit core.
          const cu = span * 0.3;
          const cv = span * 0.3;
          const dist = Math.hypot(du - cu, dv - cv);
          const angle = Math.atan2(dv - cv, du - cu);
          const spiral = MAX_ELEVATION - dist * 1.45 - ((angle + Math.PI) / (2 * Math.PI)) * 1.4;
          el = Math.round(spiral + n * 0.35);
        } else if (verticalArchetype === 1) {
          // Archetype 1: Twin-Cliff Aqueduct Gorge — high opposing walls framing a central chasm.
          const gorgeDist = Math.abs(du - span * 0.5);
          const cliff = gorgeDist >= 1.4 ? (MAX_ELEVATION - dv * 0.85) : (dv <= 1 ? 4 : 0);
          el = Math.round(cliff + (gorgeDist >= 1.4 ? n * 0.4 : 0));
        } else {
          // Archetype 2: Cantilevered Cliff Citadel — tall back wall stepping into hanging balconies.
          const tier = dv === 0 ? MAX_ELEVATION
            : dv === 1 ? 5 + (du <= 2 ? 1 : 0)
              : dv === 2 ? 3 + (du <= 1 ? 1 : 0)
                : dv === 3 ? (du <= 2 ? 2 : 0)
                  : 0;
          el = tier + (tier >= 2 && tier < MAX_ELEVATION && n > 0 ? 1 : 0);
        }
        t.elevation = Math.max(0, Math.min(MAX_ELEVATION, el));
      } else {
        const westSlope = end - v + setback;
        const eastSlope = end - u + relief[t.z][t.x] - 2;
        t.elevation = Math.max(0, Math.min(3, westSlope, eastSlope));
      }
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
  while (!vertical && drops.size < 3) drops.add(rng.int(0,route.length - 2));
  let level = vertical ? MAX_ELEVATION : 3;
  route.forEach((t,i) => {
    // Keep the summit and basin fixed. Distribute the extra drop along
    // the actual race before solving branch elevations and reciprocal ports.
    if (vertical) level = Math.round(MAX_ELEVATION*(1-i/(route.length-1)));
    t.elevation = level;
    t.blockType = !i ? 'shrine' : !level ? 'canal' : (vertical || drops.has(i)) ? 'sluice' : 'aqueduct';
    if (drops.has(i)) level--;
    const next = route[i+1];
    if (next) t.facing = next.x > t.x ? 1 : 2;
  });
  collapseChannels(world, route, rng);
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
    t.shrineSources = [];
  }

  // 1. BFS downhill/level water propagation from all unlocked `shrine` spring blocks
  const sources = [];
  const queue = [];
  for (const t of tiles) {
    if (t.unlocked && getBlockDef(t.blockType).waterSource) {
      t.waterFlow = 1.0;
      sources.push(t);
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

  // 1b. Per-shrine hydraulic reach so each shrine routes its own spring chemistry
  // downstream and blends proportionally where channels or splash zones meet.
  const reachByShrine = new Map();
  for (const shrine of sources) {
    const flow = new Float32Array(tiles.length);
    flow[shrine.index] = 1.0;
    const sq = [shrine];
    while (sq.length) {
      const cur = sq.shift();
      for (const d of CARDINAL_DIRS) {
        const nb = tileAt(cur.x + d.dx, cur.z + d.dz);
        if (!nb || !nb.unlocked) continue;
        if (!getBlockDef(nb.blockType).waterConductive) continue;
        if (nb.elevation <= cur.elevation) {
          const nextFlow = Math.max(0.35, flow[cur.index] * 0.94);
          if (nextFlow > flow[nb.index] + 0.02) {
            flow[nb.index] = nextFlow;
            sq.push(nb);
          }
        }
      }
    }
    reachByShrine.set(shrine.index, flow);
  }

  // 2. Compute Grove irrigation, architectural prestige aura, shading, and per-shrine chemistry weights
  for (const t of tiles) {
    let bestWater = t.elevation === 0 ? 0.35 : 0.22;
    let aura = 0;
    let shade = 0;
    const contribByShrine = sources.length && t.unlocked ? new Map() : null;

    if (contribByShrine && getBlockDef(t.blockType).waterSource) {
      contribByShrine.set(t.index, 1.0);
    } else if (contribByShrine) {
      for (const [shrineIdx, flow] of reachByShrine.entries()) {
        if (flow[t.index] > 0) {
          contribByShrine.set(shrineIdx, flow[t.index]);
        }
      }
    }

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nb = tileAt(t.x + dx, t.z + dz);
        if (!nb || !nb.unlocked) continue;
        const dist = Math.hypot(dx, dz);
        const nbDef = getBlockDef(nb.blockType);

        if (nb.waterFlow > 0 && dist <= 1.5) {
          const splashBonus = nb.blockType === 'sluice' ? 0.22 : 0;
          const distScale = dist <= 1.05 ? 0.88 : 0.55;
          const contrib = (nb.waterFlow * distScale) + splashBonus;
          if (contrib > bestWater) bestWater = contrib;

          if (contribByShrine && !getBlockDef(t.blockType).waterSource) {
            for (const [shrineIdx, flow] of reachByShrine.entries()) {
              const sFlow = flow[nb.index];
              if (sFlow > 0) {
                const sContrib = (sFlow * distScale) + splashBonus;
                const prev = contribByShrine.get(shrineIdx) || 0;
                if (sContrib > prev) contribByShrine.set(shrineIdx, sContrib);
              }
            }
          }
        }

        if (nbDef.prestigeAura > 0 && dist <= 1.5) {
          aura += nbDef.prestigeAura * (dist <= 1.05 ? 1.0 : 0.5);
        }

        if (dist <= 1.05 && nb.elevation > t.elevation) {
          shade += 0.06;
        }

      }
    }

    if (contribByShrine && contribByShrine.size > 0) {
      let sum = 0;
      for (const v of contribByShrine.values()) sum += v;
      if (sum > 0) {
        t.shrineSources = [...contribByShrine.entries()]
          .map(([tileIndex, val]) => ({
            tileIndex,
            weight: Number((val / sum).toFixed(4)),
          }))
          .sort((a, b) => (b.weight - a.weight) || (a.tileIndex - b.tileIndex));
      }
    }

    t.irrigation = Number(clamp01(bestWater).toFixed(3));
    t.prestigeBonus = Number(Math.min(0.65, aura).toFixed(3));
    t.sunlight = Number(clamp01(t.sunlight - shade + (t.blockType === 'shrine' ? 0.1 : 0)).toFixed(3));
  }

  // Trace only live downhill paths. A visited set collapses level pool
  // cycles and prevents two arms of a fork from counting a recipient twice.
  const beds = tiles.filter(t => t.unlocked && t.blockType === 'grove');
  for (const bed of beds) {
    const reached = new Set();
    for (const d of CARDINAL_DIRS) {
      const n = tileAt(bed.x+d.dx, bed.z+d.dz);
      if (n?.waterFlow && n.elevation <= bed.elevation && n.waterConnections.some(Boolean)) reached.add(n);
    }
    for (const channel of reached) {
      for (const d of CARDINAL_DIRS) {
        const n = tileAt(channel.x+d.dx, channel.z+d.dz);
        if (!n?.unlocked || n.elevation > channel.elevation) continue;
        if (channel.waterConnections[d.dir]) reached.add(n);
        if (n.blockType === 'grove' && n.elevation < bed.elevation
          && !n.upstreamIndices.includes(bed.index)) n.upstreamIndices.push(bed.index);
      }
    }
  }

  return world;
}
