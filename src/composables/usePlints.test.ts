import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computed, isRef } from 'vue'

type Row = Record<string, unknown> & { id: string }

type BatchEntry = { collection: string; record: Row; payload: Row }

type PairsEqualsChain = {
  toArray: () => Promise<Row[]>
  count: () => Promise<number>
}

// usePlints.ts импортирует '@/db' (db.transaction, db.plints.toArray/where('box'),
// db.pairs.where('plint')), '@/utils/id' (generatePbId) и '@/utils/outbox'
// (saveBatchCreates/saveUpdate/saveDelete). Моки хранят записи в памяти, чтобы
// проверить связку «создание плинта и пар → load → items».
const h = vi.hoisted(() => {
  const store: { plints: Row[]; pairs: Row[] } = { plints: [], pairs: [] }

  const plintsToArray = vi.fn<() => Promise<Row[]>>()
  const plintsByBoxToArray = vi.fn<(box: string) => Promise<Row[]>>()
  const plintsWhere =
    vi.fn<(field: string) => { equals: (value: string) => { toArray: () => Promise<Row[]> } }>()
  const pairsWhere = vi.fn<
    (field: string) => {
      equals: (value: string) => PairsEqualsChain
      anyOf: (ids: string[]) => { toArray: () => Promise<Row[]> }
    }
  >()
  const pairsByPlintToArray = vi.fn<(plintId: string) => Promise<Row[]>>()
  const pairsByPlintCount = vi.fn<(plintId: string) => Promise<number>>()
  const pairsByPlintsToArray = vi.fn<(ids: string[]) => Promise<Row[]>>()

  const transaction =
    vi.fn<
      (
        mode: string,
        plints: unknown,
        pairs: unknown,
        outbox: unknown,
        meta: unknown,
        changeLog: unknown,
        callback: () => Promise<unknown>
      ) => Promise<unknown>
    >()

  const db = {
    plints: { toArray: plintsToArray, where: plintsWhere },
    pairs: { where: pairsWhere },
    outbox: {},
    meta: {},
    changeLog: {},
    transaction,
  }

  const saveBatchCreates = vi.fn<(entries: BatchEntry[], now: string) => Promise<void>>()
  const saveUpdate =
    vi.fn<(collection: string, id: string, patch: Record<string, unknown>) => Promise<void>>()
  const saveDelete = vi.fn<(collection: string, id: string) => Promise<void>>()
  const generatePbId = vi.fn<() => string>()

  return {
    store,
    db,
    plintsToArray,
    plintsByBoxToArray,
    plintsWhere,
    pairsWhere,
    pairsByPlintToArray,
    pairsByPlintCount,
    pairsByPlintsToArray,
    transaction,
    saveBatchCreates,
    saveUpdate,
    saveDelete,
    generatePbId,
  }
})

vi.mock('@/db', () => ({ db: h.db }))
vi.mock('@/utils/outbox', () => ({
  saveBatchCreates: h.saveBatchCreates,
  saveUpdate: h.saveUpdate,
  saveDelete: h.saveDelete,
}))
vi.mock('@/utils/id', () => ({ generatePbId: h.generatePbId }))

import { usePlints, type PlintInput } from './usePlints'

const NOW = '2026-01-02T03:04:05.000Z'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

