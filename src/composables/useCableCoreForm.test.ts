import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'

// useCableCoreForm импортирует '@/db', '@/utils/outbox', '@/utils/id' и
// '@/utils/cableLabels' — мокаем все внешние границы. Vue ref/watch — настоящие.
const h = vi.hoisted(() => {
  const coresGet = vi.fn()
  const db = { cores: { get: coresGet } }
  const saveCreate = vi.fn()
  const saveUpdate = vi.fn()
  const generatePbId = vi.fn(() => 'new-id')
  const resolvePairLocation = vi.fn()
  return { coresGet, db, saveCreate, saveUpdate, generatePbId, resolvePairLocation }
})

vi.mock('@/db', () => ({ db: h.db }))
vi.mock('@/utils/outbox', () => ({
  saveCreate: h.saveCreate,
  saveUpdate: h.saveUpdate,
}))
vi.mock('@/utils/id', () => ({ generatePbId: h.generatePbId }))
vi.mock('@/utils/cableLabels', () => ({
  resolvePairLocation: h.resolvePairLocation,
}))

import { useCableCoreForm, type CableCoreFormDeps } from './useCableCoreForm'

const alertMock = vi.fn<(message?: string) => void>()
const NOW = '2026-03-20T09:15:00.000Z'

type FormValues = { core_number: number; from_pair: string; to_pair: string }

