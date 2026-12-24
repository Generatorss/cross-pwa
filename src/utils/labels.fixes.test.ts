import { describe, it, expect } from 'vitest'
import { firstFilled, boxShortLabel } from './labels'

// Регрессионные тесты исправлений Track 2:
//  - firstFilled возвращает обрезанную строку, нестроковые значения не меняет;
//  - boxShortLabel сохраняет короткий номер бокса целиком (буквы не теряются).

describe('firstFilled: исправление — возвращается trimmed-строка', () => {
  it('обрезает пробелы по краям строки', () => {
    expect(firstFilled('  a  ')).toBe('a')
  })

  it('обрезает табы и переводы строк', () => {
    expect(firstFilled('\t b \n')).toBe('b')
  })

  it('возвращает обрезанное первое заполненное значение из списка', () => {
    expect(firstFilled('', '  c  ', 'd')).toBe('c')
  })

  it('обрезает неразрывные пробелы', () => {
    expect(firstFilled('\u00a0 значение \u00a0')).toBe('значение')
  })

  it('обрезает числовую строку, сохраняя её строкой', () => {
    expect(firstFilled('', ' 42 ')).toBe('42')
    expect(firstFilled('', ' 0 ')).toBe('0')
  })

  it('строки из одних пробелов по-прежнему пропускаются', () => {
    expect(firstFilled('   ', '  ')).toBeNull()
  })

  it('внутренние пробелы не удаляются', () => {
    expect(firstFilled('  a  b  ')).toBe('a  b')
  })

  it('нестроковые значения возвращаются как есть', () => {
    const obj = { a: 1 }
    expect(firstFilled('', 42)).toBe(42)
    expect(firstFilled('', 0)).toBe(0)
    expect(firstFilled('', false)).toBe(false)
    expect(firstFilled('', obj)).toBe(obj)
  })
})

describe('boxShortLabel: исправление — буквы в коротком номере бокса', () => {
  it("'A3' и стойка 1 → '1.A3'", () => {
    expect(boxShortLabel({ number: 1 }, { number: 'A3' })).toBe('1.A3')
  })

  it("'B12' и строковая стойка 2 → '2.B12'", () => {
    expect(boxShortLabel({ number: '2' }, { number: 'B12' })).toBe('2.B12')
  })

  it('без стойки короткий буквенно-цифровой номер возвращается целиком', () => {
    expect(boxShortLabel(null, { number: 'A3' })).toBe('A3')
  })

  it('префикс берётся из position стойки, номер бокса сохраняется целиком', () => {
    expect(boxShortLabel({ position: 3 }, { number: 'A3' })).toBe('3.A3')
  })

  it('префикс берётся из названия стойки, буквы и дефис сохраняются', () => {
    expect(boxShortLabel({ name: 'Стойка 4' }, { number: 'C-7' })).toBe('4.C-7')
  })

  it('окружающие пробелы короткого номера обрезаются', () => {
    expect(boxShortLabel({ number: 1 }, { number: '  A3  ' })).toBe('1.A3')
  })

  it('fallback на имя бокса тоже сохраняет буквы', () => {
    expect(boxShortLabel({ number: 1 }, { name: '  A3  ' })).toBe('1.A3')
  })

  it('числовой короткий номер работает как раньше', () => {
    expect(boxShortLabel({ number: 1 }, { number: '10' })).toBe('1.10')
    expect(boxShortLabel({ number: 1 }, { number: '0' })).toBe('1.0')
  })

  it('полный номер с точкой по-прежнему возвращается без изменений', () => {
    expect(boxShortLabel({ number: 1 }, { number: 'A3.2' })).toBe('A3.2')
  })
})