async function flushPromises(turns = 6) {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

function seedPlints(rows: Row[]) {
  h.store.plints = rows
}

function seedPairs(rows: Row[]) {
  h.store.pairs = rows
}

function ids(api: ReturnType<typeof usePlints>): string[] {
  return api.items.value.map((item) => item.id)
}

function pairEntries(entries: BatchEntry[]): BatchEntry[] {
  return entries.filter((entry) => entry.collection === 'pairs')
}

function pushEntries(entries: BatchEntry[]) {
  for (const entry of entries) {
    if (entry.collection === 'pairs') h.store.pairs.push(entry.record)
    else h.store.plints.push(entry.record)
  }
}

async function createOk(api: ReturnType<typeof usePlints>, data: PlintInput) {
  const record = await api.create(data)
  if (!record) throw new Error('create неожиданно вернул undefined')
  return record
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))

  h.store.plints = []
  h.store.pairs = []

  h.plintsToArray
    .mockReset()
    .mockImplementation(async () => h.store.plints.map((row) => ({ ...row })))
  h.plintsByBoxToArray
    .mockReset()
    .mockImplementation(async (box: string) => h.store.plints.filter((row) => row.box === box))
  h.plintsWhere.mockReset().mockImplementation((_field: string) => ({
    equals: (value: string) => ({ toArray: () => h.plintsByBoxToArray(value) }),
  }))
  h.pairsWhere.mockReset().mockImplementation((_field: string) => ({
    equals: (value: string) => ({
      toArray: () => h.pairsByPlintToArray(value),
      count: () => h.pairsByPlintCount(value),
    }),
    anyOf: (plintIds: string[]) => ({ toArray: () => h.pairsByPlintsToArray(plintIds) }),
  }))
  h.pairsByPlintToArray
    .mockReset()
    .mockImplementation(async (plintId: string) =>
      h.store.pairs.filter((row) => row.plint === plintId)
    )
  h.pairsByPlintCount
    .mockReset()
    .mockImplementation(
      async (plintId: string) => h.store.pairs.filter((row) => row.plint === plintId).length
    )
  h.pairsByPlintsToArray
    .mockReset()
    .mockImplementation(async (plintIds: string[]) =>
      h.store.pairs.filter((row) => plintIds.includes(String(row.plint)))
    )
  // Транзакция в тестах просто вызывает callback и пробрасывает его результат/ошибку.
  h.transaction
    .mockReset()
    .mockImplementation(async (_mode, _plints, _pairs, _outbox, _meta, _changeLog, callback) => {
      return await callback()
    })
  h.saveBatchCreates.mockReset().mockImplementation(async (entries: BatchEntry[]) => {
    pushEntries(entries)
  })
  h.saveUpdate
    .mockReset()
    .mockImplementation(async (collection: string, id: string, patch: Record<string, unknown>) => {
      if (collection !== 'plints') return
      const index = h.store.plints.findIndex((row) => row.id === id)
      if (index >= 0) h.store.plints[index] = { ...h.store.plints[index], ...patch }
    })
  h.saveDelete.mockReset().mockImplementation(async (collection: string, id: string) => {
    if (collection !== 'plints') return
    h.store.plints = h.store.plints.filter((row) => row.id !== id)
  })

  let nextId = 0
  h.generatePbId.mockReset().mockImplementation(() => `id-${++nextId}`)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('usePlints: начальное состояние и API', () => {
  it('начальные items/loading пусты, зависимости не вызываются', () => {
    const api = usePlints()

    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(h.plintsWhere).not.toHaveBeenCalled()
    expect(h.pairsWhere).not.toHaveBeenCalled()
    expect(h.transaction).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
  })

  it('возвращает ровно шесть членов API', () => {
    const api = usePlints()

    expect(Object.keys(api).sort()).toEqual(
      ['create', 'items', 'load', 'loading', 'remove', 'update'].sort()
    )
    expect(api.load).toBeTypeOf('function')
    expect(api.create).toBeTypeOf('function')
    expect(api.update).toBeTypeOf('function')
    expect(api.remove).toBeTypeOf('function')
  })

  it('items и loading — настоящие Vue ref, computed следит за загрузкой', async () => {
    const api = usePlints()
    const count = computed(() => api.items.value.length)

    expect(isRef(api.items)).toBe(true)
    expect(isRef(api.loading)).toBe(true)
    expect(count.value).toBe(0)

    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    await api.load()

    expect(count.value).toBe(1)
    expect(api.loading.value).toBe(false)

    api.items.value.push({
      id: 'p2',
      box: 'box-1',
      number: '2',
      pair_count: 10,
      created: NOW,
      updated: NOW,
    })
    expect(count.value).toBe(2)
  })

  it('два экземпляра usePlints имеют независимые items/loading', async () => {
    const first = usePlints()
    const second = usePlints()

    expect(first.items).not.toBe(second.items)
    expect(first.loading).not.toBe(second.loading)

    seedPlints([{ id: 'p1', box: 'box-1' }])
    await first.load()

    expect(ids(first)).toEqual(['p1'])
    expect(ids(second)).toEqual([])

    first.loading.value = true
    expect(second.loading.value).toBe(false)
  })
})

describe('usePlints: load — успешная загрузка', () => {
  it('загружает записи через db.plints.toArray() и сбрасывает loading', async () => {
    const rows: Row[] = [
      { id: 'p1', box: 'box-1', number: '1', pair_count: 10 },
      { id: 'p2', box: 'box-2', number: '2', pair_count: 10 },
    ]
    seedPlints(rows)
    const api = usePlints()

    const result = await api.load()

    expect(result).toBeUndefined()
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(api.items.value).toEqual(rows)
    expect(api.loading.value).toBe(false)
    expect(h.transaction).not.toHaveBeenCalled()
  })

  it('пустой результат → items = [], loading = false', async () => {
    const api = usePlints()

    await api.load()

    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
  })

  it('повторный load заменяет items, а не дополняет их', async () => {
    seedPlints([{ id: 'p1' }, { id: 'p2' }])
    const api = usePlints()

    await api.load()
    expect(ids(api)).toEqual(['p1', 'p2'])

    seedPlints([{ id: 'p3' }])
    await api.load()
    expect(ids(api)).toEqual(['p3'])

    seedPlints([])
    await api.load()
    expect(ids(api)).toEqual([])
    expect(h.plintsToArray).toHaveBeenCalledTimes(3)
  })

  it('сохраняет порядок записей как в БД (сортировки нет)', async () => {
    seedPlints([{ id: 'z' }, { id: 'a' }, { id: 'm' }])
    const api = usePlints()

    await api.load()

    expect(ids(api)).toEqual(['z', 'a', 'm'])
  })

  it('loading = true, пока запрос выполняется, и false после завершения', async () => {
    const pendingRows = deferred<Row[]>()
    h.plintsToArray.mockImplementationOnce(() => pendingRows.promise)
    const api = usePlints()
    const isLoading = computed(() => api.loading.value)

    const pending = api.load()
    expect(api.loading.value).toBe(true)
    expect(isLoading.value).toBe(true)

    pendingRows.resolve([{ id: 'p1' }])
    await pending

    expect(api.loading.value).toBe(false)
    expect(isLoading.value).toBe(false)
    expect(ids(api)).toEqual(['p1'])
  })

  it('во время нового load старые items остаются видны до ответа', async () => {
    seedPlints([{ id: 'old' }])
    const api = usePlints()
    await api.load()

    const nextRows = deferred<Row[]>()
    h.plintsToArray.mockImplementationOnce(() => nextRows.promise)
    const pending = api.load()

    expect(api.loading.value).toBe(true)
    expect(ids(api)).toEqual(['old'])

    nextRows.resolve([{ id: 'new' }])
    await pending

    expect(ids(api)).toEqual(['new'])
  })
})

