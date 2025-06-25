<template>
  <div class="btn btn-primary m-2">
    Upgrade to Premium
    <div class="badge badge-lg p-2 align-center">
      <svg
        class="lbK6aMGA"
        width="21"
        height="21"
        viewBox="0 0 14 15"
        fill="none"
      >
        <defs>
          <linearGradient
            id="svg-m6eqqu5vkwdgu3w03r"
            x1="3"
            y1="63.5001"
            x2="84.1475"
            y2="-1.32262"
            gradientUnits="userSpaceOnUse"
          >
            <stop stop-color="gold"></stop>
            <stop offset="0.439058" stop-color="goldenrod"></stop>
            <stop offset="1" stop-color="#E46ACE"></stop>
          </linearGradient>
        </defs>
        <path
          fill-rule="evenodd"
          clip-rule="evenodd"
          d="M6.63869 12.1902L3.50621 14.1092C3.18049 14.3087 2.75468 14.2064 2.55515 13.8807C2.45769 13.7216 2.42864 13.5299 2.47457 13.3491L2.95948 11.4405C3.13452 10.7515 3.60599 10.1756 4.24682 9.86791L7.6642 8.22716C7.82352 8.15067 7.89067 7.95951 7.81418 7.80019C7.75223 7.67116 7.61214 7.59896 7.47111 7.62338L3.66713 8.28194C2.89387 8.41581 2.1009 8.20228 1.49941 7.69823L0.297703 6.69116C0.00493565 6.44581 -0.0335059 6.00958 0.211842 5.71682C0.33117 5.57442 0.502766 5.48602 0.687982 5.47153L4.35956 5.18419C4.61895 5.16389 4.845 4.99974 4.94458 4.75937L6.36101 1.3402C6.5072 0.987302 6.91179 0.819734 7.26469 0.965925C7.43413 1.03612 7.56876 1.17075 7.63896 1.3402L9.05539 4.75937C9.15496 4.99974 9.38101 5.16389 9.6404 5.18419L13.3322 5.47311C13.713 5.50291 13.9975 5.83578 13.9677 6.2166C13.9534 6.39979 13.8667 6.56975 13.7269 6.68896L10.9114 9.08928C10.7131 9.25826 10.6267 9.52425 10.6876 9.77748L11.5532 13.3733C11.6426 13.7447 11.414 14.1182 11.0427 14.2076C10.8642 14.2506 10.676 14.2208 10.5195 14.1249L7.36128 12.1902C7.13956 12.0544 6.8604 12.0544 6.63869 12.1902Z"
          fill="url(#svg-m6eqqu5vkwdgu3w03r)"
        ></path>
      </svg>
      300
    </div>
  </div>
  <div class="dna-market">
    <div v-if="wallet" class="">
      <h3>Latest DNAs</h3>
      <p v-if="loadingDnas" class="status-message">
        Loading DNAs from blockchain...
      </p>
      <p v-if="error" class="error-message">Error: {{ error }}</p>

      <ul v-if="dnas.length > 0" class="list h-96 my-4 overflow-auto">
        <li v-for="dna in dnas.reverse()" :key="dna.id" class="list-row my-1">
          <strong>{{ dna.id }}:</strong>
          <strong>Owner:</strong> {{ dna.owner.toString().slice(0, 10) }}...
          <!-- <strong>DNA Data:</strong> {{ dna.dnaData.slice(0, 50) }}...<br /> -->
          <!-- <strong>Price:</strong> {{ dna.price / 1e9 }} TON<br /> -->
          <!-- <strong>For Sale:</strong> {{ dna.isForSale ? "Yes" : "No" }}<br /> -->
          <!-- <strong>Parents:</strong> -->
          <!-- {{ JSON.stringify(Object.fromEntries(dna.parentDnaIds)) }} -->
          <div
            class="btn btn-xs"
            @click="
              flowerStore.setActiveGenotype(
                flowerStore.genotypeFromHexString(dna.dnaData),
              )
            "
          >
            use
          </div>
          <!-- <br /><br /> -->
        </li>
      </ul>
      <p v-else-if="!loadingDnas && !error">No DNAs deployed yet.</p>
      <div @click="fetchAllDnas" :disabled="loadingDnas" class="btn m-2">
        {{ loadingDnas ? "Loading..." : "Refresh" }}
      </div>
      <div class="btn btn-secondary m-2" @click="deployDna">Upload DNA</div>
    </div>
    <p v-else>Please connect your wallet.</p>
  </div>
