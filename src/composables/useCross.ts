import { ref } from 'vue'
import { db } from '@/db'
import { generatePbId } from '@/utils/id'
import { saveCreate, saveDelete } from '@/utils/outbox'

export interface CrossInput {
  from_pair: string
  wire: 'A' | 'B'
  to_pair?: string | null
  to_equipment?: string | null
  to_cable?: string | null
  line_name?: string | null
  fault?: string | null
  note?: string
}

/** Управление кроссовыми соединениями конкретной пары (обе стороны). */
export function useCross(pairId: string) {
  const connections = ref<any[]>([])
  const loading = ref(false)

  async function load() {
    loading.value = true
    try {
      const [asFrom, asTo] = await Promise.all([
        db.cross_connections.where('from_pair').equals(pairId).toArray(),
        db.cross_connections.where('to_pair').equals(pairId).toArray(),
      ])
      const seen = new Set<string>()
      connections.value = [...asFrom, ...asTo].filter((c) => {
        if (seen.has(c.id)) return false
        seen.add(c.id)
        return true
      })
    } finally {
      loading.value = false
    }
  }

  async function createOne(data: CrossInput) {
    const id = generatePbId()
    const now = new Date().toISOString()
    const payload = {
      from_pair: data.from_pair,
      wire: data.wire,
      to_pair: data.to_pair || '',
      to_equipment: data.to_equipment || '',
      to_cable: data.to_cable || '',
      line_name: data.line_name || '',
      fault: data.fault || '',
      note: data.note || '',
      updated: now,
    }
    const record = { ...payload, id, created: now }
    await saveCreate('cross_connections', record, { ...payload, id }, now)
    return record
  }

  async function create(data: CrossInput) {
    const record = await createOne(data)
    await load()
    return record
  }

  /** Создаёт две записи: жила A и жила B — с одинаковым назначением. */
  async function createBoth(data: Omit<CrossInput, 'wire'>) {
    const recA = await createOne({ ...data, wire: 'A' })
    const recB = await createOne({ ...data, wire: 'B' })
    await load()
    return [recA, recB]
  }

  async function remove(id: string) {
    await saveDelete('cross_connections', id)
    await load()
  }

  return { connections, loading, load, create, createBoth, remove }
}
