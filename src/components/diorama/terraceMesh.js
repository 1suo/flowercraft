import { BRICK_FORMS } from '../../world/locations.js';
import { architecturalParts } from './architecturalParts.js';
import * as THREE from 'three';
import { DeterministicRng } from '../../flower/determinism.js';
import { CARDINAL_DIRS } from '../../world/wfcGenerator.js';

export const TILE_SIZE = 1.32;
export const TIER_HEIGHT = 0.94;
export const BASE_FOUNDATION = 0.52;
export const CLOUD_Y = -1.78;
const half = TILE_SIZE / 2;
const wall = half - .102;
export const channelRadius = TILE_SIZE * .235;
const bridgeDepth = channelRadius * 1.4;
const plazaInset = half * .65;
export const springRadius = channelRadius * .65;
const curb = TILE_SIZE * .09;
export const waterLevel = -.04;
export const springLevel = .15;
export const waterHeight = tile => BASE_FOUNDATION + tile.elevation*TIER_HEIGHT
  + (tile.blockType === 'shrine' ? springLevel : waterLevel);
// Leave clearance between the impact and the closest possible bridge rail.
export const fallRun = drop => Math.min(half-channelRadius-.06,Math.sqrt(drop)*.22);
const tau = Math.PI * 2;

function neighbor(world, tile, { dx, dz }) {
  const x = tile.x + dx;
  const z = tile.z + dz;
  if (x < 0 || z < 0 || x >= world.size || z >= world.size) return null;
  if (world.tiles.length <= world.size * world.size) {
    const n = world.tiles[z * world.size + x];
    return n?.unlocked && n.x === x ? n : null;
  }
  // Multi-layer 3D world: prefer a neighbor at the exact same elevation, otherwise nearest in height.
  let best = null;
  let bestDiff = Infinity;
  for (const cand of world.tiles) {
    if (!cand?.unlocked || cand.x !== x || cand.z !== z) continue;
    const diff = Math.abs(cand.elevation - tile.elevation);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cand;
    }
  }
  return best;
}

// Exact unobstructed 3D water neighbor matching `recomputeWorldHydrology`:
// returns the highest unlocked conductive tile in `(x + dx, z + dz)` at `<= tile.elevation`,
// or if none (upstream incoming waterfall), the lowest conductive tile above `tile.elevation`.
function waterNeighbor(world, tile, { dx, dz }) {
  const x = tile.x + dx;
  const z = tile.z + dz;
  if (x < 0 || z < 0 || x >= world.size || z >= world.size) return null;
  const conductive = (t) => t && t.unlocked && ['shrine', 'aqueduct', 'sluice', 'canal'].includes(t.blockType);
  if (world.tiles.length <= world.size * world.size) {
    const n = world.tiles[z * world.size + x];
    return conductive(n) ? n : null;
  }
  let bestAtOrBelow = null;
  let bestAbove = null;
  for (const cand of world.tiles) {
    if (!cand?.unlocked || cand.x !== x || cand.z !== z) continue;
    if (cand.elevation <= tile.elevation) {
      if (!bestAtOrBelow || cand.elevation > bestAtOrBelow.elevation) bestAtOrBelow = cand;
    } else if (conductive(cand)) {
      if (!bestAbove || cand.elevation < bestAbove.elevation) bestAbove = cand;
    }
  }
  if (conductive(bestAtOrBelow)) return bestAtOrBelow;
  return bestAbove;
}
// Pressure bottoms out at 0.35 on long runs. Resolve ties by downhill
// distance from a spring without adding derived fields to saved tiles.
function springDistance(world, start) {
  const queue = [start];
  const distance = new Map([[start.index, 0]]);
  for (const tile of queue) {
    const steps = distance.get(tile.index);
    if (tile.blockType === 'shrine') return steps;
    for (const dir of CARDINAL_DIRS) {
      if (!tile.waterConnections?.[dir.dir]) continue;
      const upstream = waterNeighbor(world, tile, dir);
      if (!upstream?.waterFlow || upstream.elevation < tile.elevation || distance.has(upstream.index)) continue;
      distance.set(upstream.index, steps + 1);
      queue.push(upstream);
    }
  }
  return Infinity;
}

export function computeTileFlows(world, tile) {
  const pool = tile.blockType === 'canal';
  const portTargets = CARDINAL_DIRS.map(d => waterNeighbor(world, tile, d) || neighbor(world, tile, d));
  const portFlows = CARDINAL_DIRS.map((d, i) => {
    if (!tile.waterFlow || !tile.waterConnections?.[i]) return [0, 0];

    const tgt = portTargets[i];
    if (!tgt) return [0, 0];
    // A flat reach at the flow floor still has one shared direction.
    const delta = waterHeight(tile) - waterHeight(tgt);
    const sign = Math.sign(delta || tile.waterFlow - tgt.waterFlow
      || springDistance(world, tgt) - springDistance(world, tile) || tgt.index - tile.index);
    const speed = sign * (delta ? 1.28 : 0.98);
    return [d.dx * speed, d.dz * speed];
  });
  let cfx = 0, cfz = 0, flowCount = 0;
  for (let i = 0; i < 4; i++) {
    const [fx, fz] = portFlows[i];
    if (fx !== 0 || fz !== 0) { cfx += fx; cfz += fz; flowCount++; }
  }
  const cLen = Math.hypot(cfx, cfz);
  if (cLen > 0.001) {
    const targetSpd = Math.min(1.15, Math.max(pool ? 0.48 : 0.72, cLen / Math.max(1, flowCount)));
    cfx = (cfx / cLen) * targetSpd;
    cfz = (cfz / cLen) * targetSpd;
  } else if (tile.waterFlow) {
    cfx = 0.25;
    cfz = 0.25;
  }
  return { portTargets, portFlows, centerFlow: [cfx, cfz] };
}

function hasBridge(world,tile) {
  if (!tile?.waterFlow || !['aqueduct','sluice'].includes(tile.blockType)) return false;
  const ports = tile.waterConnections;
  if (ports[0] !== ports[2] || ports[1] !== ports[3] || ports[0] === ports[1]) return false;
  return CARDINAL_DIRS.every(d => {
    if (ports[d.dir]) return true;
    const bank = neighbor(world,tile,d);
    return bank?.elevation === tile.elevation && ['plaza','grove','pavilion'].includes(bank.blockType);
  });
}

// World-space waterfall landing & spillway lip coordinates matching exact `terraceMesh` geometry.
export function collectWaterfalls(world) {
  if (!world?.tiles) return [];
  const halfOffset = ((world.size - 1) * TILE_SIZE) * 0.5;
  const falls = [];
  for (const tile of world.tiles) {
    if (!tile?.unlocked || !tile.waterFlow) continue;
    const kind = tile.blockType;
    if (kind !== 'shrine' && kind !== 'aqueduct' && kind !== 'sluice' && kind !== 'canal') continue;
    const spring = kind === 'shrine';
    const pool = kind === 'canal';
    const w = pool ? half : spring ? springRadius : channelRadius;
    const y = waterHeight(tile);
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const ports = tile.waterConnections || [];
    for (let d = 0; d < 4; d++) {
      if (!ports[d]) continue;
      const cd = CARDINAL_DIRS[d];
      const target = waterNeighbor(world, tile, cd) || neighbor(world, tile, cd);
      if (!target) continue;
      const targetY = waterHeight(target);
      const drop = y - targetY;
      if (drop < 0.001) continue;
      const width = Math.min(w, target.blockType === 'shrine' ? springRadius : target.blockType === 'canal' ? half - curb : channelRadius);
      const run = fallRun(drop);
      falls.push({
        tileIndex: tile.index,
        x: wx + cd.dx * (half + run),
        y: targetY,
        z: wz + cd.dz * (half + run),
        lipX: wx + cd.dx * half,
        lipY: y,
        lipZ: wz + cd.dz * half,
        dx: cd.dx,
        dz: cd.dz,
        width: width * 0.91,
        drop,
        isShrine: spring,
      });
    }
  }
  return falls;
}

// Internal deterministic selector for dramatic outer-perimeter sky-edge spillways,
// shared between `collectEdgeSpillways(world)` and `terraceMesh()` bronze spill notches.
function selectEdgeSpillways(world) {
  if (!world?.tiles) return [];
  const halfOffset = ((world.size - 1) * TILE_SIZE) * 0.5;
  const seed = world.seed || 0;
  const candidates = [];

  for (const tile of world.tiles) {
    if (!tile?.unlocked || !(tile.waterFlow > 0)) continue;
    const kind = tile.blockType;
    if (kind !== 'aqueduct' && kind !== 'sluice' && kind !== 'canal' && kind !== 'shrine') continue;
    const ports = tile.waterConnections || [];
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const topY = waterHeight(tile);
    const kindScore = kind === 'sluice' ? 30 : kind === 'canal' ? 26 : kind === 'aqueduct' ? 22 : 8;

    for (let d = 0; d < 4; d++) {
      if (ports[d]) continue;
      if (kind === 'shrine' && d === tile.facing) continue;
      const cd = CARDINAL_DIRS[d];
      // Must face a locked or out-of-bounds outer sky edge (no unlocked neighbor on that face).
      if (neighbor(world, tile, cd)) continue;
      const h = wallFaceHash(seed, tile.x, tile.elevation + 41, tile.z, d);
      const drop = topY - CLOUD_Y;
      const baseW = kind === 'shrine' ? 0.26 : 0.34;
      const width = baseW + ((h >>> 10) % 42) * 0.001;
      const sx = wx + cd.dx * half;
      const sz = wz + cd.dz * half;
      if (
        !Number.isFinite(sx) || !Number.isFinite(sz) || !Number.isFinite(topY)
        || !Number.isFinite(drop) || !Number.isFinite(width)
      ) continue;
      candidates.push({
        tileIndex: tile.index,
        dir: d,
        x: sx,
        z: sz,
        topY,
        drop,
        width,
        dx: cd.dx,
        dz: cd.dz,
        score: kindScore + ((h >>> 20) % 100) * 0.04,
        hash: h,
      });
    }
  }

  candidates.sort((a, b) => (b.score - a.score) || (a.hash - b.hash));
  const selected = [];
  const usedTiles = new Set();
  for (const c of candidates) {
    if (selected.length >= 4) break;
    if (usedTiles.has(c.tileIndex)) continue;
    usedTiles.add(c.tileIndex);
    selected.push(c);
  }
  if (selected.length < 2) {
    for (const c of candidates) {
      if (selected.length >= 2) break;
      if (selected.includes(c)) continue;
      selected.push(c);
    }
  }
  return selected;
}

// World-space outer sky-edge spillway coordinates for cascading edge ribbons into the clouds below.
export function collectEdgeSpillways(world) {
  return selectEdgeSpillways(world).map(({ tileIndex, dir, x, z, topY, drop, width, dx, dz }) => ({
    tileIndex, dir, x, z, topY, drop, width, dx, dz,
  }));
}

// Stable facade pattern independent of build order.
function wallFaceHash(seed, x, y, z, d) {
  let h = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (d * 2654435761) ^ ((seed | 0) * 1597334677)) >>> 0;
  h = Math.imul((h >>> 16) ^ h, 0x45d9f3b) >>> 0;
  h = Math.imul((h >>> 16) ^ h, 0x45d9f3b) >>> 0;
  return ((h >>> 16) ^ h) >>> 0;
}

const WARM_WINDOW_HEXES = [0xffcf6e, 0xffd77b, 0xffe29a];

function wallWindowSpec(seed, x, y, z, d) {
  const h = wallFaceHash(seed, x, y, z, d);
  const slot = h % 10;
  const type = slot < 2 ? 'arched'
    : slot < 4 ? 'twin'
      : slot < 6 ? 'coffered'
        : slot < 8 ? 'relief'
          : slot === 8 ? 'frieze'
            : 'plain';
  return {
    type,
    isWindow: slot < 6,
    isLit: slot < 6 && (h >>> 12) % 10 < 3,
    phase: ((h >>> 8) % 1000) / 1000,
    warmHex: WARM_WINDOW_HEXES[(h >>> 4) % WARM_WINDOW_HEXES.length],
  };
}

function partitionColumnVoxels(world, tile) {
  const rawVoxels = world?.voxels ?? world?.world?.voxels ?? null;
  if (!Array.isArray(rawVoxels)) return null;
  const colTiles = (world?.tiles || [])
    .filter((t) => t?.unlocked && t.x === tile.x && t.z === tile.z)
    .sort((a, b) => a.elevation - b.elevation);
  const myPos = colTiles.findIndex((t) => t.index === tile.index);
  if (myPos === -1) {
    return rawVoxels.filter((v) => v.x === tile.x && v.z === tile.z && (tile.isUpperLayer ? v.y === tile.elevation : v.y <= tile.elevation));
  }
  const lowerBound = myPos === 0 ? -Infinity : colTiles[myPos - 1].elevation;
  const isHighestTile = myPos === colTiles.length - 1;
  return rawVoxels.filter((v) => {
    if (v.x !== tile.x || v.z !== tile.z) return false;
    if (v.y <= lowerBound) return false;
    return isHighestTile ? true : v.y <= tile.elevation;
  });
}

function courtOrder(seed) {
  const order = new DeterministicRng('order:' + seed);
  const flutes = order.int(6, 9);
  const taper = order.range(0.69, 0.94);
  const bayWidth = order.range(0.47, 0.96);
  const springRatio = order.range(0.55, 0.93);
  return { order, flutes, taper, bayWidth, springRatio };
}

function hasArcade(world, tile, dir, height) {
  return height > .8 && (tile.blockType === 'aqueduct' || tile.blockType === 'sluice'
    || height > 1.5 || wallFaceHash(world.seed, tile.x, tile.elevation, tile.z, dir + 31) % 100 < 38);
}

function arcadeLayout(bottom, ceiling, bayWidth, springRatio) {
  const height = ceiling - bottom;
  const bays = Math.max(1, Math.round(2 * wall / bayWidth / Math.sqrt(height)));
  const pitch = 2 * wall / bays;
  const radius = Math.min(pitch * .36, height * .46);
  const rise = radius * springRatio;
  const rim = Math.min(radius * .32, .085);
  const spring = ceiling - rise - rim;
  const pane = spring - bottom >= .16 && radius >= .10 ? {
    x: (Math.floor(bays / 2) + .5) * pitch - wall,
    y: bottom + Math.max(.06, (spring - bottom) * .22),
  } : null;
  return { bays, pitch, radius, rise, rim, spring, pane };
}

// Only luminous wall bays and the spring portal contribute halos.

export function collectLitWindows(world) {
  if (!world?.tiles) return [];
  const halfOffset = ((world.size - 1) * TILE_SIZE) * 0.5;
  const seed = world.seed || 0;

  const { bayWidth, springRatio } = courtOrder(world.seed);
  const windows = [];

  for (const tile of world.tiles) {
    if (!tile?.unlocked) continue;
    const { x, z, elevation, blockType: kind } = tile;
    const top = BASE_FOUNDATION + elevation * TIER_HEIGHT;
    const pool = kind === 'canal';
    const channel = kind === 'aqueduct' || kind === 'sluice';
    const floor = top - (pool || channel ? 0.14 : 0);
    const wx = x * TILE_SIZE - halfOffset;
    const wz = z * TILE_SIZE - halfOffset;

    const pushLocal = (dirIdx, u, ly, v, normalMode, size, intensity, phase, isPortal) => {
      const { dx, dz } = CARDINAL_DIRS[dirIdx & 3];
      const gx = wx + u * dz + v * dx;
      const gz = wz + v * dz - u * dx;
      const ndx = normalMode === 1 ? dx : normalMode === -1 ? -dx : 0;
      const ndz = normalMode === 1 ? dz : normalMode === -1 ? -dz : 0;
      if (
        Number.isFinite(gx) && Number.isFinite(ly) && Number.isFinite(gz)
        && Number.isFinite(ndx) && Number.isFinite(ndz)
        && Number.isFinite(size) && Number.isFinite(intensity) && Number.isFinite(phase)
      ) {
        windows.push({
          x: gx,
          y: ly,
          z: gz,
          dx: ndx,
          dz: ndz,
          size,
          intensity,
          phase,
          isPortal: Boolean(isPortal),
        });
      }
    };

    const colVoxels = partitionColumnVoxels(world, tile);
    if (colVoxels && colVoxels.length > 0) {
      for (const v of colVoxels) {
        const mod = v.module || v.kind || 'wall';
        const isTopPlayable = v.y === elevation;
        const vTop = isTopPlayable ? floor : BASE_FOUNDATION + v.y * TIER_HEIGHT;
        const vBase = v.y === 0 ? 0 : BASE_FOUNDATION + (v.y - 1) * TIER_HEIGHT;

        if (mod === 'wall') {
          const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
          const bodyH = Math.max(0.12, bodyTop - vBase);
          if (bodyH < 0.42) continue;
          const winH = Math.min(0.46, bodyH * 0.58);
          const winMidY = vBase + (bodyH - winH) * 0.48 + winH * 0.5;
          for (let d = 0; d < 4; d++) {
            if (!(v.cap6 & (1 << d))) continue;
            const spec = wallWindowSpec(seed, v.x, v.y, v.z, d);
            if (!spec.isLit) continue;
            pushLocal(
              d,
              0,
              winMidY,
              wall + 0.036,
              1,
              spec.type === 'twin' ? 0.50 : spec.type === 'coffered' ? 0.46 : 0.44,
              0.86,
              spec.phase,
              false,
            );
          }
        }

      }
    } else {
      const neighbors = CARDINAL_DIRS.map((d) => neighbor(world, tile, d));
      const stair = kind === 'stair';
      const tallerDirs = [];
      let mountsLowerBalcony = false;
      for (let d = 0; d < 4; d++) {
        const nb = neighbors[d];
        if (!nb) continue;
        if (nb.elevation > elevation) tallerDirs.push(d);
        if (nb.elevation < elevation && nb.elevation >= 2 && nb.blockType !== 'stair') {
          mountsLowerBalcony = true;
        }
      }
      const hasLowerEdge = neighbors.some((n) => !n || n.elevation < elevation);
      const cantilevered = elevation >= 2 && !stair && tallerDirs.length > 0 && hasLowerEdge;
      const vaultedTower = elevation >= 2 && !stair && !cantilevered && !mountsLowerBalcony && hasLowerEdge;
      if (!cantilevered && !vaultedTower) {
        for (let d = 0; d < 4; d++) {
          const n = neighbors[d];
          if (n && n.elevation >= elevation) continue;
          if (tile.waterConnections?.[d] || n?.blockType === 'stair') continue;
          const bottom = n ? BASE_FOUNDATION + n.elevation * TIER_HEIGHT : 0;
          if (hasArcade(world, tile, d, floor - bottom)) {
            const stories = Math.ceil((floor - bottom) / (2 * TIER_HEIGHT));
            const pitch = (floor - bottom) / stories;
            for (let level = 0; level < stories; level++) {
              const spec = wallWindowSpec(seed, x, (n?.elevation ?? 0) + level, z, d);
              if (!spec.isLit) continue;
              const base = bottom + level * pitch;
              const { pane, spring } = arcadeLayout(base + .08, base + pitch - .17, bayWidth, springRatio);
              if (pane) pushLocal(d, pane.x, (pane.y + spring) / 2, wall + .029, 1, .40, .78, spec.phase, false);
            }
            continue;
          }
          const wallH = floor - bottom - 0.14;
          if (wallH < 0.42) continue;
          const stories = Math.max(1, Math.round(wallH / TIER_HEIGHT));
          const storyH = wallH / stories;
          if (storyH < 0.40) continue;
          const baseTier = n ? n.elevation : 0;
          for (let s = 0; s < stories; s++) {
            const spec = wallWindowSpec(seed, x, baseTier + s, z, d);
            if (!spec.isLit) continue;
            const sBase = bottom + s * storyH;
            const winH = Math.min(0.44, storyH * 0.58);
            const winMidY = sBase + (storyH - winH) * 0.48 + winH * 0.5;
            pushLocal(
              d,
              0,
              winMidY,
              wall + 0.036,
              1,
              spec.type === 'twin' ? 0.50 : spec.type === 'coffered' ? 0.46 : 0.44,
              0.85,
              spec.phase,
              false,
            );
          }
        }
      }
    }

    if (kind === 'shrine') {
      const detail = new DeterministicRng('shrine:' + world.seed + ':' + tile.index);
      const h = detail.range(0.98, 1.28);
      const frontWet = Boolean(tile.waterConnections?.[tile.facing]);
      const doorY = top + (frontWet ? 0.235 : 0.125);
      const doorH = frontWet ? Math.max(0.28, h * 0.72 - 0.10) : h * 0.72;
      const phase = ((wallFaceHash(seed, x, elevation, z, 11) >>> 8) % 1000) / 1000;
      pushLocal(tile.facing, 0, doorY + doorH * 0.48, 0.29, 1, 0.72, 1.22, phase, true);
    }

  }

  return windows;
}

