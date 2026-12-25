import { db } from '@/db'
import { boxShortLabel, firstFilled } from './labels'

export interface ObjectRecord {
  id: string
  name: string
}

export interface CabinetRecord {
  id: string
  object: string
  name: string
}

export interface RackRecord {
  id: string
  cabinet: string
  name?: string
  number?: string | number
  position?: string | number
}

export interface BoxRecord {
  id: string
  rack: string
  number: string | number
  name?: string
}

export interface PlintRecord {
  id: string
  box: string
  number: string
}

export interface PairRecord {
  id: string
  plint: string
  pair_number?: number | string
}

export interface CrossConnectionRecord {
  id: string
  from_pair?: string
  to_pair?: string
  wire?: string
  to_equipment?: string
  to_cable?: string
  line_name?: string
  fault?: string
}

export interface LineRecord {
  id: string
  name?: string
}

export interface FaultTypeRecord {
  id: string
  name?: string
}

export interface EquipmentRecord {
  id: string
  name?: string
  label?: string
}

export interface CableRecord {
  id: string
  name?: string
}

interface JournalCaches {
  lines: Map<string, string>
  faultTypes: Map<string, string>
  equipment: Map<string, string>
  cables: Map<string, string>
}

export interface JournalPairRow {
  pairNumber: number
  name: string
  nameA: string
  nameB: string
  address: string
  addressA: string
  addressB: string
}

export interface JournalBoxData {
  box: BoxRecord
  rack: RackRecord | undefined
  cabinet: CabinetRecord | null | undefined
  object: ObjectRecord | null | undefined
  boxLabel: string
  pairCount: number
  rows: JournalPairRow[]
}

function fmtPair(n: number): string {
  return String(n).padStart(2, '0')
}

async function pairAddress(pairId: string): Promise<string> {
  if (!pairId) return ''
  const pair: PairRecord | undefined = await db.pairs.get(pairId)
  if (!pair) return `?${pairId.slice(-4)}`
  const pairNum = Number(pair.pair_number ?? 0)
  const plint: PlintRecord | undefined = await db.plints.get(pair.plint)
  if (!plint) return fmtPair(pairNum)
  const box: BoxRecord | undefined = await db.boxes.get(plint.box)
  if (!box) return fmtPair(pairNum)
  const rack: RackRecord | undefined = await db.racks.get(box.rack)
  if (!rack) return fmtPair(pairNum)
  return `${boxShortLabel(rack, box)}-${fmtPair(pairNum)}`
}

async function loadCaches(): Promise<JournalCaches> {
  const [lines, faultTypes, equipment, cables] = await Promise.all([
    db.lines.toArray(),
    db.fault_types.toArray(),
    db.local_equipment.toArray(),
    db.cables.toArray(),
  ])
  return {
    lines: new Map<string, string>(
      lines.map((x: LineRecord): [string, string] => [x.id, x.name || x.id])
    ),
    faultTypes: new Map<string, string>(
      faultTypes.map((x: FaultTypeRecord): [string, string] => [x.id, x.name || x.id])
    ),
    equipment: new Map<string, string>(
      equipment.map((x: EquipmentRecord): [string, string] => [x.id, x.name || x.label || x.id])
    ),
    cables: new Map<string, string>(
      cables.map((x: CableRecord): [string, string] => [x.id, x.name || x.id])
    ),
  }
}

function ccName(cc: CrossConnectionRecord | null, cache: JournalCaches): string {
  if (!cc) return ''
  if (cc.fault) return cache.faultTypes.get(cc.fault) || String(cc.fault)
  if (cc.line_name) return cache.lines.get(cc.line_name) || String(cc.line_name)
  return ''
}

async function ccAddress(cc: CrossConnectionRecord | null, cache: JournalCaches): Promise<string> {
  if (!cc) return ''
  if (cc.to_pair) return await pairAddress(cc.to_pair)
  if (cc.to_equipment) return cache.equipment.get(cc.to_equipment) || String(cc.to_equipment)
  if (cc.to_cable) return cache.cables.get(cc.to_cable) || String(cc.to_cable)
  return ''
}

function composeName(a: string, b: string): string {
  if (a === b) return a
  if (!a && !b) return ''
  if (!a) return `Б - ${b}`
  if (!b) return a
  return `А - ${a}\nБ - ${b}`
}

function composeAddress(a: string, b: string): string {
  if (a === b) return a
  if (!a && !b) return ''
  if (!a) return `${b} Б`
  if (!b) return a
  return `${a} А\n${b} Б`
}

export async function buildBoxData(boxId: string): Promise<JournalBoxData | null> {
  const box: BoxRecord | undefined = await db.boxes.get(boxId)
  if (!box) return null

  const rack: RackRecord | undefined = await db.racks.get(box.rack)
  const cabinet: CabinetRecord | null | undefined = rack
    ? await db.cabinets.get(rack.cabinet)
    : null
  const object: ObjectRecord | null | undefined = cabinet
    ? await db.objects.get(cabinet.object)
    : null

  const plints: PlintRecord[] = await db.plints.where('box').equals(boxId).toArray()
  plints.sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0))

  const plintIds = plints.map((p) => p.id)
  const pairs: PairRecord[] = plintIds.length
    ? await db.pairs.where('plint').anyOf(plintIds).toArray()
    : []

  const pairNumById = new Map<string, number>()
  for (const p of pairs) {
    pairNumById.set(p.id, Number(p.pair_number || 0))
  }

  const pairIds = pairs.map((p) => p.id)
  const ccs: CrossConnectionRecord[] = pairIds.length
    ? await db.cross_connections.where('from_pair').anyOf(pairIds).toArray()
    : []

  const ccByPair = new Map<
    string,
    { A: CrossConnectionRecord | null; B: CrossConnectionRecord | null }
  >()
  for (const cc of ccs) {
    const key = cc.from_pair
    if (!key) continue
    const entry: { A: CrossConnectionRecord | null; B: CrossConnectionRecord | null } =
      ccByPair.get(key) || { A: null, B: null }
    if (cc.wire === 'A') entry.A = cc
    else if (cc.wire === 'B') entry.B = cc
    ccByPair.set(key, entry)
  }

  const cache = await loadCaches()

  // ИСПРАВЛЕНИЕ: сортируем массив пар напрямую, избегая коллизий ключей в Map
  const sortedPairs = [...pairs].sort((a, b) => {
    const numA = pairNumById.get(a.id) || 0
    const numB = pairNumById.get(b.id) || 0
    return numA - numB
  })

  const rows: JournalPairRow[] = []
  for (const pair of sortedPairs) {
    const n = pairNumById.get(pair.id) || 0
    const ccPair = ccByPair.get(pair.id) || { A: null, B: null }
    const nameA = ccName(ccPair.A, cache)
    const nameB = ccName(ccPair.B, cache)
    const addrA = await ccAddress(ccPair.A, cache)
    const addrB = await ccAddress(ccPair.B, cache)
    rows.push({
      pairNumber: n,
      name: composeName(nameA, nameB),
      nameA: nameA,
      nameB: nameB,
      address: composeAddress(addrA, addrB),
      addressA: addrA,
      addressB: addrB,
    })
  }

  return {
    box,
    rack,
    cabinet,
    object,
    boxLabel: boxShortLabel(rack, box),
    pairCount: pairs.length, // ИСПРАВЛЕНИЕ: реальное количество пар
    rows,
  }
}
