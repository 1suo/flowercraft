import { architecturalParts } from './architecturalParts.js';
import * as THREE from 'three';
import { DeterministicRng } from '../../flower/determinism.js';
import { CARDINAL_DIRS } from '../../world/wfcGenerator.js';

export const TILE_SIZE = 1.32;
export const TIER_HEIGHT = 0.94;
export const BASE_FOUNDATION = 0.52;
const half = TILE_SIZE / 2;
const wall = half - .102;
const channelRadius = TILE_SIZE * .235;
const bridgeDepth = channelRadius * 1.4;
const plazaInset = half * .65;
const springRadius = channelRadius * .65;
const curb = TILE_SIZE * .09;
const waterLevel = -.04;
const springLevel = .15;
const waterHeight = tile => BASE_FOUNDATION + tile.elevation*TIER_HEIGHT
  + (tile.blockType === 'shrine' ? springLevel : waterLevel);
// Leave clearance between the impact and the closest possible bridge rail.
const fallRun = drop => Math.min(half-channelRadius-.06,Math.sqrt(drop)*.22);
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

// One colored triangle buffer per parcel. Local +Z points out of the selected edge.
export function terraceMesh(world, tile, palette, occupied, material) {
  const { x, z, elevation, blockType: kind } = tile;
  const rng = new DeterministicRng(world.seed + ':' + tile.index);
  // Share the architectural order across a court. Parcel detail has an
  // independent stream so editing a neighboring wall cannot change the roof.
  const order = new DeterministicRng('order:' + world.seed);
  const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);
  const flutes = order.int(6, 9);
  const taper = order.range(0.69, 0.94);
  const position = [], color = [], surface = [];
  let finish = 0;
  const top = BASE_FOUNDATION + elevation * TIER_HEIGHT;
  const stone = new THREE.Color(palette.stoneMain);
  const course = new THREE.Color(palette.stoneCourse);
  const trim = new THREE.Color(palette.trimFrieze);
  const cap = new THREE.Color(palette.stoneCap);
  const ivory = new THREE.Color(palette.pillarStone);
  const water = new THREE.Color(tile.waterFlow ? palette.water : palette.stoneCourse);
  function waterPlane(width,start,end,y,source = null,outerWidth = width) {
    if (!tile.waterFlow) return;
    const drop = source ? waterHeight(source)-y : 0;
    const run = drop > .001 ? fallRun(drop) : 0;
    const spread = (source?.blockType === 'shrine' ? springRadius : channelRadius)*.91;
    const point = (u,v) => [u,y,v,run ? half-v-run : 1, u/spread];
    finish = 1;
    quad(point(-width,start),point(-outerWidth,end),point(outerWidth,end),point(width,start),water);
    finish = 0;
  }
  const shade = (c, f) => c.clone().multiplyScalar(f);
  const neighbors = CARDINAL_DIRS.map(d => neighbor(world,tile,d));
  const landings = neighbors.map((n,i) => hasBridge(world,n) && !n.waterConnections[(i+2)%4]);
  let dir = 2;
  function vertex([u, y, v, progress = 0, across = 0], c) {
    const { dx, dz } = CARDINAL_DIRS[dir];
    position.push(u * dz + v * dx, y, v * dz - u * dx);
    color.push(c.r, c.g, c.b);
    surface.push(finish, finish === 3 ? Math.max(0,y-top-0.05) : progress, across);
  }
  function tri(a, b, c, tint) {
    vertex(a, tint); vertex(b, tint); vertex(c, tint);
  }
  function quad(a, b, c, d, tint) {
    tri(a, b, c, tint); tri(c, d, a, tint);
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
  function column(u, v, y, h, radius) {
    const profile = [[0,1.52],[0.06,1.52],[0.09,1.2],[0.12,1.3],[0.15,1],[0.72,taper],
      [0.79,0.86],[0.82,1.1],[0.85,1],[0.91,1.42],[0.94,1.42]];
    loft(u, v, profile.map(([f, r], i) => [y+f*h,r*radius,i === 5 || i === 6 ? 0.90 : 1,
      i === 3 || i === 7 ? trim : ivory]), flutes*2);
    slab(u, y+0.94*h, v, 3*radius, 0.06*h, 3*radius, cap);
  }
  function palm(u,v,h) {
    const lean = rng.range(-.085,.085);
    const trunk = new THREE.Color(palette.palmTrunk);
    const leaf = new THREE.Color(palette.palmLeaf);
    for (let i=0; i<10; i++) {
      const y = top + i*h/10;
      const r = 0.048 - i*0.0016;
      loft(u+lean*(i/10)**2,v,[[y,r,1,trunk],[y+h/10+0.016,r*1.22,1,shade(trunk,0.75+rng.next()*0.55)]],8);
    }
    for (let i=0; i<14; i++) {
      const a = i*2.39996;
      let reach = h*rng.range(.38,.60);
      for (const {dx,dz} of CARDINAL_DIRS) {
        const toward = dx*Math.sin(a)+dz*Math.cos(a);
        if (toward <= 0) continue;
        const clearance = half-.045-dx*(u+lean)-dz*v;
        reach = Math.min(reach,clearance/(toward+.15));
      }
      const lift = 0.7 - 0.039*i;
      function frond(t, side) {
        const w = Math.sin(Math.PI*t)*side*reach*0.13;
        return [u+lean+Math.sin(a)*t*reach+Math.cos(a)*w,
          top+h+reach*(lift*t+0.28*Math.sin(t*Math.PI)-0.58*t*t)-Math.abs(w)*0.65,
          v+Math.cos(a)*t*reach-Math.sin(a)*w];
      }
      const green = leaf.clone().lerp(new THREE.Color(0xc5c65b),rng.range(0,0.48));
      const segments = reach < .37 ? 3 : 5;
      for (let j=0; j<segments; j++) for (const s of [-1,1]) {
        const t = j/segments, dt = 1/segments;
        if (j === segments-1) {
          tri(frond(t,0),frond(t+.55*dt,s),frond(1,0),green);
          continue;
        }
        quad(frond(t,0),frond(t+.55*dt,s),frond(t+1.18*dt,s*.74),
          frond(t+dt,0),shade(green,s<0?0.68:1));
      }
    }
  }

  const parts = architecturalParts(world.seed, {
    quad, tri, slab, finish: value => { finish = value; }, ivory, trim,
  });
  const spans = new DeterministicRng('frame:' + world.seed + ':' + tile.index);
  const links = neighbors.map(n => n?.elevation === elevation && n.blockType === kind);
  // Divide each exposed elevation into bays. Stone voussoirs follow a
  // half ellipse, with the inset and both jambs sized to the remaining wall.
  const bayWidth = order.range(0.47,0.96);
  const springRatio = order.range(.55,.93);
  function arcade(bottom, ceiling) {
    const height = ceiling-bottom;
    const bays = Math.max(1,Math.round((2*wall) / bayWidth / Math.sqrt(height)));
    const pitch = (2*wall)/bays;
    const radius = Math.min(pitch*.36,height*.46);
    const rise = radius*springRatio;
    const rim = Math.min(radius*.32,.085);
    const spring = ceiling-rise-rim;
    const shadow = shade(course,.34);
    const blocks = 2*Math.ceil(radius*9)+1;
    for (let b=0;b<bays;b++) {
      const center = (b+.5)*pitch-wall;
      slab(center,bottom,wall+.018,2*radius,spring-bottom,.013,shadow,.002);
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

  const pool = kind === 'canal';
  const channel = kind === 'aqueduct' || kind === 'sluice';
  const stair = kind === 'stair';
  const floor = top - (pool || channel ? 0.14 : 0);
  // Only exposed faces receive masonry joints, plinths and perimeter moulding.
  // Fill the shared foundation up to the lower neighbor. Only exposed
  // masonry needs the setback for the relief of the arcade.
  const extent = neighbors.map(n => n && n.elevation >= elevation ? half : wall);
  const [north,east,south,west] = extent;
  const rawVoxels = world?.voxels ?? world?.world?.voxels ?? null;
  // Exact partition of column voxels across stacked playable tiles in `(tile.x, tile.z)`:
  // sorted unlocked tiles e_0 < e_1 < ... < e_k own disjoint elevation bands so EVERY voxel
  // in `rawVoxels` is rendered EXACTLY ONCE (zero dropped mid-column voxels, zero double-draws!).
  const colVoxels = Array.isArray(rawVoxels)
    ? (() => {
      const colTiles = (world?.tiles || [])
        .filter((t) => t?.unlocked && t.x === tile.x && t.z === tile.z)
        .sort((a, b) => a.elevation - b.elevation);
      const myPos = colTiles.findIndex((t) => t.index === tile.index);
      if (myPos === -1) {
        return rawVoxels.filter((v) => v.x === tile.x && v.z === tile.z && (tile.isUpperLayer ? v.y === elevation : v.y <= elevation));
      }
      const lowerBound = myPos === 0 ? -Infinity : colTiles[myPos - 1].elevation;
      const isHighestTile = myPos === colTiles.length - 1;
      return rawVoxels.filter((v) => {
        if (v.x !== tile.x || v.z !== tile.z) return false;
        if (v.y <= lowerBound) return false;
        return isHighestTile ? true : v.y <= elevation;
      });
    })()
    : null;

  // Helper: render one crisp 3D stone voussoir arch portal along the current `dir` face.
  function renderArchPortal(yBot, yTop, pierW) {
    const h = yTop - yBot;
    if (h < 0.25) return;
    const archSpan = Math.max(0.32, 2 * wall - 2 * pierW);
    const archR = archSpan * 0.5;
    const archRise = Math.min(archR * 0.88, h * 0.46);
    const springY = yTop - archRise - 0.10;
    const voussoirs = 9;
    slab(0, yTop - 0.09, wall - pierW * 0.5, 2 * wall, 0.09, pierW * 0.94, cap, 0.003);
    for (const sx of [-1, 1]) {
      slab(sx * (archR + 0.05), springY - 0.04, wall - pierW * 0.5, 0.16, 0.065, pierW + 0.04, ivory, 0.002);
    }
    const zOut = wall + 0.015;
    const zIn = wall - pierW;
    for (let k = 0; k < voussoirs; k++) {
      const a0 = (k / voussoirs) * Math.PI;
      const a1 = ((k + 1) / voussoirs) * Math.PI;
      const p0i = [Math.cos(a0) * archR, springY + Math.sin(a0) * archRise];
      const p1i = [Math.cos(a1) * archR, springY + Math.sin(a1) * archRise];
      const p0o = [Math.cos(a0) * (archR + 0.11), Math.min(yTop - 0.08, springY + Math.sin(a0) * (archRise + 0.11))];
      const p1o = [Math.cos(a1) * (archR + 0.11), Math.min(yTop - 0.08, springY + Math.sin(a1) * (archRise + 0.11))];
      const vCol = k === 4 ? trim : k % 2 ? cap : ivory;
      quad([p0i[0], p0i[1], zOut], [p1i[0], p1i[1], zOut], [p1o[0], p1o[1], zOut], [p0o[0], p0o[1], zOut], vCol);
      quad([p1i[0], p1i[1], zIn], [p0i[0], p0i[1], zIn], [p0o[0], p0o[1], zIn], [p1o[0], p1o[1], zIn], shade(course, 0.65));
      quad([p0i[0], p0i[1], zIn], [p1i[0], p1i[1], zIn], [p1i[0], p1i[1], zOut], [p0i[0], p0i[1], zOut], shade(course, 0.45));
      quad([p0o[0], p0o[1], zOut], [p1o[0], p1o[1], zOut], [p1o[0], yTop - 0.08, zOut], [p0o[0], yTop - 0.08, zOut], stone);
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

      const floatingDeck = mod === 'bridge' || mod === 'platform';
      const stairEntry = (d) => rawVoxels.some((o) =>
        (o.module || o.kind) === 'stair' && o.y === v.y + 1 && (o.facing & 3) === d
        && o.x === v.x + CARDINAL_DIRS[d].dx && o.z === v.z + CARDINAL_DIRS[d].dz);

      if (mod === 'balcony') {
        // First-class cantilevered balcony: projects ONLY from its mounting `wall` face (`v.facing`),
        // with tapered corbel belly and heavy stone bracket ribs seated cleanly into that wall!
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const deckH = Math.min(0.38, Math.max(0.24, (vTop - vBase) * 0.44));
        const deckBot = Math.max(vBase, deckTop - deckH);
        slab(cX, deckBot, cZ, wX, deckTop - deckBot, wZ, stone, 0.004, true);
        slab(cX * 0.85, deckBot - 0.11, cZ * 0.85, Math.min(wX, TILE_SIZE * 0.84), 0.11, Math.min(wZ, TILE_SIZE * 0.84), course, 0.004, true);
        slab(cX * 0.65, deckBot - 0.21, cZ * 0.65, Math.min(wX, TILE_SIZE * 0.62), 0.10, Math.min(wZ, TILE_SIZE * 0.62), shade(course, 0.66), 0.004, true);
        // Diagonal stone corbel brackets seated into EVERY connected horizontal mounting wall face
        // (supports both 1-wall cantilevered balconies and 2-wall corner hanging balconies!).
        for (let d = 0; d < 4; d++) {
          if (!(v.conn6 & (1 << d))) continue;
          dir = d;
          const bDrop = Math.min(TIER_HEIGHT * 0.72, Math.max(0.30, deckBot - vBase + 0.22));
          for (const bx of [-0.34, 0, 0.34]) {
            const yTop = deckBot - 0.02;
            const yBot = deckBot - bDrop;
            const bw = bx === 0 ? 0.13 : 0.10;
            const zWall = half;
            const zOut = -wall * 0.36;
            quad([bx - bw / 2, yTop, zOut], [bx + bw / 2, yTop, zOut], [bx + bw / 2, yBot, zWall], [bx - bw / 2, yBot, zWall], shade(course, 0.58));
            tri([bx - bw / 2, yTop, zOut], [bx - bw / 2, yBot, zWall], [bx - bw / 2, yTop, zWall], stone);
            tri([bx + bw / 2, yTop, zWall], [bx + bw / 2, yBot, zWall], [bx + bw / 2, yTop, zOut], shade(stone, 0.82));
          }
          slab(0, deckBot - bDrop, half - 0.06, 2 * wall, bDrop, 0.12, course, 0.003, true);
        }
        dir = 2;
      } else if (mod === 'column') {
        // Open monumental colonnade shaft bay dictated downwards by an `arcade` (or another `column`) above!
        // Single 1-block columns use classic round fluted columns; multi-story long columns use clean
        // continuous square/regular masonry piers (plinth only at bottom, capital only at top).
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
            if (isLongColumn) {
              // Regular continuous square masonry pier (clean vertical shaft, no beaded rings per floor!)
              slab(sx * px, vBase, sz * pz, pierW, bodyH, pierW, stone, 0.003);
              if (!hasColBelow) {
                slab(sx * px, vBase, sz * pz, pierW + 0.07, 0.11, pierW + 0.07, course, 0.003);
              }
              if (!hasColAbove) {
                slab(sx * px, bodyTop - 0.07, sz * pz, pierW + 0.05, 0.07, pierW + 0.05, cap, 0.002);
              }
            } else {
              // Single 1-block height: classic round fluted column with plinth & gold astragal!
              column(sx * px, sz * pz, vBase + (v.y === 0 ? 0.10 : 0), bodyH - (v.y === 0 ? 0.10 : 0), pierW * 0.44);
              if (v.y === 0) {
                slab(sx * px, vBase, sz * pz, pierW + 0.08, 0.10, pierW + 0.08, course, 0.003);
              }
              slab(sx * px, bodyTop - 0.055, sz * pz, pierW + 0.03, 0.045, pierW + 0.03, trim, 0.002);
            }
          }
        }
        dir = 2;
      } else if (floatingDeck) {
        // Sleek floating hanging platform / chainable skybridge over open air (-Y EMPTY)!
        // Distinct from arcades: inverted-stepped stone keel + bronze tie-beams underneath,
        // flush deck continuation on connected sides, carved stone parapets on OPEN_AIR sides!
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const deckH = 0.20;
        const deckBot = Math.max(vBase, deckTop - deckH);
        slab(cX, deckBot, cZ, wX, deckTop - deckBot, wZ, stone, 0.004, true);
        // Sculpted floating underside keel + warm bronze cross-beams (zero dangling arcade arches!)
        slab(cX * 0.8, deckBot - 0.09, cZ * 0.8, Math.min(wX, TILE_SIZE * 0.82), 0.09, Math.min(wZ, TILE_SIZE * 0.82), course, 0.004, true);
        slab(0, deckBot - 0.15, 0, Math.min(wX, TILE_SIZE * 0.58), 0.06, Math.min(wZ, TILE_SIZE * 0.58), shade(course, 0.68), 0.003, true);
        for (const d of [0, 1, 2, 3]) {
          dir = d;
          if (v.conn6 & (1 << d)) {
            // Connected DECK_SPAN / wall edge: under-deck bronze tie-beam & corbel ledger
            slab(0, deckBot - 0.075, half - 0.05, 2 * wall * 0.78, 0.07, 0.10, trim, 0.002, true);
            slab(0, deckBot - 0.18, half - 0.05, 2 * wall * 0.86, 0.11, 0.09, course, 0.003, true);
          } else {
            // Open exterior side: sleek trim fascia + consistent carved stone parapet railing
            // (leave the edge open if a 3D staircase begins here climbing away at y + 1!)
            slab(0, deckBot + 0.02, wall + 0.005, 2 * wall * 0.96, 0.045, 0.04, trim, 0.002, true);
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
      } else if (mod === 'stair') {
        // Crafted edge-to-edge 3D architectural stone staircase rising from `vBase` (y-1 deck)
        // to `vTop` (y deck) toward its uphill terrace (`v.facing`).
        // Supports BOTH grounded stairs (solid masonry spandrel) AND floating stairs over open air
        // (sleek sloped diagonal stone carriage + bronze/terracotta side stringer fascia)!
        const upDir = Number.isInteger(v.facing) ? (v.facing & 3) : 0;
        dir = upDir;
        const yStart = vBase;
        const yEnd = isTopPlayable ? top : vTop;
        const rise = Math.max(0.24, yEnd - yStart);
        const grounded = v.y === 0 || Boolean(v.conn6 & 32);
        const stairW = TILE_SIZE - 0.24; // clean clearance inside the two sloped side balustrades
        const steps = 7;
        const spanZ = TILE_SIZE - 0.016;
        const run = spanZ / steps;
        const carriageThick = 0.20;

        for (let s = 0; s < steps; s++) {
          const frac = (s + 1) / steps;
          const stepTop = yStart + rise * frac;
          const zStep = -spanZ * 0.5 + (s + 0.5) * run;
          const stepBot = grounded ? yStart : Math.max(yStart - 0.14, yStart + rise * (s / steps) - carriageThick);
          const stepH = Math.max(0.06, stepTop - stepBot - 0.032);
          // Recessed riser / carriage body
          slab(0, stepBot, zStep, stairW, stepH, run + 0.004, s % 2 ? stone : shade(course, 0.88), 0.002);
          // Crisp overhanging stone bullnose tread
          slab(0, stepTop - 0.032, zStep, stairW + 0.02, 0.034, run + 0.008, s % 2 ? cap : ivory, 0.002);
        }

        // Sleek sloped underside soffit + warm fascia beam when spanning open air!
        if (!grounded) {
          const halfStairW = stairW * 0.5 + 0.07;
          const z0 = -half;
          const z1 = half;
          const y0 = yStart - carriageThick;
          const y1 = yEnd - carriageThick;
          // Sloped stone soffit underside
          quad([-halfStairW, y0, z0], [halfStairW, y0, z0], [halfStairW, y1, z1], [-halfStairW, y1, z1], shade(course, 0.62));
          // Sloped side stringer fascia beams
          for (const sx of [-1, 1]) {
            const xOut = sx * (half - 0.015);
            const xIn = sx * (stairW * 0.5);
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

        // True sloped diagonal stone balustrades + ivory handrails + bottom/top newel posts!
        const balW = 0.09;
        const railH = 0.19;
        for (const sx of [-1, 1]) {
          const cx = sx * (half - balW * 0.5 - 0.018);
          const z0 = -half + 0.06;
          const z1 = half - 0.06;
          const yBot0 = grounded ? yStart : Math.max(yStart - 0.14, yStart - carriageThick);
          const yBot1 = grounded ? yStart : yEnd - carriageThick;
          const yTop0 = yStart + railH;
          const yTop1 = yEnd + railH;
          const xL = cx - balW * 0.5;
          const xR = cx + balW * 0.5;
          // Outer & inner sloped balustrade walls
          quad([xR, yBot0, z0], [xR, yBot1, z1], [xR, yTop1, z1], [xR, yTop0, z0], stone);
          quad([xL, yBot1, z1], [xL, yBot0, z0], [xL, yTop0, z0], [xL, yTop1, z1], shade(stone, 0.88));
          // Sloped warm ivory handrail cap
          quad([xL - 0.01, yTop0, z0], [xR + 0.01, yTop0, z0], [xR + 0.01, yTop1, z1], [xL - 0.01, yTop1, z1], ivory);
          // Crisp square stone newel posts at downhill entry and uphill landing
          slab(cx, yBot0, z0, balW + 0.02, yTop0 - yBot0 + 0.05, balW + 0.02, cap, 0.002);
          slab(cx, yBot1, z1, balW + 0.02, yTop1 - yBot1 + 0.05, balW + 0.02, cap, 0.002);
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
            // Back wall anchor: solid stone backing + bronze lattice screen
            slab(0, vBase + deckH, half - 0.06, 2 * wall, colH, 0.12, stone, 0.004);
            if (colH >= 0.35) parts.screen(-wall * 0.72, vBase + deckH + 0.05, half - 0.14, wall * 1.44, colH - 0.10);
          } else if (v.cap6 & (1 << d)) {
            // Open panoramic side: glazed lapis & bronze frieze under entablature!
            parts.frieze(bodyTop - 0.16, wall - 0.02, 2 * wall * 0.92, 0.11);
          }
        }
        dir = 2;
      } else if (mod === 'arcade') {
        // Open vaulted gallery (single-story curved stone arches on exterior faces, never mounts a balcony).
        const deckTop = isTopPlayable ? vTop - 0.06 : vTop;
        const slabH = 0.18;
        const slabY = deckTop - slabH;
        slab(cX, slabY, cZ, wX, slabH, wZ, stone, 0.004, true);
        const pierW = 0.22;
        const px = wall - pierW * 0.5;
        const pz = wall - pierW * 0.5;
        const bodyH = Math.max(0.14, slabY - vBase);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            slab(sx * px, vBase, sz * pz, pierW, bodyH, pierW, stone, 0.004);
            if (v.y === 0) slab(sx * px, vBase, sz * pz, pierW + 0.05, 0.09, pierW + 0.05, course, 0.003);
            slab(sx * px, slabY - 0.08, sz * pz, pierW + 0.04, 0.08, pierW + 0.04, cap, 0.003);
          }
        }
        for (let d = 0; d < 4; d++) {
          dir = d;
          if (v.cap6 & (1 << d)) {
            renderArchPortal(vBase, slabY, pierW);
          } else {
            // Interior connected face: open passage with stone tie-lintel + engaged pilaster responds.
            slab(0, slabY - 0.10, wall - pierW * 0.5, 2 * wall, 0.10, pierW * 0.8, course, 0.003);
            for (const sx of [-1, 1]) {
              slab(sx * (wall - pierW * 0.5), vBase, half - 0.045, pierW, bodyH, 0.09, course, 0.003);
            }
          }
        }
        dir = 2;
      } else {
        // Solid load-bearing `wall` mass: coursed ashlar stone flush on connected faces,
        // with crafted Babylonian pilasters, stringcourses, and recessed niches/windows on open faces.
        const bodyTop = isTopPlayable ? vTop - 0.06 : vTop;
        const bodyH = Math.max(0.12, bodyTop - vBase);
        slab(cX, vBase, cZ, wX, bodyH, wZ, stone, 0.004);
        for (let d = 0; d < 4; d++) {
          if (!(v.cap6 & (1 << d))) continue;
          dir = d;
          const rows = Math.max(2, Math.round(bodyH / 0.28));
          const rh = bodyH / rows;
          for (let j = 0; j < rows; j++) {
            const count = j % 2 ? 3 : 2;
            const bw = (2 * wall) / count;
            for (let k = 0; k < count; k++) {
              slab(-wall + (k + 0.5) * bw, vBase + j * rh, wall, bw - 0.009, rh - 0.012, 0.026,
                shade(stone, rng.range(0.84, 1.02)), 0.003);
            }
          }
          // Architectural corner pilasters + warm stringcourse band on exposed wall faces
          if (bodyH >= 0.36) {
            for (const sx of [-1, 1]) {
              slab(sx * (wall - 0.06), vBase, wall + 0.015, 0.11, bodyH, 0.04, course, 0.003);
            }
            slab(0, bodyTop - 0.065, wall + 0.018, 2 * wall, 0.048, 0.048, cap, 0.002);
            // Seeded bronze lattice window or arched blind niche on mid/upper wall faces
            const hash = ((v.x * 31 + v.y * 17 + v.z * 13 + d * 7 + (world.seed || 0)) >>> 0) % 5;
            if (hash === 0 && bodyH >= 0.48) {
              const winH = Math.min(0.42, bodyH * 0.54);
              const winY = vBase + (bodyH - winH) * 0.5;
              slab(0, winY, wall + 0.012, 0.44, winH, 0.022, shade(course, 0.36), 0.002);
              parts.screen(-0.19, winY + 0.02, wall + 0.026, 0.38, winH - 0.04);
              slab(0, winY - 0.035, wall + 0.024, 0.50, 0.038, 0.05, ivory, 0.002);
              slab(0, winY + winH, wall + 0.024, 0.50, 0.042, 0.05, trim, 0.002);
            } else if (hash === 1 && bodyH >= 0.48) {
              // Glazed lapis & gold frieze band
              parts.frieze(bodyTop - 0.17, wall + 0.02, 2 * wall * 0.82, 0.09);
            }
          }
          if (v.y === 0) slab(0, vBase, wall, 2 * wall, 0.065, 0.095, course, 0.003);
        }
        dir = 2;
      }

      // +Y Cap on lower exposed 3D top surfaces (NEVER cap over stepped stair/buttress or open column!).
      if (openUp && !isTopPlayable && mod !== 'buttress' && mod !== 'stair' && mod !== 'column') {
        slab(0, vTop - 0.03, 0, TILE_SIZE * 0.96, 0.035, TILE_SIZE * 0.96, cap, 0.003);
      }

      // Exterior rim cornice & parapet caps on unconnected horizontal faces of +Y exposed tops
      // (skip flat plaza rim curbs on sloped `buttress`, `stair`, `bridge`, `platform`, and `column`).
      if (openUp && mod !== 'buttress' && mod !== 'stair' && mod !== 'column') {
        for (let d = 0; d < 4; d++) {
          if (!(v.cap6 & (1 << d))) continue;
          if (isTopPlayable && tile.waterConnections[d]) continue;
          dir = d;
          slab(0, vTop - 0.14, wall, 2 * wall, 0.05, 0.055, trim);
          slab(0, vTop - 0.085, wall, 2 * wall, 0.065, 0.085, cap);
          if (isTopPlayable && !pool && !channel && !floatingDeck && !stairEntry(d)) {
            const depth = curb;
            const next = (d + 1) % 4;
            const inset = (v.cap6 & (1 << next)) && !stairEntry(next) ? depth : 0;
            slab(inset / 2, top - 0.012, half - depth / 2, TILE_SIZE - inset, 0.082, depth, stone, 0.004);
            slab(inset / 2, top + 0.074, half - depth / 2, TILE_SIZE - inset, 0.022, depth, cap, 0.004);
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
    }
  }
  const surfaceVoxel = colVoxels?.find(v => v.y === elevation);
  const surfaceKind = surfaceVoxel?.module || surfaceVoxel?.kind || tile.voxelKind;
  const isSculpted3DTop = handledByVoxel3D && (surfaceKind === 'buttress' || surfaceKind === 'stair');
  if (!isSculpted3DTop) {
    slab(0,floor-.06,0,TILE_SIZE,.028,TILE_SIZE,stone,.004,handledByVoxel3D);
  }
  for (dir=0; dir<4; dir++) {
    if (handledByVoxel3D) break;
    const n = neighbors[dir];
    if (n && n.elevation >= elevation) continue;
    const bottom = n ? BASE_FOUNDATION + n.elevation*TIER_HEIGHT : 0;
    if (cantilevered || vaultedTower) {
      if (tile.waterConnections[dir]) continue;
      slab(0, floor - 0.14, wall, 2 * wall, 0.05, 0.055, trim);
      slab(0, floor - 0.085, wall, 2 * wall, 0.065, 0.085, cap);
      if (!stair && !pool && !channel && n?.blockType !== 'stair') {
        const depth = curb;
        const exposed = nb => !nb || (nb.elevation < elevation && nb.blockType !== 'stair');
        const inset = exposed(neighbors[(dir+1)%4]) ? depth : 0;
        slab(inset/2,top-.012,half-depth/2,TILE_SIZE-inset,.082,depth,stone,.004);
        slab(inset/2,top+.074,half-depth/2,TILE_SIZE-inset,.022,depth,cap,.004);
      }
      continue;
    }
    if (bottom > 0) slab(0,0,(wall+half)/2,2*wall,bottom-.004,half-wall,stone,.004);
    const rows = Math.max(1,Math.round((floor-bottom-0.12)/0.24));
    const height = (floor-bottom-0.12)/rows;
    for (let j=0; j<rows; j++) {
      const count = j%2 ? 3 : 2;
      for (let k=0;k<count;k++) {
        const w = 2*wall/count;
        slab(-wall+(k+0.5)*w,bottom+j*height,wall,w-0.009,height-0.012,0.028,
          shade(stone,rng.range(0.82,1.02)),0.003);
      }
    }
    if (floor-bottom > .8 && !tile.waterConnections[dir] && n?.blockType !== 'stair'
      && (channel || floor-bottom > 1.5 || detail.chance(.38))) {
      const stories = Math.max(1,Math.ceil((floor-bottom)/(2*TIER_HEIGHT)));
      const pitch = (floor-bottom)/stories;
      for (let level=0; level<stories; level++) {
        const base=bottom+level*pitch;
        arcade(base+.08,base+pitch-.17);
        if (level) slab(0,base-.06,wall,2*wall,.09,.09,course);
      }
    }
    // Keep the projecting foot and cornice out of the falling sheet.
    if (tile.waterConnections[dir]) continue;
    slab(0,bottom,wall,2*wall,0.065,0.10,course);
    if (floor-bottom >= 2.1*TIER_HEIGHT && !stair && !pool && !channel) {
      // Cantilevered corbel bracket ledge for dramatic hanging-platform drops.
      slab(0,floor-0.23,wall,2*wall,0.075,0.135,course);
      slab(0,floor-0.16,wall,2*wall,0.065,0.165,cap);
    }
    slab(0,floor-0.14,wall,2*wall,0.05,0.055,trim);
    slab(0,floor-0.085,wall,2*wall,0.065,0.085,cap);
    if (!tile.waterConnections[dir] && !stair && !pool && !channel && n?.blockType !== 'stair') {
      const depth = curb;
      const exposed = n => !n || (n.elevation < elevation && n.blockType !== 'stair');
      const inset = exposed(neighbors[(dir+1)%4]) ? depth : 0;
      slab(inset/2,top-.012,half-depth/2,TILE_SIZE-inset,.082,depth,stone,.004);
      slab(inset/2,top+.074,half-depth/2,TILE_SIZE-inset,.022,depth,cap,.004);
    }
  }
  dir = 2;
  // The bed, temple and stair assemblies cover the inner floor.
  // Emit just the visible border and a single unbroken inset for plazas.
  const isButtressTop = handledByVoxel3D && (surfaceKind === 'buttress' || surfaceKind === 'stair' || surfaceKind === 'bridge' || surfaceKind === 'platform') && kind === 'plaza';
  if (!pool && !channel && !isButtressTop && !(handledByVoxel3D && surfaceKind === 'stair')) {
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
  if (kind === 'shrine' || kind === 'pavilion') {
    dir = tile.facing;
    const temple = kind === 'shrine';
    const joinedHall = !temple && links.some(Boolean);
    const roofType = joinedHall ? 'terrace' : spans.pick(temple
      ? ['vault','terrace'] : ['vault','awning','terrace']);
    const timber = roofType === 'awning' || (!temple && spans.chance(.4));
    const h = temple ? detail.range(.98,1.28) : parts.joinHeight;
    const radius = temple ? 0.10 : 0.087;
    slab(0,top,0,1.24,0.055,1.24,course);
    slab(0,top+0.06,0,1.15,0.055,1.15,cap);
    // Neighboring halls share a landing. Corner columns stay inside their own footprint.
    const inset = half - radius*1.6 - .075;
    const bays = Math.max(1,Math.round(2*inset/bayWidth));
    const roof = top+h+0.12;
    const support = x => {
      if (!timber) return column(x,inset,top+.12,h,radius);
      slab(x,top+.12,inset,.21,.11,.21,course);
      parts.beam([x,top+.23,inset],[x,roof,inset],.095,.095);
      for (const y of [top+.24,roof-.13]) parts.beam([x,y,inset],[x,y+.055,inset],.12,.12,parts.bronze);
    };
    for (dir=0;dir<4;dir++) {
      const n = neighbors[dir];
      const joined = !temple && n?.blockType === 'pavilion' && n.elevation === elevation;
      const entrance = tile.waterConnections[dir] || landings[dir] || n?.blockType === 'stair' || dir === tile.facing;
      if (joined) {
        slab(0,top+.06,.60,1.14,.055,.12,cap);
      }
      support(-inset);
      parts.beam([-.56,roof,inset],[.56,roof,inset],.085,.11);
      if (entrance && !temple) parts.arch(roof-.24,inset,inset*2,.24,.082);
      if (timber) {
        for (const side of [-1,1]) {
          parts.beam([side*inset,roof-.24,inset],[side*(inset-.24),roof,inset],.045,.045);
        }
      }
      if (!entrance && !joined) {
        for (let i=1;i<bays;i++) support(inset*(2*i/bays-1));
        if (temple || spans.chance(.7)) {
          parts.screen(-inset,top+.19,inset,2*inset,h*(temple ? .69 : .38));
        }
      }
    }
    dir = tile.facing;
    if (temple) {
      slab(0,top+.12,0,.49,h,.49,course);
      slab(0,top+0.12,0.25,0.39,h*0.78,0.05,shade(course,0.25));
      slab(0,top+0.12,0.28,0.26,h*0.7,0.04,new THREE.Color(0xffbf57));
      for (dir=0;dir<4;dir++) {
        if (!tile.waterConnections[dir]) continue;
        waterPlane(springRadius,.245,half,top+springLevel);
        slab(0,top+.09,.60,springRadius*2,.05,.12,course,.004);
        for (const side of [-1,1]) slab(side*(springRadius+.024),top+.12,.4525,.048,.045,.415,trim,.004);
      }
      dir = tile.facing;
    }
    if (roofType === 'awning') {
      parts.cover(roof+.115,inset,inset,spans.range(.05,.068),true);
    } else if (roofType === 'vault') {
      slab(0,roof,0,1.17,.085,1.17,cap);
      parts.cover(roof+.1,.54,.56,spans.range(.25,.49),false);
      for (dir=0;dir<4;dir++) parts.frieze(roof,.59,1.12,.09);
    } else {
      loft(0,0,[[roof,0.55,0.55,course],[roof+0.08,0.59,0.59,stone],
        [roof+0.115,0.6,0.6,trim],[roof+0.155,half-.025,half-.025,ivory],
        [roof+0.21,half-.025,half-.025,cap],[roof+0.21,0.54,0.54,cap],[roof+0.17,0.51,0.51,course]]);
      const tiers = detail.int(0, temple ? 4 : 2);
      for (let k=0;k<tiers;k++) {
        const span = 0.96 - k*0.17;
        slab(0,roof+0.18+k*0.085,0,span,0.08,span,k===tiers-1 ? cap : stone);
      }
      const teeth = detail.int(4,8);
      for (dir=0;dir<4;dir++) for(let i=-teeth;i<=teeth;i++) {
        slab(i*.51/teeth,roof+.015,.59,.25/teeth,.055,.045,ivory,.004);
      }
      for (dir=0;dir<4;dir++) parts.frieze(roof+.14,half-.016,1.21,.078);
    }
  } else if (kind === 'apiary') {
    dir = tile.facing;
    // Stepped stone plinth with a cedar-and-bronze louvered skep cabinet
    slab(0,top,0,.78,.08,.78,course);
    slab(0,top+.08,0,.64,.05,.64,cap);
    slab(0,top+.13,0,.46,.42,.46,course);
    // Warm bronze bands & recessed flight slots
    for (let k=0;k<3;k++) {
      const y = top+.20+k*.11;
      slab(0,y,.235,.32,.032,.03,trim);
      slab(0,y,-.235,.32,.032,.03,trim);
    }
    slab(0,top+.55,0,.58,.06,.58,cap);
    loft(0,0,[[top+.61,.24,1,trim],[top+.71,.16,.8,ivory],[top+.79,.05,1,trim]],8);
  } else if (kind === 'pillar') {
    slab(0,top,0,0.54,0.1,0.54,stone);
    const shaft = links.some(Boolean) ? parts.joinHeight : detail.range(.76,1.46);
    column(0,0,top+.11,shaft,detail.range(.106,.156));
    for (dir=0;dir<4;dir++) {
      if (!links[dir]) continue;
      slab(0,top+.12+shaft,half/2,.27,.12,half,course);
      for (const side of [-1,1]) slab(side*.14,top+.17+shaft,half/2,.032,.06,half,trim);
    }
    dir=tile.facing;
    const facets = detail.int(4,9)*2;
    const crown = top+shaft+(links.some(Boolean) ? .25 : .12);
    loft(0,0,[[crown,.14,1,course],[crown+.09,.17,.7,trim],[crown+.19,.05,1,ivory]],facets);
  } else if (kind === 'plaza' && !isButtressTop) {
    // Derive every dimension from the inset, including the angular
    // clearance between petals. Keep one design across the court.
    const petals = 2*order.int(4,6);
    const radius = plazaInset - curb*.5;
    const step = tau/petals;
    // Keep mortar width constant as petal count changes.
    const shoulder = step/2 - Math.asin(.006/(.49*radius));
    const point = (angle,r) => [r*radius*Math.cos(angle),top+.002,r*radius*Math.sin(angle)];
    for (let k=0;k<petals;k++) {
      const a = step*k;
      const tip = point(a,.85), root = point(a,.18);
      tri(root,tip,point(a-shoulder,.49),trim);
      tri(root,point(a+shoulder,.49),tip,course);
      tri(point(0,0),point(a+step,.14),point(a,.14),trim);
      const segments = Math.ceil(24/petals);
      for (let i=0;i<segments;i++) {
        const left=a+i*step/segments, right=left+step/segments;
        quad(point(left,.94),point(right,.94),point(right,1),point(left,1),course);
      }
    }
  } else if (kind === 'grove') {
    slab(0,top,0,1.03,0.05,1.03,new THREE.Color(palette.soil));
    for(dir=0;dir<4;dir++) {
      if (!landings[dir]) {
        slab(.045,top,.535,1.07,.09,.09,course,.004);
        continue;
      }
      const gap = bridgeDepth/2;
      for (const end of [-.49,.58]) {
        const start = Math.sign(end)*gap;
        slab((start+end)/2,top,.535,Math.abs(end-start),.09,.09,course,.004);
      }
      slab(0,top,half-.1,bridgeDepth,.064,.2,cap,.004);
    }
    dir=2;
    for (dir=0;dir<4;dir++) {
      const n = neighbors[dir];
      if (!n || n.elevation >= elevation || n.blockType === 'stair' || !spans.chance(.5)) continue;
      const height = spans.range(.21,.41);
      for (const x of [-.48,0,.48]) parts.beam([x,top+.1,.54],[x,top+.1+height,.54],.05,.05);
      parts.screen(-.48,top+.1,.54,.96,height);
    }
    dir=2;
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
  } else if (stair && !(handledByVoxel3D && surfaceKind === 'stair')) {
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
      slab(0,base+0.005,start+(i+0.5)*run,0.88,h+0.014,run,cap,0.006);
    }
    for(const s of [-1,1]) {
      const u=s*0.50;
      const line=(t,off,dy)=>[u+off,base+rise*(1-t)+dy,start+t*TILE_SIZE];
      for(const side of [-0.08,0.08]) quad(line(0,side,-0.04),line(1,side,-0.04),line(1,side,0.15),line(0,side,0.15),course);
      quad(line(0,-0.08,0.15),line(1,-0.08,0.15),line(1,0.08,0.15),line(0,0.08,0.15),stone);
    }
  }
  if (pool || channel || kind === 'shrine') {
    const spring = kind === 'shrine';
    const w = pool ? half : spring ? springRadius : channelRadius;
    const y = waterHeight(tile);
    // Each quadrant owns its corner. Open arms share a fixed throat width
    // across plots, while the central crossing stays clear of masonry.
    if (channel) {
      const reach = half-w;
      const middle = (half+w)/2;
      for (dir=0;dir<4;dir++) {
        slab(middle,floor,middle,reach,.14,reach,stone,.004);
        if (!tile.waterConnections[dir] || !tile.waterConnections[(dir+3)%4]) continue;
        slab(middle,top,middle,reach-0.02,0.06,reach-0.02,cap);
        loft(middle,middle,[[top+0.06,0.13,1,course],[top+0.19,0.10,1,trim],
          [top+0.23,0.12,1,ivory]],8);
      }
    }
    const ports = tile.waterConnections;
    const crossing = hasBridge(world,tile);
    if (crossing) {
      dir = ports[0] ? 0 : 1;
      parts.bridge(top+.004,2*(w+curb*.7),bridgeDepth);
    }
    dir=2;
    if (!spring) waterPlane(channelRadius,-channelRadius,channelRadius,y);
    for(dir=0;dir<4;dir++) {
      if (pool) waterPlane(channelRadius,channelRadius,half,y,ports[dir] ? neighbors[dir] : null,half);
      if (!ports[dir]) {
        if (spring) continue;
        if (channel) slab(0,floor,(half+w)/2,w*2,.14,half-w,stone,.004);
        const gap = crossing ? bridgeDepth/2+curb*.4 : 0;
        const length = crossing ? half-gap : TILE_SIZE;
        const base = pool ? floor-.028 : top;
        for (const side of crossing ? [-1,1] : [0]) {
          const u = side*(gap+length/2);
          slab(u,base,half-curb/2,length,top+.09-base,curb,course,.004);
          slab(u,top+.094,half-curb/2,length,.026,curb,cap,.004);
        }
        continue;
      }
      const target = waterNeighbor(world, tile, CARDINAL_DIRS[dir]) || neighbors[dir];
      if (!target) continue;
      if (channel) waterPlane(w, w, half, y, target);
      if (pool && target.blockType !== 'canal') {
        const length = half - channelRadius;
        for (const side of [-1, 1]) slab(side * (half - length / 2), floor - .028, half - curb / 2,
          length, top + .12 - floor + .028, curb, cap, .004);
      }
      const drop = y - waterHeight(target);
      if (!tile.waterFlow || drop < .001) continue;
      const width = Math.min(w,target.blockType === 'shrine' ? springRadius : channelRadius);
      const run = fallRun(drop);
      const point=(side,t)=>[side*width*(1-.09*t),y-drop*t*t,half+run*t,t*t,side];
      finish = 2;
      const segments = Math.ceil(4*Math.sqrt(drop/TIER_HEIGHT));
      for(let i=0;i<segments;i++) {
        const a=i/segments, b=(i+1)/segments;
        quad(point(-1,a),point(-1,b),point(1,b),point(1,a),water);
      }
      finish = 0;
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geo.setAttribute('surface',new THREE.Float32BufferAttribute(surface,3));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.tileIndex=tile.index;
  return mesh;
}
