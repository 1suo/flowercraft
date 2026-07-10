import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { init, swipeBehavior } from '@telegram-apps/sdk-vue';

import App from './App.vue'
import './assets/tailwind.css'

const app = createApp(App);
const pinia = createPinia();

try {
  init();
  if (swipeBehavior.mount.isAvailable()) swipeBehavior.mount();
  if (swipeBehavior.disableVertical.isAvailable()) swipeBehavior.disableVertical();
} catch {
  // The app renders an explicit Telegram authentication requirement outside Mini Apps.
}

app.use(pinia);
app.mount('#app');
