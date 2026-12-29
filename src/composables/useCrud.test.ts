import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computed, isRef } from 'vue'

type Row = Record<string, unknown> & { id: string }

type Item = {
  id: string
  name?: string
  notes?: string | null
  address?: string
  created?: string
  updated?: string
}

// useCrud.ts импортирует '@/db' (db.table(collection).toArray()),
// '@/utils/id' (generatePbId) и '@/utils/outbox' (saveCreate/saveUpdate/saveDelete).
// Моки хранят записи в памяти по коллекциям — это позволяет проверить связку
// «сохранение → load → items» и поведение guard'ов saving/deleting.
const h = vi.hoisted(() => {
  const store: { rowsByCollection: Record<string, Row[]> } = { rowsByCollection: {} }

  const table = vi.fn<(collection: string) => { toArray: () => Promise<Row[]> }>()
  const toArray = vi.fn<(collection: string) => Promise<Row[]>>()
  const db = { table }
  const saveCreate =
    vi.fn<(collection: string, record: Row, payload: Row, now: string) => Promise<void>>()
  const saveUpdate =
    vi.fn<(collection: string, id: string, patch: Record<string, unknown>) => Promise<void>>()
  const saveDelete = vi.fn<(collection: string, id: string) => Promise<void>>()
  const generatePbId = vi.fn<() => string>()

  return {
    store,
    table,
    toArray,
    db,
    saveCreate,
    saveUpdate,
    saveDelete,
    generatePbId,
  }
})

vi.mock('@/db', () => ({ db: h.db }))
vi.mock('@/utils/outbox', () => ({
  saveCreate: h.saveCreate,
  saveUpdate: h.saveUpdate,
  saveDelete: h.saveDelete,
}))
vi.mock('@/utils/id', () => ({ generatePbId: h.generatePbId }))

import { useCrud } from './useCrud'

const COLLECTION = 'objects'
const NOW = '2026-01-02T03:04:05.000Z'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function seed(collection: string, rows: Row[]) {
  h.store.rowsByCollection[collection] = rows
}

function storedRows(collection = COLLECTION): Row[] {
  return h.store.rowsByCollection[collection] ?? []
}

function ids(api: ReturnType<typeof useCrud<Item>>): string[] {
  return api.items.value.map((item) => item.id)
}

// create возвращает T | undefined (undefined при срабатывании guard'а).
// Перед доступом к полям record проверяем, что значение определено.
function mustBeDefined<T>(value: T | undefined): T {
  expect(value).toBeDefined()
  if (value === undefined) throw new Error('Ожидалось определённое значение')
  return value
}

function pushRecord(collection: string, record: Row) {
  const rows = h.store.rowsByCollection[collection] ?? []
  rows.push(record)
  h.store.rowsByCollection[collection] = rows
}

function mergeRecord(collection: string, id: string, patch: Record<string, unknown>) {
  const rows = h.store.rowsByCollection[collection] ?? []
  const index = rows.findIndex((row) => row.id === id)
  if (index >= 0) rows[index] = { ...rows[index], ...patch }
}

