import { defineStore } from 'pinia';
import { ref } from 'vue';
import { DEFAULT_LOCATION_ID, getLocationDef, normalizeLocationId } from '../world/locations.js';

const TIME_OF_DAY_KEY = 'edenica:timeOfDay:v1';
const SOUND_KEY = 'edenica:sound:v1';
const LOCATION_KEY = 'edenica:location:v1';
const VALID_TIMES_OF_DAY = ['dawn', 'noon', 'sunset', 'night'];

function readStored(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw !== null && raw !== '' ? raw : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(value));
    }
  } catch {
    // ignore storage quota / private mode failures
  }
}

export const useUiStore = defineStore('ui', () => {
  // Three Customer Journey Map (CJM) screens (+ diegetic in-garden Shrine Chemistry):
  // 'garden'  -> Isometric Modular Hanging Gardens (Care, Shrine Chemistry, Build & Layouts)
  // 'lab'     -> Phyto-Lab (Single-Specimen 3D Ontogenesis, GeneVM & Artificial Selection Breeding)
  // 'lineage' -> Lineage & Chain (Specimens, Phylogenetic Tree, EDENICA1 Seeds, Milestones & TON)
  const activeScreen = ref('garden');

  // Default to 'solar_lithic' (04 // SOLAR LITHIC — Warm Alabaster & Turquoise),
  // with 'obsidian_luxe', 'eco_organic', and 'golden_citadel' Sanctuary Locations.
  const initialLocation = normalizeLocationId(readStored(LOCATION_KEY, DEFAULT_LOCATION_ID));
  const locationId = ref(initialLocation);
  const theme = ref(getLocationDef(initialLocation).theme);
  const initialTime = readStored(TIME_OF_DAY_KEY, 'noon');
  const timeOfDay = ref(VALID_TIMES_OF_DAY.includes(initialTime) ? initialTime : 'noon');
  const soundEnabled = ref(readStoredBool(SOUND_KEY, true));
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

  function setLocation(id) {
    const next = normalizeLocationId(id);
    locationId.value = next;
    theme.value = getLocationDef(next).theme;
    writeStored(LOCATION_KEY, next);
    return next;
  }

  function toggleTheme() {
    setLocation(theme.value === 'light' ? 'obsidian_luxe' : 'solar_lithic');
  }

  function setTimeOfDay(val) {
    const next = VALID_TIMES_OF_DAY.includes(val) ? val : 'noon';
    timeOfDay.value = next;
    writeStored(TIME_OF_DAY_KEY, next);
  }

  function cycleTimeOfDay() {
    const idx = VALID_TIMES_OF_DAY.indexOf(timeOfDay.value);
    const next = VALID_TIMES_OF_DAY[(idx + 1) % VALID_TIMES_OF_DAY.length];
    setTimeOfDay(next);
  }

  function toggleSound() {
    soundEnabled.value = !soundEnabled.value;
    writeStored(SOUND_KEY, soundEnabled.value);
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
    locationId,
    theme,
    timeOfDay,
    soundEnabled,
    menuOpen,
    stoneMenuOpen,
    toasts,
    closeMenus,
    toggleMenu,
    toggleStoneMenu,
    setScreen,
    setLocation,
    toggleTheme,
    setTimeOfDay,
    cycleTimeOfDay,
    toggleSound,
    addToast,
    dismissToast,
  };
});
