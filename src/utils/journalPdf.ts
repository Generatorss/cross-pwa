import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { db } from '@/db'
import { buildBoxData, type JournalBoxData, type JournalPairRow } from './journalData'
import { buildLegendEntries, formatLegendEntries } from './journalLegend'

const MARGIN = 6
const PAGE_W = 297
const PAGE_H = 210

interface PageSpec {
  data: JournalBoxData
  pagePairs: JournalPairRow[]
  rangeStart: number
  rangeEnd: number
}

// === Шрифт с кириллицей ===
let fontLoaded = false
let fontRegularBase64 = ''
let fontBoldBase64 = ''

async function fileToBase64(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Шрифт не найден: ${url} (${res.status})`)
  const buf = await res.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any)
  }
  return btoa(binary)
}

async function ensureFont(doc: jsPDF): Promise<void> {
  if (fontLoaded) {
    doc.addFileToVFS('PTSans-Regular.ttf', fontRegularBase64)
    doc.addFont('PTSans-Regular.ttf', 'PTSans', 'normal')
    doc.addFileToVFS('PTSans-Bold.ttf', fontBoldBase64)
    doc.addFont('PTSans-Bold.ttf', 'PTSans', 'bold')
    doc.setFont('PTSans', 'normal')
    return
  }
  fontRegularBase64 = await fileToBase64('/fonts/PTSans-Regular.ttf')
  fontBoldBase64 = await fileToBase64('/fonts/PTSans-Bold.ttf')
  fontLoaded = true
  doc.addFileToVFS('PTSans-Regular.ttf', fontRegularBase64)
  doc.addFont('PTSans-Regular.ttf', 'PTSans', 'normal')
  doc.addFileToVFS('PTSans-Bold.ttf', fontBoldBase64)
  doc.addFont('PTSans-Bold.ttf', 'PTSans', 'bold')
  doc.setFont('PTSans', 'normal')
}

export async function downloadCabinetJournalPdf(cabinetId: string, usePicker = false): Promise<void> {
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

  const pages: PageSpec[] = []
  for (const box of boxes) {
    const data = await buildBoxData(box.id)
    if (!data) continue
    const totalPages = Math.max(1, Math.ceil(data.pairCount / 100))
    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      const startNum = pageIdx * 100
      const pagePairs = data.rows.filter(r => r.pairNumber >= startNum && r.pairNumber < startNum + 100)
      if (!pagePairs.length) continue
      pages.push({
        data,
        pagePairs,
        rangeStart: startNum,
        rangeEnd: Math.min(startNum + 99, data.pairCount - 1),
      })
    }
  }
  if (!pages.length) throw new Error('Нет данных для генерации')

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  await ensureFont(doc)

  for (let i = 0; i < pages.length; i++) {
    if (i > 0) doc.addPage('a4', 'landscape')
    await drawPage(doc, pages[i], i + 1, pages.length)
  }

  const fileName = `Журнал_${cabinet.name || cabinet.id}.pdf`
  const blob = doc.output('blob')

  if (usePicker) {
    const picker = (window as any).showSaveFilePicker
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: fileName,
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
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

  // Обычное скачивание → файл в «Загрузках» и в журнале загрузок
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

async function drawPage(doc: jsPDF, spec: PageSpec, pageNum: number, totalPages: number) {
  const { data, pagePairs, rangeStart, rangeEnd } = spec
  const usableW = PAGE_W - 2 * MARGIN
  let cursorY = MARGIN

  const objectName = data.object?.name || '?'
  const cabinetName = data.cabinet?.name || '?'
  const rangeStr = `${String(rangeStart).padStart(2, '0')}-${String(rangeEnd).padStart(2, '0')}`
  const headerText = `${objectName}, ${cabinetName}, Бокс № ${data.boxLabel} (${rangeStr}):`

  let legendText = ''
  try {
    const entries = await buildLegendEntries(data.box.id)
    legendText = formatLegendEntries(entries, '->')
  } catch (e) {
    console.error('legend error', e)
  }

  // === Заголовок + легенда в одной строке ===
  doc.setFont('PTSans', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(0, 0, 0)
  const baselineY = cursorY + 3.5
  const headerWidth = doc.getTextWidth(headerText)
  doc.text(headerText, MARGIN, baselineY)

  if (legendText) {
    doc.setFont('PTSans', 'normal')
    doc.setFontSize(6.5)
    const legendX = MARGIN + headerWidth + 1
    const legendMaxW = usableW - headerWidth - 1

    if (legendMaxW > 20) {
      const legendLines = doc.splitTextToSize(legendText, legendMaxW)
      doc.text(legendLines[0], legendX, baselineY)
      if (legendLines.length > 1) {
        doc.text(legendLines.slice(1), MARGIN, baselineY + 2.9)
        cursorY = baselineY + 2.9 * (legendLines.length - 1) + 2
      } else {
        cursorY = baselineY + 2
      }
    } else {
      const legendLines = doc.splitTextToSize(legendText, usableW)
      doc.text(legendLines, MARGIN, baselineY + 2.9)
      cursorY = baselineY + 2.9 * legendLines.length + 2
    }
  } else {
    cursorY = baselineY + 2
  }

  // === Пропорции колонок как в Excel: 22 / 4 / 13 (+ зазор 2) ===
  const UNITS = { name: 22, num: 4, addr: 13, gap: 2 }
  const BLOCK_UNITS = UNITS.name + UNITS.num + UNITS.addr + UNITS.gap  // 41
  const TABLE_UNITS = UNITS.name + UNITS.num + UNITS.addr             // 39

  const blockW = usableW / 4
  const gap = blockW * (UNITS.gap / BLOCK_UNITS)
  const tableW = blockW - gap
  const nameW = tableW * (UNITS.name / TABLE_UNITS)
  const numW = tableW * (UNITS.num / TABLE_UNITS)
  const addrW = tableW * (UNITS.addr / TABLE_UNITS)

  // === 4 отдельные таблицы ===
  for (let b = 0; b < 4; b++) {
    const blockPairs = pagePairs.slice(b * 25, (b + 1) * 25)
    if (!blockPairs.length) continue

    const body: string[][] = blockPairs.map(p => [
      p.name,
      String(p.pairNumber).padStart(2, '0'),
      p.address,
    ])

    autoTable(doc, {
      startY: cursorY,
      head: [['Название линии', '№', 'Адрес']],
      body,
      margin: { left: MARGIN + b * blockW, right: 0, top: MARGIN, bottom: MARGIN + 3 },
      tableWidth: tableW,
      theme: 'grid',
      pageBreak: 'avoid',
      rowPageBreak: 'avoid',
      styles: {
        font: 'PTSans',
        fontStyle: 'normal',
        fontSize: 6.5,
        cellPadding: { top: 0.6, right: 0.6, bottom: 0.6, left: 0.8 },
        lineWidth: 0.1,
        lineColor: [128, 128, 128],
        textColor: [0, 0, 0],
        overflow: 'linebreak',
        valign: 'middle',
        minCellHeight: 4.5,
      },
      headStyles: {
        font: 'PTSans',
        fontStyle: 'bold',
        fillColor: [245, 245, 245],
        textColor: [0, 0, 0],
        halign: 'center',
        fontSize: 6.5,
        minCellHeight: 5.5,
        lineWidth: 0.15,
      },
      columnStyles: {
        0: { cellWidth: nameW },
        1: { cellWidth: numW, halign: 'center' },
        2: { cellWidth: addrW },
      },
    })
  }

  // === Футер ===
  const pageHeight = doc.internal.pageSize.getHeight()
  doc.setFont('PTSans', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(120, 120, 120)
  doc.text(`Стр. ${pageNum} из ${totalPages}`, PAGE_W - MARGIN, pageHeight - 3, { align: 'right' })
}