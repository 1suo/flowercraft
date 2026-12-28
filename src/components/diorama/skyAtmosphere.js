import { buildCloudVolume } from './cloudVolume.js';
import * as THREE from 'three';
import { getLocationSkyParams } from '../../world/locations.js';
import * as terraceMod from './terraceMesh.js';

const { TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } = terraceMod;

function readLitWindows(eco) {
  if (typeof terraceMod.collectLitWindows !== 'function') return [];
  try {
    const res = terraceMod.collectLitWindows(eco);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}


function makeRng(seed) {
  let s = ((seed || 1) * 2654435761) >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0;
    return (s & 0xfffffff) / 0x10000000;
  };
}

function getSkyTodParams(timeOfDay = 'noon', isDark = false, locationId = undefined) {
  return getLocationSkyParams(locationId, timeOfDay || 'noon', isDark);
}

function computeFootprint(eco) {
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxTopY = BASE_FOUNDATION + TIER_HEIGHT;
  const unlockedPos = [];

  for (const tile of eco.tiles) {
    if (!tile?.unlocked) continue;
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
    const topY = BASE_FOUNDATION + (tile.elevation || 0) * TIER_HEIGHT;
    if (topY > maxTopY) maxTopY = topY;
    unlockedPos.push([wx, wz]);
  }

  if (!unlockedPos.length) {
    return {
      centerX: 0,
      centerZ: 0,
      radiusXZ: TILE_SIZE * 2.2,
      maxTopY,
      unlockedPos,
    };
  }

  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  let maxR = TILE_SIZE * 1.5;
  for (const [wx, wz] of unlockedPos) {
    const r = Math.hypot(wx - centerX, wz - centerZ) + TILE_SIZE * 0.65;
    if (r > maxR) maxR = r;
  }

  return { centerX, centerZ, radiusXZ: maxR, maxTopY, unlockedPos };
}

export const skySunPositions = {
  dawn: [-10,8.2,9], noon: [1,12,-9], sunset: [-11,8.5,2.4], night: [-6,13,8],
};

function buildWindowGlowHalos(eco, timeUniform, pointScaleUniform, todParams) {
  const windows = readLitWindows(eco);
  if (!windows.length) return null;

  const positions = [];
  const haloAttr = [];

  for (const w of windows) {
    if (!Number.isFinite(w?.x) || !Number.isFinite(w?.y) || !Number.isFinite(w?.z)) continue;
    const dx = Number.isFinite(w.dx) ? w.dx : 0;
    const dz = Number.isFinite(w.dz) ? w.dz : 0;
    const size = Number.isFinite(w.size) ? w.size : 0.18;
    const intensity = Number.isFinite(w.intensity) ? w.intensity : 1.0;
    const phase = Number.isFinite(w.phase) ? w.phase : 0.0;
    const isPortal = w.isPortal ? 1.0 : 0.0;

    positions.push(w.x + dx * 0.045, w.y, w.z + dz * 0.045);
    haloAttr.push(size, intensity, phase, isPortal);
  }

  if (!positions.length) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aHalo', new THREE.Float32BufferAttribute(haloAttr, 4));
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uPointScale: pointScaleUniform,
      uHaloScale: { value: todParams.haloScale },
      uHaloStrength: { value: todParams.haloStrength },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPointScale;
      uniform float uHaloScale;

      attribute vec4 aHalo;

      varying float vIntensity;
      varying float vPortal;
      varying float vBreath;

      void main() {
        float size = aHalo.x;
        float intensity = aHalo.y;
        float phase = aHalo.z;
        float isPortal = aHalo.w;

        float breath = 0.88 + 0.12 * sin(uTime * 1.8 + phase * 6.283185 + 0.35 * sin(uTime * 3.1 + phase * 11.0));
        vBreath = breath;
        vIntensity = intensity;
        vPortal = isPortal;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        float pxBase = mix(24.0, 42.0, isPortal) * clamp(size * 4.4, 0.65, 2.25);
        gl_PointSize = clamp(pxBase * uHaloScale * (0.94 + 0.06 * breath) * uPointScale, 7.0, 112.0);
      }
    `,
    fragmentShader: `
      uniform float uHaloStrength;

      varying float vIntensity;
      varying float vPortal;
      varying float vBreath;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;

        float r2 = dot(c, c);
        float core = exp(-r2 * 26.0);
        float aura = exp(-r2 * 6.0);
        float softCut = 1.0 - smoothstep(0.08, 0.5, d);

        vec3 coreCol = vec3(1.00, 0.62, 0.16);
        vec3 auraCol = vec3(0.965, 0.651, 0.259);

        vec3 col = coreCol * core * 1.18 + auraCol * aura * 0.92;
        float strength = 0.13 * vIntensity * vBreath * uHaloStrength * mix(1.0, 1.28, vPortal);
        float alpha = clamp((core * 0.78 + aura * 0.56) * softCut * strength, 0.0, 0.96);

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'SkyWindowGlowHalos';
  points.renderOrder = 6;
  points.frustumCulled = false;
  return { points, geo, mat };
}


