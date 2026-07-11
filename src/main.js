import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { init, postEvent } from '@telegram-apps/sdk-vue';

import App from './App.vue'
import './assets/tailwind.css'

const app = createApp(App);
const pinia = createPinia();

try {
  init();
  // Tell Telegram not to claim vertical gestures without mounting the SDK's
  // swipe dispatcher, which otherwise competes with Three.js pointer controls.
  postEvent('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
} catch {
  // The app renders an explicit Telegram authentication requirement outside Mini Apps.
}

app.use(pinia);
app.mount('#app');
