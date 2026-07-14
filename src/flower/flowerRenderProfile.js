import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const FLOWER_RENDER_PROFILE = Object.freeze({
  ambientColor: 0xcccccc,
  ambientIntensity: 0.55,
  pointColor: 0xffffff,
  pointIntensity: 0.8,
  bloomStrength: 0.12,
  bloomRadius: 0.35,
  bloomThreshold: 0.55,
});

export function addFlowerStudioLights(scene, camera) {
  scene.add(new THREE.AmbientLight(FLOWER_RENDER_PROFILE.ambientColor, FLOWER_RENDER_PROFILE.ambientIntensity));
  camera.add(new THREE.PointLight(FLOWER_RENDER_PROFILE.pointColor, FLOWER_RENDER_PROFILE.pointIntensity, 0, 0));
  scene.add(camera);
}

export function normalizeFlowerRenderSize(width, height) {
  return {
    width: Math.max(1, Math.floor(Number(width) || 0)),
    height: Math.max(1, Math.floor(Number(height) || 0)),
  };
}

export function createFlowerComposer(renderer, scene, camera, width, height, pixelRatio) {
  const size = normalizeFlowerRenderSize(width, height);
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio?.(pixelRatio);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(size.width, size.height), FLOWER_RENDER_PROFILE.bloomStrength, FLOWER_RENDER_PROFILE.bloomRadius, FLOWER_RENDER_PROFILE.bloomThreshold);
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  return { composer, renderPass, bloomPass, outputPass };
}
