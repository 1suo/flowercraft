<template>
  <div ref="rendererContainer" class="w-full h-full"></div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";

const props = defineProps({
  flower: Object,
  bg: String,
  transparent: Boolean,
});

const rendererContainer = ref(null);

onMounted(() => {
  const renderer = new THREE.WebGLRenderer( { alpha: true } );
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientHeight
  );

  const scene = new THREE.Scene();
  scene.background = props.bg
    ? new THREE.Color(props.bg)
    : new THREE.Color(0x999900);
  if (props.transparent) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
  }
  const camera = new THREE.PerspectiveCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.x = 0;
  camera.position.y = 10;
  camera.position.z = 0;
  camera.lookAt(0, 0, 0);

  const animate = function () {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
  };

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(ambientLight);

  const testGeometry = new THREE.BoxGeometry(1, 1, 1);
  const testMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
  const testCube = new THREE.Mesh(testGeometry, testMaterial);
  scene.add(testCube);

  const flowerGeometry = new THREE.BufferGeometry();
  const flowerMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  const flowerMesh = new THREE.Mesh(flowerGeometry, flowerMaterial);
  scene.add(flowerMesh);

  animate();
});
</script>

<style scoped></style>
