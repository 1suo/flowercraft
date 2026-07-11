<template>
  <main class="deployment-page">
    <section class="deployment-card">
      <div class="deployment-kicker">FLOWERCRAFT STAGING</div>
      <h1>DNA Store v3</h1>
      <p>Deploy the testnet contract with the connected wallet as its immutable protocol treasury.</p>

      <TonConnectButton class="deployment-wallet" />

      <dl v-if="contractAddress">
        <div><dt>Network</dt><dd>TON testnet</dd></div>
        <div><dt>Contract</dt><dd>{{ contractAddress }}</dd></div>
        <div><dt>Treasury</dt><dd>{{ walletAddress }}</dd></div>
      </dl>

      <button class="deploy-button" type="button" :disabled="!walletAddress || deploying || submitted" @click="deploy">
        {{ submitted ? 'Transaction submitted' : deploying ? 'Open Tonkeeper…' : 'Deploy with 0.1 testnet TON' }}
      </button>
      <p v-if="error" class="deployment-error">{{ error }}</p>
      <p v-else-if="submitted" class="deployment-success">
        Approve the transaction in Tonkeeper, then keep this contract address for staging configuration.
      </p>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watchEffect } from 'vue';
import { beginCell, storeStateInit, toNano, Address } from '@ton/core';
import { CHAIN } from '@tonconnect/protocol';
import { TonConnectButton, useTonConnectUI } from '@townsquarelabs/ui-vue';
import { DnaStore, storeDeploy } from '../store/DnaStore_DnaStore';

const [tonConnectUI] = useTonConnectUI();

const deploying = ref(false);
const submitted = ref(false);
const error = ref('');
const source = shallowRef<Awaited<ReturnType<typeof DnaStore.fromInit>> | null>(null);
const walletAddress = computed(() => tonConnectUI.account?.address || '');
const contractAddress = computed(() => source.value?.address.toString({ testOnly: true }) || '');

watchEffect(async () => {
  submitted.value = false;
  error.value = '';
  source.value = walletAddress.value
    ? await DnaStore.fromInit(3n, Address.parse(walletAddress.value))
    : null;
});

async function deploy() {
  if (!source.value?.init || !walletAddress.value) return;
  deploying.value = true;
  error.value = '';
  try {
    const payload = beginCell().store(storeDeploy({ $$type: 'Deploy', queryId: 0n })).endCell();
    const stateInit = beginCell().store(storeStateInit(source.value.init)).endCell();
    await tonConnectUI.sendTransaction({
      network: CHAIN.TESTNET,
      validUntil: Math.floor(Date.now() / 1000) + 600,
      messages: [{
        address: source.value.address.toString(),
        amount: toNano('0.1').toString(),
        payload: payload.toBoc().toString('base64'),
        stateInit: stateInit.toBoc().toString('base64'),
      }],
    });
    submitted.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Contract deployment was not submitted.';
  } finally {
    deploying.value = false;
  }
}
</script>

<style scoped>
.deployment-page { @apply flex h-[100dvh] items-center justify-center bg-void p-4 text-white; }
.deployment-card { @apply w-full max-w-lg rounded-3xl border border-white/10 bg-white/5 p-6 shadow-glass backdrop-blur-xl; }
.deployment-kicker { @apply font-mono text-[9px] tracking-[.2em] text-primary-400; }
h1 { @apply mt-2 font-mono text-2xl; }
p { @apply mt-3 text-sm leading-relaxed text-dark-300; }
.deployment-wallet { @apply mt-6 block; }
.deployment-wallet :deep(button) { @apply w-full; }
dl { @apply mt-5 space-y-2 rounded-2xl border border-white/10 bg-black/30 p-4; }
dl div { @apply grid grid-cols-[5rem_minmax(0,1fr)] gap-2; }
dt { @apply font-mono text-[9px] uppercase text-dark-500; }
dd { @apply break-all font-mono text-[9px] text-white/80; }
.deploy-button { @apply mt-5 w-full rounded-xl bg-primary-500 px-4 py-3 font-mono text-xs text-dark-950 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-dark-500; }
.deployment-error { @apply text-red-300; }
.deployment-success { @apply text-primary-300; }
</style>
