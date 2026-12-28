import * as THREE from 'three';
import { CARDINAL_DIRS } from '../../world/wfcGenerator.js';
import * as terraceMod from './terraceMesh.js';

const { TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } = terraceMod;

const HALF = TILE_SIZE * 0.5;
const CHANNEL_RADIUS = TILE_SIZE * 0.235;
const SPRING_RADIUS = CHANNEL_RADIUS * 0.65;
const CURB = TILE_SIZE * 0.09;
const CANAL_INNER = HALF - CURB;

const MAX_IMPACTS = 16;
const MAX_WINDOWS = 12;
const MAX_RIPPLES = 6;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function readWaterfalls(eco) {
  if (typeof terraceMod.collectWaterfalls !== 'function') return [];
  try {
    const res = terraceMod.collectWaterfalls(eco);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

function readEdgeSpillways(eco) {
  if (typeof terraceMod.collectEdgeSpillways !== 'function') return [];
  try {
    const res = terraceMod.collectEdgeSpillways(eco);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

function readLitWindows(eco) {
  if (typeof terraceMod.collectLitWindows !== 'function') return [];
  try {
    const res = terraceMod.collectLitWindows(eco);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

function getWaterTodParams(timeOfDay = 'noon', isDark = false) {
  const tod = timeOfDay || 'noon';
  if (tod === 'dawn') {
    return {
      sunDir: new THREE.Vector3(-10.0, 8.0, 9.0).normalize(),
      skyZenith: isDark ? [0.24, 0.28, 0.48] : [0.56, 0.66, 0.88],
      skyHorizon: isDark ? [0.72, 0.48, 0.46] : [1.00, 0.80, 0.70],
      sunSpecCol: [1.00, 0.88, 0.74],
      sunSpecBoost: isDark ? 0.85 : 1.02,
      shallowCol: isDark ? [0.18, 0.66, 0.72] : [0.26, 0.86, 0.84],
      midCol: isDark ? [0.05, 0.34, 0.52] : [0.08, 0.54, 0.70],
      deepCol: isDark ? [0.02, 0.13, 0.28] : [0.03, 0.22, 0.44],
      causticTint: [0.58, 0.94, 0.86],
      causticStrength: isDark ? 0.38 : 0.52,
      foamCol: isDark ? [0.88, 0.86, 0.90] : [0.99, 0.94, 0.91],
      cloudMistCol: isDark ? [0.46, 0.40, 0.52] : [0.96, 0.84, 0.79],
      windowReflBoost: isDark ? 1.15 : 0.78,
      reflStrength: isDark ? 0.70 : 0.76,
    };
  }
  if (tod === 'sunset') {
    return {
      sunDir: new THREE.Vector3(-12.0, 6.2, 8.0).normalize(),
      skyZenith: isDark ? [0.18, 0.14, 0.34] : [0.38, 0.30, 0.58],
      skyHorizon: isDark ? [0.86, 0.42, 0.26] : [1.00, 0.60, 0.36],
      sunSpecCol: [1.00, 0.74, 0.46],
      sunSpecBoost: isDark ? 1.05 : 1.18,
      shallowCol: isDark ? [0.18, 0.58, 0.66] : [0.26, 0.78, 0.78],
      midCol: isDark ? [0.05, 0.28, 0.46] : [0.09, 0.46, 0.64],
      deepCol: isDark ? [0.025, 0.10, 0.26] : [0.04, 0.19, 0.40],
      causticTint: [0.88, 0.84, 0.62],
      causticStrength: isDark ? 0.34 : 0.46,
      foamCol: isDark ? [0.88, 0.78, 0.74] : [1.00, 0.90, 0.82],
      cloudMistCol: isDark ? [0.44, 0.26, 0.38] : [0.92, 0.64, 0.50],
      windowReflBoost: isDark ? 1.55 : 1.24,
      reflStrength: isDark ? 0.74 : 0.80,
    };
  }
  if (tod === 'night') {
    return {
      sunDir: new THREE.Vector3(-6.0, 13.0, 8.0).normalize(),
      skyZenith: [0.06, 0.11, 0.24],
      skyHorizon: [0.22, 0.34, 0.52],
      sunSpecCol: [0.76, 0.88, 1.00],
      sunSpecBoost: 0.72,
      shallowCol: [0.11, 0.52, 0.64],
      midCol: [0.028, 0.23, 0.42],
      deepCol: [0.010, 0.085, 0.22],
      causticTint: [0.28, 0.72, 0.90],
      causticStrength: 0.30,
      foamCol: [0.72, 0.86, 0.96],
      cloudMistCol: [0.18, 0.25, 0.42],
      windowReflBoost: 1.78,
      reflStrength: 0.72,
    };
  }
  // 'noon'
  return {
    sunDir: new THREE.Vector3(-5.0, 12.0, 9.0).normalize(),
    skyZenith: isDark ? [0.14, 0.30, 0.46] : [0.60, 0.88, 0.98],
    skyHorizon: isDark ? [0.32, 0.48, 0.58] : [0.98, 0.95, 0.88],
    sunSpecCol: isDark ? [0.86, 0.96, 1.0] : [1.0, 0.98, 0.90],
    sunSpecBoost: 1.0,
    shallowCol: isDark ? [0.15, 0.68, 0.74] : [0.24, 0.90, 0.86],
    midCol: isDark ? [0.036, 0.32, 0.52] : [0.055, 0.56, 0.72],
    deepCol: isDark ? [0.014, 0.115, 0.28] : [0.022, 0.22, 0.46],
    causticTint: isDark ? [0.24, 0.78, 0.88] : [0.46, 0.98, 0.92],
    causticStrength: isDark ? 0.40 : 0.60,
    foamCol: isDark ? [0.76, 0.95, 1.0] : [0.96, 0.995, 1.0],
    cloudMistCol: isDark ? [0.30, 0.46, 0.56] : [0.95, 0.94, 0.91],
    windowReflBoost: isDark ? 0.92 : 0.44,
    reflStrength: isDark ? 0.68 : 0.76,
  };
}

function isConductive(tile) {
  if (!tile || !tile.unlocked) return false;
  const k = tile.blockType;
  return k === 'shrine' || k === 'aqueduct' || k === 'sluice' || k === 'canal';
}

const { waterHeight, computeTileFlows } = terraceMod;
function distToBox2D(x, z, minX, maxX, minZ, maxZ) {
  const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0;
  const dz = z < minZ ? minZ - z : z > maxZ ? z - maxZ : 0;
  return Math.hypot(dx, dz);
}


function selectWindowLightsForWater(eco) {
  const rawWindows = readLitWindows(eco);
  const windowVecs = Array.from({ length: MAX_WINDOWS }, () => new THREE.Vector4(0, -999, 0, 0));
  if (!rawWindows.length) return { windowVecs, windowCount: 0 };

  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const wetPoints = [];
  for (const t of eco.tiles) {
    if (!t?.unlocked || !t.waterFlow || !isConductive(t)) continue;
    wetPoints.push([
      t.x * TILE_SIZE - halfOffset,
      waterHeight(t),
      t.z * TILE_SIZE - halfOffset,
    ]);
  }

  const scored = [];
  for (const w of rawWindows) {
    if (!Number.isFinite(w?.x) || !Number.isFinite(w?.y) || !Number.isFinite(w?.z)) continue;
    let minD2 = wetPoints.length ? Infinity : 1.0;
    for (let i = 0; i < wetPoints.length; i++) {
      const wp = wetPoints[i];
      const dx = w.x - wp[0];
      const dz = w.z - wp[2];
      const dy = Math.max(0, w.y - wp[1]);
      const d2 = dx * dx + dz * dz + dy * dy * 0.35;
      if (d2 < minD2) minD2 = d2;
    }
    const intensity = Number.isFinite(w.intensity) ? w.intensity : 1.0;
    const portalBonus = w.isPortal ? 1.45 : 1.0;
    const score = (intensity * portalBonus) / (0.65 + minD2);
    scored.push({ w, intensity: intensity * (w.isPortal ? 1.25 : 1.0), score });
  }

  scored.sort((a, b) => b.score - a.score);
  const windowCount = Math.min(MAX_WINDOWS, scored.length);
  for (let i = 0; i < windowCount; i++) {
    const item = scored[i];
    windowVecs[i].set(item.w.x, item.w.y, item.w.z, item.intensity);
  }
  return { windowVecs, windowCount };
}

function createWaterSurfaceShader(
  timeUniform,
  isDark,
  todParams,
  impactVecs,
  impactCount,
  windowVecs,
  windowCount,
  rippleVecs,
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uDark: { value: isDark ? 1.0 : 0.0 },
      uSunDir: { value: todParams.sunDir.clone() },
      uSkyZenith: { value: new THREE.Vector3(...todParams.skyZenith) },
      uSkyHorizon: { value: new THREE.Vector3(...todParams.skyHorizon) },
      uSunSpecCol: { value: new THREE.Vector3(...todParams.sunSpecCol) },
      uSunSpecBoost: { value: todParams.sunSpecBoost },
      uShallowCol: { value: new THREE.Vector3(...todParams.shallowCol) },
      uMidCol: { value: new THREE.Vector3(...todParams.midCol) },
      uDeepCol: { value: new THREE.Vector3(...todParams.deepCol) },
      uCausticTint: { value: new THREE.Vector3(...todParams.causticTint) },
      uCausticStrength: { value: todParams.causticStrength },
      uFoamCol: { value: new THREE.Vector3(...todParams.foamCol) },
      uReflStrength: { value: todParams.reflStrength },
      uWindowReflBoost: { value: todParams.windowReflBoost },
      uImpacts: { value: impactVecs },
      uImpactCount: { value: impactCount },
      uWindowLights: { value: windowVecs },
      uWindowCount: { value: windowCount },
      uRipples: { value: rippleVecs },
    },
    vertexShader: `
      #define MAX_RIPPLES ${MAX_RIPPLES}
      uniform float uTime;
      uniform vec4 uRipples[MAX_RIPPLES];
      attribute vec2 aFlow;
      attribute vec4 aEdge; // x: shoreDist, y: impactDist, z: depthHint, w: waveDamp

      varying vec3 vWorldPos;
      varying vec2 vFlow;
      varying vec4 vEdge;
      varying float vWaveH;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float impactD = aEdge.y;
        float depthHint = aEdge.z;
        float damp = aEdge.w;

        float fLen = length(aFlow);
        vec2 fDir = fLen > 0.004 ? aFlow / fLen : vec2(0.7071, 0.7071);
        vec2 fPerp = vec2(-fDir.y, fDir.x);
        float spd = mix(1.4, 3.6, clamp(fLen, 0.0, 1.3));

        float along = dot(worldPos.xz, fDir);
        float across = dot(worldPos.xz, fPerp);

        float w1 = sin(along * 8.4 - uTime * spd + sin(across * 5.2 + uTime * 0.9) * 0.8);
        float w2 = sin(dot(worldPos.xz, vec2(6.1, -4.8)) + uTime * 1.85);
        float w3 = cos(dot(worldPos.xz, vec2(-4.4, 7.3)) - uTime * 1.45);
        float disp = (w1 * 0.48 + w2 * 0.30 + w3 * 0.22) * 0.0068 * mix(0.65, 1.15, depthHint);

        // Subtle concentric plunge agitation near waterfall landing
        if (impactD < 0.55) {
          float impEnv = exp(-impactD * 4.5) * (1.0 - smoothstep(0.04, 0.55, impactD));
          disp += sin(impactD * 44.0 - uTime * 10.8) * 0.0075 * impEnv;
        }

        // Interactive click/build expanding concentric ripples
        for (int r = 0; r < MAX_RIPPLES; r++) {
          vec4 rip = uRipples[r];
          float age = uTime - rip.z;
          if (age < 0.0 || age > 2.4 || rip.w <= 0.001) continue;
          float prog = age / 2.4;
          float rad = 0.06 + prog * 1.95;
          float d = length(worldPos.xz - rip.xy);
          float delta = d - rad;
          float fade = (1.0 - prog) * (1.0 - prog) * smoothstep(0.0, 0.07, age);
          float env = exp(-delta * delta * 34.0) * fade * rip.w;
          disp += sin(delta * 38.0) * 0.0115 * env;
        }

        disp *= damp;
        worldPos.y += disp;

        vWorldPos = worldPos.xyz;
        vFlow = aFlow;
        vEdge = aEdge;
        vWaveH = disp;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      #define MAX_IMPACTS ${MAX_IMPACTS}
      #define MAX_WINDOWS ${MAX_WINDOWS}
      #define MAX_RIPPLES ${MAX_RIPPLES}
      uniform float uTime;
      uniform float uDark;
      uniform vec3 uSunDir;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunSpecCol;
      uniform float uSunSpecBoost;
      uniform vec3 uShallowCol;
      uniform vec3 uMidCol;
      uniform vec3 uDeepCol;
      uniform vec3 uCausticTint;
      uniform float uCausticStrength;
      uniform vec3 uFoamCol;
      uniform float uReflStrength;
      uniform float uWindowReflBoost;
      uniform vec4 uImpacts[MAX_IMPACTS];
      uniform int uImpactCount;
      uniform vec4 uWindowLights[MAX_WINDOWS];
      uniform int uWindowCount;
      uniform vec4 uRipples[MAX_RIPPLES];

      varying vec3 vWorldPos;
      varying vec2 vFlow;
      varying vec4 vEdge;
      varying float vWaveH;

      float hash21(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbmWater(vec2 uv, vec2 fDir, vec2 fPerp, float t) {
        vec2 aligned = vec2(dot(uv, fPerp), dot(uv, fDir));
        float n1 = vnoise(aligned * vec2(3.4, 1.85) + vec2(0.16 * sin(t * 0.45), 0.0));
        float n2 = vnoise(aligned * vec2(8.4, 4.1) + vec2(0.98 * n1, -0.44 * n1));
        float n3 = vnoise(uv * 15.8 + vec2(0.55 * n2 - t * 0.18, 0.42 * n1 + t * 0.14));
        float fil1 = sin(aligned.x * 11.5 + n1 * 3.8 + sin(aligned.y * 4.2 - t * 1.1) * 0.8) * 0.5 + 0.5;
        float cap = sin(aligned.y * 16.5 + n1 * 3.2) * 0.5 + 0.5;
        return n1 * 0.42 + n2 * 0.30 + n3 * 0.14 + fil1 * 0.07 + cap * 0.07;
      }

      // Crisp Voronoi-interference underwater caustic web
      float causticsPattern(vec2 p, float t) {
        vec2 a = p * 4.4 + vec2(t * 0.22, -t * 0.17);
        vec2 b = vec2(p.x * 0.74 - p.y * 0.67, p.x * 0.67 + p.y * 0.74) * 5.4 + vec2(-t * 0.19, t * 0.25);
        float s1 = abs(sin(a.x + sin(a.y * 1.45 + t * 0.55)) * cos(a.y - cos(a.x * 1.35 - t * 0.35)));
        float s2 = abs(sin(b.x - cos(b.y * 1.50 + t * 0.42)) * cos(b.y + sin(b.x * 1.25 - t * 0.48)));
        float web = 1.0 - min(s1, s2);
        return pow(clamp(web, 0.0, 1.0), 4.6);
      }

      void main() {
        float t = uTime;
        float shore = clamp(vEdge.x, 0.0, 1.0);
        float depthHint = clamp(vEdge.z, 0.2, 1.0);

        float flowLen = length(vFlow);
        vec2 flowDir = flowLen > 0.004 ? vFlow / flowLen : vec2(0.7071, 0.7071);
        vec2 flowPerp = vec2(-flowDir.y, flowDir.x);
        float speed = mix(0.24, 1.04, clamp(flowLen, 0.0, 1.35));

        // Dual-phase world-space flow advection (zero stretching, zero tile seams!)
        float phaseT = t * 0.56;
        float p0 = fract(phaseT);
        float p1 = fract(phaseT + 0.5);
        float blend = abs(2.0 * p0 - 1.0);
        float advDist = 1.42 * speed;
        vec2 uv0 = vWorldPos.xz - flowDir * (p0 * advDist);
        vec2 uv1 = vWorldPos.xz - flowDir * (p1 * advDist);

        // Analytical finite-difference normal from world-space heightfield
        float eps = 0.032;
        float hC = mix(fbmWater(uv0, flowDir, flowPerp, t), fbmWater(uv1, flowDir, flowPerp, t), blend);
        float hX = mix(fbmWater(uv0 + vec2(eps, 0.0), flowDir, flowPerp, t), fbmWater(uv1 + vec2(eps, 0.0), flowDir, flowPerp, t), blend);
        float hZ = mix(fbmWater(uv0 + vec2(0.0, eps), flowDir, flowPerp, t), fbmWater(uv1 + vec2(0.0, eps), flowDir, flowPerp, t), blend);

        vec2 grad = vec2(hX - hC, hZ - hC) / eps;

        // Exact per-pixel multi-waterfall plunge zone: boiling collar + concentric shock ripples
        float plungeFoam = 0.0;
        float plungeRipples = 0.0;
        vec2 impactGrad = vec2(0.0);

        for (int i = 0; i < MAX_IMPACTS; i++) {
          if (i >= uImpactCount) break;
          vec4 imp = uImpacts[i];
          if (abs(vWorldPos.y - imp.y) > 0.19) continue;
          vec2 delta = vWorldPos.xz - imp.xz;
          float d = length(delta);
          if (d > 0.88) continue;

          float wScale = max(0.75, imp.w * 3.1);
          float angle = atan(delta.y, delta.x);
          float swirl = vnoise(vec2(angle * 2.8 + t * 1.4, d * 12.0 - t * 4.4));

          float collarR = 0.13 * wScale + 0.055 * (swirl - 0.35);
          float collar = 1.0 - smoothstep(0.02, collarR + 0.075, d);
          plungeFoam = max(plungeFoam, collar * (0.68 + 0.32 * swirl));

          float ringPhase = d * 48.0 - t * 10.6 + hC * 2.4;
          float ringEnv = exp(-d * 4.1) * smoothstep(0.03, 0.09, d);
          float ringCrest = pow(max(0.0, sin(ringPhase)), 2.6) * ringEnv;
          plungeRipples = max(plungeRipples, ringCrest);
          plungeFoam = max(plungeFoam, ringCrest * 0.56);

          vec2 radDir = d > 0.001 ? delta / d : vec2(1.0, 0.0);
          impactGrad += radDir * cos(ringPhase) * ringEnv * 0.42;

          float downProj = dot(delta, flowDir);
          float latProj = abs(dot(delta, flowPerp));
          float trailEnv = smoothstep(-0.04, 0.06, downProj)
            * (1.0 - smoothstep(0.08, 0.48, downProj))
            * (1.0 - smoothstep(0.12 * wScale, 0.34 * wScale, latProj));
          float bubbles = smoothstep(0.46, 0.84, vnoise(vec2(latProj * 16.0, downProj * 15.0 - t * 4.2)));
          plungeFoam = max(plungeFoam, trailEnv * bubbles * 0.52);
        }

        // Interactive click/build expanding concentric ripples (6 slots, 2.4s fade)
        float userRippleCrest = 0.0;
        vec2 userRippleGrad = vec2(0.0);
        for (int r = 0; r < MAX_RIPPLES; r++) {
          vec4 rip = uRipples[r];
          float age = t - rip.z;
          if (age < 0.0 || age > 2.4 || rip.w <= 0.001) continue;
          float prog = age / 2.4;
          float rad = 0.06 + prog * 1.95;
          vec2 dVec = vWorldPos.xz - rip.xy;
          float d = length(dVec);
          if (abs(d - rad) > 0.55) continue;
          float delta = d - rad;
          float fade = (1.0 - prog) * (1.0 - prog) * smoothstep(0.0, 0.07, age);
          float env = exp(-delta * delta * 36.0) * fade * rip.w;
          float primaryRing = exp(-delta * delta * 82.0) * fade * rip.w;
          float wave = sin(delta * 38.0);
          vec2 radDir = d > 0.001 ? dVec / d : vec2(1.0, 0.0);
          userRippleGrad += radDir * cos(delta * 38.0) * env * 0.58;
          userRippleCrest = max(userRippleCrest, clamp(primaryRing * 0.92 + max(0.0, wave) * env * 0.45, 0.0, 1.2));
        }

        // Perturbed world-space surface normal
        float slopeStrength = mix(0.22, 0.34, clamp(flowLen, 0.0, 1.0));
        vec3 N = normalize(vec3(
          -grad.x * slopeStrength - impactGrad.x - userRippleGrad.x,
          1.0,
          -grad.y * slopeStrength - impactGrad.y - userRippleGrad.y
        ));

        vec3 V = isOrthographic
          ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]))
          : normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        // True Beer-Lambert depth absorption
        float opticalDepth = smoothstep(0.0, 0.94, shore) * mix(0.32, 1.0, depthHint);
        vec3 beer = exp(-opticalDepth * vec3(2.45, 0.84, 0.44));

        vec3 bodyCol = mix(uDeepCol, uMidCol, clamp(beer.g, 0.0, 1.0));
        bodyCol = mix(bodyCol, uShallowCol, clamp(beer.r * 1.18, 0.0, 1.0));

        // Sunlit animated underwater caustics shimmering cleanly over carved star mosaics
        float c0 = causticsPattern(uv0, t);
        float c1 = causticsPattern(uv1, t);
        float caustics = mix(c0, c1, blend);
        float causticVis = mix(0.92, 0.38, opticalDepth) * (0.65 + 0.35 * max(dot(N, L), 0.0));
        bodyCol += uCausticTint * caustics * causticVis * uCausticStrength;

        // Smooth silky current filaments accentuating water flow direction
        float currentStreak = smoothstep(0.50, 0.86, hC) * smoothstep(0.16, 0.92, flowLen);
        bodyCol = mix(bodyCol, uShallowCol * 1.16, currentStreak * 0.24);

        // Time-of-day sky reflection via physical Schlick Fresnel
        float NoV = max(dot(N, V), 0.0);
        float fresnel = 0.05 + 0.95 * pow(1.0 - NoV, 3.6);
        vec3 R = reflect(-V, N);
        vec3 envRefl = mix(uSkyHorizon, uSkyZenith, clamp(R.y * 0.85 + 0.25, 0.0, 1.0));
        float reflWeight = clamp(fresnel * uReflStrength + plungeRipples * 0.16 + userRippleCrest * 0.22, 0.0, 0.86);

        vec3 col = mix(bodyCol, envRefl, reflWeight);

        // Warm lit window reflections dancing across perturbed water wave normals!
        vec3 winAccum = vec3(0.0);
        for (int w = 0; w < MAX_WINDOWS; w++) {
          if (w >= uWindowCount) break;
          vec4 wl = uWindowLights[w];
          vec2 dXZ = wl.xz - vWorldPos.xz;
          float distSq = dot(dXZ, dXZ);
          if (distSq > 20.0) continue;
          float dY = wl.y - vWorldPos.y;
          if (dY < -0.45) continue;
          vec3 wL = normalize(vec3(dXZ.x, max(0.12, dY), dXZ.y));
          vec3 wH = normalize(wL + V);
          float NoHw = max(dot(N, wH), 0.0);
          float atten = 1.0 / (1.0 + distSq * 0.48 + max(0.0, dY) * 0.28);
          // Elongated shimmering streak along ripples + crisp golden crest sparkle
          float shimmerStreak = pow(NoHw, 16.0) * (0.45 + 0.55 * hC) + pow(NoHw, 64.0) * 0.85;
          float softPoolGlow = 0.14 * (0.55 + 0.45 * fresnel);
          winAccum += vec3(1.00, 0.77, 0.36) * (shimmerStreak * 0.82 + softPoolGlow) * atten * wl.w;
        }
        col += winAccum * uWindowReflBoost;

        // Dual-layer animated sunlight/moonlight diamond glints
        float NoH = max(dot(N, H), 0.0);
        float specBroad = pow(NoH, 68.0) * (0.45 + 0.55 * currentStreak + 0.42 * plungeRipples + 0.65 * userRippleCrest);
        float dLayer1 = vnoise(uv0 * 24.0 + vec2(t * 0.95, -t * 0.72));
        float dLayer2 = vnoise(uv1 * 29.0 + vec2(-t * 0.82, t * 1.05));
        float diamondFacet = smoothstep(0.54, 0.92, dLayer1 * dLayer2 * 1.65);
        float specDiamond = pow(NoH, 96.0) * (0.55 + 2.4 * diamondFacet);
        float specSharp = pow(NoH, 340.0) * (1.25 + 1.65 * smoothstep(0.54, 0.86, hC));
        col += uSunSpecCol * (specBroad * 0.38 + specDiamond * 0.68 + specSharp * 0.95) * uSunSpecBoost;

        // Crisp translucent highlight crest on interactive click/build ripple rings
        col += mix(uFoamCol, uSunSpecCol, 0.45) * userRippleCrest * 0.55;

        // Organic feathered shoreline meniscus foam hugging carved stone curbs
        float shoreNoise = vnoise(vWorldPos.xz * 14.5 + vec2(t * 0.45, -t * 0.35));
        float shoreWave = shore + 0.065 * (shoreNoise - 0.5) + 0.025 * sin(t * 2.6 + vWorldPos.x * 7.0 + vWorldPos.z * 6.0);
        float shoreFoam = (1.0 - smoothstep(0.01, 0.20, shoreWave)) * (0.34 + 0.48 * shoreNoise);
        float totalFoam = clamp(max(max(shoreFoam, plungeFoam), userRippleCrest * 0.42), 0.0, 1.0);

        col = mix(col, uFoamCol, totalFoam * 0.88);

        float baseAlpha = mix(0.40, 0.73, pow(opticalDepth, 0.76));
        float alpha = clamp(max(baseAlpha + fresnel * 0.16, totalFoam * 0.95), 0.0, 0.97);

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

function createWaterfallShader(timeUniform, isDark, todParams, isEdgeSpillway = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uDark: { value: isDark ? 1.0 : 0.0 },
      uSunDir: { value: todParams.sunDir.clone() },
      uShallowCol: { value: new THREE.Vector3(...todParams.shallowCol) },
      uMidCol: { value: new THREE.Vector3(...todParams.midCol) },
      uFoamCol: { value: new THREE.Vector3(...todParams.foamCol) },
      uSunSpecCol: { value: new THREE.Vector3(...todParams.sunSpecCol) },
      uCloudMistCol: { value: new THREE.Vector3(...todParams.cloudMistCol) },
      uEdgeDissolve: { value: isEdgeSpillway ? 1.0 : 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uEdgeDissolve;
      attribute vec2 aFallUv; // x: across (-1..1), y: fall (-0.05..1.07)
      attribute vec3 aOutDir; // outward horizontal normal (dx, 0, dz)

      varying vec2 vFallUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 pos = position;
        float across = aFallUv.x;
        float fall = aFallUv.y;

        float motionEnv = smoothstep(0.0, 0.16, fall) * (1.0 - smoothstep(0.98, 1.07, fall) * (1.0 - uEdgeDissolve * 0.5));
        float rush1 = sin(fall * 16.0 - uTime * 9.5 + across * 3.8);
        float rush2 = cos(fall * 27.0 - uTime * 14.0 - across * 6.5);
        float bowAmp = mix(0.0085, 0.022, uEdgeDissolve * clamp(fall, 0.0, 1.0));
        float bow = (rush1 * 0.65 + rush2 * 0.35) * bowAmp * motionEnv * (1.0 - 0.35 * across * across);
        pos += aOutDir * bow;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vFallUv = aFallUv;
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDark;
      uniform vec3 uSunDir;
      uniform vec3 uShallowCol;
      uniform vec3 uMidCol;
      uniform vec3 uFoamCol;
      uniform vec3 uSunSpecCol;
      uniform vec3 uCloudMistCol;
      uniform float uEdgeDissolve;

      varying vec2 vFallUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float hash21(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float t = uTime;
        float across = vFallUv.x;
        float fall = vFallUv.y;

        float accelFall = fall * (1.0 + 0.55 * max(0.0, fall));
        float worldSeed = (vWorldPos.x * 1.3 + vWorldPos.z * 1.7) * 0.8;

        float swell = vnoise(vec2(across * 3.5 + worldSeed, accelFall * 2.1 - t * 1.9));
        float s1 = vnoise(vec2(across * 9.2 + 0.36 * swell, accelFall * 3.7 - t * 3.55));
        float s2 = vnoise(vec2(across * 19.5 - 0.28 * s1 + 1.7, accelFall * 7.4 - t * 5.85));
        float s3 = vnoise(vec2(across * 14.0 + 0.22 * s2 - 2.3, accelFall * 5.4 - t * 4.75));
        float fine = vnoise(vec2(across * 34.0 + worldSeed * 2.0, accelFall * 13.5 - t * 8.1));

        // Feathered liquid lateral edges — wider misty breakup toward bottom on sky-edge spills
        float lateralSpread = 0.15 + uEdgeDissolve * 0.22 * smoothstep(0.38, 1.0, fall);
        float edgeDist = abs(across) + lateralSpread * (s2 - 0.5) + 0.06 * (fine - 0.5);
        float lateralAlpha = 1.0 - smoothstep(0.81, 1.04, edgeDist);

        float lipAlpha = smoothstep(-0.055, 0.032, fall);
        float poolFootAlpha = 1.0 - smoothstep(0.94, 1.07, fall);
        // Sky-edge cloud waterfall gracefully dissolves into rising mist at bottom!
        float cloudDissolve = smoothstep(0.0, 0.53, vWorldPos.y - (${terraceMod.CLOUD_Y}) + 0.10 * (s1 - 0.5));
        float footAlpha = mix(poolFootAlpha, cloudDissolve, uEdgeDissolve);

        float sheetMask = lateralAlpha * lipAlpha * footAlpha;
        if (sheetMask < 0.01) discard;

        float strands = smoothstep(0.24, 0.82, s1 * 0.44 + s2 * 0.34 + s3 * 0.30);
        float lipCrest = exp(-pow(abs(fall - 0.028) / 0.092, 2.0)) * (0.58 + 0.52 * s2);
        float edgeSpray = smoothstep(0.56, 0.96, abs(across)) * (0.42 + 0.52 * fine);
        float plungeMist = smoothstep(0.62, 0.98, fall + 0.14 * (s1 - 0.5)) * (0.68 + 0.36 * fine);

        vec3 col = mix(uMidCol * 1.15, uShallowCol, 0.34 + 0.50 * swell);

        vec3 N = normalize(vWorldNormal);
        vec3 V = isOrthographic
          ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]))
          : normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float fresnel = pow(1.0 - abs(dot(N, V)), 2.3);
        float spec = pow(max(abs(dot(N, H)), 0.0), 76.0) * (0.55 + 1.15 * fine + 0.65 * lipCrest);
        float sunWrap = 0.66 + 0.36 * max(dot(N, L), 0.0);

        col *= sunWrap;
        col = mix(col, mix(uShallowCol * 1.25, uFoamCol, 0.45), fresnel * 0.46);

        float foam = clamp(max(max(lipCrest * 1.08, plungeMist), strands * 0.54 + edgeSpray * 0.72), 0.0, 1.0);
        col = mix(col, uFoamCol, foam * 0.92);

        // Blend lower half of sky-edge waterfall into soft cloud-mist color
        if (uEdgeDissolve > 0.5) {
          float mistBlend = 1.0 - smoothstep(0.16, 1.12, vWorldPos.y - (${terraceMod.CLOUD_Y}));
          col = mix(col, uCloudMistCol, mistBlend * 0.76);
        }

        col += uSunSpecCol * spec * 0.68;

        float bodyOpacity = mix(0.66, 0.95, clamp(foam * 0.82 + strands * 0.24, 0.0, 1.0));
        float edgeVeilScale = mix(1.0, 0.98, uEdgeDissolve);
        float alpha = clamp(sheetMask * bodyOpacity * edgeVeilScale, 0.0, 0.96);

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function buildWaterSurfaceGeometry(eco, falls, edgeSpills) {
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const positions = [];
  const flows = [];
  const edges = [];

  const tileGrid = new Map();
  for (const t of eco.tiles) {
    if (!t?.unlocked) continue;
    const k = `${t.x},${t.z}`;
    if (!tileGrid.has(k)) tileGrid.set(k, []);
    tileGrid.get(k).push(t);
  }

  function hasCanalAt(x, z, minElev) {
    const list = tileGrid.get(`${x},${z}`);
    if (!list) return false;
    return list.some(t => t.blockType === 'canal' && t.elevation >= minElev);
  }

  function minImpactDist(wx, wy, wz) {
    let best = 9.0;
    for (let i = 0; i < falls.length; i++) {
      const f = falls[i];
      if (Math.abs(f.bottomY - wy) > 0.19) continue;
      const d = Math.hypot(wx - f.x, wz - f.z);
      if (d < best) best = d;
    }
    return best;
  }

  function pushVertex(wx, wy, wz, fx, fz, shoreDist, depthHint, waveDamp) {
    positions.push(wx, wy, wz);
    flows.push(fx, fz);
    edges.push(shoreDist, minImpactDist(wx, wy, wz), depthHint, waveDamp);
  }

  function emitLocalGrid(wxCenter, wzCenter, y, dirIdx, u0, u1, v0, v1, segU, segV, sampleFn) {
    const { dx, dz } = CARDINAL_DIRS[dirIdx];
    const verts = [];
    for (let iv = 0; iv <= segV; iv++) {
      const tv = iv / segV;
      const v = v0 + (v1 - v0) * tv;
      for (let iu = 0; iu <= segU; iu++) {
        const tu = iu / segU;
        const u = u0 + (u1 - u0) * tu;
        const lx = u * dz + v * dx;
        const lz = v * dz - u * dx;
        const wx = wxCenter + lx;
        const wz = wzCenter + lz;
        const s = sampleFn(u, v, lx, lz, tu, tv);
        verts.push([wx, y, wz, s.fx, s.fz, s.shore, s.depth, s.damp * clamp01((HALF - Math.max(Math.abs(lx), Math.abs(lz))) / 0.09)]);
      }
    }
    const stride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const i00 = iv * stride + iu;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        const a = verts[i00];
        const b = verts[i01];
        const c = verts[i11];
        const d = verts[i10];
        pushVertex(...a);
        pushVertex(...b);
        pushVertex(...c);
        pushVertex(...a);
        pushVertex(...c);
        pushVertex(...d);
      }
    }
  }

  const flowCache = new Map();
  for (const tile of eco.tiles) {
    if (!tile?.unlocked || !tile.waterFlow || !isConductive(tile)) continue;
    flowCache.set(tile.index, computeTileFlows(eco, tile));
  }

  for (const tile of eco.tiles) {
    const fc = flowCache.get(tile.index);
    if (!fc) continue;

    const kind = tile.blockType;
    const ports = tile.waterConnections || [false, false, false, false];
    const { portTargets, portFlows, centerFlow } = fc;
    const wxCenter = tile.x * TILE_SIZE - halfOffset;
    const wzCenter = tile.z * TILE_SIZE - halfOffset;
    const y = waterHeight(tile);
    // Closed ports have carved sky outlets outside the hydrology graph.
    for (const outlet of edgeSpills) {
      if (outlet.tileIndex !== tile.index) continue;
      const start = kind === 'shrine' ? 0.236 : kind === 'canal' ? CANAL_INNER + 0.008 : CHANNEL_RADIUS - 0.002;
      const radius = outlet.width * 0.5;
      emitLocalGrid(wxCenter, wzCenter, y, outlet.dir, -radius, radius, start, HALF, 6, 6,
        (u, v, lx, lz, tu, t) => ({
          fx: centerFlow[0]*(1-t) + outlet.dx*t*1.25,
          fz: centerFlow[1]*(1-t) + outlet.dz*t*1.25,
          shore: 1 - Math.abs(u/radius), depth: 0.55, damp: 0,
        }));
    }

    const sharedPortFlow = CARDINAL_DIRS.map((cd, d) => {
      if (!ports[d]) return [0, 0];
      const tgt = portTargets[d];
      if (!tgt) return portFlows[d];
      const tgtFc = flowCache.get(tgt.index);
      if (tgtFc && tgt.elevation === tile.elevation) {
        const opp = tgtFc.portFlows[cd.opp];
        return [(portFlows[d][0] + opp[0]) * 0.5, (portFlows[d][1] + opp[1]) * 0.5];
      }
      return portFlows[d];
    });

    const hasDropAt = CARDINAL_DIRS.map((_, d) => {
      if (!ports[d]) return false;
      const tgt = portTargets[d];
      return Boolean(tgt && (y - waterHeight(tgt)) > 0.001);
    });

    if (kind === 'shrine') {
      const wDraw = SPRING_RADIUS - 0.002;
      for (let d = 0; d < 4; d++) {
        if (!ports[d]) continue;
        const fl = sharedPortFlow[d];
        const vEnd = HALF;
        emitLocalGrid(wxCenter, wzCenter, y, d, -wDraw, wDraw, 0.236, vEnd, 6, 6, (u, v) => {
          const dSide = clamp01((SPRING_RADIUS - Math.abs(u)) / SPRING_RADIUS);
          const dBack = clamp01((v - 0.236) / 0.12);
          const shore = Math.min(dSide, dBack) * 0.72;
          const lipDamp = hasDropAt[d] ? clamp01((HALF - v) / 0.10) : 1.0;
          const damp = clamp01(shore / 0.24) * lipDamp;
          return { fx: fl[0], fz: fl[1], shore, depth: 0.38, damp };
        });
      }
      continue;
    }

    if (kind === 'aqueduct' || kind === 'sluice') {
      const w = CHANNEL_RADIUS;
      const wDraw = w - 0.002;

      const solidBoxes = [
        [w, HALF, -HALF, -w],
        [w, HALF, w, HALF],
        [-HALF, -w, w, HALF],
        [-HALF, -w, -HALF, -w],
      ];
      if (!ports[0]) solidBoxes.push([-w, w, -HALF, -w]);
      if (!ports[1]) solidBoxes.push([w, HALF, -w, w]);
      if (!ports[2]) solidBoxes.push([-w, w, w, HALF]);
      if (!ports[3]) solidBoxes.push([-HALF, -w, -w, w]);

      const channelShore = (lx, lz) => {
        let minD = 9.0;
        for (let i = 0; i < solidBoxes.length; i++) {
          const b = solidBoxes[i];
          const d = distToBox2D(lx, lz, b[0], b[1], b[2], b[3]);
          if (d < minD) minD = d;
        }
        return clamp01(minD / (w * 0.92));
      };

      const sampleCenterFlow = (lx, lz) => {
        let fx = centerFlow[0];
        let fz = centerFlow[1];
        for (let d = 0; d < 4; d++) {
          if (!ports[d]) continue;
          const cd = CARDINAL_DIRS[d];
          const proj = lx * cd.dx + lz * cd.dz;
          if (proj > 0) {
            const blendW = clamp01(proj / w);
            fx = fx * (1 - blendW) + sharedPortFlow[d][0] * blendW;
            fz = fz * (1 - blendW) + sharedPortFlow[d][1] * blendW;
          }
        }
        return [fx, fz];
      };

      emitLocalGrid(wxCenter, wzCenter, y, 2, -wDraw, wDraw, -wDraw, wDraw, 6, 6, (_u, _v, lx, lz) => {
        const shore = channelShore(lx, lz);
        const [fx, fz] = sampleCenterFlow(lx, lz);
        return { fx, fz, shore, depth: 0.65, damp: clamp01(shore / 0.22) };
      });

      for (let d = 0; d < 4; d++) {
        if (!ports[d]) continue;
        const vEnd = HALF;
        const armFlow = sharedPortFlow[d];
        emitLocalGrid(wxCenter, wzCenter, y, d, -wDraw, wDraw, wDraw, vEnd, 6, 5, (u, v, lx, lz, _tu, tv) => {
          const shore = channelShore(lx, lz);
          const [cFx, cFz] = sampleCenterFlow(lx, lz);
          const fx = cFx * (1 - tv) + armFlow[0] * tv;
          const fz = cFz * (1 - tv) + armFlow[1] * tv;
          const lipDamp = hasDropAt[d] ? clamp01((HALF - v) / 0.11) : 1.0;
          const damp = clamp01(shore / 0.22) * lipDamp;
          return { fx, fz, shore, depth: 0.65, damp };
        });
      }
      continue;
    }

    if (kind === 'canal') {
      const inner = CANAL_INNER;
      const tuck = inner + 0.008;
      const openCanal = CARDINAL_DIRS.map((_, d) => Boolean(ports[d] && portTargets[d]?.blockType === 'canal'));
      const openThroat = CARDINAL_DIRS.map((_, d) => Boolean(ports[d] && portTargets[d] && portTargets[d].blockType !== 'canal'));

      const solidBoxes = [];
      if (!ports[0]) {
        solidBoxes.push([-HALF, HALF, -HALF, -inner]);
      } else if (openThroat[0]) {
        solidBoxes.push([-HALF, -CHANNEL_RADIUS, -HALF, -inner]);
        solidBoxes.push([CHANNEL_RADIUS, HALF, -HALF, -inner]);
      }
      if (!ports[1]) {
        solidBoxes.push([inner, HALF, -HALF, HALF]);
      } else if (openThroat[1]) {
        solidBoxes.push([inner, HALF, -HALF, -CHANNEL_RADIUS]);
        solidBoxes.push([inner, HALF, CHANNEL_RADIUS, HALF]);
      }
      if (!ports[2]) {
        solidBoxes.push([-HALF, HALF, inner, HALF]);
      } else if (openThroat[2]) {
        solidBoxes.push([-HALF, -CHANNEL_RADIUS, inner, HALF]);
        solidBoxes.push([CHANNEL_RADIUS, HALF, inner, HALF]);
      }
      if (!ports[3]) {
        solidBoxes.push([-HALF, -inner, -HALF, HALF]);
      } else if (openThroat[3]) {
        solidBoxes.push([-HALF, -inner, -HALF, -CHANNEL_RADIUS]);
        solidBoxes.push([-HALF, -inner, CHANNEL_RADIUS, HALF]);
      }

      const diagCorners = [
        [0, 1, HALF, -HALF],
        [1, 2, HALF, HALF],
        [2, 3, -HALF, HALF],
        [3, 0, -HALF, -HALF],
      ];
      for (const [dA, dB, cx, cz] of diagCorners) {
        if (openCanal[dA] && openCanal[dB]) {
          const dx = CARDINAL_DIRS[dA].dx + CARDINAL_DIRS[dB].dx;
          const dz = CARDINAL_DIRS[dA].dz + CARDINAL_DIRS[dB].dz;
          if (!hasCanalAt(tile.x + dx, tile.z + dz, tile.elevation)) {
            solidBoxes.push([cx, cx, cz, cz]);
          }
        }
      }

      const canalShore = (lx, lz) => {
        let minD = 9.0;
        for (let i = 0; i < solidBoxes.length; i++) {
          const b = solidBoxes[i];
          const d = distToBox2D(lx, lz, b[0], b[1], b[2], b[3]);
          if (d < minD) minD = d;
        }
        return clamp01(minD / 0.34);
      };

      const sampleCanalFlow = (lx, lz) => {
        let fx = centerFlow[0];
        let fz = centerFlow[1];
        for (let d = 0; d < 4; d++) {
          if (!ports[d]) continue;
          const cd = CARDINAL_DIRS[d];
          const proj = lx * cd.dx + lz * cd.dz;
          if (proj > 0) {
            if (proj >= HALF - 1e-6) return sharedPortFlow[d];
            const blendW = clamp01(proj / HALF);
            fx = fx * (1 - blendW) + sharedPortFlow[d][0] * blendW;
            fz = fz * (1 - blendW) + sharedPortFlow[d][1] * blendW;
          }
        }
        return [fx, fz];
      };

      const lipDampAt = (lx, lz) => {
        let damp = 1.0;
        for (let d = 0; d < 4; d++) {
          if (!hasDropAt[d]) continue;
          const cd = CARDINAL_DIRS[d];
          const proj = lx * cd.dx + lz * cd.dz;
          damp = Math.min(damp, clamp01((HALF - proj) / 0.12));
        }
        return damp;
      };

      const xMin = openCanal[3] || openThroat[3] ? -inner : -tuck;
      const xMax = openCanal[1] || openThroat[1] ? inner : tuck;
      const zMin = openCanal[0] || openThroat[0] ? -inner : -tuck;
      const zMax = openCanal[2] || openThroat[2] ? inner : tuck;

      emitLocalGrid(wxCenter, wzCenter, y, 2, xMin, xMax, zMin, zMax, 6, 6, (_u, _v, lx, lz) => {
        const shore = canalShore(lx, lz);
        const [fx, fz] = sampleCanalFlow(lx, lz);
        const damp = clamp01(shore / 0.22) * lipDampAt(lx, lz);
        return { fx, fz, shore, depth: 1.0, damp };
      });

      for (let d = 0; d < 4; d++) {
        const vEnd = HALF;
        if (openCanal[d]) {
          emitLocalGrid(wxCenter, wzCenter, y, d, -inner, inner, inner, vEnd, 6, 3, (_u, _v, lx, lz) => {
            const shore = canalShore(lx, lz);
            const [fx, fz] = sampleCanalFlow(lx, lz);
            const damp = clamp01(shore / 0.22) * lipDampAt(lx, lz);
            return { fx, fz, shore, depth: 1.0, damp };
          });
        } else if (openThroat[d]) {
          const wDraw = CHANNEL_RADIUS - 0.002;
          emitLocalGrid(wxCenter, wzCenter, y, d, -wDraw, wDraw, inner, vEnd, 6, 3, (_u, _v, lx, lz) => {
            const shore = canalShore(lx, lz);
            const [fx, fz] = sampleCanalFlow(lx, lz);
            const damp = clamp01(shore / 0.22) * lipDampAt(lx, lz);
            return { fx, fz, shore, depth: 0.84, damp };
          });
          for (const [u0, u1] of [[-inner, -wDraw], [wDraw, inner]]) {
            emitLocalGrid(wxCenter, wzCenter, y, d, u0, u1, inner, tuck, 2, 1, (_u, _v, lx, lz) => {
              const shore = canalShore(lx, lz);
              const [fx, fz] = sampleCanalFlow(lx, lz);
              return { fx, fz, shore, depth: 0.90, damp: clamp01(shore / 0.22) };
            });
          }
        }
      }

      const cornerPairs = [
        [0, 1, inner, HALF + 0.003, -(HALF + 0.003), -inner],
        [1, 2, inner, HALF + 0.003, inner, HALF + 0.003],
        [2, 3, -(HALF + 0.003), -inner, inner, HALF + 0.003],
        [3, 0, -(HALF + 0.003), -inner, -(HALF + 0.003), -inner],
      ];
      for (const [dA, dB, u0, u1, v0, v1] of cornerPairs) {
        if (!openCanal[dA] || !openCanal[dB]) continue;
        emitLocalGrid(wxCenter, wzCenter, y, 2, u0, u1, v0, v1, 3, 3, (_u, _v, lx, lz) => {
          const shore = canalShore(lx, lz);
          const [fx, fz] = sampleCanalFlow(lx, lz);
          const damp = clamp01(shore / 0.22) * lipDampAt(lx, lz);
          return { fx, fz, shore, depth: 1.0, damp };
        });
      }
    }
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flows, 2));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 4));
  geo.computeBoundingSphere();
  return geo;
}

function buildWaterfallGeometry(falls) {
  if (!falls.length) return null;

  const positions = [];
  const fallUvs = [];
  const outDirs = [];

  for (const f of falls) {
    const px = f.dz;
    const pz = -f.dx;
    const segV = Math.max(18, Math.round(18 * Math.sqrt(Math.max(f.drop, 0.35) / TIER_HEIGHT)));
    const segU = 10;
    const halfW = f.ribbonHalfWidth;
    const tMin = -0.055;
    const tMax = 1.065;

    const grid = [];
    for (let iv = 0; iv <= segV; iv++) {
      const t = tMin + (tMax - tMin) * (iv / segV);
      let forward;
      let y;
      let curHalfW;
      if (t < 0) {
        const uLip = t / tMin;
        forward = t * 0.56;
        y = f.topY + 0.0045 * (1.0 - uLip * uLip);
        curHalfW = halfW;
      } else if (t <= 1.0) {
        forward = f.run * t + 0.026 * Math.sin(t * Math.PI);
        y = f.topY - f.drop * t * t;
        curHalfW = halfW * (1.0 - 0.08 * t);
      } else {
        const extra = t - 1.0;
        forward = f.run * (1.0 + extra * 0.45);
        y = f.bottomY - extra * Math.max(0.75, f.drop * 0.85);
        curHalfW = halfW * 0.92;
      }

      const crownScale = 0.017 * Math.sin(clamp01(t) * Math.PI * 0.82 + 0.18);
      for (let iu = 0; iu <= segU; iu++) {
        const across = -1.0 + 2.0 * (iu / segU);
        const crown = crownScale * (1.0 - across * across);
        const wx = f.lipX + f.dx * (forward + crown) + px * (across * curHalfW);
        const wz = f.lipZ + f.dz * (forward + crown) + pz * (across * curHalfW);
        grid.push([wx, y, wz, across, t]);
      }
    }

    const stride = segU + 1;
    const pushV = (v) => {
      positions.push(v[0], v[1], v[2]);
      fallUvs.push(v[3], v[4]);
      outDirs.push(f.dx, 0, f.dz);
    };

    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const i00 = iv * stride + iu;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        pushV(grid[i00]);
        pushV(grid[i01]);
        pushV(grid[i11]);
        pushV(grid[i00]);
        pushV(grid[i11]);
        pushV(grid[i10]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aFallUv', new THREE.Float32BufferAttribute(fallUvs, 2));
  geo.setAttribute('aOutDir', new THREE.Float32BufferAttribute(outDirs, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Graceful plunging sky-edge waterfall veils dissolving into the clouds below.
function buildEdgeSpillwayGeometry(edgeSpills) {
  if (!edgeSpills.length) return null;

  const positions = [];
  const fallUvs = [];
  const outDirs = [];

  for (const s of edgeSpills) {
    if (!Number.isFinite(s?.x) || !Number.isFinite(s?.z) || !Number.isFinite(s?.topY)) continue;
    const dx = Number.isFinite(s.dx) ? s.dx : 0;
    const dz = Number.isFinite(s.dz) ? s.dz : 1;
    const len = Math.hypot(dx, dz) || 1;
    const ndx = dx / len;
    const ndz = dz / len;
    const px = ndz;
    const pz = -ndx;
    const drop = s.drop;
    const halfW = Math.max(0.08, Math.min(HALF * 0.85, Number.isFinite(s.width) ? s.width * 0.51 : 0.18));
    const outRun = 0.24 + Math.min(0.36, drop * 0.075);

    const segV = 22;
    const segU = 10;
    const tMin = -0.05;
    const tMax = 1.0;

    const grid = [];
    for (let iv = 0; iv <= segV; iv++) {
      const t = tMin + (tMax - tMin) * (iv / segV);
      let forward;
      let y;
      let curHalfW;
      if (t < 0) {
        const uLip = t / tMin;
        forward = t * 0.45;
        y = s.topY + 0.004 * (1.0 - uLip * uLip);
        curHalfW = halfW;
      } else {
        // Gentle parabolic plunge flaring subtly as water atomizes into cloud mist
        forward = outRun * Math.pow(t, 0.78) + 0.03 * Math.sin(t * Math.PI);
        y = s.topY - drop * (t * t * 0.72 + t * 0.28);
        curHalfW = halfW * (1.0 + 0.48 * t * t);
      }

      const crownScale = 0.015 * Math.sin(clamp01(t) * Math.PI * 0.85 + 0.15);
      for (let iu = 0; iu <= segU; iu++) {
        const across = -1.0 + 2.0 * (iu / segU);
        const crown = crownScale * (1.0 - across * across);
        const wx = s.x + ndx * (forward + crown) + px * (across * curHalfW);
        const wz = s.z + ndz * (forward + crown) + pz * (across * curHalfW);
        grid.push([wx, y, wz, across, t]);
      }
    }

    const stride = segU + 1;
    const pushV = (v) => {
      positions.push(v[0], v[1], v[2]);
      fallUvs.push(v[3], v[4]);
      outDirs.push(ndx, 0, ndz);
    };

    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const i00 = iv * stride + iu;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        pushV(grid[i00]);
        pushV(grid[i01]);
        pushV(grid[i11]);
        pushV(grid[i00]);
        pushV(grid[i11]);
        pushV(grid[i10]);
      }
    }
  }

  if (!positions.length) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aFallUv', new THREE.Float32BufferAttribute(fallUvs, 2));
  geo.setAttribute('aOutDir', new THREE.Float32BufferAttribute(outDirs, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildSplashAndMistLayer(eco, falls, edgeSpills, timeUniform, pointScaleUniform, isDark, todParams) {
  if (!falls.length && !edgeSpills.length) return [];

  let s = ((eco.seed || 1) * 2654435761) >>> 0;
  const rand = () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0;
    return (s & 0xfffffff) / 0x10000000;
  };

  const origins = [];
  const velocities = [];
  const params = [];

  for (const f of falls) {
    const px = f.dz;
    const pz = -f.dx;
    const dropScale = Math.min(1.5, Math.max(0.62, Math.sqrt(f.drop / TIER_HEIGHT)));
    const dropletCount = Math.round(18 + 12 * dropScale);
    const mistCount = Math.round(11 + 8 * dropScale);
    const lipCount = f.isShrine ? 9 : 6;

    for (let i = 0; i < dropletCount; i++) {
      const lat = (rand() * 2 - 1) * f.width * 0.96;
      const fwd = (rand() - 0.32) * 0.10;
      origins.push(f.x + px * lat + f.dx * fwd, f.bottomY + 0.018, f.z + pz * lat + f.dz * fwd);
      const outSpd = (0.20 + rand() * 0.44) * dropScale;
      const latSpd = (rand() * 2 - 1) * 0.38 * dropScale;
      const upSpd = (0.72 + rand() * 0.78) * dropScale;
      velocities.push(f.dx * outSpd + px * latSpd, upSpd, f.dz * outSpd + pz * latSpd);
      const life = 0.44 + rand() * 0.38;
      params.push(rand() * life, life, 3.0 + rand() * 3.0, 0.0);
    }

    for (let i = 0; i < mistCount; i++) {
      const lat = (rand() * 2 - 1) * f.width * 1.28;
      const fwd = (rand() - 0.15) * 0.20;
      origins.push(f.x + px * lat + f.dx * fwd, f.bottomY + 0.025, f.z + pz * lat + f.dz * fwd);
      const outSpd = (0.09 + rand() * 0.22) * dropScale;
      const latSpd = (rand() * 2 - 1) * 0.22 * dropScale;
      const upSpd = (0.18 + rand() * 0.28) * dropScale;
      velocities.push(f.dx * outSpd + px * latSpd, upSpd, f.dz * outSpd + pz * latSpd);
      const life = 1.08 + rand() * 0.82;
      params.push(rand() * life, life, 13.5 + rand() * 10.5 * dropScale, 1.0);
    }

    for (let i = 0; i < lipCount; i++) {
      const lat = (rand() * 2 - 1) * f.width * 0.92;
      origins.push(f.lipX + px * lat, f.topY + 0.012, f.lipZ + pz * lat);
      const outSpd = 0.16 + rand() * 0.24;
      const upSpd = 0.14 + rand() * 0.20;
      velocities.push(f.dx * outSpd, upSpd, f.dz * outSpd);
      const life = 0.30 + rand() * 0.28;
      params.push(rand() * life, life, 2.8 + rand() * 2.4, 2.0);
    }
  }

  // Soft sky-cloud mist wisps rising where outer edge spillways vaporize into the clouds below
  for (const sp of edgeSpills) {
    if (!Number.isFinite(sp?.x) || !Number.isFinite(sp?.z) || !Number.isFinite(sp?.topY)) continue;
    const dx = Number.isFinite(sp.dx) ? sp.dx : 0;
    const dz = Number.isFinite(sp.dz) ? sp.dz : 1;
    const len = Math.hypot(dx, dz) || 1;
    const ndx = dx / len;
    const ndz = dz / len;
    const px = ndz;
    const pz = -ndx;
    const drop = sp.drop;
    const width = Number.isFinite(sp.width) ? sp.width : 0.3;
    const outRun = 0.24 + Math.min(0.36, drop * 0.075);

    for (let i = 0; i < 10; i++) {
      const lat = (rand() * 2 - 1) * width * 1.1;
      const baseX = sp.x + ndx * (outRun * (0.72 + rand() * 0.35)) + px * lat;
      const baseZ = sp.z + ndz * (outRun * (0.72 + rand() * 0.35)) + pz * lat;
      const baseY = terraceMod.CLOUD_Y + 0.32 + rand() * 0.34;
      origins.push(baseX, baseY, baseZ);
      velocities.push(ndx * (0.14 + rand() * 0.20) + px * ((rand() - 0.5) * 0.22), 0.18 + rand() * 0.24, ndz * (0.14 + rand() * 0.20) + pz * ((rand() - 0.5) * 0.22));
      const life = 1.45 + rand() * 0.95;
      params.push(rand() * life, life, 18.0 + rand() * 14.0, 1.0);
    }
  }

  const results = [];

  if (origins.length > 0) {
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(origins, 3));
    pGeo.setAttribute('aVel', new THREE.Float32BufferAttribute(velocities, 3));
    pGeo.setAttribute('aParam', new THREE.Float32BufferAttribute(params, 4));

    const pMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: timeUniform,
        uPointScale: pointScaleUniform,
        uDark: { value: isDark ? 1.0 : 0.0 },
        uFoamCol: { value: new THREE.Vector3(...todParams.foamCol) },
        uCloudMistCol: { value: new THREE.Vector3(...todParams.cloudMistCol) },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPointScale;
        attribute vec3 aVel;
        attribute vec4 aParam;
        varying float vAlpha;
        varying float vType;
        void main() {
          float phase = aParam.x;
          float life = aParam.y;
          float baseSize = aParam.z;
          float kind = aParam.w;
          float age = mod(uTime + phase, life);
          float u = age / life;
          vec3 pos = position;
          float size = baseSize;
          float alpha = 1.0;
          if (kind < 0.5) {
            pos += aVel * age;
            pos.y = max(position.y, pos.y - 2.35 * age * age);
            alpha = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.56, 1.0, u)) * 0.94;
            size = baseSize * (0.70 + 0.48 * sin(u * 3.14159));
          } else if (kind < 1.5) {
            pos += aVel * (age * (1.0 - 0.34 * u));
            pos.y += 0.16 * age;
            alpha = sin(u * 3.14159) * 0.34;
            size = baseSize * mix(0.72, 2.35, u);
          } else {
            pos += aVel * age;
            pos.y -= 0.78 * age * age;
            alpha = sin(u * 3.14159) * 0.88;
            size = baseSize * (0.62 + 0.56 * sin(u * 3.14159));
          }
          vAlpha = alpha;
          vType = kind;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(size * uPointScale, 1.5, 44.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uFoamCol;
        uniform vec3 uCloudMistCol;
        varying float vAlpha;
        varying float vType;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float mask = vType > 0.5 && vType < 1.5
            ? exp(-d * d * 11.5) * (1.0 - smoothstep(0.08, 0.5, d))
            : 1.0 - smoothstep(0.05, 0.5, d);
          float coreSpark = vType < 0.5 || vType > 1.5 ? (1.0 - smoothstep(0.0, 0.24, d)) * 0.52 : 0.0;
          vec3 dropletCol = uFoamCol + coreSpark;
          vec3 mistCol = mix(uFoamCol, uCloudMistCol, 0.55);
          vec3 col = vType > 0.5 && vType < 1.5 ? mistCol : dropletCol;
          gl_FragColor = vec4(col, vAlpha * mask);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    const splashPoints = new THREE.Points(pGeo, pMat);
    splashPoints.frustumCulled = false;
    splashPoints.renderOrder = 4;
    results.push({ obj: splashPoints, mat: pMat, kind: 'splash' });
  }

  if (falls.length > 0) {
    const rPos = [];
    const rUv = [];
    const rPhase = [];
    for (let i = 0; i < falls.length; i++) {
      const f = falls[i];
      const px = f.dz;
      const pz = -f.dx;
      const rx = Math.max(0.26, f.width * 1.52);
      const rf = 0.28;
      const rb = 0.15;
      for (let ring = 0; ring < 3; ring++) {
        const dur = 1.12 + (i % 3) * 0.14;
        const off = (ring / 3 + ((i * 0.29) % 1)) * dur;
        const y = f.bottomY + 0.012 + ring * 0.0018;
        const c0 = [f.x - px * rx - f.dx * rb, y, f.z - pz * rx - f.dz * rb];
        const c1 = [f.x + px * rx - f.dx * rb, y, f.z + pz * rx - f.dz * rb];
        const c2 = [f.x + px * rx + f.dx * rf, y, f.z + pz * rx + f.dz * rf];
        const c3 = [f.x - px * rx + f.dx * rf, y, f.z - pz * rx + f.dz * rf];
        rPos.push(...c0, ...c1, ...c2, ...c2, ...c3, ...c0);
        rUv.push(-1, -1, 1, -1, 1, 1, 1, 1, -1, 1, -1, -1);
        for (let v = 0; v < 6; v++) rPhase.push(off, dur);
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rGeo.setAttribute('aRingPhase', new THREE.Float32BufferAttribute(rPhase, 2));

    const rMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: timeUniform,
        uDark: { value: isDark ? 1.0 : 0.0 },
        uFoamCol: { value: new THREE.Vector3(...todParams.foamCol) },
      },
      vertexShader: `
        attribute vec2 aRingPhase;
        varying vec2 vUv;
        varying vec2 vPhase;
        void main() {
          vUv = uv;
          vPhase = aRingPhase;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uDark;
        uniform vec3 uFoamCol;
        varying vec2 vUv;
        varying vec2 vPhase;
        void main() {
          float u = fract((uTime + vPhase.x) / vPhase.y);
          float r = length(vUv * vec2(0.84, 1.06));
          float targetR = mix(0.14, 0.94, u);
          float band = exp(-pow((r - targetR) / (0.072 + 0.058 * u), 2.0));
          float innerR = mix(0.06, 0.62, u);
          float innerBand = exp(-pow((r - innerR) / (0.050 + 0.036 * u), 2.0)) * 0.55;
          float angle = atan(vUv.y, vUv.x);
          float froth = 0.60 + 0.26 * sin(angle * 8.0 + uTime * 3.6 + vPhase.x * 6.0)
            + 0.14 * cos(angle * 15.0 - uTime * 5.4);
          float env = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.46, 1.0, u));
          float alpha = (band + innerBand) * clamp(froth, 0.12, 1.0) * env * mix(0.62, 0.48, uDark);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uFoamCol, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const ringMesh = new THREE.Mesh(rGeo, rMat);
    ringMesh.frustumCulled = false;
    ringMesh.renderOrder = 3;
    results.unshift({ obj: ringMesh, mat: rMat, kind: 'ring' });
  }

  return results;
}

export function createGardenWaterSystem(eco, timeUniform, isDark = false, timeOfDay = 'noon') {
  const group = new THREE.Group();
  group.name = 'GardenWaterSystem';

  const pointScaleUniform = { value: 1.0 };
  const disposable = [];
  const rippleVecs = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -999, 0));
  let rippleCursor = 0;

  if (!eco?.tiles?.length) {
    return {
      group,
      waterfallCount: 0,
      setPointScale(scale) { pointScaleUniform.value = scale; },
      triggerRipple() {},
      setTimeOfDay() {},
      dispose() {},
    };
  }

  const todParams = getWaterTodParams(timeOfDay, isDark);

  // Normalize waterfall descriptors defensively across `terraceMesh.collectWaterfalls` fields.
  const rawFalls = readWaterfalls(eco);
  const falls = rawFalls.map(f => {
    const topY = f.topY ?? f.lipY;
    const bottomY = f.bottomY ?? f.y;
    const run = f.run ?? Math.hypot(f.x - f.lipX, f.z - f.lipZ);
    const width = f.width;
    const ribbonHalfWidth = Math.min(HALF * 0.96, (width / 0.91) * 0.98);
    return {
      ...f,
      topY,
      bottomY,
      run,
      width,
      ribbonHalfWidth,
    };
  });

  const edgeSpills = readEdgeSpillways(eco);
  const waterfallCount = falls.length + edgeSpills.length;

  // Pack up to MAX_IMPACTS plunge points for exact per-pixel pool shock-ripples
  const impactVecs = Array.from({ length: MAX_IMPACTS }, () => new THREE.Vector4(0, -999, 0, 0));
  const impactCount = Math.min(MAX_IMPACTS, falls.length);
  for (let i = 0; i < impactCount; i++) {
    const f = falls[i];
    impactVecs[i].set(f.x, f.bottomY, f.z, f.width);
  }

  // Pack up to MAX_WINDOWS brightest nearby lit windows for shimmering golden water reflections
  const { windowVecs, windowCount } = selectWindowLightsForWater(eco);

  let surfaceMat = null;
  let fallMat = null;
  let edgeMat = null;
  let splashMat = null;
  let ringMat = null;

  // Layer 1: Unified seamless translucent refractive water surface
  const surfaceGeo = buildWaterSurfaceGeometry(eco, falls, edgeSpills);
  if (surfaceGeo) {
    surfaceMat = createWaterSurfaceShader(
      timeUniform,
      isDark,
      todParams,
      impactVecs,
      impactCount,
      windowVecs,
      windowCount,
      rippleVecs,
    );
    const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
    surfaceMesh.renderOrder = 1;
    surfaceMesh.frustumCulled = false;
    group.add(surfaceMesh);
    disposable.push(surfaceGeo, surfaceMat);
  }

  // Layer 2A: Volumetric curved subdivided waterfall ribbons
  const fallGeo = buildWaterfallGeometry(falls);
  if (fallGeo) {
    fallMat = createWaterfallShader(timeUniform, isDark, todParams, false);
    const fallMesh = new THREE.Mesh(fallGeo, fallMat);
    fallMesh.renderOrder = 2;
    fallMesh.frustumCulled = false;
    group.add(fallMesh);
    disposable.push(fallGeo, fallMat);
  }

  // Layer 2B: Sky-edge cloud waterfall veils dissolving into the clouds below
  const edgeGeo = buildEdgeSpillwayGeometry(edgeSpills);
  if (edgeGeo) {
    edgeMat = createWaterfallShader(timeUniform, isDark, todParams, true);
    const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
    edgeMesh.name = 'SkyEdgeCloudWaterfalls';
    edgeMesh.renderOrder = 2;
    edgeMesh.frustumCulled = false;
    group.add(edgeMesh);
    disposable.push(edgeGeo, edgeMat);
  }

  // Layer 3: GPU plunge droplets, rising mist plumes & expanding surface foam rings
  const splashItems = buildSplashAndMistLayer(eco, falls, edgeSpills, timeUniform, pointScaleUniform, isDark, todParams);
  for (const item of splashItems) {
    group.add(item.obj);
    if (item.kind === 'splash') splashMat = item.mat;
    if (item.kind === 'ring') ringMat = item.mat;
    if (item.obj.geometry) disposable.push(item.obj.geometry);
    if (item.mat) disposable.push(item.mat);
  }

  function triggerRipple(worldX, worldZ, strength = 1.0) {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return;
    const s = Math.max(0.2, Math.min(2.0, Number.isFinite(strength) ? strength : 1.0));
    rippleVecs[rippleCursor].set(worldX, worldZ, timeUniform?.value ?? 0, s);
    rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
  }

  function setTimeOfDay(nextTod = 'noon', nextDark = isDark) {
    const p = getWaterTodParams(nextTod, nextDark);
    const darkVal = nextDark ? 1.0 : 0.0;
    if (surfaceMat) {
      surfaceMat.uniforms.uDark.value = darkVal;
      surfaceMat.uniforms.uSunDir.value.copy(p.sunDir);
      surfaceMat.uniforms.uSkyZenith.value.set(...p.skyZenith);
      surfaceMat.uniforms.uSkyHorizon.value.set(...p.skyHorizon);
      surfaceMat.uniforms.uSunSpecCol.value.set(...p.sunSpecCol);
      surfaceMat.uniforms.uSunSpecBoost.value = p.sunSpecBoost;
      surfaceMat.uniforms.uShallowCol.value.set(...p.shallowCol);
      surfaceMat.uniforms.uMidCol.value.set(...p.midCol);
      surfaceMat.uniforms.uDeepCol.value.set(...p.deepCol);
      surfaceMat.uniforms.uCausticTint.value.set(...p.causticTint);
      surfaceMat.uniforms.uCausticStrength.value = p.causticStrength;
      surfaceMat.uniforms.uFoamCol.value.set(...p.foamCol);
      surfaceMat.uniforms.uReflStrength.value = p.reflStrength;
      surfaceMat.uniforms.uWindowReflBoost.value = p.windowReflBoost;
    }
    for (const m of [fallMat, edgeMat]) {
      if (!m) continue;
      m.uniforms.uDark.value = darkVal;
      m.uniforms.uSunDir.value.copy(p.sunDir);
      m.uniforms.uShallowCol.value.set(...p.shallowCol);
      m.uniforms.uMidCol.value.set(...p.midCol);
      m.uniforms.uFoamCol.value.set(...p.foamCol);
      m.uniforms.uSunSpecCol.value.set(...p.sunSpecCol);
      m.uniforms.uCloudMistCol.value.set(...p.cloudMistCol);
    }
    if (splashMat) {
      splashMat.uniforms.uDark.value = darkVal;
      splashMat.uniforms.uFoamCol.value.set(...p.foamCol);
      splashMat.uniforms.uCloudMistCol.value.set(...p.cloudMistCol);
    }
    if (ringMat) {
      ringMat.uniforms.uDark.value = darkVal;
      ringMat.uniforms.uFoamCol.value.set(...p.foamCol);
    }
  }

  return {
    group,
    waterfallCount,
    setPointScale(scale) {
      if (Number.isFinite(scale) && scale > 0) {
        pointScaleUniform.value = scale;
      }
    },
    triggerRipple,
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
