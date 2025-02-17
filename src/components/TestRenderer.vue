<template>
  <div ref="rendererContainer"
       @click="applyGraphRule"
    class="w-full h-full"></div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import * as THREE from "three";
import ForceGraph3D from "3d-force-graph";
import { Hypergraph } from "../flower/hypergraph.js";

const rendererContainer = ref(null);
const hypergraph = ref(new Hypergraph());
const graph = ref(null);

const updateGraph = () => {
  const { nodes, links } = hypergraph.value.toGraphData();
  return { nodes, links };
};

const applyGraphRule = () => {
  hypergraph.value.applyRule(0);
  hypergraph.value.addHyperedge([
    Math.floor(Math.random() * 30) + 1, // Random integer between 1 and 100
    Math.floor(Math.random() * 30) + 1,
    Math.floor(Math.random() * 30) + 1,
  ]);
  graph.value = new ForceGraph3D()(rendererContainer.value)
    .graphData(updateGraph())
    .width(rendererContainer.value.clientWidth)
    .height(rendererContainer.value.clientHeight)
    .nodeAutoColorBy("id")
    .linkWidth(2)
    .linkOpacity(0.5)
    .linkColor(() => "rgba(255,255,255,0.5)")
    .bgColor("transparent")
    .onNodeClick((node) => {
      applyGraphRule();
    })
    .onBackgroundClick(() => {
      applyGraphRule();
    });
  graph.value.refresh();
};

onMounted(() => {
  graph.value = new ForceGraph3D()(rendererContainer.value)
    .graphData(updateGraph())
    .width(rendererContainer.value.clientWidth)
    .height(rendererContainer.value.clientHeight)
    .nodeAutoColorBy("id")
    .linkWidth(2)
    .linkOpacity(0.5)
    .linkColor(() => "rgba(255,255,255,0.5)")
    .bgColor("transparent")
    .onNodeClick((node) => {
      applyGraphRule();
    })
    .onBackgroundClick(() => {
      applyGraphRule();
    });
});
</script>

<style scoped></style>
