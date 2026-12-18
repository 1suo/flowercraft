import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useUiStore = defineStore('ui', () => {
  // Four clear, dedicated screens:
  // 'gardens'   -> 3D Hanging Gardens Terraces & Selected Basin Actions
  // 'nursery'   -> Royal Nursery (Human Selection, Crossbreeding & Offspring Picker)
  // 'aqueduct'  -> Aqueduct Alchemy (Summit Water Chemistry & Molecular Structures)
  // 'herbarium' -> Royal Herbarium (Saved Lineages, Seed Sharing & TON Inscription)
  const activeScreen = ref('gardens');
  const pixelScale = ref(2); // 1 = High Detail, 2 = Crisp Pixel Art, 3 = Classic Mosaic
  const ditherStrength = ref(0.45);

  const toasts = ref([]);
  let nextToastId = 1;

  function setScreen(screen) {
    activeScreen.value = screen;
  }

  function addToast({ type = 'info', title = '', message = '', duration = 3800 } = {}) {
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
    activeScreen,
    pixelScale,
    ditherStrength,
    toasts,
    setScreen,
    addToast,
    dismissToast,
    cyclePixelScale,
  };
});
