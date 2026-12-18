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
const SKIN_PAD_WORLD = 0.022;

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

function computeCourtBayWidth(seed) {
  const order = new DeterministicRng('order:' + seed);
  order.int(6, 9);
  order.range(0.69, 0.94);
  return order.range(0.47, 0.96);
}

// Rotates parcel-local [uMin..uMax, vMin..vMax] (where +Z points along `dir`) into world XZ bounds.
function pushOrientedBox(rawBoxes, cx, cz, dir, uMin, uMax, yMin, yMax, vMin, vMax, allowBottom) {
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
  rawBoxes.push({
    minX: minX - SKIN_PAD_WORLD,
    minY: yMin - SKIN_PAD_WORLD,
    minZ: minZ - SKIN_PAD_WORLD,
    maxX: maxX + SKIN_PAD_WORLD,
    maxY: yMax + SKIN_PAD_WORLD,
    maxZ: maxZ + SKIN_PAD_WORLD,
    allowBottom: allowBottom ? 1 : 0,
    distSq: cx * cx + cz * cz,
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
 * for surrounding terrace retaining walls, lower landing decks, grove lattice screens,
 * temple shrines, colonnade pavilions, pillars, and stairways around `tileIndex`.
 */
export function buildGroveEnvironmentColliders(world, tileIndex) {
  const grove = world?.tiles?.[tileIndex];
  if (!grove || !grove.unlocked) {
    return { groundFloorY: -1.45, boxes: new Float32Array(0), count: 0, safeRadius: 0.36 };
  }

  const invScale = 1 / PLANT_WORLD_SCALE;
  const gTop = BASE_FOUNDATION + grove.elevation * TIER_HEIGHT;
  const gOriginY = gTop + 0.06;
  const groundFloorY = (0.02 - gOriginY) * invScale;

  const joinHeight = computeCourtJoinHeight(world.seed);
  const bayWidth = computeCourtBayWidth(world.seed);
  const rawBoxes = [];

  // 1. Grove's own seeded exposed lattice screens (matches terraceMesh.js 'frame:' stream).
  const groveNeighbors = CARDINAL_DIRS.map((d) => getNeighbor(world, grove, d));
  const groveSpans = new DeterministicRng('frame:' + world.seed + ':' + grove.index);
  let safeRadiusWorld = 0.44;
  for (let dir = 0; dir < 4; dir++) {
    const n = groveNeighbors[dir];
    if (!n || n.elevation >= grove.elevation || n.blockType === 'stair' || !groveSpans.chance(0.5)) continue;
    const screenH = groveSpans.range(0.21, 0.41);
    pushOrientedBox(
      rawBoxes,
      0,
      0,
      dir,
      -0.50,
      0.50,
      gTop + 0.06,
      gTop + 0.11 + screenH,
      0.51,
      0.57,
      false,
    );
    safeRadiusWorld = Math.min(safeRadiusWorld, 0.47);
  }

  // 2. Surrounding 5x5 unlocked parcels: masonry walls, landing decks, and superstructures.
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
      const isWater = kind === 'canal' || kind === 'aqueduct' || kind === 'sluice';
      const deckTop = nTop + (isWater ? -0.04 : 0.02);

      // Solid terrace masonry block (retaining cliff wall if higher, landing deck if lower/equal)
      pushWorldBox(
        rawBoxes,
        cx - HALF_TILE,
        -0.5,
        cz - HALF_TILE,
        cx + HALF_TILE,
        deckTop,
        cz + HALF_TILE,
        false,
        distSq,
      );

      if (Math.abs(dxTile) <= 1 && Math.abs(dzTile) <= 1 && deckTop > gOriginY + 0.05) {
        safeRadiusWorld = Math.min(safeRadiusWorld, HALF_TILE - SKIN_PAD_WORLD - 0.04);
      }

      if (kind === 'shrine' || kind === 'pavilion') {
        const temple = kind === 'shrine';
        const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);
        const spans = new DeterministicRng('frame:' + world.seed + ':' + tile.index);
        const neighbors = CARDINAL_DIRS.map((d) => getNeighbor(world, tile, d));
        const landings = neighbors.map((nb, i) => hasBridgeOnTile(world, nb) && !nb.waterConnections[(i + 2) % 4]);
        const links = neighbors.map((nb) => nb?.elevation === tile.elevation && nb.blockType === kind);
        const joinedHall = !temple && links.some(Boolean);
        const roofType = joinedHall ? 'terrace' : spans.pick(temple ? ['vault', 'terrace'] : ['vault', 'awning', 'terrace']);
        if (roofType !== 'awning' && !temple) spans.chance(0.4);

        const h = temple ? detail.range(0.98, 1.28) : joinHeight;
        const radius = temple ? 0.10 : 0.087;
        const inset = HALF_TILE - radius * 1.6 - 0.075;
        const roofY = nTop + h + 0.12;
        const colHalf = radius * 1.55;

        // 4 corner columns
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushWorldBox(
              rawBoxes,
              cx + sx * inset - colHalf,
              nTop,
              cz + sz * inset - colHalf,
              cx + sx * inset + colHalf,
              roofY,
              cz + sz * inset + colHalf,
              false,
              distSq,
            );
          }
        }

        // Temple inner sanctuary cella
        if (temple) {
          pushWorldBox(
            rawBoxes,
            cx - 0.26,
            nTop,
            cz - 0.26,
            cx + 0.26,
            roofY,
            cz + 0.26,
            false,
            distSq,
          );
        }

        // Side screens & intermediate columns on closed facades
        const bays = Math.max(1, Math.round((2 * inset) / bayWidth));
        for (let dir = 0; dir < 4; dir++) {
          const nb = neighbors[dir];
          const joined = !temple && nb?.blockType === 'pavilion' && nb.elevation === tile.elevation;
          const entrance = tile.waterConnections[dir] || landings[dir] || nb?.blockType === 'stair' || dir === tile.facing;
          if (!entrance && !joined) {
            if (temple || spans.chance(0.7)) {
              const screenH = h * (temple ? 0.69 : 0.38);
              pushOrientedBox(rawBoxes, cx, cz, dir, -inset, inset, nTop + 0.12, nTop + 0.19 + screenH, inset - 0.05, inset + 0.05, false);
            } else if (bays > 1) {
              for (let i = 1; i < bays; i++) {
                const u = inset * ((2 * i) / bays - 1);
                pushOrientedBox(rawBoxes, cx, cz, dir, u - colHalf, u + colHalf, nTop, roofY, inset - colHalf, inset + colHalf, false);
              }
            }
          }
        }

        // Roof entablature & vault/terrace cap (elevated obstacle: allowBottom = true)
        const roofTop = roofY + (roofType === 'awning' ? 0.18 : temple ? 0.50 : 0.38);
        const roofHalf = roofType === 'awning' ? inset + 0.04 : 0.61;
        pushWorldBox(
          rawBoxes,
          cx - roofHalf,
          roofY - 0.04,
          cz - roofHalf,
          cx + roofHalf,
          roofTop,
          cz + roofHalf,
          true,
          distSq,
        );
      } else if (kind === 'pillar') {
        const detail = new DeterministicRng('pillar:' + world.seed + ':' + tile.index);
        const neighbors = CARDINAL_DIRS.map((d) => getNeighbor(world, tile, d));
        const links = neighbors.map((nb) => nb?.elevation === tile.elevation && nb.blockType === 'pillar');
        const hasLink = links.some(Boolean);
        const shaft = hasLink ? joinHeight : detail.range(0.76, 1.46);
        const colR = detail.range(0.106, 0.156) * 1.5;

        pushWorldBox(rawBoxes, cx - 0.27, nTop, cz - 0.27, cx + 0.27, nTop + 0.11, cz + 0.27, false, distSq);
        pushWorldBox(
          rawBoxes,
          cx - colR,
          nTop + 0.10,
          cz - colR,
          cx + colR,
          nTop + shaft + (hasLink ? 0.44 : 0.31),
          cz + colR,
          false,
          distSq,
        );
        for (let dir = 0; dir < 4; dir++) {
          if (!links[dir]) continue;
          pushOrientedBox(rawBoxes, cx, cz, dir, -0.15, 0.15, nTop + 0.12 + shaft, nTop + 0.25 + shaft, 0, HALF_TILE, true);
        }
      } else if (kind === 'stair') {
        const back = getNeighbor(world, tile, CARDINAL_DIRS[(tile.facing + 2) % 4]);
        const rise = back && back.elevation > tile.elevation ? (back.elevation - tile.elevation) * TIER_HEIGHT : 0;
        if (rise > 0.01) {
          for (let s = 0; s < 3; s++) {
            const v0 = -HALF_TILE + (s / 3) * TILE_SIZE;
            const v1 = -HALF_TILE + ((s + 1) / 3) * TILE_SIZE;
            const stepTop = nTop + rise * (1 - s / 3) + 0.12;
            pushOrientedBox(rawBoxes, cx, cz, tile.facing, -0.58, 0.58, nTop, stepTop, v0, v1, false);
          }
        }
      } else if (hasBridgeOnTile(world, tile)) {
        const bridgeDir = tile.waterConnections[0] ? 0 : 1;
        const spanHalf = CHANNEL_RADIUS + CURB * 0.7;
        pushOrientedBox(
          rawBoxes,
          cx,
          cz,
          bridgeDir,
          -spanHalf,
          spanHalf,
          nTop,
          nTop + BRIDGE_DEPTH * 0.48,
          -BRIDGE_DEPTH * 0.5,
          BRIDGE_DEPTH * 0.5,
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
