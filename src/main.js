import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { swipeBehavior } from '@telegram-apps/sdk-vue';

import App from './App.vue'
import './assets/tailwind.css'

const app = createApp(App);
const pinia = createPinia();

if (swipeBehavior.mount.isAvailable()) {
  swipeBehavior.mount();
}
if (swipeBehavior.disableVertical.isAvailable()) {
  swipeBehavior.disableVertical();
}

app.use(pinia);
app.mount('#app');
