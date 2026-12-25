import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computed, isRef } from 'vue'

type CrossRow = Record<string, unknown> & { id: string }

// useCross.ts импортирует '@/db' (чтение cross_connections), '@/utils/id'
// (generatePbId) и '@/utils/outbox' (saveCreate/saveDelete). Подменяем их:
// хранилище в памяти позволяет проверить связку «сохранение → load → connections».
const h = vi.hoisted(() => {
  const store: { rows: CrossRow[] } = { rows: [] }

  const where =
    vi.fn<
      (field: string) => { equals: (value: string) => { toArray: () => Promise<CrossRow[]> } }
    >()
  const fromToArray = vi.fn<(pairId: string) => Promise<CrossRow[]>>()
  const toToArray = vi.fn<(pairId: string) => Promise<CrossRow[]>>()
  const saveCreate =
    vi.fn<(collection: string, record: CrossRow, payload: CrossRow, now: string) => Promise<void>>()
  const saveDelete = vi.fn<(collection: string, id: string) => Promise<void>>()
  const generatePbId = vi.fn<() => string>()

  const db = { cross_connections: { where } }

  return {
    store,
    where,
    fromToArray,
    toToArray,
    saveCreate,
    saveDelete,
    generatePbId,
    db,
  }
})

vi.mock('@/db', () => ({ db: h.db }))
// useCross не импортирует PocketBase напрямую, но мок закрывает транзитивный импорт.
vi.mock('@/api/pocketbase', () => ({ pb: {}, pbUrlMissing: false }))
vi.mock('@/utils/outbox', () => ({
  saveCreate: h.saveCreate,
  saveDelete: h.saveDelete,
}))
vi.mock('@/utils/id', () => ({ generatePbId: h.generatePbId }))

import { useCross, type CrossInput } from './useCross'

const NOW = '2026-01-02T03:04:05.000Z'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function ids(api: ReturnType<typeof useCross>): string[] {
  return api.connections.value.map((row: CrossRow) => row.id)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))

  h.store.rows = []

  h.where.mockReset().mockImplementation((field: string) => ({
    equals: (value: string) => ({
      toArray: () => (field === 'from_pair' ? h.fromToArray(value) : h.toToArray(value)),
    }),
  }))
  h.fromToArray
    .mockReset()
    .mockImplementation(async (pairId: string) =>
      h.store.rows.filter((row) => row.from_pair === pairId)
    )
  h.toToArray
    .mockReset()
    .mockImplementation(async (pairId: string) =>
      h.store.rows.filter((row) => row.to_pair === pairId)
    )
  h.saveCreate.mockReset().mockImplementation(async (_collection: string, record: CrossRow) => {
    h.store.rows.push(record)
  })
  h.saveDelete.mockReset().mockImplementation(async (_collection: string, id: string) => {
    h.store.rows = h.store.rows.filter((row) => row.id !== id)
  })

  let nextId = 0
  h.generatePbId.mockReset().mockImplementation(() => `id-${++nextId}`)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCross: начальное состояние и API', () => {
  it('начальные refs пусты, до вызова load/save обращений к зависимостям нет', () => {
    const api = useCross('pair-1')

    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(h.where).not.toHaveBeenCalled()
    expect(h.fromToArray).not.toHaveBeenCalled()
    expect(h.toToArray).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
  })

  it('возвращает ровно шесть членов API', () => {
    const api = useCross('pair-1')

    expect(Object.keys(api).sort()).toEqual(
      ['connections', 'create', 'createBoth', 'load', 'loading', 'remove'].sort()
    )
    expect(api.load).toBeTypeOf('function')
    expect(api.create).toBeTypeOf('function')
    expect(api.createBoth).toBeTypeOf('function')
    expect(api.remove).toBeTypeOf('function')
  })

  it('connections и loading — настоящие Vue ref, computed следит за load', async () => {
    const api = useCross('pair-1')
    const count = computed(() => api.connections.value.length)
    const isLoading = computed(() => api.loading.value)

    expect(isRef(api.connections)).toBe(true)
    expect(isRef(api.loading)).toBe(true)
    expect(count.value).toBe(0)
    expect(isLoading.value).toBe(false)

    h.store.rows = [{ id: 'r1', from_pair: 'pair-1' }]
    await api.load()

    expect(count.value).toBe(1)
    expect(isLoading.value).toBe(false)
  })

  it('два экземпляра useCross имеют независимые refs', () => {
    const first = useCross('pair-1')
    const second = useCross('pair-1')

    expect(first.connections).not.toBe(second.connections)
    expect(first.loading).not.toBe(second.loading)

    first.connections.value = [{ id: 'only-first' }]
    first.loading.value = true

    expect(second.connections.value).toEqual([])
    expect(second.loading.value).toBe(false)
  })

  it('pairId фиксируется строкой при создании: замена переменной не меняет выборку', async () => {
    let pairId = 'pair-1'
    const api = useCross(pairId)
    pairId = 'pair-2'

    h.store.rows = [
      { id: 'r1', from_pair: 'pair-1' },
      { id: 'r2', from_pair: 'pair-2' },
    ]
    await api.load()

    expect(pairId).toBe('pair-2')
    expect(ids(api)).toEqual(['r1'])
    expect(h.fromToArray).toHaveBeenCalledWith('pair-1')
    expect(h.toToArray).toHaveBeenCalledWith('pair-1')
  })
})

