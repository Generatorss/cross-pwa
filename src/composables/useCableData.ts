import { computed, ref, type Ref } from 'vue'
import { db } from '@/db'
import { MAX_CORES_PER_PAIR, countPairLoads } from '@/utils/cableAccounting'
import { resolvePairLabel } from '@/utils/cableLabels'

/** Данные кабеля и производные расчёты загрузки пар. */
export function useCableData(
  cableId: string,
  editingId: Ref<string | null>,
  showForm: Ref<boolean>
) {
  const cable = ref<any>(null)
  const objects = ref<any[]>([])
  const cores = ref<any[]>([])
  const allCores = ref<any[]>([])
  const pairLabels = ref<Record<string, string>>({})

  async function load(): Promise<void> {
    cable.value = await db.cables.get(cableId)
    objects.value = await db.objects.toArray()
    cores.value = await db.cores.where('cable').equals(cableId).toArray()
    cores.value.sort((a, b) => Number(a.core_number) - Number(b.core_number))
    allCores.value = await db.cores.toArray()

    if (editingId.value) {
      const still = await db.cores.get(editingId.value)
      if (!still) {
        editingId.value = null
        showForm.value = false
      }
    }

    const labels: Record<string, string> = {}
    const ids = new Set<string>()
    for (const c of cores.value) {
      if (c.from_pair) ids.add(c.from_pair)
      if (c.to_pair) ids.add(c.to_pair)
    }
    for (const id of ids) labels[id] = await resolvePairLabel(id)
    pairLabels.value = labels
  }

  function objectName(id: string): string {
    return objects.value.find((o) => o.id === id)?.name || id || '—'
  }

  const pairLoads = computed(() => countPairLoads(allCores.value, editingId.value))
  const allPairLoads = computed(() => countPairLoads(allCores.value))

  const legacyCompanions = computed(() =>
    cores.value.filter((c) => {
      const from = c.from_pair
      const to = c.to_pair
      if (!from || !to) return false
      return allPairLoads.value.get(from) === 1 && allPairLoads.value.get(to) === 1
    })
  )

  const fullPairs = computed(() => {
    const set = new Set<string>()
    for (const [pairId, count] of pairLoads.value) {
      if (count >= MAX_CORES_PER_PAIR) set.add(pairId)
    }
    return set
  })

  function pairFreeSlots(pairId: string): number {
    return Math.max(0, MAX_CORES_PER_PAIR - (pairLoads.value.get(pairId) || 0))
  }

  return {
    cable,
    objects,
    cores,
    allCores,
    pairLabels,
    load,
    objectName,
    pairLoads,
    allPairLoads,
    legacyCompanions,
    fullPairs,
    pairFreeSlots,
  }
}