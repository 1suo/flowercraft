import { defineStore } from "pinia";
import { ref } from "vue";

export const useUiStore = defineStore("ui", () => {
  const selectedChemical = ref(null);
  const isModalOpen = ref(false);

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

  return {
    selectedChemical,
    isModalOpen,
    openChemicalModal,
    closeModal,
  };
});
