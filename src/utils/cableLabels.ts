import { db } from '@/db'
import { boxShortLabel } from '@/utils/labels'
import { resolvePairContext } from '@/utils/resolve'

/** Короткая метка пары: «Бокс-07». */
export async function resolvePairLabel(pairId: string): Promise<string> {
  if (!pairId) return ''
  const pair = await db.pairs.get(pairId)
  if (!pair) return `?${pairId.slice(-4)}`
  const plint = await db.plints.get(pair.plint)
  const box = plint ? await db.boxes.get(plint.box) : null
  const rack = box ? await db.racks.get(box.rack) : null
  const globalNum = Number(pair.pair_number || 0)
  return `${boxShortLabel(rack, box)}-${String(globalNum).padStart(2, '0')}`
}

/** Расположение пары: «Объект / Шкаф». */
export async function resolvePairLocation(pairId: string): Promise<string> {
  if (!pairId) return ''
  try {
    const ctx = await resolvePairContext(pairId)
    if (!ctx) return ''
    const parts: string[] = []
    if (ctx.object?.name) parts.push(ctx.object.name)
    if (ctx.cabinet?.name) parts.push(ctx.cabinet.name)
    return parts.join(' / ')
  } catch {
    return ''
  }
}