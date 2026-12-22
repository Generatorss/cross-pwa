import Dexie, { type Table } from 'dexie'
import type {
  DbObject,
  Cabinet,
  Rack,
  Box,
  Plint,
  Pair,
  Cable,
  Core,
  CrossConnection,
  FaultType,
  Fault,
  LocalEquipment,
  SettingEntry,
  ChangeLogEntry,
  ChangeLogOp,
} from './types'

// Экспортируем типы, чтобы другие файлы могли импортировать их из '@/db'
export type { ChangeLogEntry, ChangeLogOp }

export type OutboxStatus = 'pending' | 'processing' | 'conflicted' | 'failed'
export type OutboxOperation = 'create' | 'update' | 'delete'

export interface OutboxItem {
  id?: number
  opId: string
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

export class CrossDB extends Dexie {
  objects!: Table<DbObject, string>
  cabinets!: Table<Cabinet, string>
  racks!: Table<Rack, string>
  boxes!: Table<Box, string>
  plints!: Table<Plint, string>
  pairs!: Table<Pair, string>
  cables!: Table<Cable, string>
  cores!: Table<Core, string>
  cross_connections!: Table<CrossConnection, string>
  local_equipment!: Table<LocalEquipment, string>
  outbox!: Table<OutboxItem, number>
  meta!: Table<{ key: string; value: any }>
  lines!: Table<Cable, string>
  fault_types!: Table<FaultType, string>
  faults!: Table<Fault, string>
  changeLog!: Table<ChangeLogEntry, string>
  settings!: Table<SettingEntry, string>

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
    this.version(6)
      .stores({
        outbox:
          '++id, &opId, collection, recordId, status, clientUpdatedAt, createdAt, [collection+recordId+status]',
      })
      .upgrade(async (tx) => {
        await tx.table('outbox').where('status').equals('synced').delete()
        await tx
          .table('outbox')
          .toCollection()
          .modify((item: any) => {
            item.opId ||= `legacy_${item.id}`
            item.deviceId ||= 'legacy-device'
            item.createdAt ||= item.clientUpdatedAt || new Date().toISOString()
            item.attempts ||= 0
            if (item.status === 'processing') item.status = 'pending'
          })
      })
    this.version(7).stores({
      changeLog: 'id, entity, entity_id, user_id, created, [entity+entity_id]',
    })
    this.version(8)
      .stores({
        cross_connections:
          'id, from_pair, wire, to_pair, to_equipment, to_cable, line_name, fault, updated, [from_pair+wire]',
      })
      .upgrade(async (tx) => {
        await tx.table('cross_connections').clear()
        await tx.table('outbox').where('collection').equals('cross_connections').delete()
      })
    this.version(9)
      .stores({
        cores: 'id, cable, core_number, from_pair, to_pair, updated, &[cable+core_number]',
      })
      .upgrade(async (tx) => {
        await tx.table('cores').clear()
        await tx.table('outbox').where('collection').equals('cores').delete()
      })
    // v10 — настройки (key-value), синхронизируется через общий outbox.
    // v10 — настройки (key-value), синхронизируется через общий outbox.
    this.version(10).stores({
      settings: 'id, &key, updated',
    })

    // v11 — кабельные линии: привязка концов к шкафам (from_cabinet, to_cabinet).
    this.version(11)
      .stores({
        cables: 'id, name, from_object, to_object, from_cabinet, to_cabinet, updated',
      })
      .upgrade(async (tx) => {
        // Автозаполнение: если в объекте ровно один шкаф — подставляем его.
        try {
          const cabinets = await tx.table('cabinets').toArray()
          const cables = await tx.table('cables').toArray()
          for (const cable of cables) {
            const updates: any = {}
            if (!cable.from_cabinet && cable.from_object) {
              const cabs = cabinets.filter((c: any) => c.object === cable.from_object)
              if (cabs.length === 1) updates.from_cabinet = cabs[0].id
            }
            if (!cable.to_cabinet && cable.to_object) {
              const cabs = cabinets.filter((c: any) => c.object === cable.to_object)
              if (cabs.length === 1) updates.to_cabinet = cabs[0].id
            }
            if (Object.keys(updates).length) {
              await tx.table('cables').update(cable.id, updates)
            }
          }
        } catch (e) {
          console.error('v11 migration:', e)
        }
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
            if ((await targetTable.count()) === 0) await targetTable.bulkPut(records)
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