describe('usePlints: load — ошибки', () => {
  it('reject toArray пробрасывается: loading сбрасывается, старые items остаются', async () => {
    seedPlints([{ id: 'old' }])
    const api = usePlints()
    await api.load()

    h.plintsToArray.mockRejectedValueOnce(new Error('db fail'))

    await expect(api.load()).rejects.toThrow('db fail')

    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['old'])
  })

  it('reject не-Error значением пробрасывается как есть', async () => {
    h.plintsToArray.mockRejectedValueOnce('boom')
    const api = usePlints()

    await expect(api.load()).rejects.toBe('boom')

    expect(api.loading.value).toBe(false)
    expect(api.items.value).toEqual([])
  })

  it('после ошибки повторный load снова работает', async () => {
    h.plintsToArray.mockRejectedValueOnce(new Error('first fail'))
    const api = usePlints()

    await expect(api.load()).rejects.toThrow('first fail')

    seedPlints([{ id: 'ok' }])
    await api.load()

    expect(ids(api)).toEqual(['ok'])
    expect(api.loading.value).toBe(false)
  })

  it('синхронный throw из toArray: load отклоняется, loading сбрасывается', async () => {
    h.plintsToArray.mockImplementationOnce(() => {
      throw new Error('toArray fail')
    })
    const api = usePlints()

    await expect(api.load()).rejects.toThrow('toArray fail')

    expect(api.loading.value).toBe(false)
    expect(api.items.value).toEqual([])
  })
})

