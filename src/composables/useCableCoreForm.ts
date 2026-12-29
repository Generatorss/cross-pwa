import { nextTick, ref, watch } from 'vue'
import { db } from '@/db'
import { saveCreate, saveUpdate } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'
import { resolvePairLocation } from '@/utils/cableLabels'

export interface CableCoreFormDeps {
  cableId: string
  getCores: () => any[]
  getFullPairs: () => Set<string>
  getPairLabels: () => Record<string, string>
  reload: () => Promise<void>
  closeBatchForm: () => void
}

/** Форма одной жилы: создание, редактирование, сохранение. */
export function useCableCoreForm(deps: CableCoreFormDeps) {
  const showForm = ref(false)
  const editingId = ref<string | null>(null)
  const editingRowKey = ref<string | null>(null)
  const formId = ref(0)
  const coreFormEl = ref<HTMLElement | null>(null)
  const form = ref({ core_number: 1, from_pair: '', to_pair: '' })
  const saving = ref(false)
  const fromPairLocation = ref('')
  const toPairLocation = ref('')

  watch(
    () => form.value.from_pair,
    async (id) => {
      fromPairLocation.value = await resolvePairLocation(id)
    },
    { immediate: true }
  )

  watch(
    () => form.value.to_pair,
    async (id) => {
      toPairLocation.value = await resolvePairLocation(id)
    },
    { immediate: true }
  )

  function cancelForm(): void {
    showForm.value = false
    editingId.value = null
    editingRowKey.value = null
  }

  function openCreate(): void {
    const list = deps.getCores()
    const last = list[list.length - 1]
    formId.value++
    editingRowKey.value = null
    form.value = {
      core_number: (Number(last?.core_number) || 0) + 1,
      from_pair: '',
      to_pair: '',
    }
    editingId.value = null
    deps.closeBatchForm()
    showForm.value = true
  }

  function openEdit(core: any): void {
    formId.value++
    form.value = {
      core_number: Number(core.core_number),
      from_pair: core.from_pair || '',
      to_pair: core.to_pair || '',
    }
    editingId.value = core.id
    deps.closeBatchForm()
    showForm.value = true
    // Форма может находиться далеко от таблицы: прокручиваем к ней.
    nextTick(() => {
      coreFormEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function clearFromPair(): void {
    form.value.from_pair = ''
  }

  function clearToPair(): void {
    form.value.to_pair = ''
  }

  async function submit(): Promise<void> {
    if (saving.value) return
    if (!form.value.core_number || form.value.core_number < 1) {
      alert('core_number должен быть положительным числом')
      return
    }

    const fullPairs = deps.getFullPairs()
    const pairLabels = deps.getPairLabels()
    const from = form.value.from_pair || ''
    const to = form.value.to_pair || ''

    if (from && fullPairs.has(from)) {
      alert(
        `Пара «От» (${pairLabels[from] || from}) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
      )
      return
    }
    if (to && fullPairs.has(to)) {
      alert(
        `Пара «К» (${pairLabels[to] || to}) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
      )
      return
    }
    if (from && to && from === to) {
      alert('Пара «От» и «К» не могут совпадать.')
      return
    }

    saving.value = true
    try {
      const now = new Date().toISOString()
      let effectiveEditingId: string | null = editingId.value
      if (effectiveEditingId) {
        const exists = await db.cores.get(effectiveEditingId)
        if (!exists) effectiveEditingId = null
      }
      if (effectiveEditingId) {
        await saveUpdate(
          'cores',
          effectiveEditingId,
          {
            core_number: form.value.core_number,
            from_pair: from,
            to_pair: to,
            updated: now,
          },
          now
        )
      } else {
        const id = generatePbId()
        const record = {
          id,
          cable: deps.cableId,
          core_number: form.value.core_number,
          from_pair: from,
          to_pair: to,
          created: now,
          updated: now,
        }
        await saveCreate(
          'cores',
          record,
          {
            id,
            cable: deps.cableId,
            core_number: record.core_number,
            from_pair: record.from_pair,
            to_pair: record.to_pair,
          },
          now
        )
      }
      cancelForm()
      await deps.reload()
    } catch (e: any) {
      alert(`Ошибка: ${e?.message || e}`)
    } finally {
      saving.value = false
    }
  }

  return {
    showForm,
    editingId,
    editingRowKey,
    formId,
    coreFormEl,
    form,
    saving,
    fromPairLocation,
    toPairLocation,
    cancelForm,
    openCreate,
    openEdit,
    clearFromPair,
    clearToPair,
    submit,
  }
}