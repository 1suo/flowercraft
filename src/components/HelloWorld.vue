<script setup>
import { ref } from 'vue'

defineProps({
  msg: String,
})

const count = ref(0)
</script>

<template>
  <div class="card w-96 items-center">
    <h1>{{ msg }}</h1>

    <div class="card-body">
      <button class="btn" @click="count++">plaki {{ count }}</button>
    </div>

    <p>
    Pognali nahui
    </p>
  </div>
</template>
