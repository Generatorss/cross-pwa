import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import Dexie from 'dexie'
import { CrossDB } from './index'

const V4 = {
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
}
const V6_OUTBOX =
  '++id, &opId, collection, recordId, status, clientUpdatedAt, createdAt, [collection+recordId+status]'
const V8_CROSS =
  'id, from_pair, wire, to_pair, to_equipment, to_cable, line_name, fault, updated, [from_pair+wire]'

const TS = '2026-01-01T00:00:00.000Z'
let seq = 0
const nextName = () => `upgrade-test-${++seq}`

function legacyDb(name: string, maxVersion: 7 | 8) {
  const d = new Dexie(name)
  d.version(4).stores(V4)
  d.version(5).stores({ faults: 'id, pair, wire, status, fault_type, updated' })
  d.version(6).stores({ outbox: V6_OUTBOX })
  d.version(7).stores({
    changeLog: 'id, entity, entity_id, user_id, created, [entity+entity_id]',
  })
  if (maxVersion === 8) d.version(8).stores({ cross_connections: V8_CROSS })
  return d
}

const core = (id: string, num: number) => ({
  id,
  cable: 'K1',
  core_number: num,
  from_pair: '',
  to_pair: '',
  updated: TS,
})

const pending = (opId: string, collection: string, recordId: string) => ({
  opId,
  deviceId: 'dev',
  collection,
  recordId,
  operation: 'create',
  payload: {},
  clientUpdatedAt: TS,
  createdAt: TS,
  attempts: 0,
  status: 'pending',
})

describe('апгрейд локальной БД: данные не теряются', () => {
  it('с v7 сохраняет жилы, кросс-коннекты и очередь outbox', async () => {
    const name = nextName()
    const old = legacyDb(name, 7)
    await old.open()
    await old.table('cores').bulkAdd([core('c1', 1), core('c2', 2)])
    await old
      .table('cross_connections')
      .bulkAdd([{ id: 'x1', from_pair: 'P1', to_pair: 'P2', line: 'L1', updated: TS }])
    await old
      .table('outbox')
      .bulkAdd([pending('op1', 'cores', 'c1'), pending('op2', 'cross_connections', 'x1')])
    old.close()

    const db = new CrossDB(name)
    await db.open()

    expect(await db.cores.count()).toBe(2)
    expect(await db.cross_connections.count()).toBe(1)
    expect(await db.outbox.where('collection').equals('cores').count()).toBe(1)
    expect(await db.outbox.where('collection').equals('cross_connections').count()).toBe(1)
    db.close()
  })

  it('с v7 при дубликатах открывает БД и сохраняет удалённое в meta', async () => {
    const name = nextName()
    const old = legacyDb(name, 7)
    await old.open()
    await old.table('cores').bulkAdd([core('c1', 1), core('c2', 1), core('c3', 2)])
    await old.table('outbox').bulkAdd([pending('op1', 'cores', 'c1')])
    old.close()

    const db = new CrossDB(name)
    await db.open()

    expect(await db.cores.count()).toBe(2)
    const backup = await db.meta.get('backup_cores_before_v9')
    expect(backup).toBeDefined()
    expect(backup?.value).toHaveLength(1)
    expect(await db.outbox.where('collection').equals('cores').count()).toBe(1)
    db.close()
  })

  it('с v8 при дубликатах тоже открывает БД без ConstraintError', async () => {
    const name = nextName()
    const old = legacyDb(name, 8)
    await old.open()
    await old.table('cores').bulkAdd([core('c1', 1), core('c2', 1)])
    old.close()

    const db = new CrossDB(name)
    await db.open()

    expect(await db.cores.count()).toBe(1)
    db.close()
  })

  it('с v7 переносит pair_number в display_number и вычисляет local_index', async () => {
    const name = nextName()
    const old = legacyDb(name, 7)
    await old.open()
    await old.table('pairs').bulkAdd([
      { id: 'p0', plint: 'pl1', pair_number: 0, updated: TS },
      { id: 'p14', plint: 'pl2', pair_number: 14, updated: TS },
    ])
    old.close()

    const db = new CrossDB(name)
    await db.open()

    const p0 = await db.pairs.get('p0')
    expect(p0?.display_number).toBe(0)
    expect(p0?.local_index).toBe(1)
    expect(p0?.pair_number).toBe(0)

    const p14 = await db.pairs.get('p14')
    expect(p14?.display_number).toBe(14)
    expect(p14?.local_index).toBe(5)
    expect(p14?.pair_number).toBe(14)
    db.close()
  })

  it('новая БД создаётся без ошибок', async () => {
    const db = new CrossDB(nextName())
    await db.open()
    expect(await db.cores.count()).toBe(0)
    expect(db.verno).toBe(13)
    expect(await db.events.count()).toBe(0)
    db.close()
  })
})
