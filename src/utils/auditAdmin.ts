import { db, type ChangeLogEntry } from '@/db'
import { pb, pbUrlMissing } from '@/api/pocketbase'
import { entityLabel } from './auditResolve'

export interface PeriodFilter {
  from: Date | null
  to: Date | null
}

export interface ArchiveOptions {
  json?: boolean
  csv?: boolean
}

export interface ClearProgress {
  total: number
  deleted: number
  failed: number
  phase: 'server' | 'local'
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function csvEscape(v: any): string {
  const s = v === null || v === undefined ? '' : String(v)
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function entriesToCsv(entries: ChangeLogEntry[]): string {
  const header = [
    'Дата',
    'Пользователь ID',
    'Email',
    'Операция',
    'Сущность (код)',
    'Сущность (название)',
    'ID сущности',
    'Было',
    'Стало',
    'ID записи',
  ]
  const lines = [header.join(';')]
  for (const e of entries) {
    lines.push(
      [
        e.created || '',
        e.user_id || '',
        e.user_email || '',
        e.op,
        e.entity,
        entityLabel(e.entity),
        e.entity_id,
        e.before ? JSON.stringify(e.before) : '',
        e.after ? JSON.stringify(e.after) : '',
        e.id,
      ]
        .map(csvEscape)
        .join(';')
    )
  }
  return lines.join('\r\n')
}

export async function archiveEntries(
  entries: ChangeLogEntry[],
  opts: ArchiveOptions
): Promise<string[]> {
  const files: string[] = []
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')

  if (opts.json) {
    const name = `audit_archive_${stamp}.json`
    const json = JSON.stringify(entries, null, 2)
    downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), name)
    files.push(name)
    await delay(400)
  }
  if (opts.csv) {
    const name = `audit_archive_${stamp}.csv`
    const csv = '\uFEFF' + entriesToCsv(entries)
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), name)
    files.push(name)
  }
  return files
}

export async function clearAuditPeriod(
  entries: ChangeLogEntry[],
  onProgress?: (p: ClearProgress) => void
): Promise<ClearProgress> {
  if (pbUrlMissing) throw new Error('VITE_PB_URL не задан — очистка на сервере невозможна')
  if (!pb.authStore.isValid) throw new Error('Требуется авторизация')
  if (pb.authStore.model?.role !== 'admin')
    throw new Error('Очистка доступна только администратору')
  if (!navigator.onLine) throw new Error('Требуется подключение к серверу для очистки журнала')

  const progress: ClearProgress = {
    total: entries.length,
    deleted: 0,
    failed: 0,
    phase: 'server',
  }
  onProgress?.({ ...progress })

  if (!entries.length) return progress

  // 1. Удаляем на сервере (по одной; 404 = уже нет = ок)
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    try {
      await pb.collection('change_log').delete(e.id)
      progress.deleted++
    } catch (err: any) {
      if (err?.status === 404) progress.deleted++
      else {
        progress.failed++
        console.error('delete failed:', e.id, err)
      }
    }
    if (onProgress && (i % 5 === 0 || i === entries.length - 1)) {
      onProgress({ ...progress })
    }
  }

  // 2. Удаляем локально
  progress.phase = 'local'
  onProgress?.({ ...progress })

  const ids = entries.map((e) => e.id)
  const idSet = new Set(ids)
  try {
    await db.changeLog.bulkDelete(ids)
  } catch (e) {
    console.error('local bulkDelete failed', e)
  }

  // 3. Убираем pending-операции из outbox по удалённым записям (чтобы не «воскресли»)
  try {
    const affectedOutbox = await db.outbox
      .where('collection')
      .equals('change_log')
      .filter((item) => idSet.has(item.recordId))
      .toArray()
    const outboxIds = affectedOutbox
      .map((i) => i.id)
      .filter((x): x is number => typeof x === 'number')
    if (outboxIds.length) await db.outbox.bulkDelete(outboxIds)
  } catch (e) {
    console.error('outbox cleanup failed', e)
  }

  return progress
}
