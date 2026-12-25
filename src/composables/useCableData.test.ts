import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

// useCableData.ts импортирует '@/db' и '@/utils/cableLabels' — мокаем их.
// countPairLoads/MAX_CORES_PER_PAIR — настоящие (чистая логика из cableAccounting).
const h = vi.hoisted(() => {
  const cablesGet = vi.fn()
  const objectsToArray = vi.fn()
  const coresToArray = vi.fn()
  const coresGet = vi.fn()
  const coresToArrayForCable = vi.fn()
  const coresEquals = vi.fn((cableId: string) => ({
    toArray: () => coresToArrayForCable(cableId),
  }))
  const coresWhere = vi.fn((_field: string) => ({ equals: coresEquals }))
  const db = {
    cables: { get: cablesGet },
    objects: { toArray: objectsToArray },
    cores: { where: coresWhere, toArray: coresToArray, get: coresGet },
  }
  const resolvePairLabel = vi.fn()
  return {
    db,
    cablesGet,
    objectsToArray,
    coresToArray,
    coresGet,
    coresToArrayForCable,
    coresEquals,
    coresWhere,
    resolvePairLabel,
  }
})

vi.mock('@/db', () => ({ db: h.db }))
vi.mock('@/utils/cableLabels', () => ({ resolvePairLabel: h.resolvePairLabel }))

import { useCableData } from './useCableData'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'

type CoreLike = Record<string, unknown> & {
  id: string
  cable?: string
  core_number?: number | string
  from_pair?: string
  to_pair?: string
}
type ObjectLike = Record<string, unknown> & { id: string; name?: string }

function makeApi(editing: string | null = null) {
  const editingId = ref<string | null>(editing)
  const showForm = ref(true)
  const api = useCableData('cable-1', editingId, showForm)
  return { api, editingId, showForm }
}

type LoadOptions = {
  cable?: Record<string, unknown> | null
  objects?: ObjectLike[]
  cableCores?: CoreLike[]
  allCores?: CoreLike[]
  editingId?: string | null
  editingCore?: Record<string, unknown> | null
  labels?: Record<string, string>
}

async function setupLoad(options: LoadOptions = {}) {
  const cableCores = options.cableCores ?? []
  h.cablesGet.mockResolvedValue(
    options.cable === undefined ? { id: 'cable-1', name: 'Кабель 1' } : options.cable
  )
  h.objectsToArray.mockResolvedValue(options.objects ?? [])
  h.coresToArrayForCable.mockImplementation(async () => [...cableCores])
  h.coresToArray.mockImplementation(async () => [...(options.allCores ?? cableCores)])
  h.coresGet.mockResolvedValue(options.editingCore)
  h.resolvePairLabel.mockImplementation(
    async (id: string) => options.labels?.[id] ?? (id ? `label:${id}` : '')
  )
  const { api, editingId, showForm } = makeApi(options.editingId ?? null)
  await api.load()
  return { api, editingId, showForm }
}

// Набор для computed: в allCores есть жилы разных кабелей.
// Счётчики: p1=3 (c1,c2,c4), p2=2 (c1,c3), p3=2 (c2,c3), p4=1 (c4).
const LOAD_CORES: CoreLike[] = [
  { id: 'c1', cable: 'cable-1', core_number: 1, from_pair: 'p1', to_pair: 'p2' },
  { id: 'c2', cable: 'cable-1', core_number: 2, from_pair: 'p1', to_pair: 'p3' },
  { id: 'c3', cable: 'cable-1', core_number: 3, from_pair: 'p2', to_pair: 'p3' },
  { id: 'c4', cable: 'cable-2', core_number: 4, from_pair: 'p1', to_pair: 'p4' },
]

beforeEach(() => {
  h.cablesGet.mockReset().mockResolvedValue(null)
  h.objectsToArray.mockReset().mockResolvedValue([])
  h.coresToArray.mockReset().mockResolvedValue([])
  h.coresToArrayForCable.mockReset().mockResolvedValue([])
  h.coresGet.mockReset().mockResolvedValue(undefined)
  h.coresWhere.mockClear()
  h.coresEquals.mockClear()
  h.resolvePairLabel
    .mockReset()
    .mockImplementation(async (id: string) => (id ? `label:${id}` : ''))
})

