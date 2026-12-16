import { db } from '@/db'

export interface JournalPairRow {
  pairNumber: number
  name: string
  nameA: string      // ← NEW
  nameB: string      // ← NEW
  address: string
  addressA: string   // ← NEW
  addressB: string   // ← NEW
}

export interface JournalBoxData {
  box: any
  rack: any
  cabinet: any
  object: any
  boxLabel: string     // "1.0"
  pairCount: number    // вместимость = plints.length * 10
  rows: JournalPairRow[]
}

function extractNumber(v: any): string {
  if (v === null || v === undefined || v === '') return '?'
  const s = String(v)
  const m = s.match(/(\d+)\s*$/)
  return m ? m[1] : s
}

function firstFilled(...values: any[]): any {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

function fmtPair(n: number): string {
  return String(n).padStart(2, '0')
}

export function boxShortLabel(rack: any, box: any): string {
  const rackNum = extractNumber(firstFilled(rack?.number, rack?.name))
  const boxNum = extractNumber(firstFilled(box?.number, box?.name))
  return `${rackNum}.${boxNum}`
}

async function pairAddress(pairId: string): Promise<string> {
  if (!pairId) return ''
  const pair: any = await db.pairs.get(pairId)
  if (!pair) return `?${pairId.slice(-4)}`
  const plint: any = await db.plints.get(pair.plint)
  if (!plint) return fmtPair(Number(pair.pair_number ?? 0))
  const box: any = await db.boxes.get(plint.box)
  if (!box) return fmtPair(Number(pair.pair_number ?? 0))
  const rack: any = await db.racks.get(box.rack)
  if (!rack) return fmtPair(Number(pair.pair_number ?? 0))
  const plintNum = parseInt(plint.number, 10) || 0
  const boxPairNum = plintNum * 10 + Number(pair.pair_number || 0)
  return `${boxShortLabel(rack, box)}-${fmtPair(boxPairNum)}`
}

async function loadCaches() {
  const [lines, faultTypes, equipment, cables] = await Promise.all([
    db.lines.toArray(),
    db.fault_types.toArray(),
    db.local_equipment.toArray(),
    db.cables.toArray(),
  ])
  return {
    lines: new Map<string, string>(lines.map((x: any) => [x.id, x.name || x.id])),
    faultTypes: new Map<string, string>(faultTypes.map((x: any) => [x.id, x.name || x.id])),
    equipment: new Map<string, string>(equipment.map((x: any) => [x.id, x.name || x.label || x.id])),
    cables: new Map<string, string>(cables.map((x: any) => [x.id, x.name || x.id])),
  }
}

function ccName(cc: any, cache: any): string {
  if (!cc) return ''
  if (cc.fault) return cache.faultTypes.get(cc.fault) || String(cc.fault)
  if (cc.line_name) return cache.lines.get(cc.line_name) || String(cc.line_name)
  return ''
}

async function ccAddress(cc: any, cache: any): Promise<string> {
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
  const box: any = await db.boxes.get(boxId)
  if (!box) return null
  const rack: any = await db.racks.get(box.rack)
  const cabinet: any = rack ? await db.cabinets.get(rack.cabinet) : null
  const object: any = cabinet ? await db.objects.get(cabinet.object) : null

  const plints: any[] = await db.plints.where('box').equals(boxId).toArray()
  plints.sort((a, b) => (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0))

  const plintIds = plints.map(p => p.id)
  const pairs: any[] = plintIds.length
    ? await db.pairs.where('plint').anyOf(plintIds).toArray()
    : []

  const plintNumById = new Map<string, number>(plints.map(p => [p.id, parseInt(p.number, 10) || 0]))

  const pairNumById = new Map<string, number>()
  for (const p of pairs) {
    const plintNum = plintNumById.get(p.plint) ?? 0
    pairNumById.set(p.id, plintNum * 10 + Number(p.pair_number || 0))
  }

  const pairIds = pairs.map(p => p.id)
  const ccs: any[] = pairIds.length
    ? await db.cross_connections.where('from_pair').anyOf(pairIds).toArray()
    : []

  const ccByPair = new Map<string, { A: any; B: any }>()
  for (const cc of ccs) {
    const key = cc.from_pair
    const entry = ccByPair.get(key) || { A: null, B: null }
    if (cc.wire === 'A') entry.A = cc
    else if (cc.wire === 'B') entry.B = cc
    ccByPair.set(key, entry)
  }

  const cache = await loadCaches()

  const pairByNum = new Map<number, any>()
  for (const p of pairs) {
    pairByNum.set(pairNumById.get(p.id)!, p)
  }

  const sortedNums = Array.from(pairByNum.keys()).sort((a, b) => a - b)
  const rows: JournalPairRow[] = []
  for (const n of sortedNums) {
    const pair = pairByNum.get(n)!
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
    box, rack, cabinet, object,
    boxLabel: boxShortLabel(rack, box),
    pairCount: plints.length * 10,
    rows,
  }
}