import { DeterministicRng } from '../flower/determinism.js';
import { CARDINAL_DIRS } from './wfcGenerator.js';

// Shared physical-to-world scale for garden specimens and architectural colliders.
export const PLANT_WORLD_SCALE = 0.56;

const TILE_SIZE = 1.32;
const TIER_HEIGHT = 0.94;
const BASE_FOUNDATION = 0.52;
const HALF_TILE = TILE_SIZE * 0.5;
const CURB = TILE_SIZE * 0.09;
const CHANNEL_RADIUS = TILE_SIZE * 0.235;
const BRIDGE_DEPTH = CHANNEL_RADIUS * 1.4;
const MAX_ENV_BOXES = 48;
const SKIN_PAD_WORLD = 0.024;

function getNeighbor(world, tile, { dx, dz }) {
  const x = tile.x + dx;
  const z = tile.z + dz;
  if (x < 0 || z < 0 || x >= world.size || z >= world.size) return null;
  const n = world.tiles[z * world.size + x];
  return n?.unlocked ? n : null;
}

function hasBridgeOnTile(world, tile) {
  if (!tile?.waterFlow || (tile.blockType !== 'aqueduct' && tile.blockType !== 'sluice')) return false;
  const ports = tile.waterConnections;
  if (ports[0] !== ports[2] || ports[1] !== ports[3] || ports[0] === ports[1]) return false;
  return CARDINAL_DIRS.every((d) => {
    if (ports[d.dir]) return true;
    const bank = getNeighbor(world, tile, d);
    return bank?.elevation === tile.elevation && ['plaza', 'grove', 'pavilion'].includes(bank.blockType);
  });
}

function computeCourtJoinHeight(seed) {
  const order = new DeterministicRng('spans:' + seed);
  order.range(0.48, 0.63);
  order.range(0.42, 0.78);
  order.range(0.25, 0.42);
  order.range(0.035, 0.12);
  order.range(0.115, 0.19);
  return order.range(0.88, 1.14);
}

// Rotates parcel-local [uMin..uMax, vMin..vMax] (where +Z points along `dir`) into world XZ bounds.
function pushOrientedBox(rawBoxes, cx, cz, dir, uMin, uMax, yMin, yMax, vMin, vMax, allowBottom, distBias = 0) {
  const { dx, dz } = CARDINAL_DIRS[dir & 3];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const u of [uMin, uMax]) {
    for (const v of [vMin, vMax]) {
      const wx = cx + u * dz + v * dx;
      const wz = cz + v * dz - u * dx;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
  }
  const midX = 0.5 * (minX + maxX);
  const midZ = 0.5 * (minZ + maxZ);
  rawBoxes.push({
    minX: minX - SKIN_PAD_WORLD,
    minY: yMin - (allowBottom ? SKIN_PAD_WORLD : 0),
    minZ: minZ - SKIN_PAD_WORLD,
    maxX: maxX + SKIN_PAD_WORLD,
    maxY: yMax + SKIN_PAD_WORLD,
    maxZ: maxZ + SKIN_PAD_WORLD,
    allowBottom: allowBottom ? 1 : 0,
    distSq: midX * midX + midZ * midZ + distBias,
  });
}

function pushWorldBox(rawBoxes, minX, minY, minZ, maxX, maxY, maxZ, allowBottom, distSq) {
  rawBoxes.push({
    minX: minX - SKIN_PAD_WORLD,
    minY: minY - (allowBottom ? SKIN_PAD_WORLD : 0),
    minZ: minZ - SKIN_PAD_WORLD,
    maxX: maxX + SKIN_PAD_WORLD,
    maxY: maxY + SKIN_PAD_WORLD,
    maxZ: maxZ + SKIN_PAD_WORLD,
    allowBottom: allowBottom ? 1 : 0,
    distSq,
  });
}

