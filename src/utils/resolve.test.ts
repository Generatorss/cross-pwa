import { describe, it, expect, vi, beforeEach } from 'vitest'

// resolve.ts импортирует '@/db', поэтому мок обязателен — иначе резолвинг падает.
// resolvePairContext поднимается по цепочке pair → plint → box → rack → cabinet → object.
// Таблицы хранят записи в памяти и отдают их по id через get().
type TableName = 'pairs' | 'plints' | 'boxes' | 'racks' | 'cabinets' | 'objects'
type Row = { id: string } & Record<string, unknown>

const { store } = vi.hoisted(() => {
  const store: Record<TableName, Row[]> = {
    pairs: [],
    plints: [],
    boxes: [],
    racks: [],
    cabinets: [],
    objects: [],
  }
  return { store }
})

vi.mock('@/db', () => {
  const table = (name: TableName) => ({
    get: async (id: string) => store[name].find((row) => row.id === id),
  })
  return {
    db: {
      pairs: table('pairs'),
      plints: table('plints'),
      boxes: table('boxes'),
      racks: table('racks'),
      cabinets: table('cabinets'),
      objects: table('objects'),
    },
  }
})

import { resolvePairContext, ctxLabel, type PairContext } from './resolve'

/** Полная цепочка: объект → шкаф → стойка → бокс → плинт → пара. */
function seedFullChain() {
  store.objects.push({ id: 'obj1', name: 'Объект А' })
  store.cabinets.push({ id: 'cab1', object: 'obj1', name: 'Шкаф 1' })
  store.racks.push({ id: 'rack1', cabinet: 'cab1', name: 'Стойка 1' })
  store.boxes.push({ id: 'box1', rack: 'rack1', number: '1.0' })
  store.plints.push({ id: 'plint1', box: 'box1', number: '2' })
  store.pairs.push({ id: 'pair1', plint: 'plint1', pair_number: 4 })
}

beforeEach(() => {
  for (const name of Object.keys(store) as TableName[]) {
    store[name].length = 0
  }
})

describe('resolvePairContext: успешный проход по всей цепочке', () => {
  it('возвращает записи всех уровней: pair → plint → box → rack → cabinet → object', async () => {
    seedFullChain()
    const ctx = await resolvePairContext('pair1')
    expect(ctx).not.toBeNull()
    expect(ctx?.pair).toBe(store.pairs[0])
    expect(ctx?.plint).toBe(store.plints[0])
    expect(ctx?.box).toBe(store.boxes[0])
    expect(ctx?.rack).toBe(store.racks[0])
    expect(ctx?.cabinet).toBe(store.cabinets[0])
    expect(ctx?.object).toBe(store.objects[0])
  })

  it('поля контекста содержат данные записей из базы', async () => {
    seedFullChain()
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.pair).toMatchObject({ id: 'pair1', pair_number: 4 })
    expect(ctx?.plint).toMatchObject({ number: '2' })
    expect(ctx?.box).toMatchObject({ number: '1.0' })
    expect(ctx?.rack).toMatchObject({ name: 'Стойка 1' })
    expect(ctx?.cabinet).toMatchObject({ name: 'Шкаф 1' })
    expect(ctx?.object).toMatchObject({ name: 'Объект А' })
  })

  it('возвращает контекст именно запрошенной пары', async () => {
    seedFullChain()
    store.pairs.push({ id: 'pair2', plint: 'plint1', pair_number: 5 })
    const ctx = await resolvePairContext('pair2')
    expect(ctx?.pair).toMatchObject({ id: 'pair2', pair_number: 5 })
    expect(ctx?.plint).toBe(store.plints[0])
  })
})

