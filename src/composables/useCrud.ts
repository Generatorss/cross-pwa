import { ref } from 'vue'
import { db } from '@/db'
import { generatePbId } from '@/utils/id'
import { saveCreate, saveDelete, saveUpdate } from '@/utils/outbox'

export function useCrud<T extends { id: string }>(collection: string) {
  const items = ref<T[]>([])
  const loading = ref(false)

  async function load() {
    loading.value = true
    try {
      items.value = (await db.table(collection).toArray()) as T[]
    } finally {
      loading.value = false
    }
  }

  async function create(data: Omit<T, 'id'>) {
    const id = generatePbId()
    const now = new Date().toISOString()
    const record = { ...data, id, created: now, updated: now } as unknown as T
    await saveCreate(
      collection,
      record as Record<string, any>,
      { ...data, id } as Record<string, any>,
      now
    )
    await load()
    return record
  }

  async function update(id: string, patch: Partial<T>) {
    await saveUpdate(collection, id, patch as Record<string, any>)
    await load()
  }

  async function remove(id: string) {
    await saveDelete(collection, id)
    await load()
  }

  return { items, loading, load, create, update, remove }
}
