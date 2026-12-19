import { Color } from 'three';
import { DeterministicRng } from '../../flower/determinism.js';

// All pieces consume the same local edge frame and emit triangles directly
// into the owning parcel. A shared order fixes join heights across seams.
export function architecturalParts(seed, { quad, tri, slab, finish, ivory, trim }) {
  const order = new DeterministicRng('spans:' + seed);
  const wood = new Color(0x87512e);
  const bronze = new Color(0xd29951);
  const glaze = new Color().setHSL(order.range(.48,.63),order.range(.42,.78),order.range(.25,.42));
  const fabric = new Color().setHSL(order.range(.035,.12),.58,.69);
  const unit = order.range(.115,.19);
  const joinHeight = order.range(.88,1.14);

  // Extrude a rectangular section along any line in the facade plane.
  function beam(a,b,width,depth,material=wood) {
    const dx=b[0]-a[0], dy=b[1]-a[1];
    const scale=width/(2*Math.hypot(dx,dy));
    const ring = ([x,y,z]) => [[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j]) =>
      [x-dy*scale*i,y+dx*scale*i,z+j*depth/2]);
    const start=ring(a), end=ring(b);
    finish(material===bronze ? 5 : 4);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      quad(start[i],start[j],end[j],end[i],material);
    }
    quad(...start,material);
    quad(...end,material);
    finish(0);
  }

  function screen(x,y,z,width,height) {
    const cols=Math.max(2,Math.round(width/unit));
    const rows=Math.max(1,Math.round(height/unit));
    const dx=width/cols, dy=height/rows;
    for(const level of [y,y+height]) beam([x,level,z],[x+width,level,z],.04,.05);
    finish(5);
    for(let i=0;i<cols;i++) for(let j=0;j<rows;j++) {
      const u=x+i*dx,v=y+j*dy;
      for(const sign of [-1,1]) {
        const a=v+(sign<0?dy:0), b=v+(sign>0?dy:0);
        quad([u,a,z],[u+.015,a,z],[u+dx,b,z],[u+dx-.015,b,z],bronze);
      }
    }
    finish(0);
  }

  function frieze(y,z,span,height) {
    const count=Math.max(2,Math.round(span/unit));
    const pitch=span/count;
    finish(6);
    for(let i=0;i<count;i++) {
      const u=(i+.5)*pitch-span/2;
      slab(u,y,z,pitch-.006,height,.026,glaze,.002);
      const point=(x,t)=>[u+pitch*x,y+height*t,z+.015];
      quad(point(-.36,.5),point(0,.92),point(.36,.5),point(0,.08),i%2 ? bronze : ivory);
    }
    finish(0);
  }

  function arch(y,z,span,rise,depth) {
    const steps=Math.max(6,Math.ceil(span/unit)*2);
    const point=(i)=>[Math.cos(i*Math.PI/steps)*span/2,y+rise*Math.sin(i*Math.PI/steps),z];
    for(let i=0;i<steps;i++) beam(point(i),point(i+1),.065,depth,i===steps/2 ? bronze : wood);
  }

  // The roof is sampled as a surface over the support rectangle. The
  // same dimensions drive ribs, seams, glazed courses and hanging hems.
  function cover(y,radius,depth,rise,tensioned) {
    const steps=Math.ceil(radius/unit)*4;
    const bays=Math.ceil(depth*2/unit);
    const point=(i,j)=>{
      const u=2*i/steps-1,v=2*j/bays-1;
      const lift=tensioned ? -(1-u*u*v*v)*rise : Math.sqrt(Math.max(0,1-u*u))*rise;
      return [u*radius,y+lift,v*depth];
    };
    finish(tensioned ? 7 : 6);
    for(let i=0;i<steps;i++) {
      const tint=tensioned ? (i%5 ? fabric : trim) : (i%6 ? glaze : bronze);
      for(let j=0;j<bays;j++) quad(point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1),tint);
      if (tensioned) for(const j of [0,bays]) {
        const a=point(i,j), b=point(i+1,j);
        tri(a,b,[(a[0]+b[0])/2,a[1]-.075,a[2]],tint);
      }
    }
    finish(0);
    if (!tensioned) for(const z of [-depth,depth]) arch(y,z,radius*2,rise,.055);
  }

  function bridge(y,span,depth) {
    // A continuous deck and rails follow the same camber. Adjacent
    // planks share their end section even where the tangent changes.
    const steps=6;
    const rise=depth*.11, thickness=depth*.055;
    const railHeight=depth*.32, railWidth=depth*.055;
    const curve=t=>y+thickness+4*rise*t*(1-t);
    function ribbon(offset,width,lift,height,tint,tag) {
      finish(tag);
      const section=t=>{
        const x=span*(t-.5), bottom=curve(t)+lift;
        return [[x,bottom,offset-width/2],[x,bottom+height,offset-width/2],
          [x,bottom+height,offset+width/2],[x,bottom,offset+width/2]];
      };
      let prev=section(0);
      quad(...prev,tint);
      for(let i=1;i<=steps;i++) {
        const next=section(i/steps);
        for(let k=0;k<4;k++) {
          const j=(k+1)%4;
          quad(prev[k],prev[j],next[j],next[k],tint);
        }
        prev=next;
      }
      quad(...prev,tint);
      finish(0);
    }
    ribbon(0,depth,-thickness,thickness,wood,4);
    for(const side of [-1,1]) {
      const z=side*(depth/2-railWidth);
      ribbon(z,railWidth,railHeight,railWidth,bronze,5);
      for(let i=0;i<=steps;i+=2) {
        const t=i/steps,x=span*(t-.5),base=curve(t);
        beam([x,base,z],[x,base+railHeight,z],railWidth,railWidth);
      }
    }
  }

  return { beam, screen, frieze, arch, cover, bridge, joinHeight, bronze };
}
