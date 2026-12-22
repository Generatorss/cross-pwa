import { describe, it, expect } from 'vitest'
import { countPairLoads, MAX_CORES_PER_PAIR } from './cableAccounting'

// Вспомогательная функция для создания "фейковой" жилы
const makeCore = (id: string, fromPair: string, toPair: string) => ({
  id,
  from_pair: fromPair,
  to_pair: toPair,
})

describe('cableAccounting: подсчёт загрузки пар', () => {
  const pairId = 'pair-123'
  const otherPairId = 'other-pair'

  it('должна возвращать пустую Map, если нет жил, подключенных к целевой паре', () => {
    const cores = [
      makeCore('core-1', otherPairId, ''),
      makeCore('core-2', '', otherPairId),
    ]
    const loads = countPairLoads(cores)
    expect(loads.get(pairId)).toBeUndefined()
    expect(loads.get(otherPairId)).toBe(2) // Обе жилы касаются other-pair
  })

  it('должна возвращать 1, если занята только одна жила целевой пары', () => {
    const cores = [
      makeCore('core-1', pairId, ''), // Жила подключена "От" этой пары
    ]
    const loads = countPairLoads(cores)
    expect(loads.get(pairId)).toBe(1)
  })

  it('должна возвращать 2, если заняты обе жилы (А и Б) целевой пары', () => {
    const cores = [
      makeCore('core-1', pairId, ''), 
      makeCore('core-2', '', pairId), // Жила подключена "К" этой пары
    ]
    const loads = countPairLoads(cores)
    expect(loads.get(pairId)).toBe(2)
  })

  it('должна исключать жилу из подсчёта, если передан excludeCoreId', () => {
    const cores = [
      makeCore('core-1', pairId, ''),
      makeCore('core-2', pairId, ''), // Эта жила должна быть исключена
    ]
    const loads = countPairLoads(cores, 'core-2')
    expect(loads.get(pairId)).toBe(1)
  })

  it('константа MAX_CORES_PER_PAIR должна быть равна 2', () => {
    expect(MAX_CORES_PER_PAIR).toBe(2)
  })
})