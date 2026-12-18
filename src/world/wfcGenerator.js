import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { BLOCK_TYPES, getBlockDef } from './blocks.js';
import { generateSteppedElevationGrid } from './noise.js';

export const WORLD_GRID_SIZE = 7;

// Cardinal directions: 0 = North (-Z), 1 = East (+X), 2 = South (+Z), 3 = West (-X)
export const CARDINAL_DIRS = Object.freeze([
  { dir: 0, dx: 0, dz: -1, opp: 2 },
  { dir: 1, dx: 1, dz: 0, opp: 3 },
  { dir: 2, dx: 0, dz: 1, opp: 0 },
  { dir: 3, dx: -1, dz: 0, opp: 1 },
]);

const WFC_CANDIDATE_TYPES = ['plaza', 'grove', 'pillar', 'pavilion', 'aqueduct', 'sluice', 'stair', 'canal', 'shrine'];

function inBounds(x, z, size = WORLD_GRID_SIZE) {
  return x >= 0 && z >= 0 && x < size && z < size;
}

/**
 * Evaluates local elevation-aware Wave Function Collapse domain eligibility for cell (x, z).
 */
function initialDomainForCell(x, z, elevGrid, size) {
  const h = elevGrid[z][x];
  let hasLowerNeighbor = false;
  let hasSameNeighbor = false;

  for (const d of CARDINAL_DIRS) {
    const nx = x + d.dx;
    const nz = z + d.dz;
    if (!inBounds(nx, nz, size)) continue;
    const nh = elevGrid[nz][nx];
    if (nh < h) hasLowerNeighbor = true;
    if (nh === h) hasSameNeighbor = true;
  }

  const allowed = new Set(['plaza', 'grove']);
  if (h === 0) {
    allowed.add('canal');
    allowed.add('pillar');
  }
  if (h >= 1) {
    allowed.add('pillar');
    if (hasSameNeighbor) allowed.add('aqueduct');
    if (hasLowerNeighbor) {
      allowed.add('sluice');
      allowed.add('stair');
    }
  }
  if ((h === 1 || h === 2) && x >= 1 && x <= size - 2 && z >= 1 && z <= size - 2) {
    allowed.add('pavilion');
  }
  if (h >= 2) {
    allowed.add('shrine');
  }
  return allowed;
}

/**
 * Pairwise WFC adjacency compatibility rule between neighbor types given height delta (nh - h).
 */
function isCompatibleNeighbor(typeA, hA, typeB, hB) {
  const dh = hB - hA;
  // Prevent two shrines or two pavilions from crowding side-by-side
  if (typeA === 'shrine' && typeB === 'shrine') return false;
  if (typeA === 'pavilion' && typeB === 'pavilion') return false;
  // Prevent stairs from crowding directly parallel to stairs on flat ground
  if (typeA === 'stair' && typeB === 'stair' && dh === 0) return false;
  // Canals only sit next to low basins, sluices, groves, or plazas
  if (typeA === 'canal' && dh > 1 && typeB !== 'sluice') return false;
  return true;
}

/**
 * Runs Noise + Wave Function Collapse + Directed River/Stairway Synthesis to generate a coherent,
 * architectural Hanging Gardens of Babylon modular world.
 *
 * Guarantees:
 * - A high-tier Temple Spring Shrine (`h = 3` or highest peak)
 * - Continuous downhill river/aqueduct cascade (`shrine -> aqueduct -> waterfall sluices -> canal pool`)
 * - Ceremonial staircases across elevation drops
 * - A central Colonnade Pavilion focal point + fertile irrigated Grove beds ready for Edenica flora!
 */
