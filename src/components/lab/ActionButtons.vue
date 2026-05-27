<template>
  <div class="action-buttons grid-cols-4">
    <template v-if="hasDraft">
      <Button variant="primary" size="sm" @click="$emit('keep')">
        <template #icon><Check :size="14" /></template>
        Keep
      </Button>
      <Button
        variant="glass"
        size="sm"
        @pointerdown="$emit('compare-start')"
        @pointerup="$emit('compare-end')"
        @pointerleave="$emit('compare-end')"
        @pointercancel="$emit('compare-end')"
      >
        <template #icon><Eye :size="14" /></template>
        Compare
      </Button>
      <Button variant="accent" size="sm" @click="$emit('mutate')">
        <template #icon><Sparkles :size="14" /></template>
        Again
      </Button>
      <Button variant="outline" size="sm" @click="$emit('discard')">
        <template #icon><X :size="14" /></template>
        Discard
      </Button>
    </template>
    <template v-else>
      <Button variant="accent" size="sm" @click="$emit('mutate')">
        <template #icon><Sparkles :size="14" /></template>
        Mutate
      </Button>
      <Button variant="secondary" size="sm" :loading="minting" @click="$emit('mint')">
        <template #icon><Wallet :size="14" /></template>
        Mint
      </Button>
      <Button variant="outline" size="sm" @click="$emit('view-genotype')">
        <template #icon><Dna :size="14" /></template>
        DNA
      </Button>
      <Button variant="danger" size="sm" @click="$emit('random')">
        <template #icon><Shuffle :size="14" /></template>
        Random
      </Button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Check, Dna, Eye, Shuffle, Sparkles, Wallet, X } from 'lucide-vue-next';
import Button from '../ui/Button.vue';

withDefaults(defineProps<{
  hasDraft?: boolean
  minting?: boolean
}>(), {
  hasDraft: false,
  minting: false
});

defineEmits(['mutate', 'keep', 'discard', 'compare-start', 'compare-end', 'mint', 'random', 'view-genotype']);
</script>

<style scoped>
.action-buttons {
  @apply grid gap-2;
}
</style>
