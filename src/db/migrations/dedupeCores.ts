export interface CoreLike {
  id: string
  cable?: string
  core_number?: number | string
  from_pair?: string
  to_pair?: string
  updated?: string
}

/**
 * Ключ уникального индекса &[cable+core_number].
 * null — запись не попадёт в индекс (нет ключа), конфликт невозможен.
 * Тип сохраняется: '3' и 3 — разные ключи IndexedDB.
 */
function indexKey(core: CoreLike): string | null {
  const cable = core.cable
  const num = core.core_number
  if (cable === undefined || cable === null) return null
  if (num === undefined || num === null) return null
  if (typeof num === 'number' && !Number.isFinite(num)) return null
  return JSON.stringify([cable, num])
}

function richness(core: CoreLike): number {
  return (core.from_pair ? 1 : 0) + (core.to_pair ? 1 : 0)
}

/** true — если a предпочтительнее b. Детерминировано при любом порядке входа. */
function prefers(a: CoreLike, b: CoreLike): boolean {
  const ra = richness(a)
  const rb = richness(b)
  if (ra !== rb) return ra > rb
  const ua = a.updated || ''
  const ub = b.updated || ''
  if (ua !== ub) return ua > ub
  return String(a.id) < String(b.id)
}

/**
 * Оставляет по одной жиле на (cable, core_number): сначала ту, у которой
 * заполнены пары, затем более свежую, затем с меньшим id.
 * Остальные возвращает как duplicates — их сохраняют в бэкап, а не теряют.
 */
export function dedupeCores<T extends CoreLike>(cores: T[]): { keep: T[]; duplicates: T[] } {
  const winners = new Map<string, T>()
  const unindexed: T[] = []
  const duplicates: T[] = []

  for (const core of cores) {
    const key = indexKey(core)
    if (key === null) {
      unindexed.push(core)
      continue
    }
    const current = winners.get(key)
    if (!current) {
      winners.set(key, core)
      continue
    }
    if (prefers(core, current)) {
      winners.set(key, core)
      duplicates.push(current)
    } else {
      duplicates.push(core)
    }
  }

  return { keep: [...winners.values(), ...unindexed], duplicates }
}