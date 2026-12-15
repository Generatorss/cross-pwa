import ExcelJS from 'exceljs'
import { db } from '@/db'
import { buildBoxData, type JournalBoxData, type JournalPairRow } from './journalData'
import { buildLegendEntries, formatLegendEntries } from './journalLegend'

function thinBorder(): any {
  return {
    top: { style: 'thin', color: { argb: 'FF808080' } },
    bottom: { style: 'thin', color: { argb: 'FF808080' } },
    left: { style: 'thin', color: { argb: 'FF808080' } },
    right: { style: 'thin', color: { argb: 'FF808080' } },
  }
}

const BLOCK_START_COLS = [1, 5, 9, 13]

function setupColumnsAndPage(ws: ExcelJS.Worksheet) {
  const widths: Record<string, number> = {
    A: 22, B: 4, C: 13, D: 2,
    E: 22, F: 4, G: 13, H: 2,
    I: 22, J: 4, K: 13, L: 2,
    M: 22, N: 4, O: 13,
  }
  for (const [col, w] of Object.entries(widths)) {
    ws.getColumn(col).width = w
  }
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4, header: 0.2, footer: 0.2 },
  }
}

async function drawHeaderRow1(
  ws: ExcelJS.Worksheet,
  data: JournalBoxData,
  rangeStart: number,
  rangeEnd: number
) {
  const objectName = data.object?.name || '?'
  const cabinetName = data.cabinet?.name || '?'
  const range = `${String(rangeStart).padStart(2, '0')}-${String(rangeEnd).padStart(2, '0')}`
  const headerText = `${objectName}, ${cabinetName}, Бокс № ${data.boxLabel} (${range}):`

  let legendText = ''
  try {
    const legendEntries = await buildLegendEntries(data.box.id)
    legendText = formatLegendEntries(legendEntries)
  } catch (e) {
    console.error('legend error', e)
  }

  // Защита от повторного merge: если строка 1 уже где-то смержена — не падаем.
  try {
    ws.mergeCells(1, 1, 1, 15)
  } catch {
    // already merged — ок
  }

  const cell = ws.getRow(1).getCell(1)
  if (legendText) {
    cell.value = {
      richText: [
        { font: { bold: true, size: 11 }, text: headerText + ' ' },
        { font: { size: 10 }, text: legendText },
      ],
    }
  } else {
    cell.value = headerText
    cell.font = { bold: true, size: 11 }
  }
  cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }

  const approxLines = Math.max(1, Math.ceil((headerText.length + 1 + legendText.length) / 180))
  ws.getRow(1).height = 16 * approxLines + 6
}

function drawHeaderRow2(ws: ExcelJS.Worksheet) {
  const titles = ['Название линии', '№', 'Адрес']
  for (let b = 0; b < 4; b++) {
    const startCol = BLOCK_START_COLS[b]
    for (let i = 0; i < 3; i++) {
      const cell = ws.getRow(2).getCell(startCol + i)
      cell.value = titles[i]
      cell.font = { bold: true, size: 10 }
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      cell.border = thinBorder()
    }
  }
  ws.getRow(2).height = 20
}

function drawDataRow(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  blockIdx: number,
  pair: JournalPairRow
): boolean {
  const startCol = BLOCK_START_COLS[blockIdx]
  const row = ws.getRow(rowNum)

  const nameCell = row.getCell(startCol)
  nameCell.value = pair.name
  nameCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  nameCell.border = thinBorder()
  nameCell.font = { size: pair.name.includes('\n') ? 9 : 10 }

  const numCell = row.getCell(startCol + 1)
  numCell.value = String(pair.pairNumber).padStart(2, '0')
  numCell.alignment = { vertical: 'middle', horizontal: 'center' }
  numCell.border = thinBorder()
  numCell.font = { size: 10 }

  const addrCell = row.getCell(startCol + 2)
  addrCell.value = pair.address
  addrCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  addrCell.border = thinBorder()
  addrCell.font = { size: pair.address.includes('\n') ? 9 : 10 }

  return pair.name.includes('\n') || pair.address.includes('\n')
}

