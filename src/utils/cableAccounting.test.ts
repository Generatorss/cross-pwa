import { describe, it, expect } from 'vitest'
import {
  MAX_CORES_PER_PAIR,
  countPairLoads,
  groupCoreRows,
  buildCableStatsByCable,
  emptyCableStats,
} from './cableAccounting'

const makeCore = (
  id: string,
  fromPair: string,
  toPair: string,
  coreNumber = 1,
  cable = 'cable-1'
) => ({
  id,
  from_pair: fromPair,
  to_pair: toPair,
  core_number: coreNumber,
  cable,
})

describe('cableAccounting: подсчёт загрузки пар', () => {
  const pairId = 'pair-123'
  const otherPairId = 'other-pair'

  it('не считает пару, если жилы её не касаются', () => {
    const loads = countPairLoads([
      makeCore('core-1', otherPairId, ''),
      makeCore('core-2', '', otherPairId),
    ])
    expect(loads.get(pairId)).toBeUndefined()
    expect(loads.get(otherPairId)).toBe(2)
  })

  it('считает 1 для пары с одной жилой', () => {
    const loads = countPairLoads([makeCore('core-1', pairId, '')])
    expect(loads.get(pairId)).toBe(1)
  })

  it('считает 2 для пары с двумя жилами', () => {
    const loads = countPairLoads([
      makeCore('core-1', pairId, ''),
      makeCore('core-2', '', pairId),
    ])
    expect(loads.get(pairId)).toBe(2)
  })

  it('исключает жилу по excludeCoreId', () => {
    const loads = countPairLoads(
      [makeCore('core-1', pairId, ''), makeCore('core-2', pairId, '')],
      'core-2'
    )
    expect(loads.get(pairId)).toBe(1)
  })

  it('MAX_CORES_PER_PAIR равен 2', () => {
    expect(MAX_CORES_PER_PAIR).toBe(2)
  })
})

describe('cableAccounting: группировка жил в строки', () => {
  it('возвращает пустой список для пустого входа', () => {
    expect(groupCoreRows([])).toEqual([])
  })

  it('объединяет две жилы одной пары в одну строку с буквами А и Б', () => {
    const rows = groupCoreRows([
      makeCore('c1', 'P1', 'P2', 1),
      makeCore('c2', 'P1', 'P2', 2),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0].key).toBe('pair|P1|P2')
    expect(rows[0].coreIds).toEqual(['c1', 'c2'])
    expect(rows[0].coreNumbers).toEqual([1, 2])
    expect(rows[0].coreLetters).toEqual(['А', 'Б'])
    expect(rows[0].fromPair).toBe('P1')
    expect(rows[0].toPair).toBe('P2')
    expect(rows[0].broken).toBe(false)
  })

  it('третью жилу той же пары выносит в отдельную строку', () => {
    const rows = groupCoreRows([
      makeCore('c1', 'P1', 'P2', 1),
      makeCore('c2', 'P1', 'P2', 2),
      makeCore('c3', 'P1', 'P2', 3),
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0].coreIds).toEqual(['c1', 'c2'])
    expect(rows[1].key).toBe('core|c3')
    expect(rows[1].coreIds).toEqual(['c3'])
    expect(rows[1].coreLetters).toEqual(['А'])
  })

  it('помечает разбитой жилу с одним свободным концом', () => {
    const rows = groupCoreRows([makeCore('c1', 'P1', '', 1)])
    expect(rows).toHaveLength(1)
    expect(rows[0].key).toBe('core|c1')
    expect(rows[0].broken).toBe(true)
    expect(rows[0].fromPair).toBe('P1')
    expect(rows[0].toPair).toBe('')
  })

  it('помечает разбитой жилу без обоих концов', () => {
    const rows = groupCoreRows([makeCore('c1', '', '', 1)])
    expect(rows[0].key).toBe('core|c1')
    expect(rows[0].broken).toBe(true)
  })

  it('не считает парой жилу, у которой «От» и «К» совпадают', () => {
    const rows = groupCoreRows([makeCore('c1', 'P1', 'P1', 1)])
    expect(rows[0].key).toBe('core|c1')
    expect(rows[0].broken).toBe(true)
  })

  it('различает направления P1→P2 и P2→P1', () => {
    const rows = groupCoreRows([
      makeCore('c1', 'P1', 'P2', 1),
      makeCore('c2', 'P2', 'P1', 2),
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0].key).toBe('pair|P1|P2')
    expect(rows[1].key).toBe('pair|P2|P1')
  })

  it('сортирует строки по номеру жилы, а не по порядку входа', () => {
    const rows = groupCoreRows([
      makeCore('c9', 'P3', 'P4', 9),
      makeCore('c1', 'P1', 'P2', 1),
    ])
    expect(rows.map((r) => r.key)).toEqual(['pair|P1|P2', 'pair|P3|P4'])
  })

  it('при равных номерах сортирует по id', () => {
    const rows = groupCoreRows([
      makeCore('b', 'P3', 'P4', 1),
      makeCore('a', 'P1', 'P2', 1),
    ])
    expect(rows.map((r) => r.key)).toEqual(['pair|P1|P2', 'pair|P3|P4'])
  })

  it('приводит строковые номера жил к числам', () => {
    const rows = groupCoreRows([
      { id: 'c1', from_pair: 'P1', to_pair: 'P2', core_number: '3' },
      { id: 'c2', from_pair: 'P1', to_pair: 'P2', core_number: '4' },
    ])
    expect(rows[0].coreNumbers).toEqual([3, 4])
  })

  it('заменяет отсутствующие пары пустыми строками', () => {
    const rows = groupCoreRows([{ id: 'c1', core_number: 1 }])
    expect(rows[0].fromPair).toBe('')
    expect(rows[0].toPair).toBe('')
    expect(rows[0].broken).toBe(true)
  })

  it('не мутирует входной массив', () => {
    const input = [makeCore('c2', 'P1', 'P2', 2), makeCore('c1', 'P1', 'P2', 1)]
    const before = input.map((c) => c.id)
    groupCoreRows(input)
    expect(input.map((c) => c.id)).toEqual(before)
  })
})