describe('useCross: load — успешная загрузка', () => {
  it('запрашивает обе стороны пары и объединяет результаты', async () => {
    h.store.rows = [
      { id: 'c-from', from_pair: 'pair-1', to_pair: 'pair-2' },
      { id: 'c-to', from_pair: 'pair-2', to_pair: 'pair-1' },
      { id: 'c-other', from_pair: 'pair-2', to_pair: 'pair-3' },
    ]
    const api = useCross('pair-1')
    await api.load()

    expect(ids(api)).toEqual(['c-from', 'c-to'])
    expect(h.where.mock.calls).toEqual([['from_pair'], ['to_pair']])
    expect(h.fromToArray).toHaveBeenCalledWith('pair-1')
    expect(h.toToArray).toHaveBeenCalledWith('pair-1')
    expect(h.fromToArray).toHaveBeenCalledTimes(1)
    expect(h.toToArray).toHaveBeenCalledTimes(1)
  })

  it('сохраняет порядок выборки БД (сначала from, затем to) и ничего не сортирует', async () => {
    h.fromToArray.mockResolvedValueOnce([
      { id: 'z', from_pair: 'pair-1', created: '2026-01-03T00:00:00.000Z' },
      { id: 'a', from_pair: 'pair-1', created: '2026-01-01T00:00:00.000Z' },
    ])
    h.toToArray.mockResolvedValueOnce([
      { id: 'm', to_pair: 'pair-1', created: '2026-01-02T00:00:00.000Z' },
    ])
    const api = useCross('pair-1')
    await api.load()

    expect(ids(api)).toEqual(['z', 'a', 'm'])
  })

  it('только from, затем только to: список заменяется на каждый load', async () => {
    h.fromToArray.mockResolvedValueOnce([{ id: 'from-1', from_pair: 'pair-1' }])
    h.toToArray.mockResolvedValueOnce([])
    h.fromToArray.mockResolvedValueOnce([])
    h.toToArray.mockResolvedValueOnce([{ id: 'to-1', to_pair: 'pair-1' }])
    const api = useCross('pair-1')

    await api.load()
    expect(ids(api)).toEqual(['from-1'])

    await api.load()
    expect(ids(api)).toEqual(['to-1'])
  })

  it('пустой результат → connections = [], loading = false', async () => {
    const api = useCross('pair-1')
    await api.load()

    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
    expect(h.where).toHaveBeenCalledTimes(2)
  })

  it('дедупликация: запись, найденная и как from, и как to, попадает один раз', async () => {
    h.store.rows = [{ id: 'both', from_pair: 'pair-1', to_pair: 'pair-1', wire: 'A' }]
    const api = useCross('pair-1')
    await api.load()

    expect(ids(api)).toEqual(['both'])
    expect(h.fromToArray).toHaveBeenCalledTimes(1)
    expect(h.toToArray).toHaveBeenCalledTimes(1)
  })

  it('дедупликация по id: остаётся первая запись (из выборки from)', async () => {
    const fromRow = { id: 'dup', from_pair: 'pair-1', note: 'из from' }
    const toRow = { id: 'dup', to_pair: 'pair-1', note: 'из to' }
    h.fromToArray.mockResolvedValueOnce([fromRow])
    h.toToArray.mockResolvedValueOnce([toRow])
    const api = useCross('pair-1')
    await api.load()

    expect(api.connections.value).toHaveLength(1)
    expect(api.connections.value[0].note).toBe('из from')
  })

  it('дедупликация работает и внутри одной выборки', async () => {
    const row = { id: 'same', from_pair: 'pair-1' }
    h.fromToArray.mockResolvedValueOnce([row, { ...row, note: 'второй' }])
    h.toToArray.mockResolvedValueOnce([])
    const api = useCross('pair-1')
    await api.load()

    expect(ids(api)).toEqual(['same'])
    expect(api.connections.value).toEqual([row])
  })

  it('повторный load заменяет connections, а не дополняет их', async () => {
    h.store.rows = [{ id: 'r1', from_pair: 'pair-1' }]
    const api = useCross('pair-1')
    await api.load()
    expect(ids(api)).toEqual(['r1'])

    h.store.rows = [{ id: 'r2', from_pair: 'pair-1' }]
    await api.load()
    expect(ids(api)).toEqual(['r2'])

    h.store.rows = []
    await api.load()
    expect(ids(api)).toEqual([])
  })

  it('loading = true, пока запросы выполняются, и false после их завершения', async () => {
    const from = deferred<CrossRow[]>()
    const to = deferred<CrossRow[]>()
    h.fromToArray.mockImplementationOnce(() => from.promise)
    h.toToArray.mockImplementationOnce(() => to.promise)
    const api = useCross('pair-1')

    const pending = api.load()
    expect(api.loading.value).toBe(true)

    from.resolve([{ id: 'r1', from_pair: 'pair-1' }])
    to.resolve([])
    await pending

    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['r1'])
  })
})