describe('resolvePairContext: обрыв цепочки на разных уровнях', () => {
  it('у пары нет ссылки на plint — plint и всё выше undefined', async () => {
    seedFullChain()
    store.pairs[0].plint = undefined
    const ctx = await resolvePairContext('pair1')
    expect(ctx).not.toBeNull()
    expect(ctx?.pair).toBe(store.pairs[0])
    expect(ctx?.plint).toBeUndefined()
    expect(ctx?.box).toBeUndefined()
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('plint не найден в базе — обрыв на plint', async () => {
    seedFullChain()
    store.plints.length = 0
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.pair).toBe(store.pairs[0])
    expect(ctx?.plint).toBeUndefined()
    expect(ctx?.box).toBeUndefined()
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('plint есть, box не найден — обрыв на box', async () => {
    seedFullChain()
    store.boxes.length = 0
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.plint).toBe(store.plints[0])
    expect(ctx?.box).toBeUndefined()
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('box есть, rack не найден — обрыв на rack', async () => {
    seedFullChain()
    store.racks.length = 0
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.box).toBe(store.boxes[0])
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('rack есть, cabinet не найден — обрыв на cabinet', async () => {
    seedFullChain()
    store.cabinets.length = 0
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.rack).toBe(store.racks[0])
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('cabinet есть, object не найден — обрыв на object', async () => {
    seedFullChain()
    store.objects.length = 0
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.cabinet).toBe(store.cabinets[0])
    expect(ctx?.object).toBeUndefined()
  })

  it('у plint нет ссылки на box — всё выше undefined', async () => {
    seedFullChain()
    store.plints[0].box = undefined
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.plint).toBe(store.plints[0])
    expect(ctx?.box).toBeUndefined()
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })

  it('у box нет ссылки на rack — всё выше undefined', async () => {
    seedFullChain()
    store.boxes[0].rack = undefined
    const ctx = await resolvePairContext('pair1')
    expect(ctx?.box).toBe(store.boxes[0])
    expect(ctx?.rack).toBeUndefined()
    expect(ctx?.cabinet).toBeUndefined()
    expect(ctx?.object).toBeUndefined()
  })
})

describe('resolvePairContext: несуществующая пара', () => {
  it('возвращает null для неизвестного pairId', async () => {
    seedFullChain()
    const ctx = await resolvePairContext('no-such-pair')
    expect(ctx).toBeNull()
  })

  it('возвращает null для пустой строки', async () => {
    seedFullChain()
    const ctx = await resolvePairContext('')
    expect(ctx).toBeNull()
  })

  it('возвращает null в пустой базе', async () => {
    const ctx = await resolvePairContext('pair1')
    expect(ctx).toBeNull()
  })
})

describe('ctxLabel: подпись стороны подключения', () => {
  it('null → «(запись не найдена)»', () => {
    expect(ctxLabel(null)).toBe('(запись не найдена)')
  })

  it('полный контекст выводит уровни через « / »', async () => {
    seedFullChain()
    const ctx = await resolvePairContext('pair1')
    expect(ctxLabel(ctx)).toBe('Объект А / Шкаф 1 / Стойка 1 / Бокс 1.0 / Плинт 2 / Пара 4')
  })

  it('только пара — без лишних разделителей', () => {
    const ctx: PairContext = { pair: { pair_number: 7 } }
    expect(ctxLabel(ctx)).toBe('Пара 7')
  })

  it('пропускает отсутствующие уровни', () => {
    const ctx: PairContext = {
      pair: { pair_number: 7 },
      cabinet: { name: 'Шкаф 1' },
      object: { name: 'Объект А' },
    }
    expect(ctxLabel(ctx)).toBe('Объект А / Шкаф 1 / Пара 7')
  })

  it('пара с pair_number = 0 всё равно выводится', () => {
    const ctx: PairContext = { pair: { pair_number: 0 } }
    expect(ctxLabel(ctx)).toBe('Пара 0')
  })

  it('пустые записи без имён не ломают подпись', () => {
    const ctx: PairContext = { pair: { pair_number: 7 }, cabinet: {}, rack: {} }
    expect(ctxLabel(ctx)).toBe('Пара 7')
  })
})
