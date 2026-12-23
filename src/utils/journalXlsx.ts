import ExcelJS from 'exceljs'
import { db } from '@/db'
import { buildBoxData, type JournalBoxData, type JournalPairRow } from './journalData'
import { buildLegendLinks, formatLegendLinks, fmtRange } from './journalLegend'
import {
  applyTemplateToWorksheet,
  cloneWorksheet,
  applyCoverTemplate,
  type CoverContext,
} from './journalTemplate'
import { pb } from '@/api/pocketbase'
import { getActiveTemplate, type TemplateType } from '@/utils/templates'
import { getSetting, SETTING_KEYS } from '@/utils/settings'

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
    A: 22,
    B: 4,
    C: 13,
    D: 2,
    E: 22,
    F: 4,
    G: 13,
    H: 2,
    I: 22,
    J: 4,
    K: 13,
    L: 2,
    M: 22,
    N: 4,
    O: 13,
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
    const links = await buildLegendLinks(data.box.id)
    legendText = formatLegendLinks(links, '→')
  } catch (e) {
    console.error('legend error', e)
  }

  try {
    ws.mergeCells(1, 1, 1, 15)
  } catch {
    // already merged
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

async function loadActiveTemplateBuffer(
  type: TemplateType = 'journal_page'
): Promise<ArrayBuffer | null> {
  try {
    const tpl = await getActiveTemplate(type)
    if (!tpl) return null

    // 1) Пробуем локальный кэш в Dexie.
    const local = await db.templates.get(tpl.id)
    if (local?.fileBuffer) return local.fileBuffer

    // 2) Если кэша нет — скачиваем с сервера и кэшируем.
    const url = pb.files.getUrl(tpl as any, tpl.file)
    const res = await fetch(url)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    await db.templates.update(tpl.id, { fileBuffer: buf })
    return buf
  } catch (e) {
    console.error('Не удалось загрузить активный шаблон:', e)
    return null
  }
}

async function addCoverSheet(wb: ExcelJS.Workbook, cabinet: any, object: any): Promise<void> {
  const organization = await getSetting(SETTING_KEYS.ORGANIZATION, '')
  const userEmail = pb.authStore.model?.email || ''
  const now = new Date()
  const dateStr = now.toLocaleDateString('ru-RU')
  const year = String(now.getFullYear())

  const ctx: CoverContext = {
    title: 'КРОССОВЫЙ ЖУРНАЛ',
    objectName: object?.name || '?',
    cabinetName: cabinet?.name || '?',
    organization,
    dateStr,
    year,
    userEmail,
  }

  const tplBuf = await loadActiveTemplateBuffer('cover')
  if (tplBuf) {
    try {
      const tplWb = new ExcelJS.Workbook()
      await tplWb.xlsx.load(tplBuf)
      const tplWs = tplWb.worksheets[0]
      if (tplWs) {
        const ws = cloneWorksheet(wb, tplWs, 'Обложка')
        applyCoverTemplate(ws, ctx)
        return
      }
    } catch (e) {
      console.error('Шаблон обложки не применился, используется встроенная:', e)
    }
  }

  const ws = wb.addWorksheet('Обложка')
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { top: 1, bottom: 1, left: 1, right: 1, header: 0.4, footer: 0.4 },
  }
  ws.getColumn('A').width = 80

  let r = 4
  const titleCell = ws.getRow(r).getCell(1)
  titleCell.value = ctx.title
  titleCell.font = { bold: true, size: 22 }
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' }
  ws.getRow(r).height = 40
  r += 3

  const objCell = ws.getRow(r).getCell(1)
  objCell.value = `Объект: ${ctx.objectName}`
  objCell.font = { size: 14 }
  objCell.alignment = { horizontal: 'center' }
  r++

  const cabCell = ws.getRow(r).getCell(1)
  cabCell.value = `Шкаф: ${ctx.cabinetName}`
  cabCell.font = { size: 14 }
  cabCell.alignment = { horizontal: 'center' }
  r++

  if (ctx.organization) {
    const orgCell = ws.getRow(r).getCell(1)
    orgCell.value = `Организация: ${ctx.organization}`
    orgCell.font = { size: 14 }
    orgCell.alignment = { horizontal: 'center' }
    r++
  }

  r += 2

  const dateCell = ws.getRow(r).getCell(1)
  dateCell.value = `Дата: ${ctx.dateStr}`
  dateCell.font = { size: 12 }
  dateCell.alignment = { horizontal: 'center' }
  r++

  const yearCell = ws.getRow(r).getCell(1)
  yearCell.value = `Год: ${ctx.year}`
  yearCell.font = { size: 12 }
  yearCell.alignment = { horizontal: 'center' }
  r++

  const userCell = ws.getRow(r).getCell(1)
  userCell.value = `Пользователь: ${ctx.userEmail}`
  userCell.font = { size: 12 }
  userCell.alignment = { horizontal: 'center' }
}

