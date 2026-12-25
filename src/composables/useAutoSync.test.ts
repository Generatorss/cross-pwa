import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// useAutoSync.ts импортирует '@/api/pocketbase', '@/db', '@/utils/outbox', '@/sync/engine'
// и '@/utils/settings' — все внешние границы мокаем. Ref/computed Vue — настоящие.
type AuthModel = { id?: string; email?: string } | null
type SyncResult = { pushed: number; pulled: number; failed: number; conflicted: number }

const h = vi.hoisted(() => {
  const authStore = {
    isValid: false,
    model: null as AuthModel,
    onChange: vi.fn<(callback: () => void | Promise<void>) => void>(),
  }
  const pb = { authStore }
  const flags = { pbUrlMissing: false }
  const countUnsynced = vi.fn<() => Promise<number>>()
  const syncAll = vi.fn<() => Promise<SyncResult>>()
  const getSetting = vi.fn<(key: string, defaultValue?: string) => Promise<string>>()
  const switchUserDatabase = vi.fn<(userId: string | null | undefined) => Promise<void>>()
  const outboxCount = vi.fn<() => Promise<number>>()
  const outboxEquals = vi.fn((_value: string) => ({ count: outboxCount }))
  const outboxWhere = vi.fn((_field: string) => ({ equals: outboxEquals }))
  const db = { outbox: { where: outboxWhere } }
  return {
    authStore,
    pb,
    flags,
    countUnsynced,
    syncAll,
    getSetting,
    switchUserDatabase,
    outboxCount,
    outboxEquals,
    outboxWhere,
    db,
  }
})

vi.mock('@/api/pocketbase', () => ({
  pb: h.pb,
  get pbUrlMissing() {
    return h.flags.pbUrlMissing
  },
}))

vi.mock('@/db', () => ({ db: h.db, switchUserDatabase: h.switchUserDatabase }))
vi.mock('@/utils/outbox', () => ({ countUnsynced: h.countUnsynced }))
vi.mock('@/sync/engine', () => ({ syncAll: h.syncAll }))
vi.mock('@/utils/settings', () => ({
  getSetting: h.getSetting,
  SETTING_KEYS: {
    ORGANIZATION: 'organization',
    AUTO_SYNC_INTERVAL: 'auto_sync_interval',
  },
}))

type ListenerMap = Record<string, Array<() => void>>
type AutoSyncModule = typeof import('./useAutoSync')

const NOW = '2026-03-01T12:00:00.000Z'
let mod: AutoSyncModule
let navOnline = true
let visibilityState: DocumentVisibilityState = 'visible'
let windowListeners: ListenerMap = {}
let documentListeners: ListenerMap = {}

async function flushPromises(turns = 12) {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

function fireWindow(type: string) {
  for (const listener of windowListeners[type] ?? []) listener()
}

function fireDocument(type: string) {
  for (const listener of documentListeners[type] ?? []) listener()
}

function getChangeHandler(): () => void | Promise<void> {
  const calls = h.authStore.onChange.mock.calls
  const handler = calls[calls.length - 1]?.[0]
  if (!handler) throw new Error('onChange-обработчик не зарегистрирован')
  return handler
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
  vi.setSystemTime(new Date(NOW))

  h.authStore.isValid = false
  h.authStore.model = null
  h.authStore.onChange.mockReset().mockReturnValue(undefined)
  h.flags.pbUrlMissing = false

  h.countUnsynced.mockReset().mockResolvedValue(0)
  h.syncAll.mockReset().mockResolvedValue({ pushed: 0, pulled: 0, failed: 0, conflicted: 0 })
  h.getSetting.mockReset().mockResolvedValue('60')
  h.switchUserDatabase.mockReset().mockResolvedValue(undefined)
  h.outboxCount.mockReset().mockResolvedValue(0)
  h.outboxWhere.mockClear()
  h.outboxEquals.mockClear()

  navOnline = true
  visibilityState = 'visible'
  windowListeners = {}
  documentListeners = {}

  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => navOnline)
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibilityState)
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
    if (listener) (windowListeners[type] ??= []).push(listener as unknown as () => void)
  })
  vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => {
    if (listener) (documentListeners[type] ??= []).push(listener as unknown as () => void)
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)

  vi.resetModules()
  mod = await import('./useAutoSync')
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useAutoSync: начальное состояние и refreshPending', () => {
  it('начальные refs: online=true, syncing=false, lastSyncAt=null, lastError="", pendingCount=0', () => {
    expect(mod.online.value).toBe(true)
    expect(mod.syncing.value).toBe(false)
    expect(mod.lastSyncAt.value).toBeNull()
    expect(mod.lastError.value).toBe('')
    expect(mod.pendingCount.value).toBe(0)
  })

  it('online повторяет navigator.onLine = false на момент импорта', async () => {
    navOnline = false
    vi.resetModules()
    const offlineMod = await import('./useAutoSync')
    expect(offlineMod.online.value).toBe(false)
  })

  it('refreshPending обновляет pendingCount значением countUnsynced', async () => {
    h.countUnsynced.mockResolvedValue(7)
    await mod.refreshPending()
    expect(mod.pendingCount.value).toBe(7)
    expect(h.countUnsynced).toHaveBeenCalledTimes(1)
  })

  it('ошибка countUnsynced пробрасывается и не меняет pendingCount', async () => {
    mod.pendingCount.value = 5
    h.countUnsynced.mockRejectedValue(new Error('db fail'))
    await expect(mod.refreshPending()).rejects.toThrow('db fail')
    expect(mod.pendingCount.value).toBe(5)
  })
})

