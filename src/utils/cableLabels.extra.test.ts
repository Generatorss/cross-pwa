import { describe, it, expect, vi, beforeEach } from 'vitest'

// cableLabels.ts импортирует '@/db' и '@/utils/resolve', поэтому моки обязательны.
// Обе функции ходят в Dexie и resolve; подменяем границу с базой, чтобы проверить
// граничные случаи формата подписи и обработку неполных данных.
const mocks = vi.hoisted(() => ({
  pairsGet: vi.fn(),
  plintsGet: vi.fn(),
  boxesGet: vi.fn(),
  racksGet: vi.fn(),
  resolvePairContext: vi.fn(),
}))

vi.mock('@/db', () => ({
  db: {
    pairs: { get: (id: string) => mocks.pairsGet(id) },
    plints: { get: (id: string) => mocks.plintsGet(id) },
    boxes: { get: (id: string) => mocks.boxesGet(id) },
    racks: { get: (id: string) => mocks.racksGet(id) },
  },
}))

vi.mock('@/utils/resolve', () => ({
  resolvePairContext: (id: string) => mocks.resolvePairContext(id),
}))

import { resolvePairLabel, resolvePairLocation } from './cableLabels'

beforeEach(() => {
  vi.clearAllMocks()
})

function seedLabel(pair: unknown, plint: unknown, box: unknown, rack: unknown) {
  mocks.pairsGet.mockReset().mockResolvedValue(pair)
  mocks.plintsGet.mockReset().mockResolvedValue(plint)
  mocks.boxesGet.mockReset().mockResolvedValue(box)
  mocks.racksGet.mockReset().mockResolvedValue(rack)
}

const plint1 = { id: 'pl1', box: 'b1' }
const boxFull = { id: 'b1', rack: 'r1', number: '0.0' }
const rack1 = { id: 'r1', number: 1 }

describe('resolvePairLabel: границы id и неполная иерархия', () => {
  it('id короче 4 символов в метке несуществующей пары не обрезается', async () => {
    seedLabel(undefined, undefined, undefined, undefined)
    expect(await resolvePairLabel('ab')).toBe('?ab')
  })

  it('id ровно из 4 символов целиком попадает в метку', async () => {
    seedLabel(undefined, undefined, undefined, undefined)
    expect(await resolvePairLabel('abcd')).toBe('?abcd')
  })

  it('undefined вместо id — пустая строка, обращений к базе нет', async () => {
    const result = await resolvePairLabel(undefined as unknown as string)
    expect(result).toBe('')
    expect(mocks.pairsGet).not.toHaveBeenCalled()
  })

  it('plint есть, но box не найден — подпись бокса "?"', async () => {
    seedLabel({ id: 'p1', plint: 'pl1', pair_number: 4 }, plint1, undefined, undefined)
    expect(await resolvePairLabel('p1')).toBe('?-04')
  })

  it('box есть, rack не найден — печатается только номер бокса', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: 4 },
      plint1,
      { id: 'b1', number: '7' },
      undefined
    )
    expect(await resolvePairLabel('p1')).toBe('7-04')
  })

  it('старый короткий номер бокса собирается с номером стойки', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: 4 },
      plint1,
      { id: 'b1', rack: 'r1', number: '0' },
      rack1
    )
    expect(await resolvePairLabel('p1')).toBe('1.0-04')
  })

  it('box без number использует name как fallback', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: 4 },
      plint1,
      { id: 'b1', rack: 'r1', name: '5.2' },
      rack1
    )
    expect(await resolvePairLabel('p1')).toBe('5.2-04')
  })

  it('номер пары 100 не обрезается до двух цифр', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: 100 },
      plint1,
      boxFull,
      rack1
    )
    expect(await resolvePairLabel('p1')).toBe('0.0-100')
  })

  it('pair_number строкой "7" приводится к числу и дополняется нулём', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: '7' },
      plint1,
      boxFull,
      rack1
    )
    expect(await resolvePairLabel('p1')).toBe('0.0-07')
  })

  it('нечисловой pair_number даёт NaN в подписи (текущее поведение)', async () => {
    seedLabel(
      { id: 'p1', plint: 'pl1', pair_number: 'abc' },
      plint1,
      boxFull,
      rack1
    )
    expect(await resolvePairLabel('p1')).toBe('0.0-NaN')
  })
})

describe('resolvePairLocation: неполные данные и ошибки', () => {
  it('без объекта выводится только шкаф', async () => {
    mocks.resolvePairContext.mockReset().mockResolvedValue({ cabinet: { name: 'Шкаф 3' } })
    expect(await resolvePairLocation('p1')).toBe('Шкаф 3')
    expect(mocks.resolvePairContext).toHaveBeenCalledWith('p1')
  })

  it('объект без имени не добавляет пустой сегмент', async () => {
    mocks.resolvePairContext
      .mockReset()
      .mockResolvedValue({ object: {}, cabinet: { name: 'Шкаф 3' } })
    expect(await resolvePairLocation('p1')).toBe('Шкаф 3')
  })

  it('ошибка resolvePairContext проглатывается — пустая строка', async () => {
    mocks.resolvePairContext.mockReset().mockRejectedValue(new Error('сеть недоступна'))
    expect(await resolvePairLocation('p1')).toBe('')
  })

  it('пустой контекст без object и cabinet — пустая строка', async () => {
    mocks.resolvePairContext.mockReset().mockResolvedValue({})
    expect(await resolvePairLocation('p1')).toBe('')
  })

  it('пустой id не вызывает resolvePairContext', async () => {
    expect(await resolvePairLocation('')).toBe('')
    expect(mocks.resolvePairContext).not.toHaveBeenCalled()
  })
})
