<template>
  <section class="notifications">
    <div class="heading"><span>{{ unread.length ? `${unread.length} unread` : 'All read' }}</span><button v-if="unread.length" type="button" :disabled="!actions.markNotifications.enabled" :title="actions.markNotifications.reason" @click="markAll">Mark all read</button></div>
    <p v-if="store.notificationsError" class="error">{{ store.notificationsError }} <button type="button" :disabled="!actions.loadNotifications.enabled" :title="actions.loadNotifications.reason" @click="load">Retry</button></p>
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
.notifications { @apply space-y-2; }.heading { @apply flex min-h-10 items-center justify-between px-2; }.heading span { @apply font-mono text-[9px] text-dark-400; }.heading button { @apply min-h-9 rounded-lg px-2 font-mono text-[9px] text-primary-300; }.notifications article { @apply rounded-xl border border-glass-border bg-dark-900 p-3 opacity-70; }.notifications article.unread { @apply border-primary-500/25 bg-primary-900/20 opacity-100; }.notifications article span { @apply font-mono text-[7px] uppercase text-primary-300; }.notifications article strong { @apply mt-1 block font-mono text-xs text-white; }.notifications article p { @apply mt-1 text-[10px] leading-relaxed text-dark-300; }.notifications article time { @apply mt-2 block text-[8px] text-dark-500; }.empty { @apply py-12 text-center text-xs text-dark-500; }
.error { @apply flex items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-950/35 p-3 text-xs text-red-200; }.error button { @apply min-h-9 rounded-lg border border-red-500/20 bg-red-950/50 px-3 font-mono text-[9px] disabled:opacity-40; }
</style>