describe('usePlints: create — плинт и пары', () => {
  it('без существующих плинтов создаёт плинт и одну пару с display_number 0', async () => {
    const api = usePlints()

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: 1 })

    const expectedRecord = {
      box: 'box-1',
      number: '1',
      pair_count: 1,
      id: 'id-1',
      created: NOW,
      updated: NOW,
    }
    const expectedPlintPayload = { box: 'box-1', number: '1', pair_count: 1, id: 'id-1' }
    const expectedPairRecord = {
      id: 'id-2',
      plint: 'id-1',
      display_number: 0,
      local_index: 1,
      label: '1-0',
      line: null,
      cable_connected: false,
      created: NOW,
      updated: NOW,
    }
    const expectedPairPayload = {
      id: 'id-2',
      plint: 'id-1',
      display_number: 0,
      local_index: 1,
      label: '1-0',
      line: null,
      cable_connected: false,
    }

    expect(record).toStrictEqual(expectedRecord)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.plintsWhere).toHaveBeenCalledWith('box')
    expect(h.plintsByBoxToArray).toHaveBeenCalledWith('box-1')
    expect(h.pairsWhere).not.toHaveBeenCalled()
    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).toHaveBeenCalledWith(
      [
        { collection: 'plints', record: expectedRecord, payload: expectedPlintPayload },
        { collection: 'pairs', record: expectedPairRecord, payload: expectedPairPayload },
      ],
      NOW
    )
    expect(h.saveBatchCreates.mock.calls[0][0][0].record).toBe(record)
    expect(h.store.plints).toEqual([expectedRecord])
    expect(h.store.pairs).toEqual([expectedPairRecord])
    expect(ids(api)).toEqual(['id-1'])
    expect(api.items.value[0]).toMatchObject({
      id: 'id-1',
      box: 'box-1',
      number: '1',
      pair_count: 1,
      created: NOW,
      updated: NOW,
    })
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(api.loading.value).toBe(false)
  })

  it('type сохраняется в record/payload, создаётся pair_count пар с метками number-i', async () => {
    const api = usePlints()

    await createOk(api, { box: 'box-1', number: '5', type: '10-парный', pair_count: 2 })

    expect(h.generatePbId).toHaveBeenCalledTimes(3)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)

    const entries = h.saveBatchCreates.mock.calls[0][0]
    expect(entries.map((entry) => entry.collection)).toEqual(['plints', 'pairs', 'pairs'])
    expect(entries[0].record).toMatchObject({
      id: 'id-1',
      box: 'box-1',
      number: '5',
      type: '10-парный',
      pair_count: 2,
      created: NOW,
      updated: NOW,
    })
    expect(entries[0].payload).toStrictEqual({
      box: 'box-1',
      number: '5',
      type: '10-парный',
      pair_count: 2,
      id: 'id-1',
    })
    expect(entries[0].payload).not.toHaveProperty('created')
    expect(entries[0].payload).not.toHaveProperty('updated')

    expect(entries[1].record).toMatchObject({
      id: 'id-2',
      plint: 'id-1',
      display_number: 0,
      local_index: 1,
      label: '5-0',
      line: null,
      cable_connected: false,
      created: NOW,
      updated: NOW,
    })
    expect(entries[2].record).toMatchObject({
      id: 'id-3',
      plint: 'id-1',
      display_number: 1,
      local_index: 2,
      label: '5-1',
    })
    expect(entries[1].payload).not.toHaveProperty('created')
    expect(entries[1].payload).not.toHaveProperty('updated')
  })

  it('нумерация пар стартует с max(display_number) плинтов этого бокса + 1, игнорируя другие боксы', async () => {
    seedPlints([
      { id: 'pA', box: 'box-1', number: 'A', pair_count: 10 },
      { id: 'pB', box: 'box-1', number: 'B', pair_count: 10 },
      { id: 'pC', box: 'box-2', number: 'C', pair_count: 10 },
    ])
    seedPairs([
      { id: 'a1', plint: 'pA', display_number: 2, local_index: 3, cableId: 'cable-1' },
      { id: 'a2', plint: 'pA', display_number: 5, local_index: 6 },
      { id: 'b1', plint: 'pB', display_number: 3, local_index: 4 },
      { id: 'c1', plint: 'pC', display_number: 999, local_index: 10 },
    ])
    const api = usePlints()

    await createOk(api, { box: 'box-1', number: '7', pair_count: 3 })

    expect(h.pairsWhere).toHaveBeenCalledWith('plint')
    expect(h.pairsByPlintsToArray).toHaveBeenCalledTimes(1)
    expect(h.pairsByPlintsToArray).toHaveBeenCalledWith(['pA', 'pB'])
    expect(h.pairsByPlintToArray).not.toHaveBeenCalled()

    const pairs = pairEntries(h.saveBatchCreates.mock.calls[0][0]).map((entry) => entry.record)
    expect(pairs.map((pair) => pair.display_number)).toEqual([6, 7, 8])
    expect(pairs.map((pair) => pair.label)).toEqual(['7-0', '7-1', '7-2'])
    expect(pairs.map((pair) => pair.id)).toEqual(['id-2', 'id-3', 'id-4'])
  })

  it('в боксе есть плинты, но пар нет → старт с 0', async () => {
    seedPlints([{ id: 'pA', box: 'box-1', number: 'A', pair_count: 10 }])
    const api = usePlints()

    await createOk(api, { box: 'box-1', number: '2', pair_count: 2 })

    expect(h.pairsByPlintsToArray).toHaveBeenCalledWith(['pA'])

    const pairs = pairEntries(h.saveBatchCreates.mock.calls[0][0]).map((entry) => entry.record)
    expect(pairs.map((pair) => pair.display_number)).toEqual([0, 1])
    expect(pairs.map((pair) => pair.label)).toEqual(['2-0', '2-1'])
  })

  it('pair_count 0 → создаётся 1 пара, но в record/payload сохраняется 0', async () => {
    const api = usePlints()

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: 0 })

    expect(record.pair_count).toBe(0)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)

    const entries = h.saveBatchCreates.mock.calls[0][0]
    expect(entries).toHaveLength(2)
    expect(entries[0].payload).toMatchObject({ pair_count: 0 })
    expect(entries[1].record).toMatchObject({
      display_number: 0,
      local_index: 1,
      label: '1-0',
    })
  })

  it('отрицательный pair_count → создаётся 1 пара, значение в record остаётся отрицательным', async () => {
    const api = usePlints()

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: -5 })

    expect(record.pair_count).toBe(-5)
    expect(h.saveBatchCreates.mock.calls[0][0]).toHaveLength(2)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
  })

  it('pair_count 101 → создаётся 100 пар, в record сохраняется 101', async () => {
    const api = usePlints()

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: 101 })

    expect(record.pair_count).toBe(101)
    expect(h.generatePbId).toHaveBeenCalledTimes(101)

    const entries = h.saveBatchCreates.mock.calls[0][0]
    expect(entries).toHaveLength(101)
    const pairs = pairEntries(entries)
    expect(pairs).toHaveLength(100)
    expect(pairs[0].record.display_number).toBe(0)
    expect(pairs[99].record.display_number).toBe(99)
    expect(pairs[99].record.local_index).toBe(10)
    expect(pairs[99].record.id).toBe('id-101')
    expect(pairs[99].record.label).toBe('1-99')
  })

  it('дробный pair_count 2.5 → создаётся 3 пары (факт)', async () => {
    const api = usePlints()

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: 2.5 })

    expect(record.pair_count).toBe(2.5)
    const entries = h.saveBatchCreates.mock.calls[0][0]
    expect(pairEntries(entries)).toHaveLength(3)
    expect(pairEntries(entries).map((entry) => entry.record.display_number)).toEqual([0, 1, 2])
  })

  it('pair_count NaN → создаётся минимум 1 пара (исправление бага)', async () => {
    const api = usePlints()
    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: Number.NaN })
    expect(record.pair_count).toBeNaN()
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    const entries = h.saveBatchCreates.mock.calls[0][0]
    expect(entries).toHaveLength(2)
    expect(entries[0].collection).toBe('plints')
    expect(entries[1].collection).toBe('pairs')
    expect(entries[1].record.display_number).toBe(0)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('display_number ограничен 99: после max 99 пары не создаются (исправление бага)', async () => {
    seedPlints([{ id: 'pPrev', box: 'box-1', number: 'prev', pair_count: 10 }])
    seedPairs([{ id: 'x', plint: 'pPrev', display_number: 99, local_index: 10 }])
    const api = usePlints()
    const record = await createOk(api, { box: 'box-1', number: 'next', pair_count: 2 })
    const pairs = pairEntries(h.saveBatchCreates.mock.calls[0][0]).map((entry) => entry.record)
    expect(pairs).toHaveLength(0)
    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(record.id).toBe('id-1')
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['pPrev', 'id-1'])
  })

  it('display_number 99 разрешён, 100 — уже нет: max 95 + 10 пар → пары 96–99', async () => {
    seedPlints([{ id: 'pPrev', box: 'box-1', number: 'prev', pair_count: 10 }])
    seedPairs([{ id: 'x', plint: 'pPrev', display_number: 95, local_index: 6 }])
    const api = usePlints()

    await createOk(api, { box: 'box-1', number: 'next', pair_count: 10 })

    const pairs = pairEntries(h.saveBatchCreates.mock.calls[0][0]).map((entry) => entry.record)
    expect(pairs.map((pair) => pair.display_number)).toEqual([96, 97, 98, 99])
    expect(pairs.map((pair) => pair.local_index)).toEqual([7, 8, 9, 10])
    expect(pairs.map((pair) => pair.label)).toEqual(['next-0', 'next-1', 'next-2', 'next-3'])
    expect(h.generatePbId).toHaveBeenCalledTimes(5)
  })

  it('два последовательных create в одном боксе продолжают сквозную нумерацию', async () => {
    const api = usePlints()

    const first = await createOk(api, { box: 'box-1', number: '1', pair_count: 2 })
    const second = await createOk(api, { box: 'box-1', number: '2', pair_count: 2 })

    expect(first.id).toBe('id-1')
    expect(second.id).toBe('id-4')
    expect(h.generatePbId).toHaveBeenCalledTimes(6)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(2)
    expect(h.transaction).toHaveBeenCalledTimes(2)
    expect(h.store.pairs.map((pair) => pair.display_number)).toEqual([0, 1, 2, 3])
    expect(h.store.pairs.map((pair) => pair.local_index)).toEqual([1, 2, 3, 4])
    expect(h.store.pairs.map((pair) => pair.label)).toEqual(['1-0', '1-1', '2-0', '2-1'])
    expect(ids(api)).toEqual(['id-1', 'id-4'])
  })

  it('не мутирует входной объект data', async () => {
    const api = usePlints()
    const data: PlintInput = { box: 'box-1', number: '1', pair_count: 1 }
    const snapshot = { ...data }

    await createOk(api, data)

    expect(data).toEqual(snapshot)
    expect(data).not.toHaveProperty('id')
    expect(data).not.toHaveProperty('created')
    expect(data).not.toHaveProperty('updated')
  })

  it("оборачивает чтение и запись в db.transaction('rw', ...) и вызывает callback", async () => {
    const api = usePlints()

    await createOk(api, { box: 'box-1', number: '1', pair_count: 1 })

    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.transaction).toHaveBeenCalledWith(
      'rw',
      h.db.plints,
      h.db.pairs,
      h.db.outbox,
      h.db.meta,
      h.db.changeLog,
      expect.any(Function)
    )
    expect(h.transaction.mock.invocationCallOrder[0]).toBeLessThan(
      h.plintsByBoxToArray.mock.invocationCallOrder[0]
    )
    expect(h.plintsByBoxToArray.mock.invocationCallOrder[0]).toBeLessThan(
      h.saveBatchCreates.mock.invocationCallOrder[0]
    )
    expect(h.saveBatchCreates.mock.invocationCallOrder[0]).toBeLessThan(
      h.plintsToArray.mock.invocationCallOrder[0]
    )
  })

  it('loading = true на время create (транзакция и сохранение), затем false', async () => {
    const saving = deferred<void>()
    h.saveBatchCreates.mockImplementationOnce(async (entries: BatchEntry[]) => {
      pushEntries(entries)
      await saving.promise
    })
    const api = usePlints()

    const pending = api.create({ box: 'box-1', number: '1', pair_count: 1 })
    expect(api.loading.value).toBe(true)
    await flushPromises()

    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(api.loading.value).toBe(true)
    expect(h.plintsToArray).not.toHaveBeenCalled()

    saving.resolve(undefined)
    await pending

    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['id-1'])
  })
})