async function addBoxSheet(
  wb: ExcelJS.Workbook,
  data: JournalBoxData,
  pageIdx: number,
  pagePairs: JournalPairRow[],
  rangeStart: number,
  rangeEnd: number,
  totalPages: number
) {
  const base = `Бокс ${data.boxLabel}`
  const name = totalPages > 1 ? `${base} (${pageIdx + 1})` : base
  const ws = wb.addWorksheet(name)
  setupColumnsAndPage(ws)
  await drawHeaderRow1(ws, data, rangeStart, rangeEnd)
  drawHeaderRow2(ws)

  const blockCount = Math.min(4, Math.ceil(pagePairs.length / 25))
  let maxBlockRows = 0
  for (let b = 0; b < blockCount; b++) {
    const blockPairs = pagePairs.slice(b * 25, (b + 1) * 25)
    maxBlockRows = Math.max(maxBlockRows, blockPairs.length)
  }

  for (let r = 0; r < maxBlockRows; r++) {
    let isTwoLineRow = false
    for (let b = 0; b < blockCount; b++) {
      const idx = b * 25 + r
      if (idx >= pagePairs.length) continue
      if (drawDataRow(ws, r + 3, b, pagePairs[idx])) isTwoLineRow = true
    }
    ws.getRow(r + 3).height = isTwoLineRow ? 28 : 16
  }
}

export async function downloadCabinetJournal(cabinetId: string, usePicker = false): Promise<void> {
  const cabinet: any = await db.cabinets.get(cabinetId)
  if (!cabinet) throw new Error('Шкаф не найден')

  const racks: any[] = await db.racks.where('cabinet').equals(cabinetId).toArray()
  const rackIds = racks.map(r => r.id)
  const boxes: any[] = rackIds.length
    ? await db.boxes.where('rack').anyOf(rackIds).toArray()
    : []
  if (!boxes.length) throw new Error('В шкафу нет боксов')

  boxes.sort((a, b) => {
    const ra = racks.find(r => r.id === a.rack)
    const rb = racks.find(r => r.id === b.rack)
    const an = parseInt(String(ra?.name || '').match(/(\d+)\s*$/)?.[1] || '0', 10)
    const bn = parseInt(String(rb?.name || '').match(/(\d+)\s*$/)?.[1] || '0', 10)
    if (an !== bn) return an - bn
    return String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true })
  })

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Кроссовые журналы'
  wb.created = new Date()

  for (const box of boxes) {
    const data = await buildBoxData(box.id)
    if (!data) continue
    const pages = Math.max(1, Math.ceil(data.pairCount / 100))
    for (let pageIdx = 0; pageIdx < pages; pageIdx++) {
      const startNum = pageIdx * 100
      const pagePairs = data.rows.filter(r => r.pairNumber >= startNum && r.pairNumber < startNum + 100)
      if (!pagePairs.length) continue
      const rangeStart = startNum
      const rangeEnd = Math.min(startNum + 99, data.pairCount - 1)
      await addBoxSheet(wb, data, pageIdx, pagePairs, rangeStart, rangeEnd, pages)
    }
  }

  if (wb.worksheets.length === 0) throw new Error('Нет данных для генерации')

    const buffer = await wb.xlsx.writeBuffer()
  const fileName = `Журнал_${cabinet.name || cabinet.id}.xlsx`
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  if (usePicker) {
    const picker = (window as any).showSaveFilePicker
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: fileName,
          types: [
            {
              description: 'Excel',
              accept: {
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
              },
            },
          ],
        })
        const writable = await handle.createWritable()
        await writable.write(blob)
        await writable.close()
        return
      } catch (e: any) {
        if (e?.name === 'AbortError') return
        console.warn('showSaveFilePicker failed, fallback', e)
      }
    }
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}