import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useUiStore = defineStore('ui', () => {
  // Three Customer Journey Map (CJM) screens (+ diegetic in-garden Shrine Chemistry):
  // 'garden'  -> Isometric Modular Hanging Gardens (Care, Shrine Chemistry, Build & Layouts)
  // 'lab'     -> Phyto-Lab (Single-Specimen 3D Ontogenesis, GeneVM & Artificial Selection Breeding)
  // 'lineage' -> Lineage & Chain (Specimens, Phylogenetic Tree, EDENICA1 Seeds, Milestones & TON)
  const activeScreen = ref('garden');

  // Default to 'light' (04 // SOLAR LITHIC — Warm Alabaster & Lapis), optional 'dark' (02 // Obsidian & Gold)
  const theme = ref('light');
  const menuOpen = ref(false);
  const stoneMenuOpen = ref(false);

  const toasts = ref([]);
  let nextToastId = 1;

  function closeMenus() {
    menuOpen.value = false;
    stoneMenuOpen.value = false;
  }

  function toggleMenu() {
    const next = !menuOpen.value;
    stoneMenuOpen.value = false;
    menuOpen.value = next;
  }

  function toggleStoneMenu() {
    const next = !stoneMenuOpen.value;
    menuOpen.value = false;
    stoneMenuOpen.value = next;
  }

  function setScreen(screen) {
    activeScreen.value = ['garden', 'lab', 'lineage'].includes(screen) ? screen : 'garden';
    closeMenus();
  }

  function toggleTheme() {
    theme.value = theme.value === 'light' ? 'dark' : 'light';
  }

  function addToast({ type = 'info', title = '', message = '', duration = 3600, priority = 'normal' } = {}) {
    const id = nextToastId++;
    const item = { id, type, title, message, priority };
    if (priority === 'milestone') {
      toasts.value.unshift(item);
    } else {
      // Keep milestone celebrations on top so simultaneous action toasts never hide them
      const firstNormalIdx = toasts.value.findIndex((t) => t.priority !== 'milestone');
      if (firstNormalIdx < 0) toasts.value.push(item);
      else toasts.value.splice(firstNormalIdx, 0, item);
    }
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
    stoneMenuOpen,
    toasts,
    closeMenus,
    toggleMenu,
    toggleStoneMenu,
    setScreen,
    toggleTheme,
    addToast,
    dismissToast,
  };
});
