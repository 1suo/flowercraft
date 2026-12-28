import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { getBlockDef, MAX_ELEVATION } from './blocks.js';
import { CASTLE_HEIGHT_PRESETS, VALID_CASTLE_ARCHETYPES, getLocationDef } from './locations.js';
import { generateSteppedElevationGrid } from './noise.js';
import { generate3DWfcStructure, isStairModule, sync3DVoxelsWithTiles } from './wfc3d.js';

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

export function generateModularWorld({ seed = 2026, vertical = false, size = WORLD_GRID_SIZE, initialUnlockedRadius = INITIAL_UNLOCKED_RADIUS, parcels, minimumGroves = 0, noiseScale = 0.5, noiseStrength, floatingAiriness, locationId, archetype, heightPreset } = {}) {
  const rng = new DeterministicRng(seed);
  if (size !== WORLD_GRID_SIZE || (initialUnlockedRadius !== 1 && initialUnlockedRadius !== 2)) {
    throw new RangeError('The sanctuary requires a 3 by 3 or 5 by 5 court in a 7 by 7 world.');
  }
  const center = Math.floor(size / 2);
  const start = parcels ? 0 : center - initialUnlockedRadius;
  const end = parcels ? size - 1 : center + initialUnlockedRadius;
  const relief = generateSteppedElevationGrid(size, seed).grid;
  const tiles = Array.from({ length: size * size }, (_, index) => {
    const x = index % size;
    const z = Math.floor(index / size);
    const unlocked = x >= start && x <= end && z >= start && z <= end;
    const ring = Math.max(x - start, z - start);
    const elevation = unlocked ? Math.min(3, end - start - ring) : relief[z][x];
    return { index, x, z, elevation, unlocked, blockType: 'plaza', facing: 2 };
  });
  const world = { version: 'edenica-world-1', seed, size, tiles, vertical, ...(locationId ? { locationId } : {}) };
  if (archetype && archetype !== 'auto' && VALID_CASTLE_ARCHETYPES.includes(archetype)) world.castleForm = archetype;
  const mirror = rng.chance(0.5);
  const at = (u, v) => tiles[(mirror ? u : v) * size + (mirror ? v : u)];
  const set = (u, v, block, facing = 2) => {
    const tile = at(u, v);
    tile.blockType = block;
    tile.facing = mirror ? [3, 2, 1, 0][facing] : facing;
  };

  // Shuffles share one relief range. Standalone presets retain their original height for old saves.
  // 3D fBm noise + 6-neighbor 3D WFC produces stacked playable terraces where
  // multiple real blocks (groves, canals, aqueduct bridges, shrines) can occupy
  // different `y` layers in the same `(x, z)` column with open air between them.
  if (vertical || parcels) {
    const locProfile = locationId ? getLocationDef(locationId).wfcProfile : null;
    const heightDef = heightPreset ? CASTLE_HEIGHT_PRESETS.find((h) => h.id === heightPreset) : null;
    const explicitRange = heightDef?.range || null;
    const minL = explicitRange?.[0] ?? locProfile?.levelRange?.[0] ?? 4;
    const maxL = Math.min(MAX_ELEVATION + 1, explicitRange?.[1] ?? locProfile?.levelRange?.[1] ?? (MAX_ELEVATION + 1));
    const reliefKey = explicitRange
      ? `relief:${seed}:${locationId || 'std'}:${heightPreset}`
      : locationId
        ? `relief:${seed}:${locationId}`
        : `relief:${seed}`;
    const levels = parcels
      ? new DeterministicRng(reliefKey).int(minL, maxL)
      : maxL;
    const wfc3d = generate3DWfcStructure({
      seed, size, start, end, parcels, plannedHeights: relief, levels, noiseScale,
      ...(Number.isFinite(noiseStrength) ? { noiseStrength } : {}),
      ...(Number.isFinite(floatingAiriness) ? { floatingAiriness } : {}),
      ...(locationId ? { locationId } : {}),
      ...(archetype && archetype !== 'auto' ? { archetype } : {}),
    });
    if (parcels) {
      // Keep the legacy framing flag as output only. Ownership changes never reroll the height.
      world.vertical = levels > 4;
      // Solve every parcel. Hide unpurchased foundations until their purchase.
      for (const tile of tiles) tile.elevation = wfc3d.topElevation[tile.index];
      wfc3d.voxels = sync3DVoxelsWithTiles(wfc3d.voxels.filter(v => parcels.has(v.z * size + v.x)), []);
      const visible = new Map(wfc3d.voxels.map(v => [v.y * size * size + v.z * size + v.x, v]));
      wfc3d.playableSurfaces = wfc3d.playableSurfaces.map(v => visible.get(v.y * size * size + v.z * size + v.x)).filter(Boolean);
    }
    // Start all base tiles locked so empty 3D columns stay real open air void (NO forced flat y=0 floor!).
    for (const t of tiles) t.unlocked = false;

    const byCol = new Map();
    for (const surf of wfc3d.playableSurfaces) {
      const colKey = surf.z * size + surf.x;
      if (!byCol.has(colKey)) byCol.set(colKey, []);
      byCol.get(colKey).push(surf);
    }
    for (const list of byCol.values()) {
      list.sort((a, b) => a.y - b.y);
      const low = list[0];
      const baseTile = tiles[low.z * size + low.x];
      const lowIsStair = isStairModule(low.module);
      baseTile.unlocked = true;
      baseTile.elevation = low.y;
      baseTile.blockType = lowIsStair ? 'stair' : 'plaza';
      baseTile.facing = lowIsStair ? low.facing : 2;
      baseTile.conn6 = low.conn6;
      baseTile.cap6 = low.cap6;
      baseTile.voxelKind = low.module;
      baseTile.isUpperLayer = false;
      baseTile.hasCeilingAbove = list.length > 1;
      for (let k = 1; k < list.length; k++) {
        const up = list[k];
        const upIsStair = isStairModule(up.module);
        tiles.push({
          index: tiles.length,
          x: up.x,
          z: up.z,
          elevation: up.y,
          unlocked: true,
          blockType: upIsStair ? 'stair' : 'plaza',
          facing: upIsStair ? up.facing : 2,
          conn6: up.conn6,
          cap6: up.cap6,
          voxelKind: up.module,
          isUpperLayer: true,
          hasCeilingAbove: k < list.length - 1,
        });
      }
    }

    const unlocked3D = tiles.filter((t) => t.unlocked);
    const colMap = new Map();
    for (const t of unlocked3D) {
      const k = t.z * size + t.x;
      if (!colMap.has(k)) colMap.set(k, []);
      colMap.get(k).push(t);
    }

    // Identify protected uphill & downhill landing tiles of every 3D staircase (straight, inner-corner,
    // and outer-corner!) BEFORE placing water, groves, or pavilions so NOTHING blocks a stair entry or exit!
    const stairLandingIndices = new Set();
    const protectLanding = (lx2, lz2, targetElev) => {
      if (!inBounds(lx2, lz2, size)) return;
      const t = (colMap.get(lz2 * size + lx2) || []).find((cand) => cand.elevation === targetElev);
      if (t) stairLandingIndices.add(t.index);
    };
    for (const st of unlocked3D) {
      if (st.blockType !== 'stair') continue;
      const d0 = CARDINAL_DIRS[st.facing & 3];
      const d1 = CARDINAL_DIRS[(st.facing + 1) & 3];
      if (st.voxelKind === 'stair_inner') {
        protectLanding(st.x + d0.dx, st.z + d0.dz, st.elevation);
        protectLanding(st.x + d1.dx, st.z + d1.dz, st.elevation);
        protectLanding(st.x - d0.dx, st.z - d0.dz, st.elevation - 1);
        protectLanding(st.x - d1.dx, st.z - d1.dz, st.elevation - 1);
        protectLanding(st.x - d0.dx - d1.dx, st.z - d0.dz - d1.dz, st.elevation - 1);
      } else if (st.voxelKind === 'stair_outer') {
        protectLanding(st.x + d0.dx + d1.dx, st.z + d0.dz + d1.dz, st.elevation);
        protectLanding(st.x - d0.dx, st.z - d0.dz, st.elevation - 1);
        protectLanding(st.x - d1.dx, st.z - d1.dz, st.elevation - 1);
      } else {
        protectLanding(st.x + d0.dx, st.z + d0.dz, st.elevation);
        protectLanding(st.x - d0.dx, st.z - d0.dz, st.elevation - 1);
      }
    }

    // 1. Select the WFC-converged summit as the Shrine.
    //    NEVER teleport tile elevations after WFC!
    const summitCandidates = unlocked3D
      .filter((t) => t.voxelKind !== 'buttress' && t.blockType !== 'stair' && !stairLandingIndices.has(t.index))
      .sort((a, b) => (b.elevation - a.elevation) || (a.x + a.z) - (b.x + b.z));
    const summit = (parcels && summitCandidates.find(t => t.x === wfc3d.summit.x && t.z === wfc3d.summit.z
      && t.elevation === wfc3d.levels - 1)) || summitCandidates[0] || unlocked3D[0];
    summit.blockType = 'shrine';

    // 2. Find a rich, connected 3D descending watercourse from summit to a converged
    //    basin (y=0) via physically unobstructed 3D gravity: water pouring off `cur` in
    //    cardinal direction `d` can ONLY land on the HIGHEST tile in `(nx, nz)` at `<= cur.elevation`
    //    (never teleporting through solid floors or same-column slabs, and never blocking stair landings!).
    const stepNeighbors = (cur) => {
      const out = [];
      for (const d of CARDINAL_DIRS) {
        const nx = cur.x + d.dx;
        const nz = cur.z + d.dz;
        if (!inBounds(nx, nz, size)) continue;
        let highestAtOrBelow = null;
        for (const nb of colMap.get(nz * size + nx) || []) {
          if (nb.elevation <= cur.elevation) {
            if (!highestAtOrBelow || nb.elevation > highestAtOrBelow.elevation) {
              highestAtOrBelow = nb;
            }
          }
        }
        if (
          highestAtOrBelow
          && highestAtOrBelow.voxelKind !== 'buttress'
          && highestAtOrBelow.blockType !== 'stair'
          && !stairLandingIndices.has(highestAtOrBelow.index)
        ) {
          out.push({ tile: highestAtOrBelow, dir: d.dir });
        }
      }
      return out;
    };

    // Reverse BFS from all converged y===0 playable basins to get exact shortest hop distance to y===0.
    const distToBasin = new Map();
    const bfsQ = [];
    for (const t of unlocked3D) {
      if (t.elevation === 0 && t.voxelKind !== 'buttress' && t.blockType !== 'stair') {
        distToBasin.set(t.index, 0);
        bfsQ.push(t);
      }
    }
    const revParents = new Map();
    for (const t of unlocked3D) {
      for (const { tile } of stepNeighbors(t)) {
        if (!revParents.has(tile.index)) revParents.set(tile.index, []);
        revParents.get(tile.index).push(t);
      }
    }
    for (let h = 0; h < bfsQ.length; h++) {
      const node = bfsQ[h];
      const d = distToBasin.get(node.index);
      for (const parent of revParents.get(node.index) || []) {
        if (!distToBasin.has(parent.index)) {
          distToBasin.set(parent.index, d + 1);
          bfsQ.push(parent);
        }
      }
    }

    // Backtracking DFS from summit to a converged basin (y=0):
    // prefers scenic 1-2 level cascade steps across bridges & balconies and NEVER
    // paints itself into a visited dead-end!
    const compact = parcels ? parcels.size <= 12 : initialUnlockedRadius === 1;
    const available = unlocked3D.filter(t => t.blockType === 'plaza' && t.voxelKind !== 'buttress'
      && !stairLandingIndices.has(t.index)).length;
    // The spring is already reserved. Leave enough dry land for the living collection.
    const wetLimit = parcels ? Math.max(2, 1 + available - Math.max(2, minimumGroves)) : Infinity;
    const maxRoute = Math.min(wetLimit, compact ? 5 : 9);
    const desiredMin = compact ? 3 : 4;
    let bestPath = null;
    let dfsNodes = 0;

    function findWaterPath(path, seen) {
      if (++dfsNodes > 400) return false;
      const cur = path[path.length - 1];
      if (cur.elevation === 0) {
        if (!bestPath || path.length > bestPath.length) bestPath = path.slice();
        return path.length >= desiredMin;
      }
      if (path.length >= maxRoute) return false;
      const rem = maxRoute - path.length;
      const nexts = stepNeighbors(cur)
        .filter(({ tile }) => !seen.has(tile.index) && distToBasin.has(tile.index) && distToBasin.get(tile.index) <= rem)
        .map(({ tile, dir }) => {
          const drop = cur.elevation - tile.elevation;
          const dropScore = (drop === 1 || drop === 2) ? 2.4
            : drop === 0 ? 1.3
              : (tile.elevation === 0 && path.length < desiredMin) ? 0.3
                : 1.1;
          const bridgeBonus = (tile.voxelKind === 'bridge' || tile.voxelKind === 'balcony') ? 0.45 : 0;
          return { tile, dir, score: dropScore + bridgeBonus + rng.next() * 0.3 };
        })
        .sort((a, b) => b.score - a.score);

      for (const { tile, dir } of nexts) {
        cur.facing = dir;
        seen.add(tile.index);
        path.push(tile);
        if (findWaterPath(path, seen)) return true;
        path.pop();
        seen.delete(tile.index);
      }
      return false;
    }

    findWaterPath([summit], new Set([summit.index]));
    // If stairs near a narrow spire/ziggurat blocked every downhill neighbor of summit,
    // allow a single unobstructed adjacent tile as the primary cascade spillway so no castle is ever dry.
    if (!bestPath || bestPath.length < 2) {
      const rawStep = (cur) => {
        const out = [];
        for (const d of CARDINAL_DIRS) {
          const nx = cur.x + d.dx;
          const nz = cur.z + d.dz;
          if (!inBounds(nx, nz, size)) continue;
          let highestAtOrBelow = null;
          for (const nb of colMap.get(nz * size + nx) || []) {
            if (nb.elevation <= cur.elevation && (!highestAtOrBelow || nb.elevation > highestAtOrBelow.elevation)) {
              highestAtOrBelow = nb;
            }
          }
          if (highestAtOrBelow && highestAtOrBelow.voxelKind !== 'buttress' && highestAtOrBelow.blockType !== 'stair') {
            out.push({ tile: highestAtOrBelow, dir: d.dir });
          }
        }
        return out;
      };
      const q = [[summit]];
      const visited = new Set([summit.index]);
      let fallback = null;
      while (q.length) {
        const path = q.shift();
        const cur = path[path.length - 1];
        if (cur.elevation === 0 && path.length >= 2) { fallback = path; break; }
        if (path.length >= maxRoute) continue;
        for (const { tile } of rawStep(cur)) {
          if (visited.has(tile.index)) continue;
          visited.add(tile.index);
          const nextPath = [...path, tile];
          if (!fallback || nextPath.length > fallback.length) fallback = nextPath;
          q.push(nextPath);
        }
      }
      if (fallback && fallback.length >= 2) {
        bestPath = fallback;
      }
    }
    const route3D = bestPath || [summit];

    // Grow scenic descending/level water branches from the main route up to 6-8 total water tiles,
    // preferring candidates that border the most dry plazas so vertical terraces stay richly irrigated!
    const wetSet = new Set(route3D.map((t) => t.index));
    const wetList = route3D.slice();
    route3D.forEach((t, i) => {
      if (i === 0) {
        t.blockType = 'shrine';
      } else if (t.elevation === 0) {
        t.blockType = 'canal';
      } else {
        const next = route3D[i + 1];
        t.blockType = next && next.elevation < t.elevation ? 'sluice' : 'aqueduct';
      }
    });

    const activeArch = wfc3d.archetype || archetype || null;
    if (!compact) {
      const archWaterMul = activeArch === 'hanging_oasis' ? 1.25 : activeArch === 'cloud_spires' ? 0.80 : 1.0;
      const waterScale = (locProfile?.waterScale ?? 1.0) * archWaterMul;
      const scaledTarget = Math.max(6, Math.min(16, Math.round(unlocked3D.length * 0.17 * waterScale) + rng.int(0, 2)));
      const targetWet = Math.min(wetLimit, scaledTarget);
      while (wetList.length < targetWet) {
        let bestCand = null;
        let bestScore = -1;
        for (const src of wetList) {
          for (const { tile } of stepNeighbors(src)) {
            if (wetSet.has(tile.index) || tile.elevation > src.elevation) continue;
            // Count how many dry plaza neighbors this water tile would newly irrigate
            let dryAdj = 0;
            for (const other of unlocked3D) {
              if (other.blockType !== 'plaza' || wetSet.has(other.index) || stairLandingIndices.has(other.index)) continue;
              const dist = Math.hypot(other.x - tile.x, other.z - tile.z);
              const dy = Math.abs(other.elevation - tile.elevation);
              if (dist <= 1.5 && dy <= 3) dryAdj++;
            }
            // Prefer branching into distinct sides of the 3D court with visible waterfall drops
            let minOtherWetDist = Infinity;
            for (const w of wetList) {
              if (w.index === src.index) continue;
              const d = Math.hypot(w.x - tile.x, w.z - tile.z);
              if (d < minOtherWetDist) minOtherWetDist = d;
            }
            const spreadBonus = minOtherWetDist >= 1.5 ? 0.85 : 0;
            const dropBonus = tile.elevation < src.elevation ? 1.15 : 0.55;
            const score = dryAdj * 2.0 + dropBonus + spreadBonus + rng.next() * 0.25;
            if (score > bestScore) {
              bestScore = score;
              bestCand = { src, tile };
            }
          }
        }
        if (!bestCand) break;
        const { src, tile } = bestCand;
        wetSet.add(tile.index);
        wetList.push(tile);
        tile.blockType = tile.elevation === 0 ? 'canal' : (tile.elevation < src.elevation ? 'sluice' : 'aqueduct');
      }
    }

    recomputeWorldHydrology(world);

    // 3. Allocate Groves prioritizing IRRIGATED tiles across BOTH upper hanging decks AND lower courts
    //    (skip sloped `buttress` masonry, `stair` runs, and protected stair landings!).
    const plazas = unlocked3D.filter((t) => t.blockType === 'plaza' && t.voxelKind !== 'buttress' && !stairLandingIndices.has(t.index));
    plazas.sort((a, b) => {
      const aIrr = a.irrigation >= 0.45 ? 1 : 0;
      const bIrr = b.irrigation >= 0.45 ? 1 : 0;
      if (bIrr !== aIrr) return bIrr - aIrr;
      return (b.irrigation + rng.next() * 0.06) - (a.irrigation + rng.next() * 0.06);
    });
    const irrigatedPlazas = plazas.filter((t) => t.irrigation >= 0.45);
    const archGroveBonus = activeArch === 'hanging_oasis' ? 2 : activeArch === 'cloister' ? 1 : 0;
    const groveBonus = (locProfile?.groveBonus ?? 0) + archGroveBonus;
    const desiredGroves = compact
      ? Math.min(plazas.length, 3 + (groveBonus > 0 ? 1 : 0))
      : Math.min(parcels ? plazas.length : plazas.length - 1, Math.max(Math.min(plazas.length, 5 + groveBonus), Math.min(irrigatedPlazas.length + 1 + groveBonus, rng.int(7, 9) + groveBonus)));
    // For Cloister & Amphitheater, prefer putting lush groves in the open low inner court / front arena first!
    if (activeArch === 'cloister' || activeArch === 'solar_amphitheater') {
      plazas.sort((a, b) => {
        const aIrr = a.irrigation >= 0.45 ? 1 : 0;
        const bIrr = b.irrigation >= 0.45 ? 1 : 0;
        if (bIrr !== aIrr) return bIrr - aIrr;
        const aLowCourt = a.elevation <= 1 ? 1 : 0;
        const bLowCourt = b.elevation <= 1 ? 1 : 0;
        if (bLowCourt !== aLowCourt) return bLowCourt - aLowCourt;
        return (b.irrigation + rng.next() * 0.06) - (a.irrigation + rng.next() * 0.06);
      });
    }
    const pickedGroves = plazas.slice(0, Math.max(minimumGroves, desiredGroves));
    for (const g of pickedGroves) g.blockType = 'grove';

    // Crown secondary spire / twin-peak summits with sculpted temple Pavilions so Twin Peaks & Cloud Spires
    // finish with unmistakable twin/triple roofed tower crowns!
    let placedPavilions = 0;
    if (Array.isArray(wfc3d.secondaryPeaks) && wfc3d.secondaryPeaks.length > 0) {
      for (const pk of wfc3d.secondaryPeaks) {
        const pkTile = unlocked3D.find((t) => (
          t.x === pk.x && t.z === pk.z
          && t.blockType === 'plaza'
          && !t.hasCeilingAbove
          && !stairLandingIndices.has(t.index)
        ));
        if (pkTile) {
          pkTile.blockType = 'pavilion';
          placedPavilions++;
        }
      }
    }

    // Optional pavilions on scenic open upper/mid overlooks (skip protected stair landings!).
    const rest = unlocked3D
      .filter((t) => t.blockType === 'plaza' && t.voxelKind !== 'buttress' && t.voxelKind !== 'bridge' && t.voxelKind !== 'platform' && !t.hasCeilingAbove && !stairLandingIndices.has(t.index))
      .map((t) => {
        const nearWater = wetList.some((w) => Math.hypot(w.x - t.x, w.z - t.z) <= 1.5);
        const vantageBonus = (t.voxelKind === 'loggia' || t.voxelKind === 'balcony' || t.voxelKind === 'arcade') ? 1.5 : 0;
        return { t, score: t.elevation * 0.6 + (nearWater ? 1.2 : 0) + vantageBonus + rng.next() * 0.3 };
      })
      .sort((a, b) => b.score - a.score)
      .map((x) => x.t);
    if (rest.length > 1 && placedPavilions === 0) {
      rest[0].blockType = 'pavilion';
      placedPavilions++;
      if (!compact && rest.length > 4) {
        const second = rest.find((t, idx) => idx > 0 && Math.abs(t.x - rest[0].x) + Math.abs(t.z - rest[0].z) >= 2);
        if (second) {
          second.blockType = 'pavilion';
          placedPavilions++;
        }
      }
      if (locProfile?.extraPavilions && !compact && rest.length > 6) {
        const third = rest.find((t) => t.blockType === 'plaza' && t.elevation >= 2 && Math.abs(t.x - rest[0].x) + Math.abs(t.z - rest[0].z) >= 2);
        if (third) third.blockType = 'pavilion';
      }
    }
    if (locProfile?.extraPillars || activeArch === 'imperial_ziggurat' || activeArch === 'cloister') {
      const pillarCands = rest.filter((t) => t.blockType === 'plaza');
      if (pillarCands.length >= 2) {
        pillarCands[0].blockType = 'pillar';
        if (!compact && pillarCands.length >= 4) pillarCands[1].blockType = 'pillar';
      }
    }

    // Preserve the pure, unmutated, 100%-socket-verified 3D WFC voxel output!
    world.voxels = wfc3d.voxels;
    recomputeWorldHydrology(world);
    return world;
  }

  // Compact 3x3 starter sanctuary (Low relief): 1 summit shrine, 1 cascading sluice -> canal,
  // 2 irrigated grove beds (1 planted at start, 1 open for first propagation),
  // and open plazas for building.
  if (initialUnlockedRadius === 1) {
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
    // Keep the summit and basin fixed. Distribute the extra drop along
    // the actual race before solving branch elevations and reciprocal ports.
    t.elevation = level;
    t.blockType = !i ? 'shrine' : !level ? 'canal' : drops.has(i) ? 'sluice' : 'aqueduct';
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
  // Support both 2D (49-tile) and true 3D multi-layer (tiles.length > 49) worlds.
  const colBuckets = new Map();
  for (const t of tiles) {
    const k = t.z * size + t.x;
    if (!colBuckets.has(k)) colBuckets.set(k, []);
    colBuckets.get(k).push(t);
  }
  const tilesAt = (x, z) => (inBounds(x, z, size) ? (colBuckets.get(z * size + x) || []) : []);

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

  // 1. BFS downhill/level 3D water propagation from all unlocked `shrine` spring blocks
  const sources = [];
  const queue = [];
  for (const t of tiles) {
    if (t.unlocked && getBlockDef(t.blockType).waterSource) {
      t.waterFlow = 1.0;
      sources.push(t);
      queue.push(t);
    }
  }

  if (queue.length === 0) {
    for (const t of tiles) {
      if (t.unlocked && t.blockType === 'canal') {
        t.waterFlow = 0.45;
      }
    }
  }

  // Helper: physically highest unlocked tile at `(x, z)` with `elevation <= maxElev`.
  // Water pouring into `(x, z)` hits THIS tile first and can NEVER pass through it!
  const firstTileAtOrBelow = (x, z, maxElev) => {
    let best = null;
    for (const nb of tilesAt(x, z)) {
      if (!nb.unlocked || nb.elevation > maxElev) continue;
      if (!best || nb.elevation > best.elevation) best = nb;
    }
    return best;
  };

  while (queue.length) {
    const cur = queue.shift();
    // 1a. Physically unobstructed horizontal / waterfall flow to adjacent columns
    for (const d of CARDINAL_DIRS) {
      const nb = firstTileAtOrBelow(cur.x + d.dx, cur.z + d.dz, cur.elevation);
      if (!nb || !getBlockDef(nb.blockType).waterConductive) continue;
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

  // 1c. Per-shrine hydraulic reach across unobstructed 3D gravity paths
  const reachByShrine = new Map();
  for (const shrine of sources) {
    const flow = new Float32Array(tiles.length);
    flow[shrine.index] = 1.0;
    const sq = [shrine];
    while (sq.length) {
      const cur = sq.shift();
      for (const d of CARDINAL_DIRS) {
        const nb = firstTileAtOrBelow(cur.x + d.dx, cur.z + d.dz, cur.elevation);
        if (!nb || !getBlockDef(nb.blockType).waterConductive) continue;
        const nextFlow = Math.max(0.35, flow[cur.index] * 0.94);
        if (nextFlow > flow[nb.index] + 0.02) {
          flow[nb.index] = nextFlow;
          sq.push(nb);
        }
      }
    }
    reachByShrine.set(shrine.index, flow);
  }

  // 2. Compute Grove irrigation, architectural prestige aura, 3D shading, and per-shrine chemistry weights
  for (const t of tiles) {
    let bestWater = t.elevation === 0 ? 0.35 : 0.22;
    let aura = 0;
    let shade = 0;
    const contribByShrine = sources.length && t.unlocked ? new Map() : null;

    if (contribByShrine && getBlockDef(t.blockType).waterSource) {
      contribByShrine.set(t.index, 1.0);
    } else if (contribByShrine) {
      for (const [shrineIdx, flow] of reachByShrine.entries()) {
        if (flow[t.index] > 0) contribByShrine.set(shrineIdx, flow[t.index]);
      }
    }

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (const nb of tilesAt(t.x + dx, t.z + dz)) {
          if (nb.index === t.index || !nb.unlocked) continue;
          const dist = Math.hypot(dx, dz);
          const dy = Math.abs(nb.elevation - t.elevation);
          const nbDef = getBlockDef(nb.blockType);

          // Water irrigate reach: within horizontal distance 1.5 AND either within 3 elevation tiers
          // OR physically adjacent to a falling waterfall sheet spanning [nb.elevation - nb.waterfallDrop, nb.elevation]!
          const inWaterfallMist = nb.waterfallDrop > 0
            && t.elevation <= nb.elevation + 1
            && t.elevation >= nb.elevation - nb.waterfallDrop - 1;
          if (nb.waterFlow > 0 && dist <= 1.5 && (dy <= 3 || inWaterfallMist)) {
            const splashBonus = nb.blockType === 'sluice' ? 0.22 : 0;
            const distScale = dist === 0 ? 0.92 : dist <= 1.05 ? 0.88 : 0.55;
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

          if (nbDef.prestigeAura > 0 && dist <= 1.5 && dy <= 2) {
            aura += nbDef.prestigeAura * (dist <= 1.05 ? 1.0 : 0.5);
          }

          if (dist === 0 && nb.elevation > t.elevation) {
            shade += 0.16; // Real overhead 3D overhang casts shade onto the lower garden!
          } else if (dist <= 1.05 && nb.elevation > t.elevation) {
            shade += 0.06;
          }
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

  // Trace live downhill 3D metabolite paths.
  const beds = tiles.filter(t => t.unlocked && t.blockType === 'grove');
  for (const bed of beds) {
    const reached = new Set();
    for (const d of CARDINAL_DIRS) {
      for (const n of tilesAt(bed.x + d.dx, bed.z + d.dz)) {
        if (n.waterFlow && n.elevation <= bed.elevation && n.waterConnections.some(Boolean)) reached.add(n);
      }
    }
    for (const channel of reached) {
      for (const d of CARDINAL_DIRS) {
        for (const n of tilesAt(channel.x + d.dx, channel.z + d.dz)) {
          if (!n.unlocked || n.elevation > channel.elevation) continue;
          if (channel.waterConnections[d.dir]) reached.add(n);
          if (n.blockType === 'grove' && n.elevation < bed.elevation
            && !n.upstreamIndices.includes(bed.index)) n.upstreamIndices.push(bed.index);
        }
      }
      for (const below of tilesAt(channel.x, channel.z)) {
        if (below.index === channel.index || !below.unlocked || below.elevation >= channel.elevation) continue;
        if (getBlockDef(below.blockType).waterConductive) reached.add(below);
        if (below.blockType === 'grove' && !below.upstreamIndices.includes(bed.index)) {
          below.upstreamIndices.push(bed.index);
        }
      }
    }
  }

  return world;
}