// One colored triangle buffer per parcel. Local +Z points out of the selected edge.
export function terraceMesh(world, tile, palette, occupied, material, options = {}) {
  const brick = BRICK_FORMS.includes((world.world ?? world).castleForm);
  if (brick) palette = {
    ...palette, stoneMain: 0xe59a6a, stoneCourse: 0xc37950, stoneCap: 0xf6e2c6,
    trimFrieze: 0xe6b28a, pillarStone: 0xffefd7, recess: 0x533023, archStyle: 'eco_organic',
  };
  const skipWater = Boolean(options?.skipWater);
  const { x, z, elevation, blockType: kind } = tile;
  const rng = new DeterministicRng(world.seed + ':' + tile.index);
  // Share the architectural order across a court. Parcel detail has an
  // independent stream so editing a neighboring wall cannot change the roof.
  const { order, flutes, taper, bayWidth, springRatio } = courtOrder(world.seed);
  const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);

  const position = [], color = [], surface = [], flow = [];
  let finish = 0;
  let wetStone = 0;
  const top = BASE_FOUNDATION + elevation * TIER_HEIGHT;
  const stone = new THREE.Color(palette.stoneMain);
  const course = new THREE.Color(palette.stoneCourse);
  const trim = new THREE.Color(palette.trimFrieze);
  const cap = new THREE.Color(palette.stoneCap);
  const ivory = new THREE.Color(palette.pillarStone);
  const water = new THREE.Color(tile.waterFlow ? palette.water : palette.stoneCourse);
  const bronzeCol = palette.bronze ? new THREE.Color(palette.bronze) : null;
  const glazeCol = palette.glaze ? new THREE.Color(palette.glaze) : null;
  const mossColor = new THREE.Color(palette.mossColor ?? palette.palmLeaf ?? 0x4d9242);
  const mossTip = new THREE.Color(palette.mossTip ?? 0x86bf56);
  const mossDensity = typeof palette.mossDensity === 'number' ? Math.max(0, Math.min(1.2, palette.mossDensity)) : 0.45;
  const archStyle = palette.archStyle || world?.locationId || 'solar_lithic';
  const pool = kind === 'canal';
  const channel = kind === 'aqueduct' || kind === 'sluice';
  const { portTargets, portFlows, centerFlow } = computeTileFlows(world, tile);
  function waterPlane(width, start, end, y, source = null, outerWidth = width, opts = null) {
    if (!tile.waterFlow || skipWater) return;
    const drop = source ? waterHeight(source)-y : 0;
    const run = drop > .001 ? fallRun(drop) : 0;
    const spread = (source?.blockType === 'shrine' ? springRadius : channelRadius)*.91;
    const inFlow = opts?.innerFlow || centerFlow;
    const outFlow = opts?.outerFlow || centerFlow;
    const inSide = opts?.innerSideEdge ?? 0;
    const outSide = opts?.outerSideEdge ?? 0;
    const endEdge = opts?.endEdge ?? 0;
    const point = (u, v, atEnd, sideSign) => {
      const fl = atEnd ? outFlow : inFlow;
      if (run) return [u, y, v, half - v - run, u / spread, fl[0], fl[1]];
      return [u, y, v, 1 + (atEnd ? endEdge : 0), sideSign * (atEnd ? outSide : inSide), fl[0], fl[1]];
    };
    finish = 1;
    quad(
      point(-width, start, false, -1),
      point(-outerWidth, end, true, -1),
      point(outerWidth, end, true, 1),
      point(width, start, false, 1),
      water,
    );
    finish = 0;
  }
  const shade = (c, f) => c.clone().multiplyScalar(f);
  const recessCol = palette.recess ? new THREE.Color(palette.recess) : shade(course, 0.56);
  const neighbors = CARDINAL_DIRS.map(d => neighbor(world,tile,d));
  const landings = neighbors.map((n,i) => hasBridge(world,n) && !n.waterConnections[(i+2)%4]);
  let dir = 2;
  function vertex([u, y, v, progress, across = 0, fx = 0, fz = 0], c) {
    const { dx, dz } = CARDINAL_DIRS[dir];
    position.push(u * dz + v * dx, y, v * dz - u * dx);
    color.push(c.r, c.g, c.b);
    const surfY = finish === 3
      ? (progress !== undefined ? progress : Math.max(0, y - top - 0.05))
      : (progress !== undefined ? progress : (finish === 0 ? wetStone : 0));
    surface.push(finish, surfY, brick && finish === 0 && c === stone ? 2 : across);
    flow.push(fx, fz);
  }
  function tri(a, b, c, tint) {
    vertex(a, tint); vertex(b, tint); vertex(c, tint);
  }
  function quad(a, b, c, d, tint) {
    tri(a, b, c, tint); tri(c, d, a, tint);
  }
  const glowAmber = new THREE.Color(0xffd978);
  const glowPortal = new THREE.Color(0xffe08a);
  const glowHoney = new THREE.Color(0xffc75c);
  // Warm emissive window / lantern / portal geometry using finish = 5 with surface.y = 1.0, surface.z = phase.
  // Unlit bays (`phase === null`) render as warm carved shaded stone recesses instead of harsh black voids.
  function glowTri(a, b, c, phase = 0.5, tint = glowAmber) {
    const prev = finish;
    if (phase === null) {
      finish = 0;
      tri(a, b, c, recessCol);
      finish = prev;
      return;
    }
    finish = 5;
    vertex([...a, 1, phase, -1, -1], tint);
    vertex([...b, 1, phase, 1, -1], tint);
    vertex([...c, 1, phase, 0, 1], tint);
    finish = prev;
  }
  function glowQuad(a, b, c, d, phase = 0.5, tint = glowAmber) {
    if (phase === null) return quad(a, b, c, d, recessCol);
    const prev = finish;
    finish = 5;
    const pane = (v, s, t) => vertex([...v, 1, phase, s, t], tint);
    pane(a,-1,-1); pane(b,1,-1); pane(c,1,1);
    pane(c,1,1); pane(d,-1,1); pane(a,-1,-1);
    finish = prev;
  }
  const maxMossReach = half - 0.005;
  const clampMossPt = (pt) => [
    Math.max(-maxMossReach, Math.min(maxMossReach, pt[0])),
    pt[1],
    Math.max(-maxMossReach, Math.min(maxMossReach, pt[2])),
  ];
  function mossTri(a, b, c, tint) {
    const prev = finish;
    finish = 3;
    const pa = clampMossPt(a);
    const pb = clampMossPt(b);
    const pc = clampMossPt(c);
    vertex([pa[0], pa[1], pa[2], 0, 1], tint);
    vertex([pb[0], pb[1], pb[2], 0, 1], tint);
    vertex([pc[0], pc[1], pc[2], 0, 1], tint);
    finish = prev;
  }
  function mossQuad(a, b, c, d, tint) {
    mossTri(a, b, c, tint);
    mossTri(c, d, a, tint);
  }
  function glowBox(u, y, v, w, h, d, phase = 0.5, tint = glowAmber, closeBottom = true) {
    const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
    const ring = (lvl) => corners.map(([i, j]) => [u + (i * w) / 2, lvl, v + (j * d) / 2]);
    const low = ring(y);
    const high = ring(y + h);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      glowQuad(low[i], low[j], high[j], high[i], phase, tint);
    }
    if (closeBottom) glowQuad(low[3], low[2], low[1], low[0], phase, tint);
    glowQuad(high[0], high[1], high[2], high[3], phase, tint);
  }
  // Loft successive rings. Square profiles have cut corners, round ones use
  // alternating radii for fluting. Each pair of rings can have a different finish.
  function loft(cx, cz, rings, sides = 0) {
    let prev;
    for (const [y, w, d, tint, bevel = 0.018] of rings) {
      const k = Math.min(bevel, w * 0.45, d * 0.45);
      const points = sides ? Array.from({ length: sides }, (_, i) => {
        const a = i / sides * tau;
        const r = w * (i % 2 ? d : 1);
        return [r * Math.sin(a), r * Math.cos(a)];
      }) : [[w-k,d], [w,d-k], [w,k-d], [w-k,-d], [k-w,-d], [-w,k-d], [-w,d-k], [k-w,d]];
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
    for (let i = 1; i < prev.length - 1; i++) tri(prev[0], prev[i], prev[i+1], last[3]);
  }
  function slab(u, y, v, w, h, d, tint, bevel = 0.012, closeBottom = false) {
    // Tiny bevels are subpixel. Keep the top and four visible sides only.
    if (bevel <= .005) {
      const corners = [[-1,-1],[-1,1],[1,1],[1,-1]];
      const ring = level => corners.map(([i,j]) => [u+i*w/2,level,v+j*d/2]);
      const low = ring(y), high = ring(y+h+bevel);
      for (let i=0;i<4;i++) {
        const j=(i+1)%4;
        quad(low[i],low[j],high[j],high[i],tint);
      }
      if (closeBottom) quad(...low.reverse(), shade(tint, 0.68));
      quad(...high,shade(tint,1.08));
      return;
    }
    loft(u, v, [[y, w/2, d/2, tint, bevel], [y+h, w/2, d/2, tint, bevel],
      [y+h+bevel, w/2-bevel, d/2-bevel, shade(tint, 1.08), bevel]]);
  }
  // Continuous facade band (cornice/plinth/stringcourse) that bridges seamlessly
  // across connected same-height neighbors and miters cleanly at outside corners.
  function edgeBand(y, z, h, depth, tint, bevel = 0.012, extNext = false, extPrev = false, miterNext = false, miterPrev = false) {
    const uMin = extNext ? -half : -(miterNext ? (z - depth * 0.5) : wall);
    const uMax = extPrev ? half : (miterPrev ? (z + depth * 0.5) : wall);
    const len = uMax - uMin;
    if (len <= 0.004) return;
    slab((uMin + uMax) * 0.5, y, z, len, h, depth, tint, bevel);
  }
  function column(u, v, y, h, radius) {
    if (archStyle === 'eco_organic') {
      // Botanical weathered-limestone plinth + warm cedar-timber post + diagonal timber knee-caps + living moss wrap
      const w = radius * 1.95;
      slab(u, y, v, w * 1.48, 0.14 * h, w * 1.48, course, 0.005);
      slab(u, y + 0.14 * h, v, w * 1.24, 0.05 * h, w * 1.24, cap, 0.004);
      finish = 4;
      slab(u, y + 0.18 * h, v, w * 0.92, 0.72 * h, w * 0.92, parts.wood, 0.004);
      slab(u, y + 0.86 * h, v, w * 1.38, 0.08 * h, w * 1.38, parts.wood, 0.004);
      finish = 5;
      slab(u, y + 0.18 * h, v, w * 1.06, 0.04 * h, w * 1.06, parts.bronze, 0.002);
      finish = 0;
      slab(u, y + 0.94 * h, v, w * 1.48, 0.058 * h, w * 1.48, cap, 0.004);
      // Climbing emerald moss tuft clinging to mid-shaft (strictly clamped within parcel)
      parts.mossPillow(u, y + 0.44 * h, v, w * 1.18, 0.14 * h, w * 1.18, rng);
      return;
    }
    if (archStyle === 'obsidian_luxe') {
      // Monumental chamfered octagonal black-basalt shaft with double plinth & triple solid-gold imperial bands
      slab(u, y, v, 3.25 * radius, 0.075 * h, 3.25 * radius, course, 0.005);
      slab(u, y + 0.075 * h, v, 2.75 * radius, 0.055 * h, 2.75 * radius, cap, 0.004);
      loft(u, v, [
        [y + 0.125 * h, 1.18 * radius, 1, stone],
        [y + 0.80 * h, 1.02 * radius, 1, stone],
        [y + 0.88 * h, 1.38 * radius, 1, cap],
        [y + 0.94 * h, 1.44 * radius, 1, cap],
      ], 8);
      finish = 5;
      for (const fy of [0.16, 0.48, 0.79]) {
        loft(u, v, [
          [y + fy * h, 1.24 * radius, 1, parts.bronze],
          [y + (fy + 0.045) * h, 1.24 * radius, 1, parts.bronze],
        ], 8);
      }
      finish = 0;
      slab(u, y + 0.94 * h, v, 3.15 * radius, 0.058 * h, 3.15 * radius, cap, 0.005);
      return;
    }
    // solar_lithic (clean classical Doric alabaster) & golden_citadel (slender fluted sunset shaft)
    slab(u, y, v, 3.05 * radius, 0.055 * h, 3.05 * radius, course, 0.005);
    const profile = archStyle === 'solar_lithic'
      ? [
        [0.05, 1.22], [0.10, 1.04], [0.15, 0.98], [0.78, taper * 0.94],
        [0.84, 0.92], [0.90, 1.26], [0.94, 1.38],
      ]
      : [
        [0.05, 1.34], [0.09, 1.18], [0.14, 1.02], [0.74, taper],
        [0.80, 0.90], [0.86, 1.18], [0.91, 1.44], [0.94, 1.44],
      ];
    loft(u, v, profile.map(([f, r], i) => [y + f * h, r * radius, i === 2 || i === 3 ? 0.92 : 1,
      i === 5 ? cap : ivory]), archStyle === 'solar_lithic' ? 16 : flutes * 2);
    // Clean lapis necking ring on Solar Lithic; double bronze astragals on Golden Citadel
    if (archStyle === 'solar_lithic') {
      finish = 6;
      loft(u, v, [
        [y + 0.81 * h, 1.04 * radius, 1, parts.glaze],
        [y + 0.85 * h, 1.08 * radius, 1, parts.glaze],
      ], 12);
      finish = 5;
      loft(u, v, [
        [y + 0.11 * h, 1.10 * radius, 1, parts.bronze],
        [y + 0.135 * h, 1.12 * radius, 1, parts.bronze],
      ], 12);
      finish = 0;
    } else {
      finish = 5;
      loft(u, v, [
        [y + 0.105 * h, 1.16 * radius, 1, parts.bronze],
        [y + 0.135 * h, 1.20 * radius, 1, parts.bronze],
      ], 10);
      loft(u, v, [
        [y + 0.79 * h, (taper * 0.98 + 0.06) * radius, 1, parts.bronze],
        [y + 0.835 * h, 1.14 * radius, 1, parts.bronze],
      ], 10);
      finish = 0;
    }
    // Alternating glazed petals wrap the flared capitals of the sanctuary.
    if (kind === 'shrine') {
      finish = 6;
      for (let i=0; i<10; i++) {
        const petal = (angle, height, r) => [
          u + Math.sin(angle)*r*radius, y + height*h, v + Math.cos(angle)*r*radius,
        ];
        const a = i*tau/10;
        tri(petal(a-.29,.923,1.48),petal(a+.29,.923,1.48),petal(a,.831,1.18),
          shade(parts.glaze,i%2 ? 1.25 : .89));
      }
      finish = 0;
    }
    slab(u, y + 0.94 * h, v, 3.0 * radius, 0.058 * h, 3.0 * radius, cap, 0.005);
  }
  function palm(u, v, h) {
    const leanX = rng.range(-0.075, 0.075);
    const leanZ = rng.range(-0.075, 0.075);
    const trunk = new THREE.Color(palette.palmTrunk);
    const leaf = new THREE.Color(palette.palmLeaf);
    const deepGreen = leaf.clone().multiplyScalar(0.68);
    const sunlitTip = leaf.clone().lerp(new THREE.Color(0xc9c856), 0.46);
    const barkDark = shade(trunk, 0.74);
    const clampBound = (val) => Math.max(-(half - 0.015), Math.min(half - 0.015, val));

    // Gently curved segmented ringed Babylonian date palm trunk (8 tapered bark rings)
    const trunkSegs = 8;
    const baseY = top + 0.038;
    for (let i = 0; i < trunkSegs; i++) {
      const f0 = i / trunkSegs;
      const f1 = (i + 1) / trunkSegs;
      const y0 = baseY + f0 * (h - 0.04);
      const y1 = baseY + f1 * (h - 0.04);
      const cx0 = u + leanX * f0 * f0;
      const cz0 = v + leanZ * f0 * f0;
      const cx1 = u + leanX * f1 * f1;
      const cz1 = v + leanZ * f1 * f1;
      const r0 = (0.060 - f0 * 0.022) * (i === 0 ? 1.12 : 1.0);
      const r1 = (0.060 - f1 * 0.022);
      const segTint = i % 2 ? shade(trunk, 0.92 + rng.next() * 0.14) : shade(trunk, 0.80 + rng.next() * 0.14);
      loft(cx0, cz0, [
        [y0, r0, 1, barkDark],
        [y0 + (y1 - y0) * 0.76, r1 * 1.09, 1, segTint],
        [y1 + 0.004, r1 * 0.96, 1, barkDark],
      ], 8);
      // Connect smoothly with slight mid-ring overlap when leaning
      if (i === trunkSegs - 1) {
        // Sculpted leafy crownshaft / fibrous palm heart
        loft(cx1, cz1, [
          [y1 - 0.01, r1 * 1.04, 1, barkDark],
          [y1 + 0.028, r1 * 1.38, 1, deepGreen],
          [y1 + 0.068, r1 * 0.72, 1, leaf],
        ], 8);
        // Subtle tucked golden-amber Babylonian date clusters beneath the crown
        const dateCol = new THREE.Color(0xd29438);
        for (let d = 0; d < 3; d++) {
          const da = d * (tau / 3) + rng.range(0, 0.5);
          const dx = cx1 + Math.sin(da) * (r1 * 1.25);
          const dz = cz1 + Math.cos(da) * (r1 * 1.25);
          loft(dx, dz, [
            [y1 - 0.055, 0.014, 1, shade(dateCol, 0.82)],
            [y1 - 0.022, 0.028, 1, dateCol],
            [y1 + 0.008, 0.012, 1, shade(dateCol, 0.9)],
          ], 6);
        }
      }
    }

    const tipX = u + leanX;
    const tipZ = v + leanZ;
    const crownY = top + h + 0.02;

    // 12 gracefully arching, V-folded multi-segment palm fronds in two natural whorls
    const totalFronds = 12;
    for (let i = 0; i < totalFronds; i++) {
      const isUpper = i < 5;
      const a = i * 2.39996 + rng.range(-0.14, 0.14);
      const dirX = Math.sin(a);
      const dirZ = Math.cos(a);
      let reach = h * (isUpper ? rng.range(0.35, 0.46) : rng.range(0.46, 0.60));
      if (dirX > 0.001) reach = Math.min(reach, (half - 0.048 - tipX) / (dirX + 0.16));
      if (dirX < -0.001) reach = Math.min(reach, (half - 0.048 + tipX) / (-dirX + 0.16));
      if (dirZ > 0.001) reach = Math.min(reach, (half - 0.048 - tipZ) / (dirZ + 0.16));
      if (dirZ < -0.001) reach = Math.min(reach, (half - 0.048 + tipZ) / (-dirZ + 0.16));
      reach = Math.max(0.14, reach);

      const lift = isUpper ? rng.range(0.64, 0.80) : rng.range(0.32, 0.48);
      const droop = isUpper ? 0.62 : 0.72;
      const maxW = reach * (isUpper ? 0.155 : 0.175);
      const frondY0 = crownY + (isUpper ? 0.022 : -0.006);
      const baseGreen = leaf.clone().lerp(sunlitTip, rng.range(0, isUpper ? 0.25 : 0.12));

      const frondPt = (t, side) => {
        const envelope = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.03)), 0.72) * (1 - 0.16 * t);
        const w = side * maxW * envelope;
        const along = t * reach;
        const archY = reach * (lift * t + 0.24 * Math.sin(t * Math.PI) - droop * t * t);
        const vFold = Math.abs(w) * 0.56;
        return [
          clampBound(tipX + dirX * along + dirZ * w),
          frondY0 + archY - vFold,
          clampBound(tipZ + dirZ * along - dirX * w),
        ];
      };

      const segments = 7;
      for (let j = 0; j < segments; j++) {
        const t0 = j / segments;
        const t1 = (j + 1) / segments;
        const segGreen = deepGreen.clone().lerp(baseGreen, Math.min(1, t0 * 1.45))
          .lerp(sunlitTip, Math.max(0, (t0 - 0.35) * 1.15));
        for (const s of [-1, 1]) {
          const lit = shade(segGreen, s < 0 ? 0.78 : 1.04);
          if (j === segments - 1) {
            tri(frondPt(t0, 0), frondPt(t0, s), frondPt(1, 0), shade(sunlitTip, s < 0 ? 0.86 : 1.04));
          } else {
            // Split leaflets sweep forward off a continuous central rib.
            const sweep = .065 + .015*Math.sin(i*3+j*5+s);
            const blade = s*(j%2 ? 1.08 : .96);
            quad(frondPt(t0, 0), frondPt(t0+sweep, blade),
              frondPt(t1+sweep-.035, blade), frondPt(t1, 0), shade(lit,j%2 ? 1.07 : .96));
          }
        }
      }
    }

    // Lush basal fern rosette tucked cleanly around the trunk base inside the planter
    const fernCount = 6;
    for (let f = 0; f < fernCount; f++) {
      const fa = f * (tau / fernCount) + rng.range(-0.25, 0.25);
      const fx = Math.sin(fa);
      const fz = Math.cos(fa);
      let fReach = rng.range(0.13, 0.19);
      const maxInner = 0.44;
      if (fx > 0.001) fReach = Math.min(fReach, (maxInner - u) / fx);
      if (fx < -0.001) fReach = Math.min(fReach, (maxInner + u) / -fx);
      if (fz > 0.001) fReach = Math.min(fReach, (maxInner - v) / fz);
      if (fz < -0.001) fReach = Math.min(fReach, (maxInner + v) / -fz);
      if (fReach < 0.07) continue;
      const fCol = deepGreen.clone().lerp(leaf, rng.range(0.25, 0.75));
      const fernPt = (t, s) => {
        const w = s * fReach * 0.24 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04));
        return [
          clampBound(u + fx * (0.04 + t * fReach) + fz * w),
          top + 0.048 + fReach * (0.58 * t - 0.48 * t * t) - Math.abs(w) * 0.35,
          clampBound(v + fz * (0.04 + t * fReach) - fx * w),
        ];
      };
      for (let j = 0; j < 3; j++) {
        const t0 = j / 3, t1 = (j + 1) / 3;
        for (const s of [-1, 1]) {
          const c = shade(fCol, s < 0 ? 0.76 : 1.02);
          if (j === 2) tri(fernPt(t0, 0), fernPt(t0, s), fernPt(1, 0), shade(c, 1.08));
          else quad(fernPt(t0, 0), fernPt(t0, s), fernPt(t1, s), fernPt(t1, 0), c);
        }
      }
    }
  }

  const parts = architecturalParts(world.seed, {
    quad, tri, slab, glowTri, glowQuad, glowBox, mossTri, mossQuad,
    finish: value => { finish = value; },
    ivory, trim, stone, course, cap,
    leaf: new THREE.Color(palette.palmLeaf),
    bronze: bronzeCol,
    glaze: glazeCol,
    recess: recessCol,
    mossColor,
    mossTip,
    archStyle,
  });

  // Sculpted floating bedrock under-keel adapted per location `archStyle`:
  // - `golden_citadel`: deep dramatic inverted-pyramid cloud-castle spire with gold tip
  // - `obsidian_luxe`: sharp faceted obsidian crystal-ziggurat keel ringed with solid antique gold
  // - `eco_organic`: terraced mossy bedrock strata with hanging emerald moss drapes
  // - `solar_lithic`: clean monumental stepped travertine plinth tapering into clouds
  function buildFloatingUnderKeel(connMask) {
    const prevDir = dir;
    dir = 2;
    const connCount = ((connMask & 1) ? 1 : 0) + ((connMask & 2) ? 1 : 0)
      + ((connMask & 4) ? 1 : 0) + ((connMask & 8) ? 1 : 0);
    const centerCoord = (world.size - 1) * 0.5;
    const maxDist = Math.max(1, centerCoord * 1.414);
    const distNorm = Math.min(1, Math.hypot(x - centerCoord, z - centerCoord) / maxDist);
    const hSeed = wallFaceHash(world.seed || 0, x, 99, z, 0);
    const jitter = (hSeed % 1000) / 1000;
    const towerBonus = (kind === 'shrine' || elevation >= 3) ? 0.16 : (elevation >= 2 ? 0.08 : 0);
    const coreWeight = Math.min(1, (connCount / 4) * 0.50 + (1 - distNorm) * 0.28 + Math.min(1, elevation / 5) * 0.22 + towerBonus);

    const depthScale = archStyle === 'golden_citadel' ? 1.18 : archStyle === 'solar_lithic' ? 0.86 : 1.0;
    const keelDepth = Math.min(1.68, (0.62 + coreWeight * 0.74 + jitter * 0.12) * depthScale);

    // Upper dressed collar bridging seamlessly with adjoining foundation tiles
    const c0H = 0.095;
    const eN0 = (connMask & 1) ? half : wall + 0.022;
    const eE0 = (connMask & 2) ? half : wall + 0.022;
    const eS0 = (connMask & 4) ? half : wall + 0.022;
    const eW0 = (connMask & 8) ? half : wall + 0.022;
    slab((eE0 - eW0) * 0.5, -c0H, (eS0 - eN0) * 0.5, eE0 + eW0, c0H, eS0 + eN0, shade(course, 0.90), 0.004, true);

    if (archStyle === 'obsidian_luxe') {
      // Sharp faceted basalt ziggurat keel ringed with two gleaming gold collars
      const rOuter = wall + 0.01;
      const rMid = wall * 0.76;
      const rLow = wall * 0.44;
      const y1 = -(c0H + 0.14);
      const y2 = -(c0H + 0.36);
      finish = 5;
      slab(0, -c0H - 0.024, 0, rOuter * 1.98, 0.024, rOuter * 1.98, parts.bronze, 0.002, true);
      finish = 0;
      slab(0, y1, 0, rOuter * 1.82, 0.12, rOuter * 1.82, stone, 0.004, true);
      finish = 5;
      slab(0, y1 - 0.024, 0, rMid * 2.02, 0.024, rMid * 2.02, parts.bronze, 0.002, true);
      finish = 0;
      slab(0, y2, 0, rMid * 1.90, 0.19, rMid * 1.90, course, 0.004, true);
      const ringLow = [[-rLow, -rLow], [rLow, -rLow], [rLow, rLow], [-rLow, rLow]].map(([u, v]) => [u, y2, v]);
      const tip = [0, -keelDepth, 0];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        tri(ringLow[i], ringLow[j], tip, shade(course, i % 2 ? 0.85 : 0.74));
      }
      dir = prevDir;
      return;
    }

    if (archStyle === 'eco_organic') {
      // Natural tiered mossy limestone rock strata tapering down with trailing emerald root drapes
      const strata = 3;
      let yCur = -c0H;
      let rCur = wall;
      for (let s = 0; s < strata; s++) {
        const sh = (keelDepth - c0H) * (s === 0 ? 0.24 : s === 1 ? 0.28 : 0.22);
        rCur *= s === 0 ? 0.88 : 0.76;
        yCur -= sh;
        slab(0, yCur, 0, rCur * 2, sh, rCur * 2, shade(s % 2 ? course : stone, 0.90 - s * 0.08), 0.006, true);
      }
      const rTip = rCur * 0.88;
      const ringLow = [[-rTip, -rTip], [rTip, -rTip], [rTip, rTip], [-rTip, rTip]].map(([u, v]) => [u, yCur, v]);
      const tip = [0, -keelDepth, 0];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        tri(ringLow[i], ringLow[j], tip, shade(course, 0.76));
      }
      dir = prevDir;
      return;
    }

    // solar_lithic & golden_citadel: stepped bevelled shoulder + crisp inverted pyramid faces
    const c1H = archStyle === 'solar_lithic' ? 0.15 : 0.105;
    const rOuter = wall + 0.01;
    const rMid = wall * (archStyle === 'solar_lithic' ? 0.82 : 0.88);
    const ringTop = [[-rOuter, -rOuter], [rOuter, -rOuter], [rOuter, rOuter], [-rOuter, rOuter]].map(([u, v]) => [u, -c0H, v]);
    const ringMid = [[-rMid, -rMid], [rMid, -rMid], [rMid, rMid], [-rMid, rMid]].map(([u, v]) => [u, -(c0H + c1H), v]);
    const tip = [0, -keelDepth, 0];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(ringTop[i], ringTop[j], ringMid[j], ringMid[i], shade(stone, 0.86));
      tri(ringMid[i], ringMid[j], tip, shade(course, i % 2 ? 0.88 : 0.82));
    }
    if (archStyle === 'golden_citadel') {
      // Subtle burnished gold keystone crystal cap on the tip of the cloud-castle spire
      finish = 5;
      slab(0, -keelDepth - 0.03, 0, 0.075, 0.06, 0.075, parts.bronze, 0.002, true);
      finish = 0;
    }
    dir = prevDir;
  }

  function emitEdgeVines(faceDir, topY, dropAvail, strength = 1.0) {
    if (dropAvail < 0.18) return;
    const prevDir = dir;
    dir = faceDir;
    const vineRng = new DeterministicRng(
      'vines:' + (world.seed || 0) + ':' + tile.index + ':' + faceDir + ':' + Math.round(topY * 100),
    );
    const maxDrop = Math.min(0.86, Math.max(0.24, dropAvail * (0.42 + 0.34 * strength)));
    const offset = vineRng.next() < 0.5 ? -0.36 : 0.36;
    parts.hangingVines(offset - 0.15, offset + 0.15, topY, 0.62, maxDrop, vineRng);
    dir = prevDir;
  }

  // Sculpted 3D velvety emerald moss pillows & overhanging fern clusters driven by `palette.mossDensity`.
  // Strictly stays inside `±(half - 0.005)`, outside grove `±0.485` collider opening, and clear of
  // seam/platform test raycast coordinates.
  function emitEdgeMoss(faceDir, topY, dropAvail, { allowTopCushion = false, isWetAdj = false } = {}) {
    if (mossDensity <= 0.02 || dropAvail < 0.10) return;
    const h = wallFaceHash(world.seed || 0, x, Math.round(topY * 20) + 73, z, faceDir);
    const wetBoost = isWetAdj ? 0.24 : 0;
    const threshold = Math.min(10, Math.round((mossDensity * 8.2 + wetBoost * 10)));
    if ((h % 10) >= threshold) return;

    const prevDir = dir;
    dir = faceDir;
    const mRng = new DeterministicRng(
      'moss:' + (world.seed || 0) + ':' + tile.index + ':' + faceDir + ':' + Math.round(topY * 100),
    );
    const lush = Math.min(1.0, mossDensity * (isWetAdj ? 1.15 : 0.92));
    // Cornice drape sits strictly below `topY - 0.012` along outer facade stone shoulder
    const spanHalf = lush > 0.72 ? 0.48 : 0.34;
    const centerU = lush > 0.72 ? 0 : mRng.range(-0.18, 0.18);
    parts.mossCorniceDrape(
      Math.max(-0.52, centerU - spanHalf),
      Math.min(0.52, centerU + spanHalf),
      topY - 0.014,
      wall + 0.032,
      Math.min(0.32, dropAvail * 0.55),
      lush,
      mRng,
    );

    // Velvety top-of-curb cushions strictly in the center span `u ∈ [-0.34, 0.34]` (away from ±0.555..0.65 corners)
    // and strictly outside `±0.485` inner grove aperture (`v >= 0.54`).
    if (allowTopCushion && (lush >= 0.65 || (h % 3) === 0)) {
      const cushionCount = lush >= 0.85 ? 2 : 1;
      for (let i = 0; i < cushionCount; i++) {
        const cu = cushionCount === 2 ? (i === 0 ? -0.18 : 0.18) + mRng.range(-0.05, 0.05) : mRng.range(-0.18, 0.18);
        const cw = mRng.range(0.18, 0.28) * (0.78 + 0.35 * lush);
        const ch = mRng.range(0.038, 0.068) * (0.72 + 0.42 * lush);
        const cd = mRng.range(0.072, 0.105);
        parts.mossPillow(cu, topY + 0.088, half - curb * 0.50, cw, ch, cd, mRng);
      }
      if (lush >= 0.78 || (isWetAdj && (h % 2) === 0)) {
        const fu = mRng.range(-0.24, 0.24);
        parts.mossFernTuft(fu, topY + 0.095, half - curb * 0.52, 0.078 + 0.032 * lush, mRng);
      }
    }
    dir = prevDir;
  }
  const hasWetOrGroveNeighbor = neighbors.some((n) => n && (
    n.waterFlow > 0
    || n.blockType === 'grove'
    || n.blockType === 'canal'
    || n.blockType === 'aqueduct'
    || n.blockType === 'sluice'
    || n.blockType === 'shrine'
  ));
  const spans = new DeterministicRng('frame:' + world.seed + ':' + tile.index);
  const links = neighbors.map(n => n?.elevation === elevation && n.blockType === kind);
  // Divide each exposed elevation into bays. Stone voussoirs follow a
  // half ellipse, with the inset and both jambs sized to the remaining wall.

  function arcade(bottom, ceiling, litSpec = null) {
    const { bays, pitch, radius, rise, rim, spring, pane } = arcadeLayout(bottom, ceiling, bayWidth, springRatio);
    const shadow = shade(course,.34);
    const blocks = 2*Math.ceil(radius*9)+1;
    const litBay = Math.floor(bays / 2);
    for (let b=0;b<bays;b++) {
      const center = (b+.5)*pitch-wall;
      slab(center,bottom,wall+.018,2*radius,spring-bottom,.013,shadow,.002);
      if (litSpec?.isWindow && b === litBay && pane) {
        // Warm glowing arched lantern window recessed cleanly inside the central arcade bay
        const wCol = new THREE.Color(litSpec.warmHex);
        const pw = radius * 1.44;
        const wy0 = pane.y;
        const zGlow = wall + 0.029;
        glowQuad(
          [center - pw * 0.5, wy0, zGlow],
          [center + pw * 0.5, wy0, zGlow],
          [center + pw * 0.5, spring, zGlow],
          [center - pw * 0.5, spring, zGlow],
          litSpec.isLit ? litSpec.phase : null,
          wCol,
        );
        const rx = pw * 0.5;
        const ry = rise * 0.72;
        for (let k = 0; k < 4; k++) {
          const a0 = (k / 4) * Math.PI;
          const a1 = ((k + 1) / 4) * Math.PI;
          glowTri(
            [center, spring, zGlow],
            [center + Math.cos(a0) * rx, spring + Math.sin(a0) * ry, zGlow],
            [center + Math.cos(a1) * rx, spring + Math.sin(a1) * ry, zGlow],
            litSpec.isLit ? litSpec.phase : null,
            wCol,
          );
        }
        // Carved stone sill + crisp bronze mullion crossbars in front of the arched glow
        slab(center, wy0 - 0.026, wall + 0.032, pw + 0.05, 0.026, 0.044, ivory, 0.002);
        finish = 5;
        slab(center, wy0, wall + 0.035, 0.012, (spring + ry) - wy0 - 0.006, 0.008, parts.bronze, 0.001);
        slab(center, spring - 0.005, wall + 0.035, pw, 0.012, 0.008, parts.bronze, 0.001);
        finish = 0;
      }
      for (const sign of [-1,1]) {
        const offset = center+sign*(radius+rim/2);
        slab(offset,bottom,wall+.036,rim,spring-bottom,.075,stone,.005);
        slab(offset,spring-.05,wall+.048,rim*1.38,.05,.101,cap,.005);
      }
      const point = (angle,r,z) => [center+Math.cos(angle)*(radius+r),
        spring+Math.sin(angle)*(rise+r),wall+z];
      for (let k=0;k<blocks;k++) {
        const a = k*Math.PI/blocks, b = (k+1)*Math.PI/blocks;
        const key = k*2+1 === blocks;
        const z = key ? .1 : .071;
        tri([center,spring,wall+.025],point(a,0,.025),point(b,0,.025),shadow);
        quad(point(a,0,.025),point(a,0,z),point(b,0,z),point(b,0,.025),course);
        quad(point(a,0,z),point(a,rim,z),point(b,rim,z),point(b,0,z),
          key ? trim : k%2 ? stone : cap);
        quad(point(a,rim,z),point(a,rim,0),point(b,rim,0),point(b,rim,z),stone);
      }
    }
  }

  const stair = kind === 'stair';
  const floor = top - (pool || channel ? 0.14 : 0);
  // Only exposed faces receive masonry joints, plinths and perimeter moulding.
  // Fill the shared foundation up to the lower neighbor. Only exposed
  // masonry needs the setback for the relief of the arcade.
  const extent = neighbors.map(n => n && n.elevation >= elevation ? half : wall);
  const [north,east,south,west] = extent;
  const rawVoxels = world?.voxels ?? world?.world?.voxels ?? null;
  const colVoxels = partitionColumnVoxels(world, tile);

  // Helper: render one crisp 3D architectural portal along the current `dir` face,
  // reshaped per location `archStyle` (classical semicircle, stepped corbel, timber-braced beam, pointed lancet).
  function renderArchPortal(yBot, yTop, pierW) {
    const h = yTop - yBot;
    if (h < 0.25) return;
    const archSpan = Math.max(0.32, 2 * wall - 2 * pierW);
    const archR = archSpan * 0.5;
    slab(0, yTop - 0.09, wall - pierW * 0.5, 2 * wall, 0.09, pierW * 0.94, cap, 0.003);

    if (archStyle === 'eco_organic') {
      // Broad limestone lintel supported by warm diagonal cedar-timber knee braces + living crown moss
      const braceH = Math.min(0.26, h * 0.36);
      const lintelY = yTop - 0.12;
      finish = 4;
      slab(0, lintelY, wall - pierW * 0.5, archSpan + 0.08, 0.064, pierW * 0.82, parts.wood, 0.003);
      for (const sx of [-1, 1]) {
        parts.beam(
          [sx * archR, lintelY - braceH, wall - pierW * 0.5],
          [sx * (archR - braceH * 0.85), lintelY + 0.02, wall - pierW * 0.5],
          0.056,
          pierW * 0.65,
        );
      }
      finish = 0;
      parts.mossPillow(0, yTop - 0.085, wall + 0.008, archSpan * 0.52, 0.044, 0.068, rng);
      return;
    }

    if (archStyle === 'obsidian_luxe') {
      // Monumental stepped corbelled Neo-Mesopotamian trapezoidal arch with solid-gold ledges & keystone
      const steps = 3;
      const corbelH = Math.min(0.34, h * 0.44);
      const sh = corbelH / steps;
      const baseSpring = yTop - 0.09 - corbelH;
      for (let s = 0; s < steps; s++) {
        const sy = baseSpring + s * sh;
        const proj = ((s + 1) / (steps + 0.5)) * (archR * 0.62);
        const bw = proj + 0.08;
        for (const sx of [-1, 1]) {
          slab(sx * (archR - proj * 0.5 + 0.04), sy, wall - pierW * 0.5, bw, sh + 0.006, pierW * 0.96, s % 2 ? cap : stone, 0.003);
          finish = 5;
          slab(sx * (archR - proj + 0.02), sy + sh - 0.012, wall + 0.016, 0.042, 0.016, 0.036, parts.bronze, 0.002);
          finish = 0;
        }
      }
      finish = 5;
      slab(0, yTop - 0.135, wall + 0.014, 0.16, 0.085, 0.056, parts.bronze, 0.002);
      finish = 0;
      return;
    }

    // solar_lithic (semicircular classical) & golden_citadel (tall pointed lancet cloud-castle arch)
    const pointed = archStyle === 'golden_citadel';
    const archRise = Math.min(archR * (pointed ? 1.12 : 0.88), h * (pointed ? 0.54 : 0.46));
    const springY = yTop - archRise - 0.10;
    const voussoirs = pointed ? 8 : 9;
    for (const sx of [-1, 1]) {
      slab(sx * (archR + 0.05), springY - 0.04, wall - pierW * 0.5, 0.16, 0.065, pierW + 0.045, ivory, 0.002);
      finish = 5;
      slab(sx * (archR + 0.05), springY - 0.056, wall - pierW * 0.5, 0.15, 0.016, pierW + 0.036, parts.bronze, 0.002);
      finish = 0;
    }
    const zOut = wall + 0.015;
    const zIn = wall - pierW;
    const curvePt = (t, rExtra) => {
      if (!pointed) {
        const a = t * Math.PI;
        return [Math.cos(a) * (archR + rExtra), Math.min(yTop - 0.065, springY + Math.sin(a) * (archRise + rExtra))];
      }
      // Pointed gothic/lancet curve meeting cleanly at x = 0, y = springY + archRise
      const side = t <= 0.5 ? 1 : -1;
      const u = side > 0 ? t * 2 : (1 - t) * 2; // 0 at springing -> 1 at pointed apex
      const xP = side * (archR + rExtra) * Math.pow(1 - u, 0.82);
      const yP = Math.min(yTop - 0.055, springY + (archRise + rExtra * 0.9) * Math.sin(u * Math.PI * 0.5));
      return [xP, yP];
    };
    for (let k = 0; k < voussoirs; k++) {
      const t0 = k / voussoirs;
      const t1 = (k + 1) / voussoirs;
      const isKey = pointed ? (k === 3 || k === 4) : k === 4;
      const zFront = isKey ? zOut + 0.018 : zOut;
      const rimOut = isKey ? 0.135 : 0.11;
      const p0i = curvePt(t0, 0);
      const p1i = curvePt(t1, 0);
      const p0o = curvePt(t0, rimOut);
      const p1o = curvePt(t1, rimOut);
      const vCol = isKey ? (archStyle === 'solar_lithic' ? parts.glaze : trim) : k % 2 ? cap : ivory;
      if (isKey && archStyle === 'solar_lithic') finish = 6;
      quad([p0i[0], p0i[1], zFront], [p1i[0], p1i[1], zFront], [p1o[0], p1o[1], zFront], [p0o[0], p0o[1], zFront], vCol);
      finish = 0;
      quad([p1i[0], p1i[1], zIn], [p0i[0], p0i[1], zIn], [p0o[0], p0o[1], zIn], [p1o[0], p1o[1], zIn], shade(course, 0.65));
      quad([p0i[0], p0i[1], zIn], [p1i[0], p1i[1], zIn], [p1i[0], p1i[1], zFront], [p0i[0], p0i[1], zFront], shade(course, 0.45));
      quad([p0o[0], p0o[1], zOut], [p1o[0], p1o[1], zOut], [p1o[0], yTop - 0.08, zOut], [p0o[0], yTop - 0.08, zOut], stone);
      if (isKey) {
        quad([p0i[0], p0i[1], zOut], [p0i[0], p0i[1], zFront], [p0o[0], p0o[1], zFront], [p0o[0], p0o[1], zOut], shade(trim, 0.86));
        quad([p1i[0], p1i[1], zFront], [p1i[0], p1i[1], zOut], [p1o[0], p1o[1], zOut], [p1o[0], p1o[1], zFront], shade(trim, 0.86));
        finish = 5;
        slab(0, Math.min(yTop - 0.055, springY + archRise + 0.08), zFront - 0.008, 0.085, 0.022, 0.036, parts.bronze, 0.002);
        finish = 0;
      }
    }
  }

  // Stay within the same parcel, including the raised rim of the circular aperture.
  function brickBay(base, height, hash) {
    const center = base + (height - .055) * .5;
    const dark = shade(course, .23);
    const radius = Math.min(.31, (height - .16) * .44);
    const back = wall + .006;
    if (hash % 3 === 0 || radius < .16) {
      // A recessed ventilation screen. Each pier sits between the two slab edges.
      slab(0, base + .05, back, .88, height - .14, .008, dark, 0);
      for (let k = -4; k <= 4; k++) {
        slab(k * .10, base + .05, wall + .031, .046, height - .14, .036, stone, .002);
      }
      for (let k = 0; k < 4; k++) {
        slab(0, base + .05 + k * (height - .17) / 3, wall + .054, .90, .032, .012, course, .001);
      }
      return;
    }
    const at = (a, r, depth) => [Math.cos(a) * r, center + Math.sin(a) * r, wall + depth];
    const inner = radius * .87;
    for (let k = 0; k < 32; k++) {
      const a = k * tau / 32, b = (k + 1) * tau / 32;
      tri([0, center, back], at(a, inner, .006), at(b, inner, .006), dark);
      quad(at(a, inner, .006), at(b, inner, .006), at(b, inner, .068), at(a, inner, .068), shade(course, .54));
      quad(at(a, inner, .068), at(b, inner, .068), at(b, radius, .068), at(a, radius, .068), k % 2 ? trim : cap);
      quad(at(a, radius, .068), at(b, radius, .068), at(b, radius, 0), at(a, radius, 0), course);
    }
    for (let j = 0; j < 5; j++) {
      const y = center + inner * (-.68 + j * .21);
      slab(0, y, wall + .048 - j * .007, inner * 1.18, inner * .18, .008, shade(stone, .52 + j * .06), .001);
    }
  }

  let handledByVoxel3D = false;
  let cantilevered = false;
  let vaultedTower = false;

  if (colVoxels && colVoxels.length > 0) {
    // Dedicated 3D WFC module renderer driven by each voxel's converged `module`
    // (`wall`, `balcony`, `buttress`, `arcade`, `bridge`, `loggia`, `stair`)
    // and exact 6-face `conn6` / `cap6` masks.
    handledByVoxel3D = true;

    for (const v of colVoxels) {
      const mod = v.module || v.kind || 'wall';
      const isTopPlayable = v.y === elevation;
      const vTop = isTopPlayable ? floor : BASE_FOUNDATION + v.y * TIER_HEIGHT;
      const vBase = v.y === 0 ? 0 : BASE_FOUNDATION + (v.y - 1) * TIER_HEIGHT;
      const openUp = Boolean(v.cap6 & 16);

      const eN = (v.conn6 & 1) ? half : wall;
      const eE = (v.conn6 & 2) ? half : wall;
      const eS = (v.conn6 & 4) ? half : wall;
      const eW = (v.conn6 & 8) ? half : wall;
      const wX = eE + eW;
      const wZ = eS + eN;
      const cX = (eE - eW) / 2;
      const cZ = (eS - eN) / 2;

      // Only the lowest voxel owns the stone foundation.
      if (v.y === 0) {
        buildFloatingUnderKeel(v.conn6 & 0x0f);
      }

      const floatingDeck = mod === 'bridge' || mod === 'platform';
      const isStairMod = mod === 'stair' || mod === 'stair_inner' || mod === 'stair_outer';
      const isStairKind = (m) => m === 'stair' || m === 'stair_inner' || m === 'stair_outer';
      const stairEntry = (d) => rawVoxels.some((o) => {
        const om = o.module || o.kind;
        if (!isStairKind(om) || o.y !== v.y + 1) return false;
        if (o.x !== v.x + CARDINAL_DIRS[d].dx || o.z !== v.z + CARDINAL_DIRS[d].dz) return false;
        const f = o.facing & 3;
        return om === 'stair' ? f === d : (f === d || ((f + 1) & 3) === d);
      });
      const hasStairAt = (faceDir) => {
        const fd = CARDINAL_DIRS[faceDir & 3];
        return rawVoxels.some((o) => (
          o.x === v.x + fd.dx && o.y === v.y && o.z === v.z + fd.dz && isStairKind(o.module || o.kind)
        ));
      };

      if (mod === 'balcony') {
        // Sculpted floating cantilevered console balcony: graceful tapered inverted-pyramid stone hull
        // + bronze soffit molding + grounded corbel ribs into every connected mounting wall face!
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const deckH = Math.min(0.32, Math.max(0.22, (vTop - vBase) * 0.36));
        const deckBot = Math.max(vBase, deckTop - deckH);
        slab(cX, deckBot, cZ, wX, deckTop - deckBot, wZ, stone, 0.004, true);
        // Sculpted tapered inverted-pyramid console belly underneath (no boxy floating pancake!)
        const bellyBot = Math.max(vBase - 0.06, deckBot - 0.42);
        const rxTop = Math.min(wX, TILE_SIZE * 0.92) * 0.5;
        const rzTop = Math.min(wZ, TILE_SIZE * 0.92) * 0.5;
        const rxMid = rxTop * 0.66;
        const rzMid = rzTop * 0.66;
        const midY = deckBot - (deckBot - bellyBot) * 0.44;
        const rTop = [
          [cX - rxTop, deckBot, cZ - rzTop],
          [cX + rxTop, deckBot, cZ - rzTop],
          [cX + rxTop, deckBot, cZ + rzTop],
          [cX - rxTop, deckBot, cZ + rzTop],
        ];
        const rMid = [
          [cX * 0.7 - rxMid, midY, cZ * 0.7 - rzMid],
          [cX * 0.7 + rxMid, midY, cZ * 0.7 - rzMid],
          [cX * 0.7 + rxMid, midY, cZ * 0.7 + rzMid],
          [cX * 0.7 - rxMid, midY, cZ * 0.7 + rzMid],
        ];
        const apex = [cX * 0.45, bellyBot, cZ * 0.45];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          quad(rTop[i], rTop[j], rMid[j], rMid[i], shade(course, i % 2 ? 0.92 : 0.84));
          tri(rMid[i], rMid[j], apex, shade(course, i % 2 ? 0.80 : 0.72));
        }
        finish = 5;
        slab(cX * 0.7, midY - 0.014, cZ * 0.7, rxMid * 2.02, 0.018, rzMid * 2.02, parts.bronze, 0.002, true);
        finish = 0;
        // Diagonal stone corbel brackets seated cleanly into EVERY connected horizontal mounting wall face
        for (let d = 0; d < 4; d++) {
          if (!(v.conn6 & (1 << d))) continue;
          dir = d;
          const bDrop = Math.min(TIER_HEIGHT * 0.68, Math.max(0.32, deckBot - vBase + 0.16));
          for (const bx of [-0.34, 0, 0.34]) {
            const yTop = deckBot - 0.02;
            const yBot = deckBot - bDrop;
            const bw = bx === 0 ? 0.14 : 0.10;
            const zWall = half;
            const zOut = -wall * 0.32;
            quad([bx - bw / 2, yTop, zOut], [bx + bw / 2, yTop, zOut], [bx + bw / 2, yBot, zWall], [bx - bw / 2, yBot, zWall], shade(course, 0.68));
            tri([bx - bw / 2, yTop, zOut], [bx - bw / 2, yBot, zWall], [bx - bw / 2, yTop, zWall], stone);
            tri([bx + bw / 2, yTop, zWall], [bx + bw / 2, yBot, zWall], [bx + bw / 2, yTop, zOut], shade(stone, 0.84));
          }
          slab(0, deckBot - bDrop, half - 0.06, 2 * wall, bDrop, 0.12, course, 0.003, true);
        }
        dir = 2;
      } else if (mod === 'column') {
        // Open monumental colonnade shaft bay dictated downwards by an `arcade` (or another `column`) above!
        // Single 1-block columns use classic round fluted columns; multi-story long columns use clean
        // continuous chamfered masonry piers with stepped pedestals, bronze astragals, and bracket capitals.
        const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
        const bodyH = Math.max(0.18, bodyTop - vBase);
        const hasColAbove = colVoxels.some((o) => o.y === v.y + 1 && (o.module === 'column' || o.kind === 'column'));
        const hasColBelow = colVoxels.some((o) => o.y === v.y - 1 && (o.module === 'column' || o.kind === 'column'));
        const isLongColumn = hasColAbove || hasColBelow;
        const pierW = isLongColumn ? 0.22 : 0.20;
        const px = wall - pierW * 0.5;
        const pz = wall - pierW * 0.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const cx = sx * px;
            const cz = sz * pz;
            if (isLongColumn) {
              // Regular continuous chamfered masonry pier (plinth only at bottom, capital only at top)
              slab(cx, vBase, cz, pierW, bodyH, pierW, stone, 0.008);
              if (!hasColBelow) {
                slab(cx, vBase, cz, pierW + 0.09, 0.08, pierW + 0.09, course, 0.006);
                slab(cx, vBase + 0.082, cz, pierW + 0.055, 0.048, pierW + 0.055, cap, 0.005);
                finish = 5;
                slab(cx, vBase + 0.132, cz, pierW + 0.025, 0.022, pierW + 0.025, parts.bronze, 0.003);
                finish = 0;
              }
              if (!hasColAbove) {
                // Burnished bronze astragal collar + flaring sculpted lotus/bracket capital
                finish = 5;
                slab(cx, bodyTop - 0.135, cz, pierW + 0.032, 0.024, pierW + 0.032, parts.bronze, 0.003);
                finish = 0;
                loft(cx, cz, [
                  [bodyTop - 0.11, pierW * 0.52, pierW * 0.52, ivory, 0.012],
                  [bodyTop - 0.055, pierW * 0.64, pierW * 0.64, ivory, 0.014],
                  [bodyTop - 0.048, pierW * 0.68, pierW * 0.68, cap, 0.010],
                ]);
                slab(cx, bodyTop - 0.048, cz, pierW + 0.075, 0.044, pierW + 0.075, cap, 0.004);
              }
            } else {
              // Single 1-block height: stepped chamfered pedestal + fluted column + bronze astragal + bracket abacus
              const pedH = v.y === 0 ? 0.11 : 0.055;
              slab(cx, vBase, cz, pierW + 0.085, pedH * 0.65, pierW + 0.085, course, 0.006);
              slab(cx, vBase + pedH * 0.65, cz, pierW + 0.045, pedH * 0.35, pierW + 0.045, cap, 0.004);
              column(cx, cz, vBase + pedH, Math.max(0.12, bodyH - pedH - 0.04), pierW * 0.44);
              slab(cx, bodyTop - 0.044, cz, pierW + 0.065, 0.04, pierW + 0.065, cap, 0.004);
            }
          }
        }
        dir = 2;
      } else if (floatingDeck) {
        // Monumental floating hanging platform / chainable skybridge over open air (-Y EMPTY):
        // sculpted tapered inverted-pyramid stone hull + bronze soffit trim + grounded diagonal corbels!
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const deckH = 0.22;
        const deckBot = Math.max(vBase, deckTop - deckH);
        slab(cX, deckBot, cZ, wX, deckTop - deckBot, wZ, stone, 0.004, true);
        // Sculpted tapered stone keel soffit underneath (refined cloud-castle silhouette, never a flat board!)
        const rxTop = Math.min(wX, TILE_SIZE * 0.90) * 0.5;
        const rzTop = Math.min(wZ, TILE_SIZE * 0.90) * 0.5;
        const rxMid = rxTop * 0.64;
        const rzMid = rzTop * 0.64;
        const midY = deckBot - 0.16;
        const tipY = deckBot - 0.34;
        const rTop = [
          [cX - rxTop, deckBot, cZ - rzTop],
          [cX + rxTop, deckBot, cZ - rzTop],
          [cX + rxTop, deckBot, cZ + rzTop],
          [cX - rxTop, deckBot, cZ + rzTop],
        ];
        const rMid = [
          [cX * 0.65 - rxMid, midY, cZ * 0.65 - rzMid],
          [cX * 0.65 + rxMid, midY, cZ * 0.65 - rzMid],
          [cX * 0.65 + rxMid, midY, cZ * 0.65 + rzMid],
          [cX * 0.65 - rxMid, midY, cZ * 0.65 + rzMid],
        ];
        const tip = [cX * 0.4, tipY, cZ * 0.4];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          quad(rTop[i], rTop[j], rMid[j], rMid[i], shade(course, i % 2 ? 0.90 : 0.82));
          tri(rMid[i], rMid[j], tip, shade(course, i % 2 ? 0.78 : 0.70));
        }
        finish = 5;
        slab(cX * 0.65, midY - 0.012, cZ * 0.65, rxMid * 2.02, 0.016, rzMid * 2.02, parts.bronze, 0.002, true);
        finish = 0;
        for (const d of [0, 1, 2, 3]) {
          dir = d;
          if (v.conn6 & (1 << d)) {
            // Connected DECK_SPAN / wall edge: grounded diagonal stone corbel brackets + bronze tie-beam
            const bDrop = Math.min(TIER_HEIGHT * 0.54, Math.max(0.28, deckBot - vBase + 0.18));
            for (const bx of [-0.34, 0, 0.34]) {
              const yTop = deckBot - 0.02;
              const yBot = deckBot - bDrop;
              const bw = bx === 0 ? 0.12 : 0.095;
              const zWall = half - 0.004;
              const zOut = -wall * 0.28;
              quad([bx - bw / 2, yTop, zOut], [bx + bw / 2, yTop, zOut], [bx + bw / 2, yBot, zWall], [bx - bw / 2, yBot, zWall], shade(course, 0.68));
              tri([bx - bw / 2, yTop, zOut], [bx - bw / 2, yBot, zWall], [bx - bw / 2, yTop, zWall], stone);
              tri([bx + bw / 2, yTop, zWall], [bx + bw / 2, yBot, zWall], [bx + bw / 2, yTop, zOut], shade(stone, 0.86));
            }
            slab(0, deckBot - bDrop, half - 0.055, 2 * wall * 0.92, bDrop, 0.11, course, 0.003, true);
            finish = 5;
            slab(0, deckBot - 0.065, half - 0.05, 2 * wall * 0.82, 0.045, 0.09, parts.bronze, 0.002, true);
            finish = 0;
          } else {
            // Open exterior side: sleek trim fascia + consistent carved stone parapet railing
            // (leave the edge open if a 3D staircase begins here climbing away at y + 1!)
            slab(0, deckBot + 0.02, wall + 0.005, 2 * wall * 0.96, 0.048, 0.044, trim, 0.002, true);
            if (openUp && !stairEntry(d) && (!isTopPlayable || kind === 'plaza')) {
              const pTop = isTopPlayable ? top : vTop;
              slab(0, pTop - 0.01, wall - 0.04, 2 * wall * 0.94, 0.13, 0.07, stone, 0.003);
              slab(0, pTop + 0.12, wall - 0.04, 2 * wall * 0.96, 0.032, 0.09, ivory, 0.002);
              for (const px of [-wall + 0.08, 0, wall - 0.08]) {
                slab(px, pTop - 0.01, wall - 0.04, 0.095, 0.18, 0.095, cap, 0.002);
              }
            }
          }
        }
        // A continuous bed supports the pavers right up to each shared seam.
        if (openUp && isTopPlayable && kind === 'plaza') {
          dir = v.facing & 1;
          const pitch = TILE_SIZE / 5;
          for (let p = -2; p <= 2; p++) {
            slab(0, top - 0.032, p * pitch, TILE_SIZE - 0.004, 0.025, pitch - 0.006, p % 2 ? cap : stone, 0.003);
          }
        }
        dir = 2;
      } else if (isStairMod) {
        // Crafted edge-to-edge 3D architectural stone staircases — straight (`stair`),
        // concave mitered inner corner (`stair_inner`), and convex wraparound outer corner (`stair_outer`)!
        // Seamless stair-to-stair joints automatically omit shared dividing balustrades and extend treads flush!
        const upDir = Number.isInteger(v.facing) ? (v.facing & 3) : 0;
        const cwDir = (upDir + 1) & 3;
        const oppDir = (upDir + 2) & 3;
        const ccwDir = (upDir + 3) & 3;
        dir = upDir;
        const yStart = vBase;
        const yEnd = isTopPlayable ? top : vTop;
        const rise = Math.max(0.24, yEnd - yStart);
        const grounded = v.y === 0 || Boolean(v.conn6 & 32);
        const steps = 7;
        const run = TILE_SIZE / steps;
        const carriageThick = 0.20;
        const balW = 0.09;
        const railH = 0.19;
        const balInset = balW + 0.022;

        // Ground-level stair landing apron (prevents legacy y===0 stairs from appearing to drop into mist!)
        if (v.y === 0) {
          slab(0, -0.095, 0, TILE_SIZE - 0.02, 0.095, TILE_SIZE - 0.02, course, 0.004, true);
          slab(0, -0.015, -half + 0.08, TILE_SIZE - 0.04, 0.042, 0.16, cap, 0.003, true);
        }

        // Reusable sloped stone balustrade + ivory handrail + bronze-capped newel posts in current `dir` frame
        const emitSlopedBalustrade = (sx, railDir = dir) => {
          const prevDir = dir;
          dir = railDir;
          const cx = sx * (half - balW * 0.5 - 0.018);
          const z0 = -half + 0.06;
          const z1 = half - 0.06;
          const yBot0 = grounded ? yStart : Math.max(yStart - 0.14, yStart - carriageThick);
          const yBot1 = grounded ? yStart : yEnd - carriageThick;
          const yTop0 = yStart + railH;
          const yTop1 = yEnd + railH;
          const xL = cx - balW * 0.5;
          const xR = cx + balW * 0.5;
          quad([xR, yBot0, z0], [xR, yBot1, z1], [xR, yTop1, z1], [xR, yTop0, z0], stone);
          quad([xL, yBot1, z1], [xL, yBot0, z0], [xL, yTop0, z0], [xL, yTop1, z1], shade(stone, 0.88));
          quad([xL - 0.01, yTop0, z0], [xR + 0.01, yTop0, z0], [xR + 0.01, yTop1, z1], [xL - 0.01, yTop1, z1], ivory);
          if (!grounded) {
            quad([xL, yBot0, z0], [xR, yBot0, z0], [xR, yBot1, z1], [xL, yBot1, z1], shade(course, 0.64));
          }
          slab(cx, yBot0, z0, balW + 0.02, yTop0 - yBot0 + 0.04, balW + 0.02, cap, 0.003);
          slab(cx, yTop0 + 0.04, z0, balW + 0.024, 0.022, balW + 0.024, ivory, 0.003);
          slab(cx, yBot1, z1, balW + 0.02, yTop1 - yBot1 + 0.04, balW + 0.02, cap, 0.003);
          slab(cx, yTop1 + 0.04, z1, balW + 0.024, 0.022, balW + 0.024, ivory, 0.003);
          finish = 5;
          slab(cx, yTop0 + 0.064, z0, balW * 0.62, 0.018, balW * 0.62, parts.bronze, 0.002);
          slab(cx, yTop1 + 0.064, z1, balW * 0.62, 0.018, balW * 0.62, parts.bronze, 0.002);
          finish = 0;
          dir = prevDir;
        };

        // Helper: emit one watertight riser+bullnose step rectangle strictly clamped inside [-half, +half]
        const emitStepRect = (uA, uB, vA, vB, sIdx, stepTop, stepBot) => {
          const u0 = Math.max(-half + 0.002, Math.min(uA, uB));
          const u1 = Math.min(half - 0.002, Math.max(uA, uB));
          const v0 = Math.max(-half + 0.002, Math.min(vA, vB));
          const v1 = Math.min(half - 0.002, Math.max(vA, vB));
          const w = u1 - u0;
          const d = v1 - v0;
          if (w < 0.012 || d < 0.012) return;
          const uc = (u0 + u1) * 0.5;
          const vc = (v0 + v1) * 0.5;
          const bodyH = Math.max(0.05, stepTop - stepBot - 0.032);
          slab(uc, stepBot, vc, w, bodyH, d, sIdx % 2 ? stone : shade(course, 0.88), 0.002, !grounded);
          slab(uc, stepTop - 0.032, vc, w, 0.034, d, sIdx % 2 ? cap : ivory, 0.002);
        };

        if (mod === 'stair_inner') {
          // Concave L-shaped mitered inner corner staircase: high on `+v` (upDir) & `-u` (cwDir),
          // stepping down to the open outer corner `(+half, -half)` with flush joints to adjacent stairs!
          const joinCCW = hasStairAt(ccwDir); // +u face
          const joinOpp = hasStairAt(oppDir); // -v face
          const uMin = -half + 0.002;
          const uMax = joinCCW ? half - 0.002 : half - balInset;
          const vMin = joinOpp ? -half + 0.002 : -half + balInset;
          const vMax = half - 0.002;

          for (let s = 0; s < steps; s++) {
            const frac = (s + 1) / steps;
            const stepTop = yStart + rise * frac;
            const stepBot = grounded ? yStart : Math.max(yStart - 0.14, yStart + rise * (s / steps) - carriageThick);
            const uLow = Math.max(uMin, half - (s + 1) * run);
            const uHigh = Math.min(uMax, half - s * run);
            const vLow = Math.max(vMin, -half + s * run);
            const vHigh = Math.min(vMax, -half + (s + 1) * run);
            // Non-overlapping 2-slab mitered L-tread covering exact `max(tv, tu)` contour:
            emitStepRect(uLow, uMax, vLow, vHigh, s, stepTop, stepBot);
            if (vLow > vMin + 0.004) {
              emitStepRect(uLow, uHigh, vMin, vLow, s, stepTop, stepBot);
            }
          }
          if (!joinCCW) emitSlopedBalustrade(1, upDir);
          if (!joinOpp) emitSlopedBalustrade(-1, cwDir);
        } else if (mod === 'stair_outer') {
          // Convex pyramid-corner mitered outer corner staircase: high corner at `(-half, +half)`,
          // stepping outward to open low edges `-v` (oppDir) & `+u` (ccwDir), flush to flanking flights!
          const joinDir = hasStairAt(upDir); // +v face
          const joinCW = hasStairAt(cwDir);  // -u face
          const uMin = joinCW ? -half + 0.002 : -half + balInset;
          const uMax = half - 0.002;
          const vMin = -half + 0.002;
          const vMax = joinDir ? half - 0.002 : half - balInset;

          for (let s = 0; s < steps; s++) {
            const frac = (s + 1) / steps;
            const stepTop = yStart + rise * frac;
            const stepBot = grounded ? yStart : Math.max(yStart - 0.14, yStart + rise * (s / steps) - carriageThick);
            const uOuter = Math.min(uMax, half - s * run);
            const uInner = Math.max(uMin, half - (s + 1) * run);
            const vOuter = Math.max(vMin, -half + s * run);
            const vInner = Math.min(vMax, -half + (s + 1) * run);
            // Non-overlapping 2-slab mitered pyramid-corner tread covering exact `min(tv, tu)` contour:
            emitStepRect(uMin, uOuter, vOuter, vInner, s, stepTop, stepBot);
            if (vMax > vInner + 0.004) {
              emitStepRect(uInner, uOuter, vInner, vMax, s, stepTop, stepBot);
            }
          }
          if (!joinCW) emitSlopedBalustrade(-1, upDir);
          if (!joinDir) emitSlopedBalustrade(1, cwDir);
        } else {
          // Straight 3D staircase rising from `-v` (oppDir) to `+v` (upDir)
          const joinCW = hasStairAt(cwDir);   // -u face
          const joinCCW = hasStairAt(ccwDir); // +u face
          const uMin = joinCW ? -half + 0.002 : -(half - balInset);
          const uMax = joinCCW ? half - 0.002 : (half - balInset);

          for (let s = 0; s < steps; s++) {
            const frac = (s + 1) / steps;
            const stepTop = yStart + rise * frac;
            const v0 = -half + s * run;
            const v1 = -half + (s + 1) * run;
            const stepBot = grounded ? yStart : Math.max(yStart - 0.14, yStart + rise * (s / steps) - carriageThick);
            emitStepRect(uMin, uMax, v0, v1, s, stepTop, stepBot);
          }

          // Sleek sloped underside soffit + warm fascia beam when spanning open air!
          if (!grounded) {
            const xL = Math.max(-half + 0.004, uMin - (joinCW ? 0 : 0.05));
            const xR = Math.min(half - 0.004, uMax + (joinCCW ? 0 : 0.05));
            const z0 = -half + 0.002;
            const z1 = half - 0.002;
            const y0 = yStart - carriageThick;
            const y1 = yEnd - carriageThick;
            quad([xL, y0, z0], [xR, y0, z0], [xR, y1, z1], [xL, y1, z1], shade(course, 0.62));
            quad([xL, y0, z0], [xL, yStart, z0], [xR, yStart, z0], [xR, y0, z0], shade(course, 0.72));
            quad([xR, y1, z1], [xR, yEnd, z1], [xL, yEnd, z1], [xL, y1, z1], shade(course, 0.72));
            for (const sx of [-1, 1]) {
              if ((sx < 0 && joinCW) || (sx > 0 && joinCCW)) continue;
              const xOut = sx * (half - 0.015);
              const xIn = sx < 0 ? uMin : uMax;
              const p0b = [xOut, y0, z0];
              const p1b = [xOut, y1, z1];
              const p1t = [xOut, y1 + 0.07, z1];
              const p0t = [xOut, y0 + 0.07, z0];
              if (sx > 0) {
                quad(p0b, p1b, p1t, p0t, trim);
                quad([xIn, y0, z0], [xOut, y0, z0], [xOut, y1, z1], [xIn, y1, z1], shade(course, 0.72));
              } else {
                quad(p1b, p0b, p0t, p1t, trim);
                quad([xOut, y0, z0], [xIn, y0, z0], [xIn, y1, z1], [xOut, y1, z1], shade(course, 0.72));
              }
            }
          }

          if (!joinCW) emitSlopedBalustrade(-1, upDir);
          if (!joinCCW) emitSlopedBalustrade(1, upDir);
        }
        dir = 2;
      } else if (mod === 'buttress') {
        // Sloped diagonal stepped stone flying-buttress leaning against its braced `wall` face (`v.facing`).
        const mountDir = Number.isInteger(v.facing) ? (v.facing & 3) : 0;
        dir = mountDir;
        const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
        const bodyH = Math.max(0.24, bodyTop - vBase);
        // Ground/base plinth footing
        slab(0, vBase, 0, 2 * wall, Math.min(0.22, bodyH * 0.28), 2 * wall, course, 0.004);
        // 4 stepped masonry haunches rising diagonally toward the braced wall (+Z in local dir frame).
        const steps = 4;
        for (let s = 0; s < steps; s++) {
          const frac = (s + 1) / steps;
          const stepH = bodyH * frac;
          const depth = (2 * wall) * (1 - s / (steps + 0.6));
          const zCenter = half - depth * 0.5;
          const wStep = 2 * wall * (0.94 - s * 0.05);
          slab(0, vBase, zCenter, wStep, stepH, depth, s % 2 ? stone : shade(stone, 0.92), 0.004);
          // Sloped coping cap on each step shoulder (strictly within TILE_SIZE / 2 bounds).
          slab(0, vBase + stepH, zCenter, Math.min(2 * wall, wStep + 0.02), 0.045, depth, cap, 0.003);
        }
        // Central diagonal stone spur rib
        const y0 = vBase + bodyH * 0.20;
        const y1 = bodyTop;
        const ribW = 0.22;
        quad([-ribW / 2, y0, -wall * 0.85], [ribW / 2, y0, -wall * 0.85], [ribW / 2, y1, half - 0.02], [-ribW / 2, y1, half - 0.02], cap);
        tri([-ribW / 2, y0, -wall * 0.85], [-ribW / 2, y0, half - 0.02], [-ribW / 2, y1, half - 0.02], stone);
        tri([ribW / 2, y1, half - 0.02], [ribW / 2, y0, half - 0.02], [ribW / 2, y0, -wall * 0.85], shade(stone, 0.84));
        dir = 2;
      } else if (mod === 'loggia') {
        // Colonnaded Babylonian Loggia: stone terrace floor + glazed lapis/bronze frieze +
        // slender corner columns + bronze lattice screen on its back wall (`v.facing`).
        const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
        const bodyH = Math.max(0.24, bodyTop - vBase);
        const deckH = Math.min(0.20, bodyH * 0.28);
        slab(cX, vBase, cZ, wX, deckH, wZ, stone, 0.004);
        slab(cX, bodyTop - 0.14, cZ, wX, 0.14, wZ, stone, 0.004, true);
        const colH = Math.max(0.14, bodyTop - 0.14 - (vBase + deckH));
        const px = wall - 0.12;
        const pz = wall - 0.12;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            column(sx * px, sz * pz, vBase + deckH, colH, 0.068);
          }
        }
        const backDir = Number.isInteger(v.facing) ? (v.facing & 3) : 0;
        for (let d = 0; d < 4; d++) {
          dir = d;
          if (d === backDir) {
            // Back wall anchor: solid stone backing + bronze lattice screen + warm wall-niche lantern sconces
            slab(0, vBase + deckH, half - 0.06, 2 * wall, colH, 0.12, stone, 0.004);
            if (colH >= 0.35) parts.screen(-wall * 0.72, vBase + deckH + 0.05, half - 0.14, wall * 1.44, colH - 0.10);
            if (colH >= 0.34) {
              const sPhase = ((wallFaceHash(world.seed || 0, v.x, v.y, v.z, backDir) >>> 8) % 1000) / 1000;
              for (const su of [-0.24, 0.24]) {
                parts.wallSconce(su, vBase + deckH + colH * 0.56, half - 0.125, sPhase, glowAmber, -1);
              }
            }
          } else if (v.cap6 & (1 << d)) {
            // Open panoramic side: glazed lapis & bronze frieze under entablature!
            parts.frieze(bodyTop - 0.16, wall - 0.02, 2 * wall * 0.92, 0.11);
          }
        }
        dir = 2;
      } else if (mod === 'arcade') {
        // Open vaulted gallery with sculpted piers, carved arch keystones, recessed coffered vault
        // soffit, and a complete Babylonian entablature + glazed frieze + parapet crown when openUp!
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const slabH = 0.18;
        const slabY = deckTop - slabH;
        slab(cX, slabY, cZ, wX, slabH, wZ, stone, 0.004, true);
        // Coffered stone underside ceiling panel with subtle recessed bronze molding
        slab(0, slabY - 0.018, 0, Math.min(wX, 2 * wall) * 0.72, 0.02, Math.min(wZ, 2 * wall) * 0.72, shade(course, 0.62), 0.003, true);
        finish = 5;
        slab(0, slabY - 0.022, 0, Math.min(wX, 2 * wall) * 0.56, 0.012, Math.min(wZ, 2 * wall) * 0.56, parts.bronze, 0.002, true);
        finish = 0;
        const pierW = 0.22;
        const px = wall - pierW * 0.5;
        const pz = wall - pierW * 0.5;
        const bodyH = Math.max(0.14, slabY - vBase);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const cx = sx * px;
            const cz = sz * pz;
            slab(cx, vBase, cz, pierW, bodyH, pierW, stone, 0.006);
            if (v.y === 0) {
              slab(cx, vBase, cz, pierW + 0.075, 0.09, pierW + 0.075, course, 0.004);
              slab(cx, vBase + 0.092, cz, pierW + 0.04, 0.036, pierW + 0.04, cap, 0.003);
            }
            // Bronze astragal collar + molded impost capital beneath arch springing
            finish = 5;
            slab(cx, slabY - 0.105, cz, pierW + 0.028, 0.022, pierW + 0.028, parts.bronze, 0.002);
            finish = 0;
            slab(cx, slabY - 0.082, cz, pierW + 0.055, 0.08, pierW + 0.055, cap, 0.004);
          }
        }
        for (let d = 0; d < 4; d++) {
          dir = d;
          if (v.cap6 & (1 << d)) {
            renderArchPortal(vBase, slabY, pierW);
            if (openUp) {
              // Sculpted Babylonian entablature crown: glazed Ishtar frieze + rhythmic dentils
              parts.frieze(slabY + 0.015, wall + 0.012, 2 * wall * 0.92, 0.076);
              const dentils = 6;
              for (let k = -dentils; k <= dentils; k++) {
                const du = (k / (dentils + 0.6)) * (wall - 0.06);
                slab(du, slabY + 0.105, wall + 0.024, 0.044, 0.036, 0.042, ivory, 0.002);
              }
              // When lower-level exposed arcade roof (!isTopPlayable), finish with low merlon balustrade parapet
              if (!isTopPlayable) {
                const pBase = vTop;
                const nextFace = (d + 1) % 4;
                const extNextF = Boolean(v.conn6 & (1 << nextFace));
                const miterNextF = !extNextF && Boolean(v.cap6 & (1 << nextFace));
                const pDepth = curb;
                const pInset = miterNextF ? pDepth : 0;
                slab(pInset / 2, pBase, half - pDepth / 2, TILE_SIZE - pInset, 0.088, pDepth, stone, 0.004);
                slab(pInset / 2, pBase + 0.09, half - pDepth / 2, TILE_SIZE - pInset, 0.024, pDepth, cap, 0.004);
                // Crisp merlon coping accents along exposed arcade balustrade
                for (const mu of [-0.36, 0, 0.36]) {
                  slab(mu, pBase + 0.114, half - pDepth / 2, 0.12, 0.032, pDepth * 0.88, ivory, 0.003);
                }
                // Corner stone coping pillar cap + subtle bronze finial at exterior corners (flush to ±half)
                if (miterNextF) {
                  const cornerU = -half + pDepth / 2;
                  const cornerV = half - pDepth / 2;
                  slab(cornerU, pBase + 0.09, cornerV, pDepth, 0.052, pDepth, cap, 0.004);
                  finish = 5;
                  slab(cornerU, pBase + 0.144, cornerV, pDepth * 0.56, 0.016, pDepth * 0.56, parts.bronze, 0.002);
                  finish = 0;
                }
              }
            }
          } else {
            // Interior connected face: open passage with stone tie-lintel + engaged pilaster responds.
            slab(0, slabY - 0.10, wall - pierW * 0.5, 2 * wall, 0.10, pierW * 0.8, course, 0.003);
            for (const sx of [-1, 1]) {
              slab(sx * (wall - pierW * 0.5), vBase, half - 0.045, pierW, bodyH, 0.09, course, 0.003);
            }
          }
        }
        // Warm glowing lantern sconces mounted on diagonally opposite interior arcade piers
        if (bodyH >= 0.42) {
          const arcHash = wallFaceHash(world.seed || 0, v.x, v.y, v.z, 5);
          const sDir0 = arcHash & 1;
          const sPhase = ((arcHash >>> 8) % 1000) / 1000;
          for (const sd of [sDir0, (sDir0 + 2) & 3]) {
            dir = sd;
            parts.wallSconce(wall - pierW * 0.5, vBase + bodyH * 0.56, wall - pierW, sPhase, glowAmber, -1);
          }
        }
        dir = 2;
      } else {
        // Solid load-bearing `wall` mass: clean monumental dressed stone flush on connected faces
        // (ashlar courses shaded cleanly in terraceMaterial.js — zero noisy protruding brick-grid stripes!),
        // with sculpted pilasters, stringcourses, and recessed windows/reliefs on exposed faces.
        const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
        const bodyH = Math.max(0.12, bodyTop - vBase);
        slab(cX, vBase, cZ, wX, bodyH, wZ, stone, 0.004);
        for (let d = 0; d < 4; d++) {
          if (!(v.cap6 & (1 << d))) continue;
          dir = d;
          // Architectural corner pilasters + warm stringcourse band on exposed wall faces
          const nextW = (d + 1) % 4;
          const prevW = (d + 3) % 4;
          const extNextW = Boolean(v.conn6 & (1 << nextW));
          const extPrevW = Boolean(v.conn6 & (1 << prevW));
          const miterNextW = !extNextW && Boolean(v.cap6 & (1 << nextW));
          const miterPrevW = !extPrevW && Boolean(v.cap6 & (1 << prevW));
          if (brick && bodyH >= .36) {
            edgeBand(bodyTop - .066, wall, .062, .08, cap, .003, extNextW, extPrevW, miterNextW, miterPrevW);
            const spec = wallWindowSpec(world.seed || 0, v.x, v.y, v.z, d);
            if (spec.isLit && bodyH >= .42) {
              const h = Math.min(.46, bodyH * .58);
              parts.windowBay(0, vBase + (bodyH - h) * .48, wall, .54, h, spec.type, spec.phase, new THREE.Color(spec.warmHex));
            } else {
              brickBay(vBase, bodyH, wallFaceHash(world.seed, v.x, v.y, v.z, d));
            }
            continue;
          }
          if (bodyH >= 0.36) {
            if (archStyle === 'obsidian_luxe') {
              // Monumental battered Neo-Mesopotamian vertical basalt buttress ribs & solid gold stringcourse
              for (const sx of [-1, 1]) {
                slab(sx * (wall - 0.055), vBase, wall + 0.018, 0.12, bodyH, 0.048, course, 0.003);
                slab(sx * (wall - 0.19), vBase, wall + 0.012, 0.055, bodyH, 0.032, shade(stone, 0.92), 0.002);
              }
              finish = 5;
              edgeBand(bodyTop - 0.046, wall + 0.022, 0.022, 0.038, parts.bronze, 0.002, extNextW, extPrevW, miterNextW, miterPrevW);
              finish = 0;
            } else if (archStyle === 'eco_organic') {
              // Subtle weathered limestone corner pilasters + projecting cornice ledge
              for (const sx of [-1, 1]) {
                slab(sx * (wall - 0.06), vBase, wall + 0.014, 0.11, bodyH * 0.46, 0.036, cap, 0.004);
                slab(sx * (wall - 0.055), vBase + bodyH * 0.48, wall + 0.012, 0.092, bodyH * 0.48, 0.030, course, 0.004);
              }
              edgeBand(bodyTop - 0.058, wall + 0.018, 0.046, 0.048, cap, 0.003, extNextW, extPrevW, miterNextW, miterPrevW);
            } else {
              for (const sx of [-1, 1]) {
                slab(sx * (wall - 0.058), vBase, wall + 0.013, 0.105, bodyH, 0.036, course, 0.003);
              }
              edgeBand(bodyTop - 0.060, wall + 0.016, 0.044, 0.044, cap, 0.002, extNextW, extPrevW, miterNextW, miterPrevW);
            }
            // Recessed bays (30% illuminated), stepped coffered reliefs (20%), or location frieze (10%)
            if (bodyH >= 0.42) {
              const spec = wallWindowSpec(world.seed || 0, v.x, v.y, v.z, d);
              const winH = Math.min(0.46, bodyH * 0.58);
              const winY = vBase + (bodyH - winH) * 0.48;
              if (spec.isWindow) {
                const winW = spec.type === 'twin' ? 0.62 : spec.type === 'coffered' ? 0.58 : 0.48;
                parts.windowBay(0, winY, wall, winW, winH, spec.type, spec.isLit ? spec.phase : null, new THREE.Color(spec.warmHex));
              } else if (spec.type === 'relief') {
                parts.cofferedRelief(0, winY, wall, 0.56, winH);
              } else if (spec.type === 'frieze') {
                parts.frieze(bodyTop - 0.17, wall + 0.02, 2 * wall * 0.82, 0.09);
              }
            }
          }
          if (v.y === 0) edgeBand(vBase, wall, 0.065, 0.095, course, 0.003, extNextW, extPrevW, miterNextW, miterPrevW);
        }
        dir = 2;
      }

      // +Y Cap on lower exposed 3D top surfaces (NEVER cap over stepped stair/buttress or open column!).
      if (openUp && !isTopPlayable && mod !== 'buttress' && !isStairMod && mod !== 'column') {
        slab(0, vTop - 0.03, 0, TILE_SIZE * 0.96, 0.035, TILE_SIZE * 0.96, cap, 0.003);
      }

      // Exterior rim cornice & parapet caps on unconnected horizontal faces of +Y exposed tops
      // (skip flat plaza rim curbs on sloped `buttress`, `stair`, `bridge`, `platform`, and `column`).
      if (openUp && mod !== 'buttress' && !isStairMod && mod !== 'column') {
        const hasRim = (face) => Boolean(v.cap6 & (1 << face)) && !(isTopPlayable && tile.waterConnections[face]);
        for (let d = 0; d < 4; d++) {
          if (!hasRim(d)) continue;
          dir = d;
          const next = (d + 1) % 4;
          const prev = (d + 3) % 4;
          const extNext = Boolean(v.conn6 & (1 << next));
          const extPrev = Boolean(v.conn6 & (1 << prev));
          const miterNext = !extNext && hasRim(next);
          const miterPrev = !extPrev && hasRim(prev);
          edgeBand(vTop - 0.14, wall, 0.05, 0.055, trim, 0.012, extNext, extPrev, miterNext, miterPrev);
          edgeBand(vTop - 0.085, wall, 0.065, 0.085, cap, 0.012, extNext, extPrev, miterNext, miterPrev);
          if (isTopPlayable && !pool && !channel && !floatingDeck && !stairEntry(d)) {
            const depth = curb;
            const inset = hasRim(next) && !stairEntry(next) ? depth : 0;
            if (archStyle === 'eco_organic' && kind !== 'grove') {
              // Open warm cedar-timber horizontal balustrade rails between low weathered stone posts
              slab(inset / 2, top - 0.012, half - depth / 2, TILE_SIZE - inset, 0.052, depth, stone, 0.004);
              finish = 4;
              slab(inset / 2, top + 0.105, half - depth / 2, TILE_SIZE - inset, 0.028, depth * 0.65, parts.wood, 0.002);
              for (const pu of [-0.46, 0, 0.46]) {
                slab(pu, top + 0.038, half - depth / 2, 0.068, 0.092, depth * 0.78, parts.wood, 0.002);
              }
              finish = 0;
            } else {
              slab(inset / 2, top - 0.012, half - depth / 2, TILE_SIZE - inset, 0.082, depth, stone, 0.004);
              slab(inset / 2, top + 0.074, half - depth / 2, TILE_SIZE - inset, 0.022, depth, cap, 0.004);
              if (archStyle === 'obsidian_luxe' && kind !== 'grove') {
                // Crenellated dark basalt battlements capped with gleaming solid-gold strips
                for (const mu of [-0.38, 0, 0.38]) {
                  slab(mu, top + 0.096, half - depth / 2, 0.16, 0.054, depth * 0.92, cap, 0.003);
                  finish = 5;
                  slab(mu, top + 0.150, half - depth / 2, 0.168, 0.014, depth * 0.96, parts.bronze, 0.002);
                  finish = 0;
                }
              } else if (archStyle === 'solar_lithic' && kind !== 'grove') {
                // Sleek classical lapis-blue inlay border along chamfered alabaster coping
                finish = 6;
                slab(inset / 2, top + 0.096, half - depth / 2, Math.max(0.08, TILE_SIZE - inset - 0.08), 0.006, depth * 0.38, parts.glaze, 0.001);
                finish = 0;
              } else if (archStyle === 'golden_citadel' && miterNext && !stairEntry(next) && kind !== 'grove') {
                // Miniature pointed pyramid corner turret finial on exposed cloud-castle corners
                const cornerU = -half + depth / 2;
                const cornerV = half - depth / 2;
                const tr = depth * 0.48;
                const py0 = top + 0.096;
                slab(cornerU, py0, cornerV, tr * 2, 0.052, tr * 2, ivory, 0.002);
                const qa = [cornerU, py0 + 0.155, cornerV];
                const b0 = [cornerU - tr, py0 + 0.052, cornerV + tr];
                const b1 = [cornerU + tr, py0 + 0.052, cornerV + tr];
                const b2 = [cornerU + tr, py0 + 0.052, cornerV - tr];
                const b3 = [cornerU - tr, py0 + 0.052, cornerV - tr];
                tri(b0, b1, qa, cap); tri(b1, b2, qa, stone); tri(b2, b3, qa, course); tri(b3, b0, qa, ivory);
              }
            }
            // On exposed playable arcades, add crisp corner stone coping caps with subtle bronze inlay (flush to ±half)
            if (mod === 'arcade' && miterNext && !stairEntry(next)) {
              const cornerU = -half + depth / 2;
              const cornerV = half - depth / 2;
              slab(cornerU, top + 0.074, cornerV, depth, 0.042, depth, ivory, 0.003);
              finish = 5;
              slab(cornerU, top + 0.118, cornerV, depth * 0.54, 0.014, depth * 0.54, parts.bronze, 0.002);
              finish = 0;
            }
          }
          // Cascading hanging vines & sculpted 3D cornice moss on lower exposed 3D ledges
          if (!isTopPlayable && (mod === 'balcony' || mod === 'arcade' || mod === 'platform' || mod === 'wall')
            && !stairEntry(d)) {
            emitEdgeMoss(d, vTop, Math.max(0.28, vTop - vBase - 0.06), {
              allowTopCushion: mod !== 'platform' && mod !== 'bridge',
              isWetAdj: hasWetOrGroveNeighbor || kind === 'grove',
            });
            if ((mod === 'balcony' || mod === 'arcade' || mod === 'platform')
              && (hasWetOrGroveNeighbor || kind === 'grove')) {
              const vh = wallFaceHash(world.seed || 0, v.x, v.y + 53, v.z, d);
              if ((vh % 10) < (mossDensity >= 0.8 ? 5 : 3)) {
                emitEdgeVines(d, vTop - 0.018, Math.max(0.32, vTop - vBase - 0.06), 0.58 + mossDensity * 0.25);
              }
            }
          }
        }
        dir = 2;
      }
    }
  } else {
    // Regular (Low) & stair layouts:
    // Law: Balcony is first-class and mounts ONLY onto a solid wall; an arcade CANNOT
    // be created as a balcony's mounting element!
    const tallerDirs = [];
    let mountsLowerBalcony = false;
    for (let d = 0; d < 4; d++) {
      const nb = neighbors[d];
      if (!nb) continue;
      if (nb.elevation > elevation) tallerDirs.push(d);
      if (nb.elevation < elevation && nb.elevation >= 2 && nb.blockType !== 'stair') {
        mountsLowerBalcony = true;
      }
    }
    const hasLowerEdge = neighbors.some(n => !n || n.elevation < elevation);
    cantilevered = elevation >= 2 && !stair && tallerDirs.length > 0 && hasLowerEdge;
    vaultedTower = elevation >= 2 && !stair && !cantilevered && !mountsLowerBalcony && hasLowerEdge;

    if (cantilevered) {
      const deckDepth = Math.min(0.42, Math.max(0.26, floor - 0.14));
      const deckBottom = Math.max(0, floor - deckDepth);
      slab((east - west) / 2, deckBottom, (south - north) / 2, east + west, floor - 0.06 - deckBottom, south + north, stone, 0.004);
      if (deckBottom > 0.28) {
        const midW = Math.min(east + west, TILE_SIZE * 0.86);
        const midD = Math.min(south + north, TILE_SIZE * 0.86);
        slab((east - west) / 3, deckBottom - 0.13, (south - north) / 3, midW, 0.13, midD, course, 0.004);
        const lowW = Math.min(east + west, TILE_SIZE * 0.66);
        const lowD = Math.min(south + north, TILE_SIZE * 0.66);
        slab((east - west) / 2, deckBottom - 0.25, (south - north) / 2, lowW, 0.12, lowD, shade(course, 0.65), 0.004);
        const bracketDrop = Math.min(deckBottom - 0.08, TIER_HEIGHT * 0.92);
        if (bracketDrop > 0.2) {
          for (const td of tallerDirs) {
            dir = td;
            for (const bx of [-0.34, 0, 0.34]) {
              const yTop = deckBottom - 0.02;
              const yBot = deckBottom - bracketDrop;
              const w = bx === 0 ? 0.13 : 0.10;
              const zWall = half - 0.01;
              const zOut = -wall * 0.35;
              quad([bx - w / 2, yTop, zOut], [bx + w / 2, yTop, zOut], [bx + w / 2, yBot, zWall], [bx - w / 2, yBot, zWall], shade(course, 0.58));
              tri([bx - w / 2, yTop, zOut], [bx - w / 2, yBot, zWall], [bx - w / 2, yTop, zWall], stone);
              tri([bx + w / 2, yTop, zWall], [bx + w / 2, yBot, zWall], [bx + w / 2, yTop, zOut], shade(stone, 0.82));
            }
            slab(0, deckBottom - bracketDrop, half - 0.08, 2 * wall, bracketDrop, 0.14, course, 0.003);
          }
          dir = 2;
        }
      }
    } else if (vaultedTower) {
      const deckDepth = 0.34;
      const deckBottom = Math.max(0, floor - deckDepth);
      slab((east - west) / 2, deckBottom, (south - north) / 2, east + west, floor - 0.06 - deckBottom, south + north, stone, 0.004);
      slab(0, deckBottom - 0.06, 0, 2 * wall, 0.06, 2 * wall, shade(course, 0.55), 0.003);

      const pierBottom = Math.min(
        deckBottom - 0.1,
        ...neighbors.map(n => (n ? BASE_FOUNDATION + n.elevation * TIER_HEIGHT : 0)),
      );
      if (pierBottom <= 0.01) {
        let lowConn = 0;
        for (let d = 0; d < 4; d++) if (neighbors[d]) lowConn |= (1 << d);
        buildFloatingUnderKeel(lowConn);
      }
      const totalH = deckBottom - pierBottom;
      if (totalH > 0.15) {
        const pierW = 0.24;
        const px = wall - pierW * 0.5;
        const pz = wall - pierW * 0.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            slab(sx * px, pierBottom, sz * pz, pierW, totalH, pierW, stone, 0.004);
            slab(sx * px, pierBottom, sz * pz, pierW + 0.06, 0.10, pierW + 0.06, course, 0.003);
            slab(sx * px, deckBottom - 0.09, sz * pz, pierW + 0.05, 0.09, pierW + 0.05, cap, 0.003);
          }
        }
        const stories = Math.max(1, Math.round(totalH / (TIER_HEIGHT * 1.85)));
        const storyH = totalH / stories;
        for (let s = 0; s < stories; s++) {
          const sBot = pierBottom + s * storyH;
          const sTop = pierBottom + (s + 1) * storyH;
          for (let d = 0; d < 4; d++) {
            dir = d;
            if (s > 0) slab(0, sBot - 0.04, wall - pierW * 0.5, 2 * wall, 0.07, pierW + 0.03, cap, 0.003);
            renderArchPortal(sBot, sTop, pierW);
          }
          dir = 2;
        }
      }
    } else {
      slab((east-west)/2,0,(south-north)/2,east+west,floor-.06,south+north,stone,.004);
      let lowConn = 0;
      for (let d = 0; d < 4; d++) if (neighbors[d]) lowConn |= (1 << d);
      buildFloatingUnderKeel(lowConn);
    }
  }
  const surfaceVoxel = colVoxels?.find(v => v.y === elevation);
  const surfaceKind = surfaceVoxel?.module || surfaceVoxel?.kind || tile.voxelKind;
  const isStairSurface = surfaceKind === 'stair' || surfaceKind === 'stair_inner' || surfaceKind === 'stair_outer';
  const isSculpted3DTop = handledByVoxel3D && (surfaceKind === 'buttress' || isStairSurface);
  if (!isSculpted3DTop) {
    if (pool) {
      // Deeper sunken basin floor for canal pools (top at floor - 0.044) so transparent water reveals stonework
      slab(0, floor - 0.06, 0, TILE_SIZE, 0.012, TILE_SIZE, shade(course, 0.62), 0.004, handledByVoxel3D);
    } else {
      slab(0, floor - 0.06, 0, TILE_SIZE, 0.028, TILE_SIZE, channel ? shade(course, 0.64) : stone, 0.004, handledByVoxel3D);
    }
  }
  const hasLowCornice = (face) => {
    const nb = neighbors[face];
    return (!nb || nb.elevation < elevation) && !tile.waterConnections[face];
  };
  for (dir=0; dir<4; dir++) {
    if (handledByVoxel3D) break;
    const n = neighbors[dir];
    if (n && n.elevation >= elevation) continue;
    const bottom = n ? BASE_FOUNDATION + n.elevation*TIER_HEIGHT : 0;
    const next = (dir + 1) % 4;
    const prev = (dir + 3) % 4;
    const extNext = Boolean(neighbors[next] && neighbors[next].elevation >= elevation);
    const extPrev = Boolean(neighbors[prev] && neighbors[prev].elevation >= elevation);
    const miterNext = !extNext && hasLowCornice(next);
    const miterPrev = !extPrev && hasLowCornice(prev);
    if (cantilevered || vaultedTower) {
      if (tile.waterConnections[dir]) continue;
      edgeBand(floor - 0.14, wall, 0.05, 0.055, trim, 0.012, extNext, extPrev, miterNext, miterPrev);
      edgeBand(floor - 0.085, wall, 0.065, 0.085, cap, 0.012, extNext, extPrev, miterNext, miterPrev);
      if (!stair && !pool && !channel && n?.blockType !== 'stair') {
        const depth = curb;
        const exposed = nb => !nb || (nb.elevation < elevation && nb.blockType !== 'stair');
        const inset = exposed(neighbors[next]) ? depth : 0;
        slab(inset/2,top-.012,half-depth/2,TILE_SIZE-inset,.082,depth,stone,.004);
        slab(inset/2,top+.074,half-depth/2,TILE_SIZE-inset,.022,depth,cap,.004);
      }
      continue;
    }
    if (bottom > 0) slab(0,0,(wall+half)/2,2*wall,bottom-.004,half-wall,stone,.004);
    const canDecorateWall = !tile.waterConnections[dir] && n?.blockType !== 'stair';
    const hasRetainingArcade = canDecorateWall && hasArcade(world, tile, dir, floor - bottom);
    if (hasRetainingArcade) {
      const stories = Math.max(1,Math.ceil((floor-bottom)/(2*TIER_HEIGHT)));
      const pitch = (floor-bottom)/stories;
      const baseTier = n ? n.elevation : 0;
      for (let level=0; level<stories; level++) {
        const base=bottom+level*pitch;
        const spec = wallWindowSpec(world.seed || 0, x, baseTier + level, z, dir);
        arcade(base+.08,base+pitch-.17, spec);
        if (level) slab(0,base-.06,wall,2*wall,.09,.09,course);
      }
    } else if (canDecorateWall && (floor - bottom - 0.14) >= 0.42) {
      const wallH = floor - bottom - 0.14;
      const stories = Math.max(1, Math.round(wallH / TIER_HEIGHT));
      const storyH = wallH / stories;
      const baseTier = n ? n.elevation : 0;
      if (storyH >= 0.40) {
        for (let s = 0; s < stories; s++) {
          const sBase = bottom + s * storyH;
          const spec = wallWindowSpec(world.seed || 0, x, baseTier + s, z, dir);
          const winH = Math.min(0.44, storyH * 0.58);
          const winY = sBase + (storyH - winH) * 0.48;
          if (spec.isWindow) {
            const winW = spec.type === 'twin' ? 0.60 : spec.type === 'coffered' ? 0.56 : 0.46;
            parts.windowBay(0, winY, wall, winW, winH, spec.type, spec.isLit ? spec.phase : null, new THREE.Color(spec.warmHex));
          } else if (spec.type === 'relief') {
            parts.cofferedRelief(0, winY, wall, 0.54, winH);
          } else if (spec.type === 'frieze') {
            parts.frieze(sBase + storyH - 0.14, wall + 0.02, 2 * wall * 0.82, 0.085);
          }
        }
      }
    }
    // Keep the projecting foot and cornice out of the falling sheet.
    if (tile.waterConnections[dir]) continue;
    edgeBand(bottom, wall, 0.065, 0.10, course, 0.012, extNext, extPrev, miterNext, miterPrev);
    if (floor-bottom >= 2.1*TIER_HEIGHT && !stair && !pool && !channel) {
      // Cantilevered corbel bracket ledge for dramatic hanging-platform drops.
      edgeBand(floor-0.23, wall, 0.075, 0.135, course, 0.012, extNext, extPrev, miterNext, miterPrev);
      edgeBand(floor-0.16, wall, 0.065, 0.165, cap, 0.012, extNext, extPrev, miterNext, miterPrev);
    }
    edgeBand(floor-0.14, wall, 0.05, 0.055, trim, 0.012, extNext, extPrev, miterNext, miterPrev);
    edgeBand(floor-0.085, wall, 0.065, 0.085, cap, 0.012, extNext, extPrev, miterNext, miterPrev);
    if (!tile.waterConnections[dir] && !stair && !pool && !channel && n?.blockType !== 'stair') {
      const depth = curb;
      const exposed = nb => !nb || (nb.elevation < elevation && nb.blockType !== 'stair');
      const inset = exposed(neighbors[next]) ? depth : 0;
      slab(inset/2,top-.012,half-depth/2,TILE_SIZE-inset,.082,depth,stone,.004);
      slab(inset/2,top+.074,half-depth/2,TILE_SIZE-inset,.022,depth,cap,.004);
    }
  }
  dir = 2;
  // The bed, temple and stair assemblies cover the inner floor.
  // Emit just the visible border and a single unbroken inset for plazas.
  const isButtressTop = handledByVoxel3D && (surfaceKind === 'buttress' || isStairSurface || surfaceKind === 'bridge' || surfaceKind === 'platform') && kind === 'plaza';
  if (!pool && !channel && !isButtressTop && !(handledByVoxel3D && isStairSurface)) {
    const inset = plazaInset;
    const border = half-inset;
    for (dir=0;dir<4;dir++) {
      slab(border/2,top-.039,(half+inset)/2,half+inset-.004,.035,border-.004,cap,.004);
    }
    dir=2;
    if (kind === 'plaza' || kind === 'pillar' || kind === 'apiary' || stair) {
      slab(0,top-.039,0,inset*2-.005,.035,inset*2-.005,cap,.004);
    }
  }
  // Living sculpted 3D moss cushions, fern tufts & trailing ivy along exposed exterior terrace ledges
  if (!isSculpted3DTop) {
    const stairEntryTop = (d) => handledByVoxel3D && Array.isArray(rawVoxels) && rawVoxels.some((o) => {
      const om = o.module || o.kind;
      if ((om !== 'stair' && om !== 'stair_inner' && om !== 'stair_outer') || o.y !== elevation + 1) return false;
      if (o.x !== x + CARDINAL_DIRS[d].dx || o.z !== z + CARDINAL_DIRS[d].dz) return false;
      const f = o.facing & 3;
      return om === 'stair' ? f === d : (f === d || ((f + 1) & 3) === d);
    });
    const isFloatingDeckTop = handledByVoxel3D && (surfaceKind === 'platform' || surfaceKind === 'bridge');
    const isVineEligibleDeck = (tile.irrigation >= 0.45 || neighbors.some(n => n?.waterFlow > 0) || mossDensity >= 0.85)
      && (kind === 'grove' || kind === 'pavilion' || surfaceKind === 'balcony' || (mossDensity >= 0.85 && (kind === 'canal' || kind === 'plaza')));
    for (let d = 0; d < 4; d++) {
      const nb = neighbors[d];
      if (nb && nb.elevation >= elevation) continue;
      if (tile.waterConnections?.[d] || nb?.blockType === 'stair' || landings[d]) continue;
      if (handledByVoxel3D) {
        if (surfaceVoxel && !(surfaceVoxel.cap6 & (1 << d))) continue;
        if (stairEntryTop(d)) continue;
      }
      const bottom = nb ? BASE_FOUNDATION + nb.elevation * TIER_HEIGHT : 0;
      const dropAvail = Math.max(0.36, (top - bottom) - 0.08);
      const isWetAdj = Boolean(tile.waterFlow > 0 || tile.irrigation >= 0.45 || hasWetOrGroveNeighbor);

      // Sculpted 3D moss cushions & cornice overhang drapes (strictly away from platform/corner raycast points)
      emitEdgeMoss(d, top, dropAvail, {
        allowTopCushion: !isFloatingDeckTop && !stair && kind !== 'shrine' && kind !== 'pavilion',
        isWetAdj,
      });

      if (isVineEligibleDeck) {
        const vh = wallFaceHash(world.seed || 0, x, elevation + 31, z, d);
        const vineCutoff = mossDensity >= 0.85 ? 7 : 4;
        if ((vh % 10) < vineCutoff) {
          const topY = kind === 'grove' ? top - 0.012 : top - 0.016; // strictly < top - 0.003 (preserves plazaNormal)
          const strength = kind === 'grove'
            ? 0.58 + 0.42 * (tile.irrigation || 0.5)
            : 0.45 + 0.38 * Math.max(tile.irrigation || 0, hasWetOrGroveNeighbor ? 0.65 : 0);
          emitEdgeVines(d, topY, dropAvail, strength);
        }
      }
    }
    dir = 2;
  }
  if (kind === 'shrine' || kind === 'pavilion') {
    dir = tile.facing;
    const temple = kind === 'shrine';
    const joinedHall = !temple && links.some(Boolean);
    const roofType = joinedHall ? 'terrace' : spans.pick(temple
      ? ['vault','terrace'] : ['vault','awning','terrace']);
    // Preserve spans RNG sequence; only Eco-Organic uses timber posts so stone sanctuaries stay cohesive!
    const timberRoll = !temple && spans.chance(.4);
    const timber = archStyle === 'eco_organic' && (roofType === 'awning' || timberRoll);
    const h = temple ? detail.range(.98,1.28) : parts.joinHeight;
    const radius = temple ? 0.10 : 0.087;
    // Stepped travertine sanctuary dais with corner plinth moldings
    slab(0,top,0,1.24,0.055,1.24,course,0.007);
    slab(0,top+0.058,0,1.15,0.058,1.15,cap,0.007);
    if (temple) {
      finish = 5;
      slab(0, top + 0.054, 0, 1.19, 0.014, 1.19, parts.bronze, 0.002);
      finish = 0;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          slab(sx * 0.535, top, sz * 0.535, 0.15, 0.122, 0.15, ivory, 0.005);
        }
      }
    }
    // Neighboring halls share a landing. Corner columns stay inside their own footprint.
    const inset = half - radius*1.6 - .075;
    const bays = Math.max(1,Math.round(2*inset/bayWidth));
    const roof = top+h+0.12;
    const support = x => {
      if (!timber) return column(x,inset,top+.12,h,radius);
      slab(x,top+.12,inset,.21,.11,.21,course,0.005);
      parts.beam([x,top+.23,inset],[x,roof,inset],.095,.095);
      for (const y of [top+.24,roof-.13]) parts.beam([x,y,inset],[x,y+.055,inset],.12,.12,parts.bronze);
    };
    for (dir=0;dir<4;dir++) {
      const n = neighbors[dir];
      const joined = !temple && n?.blockType === 'pavilion' && n.elevation === elevation;
      const entrance = tile.waterConnections[dir] || landings[dir] || n?.blockType === 'stair' || dir === tile.facing;
      if (joined) {
        slab(0,top,.62,1.24,.055,.08,course,.004);
        slab(0,top+.06,.60,1.14,.055,.12,cap);
      }
      support(-inset);
      parts.beam([-.54,roof,inset],[.54,roof,inset],.085,.11,temple ? parts.bronze : undefined);
      if (entrance && !temple) parts.arch(roof-.24,inset,inset*2,.24,.082);
      if (timber) {
        for (const side of [-1,1]) {
          parts.beam([side*inset,roof-.24,inset],[side*(inset-.24),roof,inset],.045,.045);
        }
      }
      if (!entrance && !joined) {
        for (let i=1;i<bays;i++) support(inset*(2*i/bays-1));
        if (temple) {
          parts.screen(-inset,top+.19,inset,2*inset,h*.69);
        } else {
          // Consume RNG consistently; keep pavilions open & airy instead of cluttered cage screens
          spans.chance(.7);
        }
      }
    }
    dir = tile.facing;
    if (temple) {
      const frontWet = Boolean(tile.waterConnections[tile.facing]);
      // Sculpted inner sanctuary cella with corner stone pilasters & glazed frieze collar
      slab(0, top + 0.12, 0, 0.49, h, 0.49, course, 0.006);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          slab(sx * 0.225, top + 0.12, sz * 0.225, 0.075, h, 0.075, ivory, 0.003);
        }
      }
      for (let fd = 0; fd < 4; fd++) {
        dir = fd;
        parts.frieze(top + 0.12 + h - 0.11, 0.252, 0.46, 0.072);
        // Deep clerestory recesses keep the focus on the luminous portal.

        const clY = top + 0.12 + h - 0.176;
        slab(0, clY - 0.006, 0.248, 0.29, 0.052, 0.016, shade(course, 0.24), 0.001);
        glowQuad(
          [-0.132, clY, 0.258],
          [0.132, clY, 0.258],
          [0.132, clY + 0.040, 0.258],
          [-0.132, clY + 0.040, 0.258],
          null,
          glowAmber,
        );
        finish = 5;
        for (const mu of [-0.046, 0.046]) {
          slab(mu, clY, 0.262, 0.010, 0.040, 0.008, parts.bronze, 0.001);
        }
        slab(0, clY - 0.010, 0.258, 0.30, 0.011, 0.022, parts.bronze, 0.001);
        finish = 0;
      }
      dir = tile.facing;

      // Recessed arched golden sanctuary portal strictly above the spring spout
      const doorY = top + (frontWet ? 0.235 : 0.125);
      const doorH = frontWet ? Math.max(0.28, h * 0.72 - 0.10) : h * 0.72;
      const archBaseY = doorY + doorH - 0.11;
      const portalPhase = ((wallFaceHash(world.seed || 0, x, elevation, z, 11) >>> 8) % 1000) / 1000;
      // Framed dark portal recess & paired carved stone pilasters with bronze capitals
      slab(0, doorY, 0.252, 0.36, doorH, 0.044, shade(course, 0.20), 0.002);
      for (const sx of [-1, 1]) {
        slab(sx * 0.175, doorY, 0.268, 0.056, doorH, 0.056, ivory, 0.003);
        finish = 5;
        slab(sx * 0.175, archBaseY - 0.015, 0.272, 0.068, 0.024, 0.066, parts.bronze, 0.002);
        finish = 0;
      }
      // Carved arched stone lintel & stepped bronze tympanum over portal
      slab(0, doorY + doorH - 0.01, 0.272, 0.42, 0.046, 0.068, cap, 0.003);
      finish = 6;
      slab(0, doorY + doorH + 0.004, 0.288, 0.28, 0.022, 0.036, parts.glaze, 0.002);
      finish = 5;
      slab(0, doorY + doorH + 0.038, 0.270, 0.34, 0.024, 0.058, parts.bronze, 0.002);
      finish = 0;
      // Warm radiant glowing golden sanctuary doorway (finish = 5, surface.y = 1.0)
      // framed by crisp burnished bronze mullion filigree (finish = 5, surface.y = 0.0)
      const panelH = Math.max(0.20, doorH - 0.055);
      glowBox(0, doorY + 0.012, 0.270, 0.265, panelH, 0.022, portalPhase, glowPortal, true);
      finish = 5;
      // Crisp bronze double-door frame, central meeting stile, transoms & filigree boss rings
      slab(0, doorY + 0.012, 0.285, 0.016, panelH, 0.010, parts.bronze, 0.001);
      for (const sx of [-1, 1]) {
        slab(sx * 0.130, doorY + 0.012, 0.285, 0.014, panelH, 0.010, parts.bronze, 0.001);
        slab(sx * 0.065, doorY + 0.012, 0.285, 0.010, panelH, 0.008, parts.bronze, 0.001);
        slab(sx * 0.042, doorY + panelH * 0.48, 0.289, 0.022, 0.022, 0.010, parts.bronze, 0.001);
      }
      for (const fy of [0.28, 0.62, 0.86]) {
        slab(0, doorY + 0.012 + panelH * fy, 0.285, 0.270, 0.012, 0.010, parts.bronze, 0.001);
      }
      finish = 0;

      // Carved recessed stone & bronze-rimmed spring spout trough on every wet port
      for (dir=0;dir<4;dir++) {
        if (!tile.waterConnections[dir]) continue;
        waterPlane(springRadius, 0.245, half, top + springLevel, null, springRadius, {
          innerFlow: portFlows[dir], outerFlow: portFlows[dir],
          innerSideEdge: 1, outerSideEdge: 1, endEdge: 0,
        });
        // Solid dressed spillway apron flush to tile edge + darkened wet trough bed (caustics-enabled when flowing)
        slab(0, top, 0.595, springRadius * 2 + 0.104, 0.125, 0.13, course, 0.004);
        wetStone = tile.waterFlow > 0 ? 1 : 0;
        slab(0, top + 0.108, 0.445, springRadius * 2, 0.018, 0.41, shade(course, 0.54), 0.003);
        wetStone = 0;
        // Dark recessed spring mouth + carved stone & bronze spout hood arch
        slab(0, top + 0.122, 0.248, springRadius * 1.82, 0.082, 0.026, shade(course, 0.16), 0.002);
        slab(0, top + 0.204, 0.264, springRadius * 2.28, 0.028, 0.052, ivory, 0.003);
        finish = 5;
        slab(0, top + 0.194, 0.268, springRadius * 2.16, 0.018, 0.044, parts.bronze, 0.002);
        // Burnished bronze lip sill right beneath the falling water crest
        slab(0, top + 0.126, half - 0.022, springRadius * 2.02, 0.018, 0.042, parts.bronze, 0.002);
        finish = 0;
        // Beveled stone & bronze-rimmed side cheeks framing the spring trough cleanly to tile edge
        for (const side of [-1, 1]) {
          slab(side * (springRadius + 0.026), top + 0.118, 0.4525, 0.052, 0.048, 0.415, cap, 0.004);
          finish = 5;
          slab(side * (springRadius + 0.026), top + 0.168, 0.4525, 0.038, 0.014, 0.405, parts.bronze, 0.002);
          finish = 0;
        }
      }
      dir = tile.facing;
    } else {
      // Delicate warm glowing bronze-and-amber sanctuary lanterns tucked inside the pavilion eave bays
      const pPhase = ((wallFaceHash(world.seed || 0, x, elevation, z, 13) >>> 8) % 1000) / 1000;
      const lanOff = Math.max(0.20, inset - 0.14);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          parts.hangingLantern(sx * lanOff, roof - 0.01, sz * lanOff, 0.145, pPhase, glowAmber);
        }
      }
    }
    if (roofType === 'awning') {
      // Sculpted stone cornice frame + location-harmonized tensioned royal shade canopy (keeps finish = 7!)
      if (archStyle === 'eco_organic') {
        parts.pergolaRoof(roof, inset * 2.12, inset * 2.12, rng);
        parts.cover(roof + 0.105, inset * 0.92, inset * 0.92, spans.range(.04, .056), true);
      } else {
        slab(0, roof - 0.01, 0, 1.16, 0.055, 1.16, stone, 0.005);
        slab(0, roof + 0.045, 0, 1.20, 0.032, 1.20, cap, 0.004);
        for (dir = 0; dir < 4; dir++) parts.frieze(roof - 0.008, 0.585, 1.12, 0.058);
        dir = tile.facing;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            parts.beam([sx * inset, roof + 0.07, sz * inset], [sx * inset, roof + 0.145, sz * inset], 0.038, 0.038, parts.bronze);
          }
        }
        parts.cover(roof + 0.14, inset, inset, spans.range(.045, .062), true);
      }
    } else if (archStyle === 'eco_organic') {
      // Open sunlit cedar-timber conservatory pergola with mossy beams & overhanging ferns!
      parts.pergolaRoof(roof, temple ? 1.22 : 1.16, temple ? 1.22 : 1.16, rng);
      if (temple) {
        // Raised central botanical lantern skylight framed in cedar & turquoise glaze
        finish = 4;
        slab(0, roof + 0.16, 0, 0.64, 0.08, 0.64, parts.wood, 0.003);
        finish = 6;
        slab(0, roof + 0.24, 0, 0.56, 0.036, 0.56, parts.glaze, 0.003);
        finish = 0;
      }
    } else if (archStyle === 'golden_citadel') {
      // Iconic steep faceted pyramid-spire cloud-castle roof + 4 slender pointed corner turrets!
      parts.pyramidSpireRoof(roof, temple ? 1.18 : 1.10, temple ? 0.64 : 0.44, true);
      for (dir = 0; dir < 4; dir++) parts.frieze(roof + 0.006, 0.59, 1.12, 0.068);
      dir = tile.facing;
    } else if (archStyle === 'solar_lithic') {
      // Clean monumental classical alabaster Temple Portico: flat entablature + crisp triangular pediment gable!
      if (temple || roofType === 'vault') {
        parts.classicalPedimentRoof(roof, temple ? 1.20 : 1.14, temple ? 1.20 : 1.14, temple ? 0.28 : 0.20);
        for (dir = 0; dir < 4; dir++) parts.frieze(roof - 0.006, 0.598, 1.14, 0.066);
        dir = tile.facing;
      } else {
        // Airy sunlit classical flat-roof peristyle with sleek lapis inlay coping (Ref 04 central pavilion!)
        slab(0, roof, 0, 1.18, 0.062, 1.18, stone, 0.005);
        slab(0, roof + 0.062, 0, 1.24, 0.056, 1.24, cap, 0.005);
        for (dir = 0; dir < 4; dir++) parts.frieze(roof + 0.002, 0.60, 1.14, 0.060);
        dir = tile.facing;
        finish = 6;
        slab(0, roof + 0.120, 0, 0.94, 0.012, 0.94, parts.glaze, 0.002);
        finish = 0;
        slab(0, roof + 0.128, 0, 0.84, 0.022, 0.84, ivory, 0.003);
      }
    } else if (roofType === 'vault') {
      const vaultRise = spans.range(.25, .49);
      if (temple) {
        // Stepped Babylonian temple cornice + glazed Ishtar frieze + dentils + ribbed glazed vault + corner finials
        loft(0, 0, [
          [roof, 0.55, 0.55, course, 0.014],
          [roof + 0.065, 0.585, 0.585, stone, 0.014],
          [roof + 0.11, 0.61, 0.61, ivory, 0.012],
          [roof + 0.155, 0.618, 0.618, cap, 0.012],
        ]);
        for (dir = 0; dir < 4; dir++) {
          for (let i = -5; i <= 5; i++) {
            slab(i * 0.095, roof + 0.012, 0.58, 0.042, 0.044, 0.038, ivory, 0.002);
          }
          parts.frieze(roof + 0.068, 0.602, 1.16, 0.072);
        }
        dir = tile.facing;
        parts.cover(roof + 0.158, 0.52, 0.53, Math.min(0.32, vaultRise), false);
        finish = 5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            loft(sx * 0.565, sz * 0.565, [
              [roof + 0.158, 0.044, 1, parts.bronze],
              [roof + 0.215, 0.028, 1, parts.bronze],
              [roof + 0.255, 0.008, 1, parts.bronze],
            ], 6);
          }
        }
        finish = 0;
      } else {
        slab(0,roof,0,1.17,.085,1.17,cap,0.006);
        parts.cover(roof+.095,.54,.56,Math.min(0.30, vaultRise),false);
        for (dir=0;dir<4;dir++) parts.frieze(roof,.59,1.12,.085);
      }
    } else {
      const corniceW = temple ? 0.618 : 0.602;
      loft(0,0,[[roof,0.545,0.545,course,0.014],[roof+0.07,0.58,0.58,stone,0.014],
        [roof+0.11,0.595,0.595,trim,0.012],[roof+0.15,corniceW,corniceW,ivory,0.012],
        [roof+0.195,corniceW,corniceW,cap,0.012],[roof+0.195,0.53,0.53,cap,0.012],[roof+0.16,0.50,0.50,course,0.012]]);
      const rawTiers = detail.int(0, temple ? 4 : 2);
      const tiers = temple ? Math.max(2, Math.min(3, rawTiers + 1)) : rawTiers;
      for (let k=0;k<tiers;k++) {
        const span = (temple ? 0.90 : 0.92) - k * (temple ? 0.21 : 0.19);
        const tierY = roof + 0.165 + k * 0.068;
        slab(0, tierY, 0, span, 0.064, span, k === tiers - 1 ? cap : stone, 0.006);
        finish = 5;
        slab(0, tierY + 0.056, 0, span + 0.014, 0.010, span + 0.014, parts.bronze, 0.002);
        finish = 0;
        if (k === tiers - 1) {
          if (temple) {
            // Glazed turquoise crown collar & gilded Babylonian solar finial spire
            finish = 6;
            slab(0, tierY + 0.068, 0, span * 0.72, 0.040, span * 0.72, parts.glaze, 0.004);
            finish = 5;
            const crown = tierY + .111;
            const gold = shade(parts.bronze,1.65);
            loft(0,0,[[crown,span*.31,1,parts.bronze],[crown+.021,span*.28,1,gold]],12);
            finish = 6;
            loft(0,0,[[crown+.021,span*.25,.87,parts.glaze],
              [crown+.059,span*.22,.84,parts.glaze],[crown+.105,span*.10,.87,parts.glaze]],16);
            finish = 5;
            loft(0,0,[[crown+.10,.049,1,gold],[crown+.132,.031,1,gold],
              [crown+.19,.005,1,gold]],8);
            finish = 0;
          } else {
            // Clean stepped pavilion capstone + subtle low bronze finial (strictly <= roof + 0.39)
            slab(0, tierY + 0.066, 0, span * 0.64, 0.036, span * 0.64, ivory, 0.004);
            finish = 5;
            loft(0, 0, [
              [tierY + 0.104, span * 0.16, 1, parts.bronze],
              [tierY + 0.145, 0.010, 1, parts.bronze],
            ], 6);
            finish = 0;
          }
        }
      }
      const teeth = detail.int(4,8);
      for (dir=0;dir<4;dir++) {
        for(let i=-teeth;i<=teeth;i++) {
          slab(i*.50/teeth,roof+.012,.58,.24/teeth,.048,.040,ivory,.003);
        }
        parts.frieze(roof+.122,corniceW+0.002,corniceW*1.94,.072);
        // Crenellated Babylonian merlon parapet along temple cornice rim
        if (temple) {
          for (const mu of [-0.36, -0.12, 0.12, 0.36]) {
            slab(mu, roof + 0.195, corniceW - 0.036, 0.11, 0.042, 0.056, cap, 0.003);
            slab(mu, roof + 0.238, corniceW - 0.036, 0.062, 0.026, 0.048, ivory, 0.002);
          }
        }
      }
      dir = tile.facing;
      if (temple) {
        finish = 5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            loft(sx * (corniceW - 0.045), sz * (corniceW - 0.045), [
              [roof + 0.195, 0.042, 1, parts.bronze],
              [roof + 0.252, 0.024, 1, parts.bronze],
              [roof + 0.292, 0.008, 1, parts.bronze],
            ], 6);
          }
        }
        finish = 0;
      }
    }
  } else if (kind === 'apiary') {
    dir = tile.facing;
    // Refined Mesopotamian terracotta-and-cedar beehive pavilion on stepped stone plinth
    slab(0, top, 0, 0.76, 0.072, 0.76, course, 0.007);
    slab(0, top + 0.074, 0, 0.64, 0.048, 0.64, cap, 0.006);
    // Corner cedar pavilion posts & cedar-framed terracotta hive box
    const postOff = 0.245;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.beam([sx * postOff, top + 0.122, sz * postOff], [sx * postOff, top + 0.53, sz * postOff], 0.052, 0.052);
        parts.beam([sx * postOff, top + 0.125, sz * postOff], [sx * postOff, top + 0.165, sz * postOff], 0.064, 0.064, parts.bronze);
      }
    }
    // Warm cedar & terracotta skep cabinet core
    finish = 4;
    slab(0, top + 0.128, 0, 0.44, 0.39, 0.44, parts.wood, 0.005);
    finish = 0;
    slab(0, top + 0.15, 0, 0.40, 0.34, 0.456, trim, 0.004);
    slab(0, top + 0.15, 0, 0.456, 0.34, 0.40, shade(trim, 0.94), 0.004);
    // Warm honey-amber glowing louvered comb flight slots with burnished bronze landing sills on front & back
    const apiaryPhase = ((wallFaceHash(world.seed || 0, x, elevation, z, 17) >>> 8) % 1000) / 1000;
    for (let k = 0; k < 3; k++) {
      const y = top + 0.195 + k * 0.105;
      for (const sz of [-1, 1]) {
        glowBox(0, y + 0.016, sz * 0.228, 0.27, 0.022, 0.018, apiaryPhase, glowHoney, true);
        finish = 5;
        for (const mu of [-0.072, 0, 0.072]) {
          slab(mu, y + 0.016, sz * 0.237, 0.010, 0.022, 0.008, parts.bronze, 0.001);
        }
        slab(0, y, sz * 0.236, 0.31, 0.018, 0.036, parts.bronze, 0.002);
        finish = 0;
      }
    }
    // Pitched bronze-trimmed overhanging canopy roof + delicate bronze finial (strictly <= top + 0.79)
    slab(0, top + 0.525, 0, 0.64, 0.044, 0.64, cap, 0.006);
    finish = 5;
    slab(0, top + 0.558, 0, 0.66, 0.016, 0.66, parts.bronze, 0.003);
    finish = 0;
    loft(0, 0, [
      [top + 0.576, 0.295, 0.295, trim, 0.016],
      [top + 0.648, 0.205, 0.205, shade(trim, 0.90), 0.014],
      [top + 0.715, 0.105, 0.105, ivory, 0.010],
    ]);
    finish = 6;
    loft(0, 0, [
      [top + 0.642, 0.218, 0.218, parts.glaze, 0.010],
      [top + 0.668, 0.185, 0.185, parts.glaze, 0.010],
    ]);
    finish = 5;
    loft(0, 0, [
      [top + 0.718, 0.075, 1, parts.bronze],
      [top + 0.758, 0.042, 1, parts.bronze],
      [top + 0.792, 0.010, 1, parts.bronze],
    ], 8);
    finish = 0;
  } else if (kind === 'pillar') {
    if (archStyle === 'obsidian_luxe') {
      // Monumental Imperial dark-basalt Obelisk banded with solid antique gold & gilded pyramidion apex
      slab(0, top, 0, 0.62, 0.09, 0.62, course, 0.006);
      slab(0, top + 0.092, 0, 0.48, 0.06, 0.48, cap, 0.005);
      const obH = links.some(Boolean) ? parts.joinHeight : detail.range(0.95, 1.48);
      loft(0, 0, [
        [top + 0.15, 0.17, 0.17, stone, 0.006],
        [top + 0.15 + obH, 0.095, 0.095, cap, 0.004],
      ]);
      finish = 5;
      for (const fy of [0.22, 0.55, 0.84]) {
        const rr = 0.17 - fy * 0.072;
        slab(0, top + 0.15 + obH * fy, 0, rr * 2.15, 0.028, rr * 2.15, parts.bronze, 0.002);
      }
      const pyY = top + 0.15 + obH;
      const pr = 0.105;
      const apex = [0, pyY + 0.24, 0];
      tri([-pr, pyY, pr], [pr, pyY, pr], apex, parts.bronze);
      tri([pr, pyY, pr], [pr, pyY, -pr], apex, parts.bronze);
      tri([pr, pyY, -pr], [-pr, pyY, -pr], apex, parts.bronze);
      tri([-pr, pyY, -pr], [-pr, pyY, pr], apex, parts.bronze);
      finish = 0;
    } else if (archStyle === 'eco_organic') {
      // Botanical cedar-and-limestone garden obelisk trellis crowned with 3D emerald ferns & moss
      slab(0, top, 0, 0.56, 0.08, 0.56, course, 0.006);
      const trH = links.some(Boolean) ? parts.joinHeight : detail.range(0.84, 1.28);
      finish = 4;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          parts.beam([sx * 0.16, top + 0.08, sz * 0.16], [sx * 0.08, top + 0.08 + trH, sz * 0.08], 0.044, 0.044);
        }
      }
      for (const fy of [0.3, 0.62, 0.92]) {
        const w = (0.16 - fy * 0.075) * 2.1;
        slab(0, top + 0.08 + trH * fy, 0, w, 0.026, w, parts.wood, 0.002);
      }
      finish = 0;
      parts.mossPillow(0, top + 0.08 + trH * 0.45, 0, 0.26, 0.12, 0.26, rng);
      parts.mossFernTuft(0, top + 0.08 + trH + 0.02, 0, 0.16, rng);
    } else if (archStyle === 'golden_citadel') {
      // Slender cloud-castle sunset spire turret with pointed pyramid cap
      slab(0, top, 0, 0.54, 0.075, 0.54, course, 0.006);
      const spH = links.some(Boolean) ? parts.joinHeight : detail.range(0.92, 1.42);
      column(0, 0, top + 0.075, spH, 0.115);
      parts.pyramidSpireRoof(top + 0.075 + spH, 0.42, 0.34, false);
    } else {
      slab(0, top, 0, 0.54, 0.07, 0.54, course, 0.006);
      slab(0, top + 0.072, 0, 0.44, 0.038, 0.44, cap, 0.005);
      const hasLinks = links.some(Boolean);
      const shaft = hasLinks ? parts.joinHeight : detail.range(.76,1.46);
      column(0,0,top+.11,shaft,detail.range(.106,.156));
      if (hasLinks) {
        slab(0,top+.12+shaft,0,.28,.12,.28,course,.004);
        finish = 5;
        slab(0,top+.17+shaft,0,.295,.055,.295,parts.bronze,.003);
        finish = 0;
        const armLen = half - 0.14;
        const armCenter = 0.14 + armLen * 0.5;
        for (dir=0;dir<4;dir++) {
          if (!links[dir]) continue;
          slab(0,top+.12+shaft,armCenter,.27,.12,armLen,course,.004);
          finish = 5;
          for (const side of [-1,1]) slab(side*.14,top+.17+shaft,armCenter,.032,.055,armLen,parts.bronze,.003);
          finish = 0;
        }
      }
      dir=tile.facing;
      const facets = detail.int(4,9)*2;
      const crown = top+shaft+(hasLinks ? .25 : .12);
      loft(0,0,[[crown,.145,1,course],[crown+.042,.158,1,cap]],facets);
      finish = 6;
      loft(0,0,[[crown+.042,.148,1,parts.glaze],[crown+.082,.162,1,parts.glaze]],facets);
      finish = 0;
      loft(0,0,[[crown+.082,.166,1,ivory],[crown+.105,.138,1,cap]],facets);
      finish = 5;
      loft(0,0,[[crown+.105,.152,.78,parts.bronze],[crown+.152,.092,.86,parts.bronze],[crown+.198,.014,1,parts.bronze]],facets);
      finish = 0;
    }
  } else if (kind === 'plaza' && !isButtressTop) {
    // Location-specific plaza floor geometry (strictly flat upward normals > 0.95 at top + 0.002!)
    if (archStyle === 'eco_organic') {
      // Refined sunlit limestone courtyard with delicate mossy corner accents & carved botanical lotus ring
      // (replaces clunky 4-square grid; strictly flat upward normals > 0.95 at top + 0.002!)
      const radius = plazaInset - curb * 0.45;
      const pt = (a, r, dy = 0.0022) => [r * radius * Math.cos(a), top + dy, r * radius * Math.sin(a)];
      // Warm flagstone inner diamond & subtle botanical ring
      quad([-radius, top + 0.0014, -radius], [-radius, top + 0.0014, radius], [radius, top + 0.0014, radius], [radius, top + 0.0014, -radius], stone);
      quad([-radius * 0.86, top + 0.0018, -radius * 0.86], [-radius * 0.86, top + 0.0018, radius * 0.86], [radius * 0.86, top + 0.0018, radius * 0.86], [radius * 0.86, top + 0.0018, -radius * 0.86], cap);
      // Soft organic corner moss inlays (small corner triangles instead of harsh green cross!)
      const cA = radius * 0.96, cB = radius * 0.66;
      const mossSeam = shade(mossColor, 0.92);
      tri([-cA, top + 0.0021, -cA], [-cA, top + 0.0021, -cB], [-cB, top + 0.0021, -cA], mossSeam);
      tri([cA, top + 0.0021, -cA], [cB, top + 0.0021, -cA], [cA, top + 0.0021, -cB], mossSeam);
      tri([cA, top + 0.0021, cA], [cA, top + 0.0021, cB], [cB, top + 0.0021, cA], mossSeam);
      tri([-cA, top + 0.0021, cA], [-cB, top + 0.0021, cA], [-cA, top + 0.0021, cB], mossSeam);
      // Carved 8-petal botanical stone & aqua medallion
      for (let k = 0; k < 8; k++) {
        const a0 = (k * tau) / 8;
        const a1 = ((k + 1) * tau) / 8;
        quad(pt(a0, 0.44), pt(a1, 0.44), pt(a1, 0.56), pt(a0, 0.56), k % 2 ? course : ivory);
        finish = 6;
        tri(pt(0, 0, 0.0025), pt(a1, 0.20, 0.0025), pt(a0, 0.20, 0.0025), parts.glaze);
        finish = 0;
      }
    } else if (archStyle === 'obsidian_luxe') {
      // Imperial 8-point solid-gold Ishtar star & gilded geometric frame on dark basalt flagstones
      const radius = plazaInset - curb * 0.5;
      const bOut = radius * 0.96, bIn = radius * 0.86;
      finish = 5;
      quad([-bOut, top + 0.0018, -bOut], [-bOut, top + 0.0018, bOut], [bOut, top + 0.0018, bOut], [bOut, top + 0.0018, -bOut], parts.bronze);
      finish = 0;
      quad([-bIn, top + 0.0020, -bIn], [-bIn, top + 0.0020, bIn], [bIn, top + 0.0020, bIn], [bIn, top + 0.0020, -bIn], course);
      const pt = (a, r, dy = 0.0024) => [r * radius * Math.cos(a), top + dy, r * radius * Math.sin(a)];
      finish = 5;
      for (let k = 0; k < 8; k++) {
        const a = (k * tau) / 8;
        const step = tau / 16;
        tri(pt(0, 0), pt(a + step, 0.34), pt(a, 0.80), parts.bronze);
        tri(pt(0, 0), pt(a, 0.80), pt(a - step, 0.34), shade(parts.bronze, 0.86));
      }
      finish = 6;
      for (let k = 0; k < 8; k++) {
        const a0 = (k * tau) / 8, a1 = ((k + 1) * tau) / 8;
        tri(pt(0, 0, 0.0028), pt(a1, 0.18, 0.0028), pt(a0, 0.18, 0.0028), parts.glaze);
      }
      finish = 0;
    } else if (archStyle === 'golden_citadel') {
      // Nested concentric rotated diamond-and-square cloud-castle geometric mandala
      const radius = plazaInset - curb * 0.5;
      const sq = (r, dy, col) => quad([-r, top + dy, -r], [-r, top + dy, r], [r, top + dy, r], [r, top + dy, -r], col);
      const dm = (r, dy, col) => quad([0, top + dy, -r], [-r, top + dy, 0], [0, top + dy, r], [r, top + dy, 0], col);
      sq(radius * 0.94, 0.0016, course);
      dm(radius * 0.86, 0.0020, ivory);
      sq(radius * 0.52, 0.0024, trim);
      finish = 5;
      dm(radius * 0.34, 0.0028, parts.bronze);
      finish = 0;
    } else {
      // solar_lithic: Crisp classical sun-rosette mosaic medallion slightly elevated at top + 0.002
      const petals = 2*order.int(4,6);
      const radius = plazaInset - curb*.5;
      const step = tau/petals;
      const shoulder = step/2 - Math.asin(.006/(.49*radius));
      const point = (angle,r,dy=0.002) => [r*radius*Math.cos(angle),top+dy,r*radius*Math.sin(angle)];
      for (let k=0;k<petals;k++) {
        const a = step*k;
        const tip = point(a,.85), root = point(a,.18);
        tri(root,tip,point(a-shoulder,.49),trim);
        tri(root,point(a+shoulder,.49),tip,course);
        finish = 5;
        tri(point(0,0,0.0022),point(a+step,.145,0.0022),point(a,.145,0.0022),parts.bronze);
        finish = 0;
        const segments = Math.ceil(24/petals);
        for (let i=0;i<segments;i++) {
          const left=a+i*step/segments, right=left+step/segments;
          const isGlazeAccent = (k % 2 === 0) && (i === 0);
          if (isGlazeAccent) finish = 6;
          quad(point(left,.935),point(right,.935),point(right,1),point(left,1),isGlazeAccent ? parts.glaze : course);
          if (isGlazeAccent) finish = 0;
        }
      }
    }
  } else if (kind === 'grove') {
    // Subtly sculpted dark loamy soil bed (strictly <= top + 0.050 for zero plant-mesh intersections!)
    const soilCol = new THREE.Color(palette.soil);
    slab(0, top, 0, 1.00, 0.042, 1.00, soilCol, 0.003);
    slab(0, top + 0.042, 0, 0.84, 0.005, 0.84, shade(soilCol, 0.88), 0.002);
    slab(0, top + 0.045, 0, 0.56, 0.004, 0.56, shade(soilCol, 1.06), 0.001);
    // Double-beveled mitered stone planter rims preserving exact ±0.485 inner opening & bridge sill
    for (dir = 0; dir < 4; dir++) {
      if (!landings[dir]) {
        slab(0, top, 0.535, 0.98, 0.066, 0.09, course, 0.004);
        slab(0, top + 0.066, 0.535, 0.98, 0.022, 0.084, cap, 0.004);
      } else {
        const gap = bridgeDepth / 2;
        for (const end of [-0.49, 0.49]) {
          const start = Math.sign(end) * gap;
          const segLen = Math.abs(end - start);
          if (segLen > 0.004) {
            slab((start + end) / 2, top, 0.535, segLen, 0.066, 0.09, course, 0.004);
            slab((start + end) / 2, top + 0.066, 0.535, segLen, 0.022, 0.084, cap, 0.004);
          }
        }
        // Exact bridge landing sill flush to tile edge (preserves terraceAssembly bridge-sill invariant)
        slab(0, top, half - 0.1, bridgeDepth, 0.064, 0.2, cap, 0.004);
      }
      // Carved corner cap medallions styled per location (strictly within [0.486, 0.584], y <= top + 0.092)
      slab(0.535, top, 0.535, 0.094, 0.086, 0.094, cap, 0.004);
      if (archStyle === 'obsidian_luxe') {
        finish = 5;
        if (!landings[dir]) slab(0, top + 0.088, 0.535, 0.90, 0.005, 0.022, parts.bronze, 0.001);
        slab(0.535, top + 0.088, 0.535, 0.054, 0.004, 0.054, parts.bronze, 0.001);
        finish = 0;
      } else {
        finish = 6;
        slab(0.535, top + 0.087, 0.535, 0.050, 0.003, 0.050, parts.glaze, 0.001);
        finish = 5;
        slab(0.535, top + 0.089, 0.535, 0.022, 0.002, 0.022, parts.bronze, 0.001);
        finish = 0;
      }
    }
    dir=2;
    // Keep hero flowers & date palms cleanly framed without blocking wire-cage fences!
    if (!occupied) {
      palm(-0.25,0.18,rng.range(0.75,1.15));
      palm(0.22,-0.18,rng.range(1.12,1.55));
    }
    const green = new THREE.Color(palette.palmLeaf);
    const moisture = tile.irrigation;
    const shoots = Math.round((occupied ? .48 : 1)*(14+28*moisture));
    finish = 3;
    for (let i=0;i<shoots;i++) {
      const angle = detail.next()*tau;
      const r = detail.range(occupied ? 0.30 : 0.06,0.46);
      const u = r*Math.sin(angle), v = r*Math.cos(angle);
      const vigor = detail.range(0.10,0.26)*(0.55+moisture*0.68);
      const tint = green.clone().lerp(trim,(1-moisture)*detail.range(0.2,0.65));
      for (let j=0, blades=detail.int(3,5);j<blades;j++) {
        const a = angle+j*2.4, h = vigor*detail.range(0.65,1.2);
        const bend = Math.min(.72*h, .48-r);
        const point = (t,w) => [u+Math.sin(a)*bend*t*t+w*Math.cos(a),
          top+0.05+h*t, v+Math.cos(a)*bend*t*t-w*Math.sin(a)];
        const blade = shade(tint,detail.range(0.6,1.5));
        quad(point(0,-0.016),point(0,0.016),point(.58,.011),point(.58,-.011),blade);
        tri(point(.58,-.011),point(.58,.011),point(1,0),blade);
      }
    }
    finish = 0;
  } else if (stair && !(handledByVoxel3D && isStairSurface)) {
    dir=tile.facing;
    const back=neighbors[(dir+2)%4];

    const rises = back && back.elevation>elevation;
    const rise = rises ? (back.elevation-elevation)*TIER_HEIGHT : 0;
    const base = top;
    const start = -half;
    const steps=Math.max(2,Math.round(rise/0.11));
    for (let i=0;i<steps;i++) {
      const run=TILE_SIZE/steps;
      const h=rise*(1-i/steps);
      const zCenter = start + (i + 0.5) * run;
      // Recessed stone riser body + crisp overhanging bullnose stone tread (strictly within ±half)
      const bodyH = Math.max(0.004, h - 0.018);
      slab(0, base + 0.004, zCenter, 0.86, bodyH, run - 0.004, i % 2 ? stone : shade(course, 0.88), 0.003);
      const treadD = run + 0.006;
      const treadZ = Math.min(half - treadD * 0.5, zCenter + 0.004);
      slab(0, base + bodyH + 0.004, treadZ, 0.89, 0.024, treadD, i % 2 ? cap : ivory, 0.004);
    }
    for(const s of [-1,1]) {
      const u=s*0.50;
      const line=(t,off,dy)=>[u+off,base+rise*(1-t)+dy,start+t*TILE_SIZE];
      const bot=(t,off)=>[u+off,base-0.01,start+t*TILE_SIZE];
      // Grounded spandrel side stringer walls, sloped ivory coping rail, and vertical end-caps
      quad(bot(0,-0.08),bot(1,-0.08),line(1,-0.08,0.145),line(0,-0.08,0.145),shade(course,0.90));
      quad(bot(1,0.08),bot(0,0.08),line(0,0.08,0.145),line(1,0.08,0.145),course);
      quad(line(0,-0.085,0.145),line(1,-0.085,0.145),line(1,0.085,0.145),line(0,0.085,0.145),ivory);
      quad(bot(0,0.08),bot(0,-0.08),line(0,-0.08,0.145),line(0,0.08,0.145),shade(course,0.85));
      quad(bot(1,-0.08),bot(1,0.08),line(1,0.08,0.145),line(1,-0.08,0.145),shade(course,0.85));
      // Carved stone & bronze-capped newel posts at top and bottom landings (strictly within collider)
      for (const [tz, yNewel] of [[start + 0.075, base + rise], [start + TILE_SIZE - 0.075, base]]) {
        slab(u, yNewel + 0.125, tz, 0.16, 0.032, 0.13, cap, 0.003);
        finish = 5;
        slab(u, yNewel + 0.158, tz, 0.085, 0.014, 0.075, parts.bronze, 0.002);
        finish = 0;
      }
    }
  }
  if (pool || channel || kind === 'shrine') {
    const spring = kind === 'shrine';
    const w = pool ? half : spring ? springRadius : channelRadius;
    const y = waterHeight(tile);
    const submerge = tile.waterFlow > 0 ? 1 : 0;
    const wetTop = y - 0.002; // strictly below waterHeight(tile) so underwater caustics stay submerged
    const tileSpillways = selectEdgeSpillways(world).filter((s) => s.tileIndex === tile.index);
    const ports = tile.waterConnections;
    // Sculpted submerged basin stonework (marked surface.y = 1.0 on finish = 0 for live underwater caustics)
    if (pool) {
      dir = 2;
      const bedY = floor - 0.044;
      const wetSand = shade(stone, 0.66);
      const wetAshlar = shade(course, 0.60);
      const wetBronze = shade(parts.bronze, 0.72);
      const wetGlaze = shade(parts.glaze, 0.86);
      // Submerged wet sandstone basin floor reaching open canal seams cleanly, inset on closed curbs
      const pN = ports[0] ? half : half - curb;
      const pE = ports[1] ? half : half - curb;
      const pS = ports[2] ? half : half - curb;
      const pW = ports[3] ? half : half - curb;
      wetStone = submerge;
      slab((pE - pW) * 0.5, bedY - 0.002, (pS - pN) * 0.5, pE + pW, 0.005, pS + pN, wetAshlar, 0.001);
      // Warm wet sandstone geometric border frame
      slab(0, bedY + 0.001, 0, TILE_SIZE - 0.16, 0.004, TILE_SIZE - 0.16, wetSand, 0.002);
      wetStone = 0;
      finish = 6;
      for (let pd = 0; pd < 4; pd++) {
        dir = pd;
        slab(0, bedY + 0.004, 0.42, 0.90, 0.004, 0.064, wetGlaze, 0.001);
      }
      dir = 2;
      // Central 8-point Babylonian submerged star mosaic medallion on the sunken pool floor
      const medR = 0.27;
      const mp = (ang, rad, dy = 0.008) => [rad * Math.cos(ang), bedY + dy, rad * Math.sin(ang)];
      for (let k = 0; k < 8; k++) {
        const a = (k * tau) / 8;
        const aPrev = a - tau / 16;
        const aNext = a + tau / 16;
        tri(mp(0, 0), mp(aPrev, medR * 0.44), mp(a, medR), wetGlaze);
        tri(mp(0, 0), mp(a, medR), mp(aNext, medR * 0.44), shade(wetGlaze, 0.84));
        finish = 0;
        wetStone = submerge;
        tri(mp(aPrev, medR * 0.44), mp(aNext, medR * 0.44), mp(a, medR * 0.18), wetSand);
        wetStone = 0;
        finish = 6;
      }
      finish = 5;
      for (let k = 0; k < 8; k++) {
        const a0 = (k * tau) / 8;
        const a1 = ((k + 1) * tau) / 8;
        tri(mp(0, 0, 0.010), mp(a1, 0.065, 0.010), mp(a0, 0.065, 0.010), wetBronze);
      }
      finish = 0;
    }
    // Each quadrant owns its corner. Open arms share a fixed throat width
    // across plots, while the central crossing stays clear of masonry.
    if (channel) {
      const reach = half-w;
      const middle = (half+w)/2;
      const bedY = floor - 0.028;
      // Wet dressed stone trough flagstones (caustics-enabled) + glazed turquoise center runner inlay
      dir = 2;
      wetStone = submerge;
      slab(0, bedY, 0, w * 1.98, 0.006, w * 1.98, shade(course, 0.58), 0.002);
      wetStone = 0;
      finish = 6;
      slab(0, bedY + 0.006, 0, w * 0.64, 0.004, w * 0.64, shade(parts.glaze, 0.82), 0.001);
      finish = 0;
      const wetCheekH = Math.max(0.02, wetTop - bedY);
      const dampCheekH = Math.max(0.006, (top - 0.024) - wetTop);
      for (dir=0;dir<4;dir++) {
        // Seat channel corner masonry flush onto the basin bed slab (floor - 0.032..top + 0.004)
        slab(middle,floor-.032,middle,reach,.172,reach,stone,.004);
        // Submerged wet inner channel cheek liners (below waterHeight -> live caustics) + dry damp top band
        wetStone = submerge;
        slab(w + 0.008, bedY, middle, 0.018, wetCheekH, reach - 0.004, shade(course, 0.52), 0.002);
        slab(middle, bedY, w + 0.008, reach - 0.004, wetCheekH, 0.018, shade(course, 0.52), 0.002);
        wetStone = 0;
        slab(w + 0.008, wetTop, middle, 0.018, dampCheekH, reach - 0.004, shade(course, 0.58), 0.001);
        slab(middle, wetTop, w + 0.008, reach - 0.004, dampCheekH, 0.018, shade(course, 0.58), 0.001);
        if (!tile.waterConnections[dir] || !tile.waterConnections[(dir+3)%4]) continue;
        // Sleek flush chamfered stone corner coping cap with recessed bronze & glazed tile inlay
        slab(middle, top, middle, reach - 0.008, 0.074, reach - 0.008, course, 0.005);
        slab(middle, top + 0.076, middle, reach - 0.024, 0.028, reach - 0.024, cap, 0.008);
        finish = 5;
        slab(middle, top + 0.108, middle, reach * 0.48, 0.007, reach * 0.48, parts.bronze, 0.002);
        finish = 6;
        slab(middle, top + 0.114, middle, reach * 0.34, 0.005, reach * 0.34, parts.glaze, 0.001);
        finish = 0;
      }
    }
    const crossing = hasBridge(world,tile);
    if (crossing) {
      dir = ports[0] ? 0 : 1;
      parts.bridge(top+.004,2*(w+curb*.7),bridgeDepth);
    }
    // Each corner belongs to the higher of its two runs. For equal runs
    // the clockwise edge owns the corner. Open ports never claim a corner.
    const rims = neighbors.map((bank, face) => {
      if (spring) return 0;
      if (ports[face]) return pool && portTargets[face] && portTargets[face].blockType !== 'canal' ? 2 : 0;
      if (bank?.elevation === elevation && !tileSpillways.some(s => s.dir === face)) return 1;
      return 2;
    });
    function rimBounds(face) {
      const level = rims[face];
      return [
        -half + (rims[(face+1)%4] >= level ? curb : 0),
         half - (rims[(face+3)%4] > level ? curb : 0),
      ];
    }
    function waterRim(a,b,base) {
      if (b-a < .004) return;
      const mid = (a+b)/2;
      if (rims[dir] === 1) {
        // Channel masonry already reaches the walking surface. A basin
        // needs a flush sill to retain the water at a shared plaza edge.
        if (pool) slab(mid,base,half-curb/2,b-a,top-base-.004,curb,cap,.004);
        return;
      }
      slab(mid,base,half-curb/2,b-a,top+.070-base,curb,stone,.004);
      slab(mid,top+.074,half-curb/2,b-a,.022,curb,cap,.004);
    }
    dir=2;
    if (!spring) {
      waterPlane(channelRadius,-channelRadius,channelRadius,y,null,channelRadius,{
        innerFlow: centerFlow, outerFlow: centerFlow,
        innerSideEdge: channel ? 0.42 : 0, outerSideEdge: channel ? 0.42 : 0, endEdge: 0,
      });
    }
    for(dir=0;dir<4;dir++) {
      const target = portTargets[dir];
      const [rimStart,rimEnd] = rimBounds(dir);
      const spill = tileSpillways.find((s) => s.dir === dir);
      if (pool) {
        const isClosed = !ports[dir];
        const isCheek = !isClosed && target && target.blockType !== 'canal';
        waterPlane(channelRadius, channelRadius, half, y, ports[dir] ? target : null, half, {
          innerFlow: centerFlow,
          outerFlow: isClosed ? [centerFlow[0] * 0.4, centerFlow[1] * 0.4] : portFlows[dir],
          innerSideEdge: 0,
          outerSideEdge: isCheek ? 0.92 : 0,
          endEdge: isClosed && !spill ? 1 : 0,
        });
      }
      if (!ports[dir]) {
        if (spring) {
          if (spill) {
            // Compact bronze-rimmed outer sky-spillway spout on a perimeter shrine face
            const nw = Math.min(springRadius * 0.85, Math.max(0.072, spill.width * 0.52));
            const spoutY = top + springLevel - 0.022;
            const cd = CARDINAL_DIRS[dir];
            waterPlane(nw * 0.90, 0.24, half, top + springLevel, null, nw * 0.90, {
              innerFlow: [cd.dx * 1.0, cd.dz * 1.0], outerFlow: [cd.dx * 1.2, cd.dz * 1.2],
              innerSideEdge: 1, outerSideEdge: 1, endEdge: 0,
            });
            wetStone = submerge;
            slab(0, spoutY - 0.016, 0.45, nw * 2.0, 0.016, 0.42, shade(course, 0.54), 0.002);
            wetStone = 0;
            finish = 5;
            slab(0, spoutY, half - 0.028, nw * 2.04, 0.014, 0.056, parts.bronze, 0.002);
            for (const side of [-1, 1]) {
              slab(side * (nw + 0.014), spoutY, 0.53, 0.028, 0.044, 0.26, parts.bronze, 0.002);
            }
            finish = 0;
          }
          continue;
        }
        const base = pool ? floor - 0.046 : top;
        if (spill && !crossing) {
          // Carved bronze-rimmed outer sky-spillway notch matching `collectEdgeSpillways(world)`!
          const nw = Math.min(channelRadius * 0.72, Math.max(0.074, spill.width * 0.52));
          const cd = CARDINAL_DIRS[dir];
          if (channel) {
            const runLen = half - w;
            const runMid = (half + w) * 0.5;
            const sideW = Math.max(0.01, w - nw);
            for (const side of [-1, 1]) {
              const su = side * (nw + sideW * 0.5);
              slab(su, floor - 0.032, runMid, sideW, 0.172, runLen, stone, 0.004);
              // Submerged wet side cheeks flanking the overflow runnel
              wetStone = submerge;
              slab(side * (nw + 0.007), floor - 0.028, runMid, 0.014, Math.max(0.02, wetTop - (floor - 0.028)), runLen - 0.004, shade(course, 0.50), 0.002);
              wetStone = 0;
            }
            // Submerged wet stone runnel bed + water stream leading to the outer sky lip
            wetStone = submerge;
            slab(0, floor - 0.028, runMid, nw * 2.0, 0.008, runLen, shade(stone, 0.62), 0.002);
            wetStone = 0;
            waterPlane(nw * 0.92, w, half, y, null, nw * 0.92, {
              innerFlow: centerFlow, outerFlow: [cd.dx * 1.15, cd.dz * 1.15],
              innerSideEdge: 1, outerSideEdge: 1, endEdge: 0,
            });
          } else if (pool) {
            // Split submerged wet inner canal liner around the spillway notch
            const wetH = Math.max(0.02, wetTop - base);
            const dampH = Math.max(0.006, (top - 0.022) - wetTop);
            const leftLim = -(half - curb);
            const rightLim = half - curb;
            for (const [uA, uB] of [[leftLim, -nw], [nw, rightLim]]) {
              const segLen = uB - uA;
              if (segLen <= 0.008) continue;
              const uMid = (uA + uB) * 0.5;
              wetStone = submerge;
              slab(uMid, base, half - curb - 0.009, segLen, wetH, 0.018, shade(course, 0.52), 0.002);
              wetStone = 0;
              slab(uMid, wetTop, half - curb - 0.009, segLen, dampH, 0.018, shade(course, 0.58), 0.001);
            }
          }
          // Split outer stone curb cleanly left & right of the bronze-rimmed sky-spillway notch
          waterRim(rimStart,-nw-.024,base);
          waterRim(nw+.024,rimEnd,base);
          // Submerged stone spillway sill + crisp U-shaped burnished bronze spout lip (strictly <= ±half)
          const sillTop = y - 0.018;
          const sillBase = pool ? floor - 0.046 : floor - 0.032;
          wetStone = submerge;
          slab(0, sillBase, half - curb * 0.50, nw * 2.04, Math.max(0.016, sillTop - sillBase), curb * 0.96, shade(course, 0.58), 0.003);
          wetStone = 0;
          finish = 5;
          slab(0, sillTop, half - curb * 0.48, nw * 2.04, 0.014, curb * 0.96, parts.bronze, 0.002);
          for (const side of [-1, 1]) {
            slab(side * (nw + 0.012), sillTop, half - curb * 0.48, 0.024, (top + 0.096) - sillTop, curb * 0.96, parts.bronze, 0.002);
          }
          finish = 0;
          continue;
        }
        if (channel) {
          slab(0,floor-.032,(half+w)/2,w*2,.172,half-w,stone,.004);
          // Submerged wet stone liner facing into the closed channel end (below waterHeight -> live caustics)
          const wetEndH = Math.max(0.02, wetTop - (floor - 0.028));
          const dampEndH = Math.max(0.006, (top - 0.024) - wetTop);
          wetStone = submerge;
          slab(0, floor - 0.028, w + 0.008, w * 2, wetEndH, 0.018, shade(course, 0.50), 0.002);
          wetStone = 0;
          slab(0, wetTop, w + 0.008, w * 2, dampEndH, 0.018, shade(course, 0.58), 0.001);
        }
        if (pool) {
          // Submerged wet inner ashlar basin liner along closed canal walls (strictly below waterHeight)
          const wetPoolH = Math.max(0.02, wetTop - base);
          const dampPoolH = Math.max(0.006, (top - 0.022) - wetTop);
          wetStone = submerge;
          slab(0, base, half - curb - 0.009, TILE_SIZE - curb * 2, wetPoolH, 0.018, shade(course, 0.52), 0.002);
          wetStone = 0;
          slab(0, wetTop, half - curb - 0.009, TILE_SIZE - curb * 2, dampPoolH, 0.018, shade(course, 0.58), 0.001);
        }
        if (crossing) {
          const gap = bridgeDepth/2+curb*.4;
          waterRim(rimStart,-gap,base);
          waterRim(gap,rimEnd,base);
        } else {
          waterRim(rimStart,rimEnd,base);
        }
        continue;
      }
      if (!target) continue;
      if (channel) {
        // Wet dressed stone arm pavers (caustics-enabled) + glazed center runner tile on the submerged trough bed
        const armLen = half - w;
        const armMid = (half + w) * 0.5;
        wetStone = submerge;
        slab(0, floor - 0.028, armMid, w * 1.98, 0.006, armLen, shade(stone, 0.64), 0.002);
        wetStone = 0;
        finish = 6;
        slab(0, floor - 0.022, armMid, w * 0.42, 0.004, armLen - 0.02, shade(parts.glaze, 0.82), 0.001);
        finish = 0;
        waterPlane(w, w, half, y, target, w, {
          innerFlow: centerFlow, outerFlow: portFlows[dir],
          innerSideEdge: 1, outerSideEdge: 1, endEdge: 0,
        });
      }
      if (pool && target.blockType !== 'canal') {

        const wetCheekH = Math.max(0.02, wetTop - (floor - 0.046));
        for (const side of [-1, 1]) {
          const len = (side === -1 ? -rimStart : rimEnd) - channelRadius;
          if (len <= 0.004) continue;
          const uCenter = side === -1
            ? -(channelRadius + len * 0.5)
            : (channelRadius + len * 0.5);
          waterRim(uCenter-len/2,uCenter+len/2,floor-.046);
          // Submerged inner cheek wall liner below waterHeight for live caustics
          wetStone = submerge;
          slab(uCenter, floor - 0.046, half - curb - 0.009, Math.max(0.01, len - 0.004), wetCheekH, 0.018, shade(course, 0.52), 0.002);
          wetStone = 0;
        }
      }
      const drop = y - waterHeight(target);
      if (!tile.waterFlow || drop < .001) continue;
      const width = Math.min(w,target.blockType === 'shrine' ? springRadius : target.blockType === 'canal' ? half - curb : channelRadius);
      if (channel || pool) {
        // Dressed submerged stone spillway weir sill (caustics-enabled) + burnished bronze lip step
        const weirBase = pool ? floor - 0.046 : floor - 0.032;
        wetStone = submerge;
        slab(0, weirBase, half - 0.034, width * 2, (top - 0.056) - weirBase, 0.068, shade(course, 0.62), 0.004);
        wetStone = 0;
        finish = 5;
        slab(0, top - 0.056, half - 0.022, width * 1.96, 0.011, 0.042, parts.bronze, 0.002);
        finish = 0;
      }
      if (!skipWater) {
        const run = fallRun(drop);
        const cd = CARDINAL_DIRS[dir];
        const point=(side,t)=>[side*width*(1-.09*t),y-drop*t*t,half+run*t,t*t,side,cd.dx*1.4,cd.dz*1.4];
        finish = 2;
        const segments = Math.max(8, Math.ceil(7*Math.sqrt(drop/TIER_HEIGHT)));
        for(let i=0;i<segments;i++) {
          const a=i/segments, b=(i+1)/segments;
          quad(point(-1,a),point(-1,b),point(1,b),point(1,a),water);
        }
        finish = 0;
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geo.setAttribute('surface',new THREE.Float32BufferAttribute(surface,3));
  geo.setAttribute('flow',new THREE.Float32BufferAttribute(flow,2));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.tileIndex=tile.index;
  return mesh;
}