export function generateModularWorld({
  seed = 2026,
  size = WORLD_GRID_SIZE,
  initialUnlockedRadius = 2, // Core 5x5 (chebyshev dist <= 2 from center (3,3)) unlocked at LVL 01
} = {}) {
  const rng = new DeterministicRng(seed);
  const { grid: elevGrid } = generateSteppedElevationGrid(size, seed);

  // Ensure at least one dramatic summit peak (h=3) inside the unlocked core and low canal edge (h=0)
  const center = Math.floor(size / 2);
  let peakPos = { x: 1, z: 1, h: -1 };
  for (let z = 1; z <= size - 2; z++) {
    for (let x = 1; x <= size - 2; x++) {
      if (Math.max(Math.abs(x - center), Math.abs(z - center)) > initialUnlockedRadius) continue;
      if (elevGrid[z][x] > peakPos.h) {
        peakPos = { x, z, h: elevGrid[z][x] };
      }
    }
  }
  elevGrid[peakPos.z][peakPos.x] = 3;

  // Ensure central plateau tile for the signature Colonnade Pavilion
  const pavPos = { x: center, z: center };
  if (pavPos.x === peakPos.x && pavPos.z === peakPos.z) {
    pavPos.x = Math.min(size - 2, center + 1);
  }
  elevGrid[pavPos.z][pavPos.x] = Math.min(2, Math.max(1, elevGrid[pavPos.z][pavPos.x]));

  // Choose a short, non-folding stream that needs little excavation. A
  // level headrace leaves room for three visible falls before the canal.
  const profile = [3, 3, 2, 1, 0];
  let river = [];
  let bestCost = Infinity;
  function trace(path, cost) {
    if (path.length === profile.length) {
      if (cost < bestCost) {
        bestCost = cost;
        river = path;
      }
      return;
    }
    const last = path[path.length - 1];
    for (const { dx, dz } of CARDINAL_DIRS) {
      const x = last.x + dx;
      const z = last.z + dz;
      if (!inBounds(x, z, size) || (x === pavPos.x && z === pavPos.z)) continue;
      if (path.some(t => t.x === x && t.z === z)) continue;
      if (path.slice(0, -1).some(t => Math.abs(t.x - x) + Math.abs(t.z - z) === 1)) continue;
      const outside = Math.max(Math.abs(x - center), Math.abs(z - center)) > initialUnlockedRadius;
      const excavation = Math.abs(elevGrid[z][x] - profile[path.length]);
      trace([...path, { x, z }], cost + excavation + (outside ? 10 : 0) + rng.next() * 0.4);
    }
  }
  trace([peakPos], 0);
  river.forEach(({ x, z }, i) => { elevGrid[z][x] = profile[i]; });

  const domains = Array.from({ length: size }, (_, z) =>
    Array.from({ length: size }, (__, x) => initialDomainForCell(x, z, elevGrid, size)),
  );
  domains[pavPos.z][pavPos.x] = new Set(['pavilion']);
  const visitedRiver = new Set();
  river.forEach(({ x, z }, i) => {
    visitedRiver.add(`${x},${z}`);
    domains[z][x] = new Set([['shrine', 'sluice', 'aqueduct', 'sluice', 'canal'][i]]);
  });

  // 3. Carve at least two Ceremonial Stairways across tier drops away from the river
  let stairsPlaced = 0;
  for (let z = 1; z < size - 1 && stairsPlaced < 3; z++) {
    for (let x = 1; x < size - 1 && stairsPlaced < 3; x++) {
      if (domains[z][x].size === 1) continue;
      const h = elevGrid[z][x];
      if (h < 1) continue;
      for (const d of CARDINAL_DIRS) {
        const nx = x + d.dx;
        const nz = z + d.dz;
        if (inBounds(nx, nz, size) && elevGrid[nz][nx] === h - 1 && !visitedRiver.has(`${nx},${nz}`)) {
          domains[z][x] = new Set(['stair']);
          stairsPlaced++;
          break;
        }
      }
    }
  }

  // 4. Wave Function Collapse Loop (minimum domain size + arc consistency propagation)
  const typeWeights = {
    grove: 3.4,
    plaza: 2.6,
    pillar: 1.5,
    canal: 1.4,
    aqueduct: 0.7,
    stair: 0.6,
    sluice: 0.4,
    pavilion: 0.0,
    shrine: 0.0,
  };

  const propagate = (startX, startZ) => {
    const queue = [{ x: startX, z: startZ }];
    while (queue.length) {
      const cell = queue.shift();
      const domA = domains[cell.z][cell.x];
      const hA = elevGrid[cell.z][cell.x];

      for (const d of CARDINAL_DIRS) {
        const nx = cell.x + d.dx;
        const nz = cell.z + d.dz;
        if (!inBounds(nx, nz, size)) continue;
        const domB = domains[nz][nx];
        if (domB.size <= 1) continue;
        const hB = elevGrid[nz][nx];

        let changed = false;
        for (const candB of [...domB]) {
          let supported = false;
          for (const candA of domA) {
            if (isCompatibleNeighbor(candA, hA, candB, hB)) {
              supported = true;
              break;
            }
          }
          if (!supported && domB.size > 1) {
            domB.delete(candB);
            changed = true;
          }
        }
        if (changed) queue.push({ x: nx, z: nz });
      }
    }
  };

  // Initial constraint propagation from pinned landmarks
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (domains[z][x].size === 1) propagate(x, z);
    }
  }

  for (let iter = 0; iter < size * size; iter++) {
    let bestCell = null;
    let bestEntropy = Infinity;

    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const dom = domains[z][x];
        if (dom.size <= 1) continue;
        const entropy = dom.size + rng.next() * 0.25;
        if (entropy < bestEntropy) {
          bestEntropy = entropy;
          bestCell = { x, z };
        }
      }
    }

    if (!bestCell) break;
    const dom = [...domains[bestCell.z][bestCell.x]];
    // Boost grove probability next to river/canal tiles!
    let adjacentToWater = false;
    for (const d of CARDINAL_DIRS) {
      const nx = bestCell.x + d.dx;
      const nz = bestCell.z + d.dz;
      if (inBounds(nx, nz, size)) {
        const nDom = domains[nz][nx];
        if (nDom.size === 1) {
          const only = [...nDom][0];
          if (getBlockDef(only).waterConductive) adjacentToWater = true;
        }
      }
    }

    const weighted = dom.map((t) => ({
      type: t,
      w: Math.max(0.05, (typeWeights[t] ?? 1.0) * (adjacentToWater && t === 'grove' ? 2.2 : 1.0)),
    }));
    const totalW = weighted.reduce((acc, item) => acc + item.w, 0);
    let roll = rng.next() * totalW;
    let chosen = weighted[0].type;
    for (const item of weighted) {
      roll -= item.w;
      if (roll <= 0) {
        chosen = item.type;
        break;
      }
    }

    domains[bestCell.z][bestCell.x] = new Set([chosen]);
    propagate(bestCell.x, bestCell.z);
  }

  // 5. Assemble final tile array with automatic directional facing for stairs & sluices
  const tiles = [];
  let idx = 0;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const blockType = [...domains[z][x]][0] || (WFC_CANDIDATE_TYPES[0]);
      const elevation = elevGrid[z][x];
      const chebyshev = Math.max(Math.abs(x - center), Math.abs(z - center));
      const unlocked = chebyshev <= initialUnlockedRadius || visitedRiver.has(`${x},${z}`);

      // Orient stairs & waterfall sluices toward their lowest adjacent neighbor
      let facing = 2; // Default South (+Z)
      if (blockType === 'stair' || blockType === 'sluice' || blockType === 'shrine') {
        let lowestH = elevation + 1;
        for (const d of CARDINAL_DIRS) {
          const nx = x + d.dx;
          const nz = z + d.dz;
          if (!inBounds(nx, nz, size)) continue;
          const nh = elevGrid[nz][nx];
          const isWaterNext = visitedRiver.has(`${nx},${nz}`);
          if (blockType === 'shrine' && isWaterNext) {
            facing = d.dir;
            break;
          }
          if (nh < lowestH) {
            lowestH = nh;
            facing = d.dir;
          }
        }
      }

      tiles.push({
        index: idx++,
        x,
        z,
        elevation,
        blockType,
        facing,
        unlocked,
        waterFlow: 0,
        waterConnections: [false, false, false, false], // N, E, S, W
        waterfallDrop: 0,
        irrigation: 0.25,
        sunlight: 0.6,
        prestigeBonus: 0,
        upstreamIndices: [],
      });
    }
  }

  const world = {
    version: 'edenica-world-1',
    seed,
    size,
    tiles,
  };

  recomputeWorldHydrology(world);
  // Start with a legible water network. Dry channel pieces remain available to build.
  for (const tile of tiles) {
    if (tile.unlocked && getBlockDef(tile.blockType).waterConductive && !tile.waterFlow) {
      tile.blockType = 'plaza';
    }
  }
  // Reserve six beds, including two that actually receive enough water.
  const beds = tiles.filter(t => t.unlocked && !getBlockDef(t.blockType).waterConductive && t.blockType !== 'pavilion');
  beds.sort((a, b) => b.irrigation - a.irrigation);
  const groves = beds.filter(t => t.blockType === 'grove');
  for (const tile of beds) {
    if (groves.length >= 6 && groves.filter(t => t.irrigation >= 0.45).length >= 2) break;
    if (tile.blockType !== 'grove') {
      tile.blockType = 'grove';
      groves.push(tile);
    }
  }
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
