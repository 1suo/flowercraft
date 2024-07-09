<template>
  <div class="w-min h-min" ref="rendererContainer"></div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import * as THREE from 'three';

const props = defineProps({
  genotype: Array
});

const rendererContainer = ref(null);

onMounted(() => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

  const renderer = new THREE.WebGLRenderer();
  renderer.setSize(100, 100);
  rendererContainer.value.appendChild(renderer.domElement);

  // Create flower geometry based on genotype
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array(props.genotype);
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));

  const material = new THREE.PointsMaterial({ color: 0x00ff00 });
  const flower = new THREE.Points(geometry, material);
  scene.add(flower);

  camera.position.z = 5;

  const animate = function () {
    requestAnimationFrame(animate);
    flower.rotation.x += 0.01;
    flower.rotation.y += 0.01;
    renderer.render(scene, camera);
  };

  animate();
});
</script>
