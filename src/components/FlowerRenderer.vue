<template>
  <div ref="rendererContainer"></div>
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
  renderer.setSize(400, 400);
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.x = 20;
  camera.position.y = 20;
  camera.position.z = 20;
  camera.lookAt(0, 0, 0);

const genotype = props.genotype;

  const animate = function () {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
  };

  function createGeometryForGene(gene) {
    let geometry, material, mesh;
    console.log("gene", gene);
    switch (gene.type) {
      case "trunk":
        geometry = new THREE.CylinderGeometry(
          gene.parameters.form.width,
          gene.parameters.form.width,
          gene.parameters.form.length,
          32
        );
        material = new THREE.MeshBasicMaterial({ color: 0x8b4513 }); // Placeholder color
        break;
      case "split":
        // For simplicity, use a SphereGeometry as a placeholder
        geometry = new THREE.SphereGeometry(1, 32, 16);
        material = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); // Placeholder color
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
        break;
      default:
        console.log("Unknown gene type:", gene.type);
        return null;
    }
    mesh = new THREE.Mesh(geometry, material);
    return mesh;
  }

  function processGene(gene, parentPosition, parentDirection) {
    let mesh = createGeometryForGene(gene);
    if (!mesh) return;

    // Position and orient the mesh based on parentPosition and parentDirection
    mesh.position.copy(parentPosition);
    // This is a simplified positioning logic. You may need to adjust orientation based on parentDirection
    scene.add(mesh);

    const offsetZ = gene.parameters.form ? gene.parameters.form.length : 0;
    // Calculate new position and direction for child genes or branches
    let newPosition = new THREE.Vector3()
      .copy(parentPosition)
      .add(new THREE.Vector3(0, offsetZ, 0));
    let newDirection = new THREE.Vector3().copy(parentDirection);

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
