import { computed, ref, watch } from 'vue'
import { db } from '@/db'
import { saveBatchCreates } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'

export interface BatchPlanItem {
  fromPair: any
  toPairId: string
  count: number
}

export interface CableBatchDeps {
  cableId: string
  getCores: () => any[]
  getLegacyCompanions: () => any[]
  pairFreeSlots: (pairId: string) => number
  reload: () => Promise<void>
  closeCoreForm: () => void
}

/** Пакетное создание жил и дозаполнение legacy-пар. */
export function useCableBatch(deps: CableBatchDeps) {
  const showBatchForm = ref(false)
  const batchSaving = ref(false)
  const legacyFilling = ref(false)
  const batch = ref({
    core_number_start: 1,
    from_plint: '',
    from_start: 0,
    from_end: 0,
    to_plint: '',
    to_start: 0,
    to_end: 0,
  })
  const fromPlintPairs = ref<any[]>([])
  const toPlintPairs = ref<any[]>([])

  async function reloadFromPlintPairs(): Promise<void> {
    if (batch.value.from_plint) {
      const pairs = await db.pairs.where('plint').equals(batch.value.from_plint).toArray()
      pairs.sort(
        (a, b) =>
          Number(a.display_number || 0) - Number(b.display_number || 0) ||
          Number(a.local_index || 0) - Number(b.local_index || 0)
      )
      fromPlintPairs.value = pairs
    } else {
      fromPlintPairs.value = []
    }
  }

  async function reloadToPlintPairs(): Promise<void> {
    if (batch.value.to_plint) {
      const pairs = await db.pairs.where('plint').equals(batch.value.to_plint).toArray()
      pairs.sort(
        (a, b) =>
          Number(a.display_number || 0) - Number(b.display_number || 0) ||
          Number(a.local_index || 0) - Number(b.local_index || 0)
      )
      toPlintPairs.value = pairs
    } else {
      toPlintPairs.value = []
    }
  }

  function openBatchCreate(): void {
    const list = deps.getCores()
    const last = list[list.length - 1]
    deps.closeCoreForm()
    batch.value = {
      core_number_start: (Number(last?.core_number) || 0) + 1,
      from_plint: '',
      from_start: 0,
      from_end: 0,
      to_plint: '',
      to_start: 0,
      to_end: 0,
    }
    fromPlintPairs.value = []
    toPlintPairs.value = []
    showBatchForm.value = true
  }

  async function fillLegacyPairs(): Promise<void> {
    if (legacyFilling.value) return
    const targets = deps.getLegacyCompanions().slice()
    if (!targets.length) return
    if (!confirm(`Добавить вторые жилы для ${targets.length} пар с одной подключённой жилой?`)) return

    legacyFilling.value = true
    try {
      const now = new Date().toISOString()
      let nextNumber = Math.max(0, ...deps.getCores().map((c) => Number(c.core_number) || 0)) + 1
      const entries = targets.map((core) => {
        const id = generatePbId()
        const coreNum = nextNumber++
        const record = {
          id,
          cable: deps.cableId,
          core_number: coreNum,
          from_pair: core.from_pair,
          to_pair: core.to_pair,
          created: now,
          updated: now,
        }
        return {
          collection: 'cores',
          record,
          payload: {
            id,
            cable: deps.cableId,
            core_number: coreNum,
            from_pair: core.from_pair,
            to_pair: core.to_pair,
          },
        }
      })
      await saveBatchCreates(entries, now)
      await deps.reload()
    } catch (e: any) {
      alert(`Ошибка: ${e?.message || e}`)
    } finally {
      legacyFilling.value = false
    }
  }

  function buildBatchPlan(): { items: BatchPlanItem[]; error: string } {
    if (!batch.value.from_plint || !fromPlintPairs.value.length) return { items: [], error: '' }
    const fromRange = fromPlintPairs.value.filter(
      (p) =>
        Number(p.display_number) >= batch.value.from_start &&
        Number(p.display_number) <= batch.value.from_end
    )
    if (!fromRange.length) return { items: [], error: 'В диапазоне «От» нет пар' }

    let toAssignments: string[] = fromRange.map(() => '')
    let toRange: any[] = []
    if (batch.value.to_plint) {
      const toRangeAll = toPlintPairs.value
      if (batch.value.to_start === batch.value.to_end) {
        const target = toRangeAll.find((p) => Number(p.display_number) === batch.value.to_start)
        if (!target) return { items: [], error: 'Пара «К» не найдена' }
        toAssignments = fromRange.map(() => target.id)
        toRange = [target]
      } else {
        toRange = toRangeAll.filter(
          (p) =>
            Number(p.display_number) >= batch.value.to_start &&
            Number(p.display_number) <= batch.value.to_end
        )
        if (toRange.length !== fromRange.length) {
          return {
            items: [],
            error: `Длина диапазона «К» (${toRange.length}) должна совпадать с «От» (${fromRange.length})`,
          }
        }
        toAssignments = toRange.map((p) => p.id)
      }
    }

    if (batch.value.to_plint && batch.value.from_plint === batch.value.to_plint) {
      const fromIds = new Set(fromRange.map((p) => p.id))
      for (const p of toRange) {
        if (fromIds.has(p.id)) {
          return { items: [], error: 'Диапазоны «От» и «К» пересекаются на одном плинте.' }
        }
      }
    }

    const items: BatchPlanItem[] = []
    if (batch.value.to_plint && batch.value.to_start === batch.value.to_end) {
      const targetId = toAssignments[0]
      const targetFree = deps.pairFreeSlots(targetId)
      const fromPlans = fromRange
        .map((p) => ({ fromPair: p, free: deps.pairFreeSlots(p.id) }))
        .filter((item) => item.free > 0)
      const requested = fromPlans.reduce((sum, item) => sum + item.free, 0)
      if (!requested) {
        return {
          items: [],
          error: `Все выбранные пары «От» уже заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
        }
      }
      if (!targetFree) {
        return {
          items: [],
          error: `Пара «К» уже заполнена (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
        }
      }
      if (requested > targetFree) {
        return {
          items: [],
          error: `На одну пару «К» можно подключить не более ${MAX_CORES_PER_PAIR} жил с учётом уже занятых. Укажите диапазон «К» по числу пар «От» или сократите диапазон «От».`,
        }
      }
      for (const item of fromPlans) {
        items.push({ fromPair: item.fromPair, toPairId: targetId, count: item.free })
      }
    } else if (batch.value.to_plint) {
      for (let i = 0; i < fromRange.length; i++) {
        const fromPair = fromRange[i]
        const toPairId = toAssignments[i]
        const count = Math.min(deps.pairFreeSlots(fromPair.id), deps.pairFreeSlots(toPairId))
        if (count > 0) items.push({ fromPair, toPairId, count })
      }
    } else {
      for (const fromPair of fromRange) {
        const count = deps.pairFreeSlots(fromPair.id)
        if (count > 0) items.push({ fromPair, toPairId: '', count })
      }
    }

    if (!items.length) {
      return {
        items: [],
        error: `Свободных контактов для добавления жил нет: выбранные пары заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
      }
    }
    return { items, error: '' }
  }

  const batchPlan = computed(() => buildBatchPlan())
  const batchCount = computed(() => batchPlan.value.items.reduce((sum, item) => sum + item.count, 0))

  async function submitBatch(): Promise<void> {
    if (batchSaving.value) return
    if (!batch.value.from_plint) {
      alert('Выберите плинт «От»')
      return
    }
    const plan = batchPlan.value
    if (plan.error) {
      alert(plan.error)
      return
    }
    if (!plan.items.length) {
      alert('Нет свободных контактов для добавления жил.')
      return
    }

    batchSaving.value = true
    try {
      const now = new Date().toISOString()
      const entries: Array<{
        collection: string
        record: Record<string, any>
        payload: Record<string, any>
      }> = []
      let offset = 0
      for (const item of plan.items) {
        for (let j = 0; j < item.count; j++) {
          const id = generatePbId()
          const coreNum = batch.value.core_number_start + offset
          offset++
          const record = {
            id,
            cable: deps.cableId,
            core_number: coreNum,
            from_pair: item.fromPair.id,
            to_pair: item.toPairId,
            created: now,
            updated: now,
          }
          entries.push({
            collection: 'cores',
            record,
            payload: {
              id,
              cable: deps.cableId,
              core_number: coreNum,
              from_pair: item.fromPair.id,
              to_pair: item.toPairId,
            },
          })
        }
      }
      await saveBatchCreates(entries, now)
      showBatchForm.value = false
      await deps.reload()
    } catch (e: any) {
      alert(`Ошибка: ${e?.message || e}`)
    } finally {
      batchSaving.value = false
    }
  }

  watch(
    () => batch.value.from_plint,
    async () => {
      // Не сбрасываем диапазон при первом восстановлении из persist.
      if (fromPlintPairs.value.length === 0) {
        await reloadFromPlintPairs()
      } else {
        batch.value.from_start = 0
        batch.value.from_end = 0
        await reloadFromPlintPairs()
      }
    }
  )

  watch(
    () => batch.value.to_plint,
    async () => {
      if (toPlintPairs.value.length === 0) {
        await reloadToPlintPairs()
      } else {
        batch.value.to_start = 0
        batch.value.to_end = 0
        await reloadToPlintPairs()
      }
    }
  )

  return {
    showBatchForm,
    batchSaving,
    legacyFilling,
    batch,
    fromPlintPairs,
    toPlintPairs,
    batchPlan,
    batchCount,
    reloadFromPlintPairs,
    reloadToPlintPairs,
    openBatchCreate,
    fillLegacyPairs,
    buildBatchPlan,
    submitBatch,
  }
}
