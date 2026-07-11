import { defineStore } from "pinia";
import { ref } from "vue";

export const useUiStore = defineStore("ui", () => {
  const selectedChemical = ref(null);
  const isModalOpen = ref(false);
  const toasts = ref([]);
  const simulationStatus = ref({
    backend: "Init",
    stopped: true,
    tickCount: 0,
    alpha: "0.000",
  });
  const simulationRestartToken = ref(0);
  let toastId = 0;

  const openChemicalModal = (chemical) => {
    selectedChemical.value = chemical;
    isModalOpen.value = true;
  };

  const closeModal = () => {
    isModalOpen.value = false;
    setTimeout(() => {
      selectedChemical.value = null;
    }, 300);
  };

  const dismissToast = (id) => {
    toasts.value = toasts.value.filter((toast) => toast.id !== id);
  };

  const addToast = ({ type = "info", title = "", message = "", duration = null } = {}) => {
    const id = ++toastId;
    toasts.value.push({ id, type, title, message });
    const visibleFor = duration === null ? (type === 'error' ? 9000 : 4200) : duration;
    if (visibleFor > 0) {
      window.setTimeout(() => dismissToast(id), visibleFor);
    }
    return id;
  };

  const updateSimulationStatus = (status = {}) => {
    simulationStatus.value = {
      ...simulationStatus.value,
      ...status,
    };
  };

  const requestSimulationRestart = () => {
    simulationRestartToken.value += 1;
  };

  return {
    selectedChemical,
    isModalOpen,
    toasts,
    simulationStatus,
    simulationRestartToken,
    openChemicalModal,
    closeModal,
    addToast,
    dismissToast,
    updateSimulationStatus,
    requestSimulationRestart,
  };
});
