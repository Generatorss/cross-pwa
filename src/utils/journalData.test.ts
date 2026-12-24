import { describe, it, expect, vi, beforeEach } from 'vitest'

// journalData.ts импортирует '@/db', поэтому мок обязателен — иначе резолвинг падает.
// buildBoxData ходит в Dexie, поэтому таблицы наполняются данными перед каждым тестом.
// Мок повторяет цепочки Dexie: where('поле').equals(v) и where('поле').anyOf([...]).
const store = {
  boxes: [] as Record<string, unknown>[],
  racks: [] as Record<string, unknown>[],
  cabinets: [] as Record<string, unknown>[],
  objects: [] as Record<string, unknown>[],
  plints: [] as Record<string, unknown>[],
  pairs: [] as Record<string, unknown>[],
  cross_connections: [] as Record<string, unknown>[],
  lines: [] as Record<string, unknown>[],
  fault_types: [] as Record<string, unknown>[],
  local_equipment: [] as Record<string, unknown>[],
  cables: [] as Record<string, unknown>[],
}

function makeTable(name: keyof typeof store) {
  return {
    get: async (id: string) => store[name].find((row) => row.id === id),
    toArray: async () => [...store[name]],
    where: (field: string) => ({
      equals: (value: unknown) => ({
        toArray: async () => store[name].filter((row) => row[field] === value),
      }),
      anyOf: (values: unknown[]) => ({
        toArray: async () => store[name].filter((row) => values.includes(row[field])),
      }),
    }),
  }
}

vi.mock('@/db', () => ({
  db: {
    boxes: makeTable('boxes'),
    racks: makeTable('racks'),
    cabinets: makeTable('cabinets'),
    objects: makeTable('objects'),
    plints: makeTable('plints'),
    pairs: makeTable('pairs'),
    cross_connections: makeTable('cross_connections'),
    lines: makeTable('lines'),
    fault_types: makeTable('fault_types'),
    local_equipment: makeTable('local_equipment'),
    cables: makeTable('cables'),
  },
}))

import { buildBoxData } from './journalData'

/** Полностью очищает «базу» между тестами. */
function resetStore() {
  for (const key of Object.keys(store) as (keyof typeof store)[]) {
    store[key].length = 0
  }
}

/** Минимальная иерархия: объект → шкаф → стойка → бокс. */
function seedHierarchy(boxNumber = '1.0') {
  store.objects.push({ id: 'obj1', name: 'Объект А' })
  store.cabinets.push({ id: 'cab1', object: 'obj1', name: 'Шкаф 1' })
  store.racks.push({ id: 'rack1', cabinet: 'cab1', number: '1' })
  store.boxes.push({ id: 'box1', rack: 'rack1', number: boxNumber })
}

/** Добавляет плинт и пары с номерами из массива. */
function seedPlintWithPairs(plintId: string, plintNumber: string, pairNumbers: number[]) {
  store.plints.push({ id: plintId, box: 'box1', number: plintNumber })
  for (const n of pairNumbers) {
    store.pairs.push({ id: `${plintId}-p${n}`, plint: plintId, pair_number: n })
  }
}

beforeEach(() => {
  resetStore()
})

describe('buildBoxData: отсутствие бокса', () => {
  it('возвращает null, если бокса нет в базе', async () => {
    const result = await buildBoxData('missing-box')
    expect(result).toBeNull()
  })

  it('возвращает null при пустой строке как id', async () => {
    const result = await buildBoxData('')
    expect(result).toBeNull()
  })
})

describe('buildBoxData: пустой бокс без плинтов', () => {
  it('без плинтов pairCount = 0 и rows пустой', async () => {
    seedHierarchy()
    const result = await buildBoxData('box1')
    expect(result).not.toBeNull()
    expect(result?.pairCount).toBe(0)
    expect(result?.rows).toEqual([])
  })

  it('плинт без пар даёт pairCount = 0 и rows пустой', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [])
    const result = await buildBoxData('box1')
    expect(result?.pairCount).toBe(0)
    expect(result?.rows).toEqual([])
  })
})

describe('buildBoxData: pairCount = реальное число пар', () => {
  it('один плинт с одной парой — 1', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    const result = await buildBoxData('box1')
    expect(result?.pairCount).toBe(1)
  })

  it('два плинта по одной паре — 2', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    seedPlintWithPairs('plint2', '2', [2])
    const result = await buildBoxData('box1')
    expect(result?.pairCount).toBe(2)
  })

  it('три плинта, четыре пары — 4 (пустой плинт не считается)', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1, 2, 3])
    seedPlintWithPairs('plint2', '2', [])
    seedPlintWithPairs('plint3', '3', [4])
    const result = await buildBoxData('box1')
    expect(result?.pairCount).toBe(4)
  })
})