describe('useCableData: начальное состояние и objectName', () => {
  it('начальные refs пусты, computed возвращают пустые структуры', () => {
    const { api } = makeApi()

    expect(api.cable.value).toBeNull()
    expect(api.objects.value).toEqual([])
    expect(api.cores.value).toEqual([])
    expect(api.allCores.value).toEqual([])
    expect(api.pairLabels.value).toEqual({})
    expect(api.pairLoads.value.size).toBe(0)
    expect(api.allPairLoads.value.size).toBe(0)
    expect(api.legacyCompanions.value).toEqual([])
    expect(api.fullPairs.value.size).toBe(0)
    expect(api.pairFreeSlots('unknown')).toBe(MAX_CORES_PER_PAIR)
  })

  it('objectName возвращает name найденного объекта', () => {
    const { api } = makeApi()
    api.objects.value = [{ id: 'obj-1', name: 'Объект 1' }]
    expect(api.objectName('obj-1')).toBe('Объект 1')
  })

  it('objectName: неизвестный id и объект без name → id', () => {
    const { api } = makeApi()
    api.objects.value = [{ id: 'obj-2' }]
    expect(api.objectName('missing')).toBe('missing')
    expect(api.objectName('obj-2')).toBe('obj-2')
  })

  it('objectName(пустой id) → «—»', () => {
    const { api } = makeApi()
    api.objects.value = [{ id: 'obj-1', name: 'Объект 1' }]
    expect(api.objectName('')).toBe('—')
  })
})

describe('useCableData: load — успешная загрузка', () => {
  it('заполняет cable/objects/cores/allCores, сортирует cores по core_number и строит pairLabels', async () => {
    const cable: Record<string, unknown> = { id: 'cable-1', name: 'Кабель 1' }
    const objects: ObjectLike[] = [{ id: 'obj-1', name: 'Объект 1' }]
    const cableCores: CoreLike[] = [
      { id: 'c2', cable: 'cable-1', core_number: '10', from_pair: 'p1', to_pair: 'p2' },
      { id: 'c1', cable: 'cable-1', core_number: 2, from_pair: 'p2', to_pair: 'p3' },
      { id: 'c3', cable: 'cable-1', core_number: 1, from_pair: 'p1', to_pair: 'p1' },
    ]
    const allCores: CoreLike[] = [
      ...cableCores,
      { id: 'other', cable: 'cable-2', core_number: 1, from_pair: 'p9', to_pair: '' },
    ]

    const { api } = await setupLoad({ cable, objects, cableCores, allCores })

    expect(api.cable.value).toEqual(cable)
    expect(api.objects.value).toEqual(objects)
    expect(api.cores.value.map((c: CoreLike) => c.id)).toEqual(['c3', 'c1', 'c2'])
    expect(api.allCores.value).toHaveLength(4)
    expect(api.pairLabels.value).toEqual({
      p1: 'label:p1',
      p2: 'label:p2',
      p3: 'label:p3',
    })
    // метки строятся только по cores текущего кабеля (p9 — из чужого allCores)
    expect(h.resolvePairLabel).toHaveBeenCalledTimes(3)
    expect(h.resolvePairLabel).not.toHaveBeenCalledWith('p9')
    expect(h.cablesGet).toHaveBeenCalledWith('cable-1')
    expect(h.objectsToArray).toHaveBeenCalledTimes(1)
    expect(h.coresWhere).toHaveBeenCalledWith('cable')
    expect(h.coresEquals).toHaveBeenCalledWith('cable-1')
    expect(h.coresToArrayForCable).toHaveBeenCalledWith('cable-1')
    expect(h.coresToArray).toHaveBeenCalledTimes(1)
  })

  it('cable не найден (null) — остальные данные всё равно загружаются', async () => {
    const objects: ObjectLike[] = [{ id: 'obj-1', name: 'Объект 1' }]
    const cableCores: CoreLike[] = [{ id: 'c1', cable: 'cable-1', core_number: 1 }]

    const { api } = await setupLoad({ cable: null, objects, cableCores })

    expect(api.cable.value).toBeNull()
    expect(api.objects.value).toEqual(objects)
    expect(api.cores.value).toHaveLength(1)
    expect(api.allCores.value).toHaveLength(1)
    expect(api.pairLabels.value).toEqual({})
  })

  it('редактируемая жила существует: db.cores.get вызван, editingId и showForm не меняются', async () => {
    const { editingId, showForm } = await setupLoad({
      editingId: 'core-1',
      editingCore: { id: 'core-1', core_number: 1 },
      cableCores: [{ id: 'core-1', cable: 'cable-1', core_number: 1 }],
    })

    expect(h.coresGet).toHaveBeenCalledWith('core-1')
    expect(editingId.value).toBe('core-1')
    expect(showForm.value).toBe(true)
  })

  it('редактируемая жила не найдена: editingId=null и showForm=false', async () => {
    const { editingId, showForm } = await setupLoad({
      editingId: 'missing-core',
      editingCore: undefined,
    })

    expect(h.coresGet).toHaveBeenCalledWith('missing-core')
    expect(editingId.value).toBeNull()
    expect(showForm.value).toBe(false)
  })

  it('editingId=null: db.cores.get не вызывается, showForm остаётся true', async () => {
    const { editingId, showForm } = await setupLoad({
      editingId: null,
      editingCore: { id: 'unused' },
    })

    expect(h.coresGet).not.toHaveBeenCalled()
    expect(editingId.value).toBeNull()
    expect(showForm.value).toBe(true)
  })
})

