import { pb, pbUrlMissing } from '@/api/pocketbase'
import { db } from '@/db'
import { isXlsxBuffer } from './zipCheck'

const COLLECTION = 'templates'
const SYNC_TTL_MS = 30_000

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

let lastSyncAt = 0

/** pb.files.getUrl требует collectionId либо collectionName — иначе вернёт ''. */
function withCollection<T extends { collectionId?: string; collectionName?: string }>(record: T): T {
  if (record.collectionId || record.collectionName) return record
  return { ...record, collectionName: COLLECTION }
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = error.status
    return typeof status === 'number' ? status : undefined
  }
  return undefined
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || String(error)
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message
    if (typeof message === 'string' && message) return message
  }
  return String(error)
}

async function syncTemplatesFromServer(rethrow = false): Promise<void> {
  try {
    const items = await pb
      .collection<TemplateRecord>(COLLECTION)
      .getFullList({ sort: '-updated' })
    const now = new Date().toISOString()
    await db.transaction('rw', db.templates, async () => {
      const previous = await db.templates.toArray()
      const byId = new Map(previous.map((row) => [row.id, row]))
      await db.templates.clear()
      for (const item of items) {
        const rec = item
        const prev = byId.get(rec.id)
        const unchanged = prev && prev.file === rec.file && prev.updated === rec.updated
        await db.templates.put({
          id: rec.id,
          name: rec.name,
          type: rec.type,
          file: rec.file,
          is_default: rec.is_default,
          updated: rec.updated || now,
          collectionId: rec.collectionId,
          collectionName: rec.collectionName || COLLECTION,
          ...(unchanged && prev?.fileBuffer ? { fileBuffer: prev.fileBuffer } : {}),
        })
      }
    })
    lastSyncAt = Date.now()
  } catch (e) {
    console.warn('Шаблоны: сервер недоступен, работаем из локального кэша:', e)
    // При явном обновлении списка ошибку нужно показать, а не проглотить.
    if (rethrow) throw e
  }
}

async function refreshIfOnline(): Promise<void> {
  if (pbUrlMissing) return
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  if (Date.now() - lastSyncAt < SYNC_TTL_MS) return
  await syncTemplatesFromServer()
}

/**
 * Принудительное обновление списка с сервера, минуя 30-секундный кэш.
 * Бросает ошибку, если сети нет или сервер не ответил — чтобы UI это показал.
 */
export async function refreshTemplates(): Promise<void> {
  if (pbUrlMissing) {
    throw new Error('VITE_PB_URL не задан — обновление с сервера недоступно.')
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Нет сети: показан локальный список шаблонов.')
  }
  lastSyncAt = 0
  await syncTemplatesFromServer(true)
}

async function fetchXlsx(url: string): Promise<ArrayBuffer | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const buffer = await res.arrayBuffer()
    if (!isXlsxBuffer(buffer)) {
      console.warn('Шаблоны: сервер вернул не .xlsx, а другой контент:', url)
      return null
    }
    return buffer
  } catch {
    return null
  }
}

/**
 * Отдаёт байты файла шаблона: сначала из кэша Dexie, затем с сервера.
 * Кэширует только проверенный ZIP — чтобы HTML никогда не попал в ExcelJS.
 */
export async function readTemplateFileBuffer(
  record: TemplateRecord
): Promise<ArrayBuffer | null> {
  const local = await db.templates.get(record.id)

  if (local?.fileBuffer && isXlsxBuffer(local.fileBuffer)) return local.fileBuffer
  if (local?.fileBuffer) {
    const { fileBuffer: _invalid, ...rest } = local
    await db.templates.put(rest)
  }

  if (pbUrlMissing) return null

  const source = withCollection({ ...record, ...local, id: record.id })
  let buffer = await fetchXlsx(pb.files.getUrl(source, record.file))

  if (!buffer) {
    try {
      const token = await pb.files.getToken()
      buffer = await fetchXlsx(pb.files.getUrl(source, record.file, { token }))
    } catch {
      /* защищённые файлы недоступны без токена — остаёмся без шаблона */
    }
  }

  if (!buffer) return null

  await db.templates.put({
    id: record.id,
    name: record.name,
    type: record.type,
    file: record.file,
    is_default: record.is_default,
    updated: record.updated,
    collectionId: source.collectionId,
    collectionName: source.collectionName || COLLECTION,
    fileBuffer: buffer,
  })
  return buffer
}

export async function listTemplates(type?: TemplateType): Promise<TemplateRecord[]> {
  await refreshIfOnline()
  let items = await db.templates.toArray()
  if (type) items = items.filter((t) => t.type === type)
  items.sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))
  return items.map((row) => withCollection(row)) as TemplateRecord[]
}

export async function getActiveTemplate(
  type: TemplateType = 'journal_page'
): Promise<TemplateRecord | null> {
  await refreshIfOnline()
  const items = await db.templates
    .where('type')
    .equals(type)
    .and((t) => t.is_default === true)
    .toArray()
  if (!items.length) return null
  return withCollection(items[0]) as TemplateRecord
}

