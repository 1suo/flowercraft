import * as THREE from 'three';

/**
 * Low-resolution quantized Pixel-Art + 4x4 Ordered Bayer Dither + Depth Silhouette
 * + Selective Emissive Bloom post-processing pass for Three.js.
 *
 * Renders live 3D geometry into a NearestFilter pixel target (`width / pixelScale`,
 * `height / pixelScale`) and composites crisp pixel art onto the screen canvas.
 */
export function createPixelDitherPipeline(renderer, width, height, pixelScale = 2) {
  let currentScale = Math.max(1, pixelScale);

  const computeTargetSize = (w, h, scale) => ({
    pw: Math.max(64, Math.floor(w / scale)),
    ph: Math.max(64, Math.floor(h / scale)),
  });

  const { pw, ph } = computeTargetSize(width, height, currentScale);

  const depthTexture = new THREE.DepthTexture(pw, ph);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const renderTarget = new THREE.WebGLRenderTarget(pw, ph, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    depthTexture,
  });

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: renderTarget.texture },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(pw, ph) },
      uDitherStrength: { value: 0.55 },
      uColorSteps: { value: 24.0 },
      uCameraNear: { value: 0.5 },
      uCameraFar: { value: 60.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;
      uniform float uDitherStrength;
      uniform float uColorSteps;
      uniform float uCameraNear;
      uniform float uCameraFar;
      varying vec2 vUv;

      float bayer4x4(vec2 pixel) {
        int x = int(mod(pixel.x, 4.0));
        int y = int(mod(pixel.y, 4.0));
        int idx = y * 4 + x;
        if (idx == 0) return 0.0 / 16.0;
        if (idx == 1) return 8.0 / 16.0;
        if (idx == 2) return 2.0 / 16.0;
        if (idx == 3) return 10.0 / 16.0;
        if (idx == 4) return 12.0 / 16.0;
        if (idx == 5) return 4.0 / 16.0;
        if (idx == 6) return 14.0 / 16.0;
        if (idx == 7) return 6.0 / 16.0;
        if (idx == 8) return 3.0 / 16.0;
        if (idx == 9) return 11.0 / 16.0;
        if (idx == 10) return 1.0 / 16.0;
        if (idx == 11) return 9.0 / 16.0;
        if (idx == 12) return 15.0 / 16.0;
        if (idx == 13) return 7.0 / 16.0;
        if (idx == 14) return 13.0 / 16.0;
        return 5.0 / 16.0;
      }

      float linearDepth(vec2 uv) {
        float z = texture2D(tDepth, uv).x;
        float ndc = z * 2.0 - 1.0;
        return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
      }

      void main() {
        vec2 texel = 1.0 / uResolution;
        vec2 snappedUv = (floor(vUv * uResolution) + 0.5) * texel;
        vec3 col = texture2D(tDiffuse, snappedUv).rgb;

        // 1. Selective pixel bloom around bright bioluminescent blossoms, waterline & hologram
        vec3 glowAcc = vec3(0.0);
        vec2 offsets[8];
        offsets[0] = vec2( 1.0,  0.0);
        offsets[1] = vec2(-1.0,  0.0);
        offsets[2] = vec2( 0.0,  1.0);
        offsets[3] = vec2( 0.0, -1.0);
        offsets[4] = vec2( 2.0,  1.0);
        offsets[5] = vec2(-2.0, -1.0);
        offsets[6] = vec2( 1.0, -2.0);
        offsets[7] = vec2(-1.0,  2.0);

        for (int i = 0; i < 8; i++) {
          vec3 s = texture2D(tDiffuse, snappedUv + offsets[i] * texel).rgb;
          float lum = max(s.r, max(s.g, s.b));
          if (lum > 0.68) {
            glowAcc += s * (lum - 0.68);
          }
        }
        col += glowAcc * 0.22;

        // 2. Crisp 1-pixel depth silhouette darkening on 3D forms
        float dCenter = linearDepth(snappedUv);
        if (dCenter < uCameraFar * 0.92) {
          float dR = linearDepth(snappedUv + vec2(texel.x, 0.0));
          float dL = linearDepth(snappedUv - vec2(texel.x, 0.0));
          float dU = linearDepth(snappedUv + vec2(0.0, texel.y));
          float dD = linearDepth(snappedUv - vec2(0.0, texel.y));
          float edgeJump = max(max(dR - dCenter, dL - dCenter), max(dU - dCenter, dD - dCenter));
          if (edgeJump > 0.36) {
            col *= 0.66;
          }
        }

        // 3. Ordered 4x4 Bayer dithering + stepped pixel palette quantization
        vec2 pixelCoord = floor(vUv * uResolution);
        float dither = (bayer4x4(pixelCoord) - 0.5) * (uDitherStrength / uColorSteps);
        col = clamp(floor((col + dither) * uColorSteps + 0.5) / uColorSteps, 0.0, 1.0);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  postScene.add(quad);

  function setSize(nextWidth, nextHeight, nextPixelScale = currentScale) {
    currentScale = Math.max(1, nextPixelScale);
    const { pw: nw, ph: nh } = computeTargetSize(nextWidth, nextHeight, currentScale);
    renderTarget.setSize(nw, nh);
    material.uniforms.uResolution.value.set(nw, nh);
  }

  function render(scene, camera, ditherStrength = 0.55) {
    material.uniforms.uDitherStrength.value = ditherStrength;
    material.uniforms.uCameraNear.value = camera.near;
    material.uniforms.uCameraFar.value = camera.far;

    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
  }

  function dispose() {
    quad.geometry.dispose();
    material.dispose();
    depthTexture.dispose();
    renderTarget.dispose();
  }

  return {
    renderTarget,
    setSize,
    render,
    dispose,
  };
}