describe('useCableData: load — ошибки', () => {
  it('reject db.cables.get пробрасывается; objects/cores не запрашиваются', async () => {
    const { api } = makeApi()
    h.cablesGet.mockRejectedValue(new Error('cable fail'))

    await expect(api.load()).rejects.toThrow('cable fail')

    expect(api.cable.value).toBeNull()
    expect(h.objectsToArray).not.toHaveBeenCalled()
    expect(h.coresWhere).not.toHaveBeenCalled()
  })

  it('reject db.objects.toArray пробрасывается после установки cable', async () => {
    const { api } = makeApi()
    h.cablesGet.mockResolvedValue({ id: 'cable-1', name: 'Кабель 1' })
    h.objectsToArray.mockRejectedValue(new Error('objects fail'))

    await expect(api.load()).rejects.toThrow('objects fail')

    expect(api.cable.value).toEqual({ id: 'cable-1', name: 'Кабель 1' })
    expect(h.coresWhere).not.toHaveBeenCalled()
  })

  it('reject запроса cores текущего кабеля пробрасывается; allCores не запрашивается', async () => {
    const { api } = makeApi()
    h.cablesGet.mockResolvedValue({ id: 'cable-1', name: 'Кабель 1' })
    h.objectsToArray.mockResolvedValue([])
    h.coresToArrayForCable.mockRejectedValue(new Error('cores fail'))

    await expect(api.load()).rejects.toThrow('cores fail')
    expect(h.coresToArray).not.toHaveBeenCalled()
  })

  it('reject db.cores.toArray (allCores) пробрасывается', async () => {
    const { api } = makeApi()
    h.cablesGet.mockResolvedValue({ id: 'cable-1' })
    h.coresToArrayForCable.mockResolvedValue([])
    h.coresToArray.mockRejectedValue(new Error('all cores fail'))

    await expect(api.load()).rejects.toThrow('all cores fail')
  })

  it('reject db.cores.get для editingId пробрасывается; метки не запрашиваются', async () => {
    const { api } = makeApi('core-1')
    h.cablesGet.mockResolvedValue({ id: 'cable-1' })
    h.coresGet.mockRejectedValue(new Error('core get fail'))

    await expect(api.load()).rejects.toThrow('core get fail')
    expect(h.resolvePairLabel).not.toHaveBeenCalled()
  })

  it('reject resolvePairLabel пробрасывается; pairLabels остаётся пустым', async () => {
    const { api } = makeApi()
    h.cablesGet.mockResolvedValue({ id: 'cable-1' })
    h.coresToArrayForCable.mockResolvedValue([
      { id: 'c1', cable: 'cable-1', core_number: 1, from_pair: 'p1', to_pair: '' },
    ])
    h.resolvePairLabel.mockRejectedValue(new Error('label fail'))

    await expect(api.load()).rejects.toThrow('label fail')
    expect(api.pairLabels.value).toEqual({})
  })
})

