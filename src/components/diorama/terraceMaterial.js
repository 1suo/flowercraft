import * as THREE from 'three';

/**
 * Shared single-pass PBR shader for all modular sanctuary parcels.
 * surface.x finish tags:
 *   0 = limestone / mudbrick masonry & soil
 *   1 = horizontal channel & basin water
 *   2 = cascading waterfall sheet (surface.y = normalized fall progress 0..1)
 *   3 = botanical ground tufts (surface.y = blade height for wind sway)
 *   4 = carved cedar timber
 *   5 = cast architectural bronze
 *   6 = glazed ceramic frieze & vault tile
 *   7 = woven linen canopy cloth
 */
export function terraceMaterial(time, seed) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.02,
  });

  const shared = `
    uniform float seasonTime;
    varying vec3 gardenPosition;
    varying vec2 gardenSurface;
  `;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.seasonTime = time;
    shader.uniforms.grainSeed = { value: (seed >>> 0) % 4093 };

    shader.vertexShader = shared + 'attribute vec2 surface;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      gardenPosition = (modelMatrix * vec4(position, 1.0)).xyz;
      gardenSurface = surface;
      if (surface.x > 2.5 && surface.x < 3.5) {
        float wind = sin(dot(gardenPosition.xz, vec2(2.4, 1.9)) + seasonTime * 1.6)
          + 0.3 * sin(gardenPosition.z * 7.0 - seasonTime * 2.6);
        transformed.xz += vec2(0.055, 0.03) * surface.y * wind;
      }
      `,
    );

    shader.fragmentShader = shared + `
      uniform float grainSeed;
      float grainHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float grain(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(grainHash(i), grainHash(i + vec2(1.0, 0.0)), f.x),
          mix(grainHash(i + vec2(0.0, 1.0)), grainHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
    ` + shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec3 p = gardenPosition;
        float finish = gardenSurface.x;

        if (finish < 0.5) {
          // Warm stratified alabaster & limestone grain
          vec2 uv = vec2(p.x + 0.68 * p.z, p.y + 0.25 * p.z - 0.21 * p.x) + grainSeed * 0.013;
          float warp = grain(uv * 3.0) + 0.24 * grain(uv * 10.5);
          float stratum = smoothstep(0.04, 0.28, abs(sin(uv.y * 22.0 + warp * 3.4)));
          diffuseColor.rgb *= 0.88 + 0.09 * stratum + 0.08 * warp + 0.07 * (grain(uv * 72.0) - 0.5);
        } else if (finish < 2.5) {
          // Unified continuous water continuum across horizontal channels (1) and cascades (2):
          // Rotated world coordinates prevent 45-degree isometric axis aliasing on N/S vs E/W falls.
          float t = seasonTime;
          float isFall = step(1.5, finish);
          float fall = isFall * clamp(gardenSurface.y, 0.0, 1.0);

          vec2 ortho = vec2(p.x * 0.857 - p.z * 0.515, p.z * 0.857 + p.x * 0.515);
          vec2 flowUv = vec2(
            ortho.x * (4.2 + 3.6 * isFall),
            ortho.y * 4.2 + p.y * (3.8 + 3.2 * isFall) + t * (0.45 + 1.85 * isFall)
          );

          float waveA = grain(flowUv + vec2(0.18 * t, -0.22 * t));
          float waveB = grain(flowUv * 2.15 + vec2(-0.16 * t, 0.32 * t) + waveA * 0.55);
          float caustic = smoothstep(0.56, 0.88, 0.52 * waveA + 0.48 * waveB);

          // Subtle weir crest aeration at lip (fall ~ 0.06) and plunge pool foam at base (fall > 0.78)
          float lipCrest = isFall * (1.0 - smoothstep(0.0, 0.20, fall)) * (0.16 + 0.18 * waveB);
          float plungeFoam = isFall * smoothstep(0.76, 1.0, fall) * (0.24 + 0.28 * waveB);
          float streak = isFall * (4.0 * fall * (1.0 - fall)) * smoothstep(0.52, 0.86, waveB) * 0.16;

          diffuseColor.rgb *= 0.88 + 0.16 * waveA + 0.10 * waveB;
          vec3 sunlitFoam = vec3(0.93, 0.98, 0.99);
          float highlight = clamp(0.16 * caustic + streak + lipCrest + plungeFoam, 0.0, 0.68);
          diffuseColor.rgb = mix(diffuseColor.rgb, sunlitFoam, highlight);
        } else if (finish < 3.5) {
          // Ground botanical tufts: darker shaded base to sunlit tip without blowout
          diffuseColor.rgb *= clamp(0.74 + 1.65 * gardenSurface.y, 0.70, 1.16);
        } else if (finish < 4.5) {
          // Cedar timber grain
          float knots = grain(p.xz * 4.2 + p.y);
          diffuseColor.rgb *= 0.90 + 0.08 * sin(95.0 * (p.x + p.z) + knots * 5.0) + 0.10 * knots;
        } else if (finish > 6.5) {
          // Woven canopy linen
          diffuseColor.rgb *= 0.96 + 0.04 * sin(p.x * 140.0) * cos(p.z * 140.0);
        }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        if (finish > 0.5 && finish < 2.5) roughnessFactor = 0.18;
        else if (finish > 4.5 && finish < 5.5) roughnessFactor = 0.34;
        else if (finish > 5.5 && finish < 6.5) roughnessFactor = 0.24;
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
        #include <metalnessmap_fragment>
        if (finish > 0.5 && finish < 2.5) metalnessFactor = 0.06;
        else if (finish > 4.5 && finish < 5.5) metalnessFactor = 0.62;
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        if (finish > 0.5 && finish < 2.5) {
          // Subtle subsurface water scatter so shaded aqueduct troughs keep translucent turquoise depth
          totalEmissiveRadiance += diffuseColor.rgb * 0.14;
        }
        `,
      );
  };

  return material;
}
