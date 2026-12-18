/** Пара плинта вмещает две жилы кабеля — контакты А и Б сверху. */
export const MAX_CORES_PER_PAIR = 2

export interface CableCoreStats {
  total: number
  connected: number
  free: number
  pairsFrom: number
  pairsTo: number
}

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
  const groups = new Map<string, {
    total: number
    connected: number
    pairsFrom: Set<string>
    pairsTo: Set<string>
  }>()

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
