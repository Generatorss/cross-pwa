import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// settings.ts импортирует '@/db', поэтому мок обязателен — иначе резолвинг падает.
// Также мокаем outbox (запись в Dexie + очередь синхронизации) и генератор id:
// здесь проверяется логика getSetting/setSetting, а не реальная запись в базу.
type SettingRow = {
  id: string
  key: string
  value?: string | null
  updated?: string
  created?: string
}

const fakes = vi.hoisted(() => {
  let seq = 0
  const settings: SettingRow[] = []
  const saveCreate = vi.fn(async (_collection: string, record: SettingRow) => {
    settings.push(record)
  })
  const saveUpdate = vi.fn(async (_collection: string, id: string, patch: Partial<SettingRow>) => {
    const row = settings.find((item) => item.id === id)
    if (row) Object.assign(row, patch)
  })
  const generatePbId = vi.fn(() => `id-${++seq}`)
  const reset = () => {
    settings.length = 0
    seq = 0
  }
  return { settings, saveCreate, saveUpdate, generatePbId, reset }
})

vi.mock('@/db', () => ({
  db: {
    settings: {
      where: (field: string) => ({
        equals: (value: string) => ({
          first: async () =>
            fakes.settings.find((row) => row[field as keyof SettingRow] === value),
        }),
      }),
    },
  },
}))

vi.mock('@/utils/id', () => ({ generatePbId: fakes.generatePbId }))
vi.mock('@/utils/outbox', () => ({
  saveCreate: fakes.saveCreate,
  saveUpdate: fakes.saveUpdate,
}))

import { getSetting, setSetting, SETTING_KEYS } from './settings'

const NOW = '2026-03-01T12:00:00.000Z'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(NOW))
  vi.clearAllMocks()
  fakes.reset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SETTING_KEYS: известные ключи настроек', () => {
  it('содержит ключи organization и auto_sync_interval', () => {
    expect(SETTING_KEYS.ORGANIZATION).toBe('organization')
    expect(SETTING_KEYS.AUTO_SYNC_INTERVAL).toBe('auto_sync_interval')
  })
})

describe('getSetting: чтение и fallback', () => {
  it('возвращает defaultValue, если настройка не задана', async () => {
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('ООО Ромашка')
  })

  it('без defaultValue и без записи возвращает пустую строку', async () => {
    expect(await getSetting('organization')).toBe('')
  })

  it('возвращает сохранённое значение, а не defaultValue', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization', value: 'ООО Вектор' })
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('ООО Вектор')
  })

  it('сохранённая пустая строка — это значение, а не повод для fallback', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization', value: '' })
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('')
  })

  it('не подставляет значение строки с другим ключом', async () => {
    fakes.settings.push({ id: 'row-1', key: 'auto_sync_interval', value: '30' })
    expect(await getSetting('organization', 'не задано')).toBe('не задано')
  })

  it('null в value трактуется как отсутствие значения — возвращается defaultValue', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization', value: null })
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('ООО Ромашка')
  })

  it('undefined в value трактуется как отсутствие значения — возвращается defaultValue', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization' })
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('ООО Ромашка')
  })

  it('значение из пробелов возвращается как есть — это не пустая строка', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization', value: '   ' })
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('   ')
  })
})

describe('setSetting: создание новой настройки', () => {
  it('вызывает saveCreate с id, полным record, payload и временем now', async () => {
    await setSetting('organization', 'ООО Ромашка')
    expect(fakes.generatePbId).toHaveBeenCalledTimes(1)
    expect(fakes.saveUpdate).not.toHaveBeenCalled()
    expect(fakes.saveCreate).toHaveBeenCalledTimes(1)
    expect(fakes.saveCreate).toHaveBeenCalledWith(
      'settings',
      {
        id: 'id-1',
        key: 'organization',
        value: 'ООО Ромашка',
        updated: NOW,
        created: NOW,
      },
      {
        id: 'id-1',
        key: 'organization',
        value: 'ООО Ромашка',
        updated: NOW,
      },
      NOW
    )
  })

  it('запись значения делает его доступным для чтения', async () => {
    await setSetting('organization', 'ООО Вектор')
    expect(await getSetting('organization')).toBe('ООО Вектор')
  })

  it('пустая строка сохраняется как значение и читается обратно', async () => {
    await setSetting('organization', '')
    expect(fakes.saveCreate).toHaveBeenCalledTimes(1)
    expect(await getSetting('organization', 'ООО Ромашка')).toBe('')
  })

  it('строки двух разных ключей SETTING_KEYS не мешают друг другу', async () => {
    await setSetting(SETTING_KEYS.ORGANIZATION, 'ООО Ромашка')
    await setSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL, '60')
    expect(await getSetting(SETTING_KEYS.ORGANIZATION)).toBe('ООО Ромашка')
    expect(await getSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL)).toBe('60')
    expect(fakes.saveCreate).toHaveBeenCalledTimes(2)
    expect(fakes.saveCreate.mock.calls.map((call) => call[1].key)).toEqual([
      'organization',
      'auto_sync_interval',
    ])
  })
})

describe('setSetting: обновление существующей настройки', () => {
  it('вызывает saveUpdate для существующей записи и не создаёт новую', async () => {
    fakes.settings.push({
      id: 'row-1',
      key: 'organization',
      value: 'Старое',
      created: '2025-01-01T00:00:00.000Z',
    })
    await setSetting('organization', 'Новое')
    expect(fakes.saveUpdate).toHaveBeenCalledTimes(1)
    expect(fakes.saveUpdate).toHaveBeenCalledWith(
      'settings',
      'row-1',
      { value: 'Новое', updated: NOW },
      NOW
    )
    expect(fakes.saveCreate).not.toHaveBeenCalled()
    expect(fakes.generatePbId).not.toHaveBeenCalled()
  })

  it('повторная запись меняет значение, а чтение возвращает новое', async () => {
    await setSetting('organization', 'Первое')
    await setSetting('organization', 'Второе')
    expect(await getSetting('organization')).toBe('Второе')
    expect(fakes.saveCreate).toHaveBeenCalledTimes(1)
    expect(fakes.saveUpdate).toHaveBeenCalledTimes(1)
  })

  it('обновление одного ключа не меняет значение другого ключа', async () => {
    await setSetting(SETTING_KEYS.ORGANIZATION, 'Орг')
    await setSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL, '30')
    await setSetting(SETTING_KEYS.ORGANIZATION, 'Орг 2')
    expect(await getSetting(SETTING_KEYS.ORGANIZATION)).toBe('Орг 2')
    expect(await getSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL)).toBe('30')
  })

  it('обновление не трогает поле created существующей записи', async () => {
    const created = '2025-01-01T00:00:00.000Z'
    fakes.settings.push({ id: 'row-1', key: 'organization', value: 'Старое', created })
    await setSetting('organization', 'Новое')
    expect(fakes.settings[0].created).toBe(created)
  })

  it('для нового ключа создаётся своя запись, даже если есть запись другого ключа', async () => {
    fakes.settings.push({ id: 'row-1', key: 'organization', value: 'ООО Ромашка' })
    await setSetting('auto_sync_interval', '60')
    expect(fakes.saveUpdate).not.toHaveBeenCalled()
    expect(fakes.saveCreate).toHaveBeenCalledTimes(1)
    expect(fakes.saveCreate.mock.calls[0][1]).toMatchObject({
      id: 'id-1',
      key: 'auto_sync_interval',
      value: '60',
    })
  })
})
