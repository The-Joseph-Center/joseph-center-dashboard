import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createHead } from '@unhead/vue';
import OktaVue from '@okta/okta-vue';
import App from './App.vue';
import router from './router';
import { oktaAuth } from '@/lib/okta';
import './assets/styles/main.css';

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(createHead());
app.use(OktaVue, {
  oktaAuth,
  // Anything that needs auth funnels through here rather than each guard
  // deciding for itself how to start a login.
  onAuthRequired: () => {
    router.push('/login');
  },
});

app.mount('#app');

// Installable app: see public/sw.js for what it caches (only hashed bundles and
// the page shell — never API responses or tokens). Production only, so local
// development never serves a stale build.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Not being installable is no reason to break the dashboard.
    });
  });
}