function deleteRecord(collection: string, id: string) {
  h.store.rowsByCollection[collection] = storedRows(collection).filter((row) => row.id !== id)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))

  h.store.rowsByCollection = {}

  h.table.mockReset().mockImplementation((collection: string) => ({
    toArray: () => h.toArray(collection),
  }))
  h.toArray
    .mockReset()
    .mockImplementation(async (collection: string) =>
      storedRows(collection).map((row) => ({ ...row }))
    )
  h.saveCreate.mockReset().mockImplementation(async (collection: string, record: Row) => {
    pushRecord(collection, record)
  })
  h.saveUpdate
    .mockReset()
    .mockImplementation(async (collection: string, id: string, patch: Record<string, unknown>) => {
      mergeRecord(collection, id, patch)
    })
  h.saveDelete.mockReset().mockImplementation(async (collection: string, id: string) => {
    deleteRecord(collection, id)
  })

  let nextId = 0
  h.generatePbId.mockReset().mockImplementation(() => `id-${++nextId}`)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCrud: начальное состояние и API', () => {
  it('начальные items/loading/saving/deleting пусты, зависимости не вызываются', () => {
    const api = useCrud<Item>(COLLECTION)

    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(api.saving.value).toBe(false)
    expect(api.deleting.value).toBe(false)
    expect(h.table).not.toHaveBeenCalled()
    expect(h.toArray).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
  })

  it('API содержит items/loading/saving/deleting и методы load/create/update/remove', () => {
    const api = useCrud<Item>(COLLECTION)

    expect(api).toEqual(
      expect.objectContaining({
        items: expect.anything(),
        loading: expect.anything(),
        saving: expect.anything(),
        deleting: expect.anything(),
        load: expect.any(Function),
        create: expect.any(Function),
        update: expect.any(Function),
        remove: expect.any(Function),
      })
    )
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'items',
        'loading',
        'saving',
        'deleting',
        'load',
        'create',
        'update',
        'remove',
      ])
    )
  })

  it('items, loading, saving и deleting — настоящие Vue ref, computed следит за load', async () => {
    const api = useCrud<Item>(COLLECTION)
    const count = computed(() => api.items.value.length)

    expect(isRef(api.items)).toBe(true)
    expect(isRef(api.loading)).toBe(true)
    expect(isRef(api.saving)).toBe(true)
    expect(isRef(api.deleting)).toBe(true)
    expect(count.value).toBe(0)

    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    await api.load()

    expect(count.value).toBe(1)
    expect(api.loading.value).toBe(false)

    api.items.value.push({ id: 'r2', name: 'B' })
    expect(count.value).toBe(2)
  })

  it('два экземпляра useCrud имеют независимые items/loading/saving/deleting', async () => {
    const first = useCrud<Item>(COLLECTION)
    const second = useCrud<Item>(COLLECTION)

    expect(first.items).not.toBe(second.items)
    expect(first.loading).not.toBe(second.loading)
    expect(first.saving).not.toBe(second.saving)
    expect(first.deleting).not.toBe(second.deleting)

    seed(COLLECTION, [{ id: 'r1' }])
    await first.load()
    first.saving.value = true
    first.deleting.value = true

    expect(ids(first)).toEqual(['r1'])
    expect(ids(second)).toEqual([])
    expect(second.loading.value).toBe(false)
    expect(second.saving.value).toBe(false)
    expect(second.deleting.value).toBe(false)
  })

  it('collection фиксируется строкой при создании: замена переменной не меняет выборку', async () => {
    let collection = 'objects'
    const api = useCrud<Item>(collection)
    collection = 'cabinets'

    seed('objects', [{ id: 'r1' }])
    seed('cabinets', [{ id: 'r2' }])
    await api.load()

    expect(collection).toBe('cabinets')
    expect(h.table).toHaveBeenCalledWith('objects')
    expect(h.table).not.toHaveBeenCalledWith('cabinets')
    expect(ids(api)).toEqual(['r1'])
  })
})

