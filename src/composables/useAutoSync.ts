import { ref } from 'vue'
import { pb, pbUrlMissing } from '@/api/pocketbase'
import { db, switchUserDatabase } from '@/db'
import { countUnsynced } from '@/utils/outbox'
import { syncAll } from '@/sync/engine'
import { getSetting, SETTING_KEYS } from '@/utils/settings'

const DEFAULT_AUTO_SYNC_INTERVAL_S = 60
const MIN_AUTO_SYNC_INTERVAL_S = 5
const MAX_AUTO_SYNC_INTERVAL_S = 3600
const PENDING_POLL_MS = 10_000

export const online = ref(navigator.onLine)
export const syncing = ref(false)
export const lastSyncAt = ref<string | null>(null)
export const lastError = ref('')
export const pendingCount = ref(0)

let started = false
let autoSyncTimerId: ReturnType<typeof setInterval> | null = null
let currentIntervalS = DEFAULT_AUTO_SYNC_INTERVAL_S

export async function refreshPending() {
  pendingCount.value = await countUnsynced()
}

/** Полный цикл push+pull (ручная кнопка, online-событие). */
export async function runSync(): Promise<{
  pushed: number
  pulled: number
  failed: number
  conflicted: number
} | null> {
  if (syncing.value || pbUrlMissing || !navigator.onLine || !pb.authStore.isValid) return null
  syncing.value = true
  try {
    const result = await syncAll()
    lastSyncAt.value = new Date().toISOString()
    lastError.value =
      result.failed || result.conflicted
        ? `Ошибок: ${result.failed}; конфликтов: ${result.conflicted}. Откройте очередь синхронизации.`
        : ''
    return result
  } catch (e: any) {
    lastError.value = e?.message || 'Ошибка синхронизации'
    console.warn('[sync] ошибка:', e)
    return null
  } finally {
    syncing.value = false
    await refreshPending()
  }
}

/** Тихий авто-синк: только при наличии pending-изменений. */
async function autoSync(reason: string) {
  if (!navigator.onLine || !pb.authStore.isValid || syncing.value) return
  const pending = await db.outbox.where('status').equals('pending').count()
  if (pending === 0) return
  console.info(`[auto-sync] запуск (${reason}), pending: ${pending}`)
  await runSync()
}

/** Читает интервал из настроек и пересоздаёт таймер. */
export async function applyAutoSyncInterval(): Promise<void> {
  try {
    const raw = await getSetting(
      SETTING_KEYS.AUTO_SYNC_INTERVAL,
      String(DEFAULT_AUTO_SYNC_INTERVAL_S)
    )
    const parsed = parseInt(raw, 10)
    currentIntervalS =
      parsed >= MIN_AUTO_SYNC_INTERVAL_S && parsed <= MAX_AUTO_SYNC_INTERVAL_S
        ? parsed
        : DEFAULT_AUTO_SYNC_INTERVAL_S
  } catch {
    currentIntervalS = DEFAULT_AUTO_SYNC_INTERVAL_S
  }

  if (autoSyncTimerId !== null) {
    clearInterval(autoSyncTimerId)
    autoSyncTimerId = null
  }
  if (started) {
    autoSyncTimerId = setInterval(() => autoSync('interval'), currentIntervalS * 1000)
  }
}

export function startAutoSync() {
  if (started) return
  started = true

  window.addEventListener('online', () => {
    online.value = true
    runSync()
  })
  window.addEventListener('offline', () => {
    online.value = false
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') autoSync('visible')
  })

  window.addEventListener('pagehide', () => {
    autoSync('pagehide')
  })

  // Таймер авто-синка — с интервалом из настроек (пересоздаётся при смене).
  applyAutoSyncInterval().catch((e) => console.warn('[auto-sync] не удалось загрузить интервал', e))

  setInterval(refreshPending, PENDING_POLL_MS)

  pb.authStore.onChange(async () => {
    await switchUserDatabase(pb.authStore.model?.id || null)
    if (pb.authStore.isValid) {
      await applyAutoSyncInterval()
      await runSync()
    }
  })

  refreshPending()
}
