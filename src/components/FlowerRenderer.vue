<template>
  <div @click="console.log('clicked')" ref="rendererContainer" class="w-full"></div>
  <!-- Format population JSON to readable -->
  <pre class="text-xs">{{ JSON.stringify(population, null, 2) }}</pre>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";

const props = defineProps({
  genotype: Object,
});

const rendererContainer = ref(null);

onMounted(() => {
  const renderer = new THREE.WebGLRenderer();
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientWidth
  );
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.x = 30;
  camera.position.y = 30;
  camera.position.z = 30;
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
      case "trunk":
        geometry = new THREE.CylinderGeometry(
          gene.parameters.form.width,
          gene.parameters.form.width,
          gene.parameters.form.length,
          32
        );
        material = new THREE.MeshBasicMaterial({ color: 0x458b13 }); // Placeholder color
        break;
      case "split":
        // for each entry in gene.parameters.number, process a branch from gene.parameters.childBranches, according to gene.parameters.pattern. Use gene.parameters.angle as the angle between branches
        break;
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
      case "fruit":
        geometry = new THREE.SphereGeometry(gene.parameters.form.width, 4, 6);
        material = new THREE.MeshBasicMaterial({ color: 0xffa500 }); // Placeholder color
        geometry.translate(0, 0, gene.parameters.form.length / 2);
        break;
      default:
        return null;
    }
    mesh = new THREE.Mesh(geometry, material);
    return mesh;
  }

  function processGene(gene, parentPosition, parentDirection) {
    if (gene.type === "split") {
      for (let i in gene.parameters.pattern) {
        let branch = gene.parameters.childBranches[i];
        let angle = gene.parameters.angle * i;
        let direction = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
        let result;
        if (branch) {
          result = processGenotype(branch, parentPosition, direction);
        }
      }
      return;
    }

    let mesh = createGeometryForGene(gene);
    if (!mesh) return;
    if (mesh.geometry.position) {
      mesh.geometry.position.y += gene.parameters.form.length  ;
    }

    // Calculate new position and direction for child genes or branches
    const length = gene.parameters.form ? gene.parameters.form.length : 0;
    let newPosition = new THREE.Vector3()
      .copy(parentPosition)
      .add(parentDirection.clone().normalize().multiplyScalar(length));
    let newDirection = parentDirection
      .clone()
      .normalize()
      .multiplyScalar(length);

    // Position and orient the mesh based on parentPosition and parentDirection
    mesh.position.copy(parentPosition);
    mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    // This is a simplified positioning logic. You may need to adjust orientation based on parentDirection
    scene.add(mesh);

    // If the gene has child branches, process them
    if (gene.childBranches) {
      Object.values(gene.childBranches).forEach((branch) => {
        branch.genes.forEach((childGene) =>
          processGene(childGene, newPosition, newDirection)
        );
      });
    }
    return { newPosition, newDirection };
  }

  function processGenotype(
    genotype,
    parentPosition = new THREE.Vector3(),
    parentDirection = new THREE.Vector3(0, 1, 0)
  ) {
    let currentPos = parentPosition;
    let currentDir = parentDirection;
    genotype.genes.forEach((gene) => {
      let result = processGene(gene, currentPos, currentDir);
      if (result) {
        currentPos = result.newPosition;
        currentDir = result.newDirection;
      }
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
