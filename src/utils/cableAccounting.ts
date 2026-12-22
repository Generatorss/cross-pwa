/** Пара плинта вмещает две жилы кабеля — контакты А и Б сверху. */
export const MAX_CORES_PER_PAIR = 2

export interface CableCoreStats {
  total: number
  connected: number
  free: number
  pairsFrom: number
  pairsTo: number
}

export interface CoreGroupRow {
  key: string
  coreIds: string[]
  coreNumbers: number[]
  coreLetters: CoreLetter[]
  fromPair: string
  toPair: string
  broken: boolean
}

export type CoreLetter = 'А' | 'Б'

const EMPTY_CABLE_STATS: CableCoreStats = {
  total: 0,
  connected: 0,
  free: 0,
  pairsFrom: 0,
  pairsTo: 0,
}

export function emptyCableStats(): CableCoreStats {
  return { ...EMPTY_CABLE_STATS }
}

/** Загрузка пар: сколько жил (по всем кабелям) занимают верхние контакты пары. */
export function countPairLoads(cores: any[], excludeCoreId?: string | null): Map<string, number> {
  const loads = new Map<string, number>()
  for (const core of cores) {
    if (excludeCoreId && core.id === excludeCoreId) continue
    const pairIds = new Set<string>()
    if (core.from_pair) pairIds.add(core.from_pair)
    if (core.to_pair) pairIds.add(core.to_pair)
    for (const pairId of pairIds) {
      loads.set(pairId, (loads.get(pairId) || 0) + 1)
    }
  }
  return loads
}

/** Статистика по каждому кабелю: пары на концах «От»/«До» и группы жил. */
export function buildCableStatsByCable(cores: any[]): Record<string, CableCoreStats> {
  const groups = new Map<
    string,
    {
      total: number
      connected: number
      pairsFrom: Set<string>
      pairsTo: Set<string>
    }
  >()

  for (const core of cores) {
    if (!core.cable) continue
    let group = groups.get(core.cable)
    if (!group) {
      group = { total: 0, connected: 0, pairsFrom: new Set(), pairsTo: new Set() }
      groups.set(core.cable, group)
    }
    group.total++
    if (core.from_pair || core.to_pair) group.connected++
    if (core.from_pair) group.pairsFrom.add(core.from_pair)
    if (core.to_pair) group.pairsTo.add(core.to_pair)
  }

  const result: Record<string, CableCoreStats> = {}
  for (const [cableId, group] of groups) {
    result[cableId] = {
      total: group.total,
      connected: group.connected,
      free: group.total - group.connected,
      pairsFrom: group.pairsFrom.size,
      pairsTo: group.pairsTo.size,
    }
  }
  return result
}

/**
 * Группировка жил кабеля для таблицы: неразбитая пара (А и Б на одних и тех же
 * парах «От» и «К») — одна строка. Разбитая пара, жила с одним свободным
 * концом или лишняя жила на уже укомплектованной паре — отдельными строками.
 */
export function groupCoreRows(cores: any[]): CoreGroupRow[] {
  const sorted = [...cores].sort(
    (a, b) =>
      Number(a.core_number) - Number(b.core_number) || String(a.id).localeCompare(String(b.id))
  )
  const pairGroups = new Map<string, CoreGroupRow>()
  const rows: Array<{ row: CoreGroupRow; firstNum: number }> = []

  for (const core of sorted) {
    const fromPair = String(core.from_pair || '')
    const toPair = String(core.to_pair || '')
    const isWhole = !!fromPair && !!toPair && fromPair !== toPair
    const pairKey = isWhole ? `${fromPair}|${toPair}` : ''
    const existing = pairKey ? pairGroups.get(pairKey) : undefined

    if (existing && existing.coreIds.length < MAX_CORES_PER_PAIR) {
      existing.coreIds.push(core.id)
      existing.coreNumbers.push(Number(core.core_number))
      existing.coreLetters.push('Б')
      continue
    }

    const row: CoreGroupRow = {
      key: existing ? `core|${core.id}` : pairKey ? `pair|${pairKey}` : `core|${core.id}`,
      coreIds: [core.id],
      coreNumbers: [Number(core.core_number)],
      coreLetters: ['А'],
      fromPair,
      toPair,
      broken: !isWhole,
    }
    rows.push({ row, firstNum: Number(core.core_number) })
    if (isWhole && !existing) pairGroups.set(pairKey, row)
  }

  return rows.sort((a, b) => a.firstNum - b.firstNum).map((r) => r.row)
}
