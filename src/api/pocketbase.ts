import PocketBase from 'pocketbase'
import { switchUserDatabase } from '@/db'

const configuredUrl = (import.meta.env.VITE_PB_URL || '').trim()

/** true, если VITE_PB_URL не задан — сетевые функции будут недоступны. */
export const pbUrlMissing = !configuredUrl

export const pb = new PocketBase(configuredUrl || 'http://localhost:8090')
pb.autoCancellation(false)

pb.authStore.loadFromCookie(document.cookie)
void switchUserDatabase(pb.authStore.model?.id || null)
pb.authStore.onChange(() => {
  void switchUserDatabase(pb.authStore.model?.id || null)
  document.cookie = pb.authStore.exportToCookie({
  httpOnly: false,
  secure: location.protocol === 'https:',
  sameSite: 'strict',
  })
})