describe('useCrud: load — успешная загрузка', () => {
  it('загружает записи коллекции через db.table(collection).toArray()', async () => {
    const rows: Row[] = [
      { id: 'r1', name: 'Объект 1' },
      { id: 'r2', name: 'Объект 2' },
    ]
    seed(COLLECTION, rows)
    const api = useCrud<Item>(COLLECTION)

    const result = await api.load()

    expect(result).toBeUndefined()
    expect(h.table).toHaveBeenCalledTimes(1)
    expect(h.table).toHaveBeenCalledWith(COLLECTION)
    expect(h.toArray).toHaveBeenCalledTimes(1)
    expect(h.toArray).toHaveBeenCalledWith(COLLECTION)
    expect(api.items.value).toEqual(rows)
    expect(api.loading.value).toBe(false)
    expect(api.saving.value).toBe(false)
    expect(api.deleting.value).toBe(false)
  })

  it('пустой результат → items = [], loading = false', async () => {
    const api = useCrud<Item>(COLLECTION)

    await api.load()

    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(h.toArray).toHaveBeenCalledTimes(1)
  })

  it('повторный load заменяет items, а не дополняет их', async () => {
    seed(COLLECTION, [{ id: 'r1' }, { id: 'r2' }])
    const api = useCrud<Item>(COLLECTION)

    await api.load()
    expect(ids(api)).toEqual(['r1', 'r2'])

    seed(COLLECTION, [{ id: 'r3' }])
    await api.load()
    expect(ids(api)).toEqual(['r3'])

    seed(COLLECTION, [])
    await api.load()
    expect(ids(api)).toEqual([])
    expect(h.table).toHaveBeenCalledTimes(3)
  })

  it('сохраняет порядок записей как в БД (сортировки нет)', async () => {
    seed(COLLECTION, [{ id: 'z' }, { id: 'a' }, { id: 'm' }])
    const api = useCrud<Item>(COLLECTION)

    await api.load()

    expect(ids(api)).toEqual(['z', 'a', 'm'])
  })

  it('разные коллекции: каждая загружает только свои записи', async () => {
    seed('objects', [{ id: 'o1' }])
    seed('cabinets', [{ id: 'c1' }])
    const objects = useCrud<Item>('objects')
    const cabinets = useCrud<Item>('cabinets')

    await Promise.all([objects.load(), cabinets.load()])

    expect(ids(objects)).toEqual(['o1'])
    expect(ids(cabinets)).toEqual(['c1'])
    expect(h.table.mock.calls).toEqual([['objects'], ['cabinets']])
  })

  it('loading = true, пока запрос выполняется, и false после завершения', async () => {
    const pendingRows = deferred<Row[]>()
    h.toArray.mockImplementationOnce(() => pendingRows.promise)
    const api = useCrud<Item>(COLLECTION)
    const isLoading = computed(() => api.loading.value)

    const pending = api.load()
    expect(api.loading.value).toBe(true)
    expect(isLoading.value).toBe(true)
    expect(api.saving.value).toBe(false)
    expect(api.deleting.value).toBe(false)

    pendingRows.resolve([{ id: 'r1' }])
    await pending

    expect(api.loading.value).toBe(false)
    expect(isLoading.value).toBe(false)
    expect(ids(api)).toEqual(['r1'])
  })

  it('во время нового load старые items остаются видны до ответа', async () => {
    seed(COLLECTION, [{ id: 'old' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    const nextRows = deferred<Row[]>()
    h.toArray.mockImplementationOnce(() => nextRows.promise)
    const pending = api.load()

    expect(api.loading.value).toBe(true)
    expect(ids(api)).toEqual(['old'])

    nextRows.resolve([{ id: 'new' }])
    await pending

    expect(ids(api)).toEqual(['new'])
  })
})

describe('useCrud: load — ошибки', () => {
  it('reject toArray пробрасывается: loading сбрасывается, старые items остаются', async () => {
    seed(COLLECTION, [{ id: 'old' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    h.toArray.mockRejectedValueOnce(new Error('db fail'))

    await expect(api.load()).rejects.toThrow('db fail')

    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['old'])
  })

  it('reject не-Error значением пробрасывается как есть', async () => {
    h.toArray.mockRejectedValueOnce('boom')
    const api = useCrud<Item>(COLLECTION)

    await expect(api.load()).rejects.toBe('boom')

    expect(api.loading.value).toBe(false)
    expect(api.items.value).toEqual([])
  })

  it('после ошибки повторный load снова работает', async () => {
    h.toArray.mockRejectedValueOnce(new Error('first fail'))
    const api = useCrud<Item>(COLLECTION)

    await expect(api.load()).rejects.toThrow('first fail')

    seed(COLLECTION, [{ id: 'ok' }])
    await api.load()

    expect(ids(api)).toEqual(['ok'])
    expect(api.loading.value).toBe(false)
  })

  it('синхронный throw из db.table: load отклоняется, loading сбрасывается', async () => {
    h.table.mockImplementationOnce(() => {
      throw new Error('table fail')
    })
    const api = useCrud<Item>(COLLECTION)

    await expect(api.load()).rejects.toThrow('table fail')

    expect(api.loading.value).toBe(false)
    expect(h.toArray).not.toHaveBeenCalled()
  })

  it('синхронный throw из toArray: load отклоняется, loading сбрасывается', async () => {
    h.toArray.mockImplementationOnce(() => {
      throw new Error('toArray fail')
    })
    const api = useCrud<Item>(COLLECTION)

    await expect(api.load()).rejects.toThrow('toArray fail')

    expect(api.loading.value).toBe(false)
    expect(api.items.value).toEqual([])
  })
})

describe('useCrud: create', () => {
  it('формирует record по data, вызывает saveCreate и затем load', async () => {
    const api = useCrud<Item>(COLLECTION)

    const record = mustBeDefined(await api.create({ name: 'Объект 1', notes: 'примечание' }))

    const payload = { name: 'Объект 1', notes: 'примечание', id: 'id-1' }
    const expected = { ...payload, created: NOW, updated: NOW }

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledWith(COLLECTION, expected, payload, NOW)
    expect(h.saveCreate.mock.calls[0][1]).toBe(record)
    expect(record).toStrictEqual(expected)
    expect(h.saveCreate.mock.calls[0][2]).not.toHaveProperty('created')
    expect(h.saveCreate.mock.calls[0][2]).not.toHaveProperty('updated')
    expect(ids(api)).toEqual(['id-1'])
    expect(api.items.value[0]).toMatchObject({
      id: 'id-1',
      name: 'Объект 1',
      notes: 'примечание',
    })
    expect(h.table).toHaveBeenCalledTimes(1)
    expect(h.table).toHaveBeenCalledWith(COLLECTION)
    expect(h.saveCreate.mock.invocationCallOrder[0]).toBeLessThan(
      h.table.mock.invocationCallOrder[0]
    )
    expect(api.saving.value).toBe(false)
    expect(api.loading.value).toBe(false)
  })

  it('не нормализует пустые строки, null и undefined в data', async () => {
    const api = useCrud<Item>(COLLECTION)

    const record = mustBeDefined(await api.create({ name: '', notes: null, address: undefined }))

    expect(record).toStrictEqual({
      name: '',
      notes: null,
      address: undefined,
      id: 'id-1',
      created: NOW,
      updated: NOW,
    })
    expect(h.saveCreate.mock.calls[0][1]).toStrictEqual(record)
    expect(h.saveCreate.mock.calls[0][2]).toStrictEqual({
      name: '',
      notes: null,
      address: undefined,
      id: 'id-1',
    })
  })

  it('не мутирует входной объект data', async () => {
    const api = useCrud<Item>(COLLECTION)
    const data: Omit<Item, 'id'> = { name: 'A', notes: 'x' }
    const snapshot = { ...data }

    await api.create(data)

    expect(data).toEqual(snapshot)
    expect(data).not.toHaveProperty('id')
    expect(data).not.toHaveProperty('created')
    expect(data).not.toHaveProperty('updated')
  })

  it('пустой data: record содержит только id, created и updated', async () => {
    const api = useCrud<Item>(COLLECTION)

    const record = mustBeDefined(await api.create({}))

    expect(record).toStrictEqual({ id: 'id-1', created: NOW, updated: NOW })
    expect(h.saveCreate).toHaveBeenCalledWith(
      COLLECTION,
      { id: 'id-1', created: NOW, updated: NOW },
      { id: 'id-1' },
      NOW
    )
    expect(ids(api)).toEqual(['id-1'])
  })

  it('created/updated из data: record перезаписывает их NOW, а payload сохраняет значения data', async () => {
    const api = useCrud<Item>(COLLECTION)

    const record = mustBeDefined(
      await api.create({
        name: 'A',
        created: '2000-01-01T00:00:00.000Z',
        updated: '2000-01-02T00:00:00.000Z',
      })
    )

    expect(record.created).toBe(NOW)
    expect(record.updated).toBe(NOW)

    const payload = h.saveCreate.mock.calls[0][2]
    expect(payload.created).toBe('2000-01-01T00:00:00.000Z')
    expect(payload.updated).toBe('2000-01-02T00:00:00.000Z')
  })

  it('во время saveCreate saving = true, loading = false; после завершения saving = false', async () => {
    const pendingSave = deferred<void>()
    h.saveCreate.mockImplementationOnce(async (collection: string, record: Row) => {
      pushRecord(collection, record)
      await pendingSave.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const pending = api.create({ name: 'A' })

    expect(api.saving.value).toBe(true)
    expect(api.loading.value).toBe(false)

    await Promise.resolve()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.table).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(true)

    pendingSave.resolve(undefined)
    const record = mustBeDefined(await pending)

    expect(record.id).toBe('id-1')
    expect(api.saving.value).toBe(false)
    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('два последовательных create: id-1 и id-2, оба попадают в items', async () => {
    const api = useCrud<Item>(COLLECTION)

    const first = mustBeDefined(await api.create({ name: 'Первый' }))
    const second = mustBeDefined(await api.create({ name: 'Второй' }))

    expect(first.id).toBe('id-1')
    expect(second.id).toBe('id-2')
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.saveCreate).toHaveBeenCalledTimes(2)
    expect(h.table).toHaveBeenCalledTimes(2)
    expect(ids(api)).toEqual(['id-1', 'id-2'])
    expect(api.saving.value).toBe(false)
  })

  it('синхронный throw из generatePbId: saveCreate и load не вызываются, saving = false', async () => {
    h.generatePbId.mockImplementationOnce(() => {
      throw new Error('id fail')
    })
    const api = useCrud<Item>(COLLECTION)

    await expect(api.create({ name: 'A' })).rejects.toThrow('id fail')

    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.table).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(false)
  })

  it('ошибка saveCreate пробрасывается, load не вызывается, saving сбрасывается', async () => {
    h.saveCreate.mockRejectedValueOnce(new Error('save fail'))
    const api = useCrud<Item>(COLLECTION)

    await expect(api.create({ name: 'A' })).rejects.toThrow('save fail')

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.table).not.toHaveBeenCalled()
    expect(api.items.value).toEqual([])
    expect(api.saving.value).toBe(false)
  })

  it('ошибка load после успешного saveCreate: запись уже в store, items пусты, saving сбрасывается', async () => {
    h.toArray.mockRejectedValueOnce(new Error('reload fail'))
    const api = useCrud<Item>(COLLECTION)

    await expect(api.create({ name: 'A' })).rejects.toThrow('reload fail')

    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(storedRows().map((row) => row.id)).toEqual(['id-1'])
    expect(api.items.value).toEqual([])
    expect(api.saving.value).toBe(false)
  })
})

describe('useCrud: update', () => {
  it('success: saveUpdate(collection, id, patch), затем load; items обновляются', async () => {
    seed(COLLECTION, [
      { id: 'r1', name: 'Старое', notes: 'n' },
      { id: 'r2', name: 'Другое' },
    ])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    const patch: Partial<Item> = { name: 'Новое' }
    const result = await api.update('r1', patch)

    expect(result).toBeUndefined()
    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).toHaveBeenCalledWith(COLLECTION, 'r1', patch)
    expect(h.saveUpdate.mock.calls[0][2]).toBe(patch)
    expect(h.saveUpdate.mock.calls[0]).toHaveLength(3)
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.table).toHaveBeenCalledTimes(2)
    expect(api.items.value).toHaveLength(2)
    expect(api.items.value.find((item) => item.id === 'r1')).toMatchObject({
      name: 'Новое',
      notes: 'n',
    })
    expect(api.saving.value).toBe(false)
    expect(api.deleting.value).toBe(false)
  })

  it('patch передаётся тем же объектом без добавленных полей; пары не запрашиваются', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'Старое' }])
    const api = useCrud<Item>(COLLECTION)
    const patch: Partial<Item> = { name: 'Новое' }

    await api.update('r1', patch)

    const passedPatch = h.saveUpdate.mock.calls[0][2]
    expect(passedPatch).toBe(patch)
    expect(Object.keys(passedPatch)).toEqual(['name'])
    expect(passedPatch).not.toHaveProperty('id')
    expect(passedPatch).not.toHaveProperty('created')
    expect(passedPatch).not.toHaveProperty('updated')
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
  })

  it('пустой патч и патч с undefined-значениями допускаются', async () => {
    seed(COLLECTION, [
      { id: 'r1', name: 'A' },
      { id: 'r2', name: 'B', notes: 'n' },
    ])
    const api = useCrud<Item>(COLLECTION)

    await api.update('r1', {})
    await api.update('r2', { notes: undefined, address: undefined })

    expect(h.saveUpdate.mock.calls[0]).toEqual([COLLECTION, 'r1', {}])
    const patch = h.saveUpdate.mock.calls[1][2]
    expect(Object.keys(patch).sort()).toEqual(['address', 'notes'])
    expect(patch.notes).toBeUndefined()
    expect(patch.address).toBeUndefined()
  })

  it('несуществующий id: saveUpdate всё равно вызывается, items не меняются', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    await api.update('ghost', { name: 'X' })

    expect(h.saveUpdate).toHaveBeenCalledWith(COLLECTION, 'ghost', { name: 'X' })
    expect(ids(api)).toEqual(['r1'])
    expect(api.items.value[0]).toMatchObject({ name: 'A' })
  })

  it('ошибка saveUpdate пробрасывается, load не вызывается, saving сбрасывается', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    h.saveUpdate.mockRejectedValueOnce(new Error('update fail'))

    await expect(api.update('r1', { name: 'B' })).rejects.toThrow('update fail')

    expect(h.table).toHaveBeenCalledTimes(1)
    expect(api.items.value[0]).toMatchObject({ name: 'A' })
    expect(api.saving.value).toBe(false)
  })

  it('ошибка load после saveUpdate: store обновлён, items старые, saving сбрасывается', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    h.toArray.mockRejectedValueOnce(new Error('reload fail'))

    await expect(api.update('r1', { name: 'B' })).rejects.toThrow('reload fail')

    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(storedRows()[0]).toMatchObject({ name: 'B' })
    expect(api.items.value[0]).toMatchObject({ name: 'A' })
    expect(api.saving.value).toBe(false)
  })

  it('во время saveUpdate saving = true, loading = false, items не меняются', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'Старое' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    const pendingSave = deferred<void>()
    h.saveUpdate.mockImplementationOnce(
      async (collection: string, id: string, patch: Record<string, unknown>) => {
        mergeRecord(collection, id, patch)
        await pendingSave.promise
      }
    )
    const pending = api.update('r1', { name: 'Новое' })

    expect(api.saving.value).toBe(true)
    expect(api.loading.value).toBe(false)
    expect(api.deleting.value).toBe(false)
    expect(api.items.value[0]).toMatchObject({ name: 'Старое' })
    expect(h.table).toHaveBeenCalledTimes(1)

    pendingSave.resolve(undefined)
    await pending

    expect(h.table).toHaveBeenCalledTimes(2)
    expect(api.saving.value).toBe(false)
    expect(api.loading.value).toBe(false)
    expect(api.items.value[0]).toMatchObject({ name: 'Новое' })
  })

  it('пустой id передаётся в saveUpdate как есть', async () => {
    const api = useCrud<Item>(COLLECTION)

    await api.update('', { name: 'A' })

    expect(h.saveUpdate).toHaveBeenCalledWith(COLLECTION, '', { name: 'A' })
    expect(h.table).toHaveBeenCalledTimes(1)
  })

  it('два update подряд: reload после каждого, items содержат последний патч', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)

    await api.update('r1', { name: 'B' })
    await api.update('r1', { name: 'C' })

    expect(h.saveUpdate.mock.calls).toEqual([
      [COLLECTION, 'r1', { name: 'B' }],
      [COLLECTION, 'r1', { name: 'C' }],
    ])
    expect(h.table).toHaveBeenCalledTimes(2)
    expect(api.items.value[0]).toMatchObject({ name: 'C' })
    expect(api.saving.value).toBe(false)
  })
})

