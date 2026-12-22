import { Color } from 'three';
import { DeterministicRng } from '../../flower/determinism.js';

// All pieces consume the same local edge frame and emit triangles directly
// into the owning parcel. A shared order fixes join heights across seams.
export function architecturalParts(seed, {
  quad, tri, slab, glowTri, glowQuad, glowBox, finish, ivory, trim, stone, course, cap, leaf,
}) {
  const order = new DeterministicRng('spans:' + seed);
  const wood = new Color(0x87512e);
  const bronze = new Color(0xd29951);
  const glaze = new Color().setHSL(order.range(.48,.63),order.range(.42,.78),order.range(.25,.42));
  const fabric = new Color().setHSL(order.range(.035,.12),.58,.69);
  const unit = order.range(.115,.19);
  const joinHeight = order.range(.88,1.14);
  const stoneCol = stone || ivory;
  const courseCol = course || trim;
  const capCol = cap || ivory;
  const leafCol = leaf || new Color(0x4a8646);
  const darkRecess = courseCol.clone().multiplyScalar(0.32);
  const warmGlowDefault = new Color(0xffd274);
  const emitGlowTri = glowTri || ((a, b, c, _phase, col) => {
    finish(5);
    tri(a, b, c, col || warmGlowDefault);
    finish(0);
  });
  const emitGlowQuad = glowQuad || ((a, b, c, d, _phase, col) => {
    finish(5);
    quad(a, b, c, d, col || warmGlowDefault);
    finish(0);
  });
  const emitGlowBox = glowBox || ((u, y, v, w, h, d, _phase, col, closeBottom = true) => {
    finish(5);
    slab(u, y, v, w, h, d, col || warmGlowDefault, 0.002, closeBottom);
    finish(0);
  });

  // Extrude a rectangular section along any line in the facade plane.
  function beam(a,b,width,depth,material=wood) {
    const dx=b[0]-a[0], dy=b[1]-a[1];
    const len=Math.hypot(dx,dy);
    if (len < 1e-6) return;
    const scale=width/(2*len);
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
        const zz = z + (sign > 0 ? 0.002 : -0.002);
        quad([u,a,zz],[u+.015,a,zz],[u+dx,b,zz],[u+dx-.015,b,zz],bronze);
      }
    }
    finish(0);
  }

  function frieze(y,z,span,height) {
    const count=Math.max(2,Math.round(span/unit));
    const pitch=span/count;
    // Burnished bronze top & bottom border moldings framing the glazed Babylonian tiles
    finish(5);
    slab(0,y-0.004,z+0.004,span+0.006,0.011,0.032,bronze,.002);
    slab(0,y+height-0.007,z+0.004,span+0.006,0.011,0.032,bronze,.002);
    finish(6);
    for(let i=0;i<count;i++) {
      const u=(i+.5)*pitch-span/2;
      slab(u,y+0.004,z,pitch-.006,Math.max(0.016,height-0.008),.026,glaze,.002);
      const point=(x,t)=>[u+pitch*x,y+height*t,z+.016];
      quad(point(-.34,.5),point(0,.86),point(.34,.5),point(0,.14),i%2 ? bronze : ivory);
      // Inner glazed diamond accent for crisp Mesopotamian rosette rhythm
      quad(point(-.14,.5),point(0,.66),point(.14,.5),point(0,.34),i%2 ? ivory : glaze);
    }
    finish(0);
  }

  function arch(y,z,span,rise,depth) {
    const steps=Math.max(6,Math.ceil(span/unit)*2);
    const point=(i)=>[Math.cos(i*Math.PI/steps)*span/2,y+rise*Math.sin(i*Math.PI/steps),z];
    const mid = Math.floor(steps / 2);
    for(let i=0;i<steps;i++) {
      const isKey = i === mid || (steps % 2 === 0 && i === mid - 1);
      beam(point(i),point(i+1),isKey ? .078 : .064,isKey ? depth*1.12 : depth,isKey ? bronze : wood);
    }
    // Sculpted keystone accent at crown & subtle impost caps at springing points
    finish(5);
    slab(0, y + rise - 0.032, z, 0.088, 0.095, depth * 1.24, bronze, 0.003);
    for (const side of [-1, 1]) {
      slab(side * span * 0.5, y - 0.025, z, 0.075, 0.045, depth * 1.18, bronze, 0.002);
    }
    finish(0);
  }

  // The roof is sampled as a surface over the support rectangle. The
  // same dimensions drive ribs, seams, glazed courses and hanging hems.
  function cover(y,radius,depth,rise,tensioned) {
    const steps=Math.ceil(radius/unit)*4;
    const bays=Math.ceil(depth*2/unit);
    const point=(i,j)=>{
      const u=2*i/steps-1,v=2*j/bays-1;
      // Graceful catenary sag between corner tie-points for tensioned cloth; crisp barrel vault otherwise
      const lift=tensioned
        ? -(1 - 0.55*(u*u + v*v) + 0.1*u*u*v*v)*rise
        : Math.sqrt(Math.max(0,1-u*u))*rise;
      return [u*radius,y+lift,v*depth];
    };
    finish(tensioned ? 7 : 6);
    for(let i=0;i<steps;i++) {
      const tint=tensioned ? (i%4===0 ? trim : i%2 ? fabric : ivory) : (i%5===0 ? bronze : glaze);
      for(let j=0;j<bays;j++) quad(point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1),tint);
      if (tensioned) for(const j of [0,bays]) {
        const a=point(i,j), b=point(i+1,j);
        const dropHem = i % 2 ? .068 : .052;
        tri(a,b,[(a[0]+b[0])/2,a[1]-dropHem,a[2]],i%4===0 ? trim : fabric);
      }
    }
    if (tensioned) {
      // Subtle bronze corner tension finials/grommets
      finish(5);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          slab(sx * radius, y + 0.004, sz * depth, 0.055, 0.022, 0.055, bronze, 0.002);
        }
      }
      finish(0);
    } else {
      // Burnished bronze ridge crest bar along the vault apex
      finish(5);
      slab(0, y + rise - 0.006, 0, 0.042, 0.032, depth * 2 + 0.015, bronze, 0.002);
      finish(0);
      for(const z of [-depth,depth]) {
        arch(y,z,radius*2,rise,.055);
        // Recessed sunburst between the bronze springers of each end arch.
        const center = [0,y+.008,z];
        const fan = (angle,scale) => [
          Math.cos(angle)*radius*scale, y+.008+Math.sin(angle)*rise*scale, z,
        ];
        for (let i=0; i<12; i++) {
          const a=i*Math.PI/12, b=(i+1)*Math.PI/12;
          finish(6);
          quad(fan(a,.37),fan(a,.94),fan(b,.94),fan(b,.37),i%2 ? glaze : ivory);
          finish(5);
          tri(center,fan(a,.37),fan(b,.37),bronze);
        }
        finish(0);
      }
    }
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
      // Secondary lower bronze filigree stringer bar along the balustrade
      ribbon(z,railWidth*0.65,railHeight*0.46,railWidth*0.58,bronze,5);
      for(let i=0;i<=steps;i+=2) {
        const t=i/steps,x=span*(t-.5),base=curve(t);
        beam([x,base,z],[x,base+railHeight,z],railWidth,railWidth);
        if (i === 0 || i === steps) {
          finish(5);
          slab(x, base + railHeight + railWidth, z, railWidth * 1.45, railWidth * 0.9, railWidth * 1.45, bronze, 0.002);
          finish(0);
        }
      }
    }
  }

  // Glowing Babylonian architectural window bay along the local +Z wall face (`z`).
  // Variants: 'arched' (single tall arched lantern), 'twin' (paired lancets), 'coffered' (stepped geometric bay).
  function windowBay(u, y, z, w, h, variant = 'arched', phase = 0.5, warmColor = warmGlowDefault) {
    const zPane = z + 0.029;
    const zMullion = z + 0.036;
    const col = warmColor || warmGlowDefault;
    const frameW = Math.max(0.036, Math.min(0.058, w * 0.14));

    if (variant === 'twin') {
      const midPier = Math.max(0.044, w * 0.12);
      const paneW = Math.max(0.065, (w - frameW * 2 - midPier) * 0.5);
      const paneH = Math.max(0.14, h - 0.09);
      const paneY = y + 0.038;
      // Projecting carved stone sill + under-sill apron
      slab(u, y, z + 0.032, w + 0.06, 0.038, 0.056, ivory, 0.002);
      slab(u, y - 0.018, z + 0.024, w + 0.02, 0.020, 0.034, courseCol, 0.002);
      // Outer jambs & central carved ivory mullion colonnette
      for (const sx of [-1, 1]) {
        slab(u + sx * (w * 0.5 - frameW * 0.5), paneY, z + 0.028, frameW, paneH, 0.038, stoneCol, 0.002);
      }
      slab(u, paneY, z + 0.030, midPier, paneH, 0.042, ivory, 0.002);
      finish(5);
      slab(u, paneY, z + 0.032, midPier + 0.014, 0.016, 0.046, bronze, 0.002);
      slab(u, paneY + paneH - 0.018, z + 0.032, midPier + 0.016, 0.018, 0.046, bronze, 0.002);
      finish(0);
      // Twin glowing lancet panes + stepped arch headers & bronze transoms
      const archH = Math.min(0.055, paneW * 0.42);
      const rectH = Math.max(0.08, paneH - archH);
      for (const sx of [-1, 1]) {
        const cx = u + sx * (midPier * 0.5 + paneW * 0.5);
        slab(cx, paneY, z + 0.018, paneW + 0.01, paneH, 0.014, darkRecess, 0.002);
        emitGlowQuad(
          [cx - paneW * 0.5, paneY + 0.004, zPane],
          [cx + paneW * 0.5, paneY + 0.004, zPane],
          [cx + paneW * 0.5, paneY + rectH, zPane],
          [cx - paneW * 0.5, paneY + rectH, zPane],
          phase,
          col,
        );
        // Tapered lancet crown glow
        emitGlowQuad(
          [cx - paneW * 0.5, paneY + rectH, zPane],
          [cx + paneW * 0.5, paneY + rectH, zPane],
          [cx + paneW * 0.24, paneY + paneH - 0.006, zPane],
          [cx - paneW * 0.24, paneY + paneH - 0.006, zPane],
          phase,
          col,
        );
        // Delicate bronze transom & vertical stile mullion (surface.y = 0.0)
        finish(5);
        slab(cx, paneY + rectH * 0.52, zMullion, paneW, 0.012, 0.009, bronze, 0.001);
        slab(cx, paneY + 0.004, zMullion, 0.011, paneH - 0.012, 0.009, bronze, 0.001);
        finish(0);
        // Glazed turquoise spandrel medallion above each lancet
        finish(6);
        slab(cx, paneY + paneH + 0.004, z + 0.036, paneW * 0.72, 0.026, 0.032, glaze, 0.002);
        finish(0);
      }
      // Shared stepped sandstone hood lintel
      slab(u, paneY + paneH, z + 0.030, w + 0.04, 0.034, 0.048, capCol, 0.002);
      slab(u, paneY + paneH + 0.034, z + 0.033, w + 0.07, 0.024, 0.056, trim, 0.002);
    } else if (variant === 'coffered') {
      // Stepped geometric coffered window bay (nested stepped sandstone -> travertine -> glowing amber + bronze grid)
      const outerPad = 0.044;
      const innerPad = 0.034;
      const paneW = Math.max(0.11, w - (outerPad + innerPad) * 2);
      const paneH = Math.max(0.12, h - (outerPad + innerPad) * 2);
      const paneY = y + outerPad + innerPad;
      // Outer stepped sandstone border frame
      slab(u, y, z + 0.024, w, outerPad, 0.036, courseCol, 0.002);
      slab(u, y + h - outerPad, z + 0.024, w, outerPad, 0.036, courseCol, 0.002);
      for (const sx of [-1, 1]) {
        slab(u + sx * (w * 0.5 - outerPad * 0.5), y + outerPad, z + 0.024, outerPad, h - outerPad * 2, 0.036, courseCol, 0.002);
      }
      // Inner stepped travertine/ivory bevel frame
      const inW = w - outerPad * 2;
      const inH = h - outerPad * 2;
      slab(u, y + outerPad, z + 0.030, inW, innerPad, 0.044, ivory, 0.002);
      slab(u, y + h - outerPad - innerPad, z + 0.030, inW, innerPad, 0.044, ivory, 0.002);
      for (const sx of [-1, 1]) {
        slab(u + sx * (inW * 0.5 - innerPad * 0.5), y + outerPad + innerPad, z + 0.030, innerPad, inH - innerPad * 2, 0.044, ivory, 0.002);
      }
      // Subtle projecting brow & sill ledges + glazed ceramic corner tiles
      slab(u, y - 0.018, z + 0.033, w + 0.045, 0.022, 0.056, capCol, 0.002);
      slab(u, y + h, z + 0.033, w + 0.045, 0.024, 0.056, capCol, 0.002);
      finish(6);
      slab(u, y + h - outerPad * 0.85, z + 0.038, paneW * 0.82, 0.024, 0.028, glaze, 0.002);
      finish(0);
      // Warm glowing amber core pane
      slab(u, paneY, z + 0.018, paneW + 0.008, paneH + 0.008, 0.014, darkRecess, 0.002);
      emitGlowQuad(
        [u - paneW * 0.5, paneY, zPane],
        [u + paneW * 0.5, paneY, zPane],
        [u + paneW * 0.5, paneY + paneH, zPane],
        [u - paneW * 0.5, paneY + paneH, zPane],
        phase,
        col,
      );
      // Geometric Babylonian bronze grille mullions + central bronze diamond boss
      finish(5);
      slab(u, paneY, zMullion, 0.013, paneH, 0.010, bronze, 0.001);
      slab(u, paneY + paneH * 0.5 - 0.006, zMullion, paneW, 0.013, 0.010, bronze, 0.001);
      if (paneW >= 0.18) {
        for (const sx of [-1, 1]) {
          slab(u + sx * paneW * 0.25, paneY, zMullion, 0.009, paneH, 0.008, bronze, 0.001);
        }
      }
      slab(u, paneY + paneH * 0.5 - 0.014, zMullion + 0.002, 0.028, 0.028, 0.012, bronze, 0.001);
      finish(0);
    } else {
      // 'arched': Single tall arched Babylonian lantern window
      const paneW = Math.max(0.12, w - frameW * 2);
      const paneY = y + 0.038;
      const paneH = Math.max(0.14, h - 0.095);
      const archRise = Math.min(paneW * 0.44, paneH * 0.34);
      const springY = paneY + paneH - archRise;
      // Projecting carved stone sill + under-sill corbel lip
      slab(u, y, z + 0.033, w + 0.065, 0.038, 0.058, ivory, 0.002);
      slab(u, y - 0.018, z + 0.024, w + 0.02, 0.020, 0.036, courseCol, 0.002);
      // Carved stone jambs with subtle bronze impost bands
      for (const sx of [-1, 1]) {
        const jx = u + sx * (paneW * 0.5 + frameW * 0.5);
        slab(jx, paneY, z + 0.028, frameW, paneH, 0.038, stoneCol, 0.002);
        finish(5);
        slab(jx, springY - 0.012, z + 0.032, frameW + 0.012, 0.016, 0.044, bronze, 0.002);
        finish(0);
      }
      // Recessed backing + glowing amber-gold rectangular body & curved arched crown
      slab(u, paneY, z + 0.018, paneW + 0.008, paneH, 0.014, darkRecess, 0.002);
      emitGlowQuad(
        [u - paneW * 0.5, paneY, zPane],
        [u + paneW * 0.5, paneY, zPane],
        [u + paneW * 0.5, springY, zPane],
        [u - paneW * 0.5, springY, zPane],
        phase,
        col,
      );
      const segs = 4;
      const rx = paneW * 0.5;
      for (let k = 0; k < segs; k++) {
        const a0 = (k / segs) * Math.PI;
        const a1 = ((k + 1) / segs) * Math.PI;
        emitGlowTri(
          [u, springY, zPane],
          [u + Math.cos(a0) * rx, springY + Math.sin(a0) * archRise, zPane],
          [u + Math.cos(a1) * rx, springY + Math.sin(a1) * archRise, zPane],
          phase,
          col,
        );
      }
      // Crisp bronze cross-mullion bars right in front of the warm glow
      finish(5);
      slab(u, paneY, zMullion, 0.013, paneH - 0.006, 0.010, bronze, 0.001);
      slab(u, springY - 0.006, zMullion, paneW, 0.013, 0.010, bronze, 0.001);
      slab(u, paneY + (springY - paneY) * 0.48, zMullion, paneW, 0.010, 0.009, bronze, 0.001);
      finish(0);
      // Stepped Babylonian arch hood with glazed turquoise header accent
      slab(u, paneY + paneH - 0.008, z + 0.032, w + 0.03, 0.034, 0.048, capCol, 0.002);
      finish(6);
      slab(u, paneY + paneH + 0.002, z + 0.039, paneW * 0.88, 0.024, 0.030, glaze, 0.002);
      finish(0);
      slab(u, paneY + paneH + 0.026, z + 0.034, w + 0.065, 0.026, 0.056, trim, 0.002);
    }
  }

  // Unlit stepped recessed geometric coffered relief panel for blank exterior walls.
  function cofferedRelief(u, y, z, w, h) {
    const outer = 0.045;
    const inner = 0.034;
    const coreW = Math.max(0.08, w - (outer + inner) * 2);
    const coreH = Math.max(0.08, h - (outer + inner) * 2);
    const cy = y + h * 0.5;
    // Outer stepped sandstone frame
    slab(u, y, z + 0.022, w, outer, 0.032, courseCol, 0.002);
    slab(u, y + h - outer, z + 0.022, w, outer, 0.032, courseCol, 0.002);
    for (const sx of [-1, 1]) {
      slab(u + sx * (w * 0.5 - outer * 0.5), y + outer, z + 0.022, outer, h - outer * 2, 0.032, courseCol, 0.002);
    }
    // Inner stepped travertine frame
    const inW = w - outer * 2;
    const inH = h - outer * 2;
    slab(u, y + outer, z + 0.028, inW, inner, 0.040, ivory, 0.002);
    slab(u, y + h - outer - inner, z + 0.028, inW, inner, 0.040, ivory, 0.002);
    for (const sx of [-1, 1]) {
      slab(u + sx * (inW * 0.5 - inner * 0.5), y + outer + inner, z + 0.028, inner, inH - inner * 2, 0.040, ivory, 0.002);
    }
    // Recessed warm shadow coffer + glazed turquoise diamond & gilded bronze boss
    slab(u, y + outer + inner, z + 0.017, coreW + 0.006, coreH + 0.006, 0.014, darkRecess, 0.002);
    const dr = Math.min(coreW, coreH) * 0.34;
    const zInlay = z + 0.029;
    finish(6);
    quad([u - dr, cy, zInlay], [u, cy - dr, zInlay], [u + dr, cy, zInlay], [u, cy + dr, zInlay], glaze);
    finish(5);
    slab(u, cy - dr * 0.28, zInlay + 0.004, dr * 0.56, dr * 0.56, 0.014, bronze, 0.002);
    finish(0);
  }

  // Suspended Babylonian bronze-and-amber sanctuary lantern (for pavilion eaves).
  function hangingLantern(u, yTop, v, dropLen = 0.16, phase = 0.5, warmColor = warmGlowDefault) {
    const bodyH = 0.092;
    const bodyW = 0.056;
    const capY = yTop - dropLen;
    const bodyY = capY - bodyH;
    // Vertical bronze suspension rod + stepped pagoda canopy cap
    finish(5);
    slab(u, capY + 0.016, v, 0.012, Math.max(0.02, dropLen - 0.014), 0.012, bronze, 0.001, true);
    slab(u, capY, v, bodyW + 0.032, 0.018, bodyW + 0.032, bronze, 0.002, true);
    slab(u, capY + 0.018, v, bodyW * 0.72, 0.014, bodyW * 0.72, bronze, 0.002, true);
    // Lower bronze bowl base & pendant finial
    slab(u, bodyY - 0.016, v, bodyW + 0.018, 0.016, bodyW + 0.018, bronze, 0.002, true);
    slab(u, bodyY - 0.034, v, 0.018, 0.018, 0.018, bronze, 0.001, true);
    // 4 slender bronze corner cage ribs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        slab(u + sx * (bodyW * 0.52), bodyY, v + sz * (bodyW * 0.52), 0.009, bodyH, 0.009, bronze, 0.001, true);
      }
    }
    finish(0);
    // Warm glowing amber lantern core (finish = 5, surface.y = 1.0)
    emitGlowBox(u, bodyY + 0.004, v, bodyW, bodyH - 0.008, bodyW, phase, warmColor || warmGlowDefault, true);
  }

  // Wall-mounted warm glowing bronze lantern sconce (for arcade piers & loggia back walls).
  // `facingSign`: -1 projects toward -Z (into room from +Z wall), +1 projects toward +Z.
  function wallSconce(u, y, z, phase = 0.5, warmColor = warmGlowDefault, facingSign = -1) {
    const off = facingSign * 0.044;
    const lz = z + off;
    const bw = 0.048;
    const bh = 0.078;
    finish(5);
    // Wall backplate & horizontal bracket arm
    slab(u, y - 0.012, z + facingSign * 0.008, 0.036, 0.085, 0.014, bronze, 0.001, true);
    slab(u, y - 0.010, z + off * 0.52, 0.016, 0.014, Math.abs(off) + 0.012, bronze, 0.001, true);
    // Miniature bronze hood cap & lower base
    slab(u, y + bh + 0.002, lz, bw + 0.020, 0.016, bw + 0.020, bronze, 0.002, true);
    slab(u, y - 0.014, lz, bw + 0.014, 0.014, bw + 0.014, bronze, 0.002, true);
    finish(0);
    // Warm glowing amber sconce lantern core
    emitGlowBox(u, y, lz, bw, bh, bw, phase, warmColor || warmGlowDefault, true);
  }

  // Lush multi-strand draping botanical ivy ribbons (finish = 3, surface.y = strandProgress 0..1)
  // hanging down an exterior stone facade at local +Z (`faceZ`), strictly within ±0.658 (< TILE_SIZE / 2).
  function hangingVines(u0, u1, topY, faceZ, maxDrop, rng) {
    const ivy = leafCol.clone().lerp(new Color(0x295940), 0.38);
    const light = ivy.clone().lerp(new Color(0xbacd68), 0.34);
    for (let strand = 0; strand < 3; strand++) {
      const x = u0 + (strand + 0.5) * (u1 - u0) / 3;
      const length = maxDrop * (strand === 1 ? 0.93 : rng.range(0.42, 0.78));
      const count = Math.max(4, Math.ceil(length / 0.065));
      let last = [x, topY - 0.025, 0.525];
      for (let j = 0; j <= count; j++) {
        const t = j / count;
        const u = x + 0.024 * Math.sin(t * 5 + strand);
        const y = topY - t * length;
        const z = faceZ + 0.010 * Math.sin(t * 8 + strand);
        const root = [u,y,z];
        beam(last, root, 0.009, 0.009, ivy);
        last = root;
        finish(3);
        const s = (j % 2 ? 1 : -1) * (1 - 0.45*t);
        const tip = [u+s*0.063,y-0.068,z+0.009];
        const fold = [u+s*0.034,y-0.031,z+0.026];
        const left = [u+s*0.006,y-0.047,z-0.012];
        const right = [u+s*0.058,y-0.013,z-0.006];
        for (const edge of [left,right]) {
          tri(root, edge, fold, light);
          tri(fold, edge, tip, ivy);
          tri(root, tip, edge, ivy);
        }
      }
    }
    finish(0);
  }


  return {
    beam, screen, frieze, arch, cover, bridge,
    windowBay, cofferedRelief, hangingLantern, wallSconce, hangingVines,
    joinHeight, bronze, glaze, wood,
  };
}