describe('useCross: load — ошибки', () => {
  it('reject выборки from пробрасывается; loading сбрасывается, старые connections остаются', async () => {
    h.store.rows = [{ id: 'old', from_pair: 'pair-1' }]
    const api = useCross('pair-1')
    await api.load()

    h.fromToArray.mockRejectedValueOnce(new Error('db fail'))

    await expect(api.load()).rejects.toThrow('db fail')

    expect(api.loading.value).toBe(false)
    expect(ids(api)).toEqual(['old'])
  })

  it('reject выборки to пробрасывается; обе выборки запрошены, connections не тронуты', async () => {
    h.fromToArray.mockResolvedValueOnce([{ id: 'new', from_pair: 'pair-1' }])
    h.toToArray.mockRejectedValueOnce(new Error('to fail'))
    const api = useCross('pair-1')

    await expect(api.load()).rejects.toThrow('to fail')

    expect(h.fromToArray).toHaveBeenCalledTimes(1)
    expect(h.toToArray).toHaveBeenCalledTimes(1)
    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('reject не-Error значением пробрасывается как есть', async () => {
    h.fromToArray.mockRejectedValueOnce('boom')
    const api = useCross('pair-1')

    await expect(api.load()).rejects.toBe('boom')
    expect(api.loading.value).toBe(false)
  })

  it('после ошибки повторный load снова работает', async () => {
    h.fromToArray.mockRejectedValueOnce(new Error('first fail'))
    const api = useCross('pair-1')

    await expect(api.load()).rejects.toThrow('first fail')

    h.store.rows = [{ id: 'ok', from_pair: 'pair-1' }]
    await api.load()

    expect(ids(api)).toEqual(['ok'])
    expect(api.loading.value).toBe(false)
  })
})

describe('useCross: create', () => {
  it('минимальные данные: формирует payload, record и передаёт их в saveCreate', async () => {
    const api = useCross('pair-1')
    const record = await api.create({ from_pair: 'pair-1', wire: 'A' })

    const payload = {
      from_pair: 'pair-1',
      wire: 'A',
      to_pair: '',
      to_equipment: '',
      to_cable: '',
      line_name: '',
      fault: '',
      note: '',
      updated: NOW,
    }

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledWith(
      'cross_connections',
      { ...payload, id: 'id-1', created: NOW },
      { ...payload, id: 'id-1' },
      NOW
    )
    expect(record).toEqual({ ...payload, id: 'id-1', created: NOW })
    expect(h.saveCreate.mock.calls[0][1]).toBe(record)
    expect(h.saveCreate.mock.calls[0][2]).not.toHaveProperty('created')
  })

  it('все необязательные поля передаются без изменений', async () => {
    const input: CrossInput = {
      from_pair: 'pair-1',
      wire: 'B',
      to_pair: 'pair-2',
      to_equipment: 'equipment-1',
      to_cable: 'cable-1',
      line_name: 'line-1',
      fault: 'fault-1',
      note: '  примечание с пробелами  ',
    }
    const api = useCross('pair-1')
    const record = await api.create(input)

    expect(h.saveCreate.mock.calls[0][2]).toEqual({ ...input, updated: NOW, id: 'id-1' })
    expect(record).toMatchObject(input)
    expect(record.note).toBe('  примечание с пробелами  ')
  })

  it('null, undefined и пустые строки нормализуются в пустые строки', async () => {
    const api = useCross('pair-1')
    const record = await api.create({
      from_pair: 'pair-1',
      wire: 'A',
      to_pair: null,
      to_equipment: undefined,
      to_cable: '',
      line_name: null,
      fault: undefined,
      note: undefined,
    })

    const savedRecord = h.saveCreate.mock.calls[0][1]
    const payload = h.saveCreate.mock.calls[0][2]
    const normalized = {
      to_pair: '',
      to_equipment: '',
      to_cable: '',
      line_name: '',
      fault: '',
      note: '',
    }

    expect(payload).toMatchObject(normalized)
    expect(savedRecord).toMatchObject(normalized)
    expect(record).toMatchObject(normalized)
  })

  it('не мутирует входной объект', async () => {
    const input: CrossInput = { from_pair: 'pair-1', wire: 'A', note: 'x' }
    const snapshot = { ...input }
    const api = useCross('pair-1')

    await api.create(input)

    expect(input).toEqual(snapshot)
    expect(input).not.toHaveProperty('id')
    expect(input).not.toHaveProperty('updated')
  })

  it('после saveCreate вызывает load, возвращает record и обновляет connections', async () => {
    const api = useCross('pair-1')

    const record = await api.create({ from_pair: 'pair-1', wire: 'A', note: 'x' })

    expect(ids(api)).toEqual(['id-1'])
    expect(record.note).toBe('x')
    expect(h.where.mock.calls).toEqual([['from_pair'], ['to_pair']])
    expect(h.fromToArray).toHaveBeenCalledTimes(1)
    expect(h.toToArray).toHaveBeenCalledTimes(1)
    expect(h.saveCreate.mock.invocationCallOrder[0]).toBeLessThan(
      h.fromToArray.mock.invocationCallOrder[0]
    )
    expect(api.loading.value).toBe(false)
  })

  it('ошибка saveCreate пробрасывается, load не вызывается', async () => {
    h.saveCreate.mockRejectedValueOnce(new Error('save fail'))
    const api = useCross('pair-1')

    await expect(api.create({ from_pair: 'pair-1', wire: 'A' })).rejects.toThrow('save fail')

    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.where).not.toHaveBeenCalled()
    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('ошибка load после успешного saveCreate пробрасывается, запись уже сохранена', async () => {
    h.fromToArray.mockRejectedValueOnce(new Error('reload fail'))
    const api = useCross('pair-1')

    await expect(api.create({ from_pair: 'pair-1', wire: 'A' })).rejects.toThrow('reload fail')

    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.store.rows.map((row) => row.id)).toEqual(['id-1'])
    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('синхронный throw из generatePbId отклоняет create, ничего не сохраняется', async () => {
    h.generatePbId.mockImplementationOnce(() => {
      throw new Error('id fail')
    })
    const api = useCross('pair-1')

    await expect(api.create({ from_pair: 'pair-1', wire: 'A' })).rejects.toThrow('id fail')

    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.where).not.toHaveBeenCalled()
    expect(api.loading.value).toBe(false)
  })
})

describe('useCross: createBoth', () => {
  it('создаёт записи A и B: разные id, одинаковое назначение и время', async () => {
    const input: Omit<CrossInput, 'wire'> = {
      from_pair: 'pair-1',
      to_pair: 'pair-2',
      to_equipment: undefined,
      fault: null,
      note: 'x',
    }
    const api = useCross('pair-1')

    const [recA, recB] = await api.createBoth(input)

    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.saveCreate).toHaveBeenCalledTimes(2)

    const [callA, callB] = h.saveCreate.mock.calls
    expect(callA[1]).toMatchObject({
      id: 'id-1',
      wire: 'A',
      from_pair: 'pair-1',
      to_pair: 'pair-2',
      note: 'x',
      created: NOW,
      updated: NOW,
    })
    expect(callB[1]).toMatchObject({
      id: 'id-2',
      wire: 'B',
      from_pair: 'pair-1',
      to_pair: 'pair-2',
      note: 'x',
      created: NOW,
      updated: NOW,
    })
    expect(callA[1].to_equipment).toBe('')
    expect(callB[1].to_equipment).toBe('')
    expect(callA[1].fault).toBe('')
    expect(callB[1].fault).toBe('')
    expect(callA[3]).toBe(NOW)
    expect(callB[3]).toBe(NOW)
    expect(callA[2]).toMatchObject({ id: 'id-1', wire: 'A', updated: NOW })
    expect(callB[2]).toMatchObject({ id: 'id-2', wire: 'B', updated: NOW })
    expect(callA[2]).not.toHaveProperty('created')
    expect(callB[2]).not.toHaveProperty('created')

    expect(recA).toMatchObject({ id: 'id-1', wire: 'A', created: NOW })
    expect(recB).toMatchObject({ id: 'id-2', wire: 'B', created: NOW })
    expect(ids(api)).toEqual(['id-1', 'id-2'])
  })

  it('порядок: сначала A, потом B, затем один load', async () => {
    const api = useCross('pair-1')

    await api.createBoth({ from_pair: 'pair-1', to_pair: 'pair-2' })

    expect(h.saveCreate.mock.calls.map((call) => call[1].wire)).toEqual(['A', 'B'])
    expect(h.where.mock.calls).toEqual([['from_pair'], ['to_pair']])
    expect(h.fromToArray).toHaveBeenCalledTimes(1)
    expect(h.toToArray).toHaveBeenCalledTimes(1)
    expect(h.saveCreate.mock.invocationCallOrder[0]).toBeLessThan(
      h.saveCreate.mock.invocationCallOrder[1]
    )
    expect(h.saveCreate.mock.invocationCallOrder[1]).toBeLessThan(
      h.fromToArray.mock.invocationCallOrder[0]
    )
    expect(ids(api)).toEqual(['id-1', 'id-2'])
  })

  it('не мутирует входной объект и возвращает две независимые записи', async () => {
    const input: Omit<CrossInput, 'wire'> = { from_pair: 'pair-1', to_pair: 'pair-2' }
    const snapshot = { ...input }
    const api = useCross('pair-1')

    const [recA, recB] = await api.createBoth(input)

    expect(input).toEqual(snapshot)
    expect(input).not.toHaveProperty('wire')
    expect(recA).not.toBe(recB)
    expect(recA.id).not.toBe(recB.id)
    expect(recA.note).toBe('')
    expect(recB.note).toBe('')
  })

  it('ошибка saveCreate для A: B и load не вызываются', async () => {
    h.saveCreate.mockRejectedValueOnce(new Error('A fail'))
    const api = useCross('pair-1')

    await expect(api.createBoth({ from_pair: 'pair-1' })).rejects.toThrow('A fail')

    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveCreate.mock.calls[0][1].wire).toBe('A')
    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.where).not.toHaveBeenCalled()
  })

  it('ошибка saveCreate для B: A уже сохранена, load не вызывается', async () => {
    h.saveCreate
      .mockImplementationOnce(async (_collection: string, record: CrossRow) => {
        h.store.rows.push(record)
      })
      .mockRejectedValueOnce(new Error('B fail'))
    const api = useCross('pair-1')

    await expect(api.createBoth({ from_pair: 'pair-1' })).rejects.toThrow('B fail')

    expect(h.saveCreate).toHaveBeenCalledTimes(2)
    expect(h.saveCreate.mock.calls.map((call) => call[1].wire)).toEqual(['A', 'B'])
    expect(h.store.rows.map((row) => row.id)).toEqual(['id-1'])
    expect(h.generatePbId).toHaveBeenCalledTimes(2)
    expect(h.where).not.toHaveBeenCalled()
  })

  it('ошибка load после обеих записей: обе сохранены, ошибка пробрасывается', async () => {
    h.fromToArray.mockRejectedValueOnce(new Error('load fail'))
    const api = useCross('pair-1')

    await expect(api.createBoth({ from_pair: 'pair-1' })).rejects.toThrow('load fail')

    expect(h.saveCreate).toHaveBeenCalledTimes(2)
    expect(h.store.rows.map((row) => row.id)).toEqual(['id-1', 'id-2'])
    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })
})