describe('useCrud: remove', () => {
  it('success: saveDelete(collection, id), затем load; запись исчезает из items', async () => {
    seed(COLLECTION, [
      { id: 'r1', name: 'A' },
      { id: 'r2', name: 'B' },
    ])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    const result = await api.remove('r1')

    expect(result).toBeUndefined()
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, 'r1')
    expect(ids(api)).toEqual(['r2'])
    expect(api.deleting.value).toBe(false)
    expect(api.loading.value).toBe(false)
    expect(api.saving.value).toBe(false)
  })

  it('порядок: saveDelete вызывается до table/load', async () => {
    seed(COLLECTION, [{ id: 'r1' }])
    const api = useCrud<Item>(COLLECTION)

    await api.remove('r1')

    expect(h.saveDelete.mock.invocationCallOrder[0]).toBeLessThan(
      h.table.mock.invocationCallOrder[0]
    )
    expect(h.table).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual([])
  })

  it('ошибка saveDelete пробрасывается, load не вызывается, deleting сбрасывается', async () => {
    seed(COLLECTION, [{ id: 'r1' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    h.saveDelete.mockRejectedValueOnce(new Error('delete fail'))

    await expect(api.remove('r1')).rejects.toThrow('delete fail')

    expect(h.table).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['r1'])
    expect(storedRows()).toHaveLength(1)
    expect(api.deleting.value).toBe(false)
  })

  it('ошибка load после удаления: store без записи, items устарели, deleting сбрасывается', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    h.toArray.mockRejectedValueOnce(new Error('reload fail'))

    await expect(api.remove('r1')).rejects.toThrow('reload fail')

    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, 'r1')
    expect(storedRows()).toEqual([])
    expect(ids(api)).toEqual(['r1'])
    expect(api.deleting.value).toBe(false)
  })

  it('пустой id передаётся в saveDelete как есть, load вызывается', async () => {
    const api = useCrud<Item>(COLLECTION)

    await api.remove('')

    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, '')
    expect(h.table).toHaveBeenCalledTimes(1)
  })

  it('удаление несуществующего id: saveDelete и load всё равно вызываются', async () => {
    seed(COLLECTION, [{ id: 'r1' }])
    const api = useCrud<Item>(COLLECTION)

    await api.remove('ghost')

    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, 'ghost')
    expect(h.table).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['r1'])
  })

  it('во время saveDelete deleting = true, saving = false, items не меняются', async () => {
    seed(COLLECTION, [{ id: 'r1' }])
    const api = useCrud<Item>(COLLECTION)
    await api.load()

    const pendingDelete = deferred<void>()
    h.saveDelete.mockImplementationOnce(async (collection: string, id: string) => {
      deleteRecord(collection, id)
      await pendingDelete.promise
    })
    const pending = api.remove('r1')

    expect(api.deleting.value).toBe(true)
    expect(api.saving.value).toBe(false)
    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['r1'])
    expect(h.table).toHaveBeenCalledTimes(1)

    pendingDelete.resolve(undefined)
    await pending

    expect(h.table).toHaveBeenCalledTimes(2)
    expect(api.deleting.value).toBe(false)
    expect(api.loading.value).toBe(false)
    expect(api.items.value).toEqual([])
  })

  it('два последовательных remove удаляют обе записи', async () => {
    seed(COLLECTION, [{ id: 'r1' }, { id: 'r2' }])
    const api = useCrud<Item>(COLLECTION)

    await api.remove('r1')
    await api.remove('r2')

    expect(h.saveDelete.mock.calls).toEqual([
      [COLLECTION, 'r1'],
      [COLLECTION, 'r2'],
    ])
    expect(ids(api)).toEqual([])
    expect(api.deleting.value).toBe(false)
  })
})

