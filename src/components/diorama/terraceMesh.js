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
  const position = [], color = [];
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
    loft(u, v, [[y, w/2, d/2, tint, bevel], [y+h, w/2, d/2, tint, bevel],
      [y+h+bevel, w/2-bevel, d/2-bevel, shade(tint, 1.08), bevel]]);
  }
  function column(u, v, y, h, radius) {
    const profile = [[0,1.52],[0.06,1.52],[0.09,1.2],[0.12,1.3],[0.15,1],[0.72,0.82],
      [0.79,0.86],[0.82,1.1],[0.85,1],[0.91,1.42],[0.94,1.42]];
    loft(u, v, profile.map(([f, r], i) => [y+f*h,r*radius,i === 5 || i === 6 ? 0.90 : 1,
      i === 3 || i === 7 ? trim : ivory]), 24);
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
    for (const i of [-1,1]) for (const j of [-1,1]) {
      slab(i*0.33,top-0.039,j*0.33,0.658,0.035,0.658,shade(cap,rng.range(0.92,1.04)),0.004);
    }
  }
  if (kind === 'shrine' || kind === 'pavilion') {
    dir = tile.facing;
    const temple = kind === 'shrine';
    const h = (temple ? 1.08 : 0.88) * rng.range(0.95,1.12);
    const radius = temple ? 0.10 : 0.087;
    slab(0,top,0,1.24,0.055,1.24,course);
    slab(0,top+0.06,0,1.15,0.055,1.15,cap);
    for (const i of [-1,1]) for (const j of [-1,1]) column(i*0.425,j*0.425,top+0.12,h,radius);
    if (temple) {
      slab(0,top+0.12,-0.13,0.68,h,0.72,course);
      slab(0,top+0.12,0.24,0.39,h*0.78,0.05,shade(course,0.25));
      slab(0,top+0.12,0.27,0.26,h*0.7,0.04,new THREE.Color(0xffbf57));
      slab(0,top+0.12,0.48,0.38,0.02,0.42,water);
    }
    const roof = top+h+0.12;
    loft(0,0,[[roof,0.55,0.55,course],[roof+0.08,0.59,0.59,stone],
      [roof+0.115,0.6,0.6,trim],[roof+0.155,0.66,0.66,ivory],
      [roof+0.21,0.66,0.66,cap],[roof+0.21,0.54,0.54,cap],[roof+0.17,0.51,0.51,course]]);
    for (dir=0;dir<4;dir++) for(let i=-5;i<=5;i++) slab(i*0.097,roof+0.015,0.59,0.05,0.055,0.045,ivory,0.004);
  } else if (kind === 'pillar') {
    slab(0,top,0,0.54,0.1,0.54,stone);
    column(0,0,top+0.11,1.14,0.142);
  } else if (kind === 'grove') {
    slab(0,top,0,1.03,0.05,1.03,new THREE.Color(palette.soil));
    for(dir=0;dir<4;dir++) slab(0,top,0.535,1.16,0.09,0.09,course);
    dir=2;
    if (!occupied) {
      palm(-0.25,0.18,rng.range(0.75,1.15));
      palm(0.22,-0.18,rng.range(1.12,1.55));
    }
    const green = new THREE.Color(palette.palmLeaf);
    for (let i=0;i<60;i++) {
      const a=rng.next()*tau, u=Math.cos(a)*0.45, v=Math.sin(a)*0.45;
      tri([u-0.045,top+0.05,v],[u+0.04,top+0.05,v+0.04],[u*1.15,top+rng.range(0.12,0.31),v*1.15],shade(green,rng.range(0.6,1.8)));
    }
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
  if (pool || channel) {
    const w=pool?half:0.31;
    const y=top-0.04;
    slab(0,y-0.045,0,2*w,0.04,2*w,water,0.005);
    for(dir=0;dir<4;dir++) {
      if (!tile.waterConnections[dir]) {
        const thickness = half-w;
        if (channel) slab(0,floor,(half+w)/2,1.32,0.14,thickness,stone);
        slab(0,y,half-0.065,1.32,0.125,0.13,course);
        slab(0,y+0.125,half-0.065,1.33,0.034,0.15,cap);
        continue;
      }
      if(channel) slab(0,y-0.05,(half+w)/2,w*2,0.05,half-w,water,0.002);
      const drop=(elevation-neighbors[dir].elevation)*TIER_HEIGHT;
      if(drop<=0) continue;
      const width=Math.min(w,0.29);
      const point=(u,t)=>[u,y-drop*t*t,half-0.04+0.235*t];
      for(let j=0;j<14;j++) {
        const a=(j/7-1)*width,b=a+width/7;
        for(let i=0;i<6;i++) {
          const t=i/6, next=(i+1)/6;
          quad(point(a,t),point(b,t),point(b,next),point(a,next),
            water.clone().lerp(j%4===0?deep:new THREE.Color(0xf4ffff),rng.range(0.12,0.5)+t*0.25));
        }
      }
      falls.push({ dir, y, drop });
    }
    dir=2;
    for(let i=0;i<10;i++){
      const u=rng.range(-w*0.8,w*0.8),v=rng.range(-w,w);
      tri([u,y+0.012,v],[u+0.09,y+0.012,v],[u+0.05,y+0.012,v+0.02],shade(water,1.5));
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.tileIndex=tile.index;
  return mesh;
}
