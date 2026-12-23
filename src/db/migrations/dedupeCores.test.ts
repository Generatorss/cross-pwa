import { describe, it, expect } from 'vitest'
import { dedupeCores, type CoreLike } from './dedupeCores'

const core = (id: string, overrides: Partial<CoreLike> = {}): CoreLike => ({
  id,
  cable: 'K1',
  core_number: 1,
  ...overrides,
})

describe('dedupeCores', () => {
  it('пустой вход', () => {
    expect(dedupeCores([])).toEqual({ keep: [], duplicates: [] })
  })

  it('без дубликатов ничего не удаляет', () => {
    const input = [core('a', { core_number: 1 }), core('b', { core_number: 2 })]
    const { keep, duplicates } = dedupeCores(input)
    expect(keep).toHaveLength(2)
    expect(duplicates).toEqual([])
  })

  it('находит дубликат по (cable, core_number)', () => {
    const { keep, duplicates } = dedupeCores([core('a'), core('b')])
    expect(keep).toHaveLength(1)
    expect(duplicates).toHaveLength(1)
  })

  it('оставляет жилу с заполненными парами', () => {
    const empty = core('a')
    const connected = core('b', { from_pair: 'P1', to_pair: 'P2' })
    const { keep, duplicates } = dedupeCores([empty, connected])
    expect(keep[0].id).toBe('b')
    expect(duplicates[0].id).toBe('a')
  })

  it('при равных парах оставляет более свежую', () => {
    const older = core('a', { updated: '2026-01-01T00:00:00.000Z' })
    const newer = core('b', { updated: '2026-06-01T00:00:00.000Z' })
    expect(dedupeCores([older, newer]).keep[0].id).toBe('b')
    expect(dedupeCores([newer, older]).keep[0].id).toBe('b')
  })

  it('при полном равенстве оставляет меньший id', () => {
    expect(dedupeCores([core('b'), core('a')]).keep[0].id).toBe('a')
    expect(dedupeCores([core('a'), core('b')]).keep[0].id).toBe('a')
  })

  it('разные кабели не конфликтуют', () => {
    const { duplicates } = dedupeCores([core('a', { cable: 'K1' }), core('b', { cable: 'K2' })])
    expect(duplicates).toEqual([])
  })

  it('строковый и числовой номер — разные ключи индекса', () => {
    const { duplicates } = dedupeCores([
      core('a', { core_number: 3 }),
      core('b', { core_number: '3' }),
    ])
    expect(duplicates).toEqual([])
  })

  it('записи без cable не дедуплицируются', () => {
    const { keep, duplicates } = dedupeCores([
      core('a', { cable: undefined }),
      core('b', { cable: undefined }),
    ])
    expect(keep).toHaveLength(2)
    expect(duplicates).toEqual([])
  })

  it('записи без core_number не дедуплицируются', () => {
    const { keep, duplicates } = dedupeCores([
      core('a', { core_number: undefined }),
      core('b', { core_number: undefined }),
    ])
    expect(keep).toHaveLength(2)
    expect(duplicates).toEqual([])
  })

  it('NaN не индексируется и не дедуплицируется', () => {
    const { keep, duplicates } = dedupeCores([
      core('a', { core_number: NaN }),
      core('b', { core_number: NaN }),
    ])
    expect(keep).toHaveLength(2)
    expect(duplicates).toEqual([])
  })

  it('три дубликата — один победитель, два в бэкап', () => {
    const { keep, duplicates } = dedupeCores([core('a'), core('b'), core('c')])
    expect(keep).toHaveLength(1)
    expect(duplicates).toHaveLength(2)
  })
})