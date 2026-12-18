import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useUiStore = defineStore('ui', () => {
  const hudTab = ref('inspect'); // 'inspect' | 'breed' | 'aqueduct' | 'archive'
  const pixelScale = ref(2); // 1 = crisp hi-dpi, 2 = @dmitri_builds pixel shader, 3 = chunky retro pixel
  const ditherStrength = ref(0.55);
  const hologramEnabled = ref(true);
  const mobileHudExpanded = ref(false);

  const toasts = ref([]);
  let nextToastId = 1;

  function addToast({ type = 'info', title = '', message = '', duration = 3600 } = {}) {
    const id = nextToastId++;
    toasts.value.unshift({ id, type, title, message });
    if (toasts.value.length > 3) toasts.value.length = 3;
    if (duration > 0) {
      setTimeout(() => {
        dismissToast(id);
      }, duration);
    }
  }

  function dismissToast(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  function cyclePixelScale() {
    pixelScale.value = pixelScale.value === 2 ? 3 : pixelScale.value === 3 ? 1 : 2;
  }

  return {
    hudTab,
    pixelScale,
    ditherStrength,
    hologramEnabled,
    mobileHudExpanded,
    toasts,
    addToast,
    dismissToast,
    cyclePixelScale,
  };
});
