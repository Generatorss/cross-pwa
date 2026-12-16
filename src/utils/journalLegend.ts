import { db } from '@/db'
import { boxShortLabel } from './journalData'

export interface LegendBoxPart {
  label: string   // "0.1"
  range: string   // "20-49"
}

export interface LegendEntry {
  sourceRange: string    // "00-29"
  objectName: string
  cabinetName: string
  boxes: LegendBoxPart[]
}

export function compressRanges(nums: number[]): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b)
  if (!sorted.length) return ''
  const parts: string[] = []
  let start = sorted[0], end = sorted[0]
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) end = sorted[i]
    else { parts.push(fmtRange(start, end)); start = end = sorted[i] }
  }
  parts.push(fmtRange(start, end))
  return parts.join(', ')
}

function fmtRange(start: number, end: number): string {
  const a = String(start).padStart(2, '0')
  if (start === end) return a
  const b = String(end).padStart(2, '0')
  return `${a}-${b}`
}

export async function buildLegendEntries(boxId: string): Promise<LegendEntry[]> {
  const plints: any[] = await db.plints.where('box').equals(boxId).toArray()
  const plintIds = plints.map(p => p.id)
  const pairs: any[] = plintIds.length ? await db.pairs.where('plint').anyOf(plintIds).toArray() : []
  const pairIds = pairs.map(p => p.id)
  if (!pairIds.length) return []

  const pairIdSet = new Set<string>(pairIds)
  const plintNumById = new Map<string, number>(plints.map(p => [p.id, parseInt(p.number, 10) || 0]))
  const pairNumById = new Map<string, number>(
    pairs.map(p => [p.id, (plintNumById.get(p.plint) ?? 0) * 10 + (Number(p.pair_number) || 0)])
  )

  const coresByFrom: any[] = await db.cores.where('from_pair').anyOf(pairIds).toArray()
  const coresByTo: any[] = await db.cores.where('to_pair').anyOf(pairIds).toArray()
  const coreMap = new Map<string, any>()
  for (const c of [...coresByFrom, ...coresByTo]) coreMap.set(c.id, c)
  const cores = Array.from(coreMap.values())

  // Dedupe by (sourceNum, targetPairId)
  const connMap = new Map<string, { sourceNum: number; targetPairId: string }>()
  for (const c of cores) {
    let srcPairId: string | null = null
    let dstPairId: string | null = null
    if (pairIdSet.has(c.from_pair) && c.to_pair && !pairIdSet.has(c.to_pair)) {
      srcPairId = c.from_pair
      dstPairId = c.to_pair
    } else if (pairIdSet.has(c.to_pair) && c.from_pair && !pairIdSet.has(c.from_pair)) {
      srcPairId = c.to_pair
      dstPairId = c.from_pair
    }
    if (!srcPairId || !dstPairId) continue
    const srcNum = pairNumById.get(srcPairId)!
    const key = `${srcNum}|${dstPairId}`
    if (!connMap.has(key)) connMap.set(key, { sourceNum: srcNum, targetPairId: dstPairId })
  }
  if (!connMap.size) return []

  // Resolve targets
  const targetPairIds = Array.from(new Set(Array.from(connMap.values()).map(c => c.targetPairId)))
  const targetPairs: any[] = await db.pairs.where('id').anyOf(targetPairIds).toArray()
  const targetPairById = new Map<string, any>(targetPairs.map(p => [p.id, p]))

  const targetPlintIds = Array.from(new Set(targetPairs.map(p => p.plint)))
  const targetPlints: any[] = await db.plints.where('id').anyOf(targetPlintIds).toArray()
  const targetPlintById = new Map<string, any>(targetPlints.map(p => [p.id, p]))

  const targetBoxIds = Array.from(new Set(targetPlints.map(p => p.box)))
  const targetBoxes: any[] = await db.boxes.where('id').anyOf(targetBoxIds).toArray()
  const targetBoxById = new Map<string, any>(targetBoxes.map(b => [b.id, b]))

  const targetRackIds = Array.from(new Set(targetBoxes.map(b => b.rack)))
  const targetRacks: any[] = await db.racks.where('id').anyOf(targetRackIds).toArray()
  const targetRackById = new Map<string, any>(targetRacks.map(r => [r.id, r]))

  const targetCabinetIds = Array.from(new Set(targetRacks.map(r => r.cabinet)))
  const targetCabinets: any[] = await db.cabinets.where('id').anyOf(targetCabinetIds).toArray()
  const targetCabinetById = new Map<string, any>(targetCabinets.map(c => [c.id, c]))

  const targetObjectIds = Array.from(new Set(targetCabinets.map(c => c.object)))
  const targetObjects: any[] = await db.objects.where('id').anyOf(targetObjectIds).toArray()
  const targetObjectById = new Map<string, any>(targetObjects.map(o => [o.id, o]))

  interface ConnDetail {
    sourceNum: number
    targetNum: number
    targetBoxId: string
    targetBoxLabel: string
    targetObjectId: string
    targetObjectName: string
    targetCabinetId: string
    targetCabinetName: string
  }
  const connDetails: ConnDetail[] = []
  for (const c of connMap.values()) {
    const tp = targetPairById.get(c.targetPairId)
    if (!tp) continue
    const plint = targetPlintById.get(tp.plint)
    if (!plint) continue
    const box = targetBoxById.get(plint.box)
    if (!box) continue
    const rack = targetRackById.get(box.rack)
    if (!rack) continue
    const cabinet = targetCabinetById.get(rack.cabinet)
    if (!cabinet) continue
    const object = targetObjectById.get(cabinet.object)
    if (!object) continue

    const plintNum = parseInt(plint.number, 10) || 0
    const targetNum = plintNum * 10 + (Number(tp.pair_number) || 0)
    const label = boxShortLabel(rack, box)

    connDetails.push({
      sourceNum: c.sourceNum,
      targetNum,
      targetBoxId: box.id,
      targetBoxLabel: label,
      targetObjectId: object.id,
      targetObjectName: object.name || '?',
      targetCabinetId: cabinet.id,
      targetCabinetName: cabinet.name || '?',
    })
  }

  // Group by (object, cabinet)
  const groupMap = new Map<string, ConnDetail[]>()
  for (const c of connDetails) {
    const key = `${c.targetObjectId}|${c.targetCabinetId}`
    const list = groupMap.get(key) || []
    list.push(c)
    groupMap.set(key, list)
  }

  const entries: LegendEntry[] = []
  for (const conns of groupMap.values()) {
    const sourceRange = compressRanges(conns.map(c => c.sourceNum))

    const boxMap = new Map<string, { label: string; nums: number[] }>()
    for (const c of conns) {
      if (!boxMap.has(c.targetBoxId)) boxMap.set(c.targetBoxId, { label: c.targetBoxLabel, nums: [] })
      boxMap.get(c.targetBoxId)!.nums.push(c.targetNum)
    }
    const boxes: LegendBoxPart[] = Array.from(boxMap.values())
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
      .map(b => ({ label: b.label, range: compressRanges(b.nums) }))

    entries.push({
      sourceRange,
      objectName: conns[0].targetObjectName,
      cabinetName: conns[0].targetCabinetName,
      boxes,
    })
  }

  // Sort entries by source range start
  entries.sort((a, b) => {
    const aStart = parseInt(a.sourceRange.split(/[-,]/)[0], 10) || 0
    const bStart = parseInt(b.sourceRange.split(/[-,]/)[0], 10) || 0
    return aStart - bStart
  })

  return entries
}

export function formatLegendEntries(entries: LegendEntry[], arrow = '→'): string {
  return entries.map(e => {
    const boxes = e.boxes.map(b => `Бокс ${b.label} (${b.range})`).join(', ')
    return `${e.sourceRange} ${arrow} ${e.objectName}, ${e.cabinetName}, ${boxes};`
  }).join(' ')
}