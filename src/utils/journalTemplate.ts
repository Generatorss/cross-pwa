import ExcelJS from 'exceljs'
import { type JournalBoxData, type JournalPairRow } from './journalData'

const ROW_TAG_RE = /<(НазваниеЛинии|НазваниеЛинииА|НазваниеЛинииБ|№|Адрес|АдресА|АдресБ)>/

function cellHasTag(cell: ExcelJS.Cell): boolean {
  return typeof cell.value === 'string' && ROW_TAG_RE.test(cell.value)
}

function replaceTags(
  value: any,
  pair: JournalPairRow | null,
  headerText?: string,
  legendText?: string
): any {
  if (typeof value !== 'string') return value
  let v = value
  if (headerText !== undefined) v = v.replace(/<ЗаголовокБокса>/g, headerText)
  if (legendText !== undefined) v = v.replace(/<Легенда>/g, legendText)
  if (pair) {
    const num = String(pair.pairNumber).padStart(2, '0')
    v = v
      .replace(/<НазваниеЛинии>/g, pair.name)
      .replace(/<НазваниеЛинииА>/g, pair.nameA)
      .replace(/<НазваниеЛинииБ>/g, pair.nameB)
      .replace(/<№>/g, num)
      .replace(/<Адрес>/g, pair.address)
      .replace(/<АдресА>/g, pair.addressA)
      .replace(/<АдресБ>/g, pair.addressB)
  }
  return v
}

interface CellSnap {
  col: number
  value: any
  font: any
  border: any
  fill: any
  alignment: any
  numFmt: any
}

function snapshotRow(row: ExcelJS.Row): { cells: CellSnap[]; height: number | undefined } {
  const cells: CellSnap[] = []
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    cells.push({
      col,
      value: cell.value,
      font: cell.font ? { ...cell.font } : undefined,
      border: cell.border ? JSON.parse(JSON.stringify(cell.border)) : undefined,
      fill: cell.fill ? JSON.parse(JSON.stringify(cell.fill)) : undefined,
      alignment: cell.alignment ? { ...cell.alignment } : undefined,
      numFmt: cell.numFmt,
    })
  })
  return { cells, height: row.height }
}

function applySnap(
  row: ExcelJS.Row,
  snap: CellSnap,
  pair: JournalPairRow | null,
  headerText: string,
  legendText: string
) {
  const cell = row.getCell(snap.col)
  if (pair === null) {
    cell.value = ''
  } else {
    cell.value = replaceTags(snap.value, pair, headerText, legendText)
  }
  if (snap.font) cell.font = { ...snap.font }
  if (snap.border) cell.border = JSON.parse(JSON.stringify(snap.border))
  if (snap.fill) cell.fill = JSON.parse(JSON.stringify(snap.fill))
  if (snap.alignment) cell.alignment = { ...snap.alignment }
  if (snap.numFmt) cell.numFmt = snap.numFmt
}

function findTemplateRows(ws: ExcelJS.Worksheet): number[] {
  const out: number[] = []
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    let found = false
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cellHasTag(cell)) found = true
    })
    if (found) out.push(r)
  }
  return out
}

function getGroupsInRow(ws: ExcelJS.Worksheet, r: number): number[] {
  const row = ws.getRow(r)
  const groups = new Set<number>()
  row.eachCell({ includeEmpty: false }, (cell, col) => {
    if (cellHasTag(cell)) groups.add(Math.floor((col - 1) / 4))
  })
  return Array.from(groups).sort()
}

function applyVertical(
  ws: ExcelJS.Worksheet,
  data: JournalBoxData,
  templateRowNums: number[],
  headerText: string,
  legendText: string
) {
  for (let i = templateRowNums.length - 1; i >= 0; i--) {
    const tplRowNum = templateRowNums[i]
    const blockPairs = data.rows.slice(i * 25, (i + 1) * 25)

    if (blockPairs.length === 0) {
      ws.spliceRows(tplRowNum, 1)
      continue
    }

    const snap = snapshotRow(ws.getRow(tplRowNum))
    for (let j = 0; j < blockPairs.length - 1; j++) {
      ws.insertRow(tplRowNum + 1, [])
    }
    for (let j = 0; j < blockPairs.length; j++) {
      const row = ws.getRow(tplRowNum + j)
      const pair = blockPairs[j]
      for (const c of snap.cells) applySnap(row, c, pair, headerText, legendText)
      if (snap.height !== undefined) row.height = snap.height
    }
  }
}

function applyHorizontal(
  ws: ExcelJS.Worksheet,
  data: JournalBoxData,
  tplRowNum: number,
  groups: number[],
  headerText: string,
  legendText: string
) {
  const snap = snapshotRow(ws.getRow(tplRowNum))

  const sizes = groups.map((g) => data.rows.slice(g * 25, (g + 1) * 25).length)
  const rowCount = Math.max(0, ...sizes)
  if (rowCount === 0) {
    ws.spliceRows(tplRowNum, 1)
    return
  }

  for (let i = 0; i < rowCount - 1; i++) ws.insertRow(tplRowNum + 1, [])

  for (let i = 0; i < rowCount; i++) {
    const row = ws.getRow(tplRowNum + i)
    for (const c of snap.cells) {
      const colGroup = Math.floor((c.col - 1) / 4)
      if (!groups.includes(colGroup)) continue
      const blockPairs = data.rows.slice(colGroup * 25, (colGroup + 1) * 25)
      const pair = blockPairs[i] || null
      applySnap(row, c, pair, headerText, legendText)
    }
    if (snap.height !== undefined) row.height = snap.height
  }
}

