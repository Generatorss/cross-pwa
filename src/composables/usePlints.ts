import { ref } from 'vue'
import { db } from '@/db'
import { generatePbId } from '@/utils/id'
import { saveBatchCreates, saveDelete, saveUpdate } from '@/utils/outbox'

export interface PlintInput {
  box: string
  number: string
  type?: string
  pair_count: number
}

export interface PlintRecord extends PlintInput {
  id: string
  created: string
  updated: string
}

export function usePlints() {
  const items = ref<PlintRecord[]>([])
  const loading = ref(false)

  async function load() {
    loading.value = true
    try {
      items.value = (await db.plints.toArray()) as PlintRecord[]
    } finally {
      loading.value = false
    }
  }

  async function create(data: PlintInput) {
    const id = generatePbId()
    const now = new Date().toISOString()
    const record = { ...data, id, created: now, updated: now }

    // Считаем стартовый номер: max(pair_number) всех пар в этом боксе + 1
    // Если пар в боксе ещё нет — начинаем с 0.
    const plintsInBox = await db.plints.where('box').equals(data.box).toArray()
    const otherPlintIds = plintsInBox.map((p) => p.id).filter((pid) => pid !== id)
    let startNumber = 0
    if (otherPlintIds.length > 0) {
      const existingPairs = await db.pairs.where('plint').anyOf(otherPlintIds).toArray()
      if (existingPairs.length > 0) {
        startNumber = Math.max(...existingPairs.map((p) => p.pair_number)) + 1
      }
    }

    // Генерируем пары. Плинт и все пары сохраняются одной транзакцией
    // вместе с соответствующими outbox-операциями.
    const pairCount = Math.max(1, Math.min(100, data.pair_count))
    const entries: Array<{ collection: string; record: Record<string, any>; payload: Record<string, any> }> = [
      { collection: 'plints', record, payload: { ...data, id } },
    ]
    for (let i = 0; i < pairCount; i++) {
      const pairId = generatePbId()
      const pairNumber = startNumber + i
      const label = `${data.number}-${i}`
      const pairRecord = {
        id: pairId,
        plint: id,
        pair_number: pairNumber,
        label,
        line: null,
        cable_connected: false,
        created: now,
        updated: now,
      }
      entries.push({
        collection: 'pairs',
        record: pairRecord,
        payload: {
          id: pairId,
          plint: id,
          pair_number: pairNumber,
          label,
          line: null,
          cable_connected: false,
        },
      })
    }
    await saveBatchCreates(entries, now)

    await load()
    return record
  }

  async function update(id: string, patch: Partial<PlintInput>) {
    await saveUpdate('plints', id, patch as Record<string, any>)
    await load()
  }

  async function remove(id: string) {
    const pairCount = await db.pairs.where('plint').equals(id).count()
    if (pairCount > 0) {
      throw new Error(
        `Нельзя удалить плинт: у него ${pairCount} пар. ` +
        `Сначала удалите пары.`
      )
    }
    await saveDelete('plints', id)
    await load()
  }

  return { items, loading, load, create, update, remove }
}