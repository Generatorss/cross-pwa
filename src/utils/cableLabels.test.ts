import { describe, it, expect, vi } from 'vitest'

// В cableLabels.ts нет чистых экспортов: обе функции ходят в Dexie.
// Чтобы тест не открывал реальную IndexedDB, подменяем границу с базой моками
// и проверяем наблюдаемое поведение (формат подписей), а не реализацию.

const pairsGet = vi.fn()
const plintsGet = vi.fn()
const boxesGet = vi.fn()
const racksGet = vi.fn()
const resolvePairContext = vi.fn()

vi.mock('@/db', () => ({
  db: {
    pairs: { get: (id: string) => pairsGet(id) },
    plints: { get: (id: string) => plintsGet(id) },
    boxes: { get: (id: string) => boxesGet(id) },
    racks: { get: (id: string) => racksGet(id) },
  },
}))

vi.mock('@/utils/resolve', () => ({
  resolvePairContext: (id: string) => resolvePairContext(id),
}))

import { resolvePairLabel, resolvePairLocation } from './cableLabels'

const seed = (pair: unknown, plint: unknown, box: unknown, rack: unknown) => {
  pairsGet.mockReset().mockResolvedValue(pair)
  plintsGet.mockReset().mockResolvedValue(plint)
  boxesGet.mockReset().mockResolvedValue(box)
  racksGet.mockReset().mockResolvedValue(rack)
}

const box01 = { id: 'b1', rack: 'r1', number: '0.0' }
const rack1 = { id: 'r1', number: 1 }
const plint1 = { id: 'pl1', box: 'b1' }

describe('resolvePairLabel: метка пары', () => {
  it('пустой id — пустая строка', async () => {
    expect(await resolvePairLabel('')).toBe('')
  })

  it('ненайденная пара — "?" плюс последние 4 символа id', async () => {
    pairsGet.mockReset().mockResolvedValue(undefined)
    expect(await resolvePairLabel('abcdef1234')).toBe('?1234')
  })

  it('одиночная пара: подпись бокса и номер с паддингом', async () => {
    seed({ id: 'p1', plint: 'pl1', pair_number: 4 }, plint1, box01, rack1)
    expect(await resolvePairLabel('p1')).toBe('0.0-04')
  })

  it('двузначный номер пары не теряется', async () => {
    seed({ id: 'p2', plint: 'pl1', pair_number: 12 }, plint1, box01, rack1)
    expect(await resolvePairLabel('p2')).toBe('0.0-12')
  })

  it('без бокса и стойки подпись бокса — "?"', async () => {
    seed({ id: 'p3', plint: 'pl-x', pair_number: 1 }, undefined, undefined, undefined)
    expect(await resolvePairLabel('p3')).toBe('?-01')
  })

  it('отсутствующий pair_number трактуется как 0', async () => {
    seed({ id: 'p4', plint: 'pl1' }, plint1, box01, rack1)
    expect(await resolvePairLabel('p4')).toBe('0.0-00')
  })
})

describe('resolvePairLocation: расположение пары', () => {
  it('пустой id — пустая строка', async () => {
    expect(await resolvePairLocation('')).toBe('')
  })

  it('нет контекста — пустая строка', async () => {
    resolvePairContext.mockReset().mockResolvedValue(null)
    expect(await resolvePairLocation('p1')).toBe('')
  })

  it('объект и шкаф объединяются через " / "', async () => {
    resolvePairContext
      .mockReset()
      .mockResolvedValue({ object: { name: 'Объект А' }, cabinet: { name: 'Шкаф 3' } })
    expect(await resolvePairLocation('p1')).toBe('Объект А / Шкаф 3')
  })

  it('без шкафа выводится только объект', async () => {
    resolvePairContext
      .mockReset()
      .mockResolvedValue({ object: { name: 'Объект А' }, cabinet: undefined })
    expect(await resolvePairLocation('p1')).toBe('Объект А')
  })

  it('без объекта и шкафа — пустая строка', async () => {
    resolvePairContext.mockReset().mockResolvedValue({ object: {}, cabinet: { name: '' } })
    expect(await resolvePairLocation('p1')).toBe('')
  })
})
