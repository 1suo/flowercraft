<template>
  <div class="p-2 space-y-4">
    <!-- Boosts Section -->
    <div>
      <h2 class="text-xl font-bold mb-2">Boosts</h2>
      <div class="flex overflow-x-auto space-x-2 p-1">
        <div v-for="boost in boosts" :key="boost.title" class="card card-compact w-48 bg-base-200 shadow flex-shrink-0">
          <div class="card-body">
            <h3 class="card-title text-md">{{ boost.title }}</h3>
            <p class="text-xs">{{ boost.description }}</p>
            <div class="card-actions justify-end">
              <button class="btn btn-primary btn-sm">{{ boost.price }}</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- DNA Market -->
    <div class="dna-market">
      <div v-if="wallet">
        <h3 class="text-xl font-bold mb-2">Latest DNAs</h3>
        <p v-if="loadingDnas" class="status-message text-sm">
          Loading DNAs from blockchain...
        </p>
        <p v-if="error" class="error-message text-error text-sm">Error: {{ error }}</p>

        <div v-if="dnas.length > 0" class="grid grid-cols-2 gap-2">
          <div v-for="dna in dnas" :key="dna.id" class="card card-compact bg-base-100 shadow">
            <figure class="bg-gray-800 h-24 flex items-center justify-center">
              <!-- Placeholder for Flower Image -->
              <span class="text-gray-500 text-xs">Flower Placeholder</span>
            </figure>
            <div class="card-body p-2">
              <h2 class="card-title text-sm">DNA #{{ dna.id }}</h2>
              <p class="text-xs truncate"><strong>Owner:</strong> {{ dna.owner.toString() }}</p>
              <div class="badge badge-outline badge-xs">
                <!-- Genes: {{ flowerStore.genotypeFromHexString(dna.dnaData).genes.length }} -->
              </div>
              <div class="card-actions justify-end">
                <button class="btn btn-primary btn-xs" @click="
                  flowerStore.setActiveGenotype(
                    flowerStore.genotypeFromHexString(dna.dnaData),
                  )
                ">Use</button>
              </div>
            </div>
          </div>
        </div>
        <p v-else-if="!loadingDnas && !error" class="text-sm">No DNAs deployed yet.</p>
        <div class="flex justify-center mt-2">
          <button @click="fetchAllDnas" :disabled="loadingDnas" class="btn btn-sm m-1">
            {{ loadingDnas ? "Loading..." : "Refresh" }}
          </button>
          <button class="btn btn-secondary btn-sm m-1" @click="deployDna">Upload DNA</button>
        </div>
      </div>
      <p v-else class="text-center">Please connect your wallet.</p>
    </div>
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

    const boosts = ref([
      { title: 'Mutation Pack', description: 'Get 10 extra mutations.', price: '1 TON' },
      { title: 'Growth Spurt', description: 'Speed up flower growth by 2x.', price: '2 TON' },
      { title: 'Rare Genes', description: 'Unlock a pack of rare genes.', price: '5 TON' },
      { title: 'DNA Slot', description: 'Get an additional DNA storage slot.', price: '3 TON' },
    ]);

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

    const fetchAllDnas = async () => {
      loadingDnas.value = true;
      error.value = null;
      try {
        const dnasRaw = await contract.getGetAllDnas();
        const dna_list = [];
        dnasRaw.keys().forEach((key) => {
          dna_list.push(dnasRaw.get(key));
        });
        dnas.value = dna_list.reverse();
      } catch (e) {
        error.value = "Failed to fetch DNAs: " + e.message;
        console.error(e);
      } finally {
        loadingDnas.value = false;
      }
    };

    onMounted(async () => {
      if (wallet.value) {
        await fetchAllDnas();
      }
    });

    watch(wallet, async (newWallet) => {
      if (newWallet) {
        await fetchAllDnas();
      } else {
        dnas.value = [];
      }
    });

    return {
      connectedAddress,
      wallet,
      dnas,
      deployDna,
      flowerStore,
      boosts,
      loadingDnas,
      error,
      fetchAllDnas,
    };
  },
};
</script>

<style scoped>
.dna-market {
  /* padding: 20px; */
}
</style>

