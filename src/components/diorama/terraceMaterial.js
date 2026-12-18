import * as THREE from 'three';

// One program and draw per parcel. Surface.x distinguishes stone, water,
// falling water and grass. Surface.y stores the blade's free length.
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
        float t = seasonTime;
        vec2 uv = p.xz;
        if (finish > 1.5) uv=vec2((p.x+p.z)*2.8,p.y*.65+t*.94);
        float a = grain(uv*4.+vec2(.55*t,-.25*t));
        float b = grain(uv*7.+vec2(-.37*t,.42*t)+a);
        float caustic = 1.-smoothstep(.005,.09,abs(a-b));
        float glint = smoothstep(.70,.96,b);
        diffuseColor.rgb *= .66+.56*a;
        diffuseColor.rgb += vec3(.55,.89,1.)*(caustic*.16+glint*.65);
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
      if (finish > .5 && finish < 2.5) roughnessFactor=.24;
      if (finish > 4.5 && finish < 6.5) roughnessFactor=.32;
    `).replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      if (finish > 4.5 && finish < 5.5) metalnessFactor=.63;
    `);
  };
  return material;
}