describe('useCableData: pairLoads / allPairLoads / fullPairs / pairFreeSlots', () => {
  it('pairLoads исключает editingId, allPairLoads считает все жилы', () => {
    const { api, editingId } = makeApi('c1')
    api.allCores.value = LOAD_CORES

    expect(api.allPairLoads.value.get('p1')).toBe(3)
    expect(api.allPairLoads.value.get('p2')).toBe(2)
    expect(api.allPairLoads.value.get('p3')).toBe(2)
    expect(api.allPairLoads.value.get('p4')).toBe(1)

    expect(api.pairLoads.value.get('p1')).toBe(2)
    expect(api.pairLoads.value.get('p2')).toBe(1)
    expect(api.pairLoads.value.get('p3')).toBe(2)
    expect(api.pairLoads.value.get('p4')).toBe(1)

    editingId.value = null
    expect(api.pairLoads.value.get('p1')).toBe(3)
    expect(api.allPairLoads.value.get('p1')).toBe(3)
  })

  it('pairLoads реактивно пересчитывается при смене editingId', () => {
    const { api, editingId } = makeApi('c1')
    api.allCores.value = LOAD_CORES
    expect(api.pairLoads.value.get('p2')).toBe(1)

    editingId.value = 'c2'
    expect(api.pairLoads.value.get('p2')).toBe(2)
    expect(api.pairLoads.value.get('p3')).toBe(1)
    expect(api.pairLoads.value.get('p1')).toBe(2)

    editingId.value = null
    expect(api.pairLoads.value.get('p1')).toBe(3)
    expect(api.pairLoads.value.get('p2')).toBe(2)
  })

  it('fullPairs содержит пары с pairLoads >= MAX и реагирует на смену editingId', () => {
    const { api, editingId } = makeApi(null)
    api.allCores.value = LOAD_CORES

    expect([...api.fullPairs.value].sort()).toEqual(['p1', 'p2', 'p3'])

    editingId.value = 'c1'
    // без c1: p1=2, p2=1, p3=2, p4=1
    expect([...api.fullPairs.value].sort()).toEqual(['p1', 'p3'])
  })

  it('pairFreeSlots: 0 для заполненных/переполненных, остаток для неполных, MAX для неизвестной', () => {
    const { api, editingId } = makeApi(null)
    api.allCores.value = LOAD_CORES

    expect(api.pairFreeSlots('p1')).toBe(0) // 3 жилы > MAX
    expect(api.pairFreeSlots('p2')).toBe(0) // ровно MAX
    expect(api.pairFreeSlots('p4')).toBe(1)
    expect(api.pairFreeSlots('unknown')).toBe(MAX_CORES_PER_PAIR)

    editingId.value = 'c1'
    // без c1: p2 = 1 жила
    expect(api.pairFreeSlots('p2')).toBe(1)
    expect(api.pairFreeSlots('p1')).toBe(0)
  })

  it('одна жила с одинаковыми from_pair и to_pair считается один раз; жила без пар не считается', () => {
    const { api } = makeApi(null)
    api.allCores.value = [
      { id: 'same', cable: 'cable-1', core_number: 1, from_pair: 'p1', to_pair: 'p1' },
      { id: 'empty', cable: 'cable-1', core_number: 2 },
    ]

    expect(api.allPairLoads.value.get('p1')).toBe(1)
    expect(api.allPairLoads.value.size).toBe(1)
  })
})

describe('useCableData: legacyCompanions', () => {
  const cores: CoreLike[] = [
    { id: 'c1', cable: 'cable-1', from_pair: 'p1', to_pair: 'p2' }, // оба конца по 1 → legacy
    { id: 'c2', cable: 'cable-1', from_pair: 'p3', to_pair: 'p4' },
    { id: 'c3', cable: 'cable-1', from_pair: 'p3', to_pair: '' }, // p3 = 2
    { id: 'c4', cable: 'cable-1', from_pair: 'p4', to_pair: 'p5' }, // p4 = 2
    { id: 'c5', cable: 'cable-1', from_pair: '', to_pair: 'p6' }, // пустой from
    { id: 'c6', cable: 'cable-1', from_pair: 'p7', to_pair: 'p8' }, // оба по 1 → legacy
  ]

  it('выбирает только жилы с непустыми концами и load=1 на обоих концах', () => {
    const { api } = makeApi(null)
    expect(api.legacyCompanions.value).toEqual([])

    api.allCores.value = cores
    api.cores.value = cores

    expect(api.legacyCompanions.value.map((c: CoreLike) => c.id)).toEqual(['c1', 'c6'])
  })

  it('legacyCompanions использует allPairLoads и не зависит от editingId', () => {
    const { api, editingId } = makeApi(null)
    api.allCores.value = cores
    api.cores.value = cores
    expect(api.legacyCompanions.value.map((c: CoreLike) => c.id)).toEqual(['c1', 'c6'])

    editingId.value = 'c1'
    // pairLoads исключил бы c1, но legacyCompanions смотрит на allPairLoads
    expect(api.legacyCompanions.value.map((c: CoreLike) => c.id)).toEqual(['c1', 'c6'])
  })
})
