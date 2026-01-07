import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { Flower } from "../flower/flower";
import { Genotype, Gene } from "../flower/genotype";
import {
  Address,
  Cell,
  toNano,
  beginCell,
  Dictionary,
  TonClient,
} from "@ton/ton";
import { DnaStore } from "./DnaStore_DnaStore.ts";

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);
  const activeGenotype = ref(null);
  const customChemicals = ref([]);

  const contractAddress = "kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0";
  const client = new TonClient({
    endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
  });

  const addCustomChemical = (chemical) => {
    customChemicals.value.push(chemical);
  };

  const removeCustomChemical = (index) => {
    customChemicals.value.splice(index, 1);
  };

  const contract = client.open(
    DnaStore.fromAddress(Address.parse(contractAddress)),
  );
  // ... rest of methods ...

  return {
    flowers,
    activeGenotype: computed(() => activeGenotype.value),
    customChemicals,
    addCustomChemical,
    removeCustomChemical,
    createFlower,
    generateGenotype,
    genotypeFromHexString,
    setActiveGenotype,
    getActiveGenotype,
    getFlowers,
    deployActiveDna,
    contract,
  };
});