/**
 * Применяет шаблон к листу страницы бокса.
 * Поддерживает горизонтальный (одна строка-образец, 4 блока в колонках) и вертикальный (4 строки-образца) форматы.
 */
export function applyTemplateToWorksheet(
  ws: ExcelJS.Worksheet,
  data: JournalBoxData,
  headerText: string,
  legendText: string
): void {
  // Заголовок + легенда (если оба в одной ячейке — rich text)
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (typeof cell.value !== 'string') return
      const v = cell.value
      const hasHdr = v.includes('<ЗаголовокБокса>')
      const hasLeg = v.includes('<Легенда>')
      if (!hasHdr && !hasLeg) return

      if (hasHdr && hasLeg) {
        const parts: any[] = []
        const beforeHdr = v.split('<ЗаголовокБокса>')[0] || ''
        const afterHdr = v.split('<ЗаголовокБокса>')[1] || ''
        const between = afterHdr.split('<Легенда>')[0] || ''
        const afterLeg = afterHdr.split('<Легенда>')[1] || ''

        if (beforeHdr) parts.push({ font: { size: 10 }, text: beforeHdr })
        parts.push({ font: { bold: true, size: 11 }, text: headerText })
        if (between) parts.push({ font: { size: 10 }, text: between })
        parts.push({ font: { size: 10 }, text: legendText })
        if (afterLeg) parts.push({ font: { size: 10 }, text: afterLeg })

        cell.value = { richText: parts }
      } else if (hasHdr) {
        cell.value = v.replace(/<ЗаголовокБокса>/g, headerText)
      } else if (hasLeg) {
        cell.value = v.replace(/<Легенда>/g, legendText)
      }
    })
  }

  const templateRowNums = findTemplateRows(ws)
  if (templateRowNums.length === 0) {
    throw new Error('В шаблоне не найдены строки-образцы (теги <НазваниеЛинии>, <№>, <Адрес>)')
  }

  if (templateRowNums.length === 1) {
    const groups = getGroupsInRow(ws, templateRowNums[0])
    if (groups.length > 1) {
      applyHorizontal(ws, data, templateRowNums[0], groups, headerText, legendText)
      return
    }
  }

  applyVertical(ws, data, templateRowNums, headerText, legendText)
}

/** Клонирует worksheet (стили, merge, pageSetup) в новую книгу. */
export function cloneWorksheet(
  wb: ExcelJS.Workbook,
  source: ExcelJS.Worksheet,
  name: string
): ExcelJS.Worksheet {
  const dst = wb.addWorksheet(name)

  source.columns.forEach((col, i) => {
    if (col && col.width) dst.getColumn(i + 1).width = col.width
  })

  dst.pageSetup = { ...source.pageSetup }

  for (let r = 1; r <= source.rowCount; r++) {
    const srcRow = source.getRow(r)
    const dstRow = dst.getRow(r)
    srcRow.eachCell({ includeEmpty: true }, (srcCell, col) => {
      const dstCell = dstRow.getCell(col)
      dstCell.value = srcCell.value
      dstCell.font = srcCell.font
      dstCell.border = srcCell.border
      dstCell.fill = srcCell.fill
      dstCell.alignment = srcCell.alignment
      dstCell.numFmt = srcCell.numFmt
    })
    dstRow.height = srcRow.height
  }

  const merges = (source as any).model?.merges
  if (Array.isArray(merges)) {
    for (const m of merges) {
      try {
        dst.mergeCells(m)
      } catch {
        /* ignore */
      }
    }
  }

  return dst
}

// === Обложка ===

export interface CoverContext {
  title: string
  objectName: string
  cabinetName: string
  organization: string
  dateStr: string
  year: string
  userEmail: string
}

/** Применяет шаблон обложки: заменяет теги <Заголовок>, <Объект>, <Шкаф>, <Организация>, <Дата>, <Год>, <Пользователь>. */
export function applyCoverTemplate(ws: ExcelJS.Worksheet, ctx: CoverContext): void {
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (typeof cell.value !== 'string') return
      if (!/<[А-Яа-яA-Za-z0-9_]+>/.test(cell.value)) return
      cell.value = cell.value
        .replace(/<Заголовок>/g, ctx.title)
        .replace(/<Объект>/g, ctx.objectName)
        .replace(/<Шкаф>/g, ctx.cabinetName)
        .replace(/<Организация>/g, ctx.organization)
        .replace(/<Дата>/g, ctx.dateStr)
        .replace(/<Год>/g, ctx.year)
        .replace(/<Пользователь>/g, ctx.userEmail)
    })
  }
}
