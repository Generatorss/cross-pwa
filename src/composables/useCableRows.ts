import { computed, ref, type Ref } from 'vue'
import { saveDelete } from '@/utils/outbox'
import { groupCoreRows, type CoreGroupRow } from '@/utils/cableAccounting'

export interface CableRowsDeps {
  getCores: () => any[]
  getPairLabels: () => Record<string, string>
  isAdmin: () => boolean
  reload: () => Promise<void>
  editingId: Ref<string | null>
  editingRowKey: Ref<string | null>
  cancelForm: () => void
  openEdit: (core: any) => void
}

/** Таблица строк-пар: выделение, редактирование, удаление. */
export function useCableRows(deps: CableRowsDeps) {
  const selectedRowKeys = ref<Set<string>>(new Set())
  const deletingRows = ref(false)

  const coreRows = computed<CoreGroupRow[]>(() => groupCoreRows(deps.getCores()))

  function labelFor(pairId: string): string {
    const labels = deps.getPairLabels()
    return labels[pairId] || pairId
  }

  function rowLetters(row: CoreGroupRow): string {
    return row.coreLetters.join(', ')
  }

  function rowIsPair(row: CoreGroupRow): boolean {
    return !row.broken && row.coreIds.length > 0
  }

  const allRowsSelected = computed(
    () =>
      coreRows.value.length > 0 && coreRows.value.every((row) => selectedRowKeys.value.has(row.key))
  )
  const someRowsSelected = computed(
    () => selectedRowKeys.value.size > 0 && selectedRowKeys.value.size < coreRows.value.length
  )
  const selectedRowCount = computed(
    () => coreRows.value.filter((row) => selectedRowKeys.value.has(row.key)).length
  )
  const selectedCoreIds = computed(() =>
    coreRows.value.filter((row) => selectedRowKeys.value.has(row.key)).flatMap((row) => row.coreIds)
  )

  function toggleRow(row: CoreGroupRow): void {
    const next = new Set(selectedRowKeys.value)
    if (next.has(row.key)) next.delete(row.key)
    else next.add(row.key)
    selectedRowKeys.value = next
  }

  function toggleAllRows(): void {
    selectedRowKeys.value = allRowsSelected.value
      ? new Set()
      : new Set(coreRows.value.map((row) => row.key))
  }

  /** Массовое удаление выбранных строк кабеля (только admin). */
  async function removeSelectedRows(): Promise<void> {
    if (deletingRows.value) return
    if (!deps.isAdmin()) {
      alert('Удаление доступно только администратору')
      return
    }
    const ids = [...selectedCoreIds.value]
    if (!ids.length) {
      alert('Выберите жилы для удаления')
      return
    }
    const countPairs = selectedRowCount.value
    if (!confirm(`Удалить выбранные жилы: ${ids.length} шт. (${countPairs} строк(и))?`)) return

    deletingRows.value = true
    try {
      let deleted = 0
      const failedIds: string[] = []
      for (let i = 0; i < ids.length; i++) {
        try {
          await saveDelete('cores', ids[i])
          deleted++
          if (deps.editingId.value === ids[i]) deps.cancelForm()
        } catch (err) {
          failedIds.push(ids[i])
          console.error('Не удалось удалить жилу', ids[i], err)
        }
      }
      // Оставляем выбранными только строки с неудалёнными жилами.
      const remaining = new Set<string>()
      for (const row of coreRows.value) {
        if (row.coreIds.some((id) => failedIds.includes(id))) remaining.add(row.key)
      }
      selectedRowKeys.value = remaining
      await deps.reload()
      if (failedIds.length) {
        alert(`Удалено: ${deleted} из ${ids.length}. Не удалось удалить жилы: ${failedIds.length}.`)
      }
    } catch (e: any) {
      alert(`Ошибка: ${e?.message || e}`)
    } finally {
      deletingRows.value = false
    }
  }

  async function removeCore(row: CoreGroupRow): Promise<void> {
    if (deletingRows.value) return
    if (!deps.isAdmin()) {
      alert('Удаление доступно только администратору')
      return
    }
    const name = `Пара ${labelFor(row.fromPair || '')} (${rowLetters(row)})`
    if (!confirm(`Удалить ${name}${row.coreIds.length > 1 ? ' — обе жилы' : ''}?`)) return

    deletingRows.value = true
    try {
      let deleted = 0
      for (const id of row.coreIds) {
        try {
          await saveDelete('cores', id)
          deleted++
          if (deps.editingId.value === id) deps.cancelForm()
        } catch (err) {
          console.error('Не удалось удалить жилу', id, err)
        }
      }
      const next = new Set(selectedRowKeys.value)
      next.delete(row.key)
      selectedRowKeys.value = next
      if (deleted) await deps.reload()
      if (deleted < row.coreIds.length) alert('Не все жилы удалось удалить.')
    } catch (e: any) {
      alert(`Ошибка: ${e?.message || e}`)
    } finally {
      deletingRows.value = false
    }
  }

  function openEditRow(row: CoreGroupRow): void {
    deps.editingRowKey.value = row.key
    const core = deps.getCores().find((c) => c.id === row.coreIds[0])
    if (core) deps.openEdit(core)
  }

  const editingPairLabel = computed(() => {
    if (!deps.editingRowKey.value) return ''
    const row = coreRows.value.find((r) => r.key === deps.editingRowKey.value)
    if (!row) return ''
    return row.fromPair ? `Пара ${labelFor(row.fromPair)} (${rowLetters(row)})` : ''
  })

  function rowSummary(row: CoreGroupRow): string {
    const label = labelFor(row.fromPair || '')
    if (rowIsPair(row)) return `Пара ${label}`
    return row.coreIds.length === 2 ? `Пара ${label} (разбитая)` : 'Разбитая пара'
  }

  return {
    selectedRowKeys,
    deletingRows,
    coreRows,
    rowLetters,
    rowIsPair,
    allRowsSelected,
    someRowsSelected,
    selectedRowCount,
    selectedCoreIds,
    toggleRow,
    toggleAllRows,
    removeSelectedRows,
    removeCore,
    openEditRow,
    editingPairLabel,
    rowSummary,
  }
}