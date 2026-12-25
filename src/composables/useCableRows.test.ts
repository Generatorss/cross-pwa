import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import type { CoreGroupRow } from '@/utils/cableAccounting'

// useCableRows.ts импортирует только '@/utils/outbox' (saveDelete) и чистую
// groupCoreRows — её оставляем настоящей. '@/db' и '@/api/pocketbase' в этом
// composable не импортируются, поэтому их моки не нужны.
const h = vi.hoisted(() => {
  const saveDelete = vi.fn<(collection: string, id: string) => Promise<void>>()
  return { saveDelete }
})

vi.mock('@/utils/outbox', () => ({ saveDelete: h.saveDelete }))

import { useCableRows, type CableRowsDeps } from './useCableRows'

type CoreLike = Record<string, unknown> & {
  id: string
  cable?: string
  core_number?: number | string
  from_pair?: string
  to_pair?: string
}

const PAIR1_KEY = 'pair|p1|p2'
const PAIR3_KEY = 'pair|p3|p4'
const BROKEN_KEY = 'core|c4'

// Группировка groupCoreRows (реальная):
//  pair|p1|p2 — c1,c2 (А, Б), несломанная пара
//  pair|p3|p4 — c3 (А), несломанная пара из одной жилы
//  core|c4    — from_pair='p5', to_pair='' (А), сломанная
const DEFAULT_CORES: CoreLike[] = [
  { id: 'c1', cable: 'cable-1', core_number: 1, from_pair: 'p1', to_pair: 'p2' },
  { id: 'c2', cable: 'cable-1', core_number: 2, from_pair: 'p1', to_pair: 'p2' },
  { id: 'c3', cable: 'cable-1', core_number: 3, from_pair: 'p3', to_pair: 'p4' },
  { id: 'c4', cable: 'cable-1', core_number: 4, from_pair: 'p5', to_pair: '' },
]

const confirmMock = vi.fn<(message?: string) => boolean>()
const alertMock = vi.fn<(message?: string) => void>()

type SetupOptions = {
  cores?: CoreLike[]
  labels?: Record<string, string>
  admin?: boolean
  editingId?: string | null
  editingRowKey?: string | null
  overrides?: Partial<CableRowsDeps>
}

function setup(options: SetupOptions = {}) {
  const cores = ref<CoreLike[]>((options.cores ?? DEFAULT_CORES).map((core) => ({ ...core })))
  const pairLabels = ref<Record<string, string>>({ ...(options.labels ?? {}) })
  const editingId = ref<string | null>(options.editingId ?? null)
  const editingRowKey = ref<string | null>(options.editingRowKey ?? null)
  const deps: CableRowsDeps = {
    getCores: vi.fn(() => cores.value),
    getPairLabels: vi.fn(() => pairLabels.value),
    isAdmin: vi.fn(() => options.admin ?? true),
    reload: vi.fn(async () => undefined),
    editingId,
    editingRowKey,
    cancelForm: vi.fn(),
    openEdit: vi.fn(),
    ...options.overrides,
  }
  const api = useCableRows(deps)
  return { api, deps, cores, pairLabels, editingId, editingRowKey }
}

