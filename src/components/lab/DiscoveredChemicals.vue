<template>
  <div class="discovered-chemicals bg-gray-900 rounded-lg p-3">
    <h3 class="text-sm text-gray-400 mb-2">Discovered chemicals</h3>
    <div class="flex space-x-2">
      <div class="chemical-badge bg-blue-500">Ag2#(FcJy)El</div>
      <div class="chemical-badge bg-teal-500">DnDm[Sn2Ud4]4Ln</div>
      <div class="chemical-badge bg-gray-700">...</div>
    </div>
  </div>
</template>

<script>
export default {
  name: 'DiscoveredChemicals',
};
</script>

<style scoped>
.chemical-badge {
  @apply text-white rounded-md px-3 py-1 text-xs font-mono;
}
</style>
