import { pb } from '@/api/pocketbase'

export type TemplateType = 'journal_page' | 'cover' | 'schedule'

export interface TemplateRecord {
  id: string
  name: string
  type: TemplateType
  file: string
  is_default: boolean
  updated?: string
  collectionId?: string
  collectionName?: string
  created?: string
}

export async function listTemplates(type?: TemplateType): Promise<TemplateRecord[]> {
  const filter = type ? `type = "${type}"` : ''
  const items = await pb.collection('templates').getFullList({
    sort: '-updated',
    ...(filter ? { filter } : {}),
  })
  return items as TemplateRecord[]
}

export async function getActiveTemplate(
  type: TemplateType = 'journal_page'
): Promise<TemplateRecord | null> {
  const items = await pb.collection('templates').getFullList({
    filter: `type = "${type}" && is_default = true`,
    sort: '-updated',
  })
  return (items[0] as TemplateRecord) || null
}

export async function uploadTemplate(
  name: string,
  type: TemplateType,
  file: File
): Promise<TemplateRecord> {
  const form = new FormData()
  form.append('name', name)
  form.append('type', type)
  form.append('file', file)
  form.append('is_default', 'false')
  form.append('updated', new Date().toISOString())
  const record = await pb.collection('templates').create(form)
  return record as TemplateRecord
}

export async function setActiveTemplate(id: string, type: TemplateType): Promise<void> {
  // Сбрасываем активность у всех того же типа, затем ставим на этот
  const list = await pb.collection('templates').getFullList({ filter: `type = "${type}"` })
  for (const t of list) {
    if ((t as TemplateRecord).is_default) {
      await pb.collection('templates').update(t.id, { is_default: false })
    }
  }
  await pb
    .collection('templates')
    .update(id, { is_default: true, updated: new Date().toISOString() })
}

export async function deleteTemplate(id: string): Promise<void> {
  await pb.collection('templates').delete(id)
}

export async function downloadTemplateFile(record: TemplateRecord): Promise<void> {
  const url = pb.files.getUrl(record as any, record.file)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Не удалось скачать файл (${res.status})`)
  const blob = await res.blob()
  const a = document.createElement('a')
  const objUrl = URL.createObjectURL(blob)
  a.href = objUrl
  a.download = record.file || `template_${record.id}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(objUrl)
}

/** Генерирует пример шаблона .xlsx с тегами (4 строки-образца по 25). */
export async function downloadSampleTemplate(): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Журнал')
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4, header: 0.2, footer: 0.2 },
  }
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
  for (const [c, w] of Object.entries(widths)) ws.getColumn(c).width = w

  // Строка 1: заголовок + легенда ОДНОЙ строкой (как в оригинальном шаблоне)
  ws.mergeCells(1, 1, 1, 15)
  const hdr = ws.getRow(1).getCell(1)
  hdr.value = '<ЗаголовокБокса> <Легенда>'
  hdr.font = { size: 10 }
  hdr.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  ws.getRow(1).height = 40

  // Строка 2: заголовки столбцов (4 блока)
  const blockStartCols = [1, 5, 9, 13]
  const titles = ['Название линии', '№', 'Адрес']
  for (let b = 0; b < 4; b++) {
    const sc = blockStartCols[b]
    for (let i = 0; i < 3; i++) {
      const c = ws.getRow(2).getCell(sc + i)
      c.value = titles[i]
      c.font = { bold: true, size: 10 }
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    }
  }
  ws.getRow(2).height = 20

  // Строка 3: строка-образец с тегами (4 блока в одной строке)
  const tags = ['<НазваниеЛинии>', '<№>', '<Адрес>']
  for (let b = 0; b < 4; b++) {
    const sc = blockStartCols[b]
    for (let i = 0; i < 3; i++) {
      const c = ws.getRow(3).getCell(sc + i)
      c.value = tags[i]
      c.font = { size: 10 }
      c.alignment = { vertical: 'middle', horizontal: i === 1 ? 'center' : 'left', wrapText: true }
    }
  }
  ws.getRow(3).height = 20

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'sample_template.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Генерирует пример шаблона обложки .xlsx с тегами. */
export async function downloadSampleCover(): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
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
  const title = ws.getRow(r).getCell(1)
  title.value = '<Заголовок>'
  title.font = { bold: true, size: 22 }
  title.alignment = { vertical: 'middle', horizontal: 'center' }
  ws.getRow(r).height = 40
  r += 3

  const obj = ws.getRow(r).getCell(1)
  obj.value = 'Объект: <Объект>'
  obj.font = { size: 14 }
  obj.alignment = { horizontal: 'center' }
  r++

  const cab = ws.getRow(r).getCell(1)
  cab.value = 'Шкаф: <Шкаф>'
  cab.font = { size: 14 }
  cab.alignment = { horizontal: 'center' }
  r++

  const org = ws.getRow(r).getCell(1)
  org.value = 'Организация: <Организация>'
  org.font = { size: 14 }
  org.alignment = { horizontal: 'center' }
  r += 2

  const dt = ws.getRow(r).getCell(1)
  dt.value = 'Дата: <Дата>'
  dt.font = { size: 12 }
  dt.alignment = { horizontal: 'center' }
  r++

  const yr = ws.getRow(r).getCell(1)
  yr.value = 'Год: <Год>'
  yr.font = { size: 12 }
  yr.alignment = { horizontal: 'center' }
  r++

  const user = ws.getRow(r).getCell(1)
  user.value = 'Пользователь: <Пользователь>'
  user.font = { size: 12 }
  user.alignment = { horizontal: 'center' }

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'sample_cover.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
