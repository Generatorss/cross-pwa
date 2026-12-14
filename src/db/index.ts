import Dexie, { type Table } from 'dexie'

export type OutboxStatus = 'pending' | 'processing' | 'conflicted' | 'failed'
export type OutboxOperation = 'create' | 'update' | 'delete'

export interface OutboxItem {
  id?: number
  /** Stable operation id. Kept across retries. */
  opId: string
  /** Stable installation id, used for diagnostics and conflict reports. */
  deviceId: string
  collection: string
  recordId: string
  operation: OutboxOperation
  payload: Record<string, any>
  clientUpdatedAt: string
  createdAt: string
  baseUpdated?: string
  attempts: number
  lastAttemptAt?: string
  lastError?: string
  status: OutboxStatus
}

// === change_log ===
export type ChangeLogOp = 'create' | 'update' | 'delete'

export interface ChangeLogEntry {
  id: string
  entity: string
  entity_id: string
  op: ChangeLogOp
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  user_id: string
  device_id: string
  comment?: string
  created?: string
}

export class CrossDB extends Dexie {
  objects!: Table<any>
  cabinets!: Table<any>
  racks!: Table<any>
  boxes!: Table<any>
  plints!: Table<any>
  pairs!: Table<any>
  cables!: Table<any>
  cores!: Table<any>
  cross_connections!: Table<any>
  local_equipment!: Table<any>
  outbox!: Table<OutboxItem, number>
  meta!: Table<{ key: string; value: any }>
  lines!: Table<any>
  fault_types!: Table<any>
  faults!: Table<any>
  changeLog!: Table<ChangeLogEntry, string>

  constructor(databaseName = 'CrossDB') {
    super(databaseName)
    this.version(4).stores({
      objects: 'id, name, updated',
      cabinets: 'id, object, name, updated',
      racks: 'id, cabinet, name, updated',
      boxes: 'id, rack, number, updated',
      plints: 'id, box, number, updated',
      pairs: 'id, plint, pair_number, line, cable_connected, updated',
      cables: 'id, name, from_object, to_object, updated',
      cores: 'id, cable, core_number, updated',
      cross_connections: 'id, from_pair, to_pair, line, updated',
      local_equipment: 'id, object, connected_pair, updated',
      lines: 'id, name, updated',
      fault_types: 'id, name, updated',
      faults: 'id, pair, wire, status, updated',
      outbox: '++id, collection, recordId, status, clientUpdatedAt',
      meta: 'key',
    })
    this.version(5).stores({
      faults: 'id, pair, wire, status, fault_type, updated',
    })
    this.version(6).stores({
      outbox: '++id, &opId, collection, recordId, status, clientUpdatedAt, createdAt, [collection+recordId+status]',
    }).upgrade(async (tx) => {
      // Preserve already queued work from v4/v5. Add retry metadata in place.
      await tx.table('outbox').where('status').equals('synced').delete()
      await tx.table('outbox').toCollection().modify((item: any) => {
        item.opId ||= `legacy_${item.id}`
        item.deviceId ||= 'legacy-device'
        item.createdAt ||= item.clientUpdatedAt || new Date().toISOString()
        item.attempts ||= 0
        if (item.status === 'processing') item.status = 'pending'
      })
    })
    // v7 — журнал изменений. Инкрементальная схема: только новая таблица.
    this.version(7).stores({
      changeLog: 'id, entity, entity_id, user_id, created, [entity+entity_id]',
    })
	// v8 — новая схема cross_connections (по жилам). Старые данные удаляются.
	this.version(8).stores({
		cross_connections: 'id, from_pair, wire, to_pair, to_equipment, to_cable, line_name, fault, updated, [from_pair+wire]',
	}).upgrade(async (tx) => {
		// Старую схему (from_pair, to_pair, line, updated) не конвертируем — чистим.
		await tx.table('cross_connections').clear()
		// Заодно снимаем зависшие операции синка по этой коллекции.
		await tx.table('outbox').where('collection').equals('cross_connections').delete()
		})
	// v9 — cores: привязка жил кабеля к парам плинтов на обоих концах.
	this.version(9).stores({
		cores: 'id, cable, core_number, from_pair, to_pair, updated, &[cable+core_number]',
	}).upgrade(async (tx) => {
		// Данных нет — чистим на всякий случай и снимаем зависшие операции синка.
		await tx.table('cores').clear()
		await tx.table('outbox').where('collection').equals('cores').delete()
		})
  }
}

// Each authenticated account gets a separate IndexedDB database. The legacy
// CrossDB database is imported once into the first account that opens it.
export let db = new CrossDB('CrossDB_guest')
let activeDatabaseName = 'CrossDB_guest'
let switchingDatabase: Promise<void> | null = null

export async function switchUserDatabase(userId: string | null | undefined): Promise<void> {
  const targetName = userId ? `CrossDB_user_${userId}` : 'CrossDB_guest'
  if (targetName === activeDatabaseName) return
  if (switchingDatabase) await switchingDatabase
  if (targetName === activeDatabaseName) return

  switchingDatabase = (async () => {
    const target = new CrossDB(targetName)
    await target.open()

    if (userId) {
      const legacy = new CrossDB('CrossDB')
      try {
        await legacy.open()
        let ownsLegacyData = false
        await legacy.transaction('rw', legacy.meta, async () => {
          const legacyOwner = await legacy.meta.get('owner_id')
          if (!legacyOwner) {
            await legacy.meta.add({ key: 'owner_id', value: userId })
            ownsLegacyData = true
          } else {
            ownsLegacyData = legacyOwner.value === userId
          }
        })
        const imported = await target.meta.get('legacy_import_done')
        if (!imported && ownsLegacyData) {
          for (const sourceTable of legacy.tables) {
            const records = await sourceTable.toArray()
            if (!records.length) continue
            const targetTable = target.table(sourceTable.name)
            if (await targetTable.count() === 0) await targetTable.bulkPut(records)
          }
        }
        if (!imported) await target.meta.put({ key: 'legacy_import_done', value: true })
      } finally {
        legacy.close()
      }
    }

    db.close()
    db = target
    activeDatabaseName = targetName
  })()

  try {
    await switchingDatabase
  } finally {
    switchingDatabase = null
  }
}