describe('usePlints: create — ошибки', () => {
  it('reject запроса плинтов бокса: ошибка, saveBatchCreates и load не вызываются', async () => {
    h.plintsByBoxToArray.mockRejectedValueOnce(new Error('plints fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'plints fail'
    )

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.pairsWhere).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(api.loading.value).toBe(false)
  })

  it('reject запроса пар anyOf: ошибка, saveBatchCreates и load не вызываются', async () => {
    seedPlints([{ id: 'pA', box: 'box-1', number: 'A', pair_count: 10 }])
    h.pairsByPlintsToArray.mockRejectedValueOnce(new Error('pairs fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'pairs fail'
    )

    expect(h.pairsByPlintsToArray).toHaveBeenCalledWith(['pA'])
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(h.store.plints).toHaveLength(1)
    expect(h.store.pairs).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('reject saveBatchCreates: ошибка, load не вызывается, store пуст', async () => {
    h.saveBatchCreates.mockRejectedValueOnce(new Error('save fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 2 })).rejects.toThrow(
      'save fail'
    )

    expect(h.generatePbId).toHaveBeenCalledTimes(3)
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(h.store.plints).toEqual([])
    expect(h.store.pairs).toEqual([])
    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('reject load после сохранения: ошибка, запись и пары уже в store, items пусты', async () => {
    h.plintsToArray.mockRejectedValueOnce(new Error('reload fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'reload fail'
    )

    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(h.store.plints.map((row) => row.id)).toEqual(['id-1'])
    expect(h.store.pairs.map((row) => row.id)).toEqual(['id-2'])
    expect(api.items.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('throw generatePbId для плинта: транзакция не начинается, ничего не сохраняется', async () => {
    h.generatePbId.mockImplementationOnce(() => {
      throw new Error('id fail')
    })
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'id fail'
    )

    expect(h.transaction).not.toHaveBeenCalled()
    expect(h.plintsWhere).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(api.loading.value).toBe(false)
  })

  it('throw generatePbId для пары: транзакция отклоняется, saveBatchCreates и load не вызываются', async () => {
    h.generatePbId
      .mockImplementationOnce(() => 'plint-id')
      .mockImplementationOnce(() => {
        throw new Error('pair id fail')
      })
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 2 })).rejects.toThrow(
      'pair id fail'
    )

    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(h.store.plints).toEqual([])
    expect(h.store.pairs).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('reject db.transaction: ошибка, чтения и сохранение не выполняются', async () => {
    h.transaction.mockRejectedValueOnce(new Error('tx fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'tx fail'
    )

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.plintsByBoxToArray).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(api.loading.value).toBe(false)
  })

  it('после ошибки saveBatchCreates guard creating сбрасывается: повторный create работает', async () => {
    h.saveBatchCreates.mockRejectedValueOnce(new Error('save fail'))
    const api = usePlints()

    await expect(api.create({ box: 'box-1', number: '1', pair_count: 1 })).rejects.toThrow(
      'save fail'
    )

    const record = await createOk(api, { box: 'box-1', number: '2', pair_count: 1 })

    expect(record.id).toBe('id-3')
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(2)
    expect(h.transaction).toHaveBeenCalledTimes(2)
    expect(h.generatePbId).toHaveBeenCalledTimes(4)
    expect(h.store.pairs.map((pair) => pair.id)).toEqual(['id-4'])
    expect(ids(api)).toEqual(['id-3'])
    expect(api.loading.value).toBe(false)
  })
})

describe('usePlints: параллельные вызовы', () => {
  it('два load: быстрый сбрасывает loading, затем устаревший ответ перезаписывает items', async () => {
    const slowRows = deferred<Row[]>()
    h.plintsToArray.mockImplementationOnce(() => slowRows.promise)
    const api = usePlints()

    const first = api.load()
    expect(api.loading.value).toBe(true)

    seedPlints([{ id: 'fresh' }])
    await api.load()

    expect(ids(api)).toEqual(['fresh'])
    // Первый load ещё ждёт ответа, но loading уже false.
    expect(api.loading.value).toBe(false)

    slowRows.resolve([{ id: 'stale' }])
    await first

    // Устаревший ответ первого load перезаписал более свежий результат.
    expect(ids(api)).toEqual(['stale'])
    expect(api.loading.value).toBe(false)
  })

  it('повторный create во время первого create: creating = true → undefined, без новых записей', async () => {
    const saving = deferred<void>()
    h.saveBatchCreates.mockImplementationOnce(async (entries: BatchEntry[]) => {
      pushEntries(entries)
      await saving.promise
    })
    const api = usePlints()

    const first = api.create({ box: 'box-1', number: '1', pair_count: 1 })
    await flushPromises()

    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)

    const second = await api.create({ box: 'box-1', number: '2', pair_count: 1 })

    expect(second).toBeUndefined()
    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)

    saving.resolve(undefined)
    const firstRecord = await first

    expect(firstRecord?.id).toBe('id-1')
    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['id-1'])
  })

  it('create во время идущего load не блокируется: guard проверяет только creating', async () => {
    const pendingRows = deferred<Row[]>()
    h.plintsToArray.mockImplementationOnce(() => pendingRows.promise)
    const api = usePlints()

    const pendingLoad = api.load()
    expect(api.loading.value).toBe(true)

    const record = await createOk(api, { box: 'box-1', number: '1', pair_count: 1 })

    expect(record.id).toBe('id-1')
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.transaction).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(h.plintsToArray).toHaveBeenCalledTimes(2)
    expect(ids(api)).toEqual(['id-1'])

    pendingRows.resolve([{ id: 'stale' }])
    await pendingLoad

    // Незавершённый ранее load перезаписал более свежий результат create.
    expect(ids(api)).toEqual(['stale'])
    expect(api.loading.value).toBe(false)
  })
})

describe('usePlints: update', () => {
  it('success: saveUpdate("plints", id, patch), затем load; items обновляются', async () => {
    seedPlints([
      { id: 'p1', box: 'box-1', number: '1', pair_count: 10, created: NOW, updated: NOW },
      { id: 'p2', box: 'box-1', number: '2', pair_count: 10, created: NOW, updated: NOW },
    ])
    const api = usePlints()
    await api.load()

    const patch: Partial<PlintInput> = { number: '2', type: 'новый' }
    const result = await api.update('p1', patch)

    expect(result).toBeUndefined()
    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).toHaveBeenCalledWith('plints', 'p1', patch)
    expect(h.saveUpdate.mock.calls[0][2]).toBe(patch)
    expect(h.saveUpdate.mock.calls[0]).toHaveLength(3)
    expect(h.transaction).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.plintsToArray).toHaveBeenCalledTimes(2)
    expect(api.items.value.find((item) => item.id === 'p1')).toMatchObject({
      number: '2',
      type: 'новый',
      box: 'box-1',
      pair_count: 10,
    })
  })

  it('patch передаётся тем же объектом без добавленных полей; пары не запрашиваются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    const patch: Partial<PlintInput> = { number: '2' }

    await api.update('p1', patch)

    const passedPatch = h.saveUpdate.mock.calls[0][2]
    expect(passedPatch).toBe(patch)
    expect(Object.keys(passedPatch)).toEqual(['number'])
    expect(passedPatch).not.toHaveProperty('id')
    expect(passedPatch).not.toHaveProperty('created')
    expect(passedPatch).not.toHaveProperty('updated')
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.pairsWhere).not.toHaveBeenCalled()
    expect(h.pairsByPlintToArray).not.toHaveBeenCalled()
    expect(h.pairsByPlintCount).not.toHaveBeenCalled()
  })

  it('пустой патч и патч с undefined-значениями допускаются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()

    await api.update('p1', {})
    await api.update('p1', { number: undefined, type: undefined })

    expect(h.saveUpdate.mock.calls[0]).toEqual(['plints', 'p1', {}])
    const patch = h.saveUpdate.mock.calls[1][2]
    expect(Object.keys(patch).sort()).toEqual(['number', 'type'])
    expect(patch.number).toBeUndefined()
    expect(patch.type).toBeUndefined()
  })

  it('pair_count в патче сохраняется, но пары не пересоздаются и не удаляются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    seedPairs([
      { id: 'x1', plint: 'p1', display_number: 0, local_index: 1 },
      { id: 'x2', plint: 'p1', display_number: 1, local_index: 2 },
    ])
    const api = usePlints()

    await api.update('p1', { pair_count: 5 })

    expect(h.saveUpdate).toHaveBeenCalledWith('plints', 'p1', { pair_count: 5 })
    expect(h.pairsWhere).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(h.store.pairs).toHaveLength(2)
    expect(api.items.value[0]).toMatchObject({ pair_count: 5 })
  })

  it('ошибка saveUpdate пробрасывается, load не вызывается', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    h.saveUpdate.mockRejectedValueOnce(new Error('update fail'))

    await expect(api.update('p1', { number: '2' })).rejects.toThrow('update fail')

    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(api.items.value[0]).toMatchObject({ number: '1' })
    expect(api.loading.value).toBe(false)
  })

  it('ошибка load после saveUpdate: ошибка, store обновлён, items старые', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    h.plintsToArray.mockRejectedValueOnce(new Error('reload fail'))

    await expect(api.update('p1', { number: '2' })).rejects.toThrow('reload fail')

    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(h.store.plints[0]).toMatchObject({ number: '2' })
    expect(api.items.value[0]).toMatchObject({ number: '1' })
    expect(api.loading.value).toBe(false)
  })

  it('во время saveUpdate items не меняются (нет оптимистичного обновления), loading = false', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    const saving = deferred<void>()
    h.saveUpdate.mockImplementationOnce(() => saving.promise)
    const pending = api.update('p1', { number: '2' })

    expect(api.loading.value).toBe(false)
    expect(api.items.value[0]).toMatchObject({ number: '1' })
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)

    saving.resolve(undefined)
    await pending

    expect(h.plintsToArray).toHaveBeenCalledTimes(2)
    expect(api.loading.value).toBe(false)
  })

  it('пустой id передаётся в saveUpdate как есть', async () => {
    const api = usePlints()

    await api.update('', { number: '2' })

    expect(h.saveUpdate).toHaveBeenCalledWith('plints', '', { number: '2' })
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
  })
})

