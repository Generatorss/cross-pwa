import PocketBase from 'pocketbase'
import { switchUserDatabase } from '@/db'

const configuredUrl = (import.meta.env.VITE_PB_URL || '').trim()

/** true, если VITE_PB_URL не задан — сетевые функции будут недоступны. */
export const pbUrlMissing = !configuredUrl

export const pb = new PocketBase(configuredUrl || 'http://localhost:8090')
pb.autoCancellation(false)

pb.authStore.loadFromCookie(document.cookie)

// ИСПРАВЛЕНИЕ: обрабатываем возможные ошибки переключения БД при инициализации
switchUserDatabase(pb.authStore.model?.id || null).catch((err) => {
  console.error('Ошибка переключения базы данных пользователя:', err)
})

pb.authStore.onChange(() => {
  // ИСПРАВЛЕНИЕ: обрабатываем возможные ошибки переключения БД при смене авторизации
  switchUserDatabase(pb.authStore.model?.id || null).catch((err) => {
    console.error('Ошибка переключения базы данных при смене авторизации:', err)
  })
  
  document.cookie = pb.authStore.exportToCookie({
    httpOnly: false,
    secure: location.protocol === 'https:',
    sameSite: 'strict',
  })
})