async function flushPromises(turns = 8) {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

function getRow(api: ReturnType<typeof useCableRows>, key: string): CoreGroupRow {
  const row = api.coreRows.value.find((r) => r.key === key)
  if (!row) throw new Error(`Строка ${key} не найдена`)
  return row
}

beforeEach(() => {
  h.saveDelete.mockReset().mockResolvedValue(undefined)
  confirmMock.mockReset().mockReturnValue(true)
  alertMock.mockReset()
  vi.stubGlobal('confirm', confirmMock)
  vi.stubGlobal('alert', alertMock)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useCableRows: начальное состояние и coreRows', () => {
  it('начальные refs пусты, coreRows группирует DEFAULT_CORES', () => {
    const { api } = setup()

    expect(api.selectedRowKeys.value.size).toBe(0)
    expect(api.deletingRows.value).toBe(false)
    expect(api.coreRows.value.map((row) => row.key)).toEqual([
      PAIR1_KEY,
      PAIR3_KEY,
      BROKEN_KEY,
    ])
    expect(api.allRowsSelected.value).toBe(false)
    expect(api.someRowsSelected.value).toBe(false)
    expect(api.selectedRowCount.value).toBe(0)
    expect(api.selectedCoreIds.value).toEqual([])

    const pairRow = getRow(api, PAIR1_KEY)
    expect(pairRow.coreIds).toEqual(['c1', 'c2'])
    expect(pairRow.coreNumbers).toEqual([1, 2])
    expect(pairRow.coreLetters).toEqual(['А', 'Б'])
    expect(pairRow.fromPair).toBe('p1')
    expect(pairRow.toPair).toBe('p2')
    expect(pairRow.broken).toBe(false)

    const singlePair = getRow(api, PAIR3_KEY)
    expect(singlePair.coreIds).toEqual(['c3'])
    expect(singlePair.coreLetters).toEqual(['А'])
    expect(singlePair.broken).toBe(false)

    const broken = getRow(api, BROKEN_KEY)
    expect(broken.coreIds).toEqual(['c4'])
    expect(broken.fromPair).toBe('p5')
    expect(broken.toPair).toBe('')
    expect(broken.coreLetters).toEqual(['А'])
    expect(broken.broken).toBe(true)
  })

  it('coreRows реактивно пересчитывается при изменении getCores', () => {
    const { api, cores } = setup()
    expect(api.coreRows.value).toHaveLength(3)

    cores.value.push({
      id: 'c5',
      cable: 'cable-1',
      core_number: 5,
      from_pair: 'p6',
      to_pair: 'p7',
    })
    expect(api.coreRows.value).toHaveLength(4)
    expect(api.coreRows.value.some((row) => row.key === 'pair|p6|p7')).toBe(true)

    cores.value = [{ id: 'n1', cable: 'cable-1', core_number: 1, from_pair: '', to_pair: '' }]
    expect(api.coreRows.value.map((row) => row.key)).toEqual(['core|n1'])
  })

  it('пустые cores: coreRows=[], allRowsSelected=false, toggleAllRows не добавляет ключей', () => {
    const { api } = setup({ cores: [] })

    expect(api.coreRows.value).toEqual([])
    expect(api.allRowsSelected.value).toBe(false)
    expect(api.someRowsSelected.value).toBe(false)
    expect(api.selectedRowCount.value).toBe(0)
    expect(api.selectedCoreIds.value).toEqual([])

    api.toggleAllRows()
    expect(api.selectedRowKeys.value.size).toBe(0)
    expect(api.allRowsSelected.value).toBe(false)
    expect(api.someRowsSelected.value).toBe(false)
  })

  it('rowLetters и rowIsPair: пара из двух жил, пара из одной, сломанная', () => {
    const { api } = setup()
    const pairRow = getRow(api, PAIR1_KEY)
    const singlePair = getRow(api, PAIR3_KEY)
    const broken = getRow(api, BROKEN_KEY)

    expect(api.rowLetters(pairRow)).toBe('А, Б')
    expect(api.rowLetters(singlePair)).toBe('А')
    expect(api.rowLetters(broken)).toBe('А')
    expect(api.rowIsPair(pairRow)).toBe(true)
    expect(api.rowIsPair(singlePair)).toBe(true)
    expect(api.rowIsPair(broken)).toBe(false)
  })
})

describe('useCableRows: rowSummary', () => {
  it('для несломанных строк возвращает «Пара <label>» с подписью из pairLabels', () => {
    const { api } = setup({ labels: { p1: 'Щит 1', p3: 'Щит 3' } })
    expect(api.rowSummary(getRow(api, PAIR1_KEY))).toBe('Пара Щит 1')
    expect(api.rowSummary(getRow(api, PAIR3_KEY))).toBe('Пара Щит 3')
  })

  it('при отсутствии подписи берёт id пары', () => {
    const { api } = setup()
    expect(api.rowSummary(getRow(api, PAIR1_KEY))).toBe('Пара p1')
  })

  it('сломанная строка из одной жилы → «Разбитая пара»', () => {
    const { api } = setup()
    expect(api.rowSummary(getRow(api, BROKEN_KEY))).toBe('Разбитая пара')
  })

  it('сломанная строка с двумя coreIds → «Пара <label> (разбитая)»', () => {
    const { api } = setup({ labels: { p1: 'Щит 1' } })
    const brokenWithTwo: CoreGroupRow = {
      ...getRow(api, PAIR1_KEY),
      broken: true,
    }
    expect(api.rowSummary(brokenWithTwo)).toBe('Пара Щит 1 (разбитая)')
  })
})

describe('useCableRows: выбор строк', () => {
  it('toggleRow добавляет/убирает ключ, создавая новый Set (старый не мутирует)', () => {
    const { api } = setup()
    const row = getRow(api, PAIR1_KEY)
    const before = api.selectedRowKeys.value

    api.toggleRow(row)
    expect(api.selectedRowKeys.value).not.toBe(before)
    expect(before.has(row.key)).toBe(false)
    expect(api.selectedRowKeys.value.has(row.key)).toBe(true)

    api.toggleRow(row)
    expect(api.selectedRowKeys.value.has(row.key)).toBe(false)
  })

  it('toggleAllRows: выбирает все строки, повторно — очищает; при частичном выборе — дополняет все', () => {
    const { api } = setup()
    api.toggleAllRows()
    expect(new Set(api.selectedRowKeys.value)).toEqual(
      new Set([PAIR1_KEY, PAIR3_KEY, BROKEN_KEY])
    )
    expect(api.allRowsSelected.value).toBe(true)
    expect(api.someRowsSelected.value).toBe(false)

    api.toggleAllRows()
    expect(api.selectedRowKeys.value.size).toBe(0)
    expect(api.allRowsSelected.value).toBe(false)

    api.toggleRow(getRow(api, PAIR3_KEY))
    expect(api.someRowsSelected.value).toBe(true)
    api.toggleAllRows()
    expect(api.selectedRowKeys.value.size).toBe(3)
    expect(api.allRowsSelected.value).toBe(true)
  })

  it('selectedRowCount и selectedCoreIds учитывают только строки из coreRows', () => {
    const { api } = setup()
    api.toggleRow(getRow(api, PAIR1_KEY))
    api.toggleRow(getRow(api, PAIR3_KEY))

    expect(api.selectedRowCount.value).toBe(2)
    expect(api.selectedCoreIds.value).toEqual(['c1', 'c2', 'c3'])
    expect(api.allRowsSelected.value).toBe(false)
    expect(api.someRowsSelected.value).toBe(true)

    api.toggleRow(getRow(api, PAIR1_KEY))
    expect(api.selectedRowCount.value).toBe(1)
    expect(api.selectedCoreIds.value).toEqual(['c3'])
  })

  it('устаревшие ключи выбора: selectedCoreIds пуст, но someRowsSelected=true (текущее поведение)', () => {
    const { api, cores } = setup()
    api.toggleRow(getRow(api, PAIR1_KEY))

    cores.value = [
      { id: 'n1', cable: 'cable-1', core_number: 1, from_pair: 'n1', to_pair: 'n2' },
      { id: 'n2', cable: 'cable-1', core_number: 2, from_pair: 'n3', to_pair: 'n4' },
      { id: 'n3', cable: 'cable-1', core_number: 3, from_pair: 'n5', to_pair: 'n6' },
    ]

    expect(api.coreRows.value).toHaveLength(3)
    expect(api.selectedRowKeys.value.size).toBe(1)
    expect(api.selectedRowCount.value).toBe(0)
    expect(api.selectedCoreIds.value).toEqual([])
    // someRowsSelected считает размер Set, а не пересечение с coreRows
    expect(api.someRowsSelected.value).toBe(true)
  })
})

describe('useCableRows: removeSelectedRows', () => {
  it('не админ → alert, confirm/saveDelete/reload не вызываются', async () => {
    const { api, deps } = setup({ admin: false })
    api.toggleRow(getRow(api, PAIR1_KEY))

    await api.removeSelectedRows()

    expect(alertMock).toHaveBeenCalledWith('Удаление доступно только администратору')
    expect(confirmMock).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
  })

  it('ничего не выбрано → alert «Выберите жилы для удаления»', async () => {
    const { api, deps } = setup()

    await api.removeSelectedRows()

    expect(alertMock).toHaveBeenCalledWith('Выберите жилы для удаления')
    expect(confirmMock).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
    expect(api.deletingRows.value).toBe(false)
  })

  it('отмена confirm: вопрос с числом жил/строк, ничего не удаляется и выбор сохраняется', async () => {
    const { api, deps } = setup()
    api.toggleRow(getRow(api, PAIR1_KEY))
    api.toggleRow(getRow(api, PAIR3_KEY))
    confirmMock.mockReturnValue(false)

    await api.removeSelectedRows()

    expect(confirmMock).toHaveBeenCalledWith('Удалить выбранные жилы: 3 шт. (2 строк(и))?')
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
    expect(api.selectedRowKeys.value.size).toBe(2)
    expect(api.deletingRows.value).toBe(false)
  })

  it('успех: deletingRows=true во время saveDelete, удаляет все выбранные coreIds, cancelForm для editingId, reload', async () => {
    let finishFirst: (() => void) | undefined
    h.saveDelete.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve
        })
    )
    const { api, deps } = setup({ editingId: 'c1' })
    api.toggleRow(getRow(api, PAIR1_KEY))

    const pending = api.removeSelectedRows()
    await flushPromises()

    expect(api.deletingRows.value).toBe(true)
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith('cores', 'c1')
    expect(finishFirst).toBeTypeOf('function')

    finishFirst?.()
    await pending

    expect(confirmMock).toHaveBeenCalledWith('Удалить выбранные жилы: 2 шт. (1 строк(и))?')
    expect(h.saveDelete.mock.calls).toEqual([
      ['cores', 'c1'],
      ['cores', 'c2'],
    ])
    expect(deps.cancelForm).toHaveBeenCalledTimes(1)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(api.selectedRowKeys.value.size).toBe(0)
    expect(api.deletingRows.value).toBe(false)
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('частичная ошибка saveDelete: оставляет выбранной строку с неудалённой жилой, reload и alert', async () => {
    const { api, deps } = setup()
    api.toggleRow(getRow(api, PAIR1_KEY))
    h.saveDelete.mockImplementationOnce(async () => {
      throw new Error('fail c1')
    })

    await api.removeSelectedRows()

    expect(h.saveDelete).toHaveBeenCalledTimes(2)
    expect(console.error).toHaveBeenCalledWith(
      'Не удалось удалить жилу',
      'c1',
      expect.objectContaining({ message: 'fail c1' })
    )
    expect(api.selectedRowKeys.value.size).toBe(1)
    expect(api.selectedRowKeys.value.has(PAIR1_KEY)).toBe(true)
    expect(api.selectedRowCount.value).toBe(1)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(alertMock).toHaveBeenCalledWith(
      'Удалено: 1 из 2. Не удалось удалить жилы: 1.'
    )
    expect(api.deletingRows.value).toBe(false)
  })

  it('ошибка deps.reload после удаления: alert «Ошибка: …», deletingRows=false', async () => {
    const reload = vi.fn(async () => {
      throw new Error('reload fail')
    })
    const { api } = setup({ overrides: { reload } })
    api.toggleRow(getRow(api, PAIR1_KEY))

    await api.removeSelectedRows()

    expect(h.saveDelete).toHaveBeenCalledTimes(2)
    expect(alertMock).toHaveBeenCalledWith('Ошибка: reload fail')
    expect(api.deletingRows.value).toBe(false)
    expect(api.selectedRowKeys.value.size).toBe(0)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('useCableRows: removeCore', () => {
  it('не админ → alert, confirm/saveDelete/reload не вызываются', async () => {
    const { api, deps } = setup({ admin: false })
    const row = getRow(api, PAIR1_KEY)

    await api.removeCore(row)

    expect(alertMock).toHaveBeenCalledWith('Удаление доступно только администратору')
    expect(confirmMock).not.toHaveBeenCalled()
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
  })

  it('отмена confirm: вопрос «— обе жилы?», ничего не удаляется', async () => {
    const { api, deps } = setup({ labels: { p1: 'Щит 1' } })
    const row = getRow(api, PAIR1_KEY)
    api.toggleRow(row)
    confirmMock.mockReturnValue(false)

    await api.removeCore(row)

    expect(confirmMock).toHaveBeenCalledWith('Удалить Пара Щит 1 (А, Б) — обе жилы?')
    expect(h.saveDelete).not.toHaveBeenCalled()
    expect(deps.reload).not.toHaveBeenCalled()
    expect(api.selectedRowKeys.value.has(PAIR1_KEY)).toBe(true)
    expect(api.deletingRows.value).toBe(false)
  })

  it('успех для пары из двух жил: удаляет оба id, cancelForm для editingId, снимает выбор строки, reload', async () => {
    const { api, deps } = setup({ labels: { p1: 'Щит 1' }, editingId: 'c2' })
    const row = getRow(api, PAIR1_KEY)
    const otherRow = getRow(api, PAIR3_KEY)
    api.toggleRow(row)
    api.toggleRow(otherRow)

    await api.removeCore(row)

    expect(confirmMock).toHaveBeenCalledWith('Удалить Пара Щит 1 (А, Б) — обе жилы?')
    expect(h.saveDelete.mock.calls).toEqual([
      ['cores', 'c1'],
      ['cores', 'c2'],
    ])
    expect(deps.cancelForm).toHaveBeenCalledTimes(1)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(api.selectedRowKeys.value.has(PAIR1_KEY)).toBe(false)
    expect(api.selectedRowKeys.value.has(PAIR3_KEY)).toBe(true)
    expect(api.deletingRows.value).toBe(false)
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('успех для одной жилы: вопрос без «— обе жилы», saveDelete один, reload', async () => {
    const { api, deps } = setup({ labels: { p3: 'Щит 3' } })
    const row = getRow(api, PAIR3_KEY)

    await api.removeCore(row)

    expect(confirmMock).toHaveBeenCalledWith('Удалить Пара Щит 3 (А)?')
    expect(h.saveDelete).toHaveBeenCalledTimes(1)
    expect(h.saveDelete).toHaveBeenCalledWith('cores', 'c3')
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(api.deletingRows.value).toBe(false)
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('частичная ошибка: console.error, alert «Не все жилы удалось удалить.», reload и снятие выбора', async () => {
    const { api, deps } = setup()
    const row = getRow(api, PAIR1_KEY)
    api.toggleRow(row)
    h.saveDelete.mockImplementationOnce(async () => {
      throw new Error('fail c1')
    })

    await api.removeCore(row)

    expect(console.error).toHaveBeenCalledWith(
      'Не удалось удалить жилу',
      'c1',
      expect.objectContaining({ message: 'fail c1' })
    )
    expect(h.saveDelete).toHaveBeenCalledTimes(2)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(alertMock).toHaveBeenCalledWith('Не все жилы удалось удалить.')
    expect(api.selectedRowKeys.value.has(PAIR1_KEY)).toBe(false)
    expect(api.deletingRows.value).toBe(false)
  })

  it('все saveDelete упали: reload не вызывается, alert «Не все жилы удалось удалить.»', async () => {
    const { api, deps } = setup()
    const row = getRow(api, PAIR1_KEY)
    h.saveDelete.mockRejectedValue(new Error('all fail'))

    await api.removeCore(row)

    expect(console.error).toHaveBeenCalledTimes(2)
    expect(h.saveDelete).toHaveBeenCalledTimes(2)
    expect(deps.reload).not.toHaveBeenCalled()
    expect(alertMock).toHaveBeenCalledWith('Не все жилы удалось удалить.')
    expect(api.deletingRows.value).toBe(false)
  })

  it('ошибка deps.reload после успешного удаления: alert «Ошибка: …», deletingRows=false', async () => {
    const reload = vi.fn(async () => {
      throw new Error('reload fail')
    })
    const { api } = setup({ overrides: { reload } })
    const row = getRow(api, PAIR3_KEY)

    await api.removeCore(row)

    expect(h.saveDelete).toHaveBeenCalledWith('cores', 'c3')
    expect(alertMock).toHaveBeenCalledWith('Ошибка: reload fail')
    expect(api.deletingRows.value).toBe(false)
  })
})

describe('useCableRows: openEditRow и editingPairLabel', () => {
  it('openEditRow выставляет editingRowKey и вызывает openEdit с первой жилой строки', () => {
    const { api, deps, editingRowKey } = setup()
    const row = getRow(api, PAIR1_KEY)

    api.openEditRow(row)

    expect(editingRowKey.value).toBe(PAIR1_KEY)
    expect(deps.openEdit).toHaveBeenCalledTimes(1)
    expect(deps.openEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }))
  })

  it('openEditRow при отсутствии core в getCores выставляет ключ, но openEdit не вызывает', () => {
    const { api, deps, cores, editingRowKey } = setup()
    const row = getRow(api, PAIR1_KEY)
    cores.value = []

    api.openEditRow(row)

    expect(editingRowKey.value).toBe(PAIR1_KEY)
    expect(deps.openEdit).not.toHaveBeenCalled()
  })

  it('editingPairLabel пуст без editingRowKey и для неизвестного ключа', () => {
    const { api, editingRowKey } = setup()
    expect(api.editingPairLabel.value).toBe('')

    editingRowKey.value = 'no-such-key'
    expect(api.editingPairLabel.value).toBe('')
  })

  it('editingPairLabel: «Пара <label> (буквы)» для пары и fallback на id пары', () => {
    const { api, editingRowKey } = setup({ labels: { p1: 'Щит 1', p3: 'Щит 3' } })
    editingRowKey.value = PAIR1_KEY
    expect(api.editingPairLabel.value).toBe('Пара Щит 1 (А, Б)')

    editingRowKey.value = PAIR3_KEY
    expect(api.editingPairLabel.value).toBe('Пара Щит 3 (А)')

    const fallback = setup()
    fallback.editingRowKey.value = PAIR1_KEY
    expect(fallback.api.editingPairLabel.value).toBe('Пара p1 (А, Б)')
  })

  it('editingPairLabel реактивно меняется при смене editingRowKey и pairLabels', () => {
    const { api, editingRowKey, pairLabels } = setup({ labels: { p1: 'Старое' } })
    editingRowKey.value = PAIR1_KEY
    expect(api.editingPairLabel.value).toBe('Пара Старое (А, Б)')

    pairLabels.value = { p1: 'Новое' }
    expect(api.editingPairLabel.value).toBe('Пара Новое (А, Б)')

    editingRowKey.value = PAIR3_KEY
    expect(api.editingPairLabel.value).toBe('Пара p3 (А)')
  })

  it('editingPairLabel пуст для строки без fromPair', () => {
    const { api, editingRowKey } = setup({
      cores: [{ id: 'x1', cable: 'cable-1', core_number: 1, from_pair: '', to_pair: 'p2' }],
    })
    editingRowKey.value = 'core|x1'
    expect(api.editingPairLabel.value).toBe('')
  })
})
