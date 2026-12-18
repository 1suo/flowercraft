import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useUiStore = defineStore('ui', () => {
  // Four Customer Journey Map (CJM) screens:
  // 'garden'  -> Isometric Modular Hanging Gardens (Build Architecture, Rivers & Natural Ecology)
  // 'lab'     -> Phyto-Lab (Single-Specimen 3D Ontogenesis, GeneVM & Artificial Selection Breeding)
  // 'alchemy' -> Molecular Spring Alchemy (Procedural Graphs, Reactions & Aqueduct Infusions)
  // 'lineage' -> Lineage & Chain (Phylogenetic Tree, EDENICA1 Share Codes & TON DNA Store v5)
  const activeScreen = ref('garden');

  // Default to 'light' (04 // SOLAR LITHIC — Warm Alabaster & Lapis), optional 'dark' (02 // Obsidian & Gold)
  const theme = ref('light');
  const menuOpen = ref(false);

  const toasts = ref([]);
  let nextToastId = 1;

  function setScreen(screen) {
    activeScreen.value = screen;
    menuOpen.value = false;
  }

  function toggleTheme() {
    theme.value = theme.value === 'light' ? 'dark' : 'light';
  }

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

  return {
    activeScreen,
    theme,
    menuOpen,
    toasts,
    setScreen,
    toggleTheme,
    addToast,
    dismissToast,
  };
});
