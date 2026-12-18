import * as THREE from 'three';

// One program and draw per parcel. Surface.x distinguishes stone, water,
// falling water and grass. Surface.y stores blade length or progress down a cascade.
export function terraceMaterial(time, seed) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.84,
  });
  const shared = `
    uniform float seasonTime;
    varying vec3 gardenPosition;
    varying vec2 gardenSurface;
  `;
  material.onBeforeCompile = shader => {
    shader.uniforms.seasonTime = time;
    shader.uniforms.grainSeed = { value: (seed >>> 0) % 4093 };
    shader.vertexShader = shared + 'attribute vec2 surface;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
      #include <begin_vertex>
      gardenPosition = (modelMatrix * vec4(position,1.)).xyz;
      gardenSurface = surface;
      if (surface.x > 2.5 && surface.x < 3.5) {
        float wind = sin(dot(gardenPosition.xz,vec2(2.3,1.8)) + seasonTime*1.7)
          + .35*sin(gardenPosition.z*8. - seasonTime*3.);
        transformed.xz += vec2(.19,.08)*surface.y*wind;
      }
    `);
    shader.fragmentShader = shared + `
      uniform float grainSeed;
      float grainHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(grainHash(i),grainHash(i+vec2(1,0)),f.x),
          mix(grainHash(i+vec2(0,1)),grainHash(i+1.),f.x),f.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = gardenPosition;
      float finish = gardenSurface.x;
      if (finish < .5) {
        vec2 uv = vec2(p.x+.71*p.z,p.y+.29*p.z-.24*p.x) + grainSeed*.013;
        float warp = grain(uv*3.1)+.26*grain(uv*11.);
        float vein = abs(sin(uv.y*26.+warp*4.));
        float stratum = smoothstep(.02,.26,vein);
        diffuseColor.rgb *= .78+.15*stratum+.14*warp+.16*(grain(uv*92.)-.5);
      } else if (finish < 2.5) {
        // A common world-space phase crosses the lip and rejoins the
        // lower pool. Lighten the middle of the sheet without changing either seam.
        float t = seasonTime;
        float fall = gardenSurface.y;
        float drift = 4.*fall*(1.-fall);
        vec2 uv = p.xz + p.y*vec2(.31,.43);
        float a = grain(uv*3.6+vec2(.28*t,-.19*t));
        float b = grain(uv*8.+vec2(-.21*t,.34*t)+a);
        float ripple = smoothstep(.62,.79,b);
        float glint = smoothstep(.68,.8,a)*ripple;
        diffuseColor.rgb *= .82+.23*a+.1*b;
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.76,.97,.91),
          .1*ripple+.15*glint+.06*drift*b);
      } else if (finish < 3.5) {
        diffuseColor.rgb *= .50+3.4*gardenSurface.y;
      } else if (finish < 4.5) {
        float knots=grain(p.xz*4.+p.y);
        diffuseColor.rgb *= .87+.16*sin(165.*(p.x+p.z)+knots*8.)+.16*knots;
      } else if (finish > 6.5) {
        diffuseColor.rgb *= .96+.04*sin(p.x*220.)*cos(p.z*220.);
      }
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      if (finish > .5 && finish < 2.5) roughnessFactor=.46;
      if (finish > 4.5 && finish < 6.5) roughnessFactor=.32;
    `).replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      if (finish > 4.5 && finish < 5.5) metalnessFactor=.63;
    `).replace('#include <opaque_fragment>', `
      if (finish > .5 && finish < 2.5) {
        outgoingLight = mix(diffuseColor.rgb*1.05,outgoingLight,.16);
      }
      #include <opaque_fragment>
    `);
  };
  return material;
}
