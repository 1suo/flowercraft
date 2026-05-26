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

  const generateGenotype = (genes) => {
    return new Genotype(genes);
  };

  const genotypeFromHexString = (hex) => {
    return Genotype.fromHexString(hex);
  };

  const setActiveGenotype = (genotype) => {
    activeGenotype.value = genotype;
    console.log("ag=", activeGenotype.value);
  };

  const getActiveGenotype = () => {
    return activeGenotype.value;
  };

  const createFlower = (genotype) => {
    const flower = new Flower(genotype);
    return flower;
  };

  const getFlowers = () => {
    return flowers;
  };

  const addCustomChemical = (chemical) => {
    customChemicals.value.push(chemical);
  };

  const removeCustomChemical = (index) => {
    customChemicals.value.splice(index, 1);
  };

  const contract = client.open(
    DnaStore.fromAddress(Address.parse(contractAddress)),
  );

  const deployActiveDna = async (tonConnectUI) => {
    if (!tonConnectUI) {
      throw new Error("TonConnectUI is not provided.");
    }
    if (typeof tonConnectUI.sendTransaction !== "function") {
      throw new Error("Wallet connection is not ready.");
    }
    if (!activeGenotype.value) {
      throw new Error("No active genotype to deploy.");
    }

    const intKeySerializer = {
      serialize: (src, builder) => builder.storeInt(src, 257),
      parse: (src) => src.loadInt(257),
    };
    const boolValueSerializer = {
      serialize: (src, builder) => builder.storeBit(src),
      parse: (src) => src.loadBit(),
    };
    const dnaIdDict = Dictionary.empty(intKeySerializer, boolValueSerializer);

    const messageBody = beginCell()
      .storeUint(16439539, 32)
      .storeUint(0n, 66) // queryId
      .storeStringRefTail(activeGenotype.value.toHexString())
      .storeDict(dnaIdDict)
      .endCell();

    const transaction = {
      validUntil: Math.floor(Date.now() / 1000) + 360,
      messages: [
        {
          address: contractAddress,
          amount: toNano("0.05").toString(),
          payload: messageBody.toBoc().toString("base64"),
        },
      ],
    };

    const result = await tonConnectUI.sendTransaction(transaction);
    return result;
  };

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
