<template>
  <div
    ref="rendererContainer"
    class="w-full h-full"
  ></div>
  <div
      class="btn"
      @click="apply0"
    >expVertex</div>
  <div
      class="btn"
      @click="apply1"
    >expEdge</div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";
import ForceGraph3D from "3d-force-graph";
import { Hypergraph } from "../flower/hypergraph.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "https://esm.sh/three/examples/jsm/renderers/CSS2DRenderer.js";

console.log("CSS2DRenderer", CSS2DRenderer);

const rendererContainer = ref(null);
const hypergraph = ref(new Hypergraph());
const Graph = ref(null);

const updateGraph = () => {
  const { nodes, links } = hypergraph.value.toGraphData();
  console.log("graphData", {nodes, links});
  return { nodes, links };
};

function apply0 () {
  hypergraph.value.applyRule(0);
  const data = updateGraph();
  Graph.value.graphData(data);
}

function apply1 () {
  hypergraph.value.applyRule(1);
  const data = updateGraph();
  Graph.value.graphData(data);
}

onMounted(() => {
  Graph.value = new ForceGraph3D(rendererContainer.value, {
    extraRenderers: [new CSS2DRenderer()],
  })
    .graphData(updateGraph())
    .width(rendererContainer.value.clientWidth)
    .height(rendererContainer.value.clientHeight)
    .nodeThreeObject((node) => {
      const nodeEl = document.createElement("div");
      nodeEl.textContent = node.id;
      nodeEl.className = "text-xs text-red-400";
      //return new CSS2DObject(nodeEl);
      return new THREE.Mesh();
    })
    .linkWidth(0)
    .backgroundColor("#000000")
});
</script>

<style scoped>
</style>
