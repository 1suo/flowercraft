<template>
  <section class="referrals">
    <article class="daily"><div><strong>DAILY COINS</strong><p>One server-timed claim per UTC day.</p></div><button :disabled="!actions.claimDaily.enabled" :title="actions.claimDaily.reason" @click="claimDaily">{{ store.snapshot?.dailyBonus.claimable ? `CLAIM ${store.snapshot.dailyBonus.coins}` : 'CLAIMED' }}</button></article>
    <article class="license-progress"><header><Crown :size="18" /><strong>LICENSE REFERRALS</strong><span>{{ store.referral.qualifiedCount }}/{{ store.referral.licenseTarget }}</span></header><div class="bar"><div :style="{ width: `${Math.min(100, store.referral.qualifiedCount / store.referral.licenseTarget * 100)}%` }" /></div><p>Each direct invite qualifies after {{ ECONOMY.qualifiedReferralGenerations }} accepted generations. Both growers receive {{ ECONOMY.referralCoins }} coins on first activity.</p></article>
    <article class="link"><span>{{ store.referral.vip ? 'VIP LICENSE LINK' : 'YOUR INVITE LINK' }}</span><code>{{ store.referral.link || store.referral.code }}</code><button :disabled="!actions.shareReferral.enabled" :title="actions.shareReferral.reason" @click="share"><Share2 :size="14" />SHARE IN TELEGRAM</button></article>
    <div class="stats"><div><strong>{{ store.referral.count }}</strong><span>INVITED</span></div><div><strong>{{ store.referral.qualifiedCount }}</strong><span>QUALIFIED</span></div><div><strong>{{ store.license.active ? 'YES' : 'NO' }}</strong><span>LICENSE</span></div></div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { Crown, Share2 } from 'lucide-vue-next';
import { useStore } from '../../store/index.js'; import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { ECONOMY } from '../../contracts/economy.js';
const store=useStore(); const ui=useUiStore(); const claimingDaily=ref(false);
const actions=computed(()=>projectAccountActions({busy:claimingDaily.value,connected:store.authenticated,dailyClaimable:Boolean(store.snapshot?.dailyBonus.claimable),referralLinkAvailable:Boolean(store.referral.link),sharingAvailable:store.sharingAvailable}));
const claimDaily=async()=>{if(!actions.value.claimDaily.enabled)return;claimingDaily.value=true;try{const result=await store.gameAction('claimDaily');ui.addToast({type:'success',title:'Daily coins',message:`+${result.coins} coins.`});}catch(error){ui.addToast({type:'error',title:'Daily claim failed',message:error instanceof Error?error.message:'Claim unavailable.'});}finally{claimingDaily.value=false;}};
const share=()=>{if(!actions.value.shareReferral.enabled)return;try{store.shareReferral();}catch(error){ui.addToast({type:'error',title:'Share unavailable',message:error instanceof Error?error.message:'Telegram sharing unavailable.'});}};
</script>
<style scoped>
.referrals { @apply space-y-3; }.daily,.license-progress,.link { @apply rounded-2xl border border-white/10 bg-white/5 p-4; }.daily { @apply flex items-center justify-between gap-3; }.daily strong,.license-progress strong { @apply font-mono text-xs text-white; }.daily p,.license-progress p { @apply mt-1 text-[10px] leading-relaxed text-dark-400; }.daily button,.link button { @apply rounded-xl bg-orange-500 px-4 py-3 font-mono text-[9px] text-dark-950 disabled:bg-white/10 disabled:text-dark-500; }.license-progress header { @apply flex items-center gap-2 text-orange-400; }.license-progress header span { @apply ml-auto font-mono text-xs text-white; }.bar { @apply mt-4 h-2 overflow-hidden rounded-full bg-black/40; }.bar div { @apply h-full bg-orange-500; }.link span { @apply font-mono text-[8px] text-primary-400; }.link code { @apply my-3 block break-all rounded-lg bg-black/40 p-3 text-[9px] text-dark-300; }.link button { @apply flex items-center gap-2 bg-primary-500; }.stats { @apply grid grid-cols-3 gap-2; }.stats div { @apply flex flex-col items-center rounded-xl bg-white/5 p-3; }.stats strong { @apply font-mono text-lg text-white; }.stats span { @apply text-[8px] text-dark-500; }
</style>
