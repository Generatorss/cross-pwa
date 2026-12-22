import { db } from '@/db'
import { boxShortLabel } from './labels'

export interface LegendLink {
  sourceStart: number
  sourceEnd: number
  targetStart: number
  targetEnd: number
  objectId: string
  objectName: string
  cabinetId: string
  cabinetName: string
  boxId: string
  boxLabel: string
}

export function fmtRange(start: number, end: number): string {
  const a = String(start).padStart(2, '0')
  if (start === end) return a
  const b = String(end).padStart(2, '0')
  return `${a}-${b}`
}

export async function buildLegendLinks(boxId: string): Promise<LegendLink[]> {
  const plints: any[] = await db.plints.where('box').equals(boxId).toArray()
  const plintIds = plints.map((p) => p.id)
  const pairs: any[] = plintIds.length
    ? await db.pairs.where('plint').anyOf(plintIds).toArray()
    : []
  const pairIds = pairs.map((p) => p.id)
  if (!pairIds.length) return []

  const pairIdSet = new Set<string>(pairIds)
  const pairNumById = new Map<string, number>(pairs.map((p) => [p.id, Number(p.pair_number) || 0]))

  const coresByFrom: any[] = await db.cores.where('from_pair').anyOf(pairIds).toArray()
  const coresByTo: any[] = await db.cores.where('to_pair').anyOf(pairIds).toArray()
  const coreMap = new Map<string, any>()
  for (const c of [...coresByFrom, ...coresByTo]) coreMap.set(c.id, c)
  const cores = Array.from(coreMap.values())

  // Dedupe by (sourceNum, targetPairId) — две жилы одной пары кабеля схлопываются в одну запись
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

  const targetPairIds = Array.from(new Set(Array.from(connMap.values()).map((c) => c.targetPairId)))
  const targetPairs: any[] = await db.pairs.where('id').anyOf(targetPairIds).toArray()
  const targetPairById = new Map<string, any>(targetPairs.map((p) => [p.id, p]))

  const targetPlintIds = Array.from(new Set(targetPairs.map((p) => p.plint)))
  const targetPlints: any[] = await db.plints.where('id').anyOf(targetPlintIds).toArray()
  const targetPlintById = new Map<string, any>(targetPlints.map((p) => [p.id, p]))

  const targetBoxIds = Array.from(new Set(targetPlints.map((p) => p.box)))
  const targetBoxes: any[] = await db.boxes.where('id').anyOf(targetBoxIds).toArray()
  const targetBoxById = new Map<string, any>(targetBoxes.map((b) => [b.id, b]))

  const targetRackIds = Array.from(new Set(targetBoxes.map((b) => b.rack)))
  const targetRacks: any[] = await db.racks.where('id').anyOf(targetRackIds).toArray()
  const targetRackById = new Map<string, any>(targetRacks.map((r) => [r.id, r]))

  const targetCabinetIds = Array.from(new Set(targetRacks.map((r) => r.cabinet)))
  const targetCabinets: any[] = await db.cabinets.where('id').anyOf(targetCabinetIds).toArray()
  const targetCabinetById = new Map<string, any>(targetCabinets.map((c) => [c.id, c]))

  const targetObjectIds = Array.from(new Set(targetCabinets.map((c) => c.object)))
  const targetObjects: any[] = await db.objects.where('id').anyOf(targetObjectIds).toArray()
  const targetObjectById = new Map<string, any>(targetObjects.map((o) => [o.id, o]))

  interface Conn {
    sourceNum: number
    targetNum: number
    targetBoxId: string
    targetBoxLabel: string
    targetObjectId: string
    targetObjectName: string
    targetCabinetId: string
    targetCabinetName: string
  }
  const conns: Conn[] = []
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

    const targetNum = Number(tp.pair_number) || 0

    conns.push({
      sourceNum: c.sourceNum,
      targetNum,
      targetBoxId: box.id,
      targetBoxLabel: boxShortLabel(rack, box),
      targetObjectId: object.id,
      targetObjectName: object.name || '?',
      targetCabinetId: cabinet.id,
      targetCabinetName: cabinet.name || '?',
    })
  }

  // Группировка по (объект, шкаф, бокс назначения)
  const groupMap = new Map<string, Conn[]>()
  for (const c of conns) {
    const key = `${c.targetObjectId}|${c.targetCabinetId}|${c.targetBoxId}`
    const list = groupMap.get(key) || []
    list.push(c)
    groupMap.set(key, list)
  }

  const links: LegendLink[] = []

  for (const list of groupMap.values()) {
    list.sort((a, b) => a.sourceNum - b.sourceNum || a.targetNum - b.targetNum)

    // Разбиение на непрерывные куски: source+1 ↔ target+1
    let i = 0
    while (i < list.length) {
      let j = i
      while (
        j + 1 < list.length &&
        list[j + 1].sourceNum === list[j].sourceNum + 1 &&
        list[j + 1].targetNum === list[j].targetNum + 1
      ) {
        j++
      }
      const first = list[i]
      const last = list[j]
      links.push({
        sourceStart: first.sourceNum,
        sourceEnd: last.sourceNum,
        targetStart: first.targetNum,
        targetEnd: last.targetNum,
        objectId: first.targetObjectId,
        objectName: first.targetObjectName,
        cabinetId: first.targetCabinetId,
        cabinetName: first.targetCabinetName,
        boxId: first.targetBoxId,
        boxLabel: first.targetBoxLabel,
      })
      i = j + 1
    }
  }

  links.sort(
    (a, b) =>
      a.sourceStart - b.sourceStart ||
      a.objectName.localeCompare(b.objectName) ||
      a.cabinetName.localeCompare(b.cabinetName) ||
      a.boxLabel.localeCompare(b.boxLabel, undefined, { numeric: true })
  )

  return links
}

export function formatLegendLinks(links: LegendLink[], arrow = '→'): string {
  if (!links.length) return ''
  return links
    .map((l) => {
      const src = fmtRange(l.sourceStart, l.sourceEnd)
      const dst = fmtRange(l.targetStart, l.targetEnd)
      return `${src} ${arrow} ${l.objectName}, ${l.cabinetName}, Бокс ${l.boxLabel} (${dst});`
    })
    .join(' ')
}
