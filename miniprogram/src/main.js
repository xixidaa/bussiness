// #ifdef H5
import { monitorAccount } from '../../shared/browser-account.js';
// #endif
import { createSSRApp } from 'vue';
import App from './App.vue';

export function createApp() {
  // #ifdef H5
  monitorAccount();
  // #endif
  const app = createSSRApp(App);
  return { app };
}