async function flushPromises(turns = 8) {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

function makeDeps(overrides: Partial<CableCoreFormDeps> = {}): CableCoreFormDeps {
  return {
    cableId: 'cable-1',
    getCores: vi.fn(() => []),
    getFullPairs: vi.fn(() => new Set<string>()),
    getPairLabels: vi.fn(() => ({})),
    reload: vi.fn(async () => undefined),
    closeBatchForm: vi.fn(),
    ...overrides,
  }
}

async function setup(overrides: Partial<CableCoreFormDeps> = {}) {
  const deps = makeDeps(overrides)
  const api = useCableCoreForm(deps)
  await flushPromises()
  return { api, deps }
}

async function prepareSubmit(
  overrides: Partial<CableCoreFormDeps> = {},
  values: FormValues = { core_number: 3, from_pair: 'p1', to_pair: 't1' }
) {
  const { api, deps } = await setup(overrides)
  api.showForm.value = true
  api.form.value = values
  await flushPromises()
  return { api, deps }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  h.coresGet.mockReset().mockResolvedValue(undefined)
  h.saveCreate.mockReset().mockResolvedValue(undefined)
  h.saveUpdate.mockReset().mockResolvedValue(undefined)
  h.generatePbId.mockReset().mockReturnValue('new-id')
  h.resolvePairLocation
    .mockReset()
    .mockImplementation(async (id: string) => (id ? `loc:${id}` : ''))
  alertMock.mockReset()
  vi.stubGlobal('alert', alertMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useCableCoreForm: начальное состояние и watchers локаций', () => {
  it('начальные refs: форма закрыта, значения по умолчанию, formId=0', async () => {
    const { api } = await setup()

    expect(api.showForm.value).toBe(false)
    expect(api.editingId.value).toBeNull()
    expect(api.editingRowKey.value).toBeNull()
    expect(api.formId.value).toBe(0)
    expect(api.coreFormEl.value).toBeNull()
    expect(api.form.value).toEqual({ core_number: 1, from_pair: '', to_pair: '' })
    expect(api.saving.value).toBe(false)
    expect(api.fromPairLocation.value).toBe('')
    expect(api.toPairLocation.value).toBe('')

    // immediate-watch для обеих пар вызван с пустыми id
    expect(h.resolvePairLocation).toHaveBeenCalledTimes(2)
    expect(h.resolvePairLocation).toHaveBeenNthCalledWith(1, '')
    expect(h.resolvePairLocation).toHaveBeenNthCalledWith(2, '')
  })

  it('изменение form.from_pair и form.to_pair обновляет локации через resolvePairLocation', async () => {
    const { api } = await setup()
    h.resolvePairLocation.mockClear()

    api.form.value.from_pair = 'p1'
    api.form.value.to_pair = 'p2'
    await flushPromises()

    expect(h.resolvePairLocation).toHaveBeenCalledWith('p1')
    expect(h.resolvePairLocation).toHaveBeenCalledWith('p2')
    expect(api.fromPairLocation.value).toBe('loc:p1')
    expect(api.toPairLocation.value).toBe('loc:p2')
  })

  it('clearFromPair/clearToPair очищают поля и локации после watcher', async () => {
    const { api } = await setup()
    api.form.value.from_pair = 'p1'
    api.form.value.to_pair = 'p2'
    await flushPromises()
    expect(api.fromPairLocation.value).toBe('loc:p1')
    expect(api.toPairLocation.value).toBe('loc:p2')

    api.clearFromPair()
    api.clearToPair()
    await flushPromises()

    expect(api.form.value.from_pair).toBe('')
    expect(api.form.value.to_pair).toBe('')
    expect(api.fromPairLocation.value).toBe('')
    expect(api.toPairLocation.value).toBe('')
  })

  it('cancelForm: скрывает форму и сбрасывает editingId/editingRowKey, но не form/formId', async () => {
    const { api } = await setup()
    api.showForm.value = true
    api.editingId.value = 'core-1'
    api.editingRowKey.value = 'row-1'
    api.formId.value = 7
    api.form.value = { core_number: 5, from_pair: 'p1', to_pair: 'p2' }
    await flushPromises()

    api.cancelForm()

    expect(api.showForm.value).toBe(false)
    expect(api.editingId.value).toBeNull()
    expect(api.editingRowKey.value).toBeNull()
    expect(api.form.value).toEqual({ core_number: 5, from_pair: 'p1', to_pair: 'p2' })
    expect(api.formId.value).toBe(7)
  })
})

describe('useCableCoreForm: openCreate и openEdit', () => {
  it('openCreate: core_number = последний core_number + 1, formId++, сброс полей, closeBatchForm, showForm', async () => {
    const closeBatchForm = vi.fn()
    const getCores = vi.fn(() => [{ core_number: 2 }, { core_number: '6' }])
    const { api, deps } = await setup({
      getCores,
      closeBatchForm,
    })
    api.formId.value = 4
    api.editingId.value = 'old-id'
    api.editingRowKey.value = 'old-row'
    api.form.value = { core_number: 9, from_pair: 'p1', to_pair: 'p2' }
    await flushPromises()

    api.openCreate()
    await flushPromises()

    expect(api.form.value).toEqual({ core_number: 7, from_pair: '', to_pair: '' })
    expect(api.formId.value).toBe(5)
    expect(api.editingId.value).toBeNull()
    expect(api.editingRowKey.value).toBeNull()
    expect(api.showForm.value).toBe(true)
    expect(closeBatchForm).toHaveBeenCalledTimes(1)
    expect(api.fromPairLocation.value).toBe('')
    expect(api.toPairLocation.value).toBe('')
    expect(getCores).toHaveBeenCalled()
    expect(deps.getCores).toBe(getCores)
  })

  it('openCreate при пустом списке жил ставит core_number = 1', async () => {
    const { api } = await setup({ getCores: () => [] })
    api.form.value.core_number = 10

    api.openCreate()

    expect(api.form.value.core_number).toBe(1)
  })

  it('openCreate при нечисловом последнем core_number ставит 1', async () => {
    const { api } = await setup({
      getCores: () => [{ core_number: 5 }, { core_number: 'abc' }],
    })
    api.openCreate()
    expect(api.form.value.core_number).toBe(1)
  })

  it('openEdit: поля из core, editingId, formId++, closeBatchForm, showForm и fallback to_pair', async () => {
    const closeBatchForm = vi.fn()
    const { api } = await setup({ closeBatchForm })
    api.formId.value = 3

    api.openEdit({ id: 'core-5', core_number: '12', from_pair: 'p1', to_pair: undefined })
    await flushPromises()

    expect(api.form.value).toEqual({ core_number: 12, from_pair: 'p1', to_pair: '' })
    expect(api.editingId.value).toBe('core-5')
    expect(api.editingRowKey.value).toBeNull()
    expect(api.formId.value).toBe(4)
    expect(api.showForm.value).toBe(true)
    expect(closeBatchForm).toHaveBeenCalledTimes(1)
    expect(api.fromPairLocation.value).toBe('loc:p1')
    expect(api.toPairLocation.value).toBe('')
  })

  it('openEdit при отсутствующих from_pair/to_pair ставит пустые строки', async () => {
    const { api } = await setup()
    api.openEdit({ id: 'core-6', core_number: 2 })
    await flushPromises()

    expect(api.form.value).toEqual({ core_number: 2, from_pair: '', to_pair: '' })
    expect(api.editingId.value).toBe('core-6')
  })

  it('openEdit после nextTick прокручивает coreFormEl.scrollIntoView к форме', async () => {
    const { api } = await setup()
    const scrollIntoView = vi.fn()
    api.coreFormEl.value = { scrollIntoView } as unknown as HTMLElement

    api.openEdit({ id: 'core-7', core_number: 1, from_pair: '', to_pair: '' })
    await nextTick()

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  })

  it('openEdit при coreFormEl = null не падает', async () => {
    const { api } = await setup()
    api.openEdit({ id: 'core-8', core_number: 1, from_pair: '', to_pair: '' })
    await nextTick()
    expect(api.showForm.value).toBe(true)
  })
})

describe('useCableCoreForm: submit — валидация', () => {
  it('core_number 0, отрицательное и NaN → alert, getFullPairs/save не вызываются', async () => {
    const { api, deps } = await prepareSubmit({}, { core_number: 0, from_pair: 'p1', to_pair: 't1' })

    await api.submit()
    api.form.value.core_number = -1
    await api.submit()
    api.form.value.core_number = NaN
    await api.submit()

    expect(alertMock).toHaveBeenCalledTimes(3)
    expect(alertMock).toHaveBeenNthCalledWith(1, 'core_number должен быть положительным числом')
    expect(alertMock).toHaveBeenNthCalledWith(2, 'core_number должен быть положительным числом')
    expect(alertMock).toHaveBeenNthCalledWith(3, 'core_number должен быть положительным числом')
    expect(deps.getFullPairs).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(false)
  })

  it('пара «От» заполнена → alert с подписью из pairLabels, без сохранения', async () => {
    const full = new Set(['p1'])
    const labels = { p1: 'Щит 1' }
    const { api } = await prepareSubmit(
      { getFullPairs: () => full, getPairLabels: () => labels },
      { core_number: 1, from_pair: 'p1', to_pair: 't1' }
    )

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith(
      `Пара «От» (Щит 1) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
    )
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(false)
  })

  it('пара «К» заполнена → alert с fallback-подписью id, без сохранения', async () => {
    const full = new Set(['t1'])
    const { api } = await prepareSubmit(
      { getFullPairs: () => full, getPairLabels: () => ({}) },
      { core_number: 1, from_pair: 'p1', to_pair: 't1' }
    )

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith(
      `Пара «К» (t1) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
    )
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(false)
  })

  it('from_pair и to_pair совпадают → alert про совпадение', async () => {
    const { api } = await prepareSubmit(
      { getFullPairs: () => new Set<string>(), getPairLabels: () => ({}) },
      { core_number: 1, from_pair: 'p1', to_pair: 'p1' }
    )

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Пара «От» и «К» не могут совпадать.')
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(api.saving.value).toBe(false)
  })
})

describe('useCableCoreForm: submit — создание жилы', () => {
  it('успех (create): saving=true во время save, saveCreate с record/payload/now, cancelForm, reload', async () => {
    let finishSave: (() => void) | undefined
    h.saveCreate.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve
        })
    )
    const { api, deps } = await prepareSubmit()

    const pending = api.submit()
    await flushPromises()

    expect(api.saving.value).toBe(true)
    expect(api.showForm.value).toBe(true)
    expect(h.coresGet).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)

    finishSave?.()
    await pending

    expect(api.saving.value).toBe(false)
    expect(api.showForm.value).toBe(false)
    expect(api.editingId.value).toBeNull()
    expect(api.editingRowKey.value).toBeNull()
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(h.generatePbId).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(alertMock).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledWith(
      'cores',
      {
        id: 'new-id',
        cable: 'cable-1',
        core_number: 3,
        from_pair: 'p1',
        to_pair: 't1',
        created: NOW,
        updated: NOW,
      },
      {
        id: 'new-id',
        cable: 'cable-1',
        core_number: 3,
        from_pair: 'p1',
        to_pair: 't1',
      },
      NOW
    )
  })

  it('пустые from_pair/to_pair допустимы, даже если getFullPairs содержит ""', async () => {
    const { api } = await prepareSubmit(
      { getFullPairs: () => new Set(['']), getPairLabels: () => ({}) },
      { core_number: 1, from_pair: '', to_pair: '' }
    )

    await api.submit()

    expect(alertMock).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledWith(
      'cores',
      {
        id: 'new-id',
        cable: 'cable-1',
        core_number: 1,
        from_pair: '',
        to_pair: '',
        created: NOW,
        updated: NOW,
      },
      { id: 'new-id', cable: 'cable-1', core_number: 1, from_pair: '', to_pair: '' },
      NOW
    )
    expect(api.showForm.value).toBe(false)
  })

  it('пустой editingId ("") трактуется как создание: db.cores.get не вызывается', async () => {
    const { api } = await prepareSubmit()
    api.editingId.value = ''

    await api.submit()

    expect(h.coresGet).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).not.toHaveBeenCalled()
  })
})

