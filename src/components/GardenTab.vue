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
    <h2>DNA Marketplace</h2>
    <div v-if="wallet">
      <div class="btn btn-xs btn-secondary" @click="deployDna">Deploy DNA</div>

      <h3>All Deployed DNAs</h3>
      <p v-if="loadingDnas" class="status-message">
        Loading DNAs from blockchain...
      </p>
      <p v-if="error" class="error-message">Error: {{ error }}</p>

      <ul v-if="dnas.length > 0" class="list">
        <li v-for="dna in dnas" :key="dna.id" class="list-row">
          <strong>ID:</strong> {{ dna.id }}
          <!-- <strong>Owner:</strong> {{ dna.owner }}<br /> -->
          <!-- <strong>DNA Data:</strong> {{ dna.dnaData.slice(0, 50) }}...<br /> -->
          <!-- <strong>Price:</strong> {{ dna.price / 1e9 }} TON<br /> -->
          <!-- <strong>For Sale:</strong> {{ dna.isForSale ? "Yes" : "No" }}<br /> -->
          <!-- <strong>Parents:</strong> -->
          <!-- {{ JSON.stringify(Object.fromEntries(dna.parentDnaIds)) }} -->
          <div
            class="btn btn-xs"
            @click="
              flowerStore.setActiveGenotype(
                convertBytesToGenotypeObject(dna.dnaData),
              )
            "
          >
            use
          </div>
          <!-- <br /><br /> -->
        </li>
      </ul>
      <p v-else-if="!loadingDnas && !error">No DNAs deployed yet.</p>
      <button @click="fetchAllDnas" :disabled="loadingDnas" class="btn">
        {{ loadingDnas ? "Loading..." : "Refresh Marketplace" }}
      </button>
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

