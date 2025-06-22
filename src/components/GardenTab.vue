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
    300</div>
  </div>
  <div class="dna-market">
    <h2>DNA Marketplace</h2>
    <div v-if="wallet">
      <div class="btn btn-xs btn-secondary" @click="listDnaForSale">List My DNA for Sale</div>
      <h3>DNAs for Sale</h3>
      <div v-if="dnas.length">
        <div v-for="dna in dnas" :key="dna.id" class="dna-card">
          <p>ID: {{ dna.id }}</p>
          <p>Owner: {{ dna.owner }}</p>
          <p>DNA Data: {{ dna.dnaData }}</p>
          <p>Price: {{ dna.price / 1e9 }} TON</p>
          <div class="btn btn-secondary" @click="buyDna(dna.id, dna.price)">Buy</div>
        </div>
      </div>
      <p v-else>No DNAs listed for sale.</p>
    </div>
    <p v-else>Please connect your wallet.</p>
  </div>
</template>

<script>
import { ref, watch } from 'vue';
import { TonConnectButton, useTonAddress, useTonWallet, useTonConnectUI } from '@townsquarelabs/ui-vue';
import { useFlowerStore } from "../store/flowerStore.js";

export default {
  components: { TonConnectButton },
  setup() {
    const flowerStore = useFlowerStore();

    const userFriendlyAddress = useTonAddress();
    const wallet = useTonWallet();
    const { tonConnectUI } = useTonConnectUI();
    const dnas = ref([]);
    const contractAddress = 'kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0'; // Your testnet address

    // Fetch DNAs for sale via TON Center API
    const fetchDnas = async () => {
      if (!wallet) return;
      try {
        const response = await fetch(`https://testnet.toncenter.com/api/v2/runGetMethod?address=${contractAddress}&method=getAllDnas`);
        const result = await response.json();
        if (result.ok) {
          const dnasMap = result.result.stack.map(([id, dna]) => ({
            id: parseInt(id[1], 16),
            owner: dna[1].fields[1][1], // Address
            dnaData: dna[1].fields[2][1], // String
            parentDnaIds: dna[1].fields[3][1], // Dict
            price: parseInt(dna[1].fields[4][1], 16), // Int
            isForSale: dna[1].fields[5][1] === '0x1' // Bool
          }));
          dnas.value = dnasMap.filter(dna => dna.isForSale);
        }
      } catch (error) {
        popup.open({
          title: 'Error',
          message: 'Failed to fetch DNAs.',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
      }
    };

    // Buy DNA
    const buyDna = async (dnaId, price) => {
      // Payload for BuyDna: { queryId: uint66, dnaId: Int }
      const payload = btoa(String.fromCharCode(...new Uint8Array([
        0x4b, 0x5b, 0x84, 0x75, // BuyDna opcode (replace with Tact-generated)
        ...new Array(8).fill(0), // queryId (66 bits)
        ...new Uint8Array(new BigInt64Array([BigInt(dnaId)]).buffer) // dnaId (256 bits)
      ])));
      const transaction = {
        validUntil: Math.floor(Date.now() / 1000) + 60,
        messages: [{
          address: contractAddress,
          amount: (price + 5e7).toString(), // Price + 0.05 TON gas
          payload
        }]
      };
      try {
        await tonConnectUI.sendTransaction(transaction);
        popup.open({
          title: 'Success',
          message: 'DNA purchased!',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
        await fetchDnas();
      } catch (error) {
        popup.open({
          title: 'Error',
          message: 'Purchase failed.',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
      }
    };

    // List DNA for sale
    const listDnaForSale = async () => {
      // const dnaId = prompt('Enter DNA ID to list:');
      const dnaId = flowerStore.activeGenotype.toBigInt();
      const price = prompt('Enter price in TON:');
      if (!dnaId || !price) {
        popup.open({
          title: 'Error',
          message: 'Invalid input.',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
        return;
      }

      // Payload for SetDnaPrice: { queryId: uint66, dnaId: Int, newPrice: Int }
      const setPricePayload = btoa(String.fromCharCode(...new Uint8Array([
        0x7a, 0x8b, 0x9c, 0x3d, // SetDnaPrice opcode (replace with Tact-generated)
        ...new Array(8).fill(0), // queryId
        ...new Uint8Array(new BigInt64Array([BigInt(dnaId)]).buffer), // dnaId
        ...new Uint8Array(new BigInt64Array([BigInt(price * 1e9)]).buffer) // newPrice
      ])));
      const setPriceTx = {
        validUntil: Math.floor(Date.now() / 1000) + 60,
        messages: [{
          address: contractAddress,
          amount: '50000000', // 0.05 TON gas
          payload: setPricePayload
        }]
      };
      try {
        await tonConnectUI.sendTransaction(setPriceTx);
      } catch (error) {
        popup.open({
          title: 'Error',
          message: 'Failed to set price.',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
        return;
      }

      // Payload for ToggleDnaSale: { queryId: uint66, dnaId: Int, onSale: Bool }
      const toggleSalePayload = btoa(String.fromCharCode(...new Uint8Array([
        0x9c, 0x3d, 0x4e, 0x5f, // ToggleDnaSale opcode (replace with Tact-generated)
        ...new Array(8).fill(0), // queryId
        ...new Uint8Array(new BigInt64Array([BigInt(dnaId)]).buffer), // dnaId
        0x80 // onSale: true (1 bit)
      ])));
      const toggleSaleTx = {
        validUntil: Math.floor(Date.now() / 1000) + 60,
        messages: [{
          address: contractAddress,
          amount: '50000000', // 0.05 TON gas
          payload: toggleSalePayload
        }]
      };
      try {
        await tonConnectUI.sendTransaction(toggleSaleTx);
        popup.open({
          title: 'Success',
          message: 'DNA listed for sale!',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
        await fetchDnas();
      } catch (error) {
        popup.open({
          title: 'Error',
          message: 'Failed to list DNA.',
          buttons: [{ id: 'ok', type: 'ok' }]
        });
      }
    };

    watch(wallet, fetchDnas, { immediate: true });

    return { userFriendlyAddress, wallet, dnas, buyDna, listDnaForSale, flowerStore };
  }
};
</script>

<style scoped>
.dna-market { padding: 20px; }
.dna-card { border: 1px solid #ccc; padding: 10px; margin: 10px 0; }
button { margin: 5px; padding: 8px 16px; }
</style>