/**
 * Builds deterministic AABB colliders (in the specimen's local simulation coordinate frame)
 * covering the grove's own 1.32x1.32 stone foundation, planter curbs, and lattice screens,
 * plus surrounding 5x5 terrace foundations, channel curbs, temple shrines, colonnade pavilions,
 * gilded pillars, stairways, and bridges.
 */
export function buildGroveEnvironmentColliders(world, tileIndex) {
  const grove = world?.tiles?.[tileIndex];
  if (!grove || !grove.unlocked) {
    return { groundFloorY: -1.45, boxes: new Float32Array(0), count: 0, safeRadius: 0.36 };
  }

  const invScale = 1 / PLANT_WORLD_SCALE;
  const gTop = BASE_FOUNDATION + grove.elevation * TIER_HEIGHT;
  const gOriginY = gTop + 0.06;
  const groundFloorY = (0.024 - gOriginY) * invScale;

  const joinHeight = computeCourtJoinHeight(world.seed);
  const rawBoxes = [];

  // 1. Grove's own solid 1.32x1.32 stone masonry block & soil deck (prevents sinking through own terrace!)
  // Soil top is gTop + 0.05; with SKIN_PAD_WORLD (0.024) this holds vertices at >= gTop + 0.074 (sim y >= 0.025).
  pushWorldBox(
    rawBoxes,
    -HALF_TILE,
    -0.6,
    -HALF_TILE,
    HALF_TILE,
    gTop + 0.052,
    HALF_TILE,
    false,
    0,
  );

  // 2. Grove's 4 raised stone planter curbs, outer exposed parapets, and seeded lattice screens.
  const groveNeighbors = CARDINAL_DIRS.map((d) => getNeighbor(world, grove, d));
  const groveLandings = groveNeighbors.map(
    (nb, i) => hasBridgeOnTile(world, nb) && !nb.waterConnections[(i + 2) % 4],
  );
  const groveSpans = new DeterministicRng('frame:' + world.seed + ':' + grove.index);
  const safeRadiusWorld = 0.44;

  for (let dir = 0; dir < 4; dir++) {
    const n = groveNeighbors[dir];
    const exposedParapet = !grove.waterConnections[dir] && (!n || (n.elevation < grove.elevation && n.blockType !== 'stair'));
    const outerV = exposedParapet ? HALF_TILE : 0.585;
    const curbTop = exposedParapet ? gTop + 0.098 : gTop + 0.092;

    if (!groveLandings[dir]) {
      pushOrientedBox(rawBoxes, 0, 0, dir, -0.64, 0.64, gTop, curbTop, 0.485, outerV, false, 0.01);
    } else {
      const gap = BRIDGE_DEPTH * 0.5;
      pushOrientedBox(rawBoxes, 0, 0, dir, -0.58, -gap, gTop, curbTop, 0.485, outerV, false, 0.01);
      pushOrientedBox(rawBoxes, 0, 0, dir, gap, 0.58, gTop, curbTop, 0.485, outerV, false, 0.01);
      pushOrientedBox(rawBoxes, 0, 0, dir, -gap, gap, gTop, gTop + 0.066, HALF_TILE - 0.2, HALF_TILE, false, 0.01);
    }

    if (!n || n.elevation >= grove.elevation || n.blockType === 'stair' || !groveSpans.chance(0.5)) continue;
    const screenH = groveSpans.range(0.21, 0.41);
    pushOrientedBox(
      rawBoxes,
      0,
      0,
      dir,
      -0.51,
      0.51,
      gTop + 0.06,
      gTop + 0.125 + screenH,
      0.505,
      0.575,
      false,
      0.02,
    );
  }

  // 3. Surrounding 5x5 unlocked parcels: masonry walls, channel curbs, and superstructures.
  for (let dzTile = -2; dzTile <= 2; dzTile++) {
    for (let dxTile = -2; dxTile <= 2; dxTile++) {
      if (dxTile === 0 && dzTile === 0) continue;
      const nx = grove.x + dxTile;
      const nz = grove.z + dzTile;
      if (nx < 0 || nz < 0 || nx >= world.size || nz >= world.size) continue;
      const tile = world.tiles[nz * world.size + nx];
      if (!tile?.unlocked) continue;

      const cx = dxTile * TILE_SIZE;
      const cz = dzTile * TILE_SIZE;
      const distSq = cx * cx + cz * cz;
      const kind = tile.blockType;
      const nTop = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT;
      const isPool = kind === 'canal';
      const isChannel = kind === 'aqueduct' || kind === 'sluice';
      const isWater = isPool || isChannel;
      const deckTop = nTop + (isWater ? -0.035 : kind === 'grove' ? 0.052 : 0.02);

      // Solid terrace masonry foundation block
      pushWorldBox(
        rawBoxes,
        cx - HALF_TILE,
        -0.6,
        cz - HALF_TILE,
        cx + HALF_TILE,
        deckTop,
        cz + HALF_TILE,
        false,
        distSq,
      );

      const neighbors = CARDINAL_DIRS.map((d) => getNeighbor(world, tile, d));

      // Raised perimeter curbs on adjacent 3x3 parcels so drooping branches drape over stone rims
      if (Math.abs(dxTile) <= 1 && Math.abs(dzTile) <= 1) {
        if (isWater) {
          // Closed channel/pool stone bank curbs (nTop + 0.12)
          for (let dir = 0; dir < 4; dir++) {
            if (tile.waterConnections[dir]) continue;
            pushOrientedBox(rawBoxes, cx, cz, dir, -HALF_TILE, HALF_TILE, nTop - 0.14, nTop + 0.122, HALF_TILE - CURB, HALF_TILE, false);
          }
          // Aqueduct & sluice corner masonry piers / bollards
          if (isChannel) {
            const reach = HALF_TILE - CHANNEL_RADIUS;
            const mid = (HALF_TILE + CHANNEL_RADIUS) * 0.5;
            for (let dir = 0; dir < 4; dir++) {
              const hasBollard = tile.waterConnections[dir] && tile.waterConnections[(dir + 3) % 4];
              const pierTop = hasBollard ? nTop + 0.235 : nTop + 0.065;
              pushOrientedBox(
                rawBoxes,
                cx,
                cz,
                dir,
                mid - reach * 0.5,
                mid + reach * 0.5,
                nTop - 0.14,
                pierTop,
                mid - reach * 0.5,
                mid + reach * 0.5,
                false,
              );
            }
          }
        } else if (kind === 'grove') {
          for (let dir = 0; dir < 4; dir++) {
            pushOrientedBox(rawBoxes, cx, cz, dir, -0.58, 0.58, nTop, nTop + 0.095, 0.485, HALF_TILE, false);
          }
        } else if (kind !== 'stair') {
          for (let dir = 0; dir < 4; dir++) {
            const nb = neighbors[dir];
            const exposed = !tile.waterConnections[dir] && (!nb || (nb.elevation < tile.elevation && nb.blockType !== 'stair'));
            if (exposed) {
              pushOrientedBox(rawBoxes, cx, cz, dir, -HALF_TILE, HALF_TILE, nTop, nTop + 0.098, HALF_TILE - CURB, HALF_TILE, false);
            }
          }
        }
      }

      if (kind === 'shrine' || kind === 'pavilion') {
        const temple = kind === 'shrine';
        const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);
        const spans = new DeterministicRng('frame:' + world.seed + ':' + tile.index);
        const links = neighbors.map((nb) => nb?.elevation === tile.elevation && nb.blockType === kind);
        const joinedHall = !temple && links.some(Boolean);
        const roofType = joinedHall ? 'terrace' : spans.pick(temple ? ['vault', 'terrace'] : ['vault', 'awning', 'terrace']);

        const h = temple ? detail.range(0.98, 1.28) : joinHeight;
        const roofY = nTop + h + 0.12;
        const roofTop = roofY + (roofType === 'awning' ? 0.20 : temple ? 0.54 : 0.42);
        const bodyHalf = temple ? 0.625 : 0.61;

        // Solid architectural envelope from plinth through colonnade/sanctum to roof crest
        // so branches wrap around sacred shrines and pavilions without poking through columns or roofs.
        pushWorldBox(
          rawBoxes,
          cx - bodyHalf,
          nTop,
          cz - bodyHalf,
          cx + bodyHalf,
          roofTop,
          cz + bodyHalf,
          false,
          distSq - 0.05,
        );
      } else if (kind === 'apiary') {
        pushWorldBox(rawBoxes, cx - 0.40, nTop, cz - 0.40, cx + 0.40, nTop + 0.80, cz + 0.40, false, distSq);
      } else if (kind === 'pillar') {
        const detail = new DeterministicRng('pillar:' + world.seed + ':' + tile.index);
        const links = neighbors.map((nb) => nb?.elevation === tile.elevation && nb.blockType === 'pillar');
        const hasLink = links.some(Boolean);
        const shaft = hasLink ? joinHeight : detail.range(0.76, 1.46);
        const colR = detail.range(0.106, 0.156) * 1.6 + 0.02;

        pushWorldBox(rawBoxes, cx - 0.28, nTop, cz - 0.28, cx + 0.28, nTop + 0.115, cz + 0.28, false, distSq);
        pushWorldBox(
          rawBoxes,
          cx - colR,
          nTop + 0.10,
          cz - colR,
          cx + colR,
          nTop + shaft + (hasLink ? 0.45 : 0.33),
          cz + colR,
          false,
          distSq,
        );
        for (let dir = 0; dir < 4; dir++) {
          if (!links[dir]) continue;
          pushOrientedBox(rawBoxes, cx, cz, dir, -0.16, 0.16, nTop + 0.12 + shaft, nTop + 0.26 + shaft, 0, HALF_TILE, true);
        }
      } else if (kind === 'stair') {
        const back = getNeighbor(world, tile, CARDINAL_DIRS[(tile.facing + 2) % 4]);
        const rise = back && back.elevation > tile.elevation ? (back.elevation - tile.elevation) * TIER_HEIGHT : 0;
        if (rise > 0.01) {
          for (let s = 0; s < 5; s++) {
            const v0 = -HALF_TILE + (s / 5) * TILE_SIZE;
            const v1 = -HALF_TILE + ((s + 1) / 5) * TILE_SIZE;
            const stepTop = nTop + rise * (1 - s / 5) + 0.17;
            pushOrientedBox(rawBoxes, cx, cz, tile.facing, -0.60, 0.60, nTop, stepTop, v0, v1, false);
          }
        }
      }

      if (hasBridgeOnTile(world, tile)) {
        const bridgeDir = tile.waterConnections[0] ? 0 : 1;
        const spanHalf = CHANNEL_RADIUS + CURB * 0.75;
        pushOrientedBox(
          rawBoxes,
          cx,
          cz,
          bridgeDir,
          -spanHalf,
          spanHalf,
          nTop,
          nTop + BRIDGE_DEPTH * 0.52,
          -BRIDGE_DEPTH * 0.52,
          BRIDGE_DEPTH * 0.52,
          true,
        );
      }
    }
  }

  rawBoxes.sort((a, b) => a.distSq - b.distSq);
  const count = Math.min(MAX_ENV_BOXES, rawBoxes.length);
  const boxes = new Float32Array(count * 7);
  for (let i = 0; i < count; i++) {
    const b = rawBoxes[i];
    const o = i * 7;
    boxes[o] = b.minX * invScale;
    boxes[o + 1] = (b.minY - gOriginY) * invScale;
    boxes[o + 2] = b.minZ * invScale;
    boxes[o + 3] = b.maxX * invScale;
    boxes[o + 4] = (b.maxY - gOriginY) * invScale;
    boxes[o + 5] = b.maxZ * invScale;
    boxes[o + 6] = b.allowBottom;
  }

  return {
    groundFloorY,
    boxes,
    count,
    safeRadius: safeRadiusWorld * invScale,
  };
}