describe('usePlints: remove', () => {
  it('без пар: считает пары, вызывает saveDelete("plints", id), затем load', async () => {
    seedPlints([
      { id: 'p1', box: 'box-1', number: '1', pair_count: 10 },
      { id: 'p2', box: 'box-1', number: '2', pair_count: 10 },
    ])
    const api = usePlints()
    await api.load()

    const result = await api.remove('p1')

    expect(result).toBeUndefined()
    expect(h.pairsWhere).toHaveBeenCalledWith('plint')
    expect(h.pairsByPlintCount).toHaveBeenCalledWith('p1')
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith('plints', 'p1')
    expect(ids(api)).toEqual(['p2'])
    expect(api.loading.value).toBe(false)
  })

  it('есть пары → ошибка с количеством, saveDelete и load не вызываются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    seedPairs([
      { id: 'x1', plint: 'p1', display_number: 0, local_index: 1 },
      { id: 'x2', plint: 'p1', display_number: 1, local_index: 2 },
      { id: 'x3', plint: 'p1', display_number: 2, local_index: 3 },
    ])
    const api = usePlints()
    await api.load()

    await expect(api.remove('p1')).rejects.toThrow(
      'Нельзя удалить плинт: у него 3 пар. Сначала удалите пары.'
    )

    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['p1'])
    expect(h.store.plints).toHaveLength(1)
    expect(h.store.pairs).toHaveLength(3)
  })

  it('ошибка подсчёта пар пробрасывается, saveDelete и load не вызываются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    h.pairsByPlintCount.mockRejectedValueOnce(new Error('count fail'))
    const api = usePlints()

    await expect(api.remove('p1')).rejects.toThrow('count fail')

    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.plintsToArray).not.toHaveBeenCalled()
    expect(api.loading.value).toBe(false)
  })

  it('ошибка saveDelete пробрасывается, load не вызывается', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    h.saveDelete.mockRejectedValueOnce(new Error('delete fail'))

    await expect(api.remove('p1')).rejects.toThrow('delete fail')

    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['p1'])
    expect(h.store.plints).toHaveLength(1)
    expect(api.loading.value).toBe(false)
  })

  it('ошибка load после удаления: ошибка, store без плинта, items устарели', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    h.plintsToArray.mockRejectedValueOnce(new Error('reload fail'))

    await expect(api.remove('p1')).rejects.toThrow('reload fail')

    expect(h.saveDelete).toHaveBeenCalledWith('plints', 'p1')
    expect(h.store.plints).toEqual([])
    expect(ids(api)).toEqual(['p1'])
    expect(api.loading.value).toBe(false)
  })

  it('пустой id передаётся в подсчёт и saveDelete как есть, load вызывается', async () => {
    const api = usePlints()

    await api.remove('')

    expect(h.pairsByPlintCount).toHaveBeenCalledWith('')
    expect(h.saveDelete).toHaveBeenCalledWith('plints', '')
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
  })

  it('удаление несуществующего id: подсчёт 0, saveDelete и load всё равно вызываются', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()

    await api.remove('ghost')

    expect(h.saveDelete).toHaveBeenCalledWith('plints', 'ghost')
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)
    expect(ids(api)).toEqual(['p1'])
  })

  it('во время saveDelete items не меняются (нет оптимистичного удаления), loading = false', async () => {
    seedPlints([{ id: 'p1', box: 'box-1', number: '1', pair_count: 10 }])
    const api = usePlints()
    await api.load()

    const deleting = deferred<void>()
    h.saveDelete.mockImplementationOnce(() => deleting.promise)
    const pending = api.remove('p1')
    await flushPromises()

    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['p1'])
    expect(h.plintsToArray).toHaveBeenCalledTimes(1)

    deleting.resolve(undefined)
    await pending

    expect(h.plintsToArray).toHaveBeenCalledTimes(2)
    expect(api.loading.value).toBe(false)
  })
})