describe('useCableCoreForm: submit — обновление и fallback при отсутствии core', () => {
  it('успех (update): db.cores.get(existing), saveUpdate с патчем и now, saveCreate не вызывается', async () => {
    h.coresGet.mockResolvedValue({ id: 'core-5', core_number: 2 })
    const { api, deps } = await prepareSubmit()
    api.editingId.value = 'core-5'
    api.form.value = { core_number: 7, from_pair: 'p1', to_pair: 't1' }
    await flushPromises()

    await api.submit()

    expect(h.coresGet).toHaveBeenCalledWith('core-5')
    expect(h.saveUpdate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).toHaveBeenCalledWith(
      'cores',
      'core-5',
      { core_number: 7, from_pair: 'p1', to_pair: 't1', updated: NOW },
      NOW
    )
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.generatePbId).not.toHaveBeenCalled()
    expect(api.editingId.value).toBeNull()
    expect(api.showForm.value).toBe(false)
    expect(deps.reload).toHaveBeenCalledTimes(1)
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('editingId задан, но core не найден → fallback на создание с новым id', async () => {
    h.coresGet.mockResolvedValue(undefined)
    h.generatePbId.mockReturnValueOnce('fallback-id')
    const { api, deps } = await prepareSubmit()
    api.editingId.value = 'missing-core'
    api.form.value = { core_number: 4, from_pair: 'p1', to_pair: 't1' }
    await flushPromises()

    await api.submit()

    expect(h.coresGet).toHaveBeenCalledWith('missing-core')
    expect(h.saveUpdate).not.toHaveBeenCalled()
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledWith(
      'cores',
      {
        id: 'fallback-id',
        cable: 'cable-1',
        core_number: 4,
        from_pair: 'p1',
        to_pair: 't1',
        created: NOW,
        updated: NOW,
      },
      {
        id: 'fallback-id',
        cable: 'cable-1',
        core_number: 4,
        from_pair: 'p1',
        to_pair: 't1',
      },
      NOW
    )
    expect(api.editingId.value).toBeNull()
    expect(deps.reload).toHaveBeenCalledTimes(1)
  })

  it('editingId задан, db.cores.get вернул null → тоже fallback на создание', async () => {
    h.coresGet.mockResolvedValue(null)
    const { api } = await prepareSubmit()
    api.editingId.value = 'null-core'
    api.form.value = { core_number: 2, from_pair: '', to_pair: '' }
    await flushPromises()

    await api.submit()

    expect(h.coresGet).toHaveBeenCalledWith('null-core')
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
    expect(h.saveUpdate).not.toHaveBeenCalled()
  })
})

describe('useCableCoreForm: submit — ошибки БД/сохранения/reload', () => {
  it('reject db.cores.get: alert «Ошибка: …», saving=false, форма и editingId остаются', async () => {
    h.coresGet.mockRejectedValue(new Error('get fail'))
    const { api, deps } = await prepareSubmit()
    api.editingId.value = 'core-1'
    api.showForm.value = true

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: get fail')
    expect(api.saving.value).toBe(false)
    expect(api.showForm.value).toBe(true)
    expect(api.editingId.value).toBe('core-1')
    expect(deps.reload).not.toHaveBeenCalled()
    expect(h.saveCreate).not.toHaveBeenCalled()
    expect(h.saveUpdate).not.toHaveBeenCalled()
  })

  it('reject saveCreate: alert, saving=false, форма не закрывается, reload не вызывается', async () => {
    h.saveCreate.mockRejectedValue(new Error('save fail'))
    const { api, deps } = await prepareSubmit()
    api.showForm.value = true

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: save fail')
    expect(api.saving.value).toBe(false)
    expect(api.showForm.value).toBe(true)
    expect(deps.reload).not.toHaveBeenCalled()
  })

  it('reject saveUpdate: alert, saving=false, editingId и форма остаются', async () => {
    h.coresGet.mockResolvedValue({ id: 'core-1', core_number: 1 })
    h.saveUpdate.mockRejectedValue(new Error('update fail'))
    const { api, deps } = await prepareSubmit()
    api.editingId.value = 'core-1'
    api.showForm.value = true
    await flushPromises()

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: update fail')
    expect(api.saving.value).toBe(false)
    expect(api.showForm.value).toBe(true)
    expect(api.editingId.value).toBe('core-1')
    expect(deps.reload).not.toHaveBeenCalled()
  })

  it('reject deps.reload после успешного save: alert, saving=false, форма уже закрыта', async () => {
    const reload = vi.fn(async () => {
      throw new Error('reload fail')
    })
    const { api } = await prepareSubmit({ reload })
    api.showForm.value = true

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: reload fail')
    expect(api.saving.value).toBe(false)
    expect(api.showForm.value).toBe(false)
    expect(api.editingId.value).toBeNull()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(h.saveCreate).toHaveBeenCalledTimes(1)
  })

  it('reject не-Error значением: alert «Ошибка: boom»', async () => {
    h.saveCreate.mockRejectedValue('boom')
    const { api } = await prepareSubmit()

    await api.submit()

    expect(alertMock).toHaveBeenCalledWith('Ошибка: boom')
    expect(api.saving.value).toBe(false)
  })
})
