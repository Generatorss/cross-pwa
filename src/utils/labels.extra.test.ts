import { describe, it, expect } from 'vitest'
import { firstFilled, boxShortLabel } from './labels'

// Дополнительные граничные случаи к labels.test.ts (сам файл не изменяется).
// Обе функции чистые: не обращаются к Dexie / PocketBase.

describe('firstFilled: дополнительные граничные случаи', () => {
  it('единственный undefined — null', () => {
    expect(firstFilled(undefined)).toBeNull()
  })

  it('единственный null — null', () => {
    expect(firstFilled(null)).toBeNull()
  })

  it('пустая строка, undefined и пробелы — null', () => {
    expect(firstFilled('', undefined, '   ')).toBeNull()
  })

  it('false считается заполненным значением', () => {
    expect(firstFilled('', false, 'x')).toBe(false)
  })

  it('NaN считается заполненным значением', () => {
    expect(Number.isNaN(firstFilled('', NaN, 'x'))).toBe(true)
  })

  it('переводы строк и неразрывный пробел не считаются значением', () => {
    expect(firstFilled(' \n\t\r ', '\u00a0')).toBeNull()
  })

  it('окружающие пробелы возвращаются как есть — значение не обрезается', () => {
    expect(firstFilled('  a  ')).toBe('  a  ')
  })

  it('строка "0" — непустое значение', () => {
    expect(firstFilled('', '0')).toBe('0')
  })

  it('пустой массив пропускается — String([]) пуст', () => {
    expect(firstFilled([], 'x')).toBe('x')
  })

  it('объект возвращается по ссылке, а не как строка', () => {
    const obj = { a: 1 }
    expect(firstFilled(obj, 'x')).toBe(obj)
  })

  it('возвращает первое заполненное из смешанного списка', () => {
    expect(firstFilled(null, undefined, ' ', 0, 1)).toBe(0)
  })
})

describe('boxShortLabel: дополнительные граничные случаи (rack/box)', () => {
  it('числовой box.number = 0 не считается пустым', () => {
    expect(boxShortLabel(null, { number: 0 })).toBe('0')
  })

  it('полный номер бокса обрезается по краям', () => {
    expect(boxShortLabel(null, { number: '  1.2  ' })).toBe('1.2')
  })

  it('name с простым номером дополняется номером стойки', () => {
    expect(boxShortLabel({ number: 1 }, { name: '7' })).toBe('1.7')
  })

  it('rack = undefined — только номер бокса', () => {
    expect(boxShortLabel(undefined, { number: '3' })).toBe('3')
  })

  it('rack без number/position/name — только номер бокса', () => {
    expect(boxShortLabel({}, { number: '3' })).toBe('3')
  })

  it('rack.number = 0 даёт префикс "0"', () => {
    expect(boxShortLabel({ number: 0 }, { number: '3' })).toBe('0.3')
  })

  it('пустой rack.number — fallback на rack.position', () => {
    expect(boxShortLabel({ number: '', position: 5, name: 'Стойка 4' }, { number: '2' })).toBe('5.2')
  })

  it('берёт первое число из составного rack.number', () => {
    expect(boxShortLabel({ number: 'R12-A3' }, { number: '3' })).toBe('12.3')
  })

  it('из короткого номера бокса берётся только первая группа цифр', () => {
    expect(boxShortLabel({ number: 1 }, { number: 'A3' })).toBe('1.3')
  })

  it('номер бокса из одних пробелов — fallback на box.name', () => {
    expect(boxShortLabel({ number: 2 }, { number: '  ', name: '5' })).toBe('2.5')
  })

  it('box.number = [] считается пустым — fallback на box.name', () => {
    expect(boxShortLabel(null, { number: [], name: '4' })).toBe('4')
  })

  it('числовой ноль box.number и rack.name с цифрой', () => {
    expect(boxShortLabel({ name: 'Стойка 4' }, { number: 0 })).toBe('4.0')
  })
})
