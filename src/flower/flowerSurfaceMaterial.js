import * as THREE from 'three';

function injectVertexAlpha(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float alpha;\nvarying float vFlowerAlpha;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFlowerAlpha = clamp(alpha, 0.0, 1.0);',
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
  material.customProgramCacheKey = () => 'flower-physical-vertex-alpha-v1';
  return material;
}

export function createFlowerSurfaceMaterial() {
  return injectVertexAlpha(new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    roughness: 0.3,
    metalness: 0.02,
    clearcoat: 0.82,
    clearcoatRoughness: 0.2,
    sheen: 0.16,
    sheenRoughness: 0.48,
    sheenColor: new THREE.Color(0xd8fff2),
    ior: 1.42,
    transmission: 0.04,
    thickness: 0.24,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    alphaTest: 0.015,
  }));
}

export function createFlowerEdgeMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = color;
        vAlpha = alpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.02) discard;
        gl_FragColor = vec4(vColor, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
  });
}
