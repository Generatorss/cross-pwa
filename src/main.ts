import { createApp } from 'vue'
import App from './App.vue'
import './assets/theme.css'
import './assets/global.css'
import './assets/responsive.css'
import router from './router'
import { pb } from '@/api/pocketbase'
import { switchUserDatabase } from '@/db'

// Do not mount views until the account-specific offline store is selected.
await switchUserDatabase(pb.authStore.model?.id || null)
// Remove the authenticated API cache created by earlier app versions.
if ('caches' in window) {
  const clearLegacyApiCache = () => void window.caches.delete('pocketbase-api')
  clearLegacyApiCache()
  navigator.serviceWorker?.addEventListener('controllerchange', clearLegacyApiCache)
}

const app = createApp(App)
app.use(router)
app.mount('#app')
