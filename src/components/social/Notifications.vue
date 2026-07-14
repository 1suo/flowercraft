<template>
  <section class="notifications">
    <div class="heading"><h2>NOTIFICATIONS</h2><button v-if="unread.length" :disabled="!actions.markNotifications.enabled" :title="actions.markNotifications.reason" @click="markAll">MARK READ</button></div>
    <p v-if="store.notificationsError" class="error">{{ store.notificationsError }} <button :disabled="!actions.loadNotifications.enabled" :title="actions.loadNotifications.reason" @click="load">RETRY</button></p>
    <article v-for="item in store.notifications" :key="item.id" :class="{ unread: !item.read }"><span>{{ item.type }}</span><strong>{{ item.title }}</strong><p>{{ item.message }}</p><time>{{ new Date(item.createdAt).toLocaleString() }}</time></article>
    <p v-if="store.notificationsLoading && !store.notifications.length" class="empty">Loading notifications…</p>
    <p v-else-if="!store.notificationsError && !store.notifications.length" class="empty">No notifications yet.</p>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'; import { useStore } from '../../store/index.js'; import { useUiStore } from '../../store/uiStore'; import { projectAccountActions } from '../../contracts/actionState.js';
const store=useStore(); const ui=useUiStore(); const marking=ref(false); const unread=computed(()=>store.notifications.filter(item=>!item.read));
const actions=computed(()=>projectAccountActions({busy:marking.value || store.notificationsLoading,connected:store.authenticated,unreadCount:unread.value.length}));
const markAll=async()=>{if(!actions.value.markNotifications.enabled)return;marking.value=true;try{await store.markNotificationsRead(unread.value.map(item=>item.id));}catch(error){ui.addToast({type:'error',title:'Notifications unavailable',message:error instanceof Error?error.message:'Could not mark notifications read.'});}finally{marking.value=false;}};
const load=async()=>{if(!actions.value.loadNotifications.enabled)return;try{await store.fetchNotifications(1);}catch(error){ui.addToast({type:'error',title:'Inbox unavailable',message:error instanceof Error?error.message:'Could not load notifications.'});}};
onMounted(()=>{if(!store.notifications.length && !store.notificationsLoading)load();});
</script>
<style scoped>
.notifications { @apply space-y-2; }.heading { @apply flex items-center justify-between p-2; }.heading h2 { @apply font-mono text-xs text-white; }.heading button { @apply font-mono text-[8px] text-primary-400; }.notifications article { @apply rounded-xl border border-white/5 bg-white/[.03] p-3 opacity-70; }.notifications article.unread { @apply border-primary-500/20 bg-primary-500/5 opacity-100; }.notifications article span { @apply font-mono text-[7px] uppercase text-primary-400; }.notifications article strong { @apply mt-1 block font-mono text-xs text-white; }.notifications article p { @apply mt-1 text-[10px] text-dark-400; }.notifications article time { @apply mt-2 block text-[8px] text-dark-600; }.empty { @apply py-12 text-center text-xs text-dark-500; }
.error { @apply flex items-center justify-between rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-300; }.error button { @apply rounded-lg bg-red-500/20 px-3 py-2 font-mono text-[9px] disabled:opacity-40; }
</style>
