import { describe, it, expect } from 'vitest'
import { generatePbId } from './id'

// Алфавит и длина взяты ИЗ ИСХОДНИКА src/utils/id.ts:
// chars = 'abcdefghijklmnopqrstuvwxyz0123456789', 15 символов.
const ALLOWED = /^[a-z0-9]{15}$/

describe('generatePbId: формат результата', () => {
  it('возвращает строку', () => {
    expect(typeof generatePbId()).toBe('string')
  })

  it('возвращает строку длиной ровно 15 символов', () => {
    expect(generatePbId()).toHaveLength(15)
  })

  it('состоит только из строчных латинских букв и цифр', () => {
    expect(generatePbId()).toMatch(ALLOWED)
  })

  it('не пустая и не содержит пробельных символов', () => {
    for (let i = 0; i < 50; i++) {
      const id = generatePbId()
      expect(id.length).toBeGreaterThan(0)
      expect(/\s/.test(id)).toBe(false)
      expect(id.trim()).toBe(id)
    }
  })

  it('не содержит других символов алфавита (заглавные буквы, подчёркивания)', () => {
    const id = generatePbId()
    expect(id).not.toMatch(/[A-Z_-]/)
  })
})

describe('generatePbId: уникальность', () => {
  it('1000 подряд идущих вызовов не дают коллизий', () => {
    const ids = new Set<string>()
    for (let i = 0; i < 1000; i++) ids.add(generatePbId())
    expect(ids.size).toBe(1000)
  })

  it('все 1000 значений соответствуют алфавиту', () => {
    for (let i = 0; i < 1000; i++) expect(generatePbId()).toMatch(ALLOWED)
  })

  it('два последовательных вызова различаются', () => {
    expect(generatePbId()).not.toBe(generatePbId())
  })
})
