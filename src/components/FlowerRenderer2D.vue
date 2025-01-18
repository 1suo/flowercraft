<template>
  <div
    @click="console.log('clicked')"
    ref="rendererContainer"
    class="w-full h-full"
  ></div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import { watch, defineProps } from "vue";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const props = defineProps({
  genotype: Object,
  bg: String,
});

const rendererContainer = ref(null);

const draw = () => {
  const renderer = new THREE.WebGLRenderer();
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientWidth
  );

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffaaaa);
  const camera = new THREE.OrthographicCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.x = 0;
  camera.position.y = 10;
  camera.position.z = 0;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 10, 0);

  const genotype = props.genotype;

  const animate = function () {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  };

  function createGeometryForGene(gene) {
    let geometry, material, mesh, localEndPoint;
    switch (gene.type) {
      case "trunk":
        geometry = new THREE.CylinderGeometry(
          gene.parameters.form.width,
          gene.parameters.form.width,
          gene.parameters.form.length,
          4
        );
        localEndPoint = new THREE.Vector3(
          0,
          gene.parameters.form.length / 2,
          0
        );
        geometry.translate(0, gene.parameters.form.length / 2, 0);
        material = new THREE.MeshBasicMaterial({ color: 0xff1493 }); // Placeholder color
        break;
      case "split":
        break;
      case "petals":
        const petals = [];
        for (let i = 0; i < gene.parameters.number; i++) {
          const petal = new THREE.BoxGeometry(
            gene.parameters.form.maxWidth,
            gene.parameters.form.maxHeight,
            gene.parameters.form.maxHeight
          );
          petal.translate(0, 0, gene.parameters.form.maxLength / 2);
          petal.rotateX(Math.PI / 4);
          petal.rotateY(((Math.Pi * 2) / gene.parameters.number) * i);
          petals.push(petal);
        }
        localEndPoint = new THREE.Vector3(0, 1, 0);
        material = new THREE.MeshBasicMaterial({ color: 0x0000ff }); // Placeholder color
        geometry = BufferGeometryUtils.mergeGeometries(petals);
        break;
      case "pistil":
        const pistils = [];
        for (let i = 0; i < gene.parameters.number; i++) {
          const pistil = new THREE.CylinderGeometry(
            0.5 * gene.parameters.form.width,
            gene.parameters.form.width,
            gene.parameters.form.length,
            32
          );
          pistil.translate(0, 0, gene.parameters.form.length / 2);
          pistil.rotateX(Math.PI / 8);
          pistil.rotateY(((Math.PI * 2) / gene.parameters.number) * i);
          pistils.push(pistil);
        }
        geometry = BufferGeometryUtils.mergeGeometries(pistils);
        material = new THREE.MeshBasicMaterial({ color: 0xffff00 }); // Placeholder color
        break;
      case "stamen":
        const stamens = [];
        for (let i = 0; i < gene.parameters.number; i++) {
          const stamen = new THREE.CylinderGeometry(
            gene.parameters.form.width,
            gene.parameters.form.width,
            gene.parameters.form.length,
            4
          );
          stamen.translate(0, gene.parameters.form.length / 2, 0);
          stamen.rotateX(Math.PI / 8);
          stamen.rotateY(((Math.PI * 2) / gene.parameters.number) * i);
          stamens.push(stamen);
        }
        geometry = BufferGeometryUtils.mergeGeometries(stamens);
        material = new THREE.MeshBasicMaterial({ color: 0x000000 }); // Placeholder color
        break;
      case "fruit":
        const fruits = [];
        for (let i = 0; i < gene.parameters.number; i++) {
          const fruit = new THREE.SphereGeometry(
            gene.parameters.form.width,
            4,
            6
          );
          fruit.translate(
            0,
            gene.parameters.form.width,
            gene.parameters.form.width / 2
          );
          fruit.rotateX(Math.PI / 8);
          fruit.rotateY(((Math.PI * 2) / gene.parameters.number) * i);
          fruits.push(fruit);
        }
        geometry = BufferGeometryUtils.mergeGeometries(fruits);
        material = new THREE.MeshBasicMaterial({ color: 0xffa500 }); // Placeholder color
        break;
      default:
        return null;
    }
    material.color = new THREE.Color(
      gene.parameters.color.r,
      gene.parameters.color.g,
      gene.parameters.color.b
    );
    material.side = THREE.DoubleSide;
    mesh = new THREE.Mesh(geometry, material);
    return mesh;
  }

  function processGene(gene, parentPosition, parentDirection) {
    if (gene.type === "split") {
      const numBranches = Object.keys( gene.parameters.childBranches ).length;
      const angleX = gene.parameters.angle;
      const angleY = 360 / numBranches;
      for (let i in gene.parameters.pattern) {
        let branch = gene.parameters.childBranches[i];
        let decline =
          (angleX *
            (Math.random() - 0.5) *
            gene.parameters.angleVariance *
            Math.PI) /
          180;
        let rotate =
          (angleY *
            i *
            (Math.random() - 0.5) *
            gene.parameters.angleVariance *
            Math.PI) /
          180;
        let direction = new THREE.Vector3(0, 1, 0)
          .applyAxisAngle(new THREE.Vector3(1, 0, 0), decline)
          .applyAxisAngle(new THREE.Vector3(0, 1, 0), rotate)
          .applyAxisAngle(
            new THREE.Vector3(0, 1, 0).cross(parentDirection),
            parentDirection.angleTo(new THREE.Vector3(0, 1, 0))
          );
        let position = new THREE.Vector3().copy(parentPosition);
        if (branch) {
          branch.genes.forEach((childGene) => {
            const result = processGene(childGene, position, direction);
            if (result) {
              position = result.newPosition;
              direction = result.newDirection;
            }
          });
        }
      }
      return;
    }

    let mesh = createGeometryForGene(gene);
    if (!mesh) return;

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
    mesh.rotation.setFromVector3(newDirection.clone().normalize(), "YXZ");
    mesh.position.copy(newPosition);
    scene.add(mesh);

    return { newPosition, newDirection };
  }

  function processGenotype(
    genotype,
    parentPosition,
    parentDirection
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
    processGenotype(
      genotype.rootBranch,
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0)
    );
  }
  generateFlower(genotype);

  animate();
};

watch(
  () => props.genotype,
  (newVal) => {
    rendererContainer.value.innerHTML = "";
    draw();
  }
);

onMounted(() => {
  draw();
});
</script>

<style scoped>
div {
  width: 100%;
  height: 100%;
}
</style>
