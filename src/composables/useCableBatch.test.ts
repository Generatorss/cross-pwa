import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'
import type { PairRecord } from '@/db'

// useCableBatch.ts импортирует '@/db', '@/utils/outbox', '@/utils/id' — мокаем их.
// ref/computed/watch Vue — настоящие: проверяем реактивность и watcher-побочные эффекты.
const h = vi.hoisted(() => {
  const pairsByPlint = new Map<string, Array<Record<string, unknown>>>()
  const pairsToArray = vi.fn(async (plintId: string) => pairsByPlint.get(plintId) ?? [])
  const pairsEquals = vi.fn((plintId: string) => ({ toArray: () => pairsToArray(plintId) }))
  const pairsWhere = vi.fn((_field: string) => ({ equals: pairsEquals }))
  const db = { pairs: { where: pairsWhere } }
  const saveBatchCreates = vi.fn()
  const generatePbId = vi.fn(() => 'id-1')
  return { pairsByPlint, pairsToArray, pairsEquals, pairsWhere, db, saveBatchCreates, generatePbId }
})

vi.mock('@/db', () => ({ db: h.db }))
vi.mock('@/utils/outbox', () => ({ saveBatchCreates: h.saveBatchCreates }))
vi.mock('@/utils/id', () => ({ generatePbId: h.generatePbId }))

import { useCableBatch, type CableBatchDeps } from './useCableBatch'

type PairData = Partial<PairRecord> & { id: string }
type CoreData = { id?: string; core_number?: number | string; from_pair?: string; to_pair?: string }

const confirmMock = vi.fn<(message?: string) => boolean>()
const alertMock = vi.fn<(message?: string) => void>()
const NOW = '2026-03-15T10:20:30.000Z'

