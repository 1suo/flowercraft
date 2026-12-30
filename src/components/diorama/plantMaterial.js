import * as THREE from 'three';

function getPlantTodConfig(timeOfDay = 'noon', isDark = false, sunPos = null) {
  const tod = timeOfDay || 'noon';
  let cfg;
  if (tod === 'dawn') {
    cfg = {
      todGlow: isDark ? 1.45 : 1.22,
      sunDir: [-0.72, 0.42, 0.55],
      sunColor: [1.05, 0.84, 0.68],
      skyBounce: isDark ? [0.68, 0.54, 0.64] : [1.00, 0.82, 0.74],
    };
  } else if (tod === 'sunset') {
    cfg = {
      todGlow: isDark ? 1.85 : 1.62,
      sunDir: [0.75, 0.34, -0.56],
      sunColor: [1.10, 0.68, 0.46],
      skyBounce: isDark ? [0.78, 0.46, 0.40] : [1.04, 0.70, 0.52],
    };
  } else if (tod === 'night') {
    cfg = {
      todGlow: isDark ? 2.45 : 2.25,
      sunDir: [-0.32, 0.86, 0.39],
      sunColor: [0.56, 0.72, 0.98],
      skyBounce: [0.38, 0.58, 0.88],
    };
  } else {
    cfg = {
      todGlow: isDark ? 1.28 : 0.95,
      sunDir: [0.42, 0.78, 0.46],
      sunColor: isDark ? [0.98, 0.90, 0.76] : [1.02, 0.96, 0.86],
      skyBounce: isDark ? [0.42, 0.62, 0.78] : [0.92, 0.92, 0.88],
    };
  }

  if (Array.isArray(sunPos) && sunPos.length >= 3) {
    const len = Math.hypot(sunPos[0], sunPos[1], sunPos[2]);
    if (len > 1e-4) {
      cfg.sunDir = [sunPos[0] / len, sunPos[1] / len, sunPos[2] / len];
    }
  }
  return cfg;
}

/**
 * Shared first-principles plant tissue material (`MeshStandardMaterial` + `onBeforeCompile`).
 * Consumes per-vertex `cellOptical` vec4:
 *   x: rare concentrated bioluminescent glow (0..1)
 *   y: physical surface roughness (0.24 glossy cuticle .. 0.88 matte lignified wood)
 *   z: 0..1 directional backlit subsurface translucency (SSS); 1..2 adds rare smooth gossamer transparency
 *   w: cuticle & mineral-contrast reflectivity / grazing Fresnel sheen (0..1)
 */