describe('useCross: remove', () => {
  it('успех: saveDelete, затем load; запись исчезает из connections', async () => {
    h.store.rows = [
      { id: 'c1', from_pair: 'pair-1' },
      { id: 'c2', to_pair: 'pair-1' },
    ]
    const api = useCross('pair-1')
    await api.load()
    expect(ids(api)).toEqual(['c1', 'c2'])

    const result = await api.remove('c1')

    expect(result).toBeUndefined()
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith('cross_connections', 'c1')
    expect(ids(api)).toEqual(['c2'])
    expect(api.loading.value).toBe(false)
  })

  it('порядок: saveDelete вызывается до запросов load', async () => {
    h.store.rows = [{ id: 'c1', from_pair: 'pair-1' }]
    const api = useCross('pair-1')

    await api.remove('c1')

    expect(h.saveDelete.mock.invocationCallOrder[0]).toBeLessThan(
      h.fromToArray.mock.invocationCallOrder[0]
    )
    expect(h.where.mock.calls).toEqual([['from_pair'], ['to_pair']])
    expect(ids(api)).toEqual([])
  })

  it('ошибка saveDelete пробрасывается, load не вызывается', async () => {
    h.store.rows = [{ id: 'c1', from_pair: 'pair-1' }]
    h.saveDelete.mockRejectedValueOnce(new Error('delete fail'))
    const api = useCross('pair-1')

    await expect(api.remove('c1')).rejects.toThrow('delete fail')

    expect(h.where).not.toHaveBeenCalled()
    expect(h.store.rows).toHaveLength(1)
    expect(api.connections.value).toEqual([])
    expect(api.loading.value).toBe(false)
  })

  it('ошибка load после удаления: ошибка пробрасывается, connections остаются устаревшими', async () => {
    h.store.rows = [{ id: 'c1', from_pair: 'pair-1' }]
    const api = useCross('pair-1')
    await api.load()
    expect(ids(api)).toEqual(['c1'])

    h.fromToArray.mockRejectedValueOnce(new Error('reload fail'))

    await expect(api.remove('c1')).rejects.toThrow('reload fail')

    expect(h.saveDelete).toHaveBeenCalledWith('cross_connections', 'c1')
    expect(h.store.rows).toEqual([])
    expect(ids(api)).toEqual(['c1'])
    expect(api.loading.value).toBe(false)
  })

  it('пустой id передаётся в saveDelete как есть, load всё равно вызывается', async () => {
    const api = useCross('pair-1')

    await api.remove('')

    expect(h.saveDelete).toHaveBeenCalledWith('cross_connections', '')
    expect(h.where).toHaveBeenCalledTimes(2)
  })

  it('удаление несуществующего id: saveDelete вызывается, список перезагружается', async () => {
    h.store.rows = [{ id: 'c1', from_pair: 'pair-1' }]
    const api = useCross('pair-1')

    await api.remove('ghost')

    expect(h.saveDelete).toHaveBeenCalledWith('cross_connections', 'ghost')
    expect(ids(api)).toEqual(['c1'])
  })
})

describe('useCross: параллельные вызовы', () => {
  it('два load: быстрый сбрасывает loading и его данные перезаписываются устаревшим ответом', async () => {
    const slowFrom = deferred<CrossRow[]>()
    const slowTo = deferred<CrossRow[]>()
    h.fromToArray.mockImplementationOnce(() => slowFrom.promise)
    h.toToArray.mockImplementationOnce(() => slowTo.promise)
    const api = useCross('pair-1')

    const first = api.load()
    expect(api.loading.value).toBe(true)

    h.store.rows = [{ id: 'fresh', from_pair: 'pair-1' }]
    await api.load()

    expect(ids(api)).toEqual(['fresh'])
    // Первый load ещё ждёт ответа, но loading уже false.
    expect(api.loading.value).toBe(false)

    slowFrom.resolve([{ id: 'stale', from_pair: 'pair-1' }])
    slowTo.resolve([])
    await first

    // Устаревший ответ первого load перезаписал более свежий результат.
    expect(ids(api)).toEqual(['stale'])
    expect(api.loading.value).toBe(false)
  })
})