describe('buildBoxData: сортировка пар по pair_number', () => {
  it('пары идут по возрастанию номера, а не в порядке вставки', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [3, 1, 2])
    const result = await buildBoxData('box1')
    expect(result?.rows.map((r) => r.pairNumber)).toEqual([1, 2, 3])
  })

  it('сортирует численно, а не лексикографически (2 перед 10)', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [10, 2, 1])
    const result = await buildBoxData('box1')
    expect(result?.rows.map((r) => r.pairNumber)).toEqual([1, 2, 10])
  })

  it('пары из разных плинтов объединяются в один отсортированный список', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [5, 1])
    seedPlintWithPairs('plint2', '2', [3, 2])
    const result = await buildBoxData('box1')
    expect(result?.rows.map((r) => r.pairNumber)).toEqual([1, 2, 3, 5])
  })
})

describe('buildBoxData: границы 99 / 100 / 101 пара', () => {
  /** Готовит бокс с n парами на одном плинте. */
  function seedPairs(count: number) {
    seedHierarchy()
    const numbers = Array.from({ length: count }, (_, i) => i + 1)
    seedPlintWithPairs('plint1', '1', numbers)
  }

  it('99 пар — все попадают в rows', async () => {
    seedPairs(99)
    const result = await buildBoxData('box1')
    expect(result?.rows).toHaveLength(99)
    expect(result?.rows[0].pairNumber).toBe(1)
    expect(result?.rows[98].pairNumber).toBe(99)
  })

  it('100 пар — ровно 100 строк', async () => {
    seedPairs(100)
    const result = await buildBoxData('box1')
    expect(result?.rows).toHaveLength(100)
    expect(result?.rows[99].pairNumber).toBe(100)
  })

  it('101 пара — 101 строка, ни одна не теряется', async () => {
    seedPairs(101)
    const result = await buildBoxData('box1')
    expect(result?.rows).toHaveLength(101)
    expect(result?.rows[100].pairNumber).toBe(101)
  })

  it('два плинта по 100 пар — 200 строк и pairCount = 200', async () => {
    seedHierarchy()
    const nums = Array.from({ length: 100 }, (_, i) => i + 1)
    seedPlintWithPairs('plint1', '1', nums)
    seedPlintWithPairs('plint2', '2', nums.map((n) => n + 100))
    const result = await buildBoxData('box1')
    expect(result?.rows).toHaveLength(200)
    expect(result?.pairCount).toBe(200)
    expect(result?.rows[0].pairNumber).toBe(1)
    expect(result?.rows[199].pairNumber).toBe(200)
  })
})

describe('buildBoxData: boxLabel и связанные объекты', () => {
  it('boxLabel берётся из box.number, если номер полный', async () => {
    seedHierarchy('1.0')
    const result = await buildBoxData('box1')
    expect(result?.boxLabel).toBe('1.0')
  })

  it('boxLabel собирается из номера стойки и бокса для старых записей', async () => {
    seedHierarchy('3')
    const result = await buildBoxData('box1')
    expect(result?.boxLabel).toBe('1.3')
  })

  it('возвращает box, rack, cabinet и object целиком', async () => {
    seedHierarchy()
    const result = await buildBoxData('box1')
    expect(result?.box).toMatchObject({ id: 'box1' })
    expect(result?.rack).toMatchObject({ id: 'rack1' })
    expect(result?.cabinet).toMatchObject({ id: 'cab1', name: 'Шкаф 1' })
    expect(result?.object).toMatchObject({ id: 'obj1', name: 'Объект А' })
  })

  it('без стойки rack/cabinet/object равны undefined, boxLabel = "?"', async () => {
    store.boxes.push({ id: 'box1', rack: 'no-rack', number: '1.0' })
    const result = await buildBoxData('box1')
    expect(result?.rack).toBeUndefined()
    expect(result?.cabinet).toBeNull()
    expect(result?.object).toBeNull()
    expect(result?.boxLabel).toBe('1.0')
  })
})

describe('buildBoxData: кроссовые данные (имена линий)', () => {
  it('имя линии подставляется из справочника lines', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.lines.push({ id: 'line1', name: 'Линия А' })
    store.cross_connections.push({ id: 'cc1', from_pair: 'plint1-p1', wire: 'A', line_name: 'line1' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].nameA).toBe('Линия А')
    expect(result?.rows[0].name).toBe('Линия А')
  })

  it('если линии нет в справочнике — подставляется её id', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.cross_connections.push({
      id: 'cc1',
      from_pair: 'plint1-p1',
      wire: 'A',
      line_name: 'unknown-line',
    })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].nameA).toBe('unknown-line')
  })

  it('имя неисправности подставляется из справочника fault_types', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.fault_types.push({ id: 'ft1', name: 'Обрыв' })
    store.cross_connections.push({ id: 'cc1', from_pair: 'plint1-p1', wire: 'B', fault: 'ft1' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].nameB).toBe('Обрыв')
  })

  it('пара без кроссов даёт пустые имена и адреса', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    const result = await buildBoxData('box1')
    expect(result?.rows[0].name).toBe('')
    expect(result?.rows[0].address).toBe('')
    expect(result?.rows[0].nameA).toBe('')
    expect(result?.rows[0].nameB).toBe('')
  })
})