describe('cableAccounting: статистика по кабелям', () => {
  it('возвращает пустой объект для пустого входа', () => {
    expect(buildCableStatsByCable([])).toEqual({})
  })

  it('игнорирует жилы без кабеля', () => {
    expect(
      buildCableStatsByCable([{ id: 'c1', from_pair: 'P1', to_pair: 'P2', core_number: 1 }])
    ).toEqual({})
  })

  it('считает total, connected и free по кабелю', () => {
    const stats = buildCableStatsByCable([
      makeCore('c1', 'P1', 'P2', 1, 'K1'),
      makeCore('c2', 'P1', '', 2, 'K1'),
      makeCore('c3', '', '', 3, 'K1'),
    ])
    expect(stats.K1).toEqual({
      total: 3,
      connected: 2,
      free: 1,
      pairsFrom: 1,
      pairsTo: 1,
    })
  })

  it('считает кабели независимо', () => {
    const stats = buildCableStatsByCable([
      makeCore('c1', 'P1', 'P2', 1, 'K1'),
      makeCore('c2', 'P3', 'P4', 1, 'K2'),
    ])
    expect(Object.keys(stats).sort()).toEqual(['K1', 'K2'])
    expect(stats.K1.total).toBe(1)
    expect(stats.K2.total).toBe(1)
  })

  it('считает пары уникальными', () => {
    const stats = buildCableStatsByCable([
      makeCore('c1', 'P1', 'P2', 1, 'K1'),
      makeCore('c2', 'P1', 'P2', 2, 'K1'),
      makeCore('c3', 'P1', 'P3', 3, 'K1'),
    ])
    expect(stats.K1.pairsFrom).toBe(1)
    expect(stats.K1.pairsTo).toBe(2)
    expect(stats.K1.connected).toBe(3)
  })
})

describe('cableAccounting: пустая статистика', () => {
  it('возвращает все нули', () => {
    expect(emptyCableStats()).toEqual({
      total: 0,
      connected: 0,
      free: 0,
      pairsFrom: 0,
      pairsTo: 0,
    })
  })

  it('возвращает новый объект при каждом вызове', () => {
    const stats = emptyCableStats()
    stats.total = 99
    expect(emptyCableStats().total).toBe(0)
  })
})