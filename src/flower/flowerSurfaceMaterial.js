import * as THREE from 'three';

function injectVertexAlpha(material, windPhase = null) {
  if (windPhase !== null) material.userData.flowerWind = { time: { value: 0 }, phase: { value: windPhase } };
  material.onBeforeCompile = (shader) => {
    if (material.userData.flowerWind) {
      shader.uniforms.flowerWindTime = material.userData.flowerWind.time;
      shader.uniforms.flowerWindPhase = material.userData.flowerWind.phase;
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float alpha;\nvarying float vFlowerAlpha;${windPhase === null ? '' : '\nuniform float flowerWindTime;\nuniform float flowerWindPhase;'}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nfloat chemicalAlpha = clamp(alpha, 0.0, 1.0);\nvFlowerAlpha = chemicalAlpha < 0.45 ? chemicalAlpha : 1.0;${windPhase === null ? '' : '\nfloat windWeight = clamp(position.y / 2.7, 0.0, 1.0);\nfloat windAmp = 0.018 + 0.085 * windWeight * windWeight;\nfloat windWave = flowerWindTime * 0.72 + position.y * 0.82 + flowerWindPhase;\ntransformed.x += sin(windWave) * windAmp;\ntransformed.y += sin(windWave * 0.63 + position.x * 0.35) * windAmp * 0.12;\ntransformed.z += cos(windWave * 0.91) * windAmp * 0.58;'}`,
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
  material.customProgramCacheKey = () => `flower-diffuse-selective-alpha-v1-${windPhase === null ? 'still' : 'wind'}`;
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
  }), options.windPhase ?? null);
}

export function createFlowerEdgeMaterial(options = {}) {
  const windPhase = options.windPhase ?? null;
  const material = new THREE.ShaderMaterial({
    uniforms: windPhase === null ? {} : { flowerWindTime: { value: 0 }, flowerWindPhase: { value: windPhase } },
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;
      ${windPhase === null ? '' : 'uniform float flowerWindTime; uniform float flowerWindPhase;'}
      void main() {
        vColor = color;
        vAlpha = alpha;
        vec3 transformed = position;
        ${windPhase === null ? '' : 'float windWeight = clamp(position.y / 2.7, 0.0, 1.0); float windAmp = 0.018 + 0.085 * windWeight * windWeight; float windWave = flowerWindTime * 0.72 + position.y * 0.82 + flowerWindPhase; transformed.x += sin(windWave) * windAmp; transformed.y += sin(windWave * 0.63 + position.x * 0.35) * windAmp * 0.12; transformed.z += cos(windWave * 0.91) * windAmp * 0.58;'}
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
  if (windPhase !== null) material.userData.flowerWind = { time: material.uniforms.flowerWindTime };
  return material;
}
