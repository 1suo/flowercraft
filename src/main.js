import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { init } from '@telegram-apps/sdk-vue';

import App from './App.vue'
import './assets/tailwind.css'

// init();
const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.mount('#app');