describe('useAutoSync: runSync', () => {
  it('успешный: возвращает результат, ставит lastSyncAt, очищает lastError, обновляет pendingCount', async () => {
    h.authStore.isValid = true
    const result: SyncResult = { pushed: 2, pulled: 3, failed: 0, conflicted: 0 }
    h.syncAll.mockResolvedValue(result)
    h.countUnsynced.mockResolvedValue(4)

    const actual = await mod.runSync()

    expect(actual).toBe(result)
    expect(h.syncAll).toHaveBeenCalledTimes(1)
    expect(mod.syncing.value).toBe(false)
    expect(mod.lastSyncAt.value).toBe(new Date().toISOString())
    expect(mod.lastError.value).toBe('')
    expect(mod.pendingCount.value).toBe(4)
    expect(h.countUnsynced).toHaveBeenCalledTimes(1)
  })

  it('failed/conflicted формируют текст lastError', async () => {
    h.authStore.isValid = true
    const result: SyncResult = { pushed: 1, pulled: 2, failed: 3, conflicted: 4 }
    h.syncAll.mockResolvedValue(result)

    await expect(mod.runSync()).resolves.toEqual(result)
    expect(mod.lastError.value).toBe(
      'Ошибок: 3; конфликтов: 4. Откройте очередь синхронизации.'
    )
  })

  it('ошибка syncAll: возвращает null, пишет lastError, console.warn, сбрасывает syncing', async () => {
    h.authStore.isValid = true
    h.syncAll.mockRejectedValue(new Error('сеть упала'))
    h.countUnsynced.mockResolvedValue(2)

    await expect(mod.runSync()).resolves.toBeNull()

    expect(mod.lastError.value).toBe('сеть упала')
    expect(mod.lastSyncAt.value).toBeNull()
    expect(mod.syncing.value).toBe(false)
    expect(console.warn).toHaveBeenCalled()
    expect(mod.pendingCount.value).toBe(2)
    expect(h.countUnsynced).toHaveBeenCalledTimes(1)
  })

  it('reject без message: lastError = "Ошибка синхронизации"', async () => {
    h.authStore.isValid = true
    h.syncAll.mockRejectedValue('boom')

    await expect(mod.runSync()).resolves.toBeNull()
    expect(mod.lastError.value).toBe('Ошибка синхронизации')
  })

  it('возвращает null без syncAll при pbUrlMissing', async () => {
    h.authStore.isValid = true
    h.flags.pbUrlMissing = true

    expect(await mod.runSync()).toBeNull()
    expect(h.syncAll).not.toHaveBeenCalled()
    expect(h.countUnsynced).not.toHaveBeenCalled()
    expect(mod.syncing.value).toBe(false)
  })

  it('возвращает null без syncAll, если navigator.onLine = false', async () => {
    h.authStore.isValid = true
    navOnline = false

    expect(await mod.runSync()).toBeNull()
    expect(h.syncAll).not.toHaveBeenCalled()
    expect(h.countUnsynced).not.toHaveBeenCalled()
  })

  it('возвращает null без syncAll при невалидной авторизации', async () => {
    h.authStore.isValid = false

    expect(await mod.runSync()).toBeNull()
    expect(h.syncAll).not.toHaveBeenCalled()
    expect(mod.syncing.value).toBe(false)
  })

  it('возвращает null без syncAll, если syncing.value уже true', async () => {
    h.authStore.isValid = true
    mod.syncing.value = true

    expect(await mod.runSync()).toBeNull()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('во время выполнения syncing=true, второй вызов возвращает null, syncAll вызывается один раз', async () => {
    h.authStore.isValid = true
    const result: SyncResult = { pushed: 0, pulled: 0, failed: 0, conflicted: 0 }
    let resolveSync: ((value: SyncResult) => void) | undefined
    h.syncAll.mockImplementation(
      () =>
        new Promise<SyncResult>((resolve) => {
          resolveSync = resolve
        })
    )

    const first = mod.runSync()
    await flushPromises()
    expect(mod.syncing.value).toBe(true)
    expect(h.syncAll).toHaveBeenCalledTimes(1)

    await expect(mod.runSync()).resolves.toBeNull()
    expect(h.syncAll).toHaveBeenCalledTimes(1)

    resolveSync?.(result)
    await expect(first).resolves.toBe(result)
    expect(mod.syncing.value).toBe(false)
  })
})

describe('useAutoSync: startAutoSync и события', () => {
  it('регистрирует onChange и слушатели, читает интервал и обновляет pendingCount', async () => {
    mod.startAutoSync()
    await flushPromises()

    expect(h.authStore.onChange).toHaveBeenCalledTimes(1)
    expect(windowListeners.online).toHaveLength(1)
    expect(windowListeners.offline).toHaveLength(1)
    expect(windowListeners.pagehide).toHaveLength(1)
    expect(documentListeners.visibilitychange).toHaveLength(1)
    expect(h.getSetting).toHaveBeenCalledWith('auto_sync_interval', '60')
    expect(h.countUnsynced).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(2)
  })

  it('идемпотентен: повторный вызов не регистрирует обработчики и таймеры заново', async () => {
    mod.startAutoSync()
    mod.startAutoSync()
    await flushPromises()

    expect(h.authStore.onChange).toHaveBeenCalledTimes(1)
    expect(windowListeners.online).toHaveLength(1)
    expect(documentListeners.visibilitychange).toHaveLength(1)
    expect(h.getSetting).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(2)
  })

  it('offline/online меняют online.value; online запускает runSync', async () => {
    h.authStore.isValid = true
    mod.startAutoSync()
    await flushPromises()
    expect(h.syncAll).not.toHaveBeenCalled()

    navOnline = false
    fireWindow('offline')
    expect(mod.online.value).toBe(false)
    expect(h.syncAll).not.toHaveBeenCalled()

    navOnline = true
    fireWindow('online')
    expect(mod.online.value).toBe(true)
    await flushPromises()
    expect(h.syncAll).toHaveBeenCalledTimes(1)
  })

  it('pagehide запускает autoSync при pending > 0', async () => {
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(2)
    mod.startAutoSync()
    await flushPromises()
    expect(h.syncAll).not.toHaveBeenCalled()

    fireWindow('pagehide')
    await flushPromises()

    expect(h.outboxWhere).toHaveBeenCalledWith('status')
    expect(h.outboxEquals).toHaveBeenCalledWith('pending')
    expect(h.syncAll).toHaveBeenCalledTimes(1)
    expect(console.info).toHaveBeenCalledWith('[auto-sync] запуск (pagehide), pending: 2')
  })

  it('visibilitychange (visible) запускает autoSync при pending > 0', async () => {
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(1)
    mod.startAutoSync()
    await flushPromises()

    fireDocument('visibilitychange')
    await flushPromises()

    expect(h.syncAll).toHaveBeenCalledTimes(1)
    expect(console.info).toHaveBeenCalledWith('[auto-sync] запуск (visible), pending: 1')
  })

  it('visibilitychange (hidden) не запускает autoSync', async () => {
    visibilityState = 'hidden'
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(1)
    mod.startAutoSync()
    await flushPromises()

    fireDocument('visibilitychange')
    await flushPromises()

    expect(h.outboxWhere).not.toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('autoSync не запускается при pending = 0 (syncAll и console.info не вызываются)', async () => {
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(0)
    mod.startAutoSync()
    await flushPromises()

    fireWindow('pagehide')
    await flushPromises()

    expect(h.outboxWhere).toHaveBeenCalledWith('status')
    expect(h.outboxCount).toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
    expect(console.info).not.toHaveBeenCalled()
  })

  it('autoSync не запускается без сети (navigator.onLine = false)', async () => {
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(3)
    mod.startAutoSync()
    await flushPromises()

    navOnline = false
    fireWindow('offline')
    fireWindow('pagehide')
    await flushPromises()

    expect(h.outboxWhere).not.toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('autoSync не запускается при невалидной авторизации', async () => {
    h.authStore.isValid = false
    h.outboxCount.mockResolvedValue(3)
    mod.startAutoSync()
    await flushPromises()

    fireWindow('pagehide')
    await flushPromises()

    expect(h.outboxWhere).not.toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('autoSync не запускается, если syncing.value = true', async () => {
    h.authStore.isValid = true
    h.outboxCount.mockResolvedValue(3)
    mod.startAutoSync()
    await flushPromises()
    mod.syncing.value = true

    fireWindow('pagehide')
    await flushPromises()

    expect(h.outboxWhere).not.toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('onChange при валидной сессии: switchUserDatabase(id), чтение интервала и runSync', async () => {
    mod.startAutoSync()
    await flushPromises()
    h.getSetting.mockClear()
    h.syncAll.mockClear()
    h.switchUserDatabase.mockClear()

    h.authStore.isValid = true
    h.authStore.model = { id: 'user-1' }
    await getChangeHandler()()
    await flushPromises()

    expect(h.switchUserDatabase).toHaveBeenCalledWith('user-1')
    expect(h.getSetting).toHaveBeenCalledWith('auto_sync_interval', '60')
    expect(h.syncAll).toHaveBeenCalledTimes(1)
  })

  it('onChange при невалидной сессии: только switchUserDatabase(null), без синхронизации', async () => {
    mod.startAutoSync()
    await flushPromises()
    h.getSetting.mockClear()
    h.syncAll.mockClear()
    h.switchUserDatabase.mockClear()

    h.authStore.isValid = false
    h.authStore.model = null
    await getChangeHandler()()
    await flushPromises()

    expect(h.switchUserDatabase).toHaveBeenCalledWith(null)
    expect(h.getSetting).not.toHaveBeenCalled()
    expect(h.syncAll).not.toHaveBeenCalled()
  })

  it('ошибка getSetting при старте проглатывается: fallback 60 с, без console.warn', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const error = new Error('нет настроек')
    h.getSetting.mockRejectedValue(error)

    mod.startAutoSync()
    await flushPromises()

    // applyAutoSyncInterval сам ловит ошибку getSetting и берёт интервал по умолчанию
    expect(console.warn).not.toHaveBeenCalled()
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000)
    expect(vi.getTimerCount()).toBe(2)
  })

  it('таймер refreshPending каждые 10 секунд обновляет pendingCount', async () => {
    h.countUnsynced.mockResolvedValue(2)
    mod.startAutoSync()
    await flushPromises()
    expect(mod.pendingCount.value).toBe(2)
    expect(h.countUnsynced).toHaveBeenCalledTimes(1)

    h.countUnsynced.mockResolvedValue(5)
    await vi.advanceTimersByTimeAsync(10_000)
    await flushPromises()

    expect(h.countUnsynced.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(mod.pendingCount.value).toBe(5)
  })
})

describe('useAutoSync: applyAutoSyncInterval', () => {
  it('без startAutoSync читает настройку, но не создаёт таймеров', async () => {
    await mod.applyAutoSyncInterval()

    expect(h.getSetting).toHaveBeenCalledWith('auto_sync_interval', '60')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('нижняя граница 5 с: авто-синк срабатывает на 5000 мс, не раньше', async () => {
    h.authStore.isValid = true
    h.getSetting.mockResolvedValue('5')
    h.outboxCount.mockResolvedValue(1)
    mod.startAutoSync()
    await flushPromises()
    expect(h.syncAll).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(4_999)
    await flushPromises()
    expect(h.syncAll).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(h.syncAll).toHaveBeenCalledTimes(1)
  })

  it('значение ниже минимума (4) даёт fallback 60 с', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    h.getSetting.mockResolvedValue('4')

    mod.startAutoSync()
    await flushPromises()

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000)
    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 4_000)
  })

  it('значение выше максимума (3601) даёт fallback 60 с', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    h.getSetting.mockResolvedValue('3601')

    mod.startAutoSync()
    await flushPromises()

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000)
    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 3_601_000)
  })

  it('верхняя граница 3600 с допустима', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    h.getSetting.mockResolvedValue('3600')

    mod.startAutoSync()
    await flushPromises()

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 3_600_000)
  })

  it('нечисловая настройка даёт fallback 60 с', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    h.getSetting.mockResolvedValue('abc')

    mod.startAutoSync()
    await flushPromises()

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000)
  })

  it('повторный вызов пересоздаёт таймер с новым интервалом', async () => {
    mod.startAutoSync()
    await flushPromises()
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')

    h.getSetting.mockResolvedValue('120')
    await mod.applyAutoSyncInterval()
    await flushPromises()

    expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
    expect(setIntervalSpy).toHaveBeenCalledTimes(1)
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 120_000)
  })
})
