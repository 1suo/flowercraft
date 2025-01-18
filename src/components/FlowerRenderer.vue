<template>
  <div
    @click="console.log('clicked')"
    ref="rendererContainer"
    class="w-full h-full"
  ></div>
  <!-- <span>{{genotype}}</span> -->
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";

const props = defineProps({
  genotype: Object,
  bg: String,
});

const rendererContainer = ref(null);

onMounted(() => {
  const renderer = new THREE.WebGLRenderer();
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientHeight
  );

  const scene = new THREE.Scene();
  scene.background = props.bg
    ? new THREE.Color(props.bg)
    : new THREE.Color(0x999900);
  const camera = new THREE.PerspectiveCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.x = 0;
  camera.position.y = 30;
  camera.position.z = 0;
  camera.lookAt(0, 0, 0);

  const genotype = props.genotype;

  const animate = function () {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
  };

  let points = [];

  function createGeometryForGene(gene) {
    let geometry, material, mesh;
    switch (gene.type) {
      case "petals":
        geometry = new THREE.BoxGeometry(
          gene.parameters.form.maxWidth,
          gene.parameters.form.maxHeight,
          0.1
        );
        material = new THREE.MeshBasicMaterial({ color: 0xff1493 }); // Placeholder color
        break;
      case "pistil":
        geometry = new THREE.CylinderGeometry(
          0.5 * gene.parameters.form.width,
          gene.parameters.form.width,
          gene.parameters.form.length,
          32
        );
        material = new THREE.MeshBasicMaterial({ color: 0xffff00 }); // Placeholder color
        break;
      case "stamen":
        geometry = new THREE.CylinderGeometry(
          0.5 * gene.parameters.form.width,
          gene.parameters.form.width,
          gene.parameters.form.length,
          32
        );
        material = new THREE.MeshBasicMaterial({ color: 0xffff00 }); // Placeholder color
        break;
      default:
        return null;
    }
    mesh = new THREE.Mesh(geometry, material);
    return mesh;
  }

  function processGene(gene, parentPosition, parentDirection) {
    let mesh = createGeometryForGene(gene);
    if (!mesh) return;
    scene.add(mesh);
  }

  function processGenotype(genotype) {
    genotype.genes.forEach((gene) => {
      let result = processGene(gene, currentPos, currentDir);
    });
  }

  function generateFlower(genotype) {
    processGenotype(genotype.rootBranch);
    let line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: 0x0000ff })
    );
    scene.add(line);
  }
  generateFlower(genotype);

  animate();
});
</script>

<style scoped>
div {
  width: 100%;
  height: 100%;
}
</style>