export function createPlantMaterial({
  time = null,
  timeOfDay = 'noon',
  isDark = false,
  sunPos = null,
  polygonOffset = false,
} = {}) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.03,
    side: THREE.DoubleSide,
    flatShading: true,
    transparent: true,
    depthWrite: true,
    ...(polygonOffset
      ? { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }
      : {}),
  });

  const initial = getPlantTodConfig(timeOfDay, isDark, sunPos);
  const dynamicUniforms = {
    uPlantTime: time || { value: 0 },
    uTodGlow: { value: initial.todGlow },
    uSunDir: { value: new THREE.Vector3(...initial.sunDir) },
    uSunColor: { value: new THREE.Vector3(...initial.sunColor) },
    uSkyBounce: { value: new THREE.Vector3(...initial.skyBounce) },
    uOpticalScale: { value: 1.0 },
  };

  function setTimeOfDay(nextTod = 'noon', nextDark = isDark, nextSunPos = null) {
    const cfg = getPlantTodConfig(nextTod, nextDark, nextSunPos);
    dynamicUniforms.uTodGlow.value = cfg.todGlow;
    dynamicUniforms.uSunDir.value.set(...cfg.sunDir);
    dynamicUniforms.uSunColor.value.set(...cfg.sunColor);
    dynamicUniforms.uSkyBounce.value.set(...cfg.skyBounce);
  }

  function setOpticalEnabled(enabled) {
    dynamicUniforms.uOpticalScale.value = enabled ? 1.0 : 0.0;
  }

  material.userData.uniforms = dynamicUniforms;
  material.userData.setTimeOfDay = setTimeOfDay;
  material.userData.setOpticalEnabled = setOpticalEnabled;
  material.customProgramCacheKey = () => 'edenica-plant-optical-v2';

  const sharedVaryings = `
    varying vec4 vCellOptical;
    varying vec3 vPlantWorldPos;
  `;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, dynamicUniforms);

    shader.vertexShader = `${sharedVaryings}\nattribute vec4 cellOptical;\n${shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vCellOptical = cellOptical;
      vPlantWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `,
    )}`;

    shader.fragmentShader = `${sharedVaryings}
      uniform float uPlantTime;
      uniform float uTodGlow;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyBounce;
      uniform float uOpticalScale;
    ${shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float pOptScale = uOpticalScale;
        float pGlow = clamp(vCellOptical.x, 0.0, 1.0) * pOptScale;
        float pRough = mix(0.56, clamp(vCellOptical.y, 0.10, 0.94), pOptScale);
        float pTrans = clamp(vCellOptical.z, 0.0, 1.0) * pOptScale;
        float pGossamer = clamp(vCellOptical.z - 1.0, 0.0, 1.0) * pOptScale;
        float pRefl = clamp(vCellOptical.w, 0.0, 1.0) * pOptScale;

        vec3 pViewDir = isOrthographic
          ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]))
          : normalize(cameraPosition - vPlantWorldPos);
        vec3 pFlatN = cross(dFdx(vPlantWorldPos), dFdy(vPlantWorldPos));
        float pFlatLen = length(pFlatN);
        pFlatN = pFlatLen > 1e-6 ? (pFlatN / pFlatLen) : vec3(0.0, 1.0, 0.0);
        if (dot(pFlatN, pViewDir) < 0.0) pFlatN = -pFlatN;
        float pNdotV = clamp(dot(pFlatN, pViewDir), 0.0, 1.0);
        float pFresnel = pow(1.0 - pNdotV, 3.2);

        // Smooth Fresnel-rimmed transparency for thin, low-density hydrated cells.
        // Dense/woody cells remain 100% opaque (diffuseColor.a = 1.0).
        if (pGossamer > 0.005) {
          diffuseColor.a = clamp(1.0 - pGossamer * 0.68 * (1.0 - pFresnel * 0.65), 0.32, 1.0);
        }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        roughnessFactor = pRough;
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
        #include <metalnessmap_fragment>
        metalnessFactor = mix(0.02, 0.08, smoothstep(0.55, 1.0, pRefl));
        `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        vec3 pSunDir = normalize(uSunDir);

        // 1. Directional backlit subsurface translucency (SSS): thin petals glow warmly when backlit.
        if (pTrans > 0.005) {
          float backLight = pow(clamp(dot(pViewDir, -pSunDir), 0.0, 1.0), 2.8);
          float rimScatter = pFresnel * 0.22;
          vec3 sssTint = diffuseColor.rgb * (vec3(0.35) + diffuseColor.rgb * 0.90);
          outgoingLight += sssTint * uSunColor * pTrans * (0.42 * backLight + rimScatter);
        }

        // 2. Analytic sky-dome + sun specular reflection driven by per-cell gloss & reflectivity.
        // Matte woody stems (high roughness) stay chalky/dry; hydrated glossy & mineral cells visibly gleam.
        float gloss = clamp(1.0 - pRough, 0.0, 1.0);
        float reflStrength = gloss * gloss * (0.25 + 0.75 * pRefl);
        if (reflStrength > 0.01) {
          vec3 reflDir = reflect(-pViewDir, pFlatN);
          float skyGrad = smoothstep(-0.25, 0.65, reflDir.y);
          vec3 envReflect = mix(uSkyBounce * 0.35, uSkyBounce * 1.18, skyGrad);
          float sunRefl = pow(max(0.0, dot(reflDir, pSunDir)), mix(8.0, 64.0, gloss));
          vec3 reflColor = envReflect * (0.14 + 0.52 * pFresnel) + uSunColor * sunRefl * (0.35 + 0.55 * gloss);
          outgoingLight += reflColor * reflStrength * (0.58 + 0.32 * pGossamer);
        }

        // 3. Rare HDR bioluminescent emissive (clean luminous core under ACESFilmicToneMapping).
        if (pGlow > 0.001) {
          float pulse = 0.92 + 0.08 * sin(uPlantTime * 1.9 + dot(vPlantWorldPos, vec3(3.7, 5.1, 3.3)));
          vec3 bioCol = mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.90), 0.24 * pGlow);
          outgoingLight += bioCol * (pGlow * pGlow * 1.15 + pGlow * 0.65) * uTodGlow * pulse;
        }
        #include <opaque_fragment>
        `,
      )}`;
  };

  return material;
}

/**
 * Tight, soft additive optical bloom halo material for rare high-glow bioluminescent vertices.
 * Driven by per-vertex `position`, `color`, and `aGlow` (0.35..1.0).
 */
export function createPlantBloomMaterial({
  time = null,
  timeOfDay = 'noon',
  isDark = false,
  pointSize = 14.0,
  attenuate = false,
} = {}) {
  const initial = getPlantTodConfig(timeOfDay, isDark);
  const uniforms = {
    uPlantTime: time || { value: 0 },
    uTodGlow: { value: initial.todGlow },
    uPointSize: { value: pointSize },
    uAttenuate: { value: attenuate ? 1.0 : 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    vertexShader: `
      attribute float aGlow;
      uniform float uPlantTime;
      uniform float uPointSize;
      uniform float uAttenuate;
      varying vec3 vBloomColor;
      varying float vBloomGlow;
      varying float vBloomPhase;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vec3 wPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vBloomColor = color;
        vBloomGlow = clamp(aGlow, 0.0, 1.0);
        vBloomPhase = dot(wPos, vec3(4.3, 6.1, 3.9));
        float pulse = 0.94 + 0.06 * sin(uPlantTime * 2.0 + vBloomPhase);
        float sizeScale = (0.55 + 0.65 * vBloomGlow) * pulse;
        if (uAttenuate > 0.5) {
          gl_PointSize = clamp((uPointSize * sizeScale) / max(0.45, -mvPosition.z), 3.0, 28.0);
        } else {
          gl_PointSize = clamp(uPointSize * sizeScale, 4.0, 22.0);
        }
      }
    `,
    fragmentShader: `
      uniform float uPlantTime;
      uniform float uTodGlow;
      varying vec3 vBloomColor;
      varying float vBloomGlow;
      varying float vBloomPhase;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0) discard;
        float r = sqrt(r2);
        float edge = smoothstep(1.0, 0.45, r);
        float halo = exp(-r2 * 5.2) * 0.28;
        float core = exp(-r2 * 22.0) * 0.42;
        float pulse = 0.92 + 0.08 * sin(uPlantTime * 2.0 + vBloomPhase);
        float todBoost = mix(0.32, 1.12, clamp((uTodGlow - 0.9) / 1.5, 0.0, 1.0));
        float intensity = (halo + core) * edge * vBloomGlow * todBoost * pulse;
        vec3 tint = mix(vBloomColor, vec3(1.0, 0.97, 0.92), core * 0.45);
        gl_FragColor = vec4(tint * intensity, intensity);
      }
    `,
  });

  material.userData.setTimeOfDay = (nextTod = 'noon', nextDark = isDark) => {
    const cfg = getPlantTodConfig(nextTod, nextDark);
    uniforms.uTodGlow.value = cfg.todGlow;
  };

  return material;
}

/**
 * Helper to upload rare `bloomAnchors` into a `THREE.Points` geometry (`position`, `color`, `aGlow`).
 */
export function syncBloomPointsGeometry(pointsObj, bloomAnchors, lift = 0.0) {
  if (!pointsObj) return;
  const n = bloomAnchors?.length || 0;
  if (n <= 0) {
    pointsObj.visible = false;
    return;
  }
  const bGeo = pointsObj.geometry;
  const bPosAttr = bGeo.getAttribute('position');
  const bColAttr = bGeo.getAttribute('color');
  const bGlowAttr = bGeo.getAttribute('aGlow');
  const reuse = Boolean(
    bPosAttr && bColAttr && bGlowAttr
    && bPosAttr.array.length === n * 3
    && bGlowAttr.array.length === n,
  );
  const bPos = reuse ? bPosAttr.array : new Float32Array(n * 3);
  const bCol = reuse ? bColAttr.array : new Float32Array(n * 3);
  const bGlow = reuse ? bGlowAttr.array : new Float32Array(n);
  const indices = new Int32Array(n);

  for (let i = 0; i < n; i++) {
    const a = bloomAnchors[i];
    bPos[i * 3] = a.x;
    bPos[i * 3 + 1] = a.y + lift;
    bPos[i * 3 + 2] = a.z;
    bCol[i * 3] = Math.min(1, a.r * 1.15 + 0.10);
    bCol[i * 3 + 1] = Math.min(1, a.g * 1.15 + 0.08);
    bCol[i * 3 + 2] = Math.min(1, a.b * 1.15 + 0.10);
    bGlow[i] = a.glow ?? 0.5;
    indices[i] = a.index;
  }

  if (!reuse) {
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
    bGeo.setAttribute('aGlow', new THREE.BufferAttribute(bGlow, 1));
  } else {
    bPosAttr.needsUpdate = true;
    bColAttr.needsUpdate = true;
    bGlowAttr.needsUpdate = true;
  }
  bGeo.computeBoundingSphere();
  pointsObj.userData.indices = indices;
  pointsObj.visible = true;
}
