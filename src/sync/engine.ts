import { pb, pbUrlMissing } from '@/api/pocketbase'
import { db, type OutboxItem } from '@/db'
import { generatePbId } from '@/utils/id'
import { serverPayload } from '@/utils/outbox'

export interface SyncResult {
  synced: number
  failed: number
  conflicted: number
}

function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    const sorted: Record<string, any> = {}
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key])
    }
    return sorted
  }
  return value
}

function canonicalJson(value: any): string {
  return JSON.stringify(canonicalize(value))
}

function samePayload(record: Record<string, any>, payload: Record<string, any>): boolean {
  return Object.entries(payload).every(([key, value]) => {
    const actual = record[key]
    if (
      (actual === '' || actual === null || actual === undefined) &&
      (value === '' || value === null || value === undefined)
    ) return true
    return canonicalJson(actual) === canonicalJson(value)
  })
}

/** Имена коллекций PocketBase → имена таблиц Dexie. */
function dexieTableName(collection: string): string {
  return collection === 'change_log' ? 'changeLog' : collection
}

function dexieTable(collection: string) {
  return db.table(dexieTableName(collection))
}

async function markAttempt(item: OutboxItem, error: unknown, status: OutboxItem['status'] = 'pending') {
  const message = error instanceof Error ? error.message : String((error as any)?.message || error)
  await db.outbox.update(item.id!, {
    status,
    attempts: (item.attempts || 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    lastError: message,
  })
}

async function markSynced(item: OutboxItem, serverRecord?: Record<string, any>) {
  const tbl = dexieTable(item.collection)
  await db.transaction('rw', db.outbox, tbl, async () => {
    if (serverRecord && item.operation !== 'delete') {
      const local = await tbl.get(item.recordId)
      if (local) {
        await tbl.put({
          ...local,
          _serverUpdated: serverRecord.updated || local._serverUpdated || null,
        })
      }
      const laterOperations = await db.outbox
        .where('[collection+recordId+status]')
        .equals([item.collection, item.recordId, 'pending'])
        .toArray()
      for (const later of laterOperations) {
        await db.outbox.update(later.id!, { baseUpdated: serverRecord.updated || later.baseUpdated })
      }
    }
    await db.outbox.delete(item.id!)
  })
}

async function getRemote(collection: string, id: string): Promise<Record<string, any> | null> {
  try {
    return await pb.collection(collection).getOne(id)
  } catch (error: any) {
    if (error?.status === 404) return null
    throw error
  }
}

async function pushOne(item: OutboxItem): Promise<'synced' | 'failed' | 'conflicted'> {
  const collection = pb.collection(item.collection)
  try {
    if (item.operation === 'create') {
      try {
        const created = await collection.create(item.payload)
        await markSynced(item, created)
        return 'synced'
      } catch (error: any) {
        // If the request timed out after the server committed it, retry by stable record ID.
        // The deterministic PocketBase record ID makes create retries idempotent.
        if (error?.status === 400 || error?.status === 409) {
          const existing = await getRemote(item.collection, item.recordId)
          if (existing && samePayload(existing, item.payload)) {
            await markSynced(item, existing)
            return 'synced'
          }
          if (existing) {
            await markAttempt(item, new Error('Запись с таким ID уже существует, но её содержимое отличается.'), 'conflicted')
            return 'conflicted'
          }
        }
        throw error
      }
    }

    if (item.operation === 'update') {
      const remote = await getRemote(item.collection, item.recordId)
      if (!remote) {
        await markAttempt(item, new Error('Запись отсутствует на сервере; обновление невозможно.'), 'conflicted')
        return 'conflicted'
      }
      if (item.baseUpdated && remote.updated !== item.baseUpdated) {
        // An identical remote payload means a previous attempt committed but its ack was lost.
        if (samePayload(remote, item.payload)) {
          await markSynced(item, remote)
          return 'synced'
        }
        await markAttempt(item, new Error('Конфликт: запись на сервере изменилась после загрузки.'), 'conflicted')
        return 'conflicted'
      }
      const updated = await collection.update(item.recordId, item.payload)
      await markSynced(item, updated)
      return 'synced'
    }

    if (item.operation === 'delete') {
      try {
        await collection.delete(item.recordId)
      } catch (error: any) {
        if (error?.status !== 404) throw error
      }
      await markSynced(item)
      return 'synced'
    }

    await markAttempt(item, new Error(`Неизвестная операция: ${(item as any).operation}`), 'failed')
    return 'failed'
  } catch (error: any) {
    // Permission and validation errors will not become successful by retrying unchanged data.
    const permanent = error?.status === 403 || error?.status === 401 || error?.status === 400
    await markAttempt(item, error, permanent ? 'failed' : 'pending')
    console.error(`push failed [${item.collection}/${item.operation}]`, error, item)
    return 'failed'
  }
}

export async function pushOutbox(): Promise<SyncResult> {
  const pending = await db.outbox.where('status').equals('pending').sortBy('id')
  let synced = 0
  let retryableFailed = 0

  // Keep insertion order: parent records are queued before their children.
  for (const item of pending) {
    await db.outbox.update(item.id!, { status: 'processing', lastAttemptAt: new Date().toISOString() })
    const result = await pushOne({ ...item, status: 'processing' })
    if (result === 'synced') synced++
    else if (result === 'failed') {
      const current = await db.outbox.get(item.id!)
      if (current?.status === 'pending') retryableFailed++
    }
  }
  const failed = retryableFailed + await db.outbox.where('status').equals('failed').count()
  const conflicted = await db.outbox.where('status').equals('conflicted').count()
  return { synced, failed, conflicted }
}

export async function pullChanges(collection: string, checkpointKey: string): Promise<number> {
  const serverRecords = await pb.collection(collection).getFullList()
  const serverIds = new Set(serverRecords.map((record: any) => record.id))
  const queued = await db.outbox
    .where('collection').equals(collection)
    .toArray()
  const queuedById = new Map<string, OutboxItem[]>()
  for (const item of queued) {
    const group = queuedById.get(item.recordId) || []
    group.push(item)
    queuedById.set(item.recordId, group)
  }

  const tbl = db.table(collection)
  await db.transaction('rw', tbl, db.outbox, db.meta, async () => {
    for (const record of serverRecords) {
      const localOperations = queuedById.get(record.id) || []
      const local = await tbl.get(record.id)
      if (localOperations.length) {
        const update = localOperations.find((item) => item.operation === 'update' && item.status === 'pending')
        if (update?.baseUpdated && record.updated !== update.baseUpdated && !samePayload(record, update.payload)) {
          await db.outbox.update(update.id!, {
            status: 'conflicted',
            lastError: 'Конфликт обнаружен при загрузке: серверная запись изменилась.',
          })
        }
        // Never overwrite local pending/failed/conflicted work with a server snapshot.
        continue
      }
      await tbl.put({ ...record, _serverUpdated: record.updated || null })
    }

    const localRecords = await tbl.toArray()
    for (const local of localRecords) {
      if (!serverIds.has(local.id) && !queuedById.has(local.id)) {
        await tbl.delete(local.id)
      }
    }
    await db.meta.put({ key: checkpointKey, value: new Date().toISOString() })
  })

  return serverRecords.length
}

/**
 * Журнал изменений — append-only. Обычная полная сверка с удалением
 * локальных сирот здесь недопустима: запись, которая ещё не уехала на
 * сервер, не должна пропасть при следующем pull. Только upsert, без delete.
 */
export async function pullChangeLog(): Promise<number> {
  const serverRecords = await pb.collection('change_log').getFullList()
  const queuedIds = new Set(
    (await db.outbox.where('collection').equals('change_log').toArray())
      .map((item) => item.recordId)
  )
  await db.transaction('rw', db.changeLog, async () => {
    for (const record of serverRecords) {
      // Не трогаем локальные записи, у которых ещё висит операция синхронизации.
      if (queuedIds.has(record.id)) continue
      const existing = await db.changeLog.get(record.id)
      // Append-only: если уже есть — не перезаписываем.
      if (existing) continue
      await db.changeLog.put(record as any)
    }
  })
  return serverRecords.length
}

let syncRunning = false

export function isSyncRunning(): boolean {
  return syncRunning
}

const COLLECTIONS = [
  'objects', 'cabinets', 'racks', 'boxes', 'plints', 'pairs',
  'cables', 'cores', 'cross_connections', 'local_equipment',
  'lines', 'fault_types', 'faults',
] as const

export async function syncAll(): Promise<{ pushed: number; pulled: number; failed: number; conflicted: number }> {
  if (syncRunning) throw new Error('Синхронизация уже выполняется.')
  syncRunning = true
  try {
    if (pbUrlMissing) {
      throw new Error('VITE_PB_URL не задан — укажите адрес PocketBase в .env (см. .env.example)')
    }
    if (!pb.authStore.isValid) {
      throw new Error('Требуется авторизация')
    }

    // Recover operations left in processing if the previous page/session was interrupted.
    await db.outbox.where('status').equals('processing').modify({ status: 'pending' })
    const pushResult = await pushOutbox()
    let pulled = 0
    let pullFailed = 0
    for (const collection of COLLECTIONS) {
      try {
        pulled += await pullChanges(collection, `sync_${collection}`)
      } catch (error) {
        console.error(`pull failed for ${collection}`, error)
        pullFailed++
      }
    }

    // Журнал изменений — отдельно, append-only, без сверки с удалением.
    try {
      pulled += await pullChangeLog()
    } catch (error) {
      console.error('pull change_log failed', error)
      pullFailed++
    }

    return {
      pushed: pushResult.synced,
      pulled,
      failed: pushResult.failed + pullFailed,
      conflicted: await db.outbox.where('status').equals('conflicted').count(),
    }
  } finally {
    syncRunning = false
  }
}

export async function listSyncIssues(): Promise<OutboxItem[]> {
  const conflicted = await db.outbox.where('status').equals('conflicted').toArray()
  const failed = await db.outbox.where('status').equals('failed').toArray()
  const retrying = await db.outbox.where('status').equals('pending').filter((item) => item.attempts > 0 && !!item.lastError).toArray()
  return [...conflicted, ...failed, ...retrying].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * Resolve a conflict explicitly. No local or remote version is discarded
 * without a deliberate user choice.
 */
export async function resolveSyncIssue(
  outboxId: number,
  choice: 'accept-server' | 'keep-local' | 'retry'
): Promise<void> {
  const item = await db.outbox.get(outboxId)
  if (!item) throw new Error('Операция синхронизации уже отсутствует.')
  const table = dexieTable(item.collection)

  if (choice === 'retry') {
    await db.outbox.update(outboxId, {
      status: 'pending',
      attempts: 0,
      lastError: '',
    })
    return
  }

  const remote = await getRemote(item.collection, item.recordId)
  if (choice === 'accept-server') {
    await db.transaction('rw', table, db.outbox, async () => {
      if (remote) await table.put({ ...remote, _serverUpdated: remote.updated || null })
      else await table.delete(item.recordId)
      await db.outbox.delete(outboxId)
    })
    return
  }

  const local = await table.get(item.recordId)
  if (!local) throw new Error('Локальная версия записи отсутствует; сохранить её на сервер невозможно.')

  const now = new Date().toISOString()
  const device = item.deviceId || 'unknown-device'
  let operation = item.operation
  let payload = item.payload
  let baseUpdated = remote?.updated

  if (operation === 'create' && remote) {
    operation = 'update'
    payload = serverPayload({ ...local, id: item.recordId, created: undefined, updated: undefined })
  } else if (operation === 'update' && !remote) {
    operation = 'create'
    payload = serverPayload({ ...local, id: item.recordId, created: undefined, updated: undefined })
    baseUpdated = undefined
  } else if (operation === 'delete' && !remote) {
    await db.transaction('rw', table, db.outbox, async () => {
      await table.delete(item.recordId)
      await db.outbox.delete(outboxId)
    })
    return
  }

  await db.transaction('rw', table, db.outbox, async () => {
    await db.outbox.update(outboxId, {
      opId: generatePbId(),
      operation,
      payload,
      baseUpdated,
      deviceId: device,
      clientUpdatedAt: now,
      status: 'pending',
      attempts: 0,
      lastError: '',
    })
  })
}