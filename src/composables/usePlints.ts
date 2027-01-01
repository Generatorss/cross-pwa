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
  const creating = ref(false) // Отдельный флаг для защиты от двойного клика при создании

  async function load() {
    loading.value = true
    try {
      items.value = (await db.plints.toArray()) as PlintRecord[]
    } finally {
      loading.value = false
    }
  }

  async function create(data: PlintInput) {
    // Защита от повторного вызова
    if (creating.value) return

    creating.value = true
    loading.value = true
    try {
      const now = new Date().toISOString()
      const id = generatePbId()
      const record: PlintRecord = { ...data, id, created: now, updated: now }

      // Единая транзакция для атомарного чтения и записи
      await db.transaction('rw', db.plints, db.pairs, db.outbox, db.meta, db.changeLog, async () => {
        // 1. Читаем актуальный максимум внутри транзакции
        const plintsInBox = await db.plints.where('box').equals(data.box).toArray()
        const otherPlintIds = plintsInBox.map((p) => p.id).filter((pid) => pid !== id)
        
        let startNumber = 0
        if (otherPlintIds.length > 0) {
          const existingPairs = await db.pairs.where('plint').anyOf(otherPlintIds).toArray()
          if (existingPairs.length > 0) {
            startNumber = Math.max(...existingPairs.map((p) => p.display_number)) + 1
          }
        }

        // 2. Валидация pair_count (минимум 1, максимум 100)
        const rawCount = Number(data.pair_count)
        const pairCount = Number.isNaN(rawCount) || rawCount <= 0 ? 1 : Math.min(100, rawCount)

        // 3. Формируем записи
        const entries: Array<{
          collection: string
          record: Record<string, any>
          payload: Record<string, any>
        }> = [{ collection: 'plints', record, payload: { ...data, id } }]

        for (let i = 0; i < pairCount; i++) {
          const displayNumber = startNumber + i

          // Жесткое ограничение: display_number не может быть больше 99
          if (displayNumber > 99) break

          const pairId = generatePbId()
          const label = `${data.number}-${i}`
          const localIndex = (displayNumber % 10) + 1
          const pairRecord = {
            id: pairId,
            plint: id,
            display_number: displayNumber,
            local_index: localIndex,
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
              display_number: displayNumber,
              local_index: localIndex,
              label,
              line: null,
              cable_connected: false,
            },
          })
        }

        // 4. Сохраняем всё атомарно
        await saveBatchCreates(entries, now)
      })

      // 5. Обновляем список после успешной транзакции
      await load()
      return record
    } finally {
      creating.value = false
      loading.value = false
    }
  }

  async function update(id: string, patch: Partial<PlintInput>) {
    await saveUpdate('plints', id, patch as Record<string, any>)
    await load()
  }

  async function remove(id: string) {
    const pairCount = await db.pairs.where('plint').equals(id).count()
    if (pairCount > 0) {
      throw new Error(`Нельзя удалить плинт: у него ${pairCount} пар. Сначала удалите пары.`)
    }
    await saveDelete('plints', id)
    await load()
  }

  return { items, loading, load, create, update, remove }
}
