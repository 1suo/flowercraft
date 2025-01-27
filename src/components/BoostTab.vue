<template>
  <div class="flex flex-col w-full items-start ">
  <div class="w-full bg-base-100 rounded-[24px]">
    <h1 class="text-2xl font-bold my-4">TASKS</h1>
    <div class="w-full bg-purple-900 rounded-lg p-4">
      <div class="">TASK PROGRESS</div>
      <progress
        class="progress progress-error"
        :value="Dzo"
        max="10"
      ></progress>
    </div>
    <div class="">
      <button class="btn m-2 bg-fuchsia-900" @click="Dzo -= 1">
        Dzo
        <div class="badge">
          {{ Dzo }}
        </div>
      </button>
      <button class="btn m-2 bg-blue-900" @click="Dzo += 1">
        Bai
        <div class="badge bg-cyan-500 text-base-100 border-0">
          {{ Bai }}
        </div>
      </button>
    </div>
  </div>
  <div class="">
    <div class="">BOOST TAB</div>
    <div class="grid auto-cols-max grid-flow-col gap-5 text-center">
      <div
        class="bg-base-300 rounded-box text-neutral-content flex flex-col p-4"
      >
        <span class="countdown font-mono text-5xl">
          <span style="--value:${counter};"></span>
        </span>
        seconds
      </div>
    </div>
  </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from "vue";
const counter = ref(10);
const unread = ref(true);
onMounted(() => {
  const interval = setInterval(() => {
    counter.value--;
    if (counter.value === 0) {
      clearInterval(interval);
    }
  }, 1000);
});
</script>
