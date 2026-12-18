import { architecturalParts } from './architecturalParts.js';
import * as THREE from 'three';
import { DeterministicRng } from '../../flower/determinism.js';
import { CARDINAL_DIRS } from '../../world/wfcGenerator.js';

export const TILE_SIZE = 1.32;
export const TIER_HEIGHT = 0.94;
export const BASE_FOUNDATION = 0.52;
const half = TILE_SIZE / 2;
const tau = Math.PI * 2;

// One colored triangle buffer per parcel. Local +Z points out of the selected edge.
export function terraceMesh(world, tile, palette, occupied, material, falls) {
  const { x, z, elevation, blockType: kind } = tile;
  const rng = new DeterministicRng(world.seed + ':' + tile.index);
  // Share the architectural order across a court. Parcel detail has an
  // independent stream so editing a neighboring wall cannot change the roof.
  const order = new DeterministicRng('order:' + world.seed);
  const detail = new DeterministicRng(kind + ':' + world.seed + ':' + tile.index);
  const flutes = order.int(7, 14);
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
  const deep = new THREE.Color(tile.waterFlow ? palette.waterDeep : palette.stoneMain);
  const shade = (c, f) => c.clone().multiplyScalar(f);
  const neighbors = CARDINAL_DIRS.map(({ dx, dz }) => {
    const n = world.tiles[(z + dz) * world.size + x + dx];
    return n?.unlocked && n.x === x + dx ? n : null;
  });
  let dir = 2;
  function vertex([u, y, v], c) {
    const { dx, dz } = CARDINAL_DIRS[dir];
    position.push(u * dz + v * dx, y, v * dz - u * dx);
    color.push(c.r, c.g, c.b);
    surface.push(finish, finish === 3 ? Math.max(0,y-top-0.05) : 0);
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
  function slab(u, y, v, w, h, d, tint, bevel = 0.012) {
    const previous = finish;
    if (tint === water && tile.waterFlow) finish = 1;
    // Tiny bevels are subpixel. Keep the top and four visible sides only.
    if (bevel <= .005 && tint !== water) {
      const corners = [[-1,-1],[-1,1],[1,1],[1,-1]];
      const ring = level => corners.map(([i,j]) => [u+i*w/2,level,v+j*d/2]);
      const low = ring(y), high = ring(y+h+bevel);
      for (let i=0;i<4;i++) {
        const j=(i+1)%4;
        quad(low[i],low[j],high[j],high[i],tint);
      }
      quad(...high,shade(tint,1.08));
      finish = previous;
      return;
    }
    loft(u, v, [[y, w/2, d/2, tint, bevel], [y+h, w/2, d/2, tint, bevel],
      [y+h+bevel, w/2-bevel, d/2-bevel, shade(tint, 1.08), bevel]]);
    finish = previous;
  }
  function column(u, v, y, h, radius) {
    const profile = [[0,1.52],[0.06,1.52],[0.09,1.2],[0.12,1.3],[0.15,1],[0.72,taper],
      [0.79,0.86],[0.82,1.1],[0.85,1],[0.91,1.42],[0.94,1.42]];
    loft(u, v, profile.map(([f, r], i) => [y+f*h,r*radius,i === 5 || i === 6 ? 0.90 : 1,
      i === 3 || i === 7 ? trim : ivory]), flutes*2);
    slab(u, y+0.94*h, v, 3*radius, 0.06*h, 3*radius, cap);
  }
  function palm(u,v,h) {
    const lean = rng.range(-0.2,0.2);
    const trunk = new THREE.Color(palette.palmTrunk);
    const leaf = new THREE.Color(palette.palmLeaf);
    for (let i=0; i<10; i++) {
      const y = top + i*h/10;
      const r = 0.048 - i*0.0016;
      loft(u+lean*(i/10)**2,v,[[y,r,1,trunk],[y+h/10+0.016,r*1.22,1,shade(trunk,0.75+rng.next()*0.55)]],8);
    }
    for (let i=0; i<14; i++) {
      const a = i*2.39996, reach = h*rng.range(0.38,0.6);
      const lift = 0.7 - 0.039*i;
      function frond(t, side) {
        const w = Math.sin(Math.PI*t)*side*reach*0.13;
        return [u+lean+Math.sin(a)*t*reach+Math.cos(a)*w,
          top+h+reach*(lift*t+0.28*Math.sin(t*Math.PI)-0.58*t*t)-Math.abs(w)*0.65,
          v+Math.cos(a)*t*reach-Math.sin(a)*w];
      }
      const green = leaf.clone().lerp(new THREE.Color(0xc5c65b),rng.range(0,0.48));
      for (let j=0; j<8; j++) for (const s of [-1,1]) {
        const t = j/8;
        quad(frond(t,0),frond(t+0.085,s),frond(t+0.185,s*0.74),frond(t+0.125,0),shade(green,s<0?0.68:1));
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
    const bays = Math.max(1,Math.round(TILE_SIZE / bayWidth / Math.sqrt(height)));
    const pitch = TILE_SIZE/bays;
    const radius = Math.min(pitch*.36,height*.46);
    const rise = radius*springRatio;
    const rim = Math.min(radius*.32,.085);
    const spring = ceiling-rise-rim;
    const shadow = shade(course,.34);
    const blocks = 2*Math.ceil(radius*9)+1;
    for (let b=0;b<bays;b++) {
      const center = (b+.5)*pitch-half;
      slab(center,bottom,half+.018,2*radius,spring-bottom,.013,shadow,.002);
      for (const sign of [-1,1]) {
        const offset = center+sign*(radius+rim/2);
        slab(offset,bottom,half+.036,rim,spring-bottom,.075,stone,.005);
        slab(offset,spring-.05,half+.048,rim*1.38,.05,.101,cap,.005);
      }
      const point = (angle,r,z) => [center+Math.cos(angle)*(radius+r),
        spring+Math.sin(angle)*(rise+r),half+z];
      for (let k=0;k<blocks;k++) {
        const a = k*Math.PI/blocks, b = (k+1)*Math.PI/blocks;
        const key = k*2+1 === blocks;
        const z = key ? .1 : .071;
        tri([center,spring,half+.025],point(a,0,.025),point(b,0,.025),shadow);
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
  slab(0,0,0,TILE_SIZE,floor-0.032,TILE_SIZE,stone,0.004);
  for (dir=0; dir<4; dir++) {
    const n = neighbors[dir];
    if (n && n.elevation >= elevation) continue;
    const bottom = n ? BASE_FOUNDATION + n.elevation*TIER_HEIGHT : 0;
    const rows = Math.max(1,Math.round((floor-bottom-0.12)/0.24));
    const height = (floor-bottom-0.12)/rows;
    for (let j=0; j<rows; j++) {
      const count = j%2 ? 3 : 2;
      for (let k=0;k<count;k++) {
        const w = TILE_SIZE/count;
        slab(-half+(k+0.5)*w,bottom+j*height,half,w-0.009,height-0.012,0.028,
          shade(stone,rng.range(0.82,1.02)),0.003);
      }
    }
    if (floor-bottom > .8 && !tile.waterConnections[dir] && n?.blockType !== 'stair'
      && (channel || floor-bottom > 1.5 || detail.chance(.38))) arcade(bottom+.08,floor-.17);
    slab(0,bottom,half,1.32,0.065,0.10,course);
    slab(0,floor-0.14,half,1.32,0.05,0.055,trim);
    slab(0,floor-0.085,half,1.34,0.065,0.085,cap);
    if (!tile.waterConnections[dir] && !stair && !pool && n?.blockType !== 'stair') {
      slab(0,top-0.03,0.60,1.32,0.105,0.11,stone);
      slab(0,top+0.07,0.60,1.33,0.022,0.13,cap);
    }
  }
  dir = 2;
  if (!pool && !channel) {
    const courses = detail.int(2,4);
    const pitch = TILE_SIZE/courses;
    for (let i=0;i<courses;i++) for (let j=0;j<courses;j++) {
      slab((i+.5)*pitch-half,top-.039,(j+.5)*pitch-half,pitch-.005,.035,pitch-.005,
        shade(cap,rng.range(.88,1.04)),.004);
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
    // A continuous colonnade spans level neighboring pavilions. North
    // and west parcels own shared supports. Entry bays stay unobstructed.
    const inset = detail.range(.395,.47);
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
      const entrance = tile.waterConnections[dir] || n?.blockType === 'stair' || dir === tile.facing;
      if (joined) {
        slab(0,top+.06,.60,1.14,.055,.12,cap);
        if (dir===1 || dir===2) {
          for (const x of [-.4,.4]) column(x,half,top+.12,h,radius*.8);
        }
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
      slab(0,top+0.12,-0.13,0.68,h,0.72,course);
      slab(0,top+0.12,0.24,0.39,h*0.78,0.05,shade(course,0.25));
      slab(0,top+0.12,0.27,0.26,h*0.7,0.04,new THREE.Color(0xffbf57));
      for (dir=0;dir<4;dir++) {
        if (!tile.waterConnections[dir]) continue;
        slab(0,top+0.12,0.48,0.44,0.02,0.42,water);
        for (const side of [-1,1]) slab(side*0.25,top+0.12,0.49,0.06,0.08,0.36,trim);
      }
      dir = tile.facing;
    }
    if (roofType === 'awning') {
      parts.cover(roof+.05,inset+.05,inset+.05,spans.range(.10,.19),true);
    } else if (roofType === 'vault') {
      slab(0,roof,0,1.17,.085,1.17,cap);
      parts.cover(roof+.1,.54,.56,spans.range(.25,.49),false);
      for (dir=0;dir<4;dir++) parts.frieze(roof,.59,1.12,.09);
    } else {
      loft(0,0,[[roof,0.55,0.55,course],[roof+0.08,0.59,0.59,stone],
        [roof+0.115,0.6,0.6,trim],[roof+0.155,0.66,0.66,ivory],
        [roof+0.21,0.66,0.66,cap],[roof+0.21,0.54,0.54,cap],[roof+0.17,0.51,0.51,course]]);
      const tiers = detail.int(0, temple ? 4 : 2);
      for (let k=0;k<tiers;k++) {
        const span = 0.96 - k*0.17;
        slab(0,roof+0.18+k*0.085,0,span,0.08,span,k===tiers-1 ? cap : stone);
      }
      const teeth = detail.int(4,8);
      for (dir=0;dir<4;dir++) for(let i=-teeth;i<=teeth;i++) {
        slab(i*.51/teeth,roof+.015,.59,.25/teeth,.055,.045,ivory,.004);
      }
      for (dir=0;dir<4;dir++) parts.frieze(roof+.14,.66,1.21,.078);
    }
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
  } else if (kind === 'plaza') {
    const rays = detail.int(4,10);
    const radius = detail.range(0.18,0.39);
    const point = (angle,r) => [r*Math.cos(angle),top+0.003,r*Math.sin(angle)];
    for (let k=0;k<rays;k++) {
      const a = tau*k/rays;
      const tip = point(a,radius);
      const root = point(a,0.052);
      tri(root,point(a-2/rays,radius*0.44),tip,trim);
      tri(root,tip,point(a+2/rays,radius*0.44),course);
    }
  } else if (kind === 'grove') {
    slab(0,top,0,1.03,0.05,1.03,new THREE.Color(palette.soil));
    for(dir=0;dir<4;dir++) slab(0,top,0.535,1.16,0.09,0.09,course);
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
    const shoots = Math.round(14+32*moisture);
    finish = 3;
    for (let i=0;i<shoots;i++) {
      const angle = detail.next()*tau;
      const r = detail.range(occupied ? 0.30 : 0.06,0.46);
      const u = r*Math.sin(angle), v = r*Math.cos(angle);
      const vigor = detail.range(0.10,0.26)*(0.55+moisture*0.68);
      const tint = green.clone().lerp(trim,(1-moisture)*detail.range(0.2,0.65));
      for (let j=0, blades=detail.int(4,7);j<blades;j++) {
        const a = angle+j*2.4, h = vigor*detail.range(0.65,1.2);
        const point = (t,w) => [u+Math.sin(a)*h*t*t*.72+w*Math.cos(a),
          top+0.05+h*t, v+Math.cos(a)*h*t*t*.72-w*Math.sin(a)];
        const blade = shade(tint,detail.range(0.6,1.5));
        quad(point(0,-0.016),point(0,0.016),point(.58,.011),point(.58,-.011),blade);
        tri(point(.58,-.011),point(.58,.011),point(1,0),blade);
      }
    }
    finish = 0;
  } else if (stair) {
    dir=tile.facing;
    const back=neighbors[(dir+2)%4];
    const front=neighbors[dir];
    const rises = back && back.elevation>elevation;
    const rise = rises ? (back.elevation-elevation)*TIER_HEIGHT : front && front.elevation<elevation ? (elevation-front.elevation)*TIER_HEIGHT : 0;
    const base = rises ? top : top-rise;
    const start = rises ? -half : half;
    const steps=Math.max(2,Math.round(rise/0.11));
    for (let i=0;i<steps;i++) {
      const run=TILE_SIZE/steps;
      const h=rise*(1-i/steps);
      slab(0,base+0.005,start+(i+0.5)*run,0.88,h+0.014,run+0.003,cap,0.006);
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
    const w = pool ? half : spring ? 0.21 : 0.31;
    const y = top + (spring ? 0.15 : -0.04);
    // Each quadrant owns its corner. Open arms share a fixed throat width
    // across plots, while the central crossing stays clear of masonry.
    if (channel) {
      const reach = half-w;
      const middle = (half+w)/2;
      for (dir=0;dir<4;dir++) {
        slab(middle,floor,middle,reach,0.14,reach,stone);
        if (!tile.waterConnections[dir] || !tile.waterConnections[(dir+3)%4]) continue;
        slab(middle,top,middle,reach-0.02,0.06,reach-0.02,cap);
        loft(middle,middle,[[top+0.06,0.13,1,course],[top+0.19,0.10,1,trim],
          [top+0.23,0.12,1,ivory]],8);
      }
    }
    dir=2;
    if (channel) {
      // Crossings need two dry abutments and a straight race below.
      for (dir=0;dir<2;dir++) {
        const ports = tile.waterConnections;
        if (!ports[dir] || !ports[dir+2] || ports[dir+1] || ports[(dir+3)%4]) continue;
        if (kind === 'sluice' || spans.chance(.55)) parts.bridge(y+.16,1.19,spans.range(.28,.44));
      }
      dir=2;
    }
    if (!spring) slab(0,y-0.045,0,2*w,0.04,2*w,water,0.005);
    for(dir=0;dir<4;dir++) {
      if (!tile.waterConnections[dir]) {
        if (spring) continue;
        const thickness = half-w;
        if (channel) slab(0,floor,(half+w)/2,w*2,0.14,thickness,stone);
        slab(0,y,half-0.065,1.32,0.125,0.13,course);
        slab(0,y+0.125,half-0.065,1.33,0.034,0.15,cap);
        continue;
      }
      if(channel) slab(0,y-0.05,(half+w)/2,w*2,0.05,half-w,water,0.002);
      if (pool && neighbors[dir].blockType !== 'canal') {
        for (const side of [-1,1]) slab(side*0.485,y,half-0.06,0.35,0.115,0.12,cap);
      }
      const target = neighbors[dir];
      const drop = (elevation-target.elevation)*TIER_HEIGHT
        + (spring ? 0.19 : 0) - (target.blockType === 'shrine' ? 0.19 : 0);
      if(drop<=0) continue;
      const width=Math.min(w,0.29);
      const point=(u,t)=>[u,y-drop*t*t,half-0.04+0.235*t];
      finish = 2;
      for(let j=0;j<14;j++) {
        const a=(j/7-1)*width,b=a+width/7;
        for(let i=0;i<6;i++) {
          const t=i/6, next=(i+1)/6;
          quad(point(a,t),point(b,t),point(b,next),point(a,next),
            water.clone().lerp(j%4===0?deep:new THREE.Color(0xf4ffff),rng.range(0.12,0.5)+t*0.25));
        }
      }
      finish = 0;
      falls.push({ dir, y, drop });
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geo.setAttribute('surface',new THREE.Float32BufferAttribute(surface,2));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.tileIndex=tile.index;
  return mesh;
}
