import * as THREE from 'three';

function windState(options) {
  if (options.windPhase === null || options.windPhase === undefined) return null;
  return {
    time: { value: 0 },
    phase: { value: Number(options.windPhase) || 0 },
    minY: { value: Number(options.windMinY) || 0 },
    height: { value: Math.max(1e-4, Number(options.windHeight) || 1) },
  };
}

function windDeclarations(enabled) {
  return enabled ? '\nuniform float flowerWindTime;\nuniform float flowerWindPhase;\nuniform float flowerWindMinY;\nuniform float flowerWindHeight;' : '';
}

function windTransform(enabled) {
  if (!enabled) return '';
  return `
float flowerWindWeight = clamp((position.y - flowerWindMinY) / flowerWindHeight, 0.0, 1.0);
float flowerWindAmp = flowerWindHeight * 0.038 * flowerWindWeight * flowerWindWeight;
float flowerWindWave = flowerWindTime * 0.72 + flowerWindWeight * 2.2 + flowerWindPhase;
transformed.x += sin(flowerWindWave) * flowerWindAmp;
transformed.y += sin(flowerWindWave * 0.63 + position.x / flowerWindHeight * 0.35) * flowerWindAmp * 0.12;
transformed.z += cos(flowerWindWave * 0.91) * flowerWindAmp * 0.58;`;
}

function injectVertexAlpha(material, options = {}) {
  const wind = windState(options);
  if (wind) material.userData.flowerWind = wind;
  material.onBeforeCompile = (shader) => {
    if (wind) {
      shader.uniforms.flowerWindTime = wind.time;
      shader.uniforms.flowerWindPhase = wind.phase;
      shader.uniforms.flowerWindMinY = wind.minY;
      shader.uniforms.flowerWindHeight = wind.height;
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float alpha;\nvarying float vFlowerAlpha;${windDeclarations(Boolean(wind))}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nfloat chemicalAlpha = clamp(alpha, 0.0, 1.0);\nvFlowerAlpha = chemicalAlpha < 0.45 ? chemicalAlpha : 1.0;${windTransform(Boolean(wind))}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vFlowerAlpha;',
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( diffuse, opacity * vFlowerAlpha );',
      );
  };
  material.customProgramCacheKey = () => `flower-diffuse-selective-alpha-v2-${wind ? 'wind' : 'still'}`;
  return material;
}

export function createFlowerSurfaceMaterial(options = {}) {
  return injectVertexAlpha(new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    flatShading: true,
    shininess: 18,
    specular: new THREE.Color(0x202020),
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    forceSinglePass: true,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 0.5,
    polygonOffsetUnits: 0.5,
    alphaTest: 0.015,
  }), options);
}

export function createFlowerEdgeMaterial(options = {}) {
  const wind = windState(options);
  const material = new THREE.ShaderMaterial({
    uniforms: wind ? {
      flowerWindTime: wind.time,
      flowerWindPhase: wind.phase,
      flowerWindMinY: wind.minY,
      flowerWindHeight: wind.height,
    } : {},
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;
      ${windDeclarations(Boolean(wind))}
      void main() {
        vColor = color;
        vAlpha = alpha;
        vec3 transformed = position;
        ${windTransform(Boolean(wind))}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.02) discard;
        gl_FragColor = vec4(vColor, vAlpha * 0.58);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
  });
  if (wind) material.userData.flowerWind = wind;
  return material;
}
