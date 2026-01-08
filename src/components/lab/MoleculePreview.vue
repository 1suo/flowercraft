<template>
  <div class="molecule-preview w-full h-full relative overflow-hidden bg-black/40 rounded-xl">
    <Chemical3DPreview 
      :chemical="chemical"
      :show-labels="2"
      :enable-physics="false"
      class="w-full h-full"
    />
  </div>
</template>

<script setup>
import { defineProps } from "vue";
import Chemical3DPreview from "./Chemical3DPreview.vue";

const props = defineProps({
  chemical: { type: Object, required: true }
});
</script>

<style scoped>
.molecule-preview {
  position: relative;
}
</style>