describe('buildBoxData: склейка сторон А и Б', () => {
  it('разные имена склеиваются через перенос строки с префиксами А/Б', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.lines.push({ id: 'l1', name: 'Линия 1' })
    store.lines.push({ id: 'l2', name: 'Линия 2' })
    store.cross_connections.push({ id: 'cc1', from_pair: 'plint1-p1', wire: 'A', line_name: 'l1' })
    store.cross_connections.push({ id: 'cc2', from_pair: 'plint1-p1', wire: 'B', line_name: 'l2' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].name).toBe('А - Линия 1\nБ - Линия 2')
  })

  it('одинаковые имена не дублируются', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.lines.push({ id: 'l1', name: 'Одна линия' })
    store.cross_connections.push({ id: 'cc1', from_pair: 'plint1-p1', wire: 'A', line_name: 'l1' })
    store.cross_connections.push({ id: 'cc2', from_pair: 'plint1-p1', wire: 'B', line_name: 'l1' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].name).toBe('Одна линия')
  })

  it('только сторона Б — префикс "Б - "', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.lines.push({ id: 'l2', name: 'Линия Б' })
    store.cross_connections.push({ id: 'cc2', from_pair: 'plint1-p1', wire: 'B', line_name: 'l2' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].name).toBe('Б - Линия Б')
  })

  it('адреса разных сторон склеиваются с суффиксами А и Б', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.local_equipment.push({ id: 'eq1', name: 'Оборудование 1' })
    store.cables.push({ id: 'c1', name: 'Кабель 1' })
    store.cross_connections.push({
      id: 'cc1',
      from_pair: 'plint1-p1',
      wire: 'A',
      to_equipment: 'eq1',
    })
    store.cross_connections.push({ id: 'cc2', from_pair: 'plint1-p1', wire: 'B', to_cable: 'c1' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].addressA).toBe('Оборудование 1')
    expect(result?.rows[0].addressB).toBe('Кабель 1')
    expect(result?.rows[0].address).toBe('Оборудование 1 А\nКабель 1 Б')
  })

  it('адрес на другую пару строится как "<бокс>-<номер>"', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    seedPlintWithPairs('plint2', '2', [7])
    store.cross_connections.push({
      id: 'cc1',
      from_pair: 'plint1-p1',
      wire: 'A',
      to_pair: 'plint2-p7',
    })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].addressA).toBe('1.0-07')
  })

  it('адрес на несуществующую пару — "?" и последние 4 символа id', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.cross_connections.push({
      id: 'cc1',
      from_pair: 'plint1-p1',
      wire: 'A',
      to_pair: 'abcdefgh',
    })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].addressA).toBe('?efgh')
  })

  it('только сторона Б в адресе — суффикс " Б"', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.local_equipment.push({ id: 'eq1', name: 'Оборудование 1' })
    store.cross_connections.push({
      id: 'cc2',
      from_pair: 'plint1-p1',
      wire: 'B',
      to_equipment: 'eq1',
    })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].address).toBe('Оборудование 1 Б')
  })
})

describe('buildBoxData: некорректные данные', () => {
  it('пара без pair_number считается нулевой', async () => {
    seedHierarchy()
    store.plints.push({ id: 'plint1', box: 'box1', number: '1' })
    store.pairs.push({ id: 'p1', plint: 'plint1' })
    const result = await buildBoxData('box1')
    expect(result?.rows).toHaveLength(1)
    expect(result?.rows[0].pairNumber).toBe(0)
  })

  it('кросс с неизвестным wire игнорируется', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.lines.push({ id: 'l1', name: 'Линия 1' })
    store.cross_connections.push({ id: 'cc1', from_pair: 'plint1-p1', wire: 'C', line_name: 'l1' })
    const result = await buildBoxData('box1')
    expect(result?.rows[0].nameA).toBe('')
    expect(result?.rows[0].nameB).toBe('')
  })

  it('плинты другого бокса не попадают в расчёт', async () => {
    seedHierarchy()
    seedPlintWithPairs('plint1', '1', [1])
    store.plints.push({ id: 'plint-other', box: 'other-box', number: '2' })
    store.pairs.push({ id: 'other-p1', plint: 'plint-other', pair_number: 5 })
    const result = await buildBoxData('box1')
    expect(result?.pairCount).toBe(1)
    expect(result?.rows.map((r) => r.pairNumber)).toEqual([1])
  })
})