</template>

<script>
import { ref, watch, onMounted } from "vue";
import {
  TonConnectButton,
  useTonAddress,
  useTonWallet,
  useTonConnectUI,
} from "@townsquarelabs/ui-vue";
import { CHAIN } from "@tonconnect/protocol";
import { useFlowerStore } from "../store/flowerStore.js";
import {
  Address,
  Cell,
  toNano,
  beginCell,
  Dictionary,
  TonClient,
} from "@ton/ton";
import { DnaStore } from "../store/DnaStore_DnaStore.ts";

export default {
  components: { TonConnectButton },
  setup() {
    const contractAddress = "kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0";
    const client = new TonClient({
      endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
    });
    const contract = client.open(
      DnaStore.fromAddress(Address.parse(contractAddress)),
    );

    const flowerStore = useFlowerStore();

    const connectedAddress = useTonAddress();
    const wallet = useTonWallet();
    const [tonConnectUI, setOptions] = useTonConnectUI();
    setOptions({
      network: CHAIN.TESTNET, // Or CHAIN.MAINNET for mainnet
    });
    const dnas = ref([]);
    const loadingDnas = ref(false);
    const deployLoading = ref(false);
    const error = ref(null);


    const deployDna = async () => {
      deployLoading.value = true;
      error.value = null;

      try {
        const intKeySerializer = {
          serialize: (src, builder) => {
            builder.storeInt(src, 257);
          },
          parse: (src) => {
            return src.loadInt(257);
          },
        };
        const boolValueSerializer = {
          serialize: (src, builder) => {
            builder.storeBit(src);
          },
          parse: (src) => {
            return src.loadBit();
          },
        };

        const parentDnaIdsMap = new Map();

        const dnaIdDict = Dictionary.empty(
          intKeySerializer,
          boolValueSerializer,
        );

        const messageBody = beginCell()
          .storeUint(16439539, 32)
          .storeUint(0n, 66) // queryId
          .storeStringRefTail(flowerStore.activeGenotype.toHexString()) // dnaData (String)
          .storeDict(dnaIdDict) // parentDnaIds (map)
          .endCell();

        const payloadBase64 = messageBody.toBoc().toString("base64");

        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 360,
          messages: [
            {
              address: contractAddress,
              amount: toNano("0.05").toString(), // Amount for gas/storage
              payload: payloadBase64,
            },
          ],
        };

        console.log("Sending DeployDna transaction...");
        const result = await tonConnectUI.sendTransaction(transaction);
        console.log("DeployDna transaction sent:", result);
        alert("DNA deployed successfully! TX Hash: " + result.boc);

        // Refresh the list of DNAs after successful deployment
        await fetchAllDnas();
      } catch (err) {
        console.error("DeployDna transaction failed:", err);
        error.value = "Deployment failed: " + (err.message || "Unknown error");
      } finally {
        deployLoading.value = false;
      }
    };

    onMounted(async () => {
      const dnasRaw = await contract.getGetAllDnas();
      console.log("dnasRaw", dnasRaw);
      dnasRaw.keys().forEach((key) => {
        dnas.value[key.toString()] = dnasRaw.get(key);
      });
      console.log("Parsed dictionary:", dnas.value);
    });

    //watch(wallet, fetchAllDnas, { immediate: true });

    return {
      connectedAddress,
      wallet,
      dnas,
      deployDna,
      flowerStore,
    };
  },
};
</script>

<style scoped>
.dna-market {
  padding: 20px;
}
.dna-card {
  border: 1px solid #ccc;
  padding: 10px;
  margin: 10px 0;
}
button {
  margin: 5px;
  padding: 8px 16px;
}
</style>