async function addScheduleSheet(
  wb: ExcelJS.Workbook,
  boxDataList: JournalBoxData[],
  cabinet: any,
  object: any
): Promise<void> {
  const ws = wb.addWorksheet('Расписание')
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4, header: 0.2, footer: 0.2 },
  }
  ws.getColumn('A').width = 140

  let row = 1

  const titleCell = ws.getRow(row).getCell(1)
  titleCell.value = 'Расписание'
  titleCell.font = { bold: true, size: 14 }
  row++

  const objCabCell = ws.getRow(row).getCell(1)
  objCabCell.value = `${object?.name || '?'}, ${cabinet?.name || '?'}`
  objCabCell.font = { size: 11 }
  row++

  const tocCell = ws.getRow(row).getCell(1)
  tocCell.value = 'Оглавление'
  tocCell.font = { bold: true, size: 12 }
  row++

  row++

  for (const data of boxDataList) {
    const rangeEnd = String(data.pairCount - 1).padStart(2, '0')
    const headerCell = ws.getRow(row).getCell(1)
    headerCell.value = `Бокс № ${data.boxLabel} (00-${rangeEnd}):`
    headerCell.font = { bold: true, size: 11 }
    row++

    try {
      const links = await buildLegendLinks(data.box.id)
      for (const l of links) {
        const src = fmtRange(l.sourceStart, l.sourceEnd)
        const dst = fmtRange(l.targetStart, l.targetEnd)
        const line = `    ${src} → ${l.objectName}, ${l.cabinetName}, Бокс ${l.boxLabel} (${dst});`
        const cell = ws.getRow(row).getCell(1)
        cell.value = line
        cell.font = { size: 10 }
        row++
      }
    } catch (e) {
      console.error('legend error for box', data.boxLabel, e)
    }

    row++
  }
}

export async function downloadCabinetJournal(
  cabinetId: string,
  usePicker = false,
  useTemplate = false,
  includeCover = false,
  includeSchedule = false
): Promise<void> {
  const cabinet: any = await db.cabinets.get(cabinetId)
  if (!cabinet) throw new Error('Шкаф не найден')

  const object: any = cabinet.object ? await db.objects.get(cabinet.object) : null

  const racks: any[] = await db.racks.where('cabinet').equals(cabinetId).toArray()
  const rackIds = racks.map((r) => r.id)
  const boxes: any[] = rackIds.length ? await db.boxes.where('rack').anyOf(rackIds).toArray() : []
  if (!boxes.length) throw new Error('В шкафу нет боксов')

  boxes.sort((a, b) => {
    const ra = racks.find((r) => r.id === a.rack)
    const rb = racks.find((r) => r.id === b.rack)
    const an = parseInt(String(ra?.name || '').match(/(\d+)\s*$/)?.[1] || '0', 10)
    const bn = parseInt(String(rb?.name || '').match(/(\d+)\s*$/)?.[1] || '0', 10)
    if (an !== bn) return an - bn
    return String(a.number || '').localeCompare(String(b.number || ''), undefined, {
      numeric: true,
    })
  })

  const boxDataList: JournalBoxData[] = []
  for (const box of boxes) {
    const data = await buildBoxData(box.id)
    if (data) boxDataList.push(data)
  }
  if (!boxDataList.length) throw new Error('Нет данных для генерации')

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Кроссовые журналы'
  wb.created = new Date()

  if (includeCover) {
    await addCoverSheet(wb, cabinet, object)
  }

  if (includeSchedule) {
    await addScheduleSheet(wb, boxDataList, cabinet, object)
  }

  const tplBuf = useTemplate ? await loadActiveTemplateBuffer('journal_page') : null
  const tplAvailable = !!tplBuf

  for (const data of boxDataList) {
    if (tplAvailable) {
      try {
        const tplWb = new ExcelJS.Workbook()
        await tplWb.xlsx.load(tplBuf!)
        const tplWs = tplWb.worksheets[0]
        if (!tplWs) throw new Error('Шаблон пустой')

        const ws = cloneWorksheet(wb, tplWs, `Бокс ${data.boxLabel}`)
        const rangeEnd = String(data.pairCount - 1).padStart(2, '0')
        const headerText = `${data.object?.name || '?'}, ${data.cabinet?.name || '?'}, Бокс № ${data.boxLabel} (00-${rangeEnd}):`

        let legendText = ''
        try {
          const links = await buildLegendLinks(data.box.id)
          legendText = formatLegendLinks(links, '→')
        } catch (e) {
          console.error('legend error', e)
        }

        applyTemplateToWorksheet(ws, data, headerText, legendText)
        continue
      } catch (e) {
        console.error(
          'Шаблон не применился для бокса',
          data.boxLabel,
          '— используется встроенный:',
          e
        )
      }
    }

    const pages = Math.max(1, Math.ceil(data.pairCount / 100))
    for (let pageIdx = 0; pageIdx < pages; pageIdx++) {
      const startNum = pageIdx * 100
      const pagePairs = data.rows.filter(
        (r) => r.pairNumber >= startNum && r.pairNumber < startNum + 100
      )
      if (!pagePairs.length) continue
      const rangeStart = startNum
      const rangeEnd = Math.min(startNum + 99, data.pairCount - 1)
      await addBoxSheet(wb, data, pageIdx, pagePairs, rangeStart, rangeEnd, pages)
    }
  }

  if (wb.worksheets.length === 0) throw new Error('Нет данных для генерации')

  const fileName = `Журнал_${cabinet.name || cabinet.id}.xlsx`
  await saveWorkbook(wb, fileName, usePicker)
}

async function saveWorkbook(
  wb: ExcelJS.Workbook,
  fileName: string,
  usePicker: boolean
): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer()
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