export default {
  components: { TonConnectButton },
  setup() {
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

    const contractAddress = "kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0"; // Your testnet address
    const DnaStore_opcodes = {
      Deploy: 2490013878,
      DeployOk: 2952335191,
      FactoryDeploy: 1829761339,
      DeployDna: 16439539,
      BuyDna: 3645363015,
      SetDnaPrice: 590440159,
      ToggleDnaSale: 1717284578,
    };
    const DnaStore_getters = {
      getDnaById: 84322,
      getAllDnas: 103948,
      getNextDnaId: 83756,
    };

    // Buy DNA
    const buyDna = async (dnaId, price) => {
      // Payload for BuyDna: { queryId: uint66, dnaId: Int }
      const payload = btoa(
        String.fromCharCode(
          ...new Uint8Array([
            0x4b,
            0x5b,
            0x84,
            0x75, // BuyDna opcode (replace with Tact-generated)
            ...new Array(8).fill(0), // queryId (66 bits)
            ...new Uint8Array(new BigInt64Array([BigInt(dnaId)]).buffer), // dnaId (256 bits)
          ]),
        ),
      );
      const transaction = {
        validUntil: Math.floor(Date.now() / 1000) + 60,
        messages: [
          {
            address: contractAddress,
            amount: (price + 5e7).toString(), // Price + 0.05 TON gas
            payload,
          },
        ],
      };
      try {
        await tonConnectUI.sendTransaction(transaction);
        alert(transaction);
        await fetchDnas();
      } catch (error) {
        alert(error);
      }
    };

    const listDnaForSale = async () => {
      const dnaIdCell = convertGenotypeToRecursiveCell(
        flowerStore.activeGenotype,
      );
      const priceInput = prompt("Enter price in TON:");
      if (!dnaIdCell || !priceInput) {
        alert("DNA ID or price missing.");
        return;
      }

      const priceNano = toNano(priceInput); // Convert TON to nanoTONs (BigInt)

      // --- SetDnaPrice Message ---
      // In Tact, int types can be up to 257 bits. Using storeInt(value, 257) for dnaId and price.
      // Query ID is typically 64-bit unsigned. Opcode is 32-bit unsigned.
      const SetDnaPriceOpcode = 0x7a8b9c3d; // Replace with actual opcode from your Tact contract!

      const setPriceMessageBody = beginCell()
        .storeUint(SetDnaPriceOpcode, 32) // Opcode
        .storeUint(0, 64) // queryId (0n for now)
        .storeRef(dnaIdCell) // dnaId as Int257 (Tact default for int)
        .storeCoins(priceNano) // newPrice as Coins (for TON values)
        .endCell(); // Finalize the Cell

      const setPricePayload = setPriceMessageBody.toBoc().toString("base64");
      console.log("SetDnaPrice payload", setPricePayload);

      const setPriceTx = {
        validUntil: Math.floor(Date.now() / 1000) + 360, // 6 minutes validity
        messages: [
          {
            address: contractAddress,
            amount: "50000000", // 0.05 TON for gas
            payload: setPricePayload,
          },
        ],
      };

      try {
        await tonConnectUI.sendTransaction(setPriceTx);
        alert("SetDnaPrice transaction sent!");
      } catch (error) {
        alert(`SetDnaPrice failed: ${error.message || error}`);
        return;
      }

      // --- ToggleDnaSale Message ---
      const ToggleDnaSaleOpcode = 0x9c3d4e5f; // Replace with actual opcode from your Tact contract!

      const toggleSaleMessageBody = beginCell()
        .storeUint(ToggleDnaSaleOpcode, 32) // Opcode
        .storeUint(0, 64) // queryId (0n for now)
        .storeInt(dnaIdCell) // dnaId as Int257
        .storeBit(true) // onSale as 1-bit boolean
        .endCell();

      const toggleSalePayload = toggleSaleMessageBody
        .toBoc()
        .toString("base64");
      console.log("ToggleDnaSale payload", toggleSalePayload);

      const toggleSaleTx = {
        validUntil: Math.floor(Date.now() / 1000) + 360,
        messages: [
          {
            address: contractAddress,
            amount: "50000000", // 0.05 TON for gas
            payload: toggleSalePayload,
          },
        ],
      };

      try {
        await tonConnectUI.sendTransaction(toggleSaleTx);
        alert("DNA listed for sale!");
        // Assuming fetchDnas() is defined elsewhere
        // await fetchDnas();
      } catch (error) {
        alert(`ToggleDnaSale failed: ${error.message || error}`);
      }
    };

    function convertGenotypeToRecursiveCell(genotype) {
      // 1. Convert genotype to a single BigInt
      let binaryString = "";
      const nucleotideMap = { A: "00", T: "01", C: "10", G: "11" };

      for (const gene of genotype.genes) {
        for (const nucleotide of gene.sequence) {
          binaryString += nucleotideMap[nucleotide];
        }
      }
      const bigIntValue = BigInt("0b" + binaryString);

      // 2. Convert BigInt to Uint8Array (then to Buffer)
      const hex = bigIntValue.toString(16);
      const byteLength = Math.ceil(hex.length / 2);
      const paddedHex = hex.padStart(byteLength * 2, "0");

      const uint8Array = new Uint8Array(
        Array.from(paddedHex.match(/.{1,2}/g) || [], (byte) =>
          parseInt(byte, 16),
        ),
      );

      // 3. Store Uint8Array recursively into Cells, explicitly converting to Buffer
      const MAX_BYTES_IN_CELL = 127; // Max data bytes per cell (1023 bits / 8)

      function storeBytesRecursively(data) {
        // beginCell and Cell should be imported from @ton/core
        // Example: import { beginCell, Cell } from '@ton/core';

        // Explicitly convert Uint8Array to Buffer for robustness
        const bufferData = Buffer.from(data);

        if (bufferData.length === 0) {
          return beginCell().endCell();
        }
        if (bufferData.length <= MAX_BYTES_IN_CELL) {
          // Use storeBuffer with an explicit Buffer instance
          return beginCell().storeBuffer(bufferData).endCell();
        } else {
          const head = bufferData.slice(0, MAX_BYTES_IN_CELL);
          const tail = bufferData.slice(MAX_BYTES_IN_CELL);
          const nextCell = storeBytesRecursively(tail);
          // Use storeBuffer with an explicit Buffer instance
          return beginCell().storeBuffer(head).storeRef(nextCell).endCell();
        }
      }

      return storeBytesRecursively(uint8Array);
    }

    function convertBytesToGenotypeObject(byteArray) {
      const reverseNucleotideMap = { "00": "A", "01": "T", 10: "C", 11: "G" };

      // 1. Convert Uint8Array back to a padded binary string
      let hexString = Array.from(byteArray)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      let bigIntValue = BigInt("0x" + hexString);

      // Calculate the total expected bits based on the structure:
      // First gene: 64 nucleotides * 2 bits/nucleotide = 128 bits
      // Next 64 genes: 64 * 16 nucleotides/gene * 2 bits/nucleotide = 64 * 32 = 2048 bits
      // Total expected bits = 128 + 2048 = 2176 bits
      const TOTAL_EXPECTED_BITS = 2176;

      // Pad the binary string to the total expected length, ensuring leading zeros are preserved.
      let binaryString = bigIntValue
        .toString(2)
        .padStart(TOTAL_EXPECTED_BITS, "0");

      const reconstructedGenes = [];
      let currentBitIndex = 0;

      // 2. Reconstruct the FIRST gene (64 nucleotides)
      const FIRST_GENE_NUCLEOTIDE_LENGTH = 64;
      const firstGeneSequence = [];
      for (let i = 0; i < FIRST_GENE_NUCLEOTIDE_LENGTH; i++) {
        if (currentBitIndex + 2 <= binaryString.length) {
          const nucleotideBits = binaryString.substring(
            currentBitIndex,
            currentBitIndex + 2,
          );
          firstGeneSequence.push(reverseNucleotideMap[nucleotideBits]);
          currentBitIndex += 2;
        } else {
          console.warn("Incomplete first gene sequence encountered.");
          break; // Break if not enough bits for the full sequence
        }
      }
      reconstructedGenes.push(flowerStore.generateGene(64, firstGeneSequence.join(''), 2)); // Join into a string

      // 3. Reconstruct the NEXT 64 genes (16 nucleotides each)
      const SUBSEQUENT_GENE_COUNT = 64;
      const SUBSEQUENT_GENE_NUCLEOTIDE_LENGTH = 16;

      for (let geneIdx = 0; geneIdx < SUBSEQUENT_GENE_COUNT; geneIdx++) {
        const subsequentGeneSequence = [];
        for (let i = 0; i < SUBSEQUENT_GENE_NUCLEOTIDE_LENGTH; i++) {
          if (currentBitIndex + 2 <= binaryString.length) {
            const nucleotideBits = binaryString.substring(
              currentBitIndex,
              currentBitIndex + 2,
            );
            subsequentGeneSequence.push(reverseNucleotideMap[nucleotideBits]);
            currentBitIndex += 2;
          } else {
            console.warn(
              `Incomplete subsequent gene ${geneIdx + 1} sequence encountered.`,
            );
            break; // Break if not enough bits for the full sequence
          }
        }
	reconstructedGenes.push(flowerStore.generateGene(16, subsequentGeneSequence.join(''), 2));
      }

      // Optional: Check if all bits were consumed
      if (currentBitIndex < binaryString.length) {
        console.warn(
          `Warning: Not all bits were consumed during genotype reconstruction. Remaining bits: ${
            binaryString.length - currentBitIndex
          }`,
        );
      }
      const genotype = flowerStore.generateGenotype(reconstructedGenes)
      console.log("genotype", genotype);
      return genotype;
    }

    function readBytesRecursively(slice) {
      let allBytes = new Uint8Array(0);

      // Read initial bytes from the current slice (head)
      if (slice.remainingBits > 0) {
        const currentBytes = slice.loadBuffer(
          Math.floor(slice.remainingBits / 8),
        );
        allBytes = new Uint8Array([...allBytes, ...currentBytes]);
      }

      // Read subsequent parts from references (tail)
      while (slice.remainingRefs > 0) {
        const refCell = slice.loadRef();
        const refSlice = refCell.beginParse();
        const refBytes = refSlice.loadBuffer(
          Math.floor(refSlice.remainingBits / 8),
        );
        allBytes = new Uint8Array([...allBytes, ...refBytes]);
      }

      return allBytes; // This Uint8Array contains the raw genotype binary data
    }

    function parseDnaEntryFromSlice(slice) {
      // Define serializers for nested map<Int, Bool> for parsing
      const intKeySerializer = {
        serialize: (src, builder) => {
          builder.storeInt(src, 257);
        }, // Not used for parsing
        parse: (src) => {
          return src.loadInt(257);
        },
      };
      const boolValueSerializer = {
        serialize: (src, builder) => {
          builder.storeBit(src);
        }, // Not used for parsing
        parse: (src) => {
          return src.loadBit();
        },
      };
      console.log("slice", slice);

      const id = slice.loadInt(257); // id: Int
      const owner = slice.loadAddress(); // owner: Address
      let dnaData;
      try {
        // Load the reference to your custom binary data cell
        const dnaDataCell = slice.loadRef();
        // Begin parsing that referenced cell to read the raw bytes recursively
        const rawGenotypeBytes = readBytesRecursively(dnaDataCell.beginParse()).reverse();

        // Now, you have the raw bytes (Uint8Array). You need to convert them back
        // to your original genotype object structure.
        // For debugging, you can convert to a hex string first:
        dnaData = Array.from(rawGenotypeBytes)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        console.log("Parsed DNA Data (raw bytes in hex):", dnaData);

        // If you've implemented convertBytesToGenotypeObject:
        // dnaData = convertBytesToGenotypeObject(rawGenotypeBytes);
      } catch (e) {
        console.warn("Error parsing custom DNA Data from cell reference:", e);
        dnaData = "ERROR_PARSING_CUSTOM_DNA_DATA";
      }

      let parentDnaIdsDict; // <--- Changed from 'const' to 'let'
      try {
        parentDnaIdsDict = slice.loadDict(
          intKeySerializer,
          boolValueSerializer,
        );
      } catch (e) {
        console.warn("Error loading parentDnaIds dictionary:", e);
        parentDnaIdsDict = null;
      }

      const parentDnaIdsMap = new Map();
      if (!parentDnaIdsDict || typeof parentDnaIdsDict.forEach !== "function") {
        console.log(
          "parentDnaIdsDict is not iterable, assuming an empty map for parentDnaIds.",
        );
        // Make sure you have 'Dictionary' imported from '@ton/ton' at the top of your file!
        // import { ..., Dictionary, ... } from "@ton/ton";
        parentDnaIdsDict = Dictionary.empty(
          intKeySerializer,
          boolValueSerializer,
        );
      }
      console.log("parentDnaIdsDict", parentDnaIdsDict);
      for (const [key, value] of parentDnaIdsDict) {
        parentDnaIdsMap.set(key, value);
      }

      const price = slice.loadInt(257); // price: Int
      const isForSale = slice.loadBit(); // isForSale: Bool

      return {
        id: id.toString(), // Convert BigInt to string for display
        owner: owner.toString(), // Convert Address to string
        dnaData: dnaData,
        parentDnaIds: parentDnaIdsMap,
        price: price.toString(), // Convert BigInt to string
        isForSale: isForSale,
      };
    }

    const deployDna = async () => {
      deployLoading.value = true;
      error.value = null;

      try {
        const dnaIdCell = convertGenotypeToRecursiveCell(
          flowerStore.activeGenotype,
        );

        // Define serializers for map<Int, Bool>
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

        // Convert JavaScript Map to @ton/core Dictionary
        const dnaIdDict = Dictionary.empty(
          intKeySerializer,
          boolValueSerializer,
        );

        const messageBody = beginCell()
          .storeUint(DnaStore_opcodes.DeployDna, 32)
          .storeUint(0n, 66) // queryId
          .storeRef(dnaIdCell) // dnaData (String)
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

    // ... (imports and other setup)

    const fetchAllDnas = async () => {
      loadingDnas.value = true;
      error.value = null;
      dnas.value = []; // Clear previous list

      try {
        const client = new TonClient({
          endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
        });

        console.log("Calling getAllDnas method...");
        const state = await client.getContractState(
          Address.parse(contractAddress),
        );
        console.log("Contract State (is active?): ", state.state);

        const { stack } = await client.callGetMethod(
          Address.parse(contractAddress),
          "getAllDnas",
          [],
        );
        console.log("Raw Stack Output from getAllDnas:", stack);

        let dnaEntriesRootCell = null; // Renamed for clarity: this is the cell containing refs

        // Attempt to read the first item from the stack as a Cell.
        // If the stack is empty or the item is not a cell, handle as no DNAs.
        if (stack.remaining > 0) {
          try {
            dnaEntriesRootCell = stack.readCell();
            console.log(
              "Root Cell for DNAs - bits length:",
              dnaEntriesRootCell.bits.length,
              "refs length:",
              dnaEntriesRootCell.refs.length,
            );
            // This log should now confirm refs.length > 0 if there are DNAs
          } catch (e) {
            console.error(
              "Error reading cell from stack (unexpected type or empty stack):",
              e,
            );
            error.value =
              "Failed to parse contract response: " +
              (e.message || "Unexpected stack item type.");
            loadingDnas.value = false;
            return;
          }
        } else {
          console.log(
            "Stack is empty after getAllDnas, assuming no DNAs deployed.",
          );
          dnas.value = [];
          loadingDnas.value = false;
          return;
        }

        // ... (inside fetchAllDnas, after dnaEntriesRootCell is read)

        const fetchedDnas = [];

        if (dnaEntriesRootCell && dnaEntriesRootCell.refs.length > 0) {
          for (let i = 0; i < dnaEntriesRootCell.refs.length; i++) {
            // This is the cell from the root's references. Let's call it a 'dnaWrapperCell'.
            const dnaWrapperCell = dnaEntriesRootCell.refs[i];

            console.log(`--- Debugging DNA Wrapper Cell ${i} ---`);
            console.log(
              `dnaWrapperCell.bits.length (in bits):`,
              dnaWrapperCell.bits.length,
            );
            console.log(
              `dnaWrapperCell.refs.length:`,
              dnaWrapperCell.refs.length,
            );

            // Defensive check: If the wrapper cell itself is empty, skip.
            if (
              dnaWrapperCell.bits.length === 0 &&
              dnaWrapperCell.refs.length === 0
            ) {
              console.warn(
                `DNA Wrapper Cell ${i} is empty or null. Skipping parsing.`,
              );
              continue;
            }

            try {
              // 1. Parse the wrapper cell to get its slice
              const wrapperSlice = dnaWrapperCell.beginParse();

              // 2. Skip the 2 bits: These are likely internal flags/header.
              //    We must ensure there are enough bits to skip.
              if (wrapperSlice.remainingBits < 2) {
                console.warn(
                  `DNA Wrapper Cell ${i} has fewer than 2 bits (${wrapperSlice.remainingBits}). Cannot skip. Skipping entry.`,
                );
                continue; // Skip this entry as it's not the expected wrapper format
              }
              wrapperSlice.skip(2); // Consume the 2 bits of header/flags

              // 3. Load the *single reference* from the wrapper slice.
              //    This reference points to the actual DnaEntry cell.
              if (wrapperSlice.remainingRefs < 1) {
                console.warn(
                  `DNA Wrapper Cell ${i} has no reference after skipping bits. Expected one ref to DnaEntry. Skipping entry.`,
                );
                continue; // Skip this entry as it's not the expected wrapper format
              }
              const actualDnaEntryCell = wrapperSlice.loadRef();

              // 4. Now, pass the *actual* DnaEntry cell's slice to your parser
              const dnaEntry = parseDnaEntryFromSlice(
                actualDnaEntryCell.beginParse(),
              );
              fetchedDnas.push(dnaEntry);
              console.log(`Successfully parsed DNA entry ${i}:`, dnaEntry.id);
            } catch (parseError) {
              console.error(
                `Error parsing DNA entry from wrapper cell ${i}:`,
                parseError,
              );
              error.value = `Partial fetch error: DNA entry ${i} could not be parsed. (Details in console)`;
            }
          }
        } else {
          console.log(
            "The root cell for DNAs has no references. Assuming no DNAs or unexpected structure.",
          );
        }
        // ... (rest of the function)
        dnas.value = fetchedDnas;
        console.log(
          "Fetched DNAs using direct reference iteration:",
          dnas.value,
        );
      } catch (err) {
        console.error("Failed to fetch DNA entries:", err);
        error.value =
          "Failed to fetch DNAs: " + (err.message || "Unknown error");
      } finally {
        loadingDnas.value = false;
      }
    };

    onMounted(async () => {
      await fetchAllDnas();
    });

    //watch(wallet, fetchAllDnas, { immediate: true });

    return {
      connectedAddress,
      wallet,
      dnas,
      buyDna,
      deployDna,
      fetchAllDnas,
      listDnaForSale,
      flowerStore,
      convertBytesToGenotypeObject,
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