function buildStarfieldCanopy(fp, rand, timeUniform, pointScaleUniform, todParams) {
  const count = 156;
  const positions = [];
  const starAttrs = []; // x: phase, y: twinkleFreq, z: baseSize, w: warmth

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    // Distribute around a wide distant celestial dome so stars surround the floating sanctuary from any orbit angle
    const phi = 0.22 + rand() * 1.18;
    const rad = 18.5 + rand() * 9.5;
    const wx = fp.centerX + Math.sin(phi) * Math.cos(theta) * rad;
    const wy = fp.maxTopY * 0.45 + Math.cos(phi) * rad * 0.72 - 1.2;
    const wz = fp.centerZ + Math.sin(phi) * Math.sin(theta) * rad;
    positions.push(wx, wy, wz);
    starAttrs.push(
      rand(),
      1.2 + rand() * 2.8,
      2.0 + Math.pow(rand(), 2.2) * 4.4,
      rand(),
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aStar', new THREE.Float32BufferAttribute(starAttrs, 4));
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uPointScale: pointScaleUniform,
      uStarVisibility: { value: todParams.starVisibility },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPointScale;

      attribute vec4 aStar;

      varying float vTwinkle;
      varying float vWarmth;

      void main() {
        float phase = aStar.x;
        float freq = aStar.y;
        float baseSize = aStar.z;

        float tw = 0.52 + 0.48 * sin(uTime * freq + phase * 6.283185 + 0.4 * sin(uTime * freq * 0.47 + phase * 13.0));
        vTwinkle = tw;
        vWarmth = aStar.w;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(baseSize * (0.82 + 0.28 * tw) * uPointScale, 1.5, 11.0);
      }
    `,
    fragmentShader: `
      uniform float uStarVisibility;

      varying float vTwinkle;
      varying float vWarmth;

      void main() {
        if (uStarVisibility < 0.01) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;

        // Crisp glowing pinpoint core with subtle 4-ray diamond star flare
        float core = exp(-d * d * 42.0);
        float crossRay = exp(-abs(c.x) * 26.0) * exp(-abs(c.y) * 5.2)
          + exp(-abs(c.y) * 26.0) * exp(-abs(c.x) * 5.2);
        float shape = clamp(core + crossRay * 0.34, 0.0, 1.0) * smoothstep(0.5, 0.08, d);

        vec3 coolStar = vec3(0.78, 0.89, 1.00);
        vec3 ivoryStar = vec3(1.00, 0.97, 0.90);
        vec3 goldStar = vec3(1.00, 0.86, 0.62);
        vec3 col = vWarmth < 0.5
          ? mix(coolStar, ivoryStar, vWarmth * 2.0)
          : mix(ivoryStar, goldStar, (vWarmth - 0.5) * 2.0);

        float alpha = shape * vTwinkle * uStarVisibility;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'SkyStarfieldCanopy';
  points.renderOrder = -2;
  points.frustumCulled = false;
  points.visible = todParams.starVisibility > 0.01;
  return { points, geo, mat };
}


export function createSkyAtmosphere(eco, timeUniform, isDark = false, timeOfDay = 'noon', locationId = undefined) {
  const group = new THREE.Group();
  group.name = 'SkyAtmosphere';

  const pointScaleUniform = { value: 1.0 };
  const disposable = [];

  if (!eco?.tiles?.length) {
    return {
      group,
      setPointScale(scale) { pointScaleUniform.value = scale; },
      prepareDepth() {},
      setTimeOfDay() {},
      dispose() {},
    };
  }

  const rand = makeRng((eco.seed || 2026) ^ 0x5f3759df);
  const fp = computeFootprint(eco);
  const todParams = getSkyTodParams(timeOfDay, isDark, locationId);


  let haloMat = null;
  let starObj = null;

  // Layer 0: Twinkling night/twilight starfield canopy
  const stars = buildStarfieldCanopy(fp, rand, timeUniform, pointScaleUniform, todParams);
  if (stars) {
    group.add(stars.points);
    disposable.push(stars.geo, stars.mat);
    starObj = stars;
  }

  const clouds = buildCloudVolume(fp, terraceMod.CLOUD_Y, timeUniform, todParams,
    skySunPositions[timeOfDay] || skySunPositions.noon, eco.seed);
  group.add(clouds.mesh);
  disposable.push(clouds);

  // Layer 2: Warm golden window & shrine portal bloom halos
  const halos = buildWindowGlowHalos(eco, timeUniform, pointScaleUniform, todParams);
  if (halos) {
    group.add(halos.points);
    disposable.push(halos.geo, halos.mat);
    haloMat = halos.mat;
  }


  function setTimeOfDay(nextTod = 'noon', nextDark = isDark, nextLocationId = locationId) {
    const p = getSkyTodParams(nextTod, nextDark, nextLocationId);
    clouds.setLight(p, skySunPositions[nextTod] || skySunPositions.noon);
    if (haloMat) {
      haloMat.uniforms.uHaloScale.value = p.haloScale;
      haloMat.uniforms.uHaloStrength.value = p.haloStrength;
    }

    if (starObj) {
      starObj.mat.uniforms.uStarVisibility.value = p.starVisibility;
      starObj.points.visible = p.starVisibility > 0.01;
    }

  }

  return {
    group,
    setPointScale(scale) {
      if (Number.isFinite(scale) && scale > 0) {
        pointScaleUniform.value = scale;
      }
    },
    prepareDepth: clouds.prepareDepth,
    setTimeOfDay,
    dispose() {
      group.removeFromParent();
      group.clear();
      for (const res of disposable) {
        res?.dispose?.();
      }
      disposable.length = 0;
    },
  };
}