export async function uploadTemplate(
  name: string,
  type: TemplateType,
  file: File
): Promise<TemplateRecord> {
  // ИСПРАВЛЕНИЕ: Проверка на дубликат имени локально
  const existingLocal = await db.templates.where('name').equals(name).first()
  if (existingLocal) {
    throw new Error(`Шаблон с именем "${name}" уже существует`)
  }

  const form = new FormData()
  form.append('name', name)
  form.append('type', type)
  form.append('file', file)
  form.append('is_default', 'false')
  form.append('updated', new Date().toISOString())
  const created = await pb.collection<TemplateRecord>(COLLECTION).create(form)

  const buffer = await file.arrayBuffer()
  await db.templates.put({
    id: created.id,
    name: created.name,
    type: created.type,
    file: created.file,
    is_default: created.is_default,
    updated: created.updated || new Date().toISOString(),
    collectionId: created.collectionId,
    collectionName: created.collectionName || COLLECTION,
    ...(isXlsxBuffer(buffer) ? { fileBuffer: buffer } : {}),
  })
  lastSyncAt = Date.now()
  return created
}

export async function setActiveTemplate(id: string, type: TemplateType): Promise<void> {
  // ИСПРАВЛЕНИЕ: Проверяем существование шаблона до деактивации других
  const template = await db.templates.get(id)
  if (!template) {
    throw new Error(`Шаблон с id "${id}" не найден`)
  }
  if (template.type !== type) {
    throw new Error(`Тип шаблона "${template.type}" не совпадает с запрошенным "${type}"`)
  }

  const now = new Date().toISOString()
  // Локально — сразу, чтобы выбор работал офлайн.
  await db.transaction('rw', db.templates, async () => {
    const sameType = await db.templates.where('type').equals(type).toArray()
    for (const row of sameType) {
      if (row.is_default) await db.templates.update(row.id, { is_default: false })
    }
    await db.templates.update(id, { is_default: true, updated: now })
  })

  if (pbUrlMissing) return
  try {
    const serverList = await pb
      .collection<TemplateRecord>(COLLECTION)
      .getFullList({ filter: `type = "${type}"` })
    for (const item of serverList) {
      if (item.is_default) {
        await pb.collection(COLLECTION).update(item.id, { is_default: false })
      }
    }
    await pb.collection(COLLECTION).update(id, { is_default: true, updated: now })
    lastSyncAt = Date.now()
  } catch (e) {
    console.warn('Шаблоны: выбор сохранён локально, сервер недоступен:', e)
  }
}

export async function deleteTemplate(id: string): Promise<void> {
  if (pbUrlMissing) {
    throw new Error('Удаление шаблона требует подключения к серверу.')
  }

  // ИСПРАВЛЕНИЕ: Нельзя удалить активный шаблон
  const template = await db.templates.get(id)
  if (template?.is_default) {
    throw new Error('Нельзя удалить активный шаблон. Сначала назначьте другой шаблон активным для этого типа.')
  }

  // Сначала сервер: иначе через 30 секунд кэш вернёт удалённую запись обратно.
  try {
    await pb.collection(COLLECTION).delete(id)
  } catch (e: unknown) {
    if (getErrorStatus(e) !== 404) {
      // Добавляем { cause: e }, чтобы удовлетворить правилу preserve-caught-error
      throw new Error(`Сервер не удалил шаблон: ${describeError(e)}`, { cause: e })
    }
    // 404 — на сервере записи уже нет, просто чистим локальную копию.
  }
  await db.templates.delete(id)
  lastSyncAt = 0
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function downloadTemplateFile(record: TemplateRecord): Promise<void> {
  const buffer = await readTemplateFileBuffer(record)
  if (!buffer) {
    throw new Error('Файл шаблона недоступен: нет локальной копии и сервер не отдал .xlsx')
  }
  saveBlob(new Blob([buffer], { type: XLSX_MIME }), record.file || `template_${record.id}.xlsx`)
}

/** Генерирует пример шаблона .xlsx с тегами (4 блока в одной строке-образце). */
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
    A: 22, B: 4, C: 13, D: 2,
    E: 22, F: 4, G: 13, H: 2,
    I: 22, J: 4, K: 13, L: 2,
    M: 22, N: 4, O: 13,
  }
  for (const [c, w] of Object.entries(widths)) ws.getColumn(c).width = w

  ws.mergeCells(1, 1, 1, 15)
  const hdr = ws.getRow(1).getCell(1)
  hdr.value = '<ЗаголовокБокса> <Легенда>'
  hdr.font = { size: 10 }
  hdr.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  ws.getRow(1).height = 40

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
  saveBlob(new Blob([buf], { type: XLSX_MIME }), 'sample_template.xlsx')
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
  saveBlob(new Blob([buf], { type: XLSX_MIME }), 'sample_cover.xlsx')
}
