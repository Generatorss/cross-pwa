import { db } from '@/db'

function firstFilled(...values: any[]): any {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

function extractNumber(v: any): string {
  const s = String(v ?? '')
  const m = s.match(/(\d+)\s*$/)
  return m ? m[1] : (s || '?')
}

/** "Объект 1" / "Стойка 3" / "Бокс 0" → имя как есть. */
function snapName(snap: any): string {
  return String(firstFilled(snap?.name, snap?.label, snap?.number, snap?.id) ?? '?')
}

/** Пара → "1.0-26" (требует резолва plint → box → rack). */
async function resolvePairLabelById(pairId: string, snap?: any): Promise<string> {
  const pair = snap || (await db.pairs.get(pairId))
  if (!pair) return `?${pairId.slice(-4)}`
  const plint = await db.plints.get(pair.plint)
  const box = plint ? await db.boxes.get(plint.box) : null
  const rack = box ? await db.racks.get(box.rack) : null
  const rackNum = extractNumber(firstFilled(rack?.number, rack?.name))
  const boxNum = extractNumber(firstFilled(box?.number, box?.name))
  const plintNum = parseInt(plint?.number, 10) || 0
  const globalNum = plintNum * 10 + Number(pair.pair_number || 0)
  return `${rackNum}.${boxNum}-${String(globalNum).padStart(2, '0')}`
}

/**
 * Резолвит сущность в человекочитаемое имя.
 * snapshot — before/after из change_log (используется для delete,
 * когда записи в Dexie уже нет).
 */
export async function resolveEntityName(
  entity: string,
  entityId: string,
  snapshot?: Record<string, any> | null
): Promise<string> {
  const snap = snapshot || null

  switch (entity) {
    case 'objects':
    case 'cabinets':
    case 'racks':
    case 'lines':
    case 'fault_types':
    case 'local_equipment':
      return snap ? snapName(snap) : (await db.table(entity).get(entityId) as any)?.name || entityId

    case 'boxes':
      return snap ? snapName(snap) : (await db.boxes.get(entityId) as any)?.number || entityId

    case 'plints': {
      const plint = snap || (await db.plints.get(entityId))
      return plint ? `Плинт ${plint.number}` : entityId
    }

    case 'pairs':
      return resolvePairLabelById(entityId, snap)

    case 'cables':
      return snap ? snapName(snap) : (await db.cables.get(entityId) as any)?.name || entityId

    case 'cores': {
      const core = snap || (await db.cores.get(entityId))
      if (!core) return entityId
      const cable = core.cable ? await db.cables.get(core.cable) : null
      return `Жила ${core.core_number}${cable ? ` (${(cable as any).name || cable.id})` : ''}`
    }

    case 'cross_connections': {
      const cc = snap || (await db.cross_connections.get(entityId))
      if (!cc) return entityId
      const fromLabel = cc.from_pair ? await resolvePairLabelById(cc.from_pair) : '?'
      return `${fromLabel} [${cc.wire || '?'}]`
    }

    case 'faults': {
      const f = snap || (await db.faults.get(entityId))
      if (!f) return entityId
      const ft = f.fault_type ? await db.fault_types.get(f.fault_type) : null
      return `${(ft as any)?.name || 'Неисправность'}${f.wire ? ` [${f.wire}]` : ''}`
    }

    default:
      return entityId
  }
}

/** Человеческое имя сущности для заголовков фильтров. */
export const ENTITY_LABELS: Record<string, string> = {
  objects: 'Объект',
  cabinets: 'Шкаф',
  racks: 'Стойка',
  boxes: 'Бокс',
  plints: 'Плинт',
  pairs: 'Пара',
  cables: 'Кабельная линия',
  cores: 'Жила',
  cross_connections: 'Кроссировка',
  local_equipment: 'Оборудование',
  lines: 'Линия',
  fault_types: 'Тип неисправности',
  faults: 'Неисправность',
}

export function entityLabel(entity: string): string {
  return ENTITY_LABELS[entity] || entity
}

/** Список всех сущностей (для фильтра «Тип сущности»). */
export const ALL_ENTITIES = Object.keys(ENTITY_LABELS)