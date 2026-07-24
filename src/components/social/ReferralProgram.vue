<template>
  <section class="referrals">
    <article class="daily"><div><strong>DAILY COINS</strong><p>Available once per UTC day.</p></div><button type="button" class="fc-control fc-control-primary" :disabled="!actions.claimDaily.enabled" :title="actions.claimDaily.reason" @click="claimDaily">{{ store.snapshot?.dailyBonus.claimable ? `Claim ${store.snapshot.dailyBonus.coins}` : 'Claimed' }}</button></article>
    <article class="license-progress"><header><Crown :size="18" /><strong>LICENSE REFERRALS</strong><span>{{ store.referral.qualifiedCount }}/{{ store.referral.licenseTarget }}</span></header><div class="bar"><div :style="{ width: `${Math.min(100, store.referral.qualifiedCount / store.referral.licenseTarget * 100)}%` }" /></div><p>Each direct invite qualifies after {{ ECONOMY.qualifiedReferralGenerations }} accepted generations. Both growers receive {{ ECONOMY.referralCoins }} coins on first activity.</p></article>
    <article class="link"><span>INVITE LINK</span><code>{{ store.referral.link || store.referral.code }}</code><button type="button" class="fc-control fc-control-primary" :disabled="!actions.shareReferral.enabled" :title="actions.shareReferral.reason" @click="share"><Share2 :size="14" />Share in Telegram</button></article>
    <div class="stats"><div><strong>{{ store.referral.count }}</strong><span>INVITED</span></div><div><strong>{{ store.referral.qualifiedCount }}</strong><span>QUALIFIED</span></div><div><strong>{{ store.license.active ? 'YES' : 'NO' }}</strong><span>LICENSE</span></div></div>
    <section class="invite-roster">
      <header>
        <strong>DIRECT INVITES</strong>
        <button type="button" class="fc-icon-button" :disabled="!actions.refreshSession.enabled" :title="actions.refreshSession.reason || 'Refresh invites'" aria-label="Refresh invites" @click="refresh(true)">
          <RefreshCw :size="15" :class="{ spinning: refreshing }" />
        </button>
      </header>
      <div v-if="store.referralInvites.length" class="invite-list">
        <div v-for="invite in store.referralInvites" :key="invite.id" class="invite-row">
          <img v-if="invite.photoUrl" :src="invite.photoUrl" alt="" referrerpolicy="no-referrer" />
          <span v-else class="invite-avatar">{{ invite.name.slice(0, 1).toUpperCase() }}</span>
          <div><strong>{{ invite.name }}</strong><small>{{ invite.username ? `@${invite.username}` : `${invite.acceptedGenerations} generations` }}</small></div>
          <span :class="{ qualified: invite.qualified }">{{ invite.qualified ? 'QUALIFIED' : `${invite.acceptedGenerations}/${ECONOMY.qualifiedReferralGenerations}` }}</span>
        </div>
      </div>
      <p v-else>{{ refreshing ? 'Refreshing…' : 'No direct invites yet.' }}</p>
      <small v-if="store.referral.count > store.referralInvites.length">Showing {{ store.referralInvites.length }} of {{ store.referral.count }}</small>
    </section>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Crown, RefreshCw, Share2 } from 'lucide-vue-next';
import { useStore } from '../../store/index.js'; import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { ECONOMY } from '../../contracts/economy.js';
const store=useStore(); const ui=useUiStore(); const claimingDaily=ref(false); const refreshing=ref(false);
const actions=computed(()=>projectAccountActions({busy:claimingDaily.value || refreshing.value,connected:store.authenticated,dailyClaimable:Boolean(store.snapshot?.dailyBonus.claimable),referralLinkAvailable:Boolean(store.referral.link),sharingAvailable:store.sharingAvailable}));
const claimDaily=async()=>{if(!actions.value.claimDaily.enabled)return;claimingDaily.value=true;try{const result=await store.gameAction('claimDaily');ui.addToast({type:'success',title:'Daily coins',message:`+${result.coins} coins.`});}catch(error){ui.addToast({type:'error',title:'Daily claim failed',message:error instanceof Error?error.message:'Claim unavailable.'});}finally{claimingDaily.value=false;}};
const share=()=>{if(!actions.value.shareReferral.enabled)return;try{store.shareReferral();}catch(error){ui.addToast({type:'error',title:'Share unavailable',message:error instanceof Error?error.message:'Telegram sharing unavailable.'});}};
const refresh=async(showError=false)=>{if(refreshing.value || !store.authenticated)return;refreshing.value=true;try{await store.refreshSession();}catch(error){if(showError)ui.addToast({type:'error',title:'Invites unavailable',message:error instanceof Error?error.message:'Could not refresh invites.'});}finally{refreshing.value=false;}};
onMounted(()=>{void refresh(false);});
</script>
<style scoped>
.referrals { @apply space-y-3; }.daily,.license-progress,.link { @apply rounded-2xl border border-glass-border bg-dark-900 p-4 shadow-surface; }.daily { @apply flex items-center justify-between gap-3; }.daily strong,.license-progress strong { @apply font-mono text-xs text-white; }.daily p,.license-progress p { @apply mt-1 text-[10px] leading-relaxed text-dark-400; }.daily button,.link button { @apply min-h-10 shrink-0 px-3 disabled:bg-dark-800 disabled:text-dark-500; }.license-progress { @apply border-orange-500/20; }.license-progress header { @apply flex items-center gap-2 text-orange-300; }.license-progress header span { @apply ml-auto font-mono text-xs text-white; }.bar { @apply mt-4 h-1.5 overflow-hidden rounded-full bg-dark-700; }.bar div { @apply h-full bg-orange-400; }.link span { @apply font-mono text-[8px] text-primary-300; }.link code { @apply my-3 block select-text break-all rounded-lg border border-glass-border bg-dark-950 p-3 text-[9px] text-dark-300; }.link button { @apply flex items-center gap-2; }.stats { @apply grid grid-cols-3 gap-2; }.stats div { @apply flex flex-col items-center rounded-xl border border-glass-border bg-dark-900 p-3; }.stats strong { @apply font-mono text-lg text-white; }.stats span { @apply text-[8px] text-dark-500; }
.invite-roster { @apply border-t border-glass-border pt-3; }.invite-roster > header { @apply mb-2 flex items-center justify-between; }.invite-roster > header strong { @apply font-mono text-[9px] text-dark-300; }.invite-roster > header button { @apply flex h-8 w-8 items-center justify-center; }.invite-roster > p,.invite-roster > small { @apply block py-3 text-center text-[9px] text-dark-500; }.invite-list { @apply divide-y divide-glass-border; }.invite-row { @apply grid min-h-12 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 py-2; }.invite-row img,.invite-avatar { @apply h-8 w-8 rounded-full object-cover; }.invite-avatar { @apply flex items-center justify-center bg-dark-700 font-mono text-[10px] text-white; }.invite-row > div { @apply min-w-0; }.invite-row > div strong,.invite-row > div small { @apply block truncate; }.invite-row > div strong { @apply text-[10px] text-white; }.invite-row > div small { @apply text-[8px] text-dark-500; }.invite-row > span:last-child { @apply font-mono text-[8px] text-dark-500; }.invite-row > span.qualified { @apply text-primary-300; }.spinning { @apply animate-spin; }
</style>
