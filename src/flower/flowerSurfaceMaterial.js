import * as THREE from 'three';

export function createFlowerSurfaceMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = color;
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float density = clamp(vAlpha, 0.0, 1.0);
        float luma = dot(vColor, vec3(0.2126, 0.7152, 0.0722));
        vec3 lowDensity = mix(vec3(luma), vColor, 0.34);
        vec3 denseColor = vColor * (0.82 + density * 0.24);
        vec3 color = mix(lowDensity, denseColor, 0.34 + density * 0.66);
        gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
      }
    `,
    vertexColors: true,
    transparent: false,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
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
