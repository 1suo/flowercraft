<template>
  <div class="mask mask-squircle w-[96vw] h-[96vw] relative">
    <div class="absolute z-40 top-0 left-0 w-full h-full flex flex-col">
      <img
        src="../assets/bg-test.jpg"
        alt="background"
        class="object-cover w-full h-full"
      />
    </div>
    <div
      ref="rendererContainer"
      class="absolute left-0 top-0 z-50 w-full h-full bg-transparent"
    ></div>
  </div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";

const rendererContainer = ref(null);

onMounted(() => {
  const renderer = new THREE.WebGLRenderer();
  renderer.alpha = true;
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientHeight
  );

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 1000);
  camera.position.z = 10;
  camera.position.y = 10;
  camera.position.x = 10;
  camera.lookAt(0, 0, 0);

  const geometry = new THREE.PlaneGeometry(4.5, 4.5, 32);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(-6.5, -4, -6.5);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffff00,
    side: THREE.DoubleSide,
  });
  const plane = new THREE.Mesh(geometry, material);
  scene.add(plane);

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++){
	const geometry2 = geometry.clone();
	const color = new THREE.Color(`rgb(${Math.random() * 255}, ${Math.random() * 255}, ${Math.random() * 255})`);
	const material2 = new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide});
	const plane2 = new THREE.Mesh(geometry2, material2);
	plane2.translateX(i * 4.8);
	plane2.translateZ(j * 4.8);
	scene.add(plane2);
    }
  }

  const animate = function () {
    requestAnimationFrame(animate);

    renderer.render(scene, camera);
  };

  animate();
});
</script>
