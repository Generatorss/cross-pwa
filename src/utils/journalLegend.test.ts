import { describe, it, expect, vi } from 'vitest'

// journalLegend.ts импортирует '@/db', поэтому мок обязателен — иначе резолвинг падает.
// buildLegendLinks ходит в Dexie и не тестируется; мок возвращает пустые таблицы.
vi.mock('@/db', () => {
  const emptyTable = {
    where: () => ({ equals: () => [], anyOf: () => [] }),
    get: () => undefined,
    toArray: () => [],
  }
  return {
    db: {
      plints: emptyTable,
      pairs: emptyTable,
      cores: emptyTable,
      boxes: emptyTable,
      racks: emptyTable,
      cabinets: emptyTable,
      objects: emptyTable,
    },
  }
})

import { fmtRange, formatLegendLinks, type LegendLink } from './journalLegend'

function makeLink(overrides: Partial<LegendLink> = {}): LegendLink {
  return {
    sourceStart: 1,
    sourceEnd: 1,
    targetStart: 1,
    targetEnd: 1,
    objectId: 'obj1',
    objectName: 'Объект А',
    cabinetId: 'cab1',
    cabinetName: 'Шкаф 1',
    boxId: 'box1',
    boxLabel: '1.0',
    ...overrides,
  }
}

describe('fmtRange: форматирование диапазонов', () => {
  it('одиночное значение — один двузначный номер', () => {
    expect(fmtRange(5, 5)).toBe('05')
  })

  it('диапазон выводится через дефис', () => {
    expect(fmtRange(5, 8)).toBe('05-08')
  })

  it('дополняет нулём до двух символов', () => {
    expect(fmtRange(1, 9)).toBe('01-09')
  })

  it('ноль тоже дополняется ("00")', () => {
    expect(fmtRange(0, 0)).toBe('00')
  })

  it('числа из двух цифр не меняются', () => {
    expect(fmtRange(12, 15)).toBe('12-15')
  })

  it('числа больше 99 не обрезаются', () => {
    expect(fmtRange(100, 105)).toBe('100-105')
  })

  it('не выравнивает конец диапазона по ширине начала', () => {
    expect(fmtRange(9, 100)).toBe('09-100')
  })
})

describe('formatLegendLinks: пустой и одиночный вход', () => {
  it('пустой список — пустая строка', () => {
    expect(formatLegendLinks([])).toBe('')
  })

  it('одна связь форматируется по шаблону журнала', () => {
    const links = [makeLink({ sourceStart: 5, sourceEnd: 5, targetStart: 5, targetEnd: 5 })]
    expect(formatLegendLinks(links)).toBe('05 → Объект А, Шкаф 1, Бокс 1.0 (05);')
  })

  it('одиночная связь с диапазонами во всех полях', () => {
    const links = [makeLink({ sourceStart: 10, sourceEnd: 15, targetStart: 20, targetEnd: 25 })]
    expect(formatLegendLinks(links)).toBe('10-15 → Объект А, Шкаф 1, Бокс 1.0 (20-25);')
  })
})

describe('formatLegendLinks: несколько связей и разделители', () => {
  it('связи разделяются пробелом, каждая заканчивается точкой с запятой', () => {
    const links = [
      makeLink({ sourceStart: 1, sourceEnd: 1, targetStart: 1, targetEnd: 1, boxLabel: '1.0' }),
      makeLink({ sourceStart: 2, sourceEnd: 2, targetStart: 2, targetEnd: 2, boxLabel: '2.0' }),
    ]
    expect(formatLegendLinks(links)).toBe(
      '01 → Объект А, Шкаф 1, Бокс 1.0 (01); 02 → Объект А, Шкаф 1, Бокс 2.0 (02);'
    )
  })

  it('сохраняет порядок входного массива', () => {
    const links: LegendLink[] = [
      makeLink({ sourceStart: 9, sourceEnd: 9, targetStart: 9, targetEnd: 9, boxLabel: '2.0' }),
      makeLink({ sourceStart: 3, sourceEnd: 3, targetStart: 3, targetEnd: 3, boxLabel: '1.0' }),
    ]
    expect(formatLegendLinks(links)).toBe(
      '09 → Объект А, Шкаф 1, Бокс 2.0 (09); 03 → Объект А, Шкаф 1, Бокс 1.0 (03);'
    )
  })

  it('стрелку можно заменить своим разделителем', () => {
    const links = [makeLink({ sourceStart: 1, sourceEnd: 1, targetStart: 1, targetEnd: 1 })]
    expect(formatLegendLinks(links, '=>')).toBe('01 => Объект А, Шкаф 1, Бокс 1.0 (01);')
  })

    it('пустой разделитель допускается', () => {
    const links = [makeLink({ sourceStart: 1, sourceEnd: 1, targetStart: 1, targetEnd: 1 })]
    // В реализации используется `${src} ${arrow} ${objectName}`, поэтому при arrow='' получается два пробела
    expect(formatLegendLinks(links, '')).toBe('01  Объект А, Шкаф 1, Бокс 1.0 (01);')
  })

  it('три связи подряд — три фрагмента через пробел', () => {
    const links = [
      makeLink({ sourceStart: 1, sourceEnd: 1, targetStart: 1, targetEnd: 1, boxLabel: '1.0' }),
      makeLink({ sourceStart: 2, sourceEnd: 2, targetStart: 2, targetEnd: 2, boxLabel: '2.0' }),
      makeLink({ sourceStart: 3, sourceEnd: 3, targetStart: 3, targetEnd: 3, boxLabel: '3.0' }),
    ]
    expect(formatLegendLinks(links)).toBe(
      '01 → Объект А, Шкаф 1, Бокс 1.0 (01); 02 → Объект А, Шкаф 1, Бокс 2.0 (02); 03 → Объект А, Шкаф 1, Бокс 3.0 (03);'
    )
  })

  it('не использует запятую как разделитель между связями', () => {
    const links = [
      makeLink({ sourceStart: 1, sourceEnd: 1, targetStart: 1, targetEnd: 1, boxLabel: '1.0' }),
      makeLink({ sourceStart: 2, sourceEnd: 2, targetStart: 2, targetEnd: 2, boxLabel: '2.0' }),
    ]
    const result = formatLegendLinks(links)
    expect(result).not.toContain(', 02 →')
    expect(result).toContain('01); 02 →')
  })
})