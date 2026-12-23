import { describe, it, expect } from 'vitest'
import { firstFilled, boxShortLabel } from './labels'

// Обе функции чистые: не обращаются к Dexie / PocketBase.

describe('firstFilled: первое заполненное значение', () => {
  it('возвращает первое непустое значение', () => {
    expect(firstFilled('', '  ', 'a', 'b')).toBe('a')
  })

  it('число 0 считается заполненным значением', () => {
    expect(firstFilled(null, undefined, 0, 'x')).toBe(0)
  })

  it('пропускает null, undefined и строки из пробелов', () => {
    expect(firstFilled(null, undefined, '   ', '\t')).toBeNull()
  })

  it('без аргументов возвращает null', () => {
    expect(firstFilled()).toBeNull()
  })

  it('возвращает исходный тип, а не строку', () => {
    expect(firstFilled('', 42)).toBe(42)
  })
})

describe('boxShortLabel: полный номер бокса', () => {
  it('номер с точкой возвращается как есть, стойка игнорируется', () => {
    expect(boxShortLabel({ number: 5 }, { number: '1.0' })).toBe('1.0')
  })

  it('берёт box.number раньше box.name', () => {
    expect(boxShortLabel(null, { number: '2.3', name: 'Имя' })).toBe('2.3')
  })

  it('отсутствие номера — fallback на name', () => {
    expect(boxShortLabel(null, { name: '7.1' })).toBe('7.1')
  })
})

describe('boxShortLabel: отсутствующие значения', () => {
  it('box = undefined — "?"', () => {
    expect(boxShortLabel({ number: 1 }, undefined)).toBe('?')
  })

  it('box = null — "?"', () => {
    expect(boxShortLabel(null, null)).toBe('?')
  })

  it('box без номера и имени — "?"', () => {
    expect(boxShortLabel({ number: 1 }, {})).toBe('?')
  })

  it('пустые строки в номере и имени — "?"', () => {
    expect(boxShortLabel({ number: 1 }, { number: '', name: '   ' })).toBe('?')
  })
})

describe('boxShortLabel: сборка из стойки и бокса', () => {
  it('простой номер бокса дополняется номером стойки', () => {
    expect(boxShortLabel({ number: 1 }, { number: '0' })).toBe('1.0')
  })

  it('без стойки возвращается только номер бокса', () => {
    expect(boxShortLabel(null, { number: '3' })).toBe('3')
  })

  it('берёт число из названия стойки', () => {
    expect(boxShortLabel({ name: 'Стойка 4' }, { number: '2' })).toBe('4.2')
  })

  it('стойка: number раньше position, position раньше name', () => {
    expect(boxShortLabel({ number: 'R2', position: 3, name: 'Стойка 4' }, { number: '1' })).toBe(
      '2.1'
    )
  })

  it('стойка без цифр — номер бокса без префикса', () => {
    expect(boxShortLabel({ name: 'Левая' }, { number: '8' })).toBe('8')
  })

  it('числовая сортировка: двузначные номера не обрезаются', () => {
    const labels = [{ number: '10' }, { number: '2' }, { number: '1' }].map((box) =>
      boxShortLabel({ number: 1 }, box)
    )
    expect(labels.sort((a, b) => Number(a.split('.')[1]) - Number(b.split('.')[1]))).toEqual([
      '1.1',
      '1.2',
      '1.10',
    ])
  })
})
