<template>
  <section class="notifications">
    <div class="heading"><h2>NOTIFICATIONS</h2><button v-if="unread.length" @click="markAll">MARK READ</button></div>
    <article v-for="item in store.notifications" :key="item.id" :class="{ unread: !item.read }"><span>{{ item.type }}</span><strong>{{ item.title }}</strong><p>{{ item.message }}</p><time>{{ new Date(item.createdAt).toLocaleString() }}</time></article>
    <p v-if="!store.notifications.length" class="empty">No notifications yet.</p>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted } from 'vue'; import { useStore } from '../../store/index.js';
const store=useStore(); const unread=computed(()=>store.notifications.filter(item=>!item.read)); const markAll=()=>store.markNotificationsRead(unread.value.map(item=>item.id)); onMounted(()=>store.fetchNotifications(1));
</script>
<style scoped>
.notifications { @apply space-y-2; }.heading { @apply flex items-center justify-between p-2; }.heading h2 { @apply font-mono text-xs text-white; }.heading button { @apply font-mono text-[8px] text-primary-400; }.notifications article { @apply rounded-xl border border-white/5 bg-white/[.03] p-3 opacity-70; }.notifications article.unread { @apply border-primary-500/20 bg-primary-500/5 opacity-100; }.notifications article span { @apply font-mono text-[7px] uppercase text-primary-400; }.notifications article strong { @apply mt-1 block font-mono text-xs text-white; }.notifications article p { @apply mt-1 text-[10px] text-dark-400; }.notifications article time { @apply mt-2 block text-[8px] text-dark-600; }.empty { @apply py-12 text-center text-xs text-dark-500; }
</style>