describe('useCrud: guard-ы saving/deleting', () => {
  it('повторный create во время первого create: saving = true → undefined, saveCreate вызван 1 раз', async () => {
    const pendingSave = deferred<void>()
    h.saveCreate.mockImplementationOnce(async (collection: string, record: Row) => {
      pushRecord(collection, record)
      await pendingSave.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const first = api.create({ name: 'Первый' })
    expect(api.saving.value).toBe(true)

    const second = await api.create({ name: 'Второй' })

    expect(second).toBeUndefined()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(api.saving.value).toBe(true)

    pendingSave.resolve(undefined)
    const record = mustBeDefined(await first)

    expect(record.id).toBe('id-1')
    expect(api.saving.value).toBe(false)
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('повторный update во время первого update: saving = true → undefined, saveUpdate вызван 1 раз', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const pendingSave = deferred<void>()
    h.saveUpdate.mockImplementationOnce(
      async (collection: string, id: string, patch: Record<string, unknown>) => {
        mergeRecord(collection, id, patch)
        await pendingSave.promise
      }
    )
    const api = useCrud<Item>(COLLECTION)

    const first = api.update('r1', { name: 'B' })
    expect(api.saving.value).toBe(true)

    const second = await api.update('r1', { name: 'C' })

    expect(second).toBeUndefined()
    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate.mock.calls[0][2]).toEqual({ name: 'B' })
    expect(api.saving.value).toBe(true)

    pendingSave.resolve(undefined)
    await first

    expect(api.saving.value).toBe(false)
    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(api.items.value[0]).toMatchObject({ name: 'B' })
  })

  it('create и update делят saving: update во время create не проходит', async () => {
    const pendingSave = deferred<void>()
    h.saveCreate.mockImplementationOnce(async (collection: string, record: Row) => {
      pushRecord(collection, record)
      await pendingSave.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const createPromise = api.create({ name: 'A' })
    expect(api.saving.value).toBe(true)

    const blocked = await api.update('id-1', { name: 'B' })

    expect(blocked).toBeUndefined()
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)

    pendingSave.resolve(undefined)
    const record = mustBeDefined(await createPromise)

    expect(record.id).toBe('id-1')
    expect(api.saving.value).toBe(false)

    await api.update('id-1', { name: 'B' })

    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(api.saving.value).toBe(false)
    expect(api.items.value.find((item) => item.id === 'id-1')).toMatchObject({ name: 'B' })
  })

  it('create и update делят saving: create во время update не проходит', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'Старое' }])
    const pendingSave = deferred<void>()
    h.saveUpdate.mockImplementationOnce(
      async (collection: string, id: string, patch: Record<string, unknown>) => {
        mergeRecord(collection, id, patch)
        await pendingSave.promise
      }
    )
    const api = useCrud<Item>(COLLECTION)

    const updatePromise = api.update('r1', { name: 'Новое' })
    expect(api.saving.value).toBe(true)

    const blockedCreate = await api.create({ name: 'B' })

    expect(blockedCreate).toBeUndefined()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(true)

    pendingSave.resolve(undefined)
    await updatePromise

    expect(api.saving.value).toBe(false)

    const record = mustBeDefined(await api.create({ name: 'B' }))

    expect(record.id).toBe('id-1')
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.generatePbId).toHaveBeenCalledTimes(1)
  })

  it('повторный remove во время первого remove: deleting = true → undefined, saveDelete вызван 1 раз', async () => {
    seed(COLLECTION, [{ id: 'r1' }, { id: 'r2' }])
    const pendingDelete = deferred<void>()
    h.saveDelete.mockImplementationOnce(async (collection: string, id: string) => {
      deleteRecord(collection, id)
      await pendingDelete.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const first = api.remove('r1')
    expect(api.deleting.value).toBe(true)
    expect(api.saving.value).toBe(false)

    const second = await api.remove('r2')

    expect(second).toBeUndefined()
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, 'r1')
    expect(api.deleting.value).toBe(true)

    pendingDelete.resolve(undefined)
    await first

    expect(api.deleting.value).toBe(false)
    expect(ids(api)).toEqual(['r2'])
    expect(api.saving.value).toBe(false)
  })

  it('remove не блокирует create: deleting и saving независимы', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const pendingDelete = deferred<void>()
    h.saveDelete.mockImplementationOnce(async (collection: string, id: string) => {
      deleteRecord(collection, id)
      await pendingDelete.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const removePromise = api.remove('r1')
    expect(api.deleting.value).toBe(true)
    expect(api.saving.value).toBe(false)

    const record = mustBeDefined(await api.create({ name: 'B' }))

    expect(record.id).toBe('id-1')
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(api.saving.value).toBe(false)
    expect(api.deleting.value).toBe(true)

    pendingDelete.resolve(undefined)
    await removePromise

    expect(api.deleting.value).toBe(false)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('create не блокирует remove: remove проходит при saving = true', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const pendingCreate = deferred<void>()
    h.saveCreate.mockImplementationOnce(async (collection: string, record: Row) => {
      pushRecord(collection, record)
      await pendingCreate.promise
    })
    const api = useCrud<Item>(COLLECTION)

    const createPromise = api.create({ name: 'B' })
    expect(api.saving.value).toBe(true)
    expect(api.deleting.value).toBe(false)

    await api.remove('r1')

    expect(h.saveDelete).toHaveBeenCalledWith(COLLECTION, 'r1')
    expect(api.deleting.value).toBe(false)
    expect(api.saving.value).toBe(true)
    expect(ids(api)).toEqual(['id-1'])

    pendingCreate.resolve(undefined)
    const record = mustBeDefined(await createPromise)

    expect(record.id).toBe('id-1')
    expect(api.saving.value).toBe(false)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('после ошибки saveCreate saving сбрасывается: следующий create проходит', async () => {
    h.saveCreate.mockRejectedValueOnce(new Error('save fail'))
    const api = useCrud<Item>(COLLECTION)

    await expect(api.create({ name: 'A' })).rejects.toThrow('save fail')
    expect(api.saving.value).toBe(false)

    const record = mustBeDefined(await api.create({ name: 'B' }))

    expect(record.id).toBe('id-2')
    expect(h.saveCreate).toHaveBeenCalledTimes(2)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(ids(api)).toEqual(['id-2'])
    expect(api.saving.value).toBe(false)
  })

  it('после ошибки saveUpdate saving сбрасывается: следующий update проходит', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)

    h.saveUpdate.mockRejectedValueOnce(new Error('update fail'))
    await expect(api.update('r1', { name: 'B' })).rejects.toThrow('update fail')
    expect(api.saving.value).toBe(false)

    await api.update('r1', { name: 'C' })

    expect(h.saveUpdate).toHaveBeenCalledTimes(2)
    expect(api.items.value[0]).toMatchObject({ name: 'C' })
    expect(api.saving.value).toBe(false)
  })

  it('после ошибки saveDelete deleting сбрасывается: следующий remove проходит', async () => {
    seed(COLLECTION, [{ id: 'r1', name: 'A' }])
    const api = useCrud<Item>(COLLECTION)

    h.saveDelete.mockRejectedValueOnce(new Error('delete fail'))
    await expect(api.remove('r1')).rejects.toThrow('delete fail')
    expect(api.deleting.value).toBe(false)

    await api.remove('r1')

    expect(h.saveDelete).toHaveBeenCalledTimes(2)
    expect(ids(api)).toEqual([])
    expect(api.deleting.value).toBe(false)
  })
})