async function flushPromises(turns = 8) {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

function makeDeps(overrides: Partial<CableBatchDeps> = {}): CableBatchDeps {
  return {
    cableId: 'cable-1',
    getCores: vi.fn(() => []),
    getLegacyCompanions: vi.fn(() => []),
    pairFreeSlots: vi.fn(() => MAX_CORES_PER_PAIR),
    reload: vi.fn(async () => undefined),
    closeCoreForm: vi.fn(),
    ...overrides,
  }
}

type PlanOptions = {
  fromPlint?: string | null
  toPlint?: string | null
  fromPairs?: PairData[]
  toPairs?: PairData[]
  fromStart?: number
  fromEnd?: number
  toStart?: number
  toEnd?: number
  deps?: Partial<CableBatchDeps>
}

async function makePlanApi(options: PlanOptions = {}) {
  const deps = makeDeps(options.deps)
  const api = useCableBatch(deps)
  api.batch.value = {
    ...api.batch.value,
    from_plint: options.fromPlint ?? 'from',
    to_plint: options.toPlint ?? '',
    from_start: options.fromStart ?? 1,
    from_end: options.fromEnd ?? 1,
    to_start: options.toStart ?? 1,
    to_end: options.toEnd ?? 1,
  }
  await flushPromises()
  if (options.fromPairs) api.fromPlintPairs.value = options.fromPairs
  if (options.toPairs) api.toPlintPairs.value = options.toPairs
  return { api, deps }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  h.pairsByPlint.clear()
  h.pairsWhere.mockClear()
  h.pairsEquals.mockClear()
  h.pairsToArray.mockClear()
  h.saveBatchCreates.mockReset().mockResolvedValue(undefined)
  h.generatePbId.mockReset().mockReturnValue('id-1')
  confirmMock.mockReset().mockReturnValue(true)
  alertMock.mockReset()
  vi.stubGlobal('confirm', confirmMock)
  vi.stubGlobal('alert', alertMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useCableBatch: начальное состояние и openBatchCreate', () => {
  it('начальные refs и computed: форма закрыта, массивов нет, план пуст', () => {
    const api = useCableBatch(makeDeps())

    expect(api.showBatchForm.value).toBe(false)
    expect(api.batchSaving.value).toBe(false)
    expect(api.legacyFilling.value).toBe(false)
    expect(api.batch.value).toEqual({
      core_number_start: 1,
      from_plint: '',
      from_start: 0,
      from_end: 0,
      to_plint: '',
      to_start: 0,
      to_end: 0,
    })
    expect(api.fromPlintPairs.value).toEqual([])
    expect(api.toPlintPairs.value).toEqual([])
    expect(api.batchPlan.value).toEqual({ items: [], error: '' })
    expect(api.batchCount.value).toBe(0)
  })

  it('openBatchCreate: core_number_start = последний core_number + 1, форма открыта, поля сброшены', async () => {
    const closeCoreForm = vi.fn()
    const api = useCableBatch(
      makeDeps({
        getCores: () => [{ core_number: 1 }, { core_number: '7' }],
        closeCoreForm,
      })
    )
    api.fromPlintPairs.value = [{ id: 'old-from' }]
    api.toPlintPairs.value = [{ id: 'old-to' }]
    api.batch.value = {
      ...api.batch.value,
      core_number_start: 99,
      from_plint: 'old-from-plint',
      from_start: 1,
      from_end: 2,
      to_plint: 'old-to-plint',
      to_start: 3,
      to_end: 4,
    }

    api.openBatchCreate()
    await flushPromises()

    expect(api.batch.value).toEqual({
      core_number_start: 8,
      from_plint: '',
      from_start: 0,
      from_end: 0,
      to_plint: '',
      to_start: 0,
      to_end: 0,
    })
    expect(api.fromPlintPairs.value).toEqual([])
    expect(api.toPlintPairs.value).toEqual([])
    expect(api.showBatchForm.value).toBe(true)
    expect(closeCoreForm).toHaveBeenCalledTimes(1)
  })

  it('openBatchCreate при пустом списке жил ставит core_number_start = 1', () => {
    const api = useCableBatch(makeDeps({ getCores: () => [] }))
    api.openBatchCreate()
    expect(api.batch.value.core_number_start).toBe(1)
    expect(api.showBatchForm.value).toBe(true)
  })

  it('openBatchCreate при нечисловом последнем core_number ставит 1', () => {
    const api = useCableBatch(
      makeDeps({ getCores: () => [{ core_number: 5 }, { core_number: 'abc' }] })
    )
    api.openBatchCreate()
    expect(api.batch.value.core_number_start).toBe(1)
  })
})

describe('useCableBatch: reloadFromPlintPairs / reloadToPlintPairs', () => {
  it('reloadFromPlintPairs загружает пары и сортирует по display_number (без номера → 0)', async () => {
    h.pairsByPlint.set('from-1', [
      { id: 'p10', display_number: 10, local_index: 1, cableId: 'cable-1' },
      { id: 'p2', display_number: 2, local_index: 3 },
      { id: 'pnone' },
    ])
    const api = useCableBatch(makeDeps())
    api.batch.value.from_plint = 'from-1'

    await api.reloadFromPlintPairs()

    expect(api.fromPlintPairs.value.map((p) => p.id)).toEqual(['pnone', 'p2', 'p10'])
    expect(h.pairsWhere).toHaveBeenCalledWith('plint')
    expect(h.pairsEquals).toHaveBeenCalledWith('from-1')
  })

  it('reloadFromPlintPairs при пустом from_plint очищает список без запроса в БД', async () => {
    const api = useCableBatch(makeDeps())
    api.fromPlintPairs.value = [{ id: 'old' }]

    await api.reloadFromPlintPairs()

    expect(api.fromPlintPairs.value).toEqual([])
    expect(h.pairsWhere).not.toHaveBeenCalled()
  })

  it('reloadToPlintPairs загружает пары и сортирует по display_number', async () => {
    h.pairsByPlint.set('to-1', [
      { id: 't5', display_number: 5 },
      { id: 't1', display_number: 1 },
    ])
    const api = useCableBatch(makeDeps())
    api.batch.value.to_plint = 'to-1'

    await api.reloadToPlintPairs()

    expect(api.toPlintPairs.value.map((p) => p.id)).toEqual(['t1', 't5'])
    expect(h.pairsWhere).toHaveBeenCalledWith('plint')
    expect(h.pairsEquals).toHaveBeenCalledWith('to-1')
  })

  it('reloadToPlintPairs при пустом to_plint очищает список без запроса в БД', async () => {
    const api = useCableBatch(makeDeps())
    api.toPlintPairs.value = [{ id: 'old' }]

    await api.reloadToPlintPairs()

    expect(api.toPlintPairs.value).toEqual([])
    expect(h.pairsWhere).not.toHaveBeenCalled()
  })

  it('reloadFromPlintPairs пробрасывает ошибку БД', async () => {
    h.pairsByPlint.set('from-1', [{ id: 'p1', display_number: 1 }])
    const api = useCableBatch(makeDeps())
    api.batch.value.from_plint = 'from-1'
    await flushPromises()
    h.pairsToArray.mockRejectedValueOnce(new Error('db error'))

    await expect(api.reloadFromPlintPairs()).rejects.toThrow('db error')
  })
})

describe('useCableBatch: watcher-ы plint → пары', () => {
  it('первое заполнение from_plint не сбрасывает from_start/from_end', async () => {
    h.pairsByPlint.set('p1', [{ id: 'a', display_number: 1 }])
    const api = useCableBatch(makeDeps())
    api.batch.value.from_start = 1
    api.batch.value.from_end = 2
    api.batch.value.from_plint = 'p1'

    await flushPromises()

    expect(api.fromPlintPairs.value.map((p) => p.id)).toEqual(['a'])
    expect(api.batch.value.from_start).toBe(1)
    expect(api.batch.value.from_end).toBe(2)
  })

  it('повторная смена from_plint сбрасывает from_start/from_end и загружает новые пары', async () => {
    h.pairsByPlint.set('p1', [{ id: 'a', display_number: 1 }])
    h.pairsByPlint.set('p2', [{ id: 'b', display_number: 2 }])
    const api = useCableBatch(makeDeps())
    api.batch.value.from_plint = 'p1'
    await flushPromises()
    api.batch.value.from_start = 1
    api.batch.value.from_end = 2

    api.batch.value.from_plint = 'p2'
    await flushPromises()

    expect(api.batch.value.from_start).toBe(0)
    expect(api.batch.value.from_end).toBe(0)
    expect(api.fromPlintPairs.value.map((p) => p.id)).toEqual(['b'])
  })

  it('смена to_plint загружает и сортирует пары, повторная — сбрасывает to_start/to_end', async () => {
    h.pairsByPlint.set('t1', [
      { id: 't-b', display_number: 5 },
      { id: 't-a', display_number: 1 },
    ])
    h.pairsByPlint.set('t2', [{ id: 't-c', display_number: 3 }])
    const api = useCableBatch(makeDeps())
    api.batch.value.to_plint = 't1'
    await flushPromises()
    expect(api.toPlintPairs.value.map((p) => p.id)).toEqual(['t-a', 't-b'])

    api.batch.value.to_start = 1
    api.batch.value.to_end = 5
    api.batch.value.to_plint = 't2'
    await flushPromises()

    expect(api.batch.value.to_start).toBe(0)
    expect(api.batch.value.to_end).toBe(0)
    expect(api.toPlintPairs.value.map((p) => p.id)).toEqual(['t-c'])
  })
})

describe('useCableBatch: buildBatchPlan — пустые данные и диапазон «От»', () => {
  it('без from_plint возвращает пустой план с пустой ошибкой', async () => {
    const { api } = await makePlanApi({
      fromPlint: '',
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 1,
      fromEnd: 1,
    })
    expect(api.buildBatchPlan()).toEqual({ items: [], error: '' })
  })

  it('from_plint задан, но fromPlintPairs пуст — пустой план с пустой ошибкой', async () => {
    const { api } = await makePlanApi({ fromPairs: [] })
    expect(api.buildBatchPlan()).toEqual({ items: [], error: '' })
  })

  it('в диапазоне «От» нет пар → ошибка', async () => {
    const { api } = await makePlanApi({
      fromPairs: [
        { id: 'f1', display_number: 1 },
        { id: 'f2', display_number: 2 },
      ],
      fromStart: 3,
      fromEnd: 4,
    })
    expect(api.buildBatchPlan()).toEqual({ items: [], error: 'В диапазоне «От» нет пар' })
  })

  it('без to_plint: выдаёт по каждой паре «От» её свободные слоты, нулевые пропускает', async () => {
    const f1: PairData = { id: 'f1', display_number: 1 }
    const f2: PairData = { id: 'f2', display_number: 2 }
    const f3: PairData = { id: 'f3', display_number: 3 }
    const free: Record<string, number> = { f1: 2, f2: 0, f3: 1 }
    const { api } = await makePlanApi({
      fromPairs: [f1, f2, f3],
      fromStart: 1,
      fromEnd: 3,
      deps: { pairFreeSlots: (id) => free[id] ?? 0 },
    })

    const plan = api.buildBatchPlan()
    expect(plan.error).toBe('')
    expect(plan.items).toEqual([
      { fromPair: f1, toPairId: '', count: 2 },
      { fromPair: f3, toPairId: '', count: 1 },
    ])
    expect(plan.items[0].fromPair).toBe(api.fromPlintPairs.value[0])
    expect(api.batchCount.value).toBe(3)
  })

  it('без to_plint и все пары заполнены → общая ошибка о свободных контактах', async () => {
    const { api } = await makePlanApi({
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 1,
      fromEnd: 1,
      deps: { pairFreeSlots: () => 0 },
    })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: `Свободных контактов для добавления жил нет: выбранные пары заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
    })
  })

  it('computed batchPlan/batchCount реагируют на изменение диапазона', async () => {
    const { api } = await makePlanApi({
      fromPairs: [
        { id: 'f1', display_number: 1 },
        { id: 'f2', display_number: 2 },
      ],
      fromStart: 1,
      fromEnd: 1,
      deps: { pairFreeSlots: (id) => (id === 'f1' ? 1 : 2) },
    })
    expect(api.batchCount.value).toBe(1)
    expect(api.batchPlan.value.items).toHaveLength(1)

    api.batch.value.from_end = 2
    expect(api.batchPlan.value.items.map((item) => item.fromPair.id)).toEqual(['f1', 'f2'])
    expect(api.batchCount.value).toBe(3)
  })
})

describe('useCableBatch: buildBatchPlan — одна цель «К» (to_start = to_end)', () => {
  const base = (deps: Partial<CableBatchDeps>, toStart = 10, toPairNumber = toStart) =>
    makePlanApi({
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 1,
      fromEnd: 1,
      toPlint: 'to',
      toPairs: [{ id: 't1', display_number: toPairNumber }],
      toStart,
      toEnd: toStart,
      deps,
    })

  it('пара «К» не найдена → ошибка', async () => {
    const { api } = await base({}, 999, 10)
    expect(api.buildBatchPlan()).toEqual({ items: [], error: 'Пара «К» не найдена' })
  })

  it('все выбранные пары «От» заполнены → ошибка', async () => {
    const { api } = await base({ pairFreeSlots: (id) => (id === 't1' ? 2 : 0) })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: `Все выбранные пары «От» уже заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
    })
  })

  it('пара «К» заполнена → ошибка', async () => {
    const { api } = await base({ pairFreeSlots: (id) => (id === 't1' ? 0 : 1) })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: `Пара «К» уже заполнена (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
    })
  })

  it('суммарно свободных слотов «От» больше, чем у цели → ошибка', async () => {
    const f1: PairData = { id: 'f1', display_number: 1 }
    const f2: PairData = { id: 'f2', display_number: 2 }
    const { api } = await makePlanApi({
      fromPairs: [f1, f2],
      fromStart: 1,
      fromEnd: 2,
      toPlint: 'to',
      toPairs: [{ id: 't1', display_number: 10 }],
      toStart: 10,
      toEnd: 10,
      deps: { pairFreeSlots: (id) => (id === 'f1' ? 2 : id === 'f2' ? 1 : 2) },
    })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: `На одну пару «К» можно подключить не более ${MAX_CORES_PER_PAIR} жил с учётом уже занятых. Укажите диапазон «К» по числу пар «От» или сократите диапазон «От».`,
    })
  })

  it('успех: пары «От» с free>0 идут в одну цель, free=0 пропускается, счётчики — их free', async () => {
    const f1: PairData = { id: 'f1', display_number: 1 }
    const f2: PairData = { id: 'f2', display_number: 2 }
    const f3: PairData = { id: 'f3', display_number: 3 }
    const { api } = await makePlanApi({
      fromPairs: [f1, f2, f3],
      fromStart: 1,
      fromEnd: 3,
      toPlint: 'to',
      toPairs: [{ id: 't1', display_number: 10 }],
      toStart: 10,
      toEnd: 10,
      deps: {
        pairFreeSlots: (id) => (id === 'f1' ? 1 : id === 'f2' ? 2 : id === 't1' ? 3 : 0),
      },
    })

    const plan = api.buildBatchPlan()
    expect(plan.error).toBe('')
    expect(plan.items).toEqual([
      { fromPair: f1, toPairId: 't1', count: 1 },
      { fromPair: f2, toPairId: 't1', count: 2 },
    ])
    expect(api.batchCount.value).toBe(3)
  })
})

describe('useCableBatch: buildBatchPlan — диапазон «К» и пересечение', () => {
  it('длины диапазонов «К» и «От» не совпадают → ошибка', async () => {
    const { api } = await makePlanApi({
      fromPairs: [
        { id: 'f1', display_number: 1 },
        { id: 'f2', display_number: 2 },
      ],
      fromStart: 1,
      fromEnd: 2,
      toPlint: 'to',
      toPairs: [
        { id: 't1', display_number: 1 },
        { id: 't2', display_number: 2 },
        { id: 't3', display_number: 3 },
      ],
      toStart: 1,
      toEnd: 3,
    })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: 'Длина диапазона «К» (3) должна совпадать с «От» (2)',
    })
  })

  it('диапазоны совпадают по длине: count = min(free «От», free «К»), нулевые пропускаются', async () => {
    const f1: PairData = { id: 'f1', display_number: 1 }
    const f2: PairData = { id: 'f2', display_number: 2 }
    const f3: PairData = { id: 'f3', display_number: 3 }
    const { api } = await makePlanApi({
      fromPairs: [f1, f2, f3],
      fromStart: 1,
      fromEnd: 3,
      toPlint: 'to',
      toPairs: [
        { id: 't1', display_number: 5 },
        { id: 't2', display_number: 6 },
        { id: 't3', display_number: 7 },
      ],
      toStart: 5,
      toEnd: 7,
      deps: {
        pairFreeSlots: (id) =>
          ({ f1: 2, f2: 1, f3: 2, t1: 1, t2: 2, t3: 0 })[id] ?? 0,
      },
    })

    const plan = api.buildBatchPlan()
    expect(plan.error).toBe('')
    expect(plan.items).toEqual([
      { fromPair: f1, toPairId: 't1', count: 1 },
      { fromPair: f2, toPairId: 't2', count: 1 },
    ])
  })

  it('один и тот же плинт «От» и «К» с пересечением пар → ошибка', async () => {
    const shared: PairData[] = [
      { id: 'p1', display_number: 1 },
      { id: 'p2', display_number: 2 },
    ]
    const { api } = await makePlanApi({
      fromPlint: 'same',
      toPlint: 'same',
      fromPairs: shared,
      toPairs: shared,
      fromStart: 1,
      fromEnd: 2,
      toStart: 1,
      toEnd: 2,
    })
    expect(api.buildBatchPlan()).toEqual({
      items: [],
      error: 'Диапазоны «От» и «К» пересекаются на одном плинте.',
    })
  })
})

describe('useCableBatch: submitBatch', () => {
  it('без from_plint: alert «Выберите плинт «От»», saveBatchCreates не вызывается', async () => {
    const { api, deps } = await makePlanApi({ fromPlint: '' })

    await api.submitBatch()

    expect(alertMock).toHaveBeenCalledWith('Выберите плинт «От»')
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
    expect(api.batchSaving.value).toBe(false)
  })

  it('ошибка плана (нет пар в диапазоне): alert с текстом планa, без сохранения', async () => {
    const { api } = await makePlanApi({
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 5,
      fromEnd: 5,
    })
    api.showBatchForm.value = true

    await api.submitBatch()

    expect(alertMock).toHaveBeenCalledWith('В диапазоне «От» нет пар')
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(api.batchSaving.value).toBe(false)
    expect(api.showBatchForm.value).toBe(true)
  })

  it('пустой план с пустой ошибкой (fromPlintPairs пуст): alert про свободные контакты', async () => {
    const { api } = await makePlanApi({ fromPairs: [] })

    await api.submitBatch()

    expect(alertMock).toHaveBeenCalledWith('Нет свободных контактов для добавления жил.')
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(api.batchSaving.value).toBe(false)
  })

  it('успех: batchSaving=true во время save, нумерация жил подряд, форма закрывается, reload вызван', async () => {
    let finishSave: (() => void) | undefined
    h.saveBatchCreates.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve
        })
    )
    const f1: PairData = { id: 'f1', display_number: 1 }
    const f2: PairData = { id: 'f2', display_number: 2 }
    const f3: PairData = { id: 'f3', display_number: 3 }
    h.generatePbId
      .mockReturnValueOnce('core-id-1')
      .mockReturnValueOnce('core-id-2')
      .mockReturnValueOnce('core-id-3')
    const { api, deps } = await makePlanApi({
      fromPairs: [f1, f2, f3],
      fromStart: 1,
      fromEnd: 3,
      deps: {
        pairFreeSlots: (id) => (id === 'f1' ? 2 : id === 'f2' ? 1 : 0),
      },
    })
    api.batch.value.core_number_start = 5
    api.showBatchForm.value = true

    const pending = api.submitBatch()
    await flushPromises()

    expect(api.batchSaving.value).toBe(true)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(deps.reload).not.toHaveBeenCalled()

    finishSave?.()
    await pending

    expect(api.batchSaving.value).toBe(false)
    expect(api.showBatchForm.value).toBe(false)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).toHaveBeenCalledWith(
      [
        {
          collection: 'cores',
          record: {
            id: 'core-id-1',
            cable: 'cable-1',
            core_number: 5,
            from_pair: 'f1',
            to_pair: '',
            created: NOW,
            updated: NOW,
          },
          payload: {
            id: 'core-id-1',
            cable: 'cable-1',
            core_number: 5,
            from_pair: 'f1',
            to_pair: '',
          },
        },
        {
          collection: 'cores',
          record: {
            id: 'core-id-2',
            cable: 'cable-1',
            core_number: 6,
            from_pair: 'f1',
            to_pair: '',
            created: NOW,
            updated: NOW,
          },
          payload: {
            id: 'core-id-2',
            cable: 'cable-1',
            core_number: 6,
            from_pair: 'f1',
            to_pair: '',
          },
        },
        {
          collection: 'cores',
          record: {
            id: 'core-id-3',
            cable: 'cable-1',
            core_number: 7,
            from_pair: 'f2',
            to_pair: '',
            created: NOW,
            updated: NOW,
          },
          payload: {
            id: 'core-id-3',
            cable: 'cable-1',
            core_number: 7,
            from_pair: 'f2',
            to_pair: '',
          },
        },
      ],
      NOW
    )
  })

  it('успех с целью «К»: to_pair в record/payload равен id цели', async () => {
    const f1: PairData = { id: 'f1', display_number: 1 }
    const { api, deps } = await makePlanApi({
      fromPairs: [f1],
      fromStart: 1,
      fromEnd: 1,
      toPlint: 'to',
      toPairs: [{ id: 't1', display_number: 10 }],
      toStart: 10,
      toEnd: 10,
      deps: { pairFreeSlots: () => 1 },
    })

    await api.submitBatch()

    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates.mock.calls[0][0][0]).toMatchObject({
      collection: 'cores',
      record: { cable: 'cable-1', from_pair: 'f1', to_pair: 't1', core_number: 1 },
      payload: { cable: 'cable-1', from_pair: 'f1', to_pair: 't1', core_number: 1 },
    })
    expect(deps.reload).toHaveBeenCalledTimes(1)
  })

  it('ошибка saveBatchCreates: alert «Ошибка: …», форма остаётся открытой, reload не вызывается', async () => {
    h.saveBatchCreates.mockRejectedValue(new Error('сбой сохранения'))
    const { api, deps } = await makePlanApi({
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 1,
      fromEnd: 1,
      deps: { pairFreeSlots: () => 1 },
    })
    api.showBatchForm.value = true

    await api.submitBatch()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: сбой сохранения')
    expect(api.batchSaving.value).toBe(false)
    expect(api.showBatchForm.value).toBe(true)
    expect(deps.reload).not.toHaveBeenCalled()
  })

  it('ошибка reload после успешного save: alert, batchSaving сбрасывается, форма уже закрыта', async () => {
    const reload = vi.fn(async () => {
      throw new Error('reload fail')
    })
    const { api } = await makePlanApi({
      fromPairs: [{ id: 'f1', display_number: 1 }],
      fromStart: 1,
      fromEnd: 1,
      deps: { pairFreeSlots: () => 1, reload },
    })
    api.showBatchForm.value = true

    await api.submitBatch()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: reload fail')
    expect(api.batchSaving.value).toBe(false)
    expect(api.showBatchForm.value).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('useCableBatch: fillLegacyPairs', () => {
  it('нет legacy-пар: confirm/save не вызываются, legacyFilling=false', async () => {
    const getCores = vi.fn(() => [])
    const api = useCableBatch(makeDeps({ getLegacyCompanions: () => [], getCores }))

    await api.fillLegacyPairs()

    expect(confirmMock).not.toHaveBeenCalled()
    expect(getCores).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(api.legacyFilling.value).toBe(false)
  })

  it('отмена confirm: вопрос с количеством пар, ничего не сохраняется', async () => {
    confirmMock.mockReturnValue(false)
    const getCores = vi.fn(() => [])
    const api = useCableBatch(
      makeDeps({
        getLegacyCompanions: () => [
          { from_pair: 'f1', to_pair: 't1' },
          { from_pair: 'f2', to_pair: 't2' },
        ],
        getCores,
      })
    )

    await api.fillLegacyPairs()

    expect(confirmMock).toHaveBeenCalledWith(
      'Добавить вторые жилы для 2 пар с одной подключённой жилой?'
    )
    expect(getCores).not.toHaveBeenCalled()
    expect(h.saveBatchCreates).not.toHaveBeenCalled()
    expect(api.legacyFilling.value).toBe(false)
  })

  it('успех: legacyFilling=true во время save, номера жил с max+1, record/payload, reload', async () => {
    let finishSave: (() => void) | undefined
    h.saveBatchCreates.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve
        })
    )
    h.generatePbId.mockReturnValueOnce('new-id-1').mockReturnValueOnce('new-id-2')
    const targets = [
      { from_pair: 'f1', to_pair: 't1' },
      { from_pair: 'f2', to_pair: 't2' },
    ]
    const cores: CoreData[] = [{ core_number: 2 }, { core_number: '5' }]
    const deps = makeDeps({
      cableId: 'cable-7',
      getLegacyCompanions: () => targets,
      getCores: () => cores,
    })
    const api = useCableBatch(deps)

    const pending = api.fillLegacyPairs()
    await flushPromises()

    expect(api.legacyFilling.value).toBe(true)
    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)

    finishSave?.()
    await pending

    expect(api.legacyFilling.value).toBe(false)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates).toHaveBeenCalledWith(
      [
        {
          collection: 'cores',
          record: {
            id: 'new-id-1',
            cable: 'cable-7',
            core_number: 6,
            from_pair: 'f1',
            to_pair: 't1',
            created: NOW,
            updated: NOW,
          },
          payload: {
            id: 'new-id-1',
            cable: 'cable-7',
            core_number: 6,
            from_pair: 'f1',
            to_pair: 't1',
          },
        },
        {
          collection: 'cores',
          record: {
            id: 'new-id-2',
            cable: 'cable-7',
            core_number: 7,
            from_pair: 'f2',
            to_pair: 't2',
            created: NOW,
            updated: NOW,
          },
          payload: {
            id: 'new-id-2',
            cable: 'cable-7',
            core_number: 7,
            from_pair: 'f2',
            to_pair: 't2',
          },
        },
      ],
      NOW
    )
  })

  it('пустой список жил → нумерация начинается с 1', async () => {
    h.generatePbId.mockReturnValue('only-id')
    const deps = makeDeps({
      getLegacyCompanions: () => [{ from_pair: 'f1', to_pair: 't1' }],
      getCores: () => [],
    })
    const api = useCableBatch(deps)

    await api.fillLegacyPairs()

    expect(h.saveBatchCreates).toHaveBeenCalledTimes(1)
    expect(h.saveBatchCreates.mock.calls[0][0][0]).toMatchObject({
      record: { core_number: 1, from_pair: 'f1', to_pair: 't1' },
      payload: { core_number: 1 },
    })
    expect(deps.reload).toHaveBeenCalledTimes(1)
  })

  it('ошибка saveBatchCreates: alert «Ошибка: …», reload не вызывается, legacyFilling=false', async () => {
    h.saveBatchCreates.mockRejectedValue(new Error('сбой записи'))
    const deps = makeDeps({
      getLegacyCompanions: () => [{ from_pair: 'f1', to_pair: 't1' }],
      getCores: () => [{ core_number: 1 }],
    })
    const api = useCableBatch(deps)

    await api.fillLegacyPairs()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: сбой записи')
    expect(deps.reload).not.toHaveBeenCalled()
    expect(api.legacyFilling.value).toBe(false)
  })

  it('ошибка reload после успешного save: alert, legacyFilling=false', async () => {
    const reload = vi.fn(async () => {
      throw new Error('reload fail')
    })
    const deps = makeDeps({
      getLegacyCompanions: () => [{ from_pair: 'f1', to_pair: 't1' }],
      getCores: () => [{ core_number: 1 }],
      reload,
    })
    const api = useCableBatch(deps)

    await api.fillLegacyPairs()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: reload fail')
    expect(api.legacyFilling.value).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
