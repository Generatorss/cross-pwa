import {
  db,
  type OutboxItem,
  type OutboxOperation,
  type ChangeLogEntry,
  type ChangeLogOp,
} from '@/db'
import { generatePbId } from '@/utils/id'
import { pb } from '@/api/pocketbase'

const LOCAL_ONLY_FIELDS = new Set(['_serverUpdated'])

export function serverPayload<T extends Record<string, any>>(payload: T): Record<string, any> {
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !LOCAL_ONLY_FIELDS.has(key)))
}

async function getDeviceId(): Promise<string> {
  const saved = await db.meta.get('device_id')
  if (saved?.value) return String(saved.value)
  const value = generatePbId()
  await db.meta.put({ key: 'device_id', value })
  return value
}

async function getCurrentUserId(): Promise<string> {
  // 1) authStore — актуально на момент вызова (переживает перелогин)
  const fromAuth = pb.authStore.model?.id
  if (fromAuth) return String(fromAuth)

  // 2) fallback — из meta
  const saved = await db.meta.get('user_id')
  return saved?.value ? String(saved.value) : ''
}

function getCurrentUserEmail(): string {
  const email = pb.authStore.model?.email
  return email ? String(email) : ''
}

async function writeChangeLog(
  entity: string,
  entity_id: string,
  op: ChangeLogOp,
  before: Record<string, any> | null,
  after: Record<string, any> | null,
  now: string,
  comment?: string
) {
  const [userId, userEmail, deviceId] = await Promise.all([
    getCurrentUserId(),
    getCurrentUserEmail(),
    getDeviceId(),
  ])
  const entry: ChangeLogEntry = {
    id: generatePbId(),
    entity,
    entity_id,
    op,
    before,
    after,
    user_id: userId,
    user_email: userEmail, // ← NEW
    device_id: deviceId,
    ...(comment ? { comment } : {}),
  }
  await db.changeLog.put({ ...entry, created: now })
  await addOperation('change_log', entry.id, 'create', entry, now)
}

async function pendingFor(collection: string, recordId: string): Promise<OutboxItem[]> {
  return db.outbox
    .where('[collection+recordId+status]')
    .equals([collection, recordId, 'pending'])
    .toArray()
}

async function assertNoUnresolvedOperation(collection: string, recordId: string) {
  const unresolved = await db.outbox
    .where('collection')
    .equals(collection)
    .and(
      (item) =>
        item.recordId === recordId && (item.status === 'conflicted' || item.status === 'failed')
    )
    .first()
  if (unresolved) {
    throw new Error(
      `Для ${collection}/${recordId} есть неразрешённая операция (${unresolved.status}). Сначала разберите конфликт синхронизации.`
    )
  }
}

async function addOperation(
  collection: string,
  recordId: string,
  operation: OutboxOperation,
  payload: Record<string, any>,
  now: string,
  baseUpdated?: string
) {
  const deviceId = await getDeviceId()
  await db.outbox.add({
    opId: generatePbId(),
    deviceId,
    collection,
    recordId,
    operation,
    payload: serverPayload(payload),
    clientUpdatedAt: now,
    createdAt: now,
    baseUpdated,
    attempts: 0,
    status: 'pending',
  })
}

/** Coalesce queued writes for the same record while preserving the original server version. */
async function queueUpdate(
  collection: string,
  recordId: string,
  patch: Record<string, any>,
  now: string,
  baseUpdated?: string
) {
  await assertNoUnresolvedOperation(collection, recordId)
  const pending = await pendingFor(collection, recordId)
  const create = pending.find((item) => item.operation === 'create')
  if (create?.id) {
    await db.outbox.update(create.id, {
      payload: { ...create.payload, ...serverPayload(patch) },
      clientUpdatedAt: now,
      attempts: 0,
      lastError: '',
    })
    return
  }
  if (pending.some((item) => item.operation === 'delete')) {
    throw new Error(`Запись ${collection}/${recordId} уже поставлена в очередь на удаление.`)
  }

  const update = pending.find((item) => item.operation === 'update')
  if (update?.id) {
    await db.outbox.update(update.id, {
      payload: { ...update.payload, ...serverPayload(patch) },
      clientUpdatedAt: now,
      attempts: 0,
      lastError: '',
    })
    return
  }
  await addOperation(collection, recordId, 'update', patch, now, baseUpdated)
}

async function queueDelete(
  collection: string,
  recordId: string,
  now: string,
  baseUpdated?: string
) {
  await assertNoUnresolvedOperation(collection, recordId)
  const pending = await pendingFor(collection, recordId)
  // A local create that has never reached the server can be cancelled completely.
  if (pending.some((item) => item.operation === 'create')) {
    await db.outbox
      .where('[collection+recordId+status]')
      .equals([collection, recordId, 'pending'])
      .delete()
    return
  }
  await db.outbox
    .where('[collection+recordId+status]')
    .equals([collection, recordId, 'pending'])
    .delete()
  await addOperation(collection, recordId, 'delete', { id: recordId }, now, baseUpdated)
}

export async function saveCreate(
  collection: string,
  record: Record<string, any>,
  payload: Record<string, any>,
  now = new Date().toISOString()
) {
  const table = db.table(collection)
  await db.transaction('rw', table, db.outbox, db.meta, db.changeLog, async () => {
    await table.put(record)
    await addOperation(collection, record.id, 'create', payload, now)
    await writeChangeLog(collection, record.id, 'create', null, record, now)
  })
}

export async function saveBatchCreates(
  entries: Array<{ collection: string; record: Record<string, any>; payload: Record<string, any> }>,
  now = new Date().toISOString()
) {
  const tables = [...new Set(entries.map((entry) => db.table(entry.collection)))]
  await db.transaction('rw', [...tables, db.outbox, db.meta, db.changeLog], async () => {
    for (const entry of entries) {
      await db.table(entry.collection).put(entry.record)
      await addOperation(entry.collection, entry.record.id, 'create', entry.payload, now)
      await writeChangeLog(entry.collection, entry.record.id, 'create', null, entry.record, now)
    }
  })
}

export async function saveUpdate(
  collection: string,
  id: string,
  patch: Record<string, any>,
  now = new Date().toISOString()
) {
  const table = db.table(collection)
  await db.transaction('rw', table, db.outbox, db.meta, db.changeLog, async () => {
    const current = await table.get(id)
    if (!current) throw new Error(`Запись ${collection}/${id} не найдена локально`)
    const baseUpdated = current._serverUpdated || current.updated || undefined
    const after = { ...current, ...patch, updated: now }
    await table.update(id, { ...patch, updated: now })
    await queueUpdate(collection, id, patch, now, baseUpdated)
    await writeChangeLog(collection, id, 'update', current, after, now)
  })
}

export async function saveDelete(collection: string, id: string, now = new Date().toISOString()) {
  const table = db.table(collection)
  await db.transaction('rw', table, db.outbox, db.meta, db.changeLog, async () => {
    const current = await table.get(id)
    const baseUpdated = current?._serverUpdated || current?.updated || undefined
    const hadPendingCreate = current
      ? (await pendingFor(collection, id)).some((item) => item.operation === 'create')
      : false
    await table.delete(id)
    await queueDelete(collection, id, now, baseUpdated)
    // Если запись создавалась локально и никогда не уходила на сервер — delete
    // в аудит не пишем: на сервере её не было.
    if (current && !hadPendingCreate) {
      await writeChangeLog(collection, id, 'delete', current, null, now)
    }
  })
}

export async function countUnsynced(): Promise<number> {
  return db.outbox.where('status').anyOf('pending', 'processing', 'conflicted', 'failed').count()
}
