import { ref } from 'vue'
import { db } from '@/db'
import { generatePbId } from '@/utils/id'
import { saveCreate, saveDelete, saveUpdate } from '@/utils/outbox'

export function useCrud<T extends { id: string }>(collection: string) {
  const items = ref<T[]>([])
  const loading = ref(false)
  const saving = ref(false)
  const deleting = ref(false)

  async function load() {
    loading.value = true
    try {
      items.value = (await db.table(collection).toArray()) as T[]
    } finally {
      loading.value = false
    }
  }

  async function create(data: Omit<T, 'id'>) {
    if (saving.value) return
    saving.value = true
    try {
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
    } finally {
      saving.value = false
    }
  }

  async function update(id: string, patch: Partial<T>) {
    if (saving.value) return
    saving.value = true
    try {
      await saveUpdate(collection, id, patch as Record<string, any>)
      await load()
    } finally {
      saving.value = false
    }
  }

  async function remove(id: string) {
    if (deleting.value) return
    deleting.value = true
    try {
      await saveDelete(collection, id)
      await load()
    } finally {
      deleting.value = false
    }
  }

  return { items, loading, saving, deleting, load, create, update, remove }
}
