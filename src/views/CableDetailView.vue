<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { db } from '@/db'
import { saveCreate, saveUpdate, saveDelete, saveBatchCreates } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { pb } from '@/api/pocketbase'
import { boxShortLabel } from '@/utils/labels'
import {
  MAX_CORES_PER_PAIR,
  countPairLoads,
  groupCoreRows,
  type CoreGroupRow,
} from '@/utils/cableAccounting'
import PairPicker from '@/components/PairPicker.vue'
import PlintPicker from '@/components/PlintPicker.vue'

import { resolvePairContext } from '@/utils/resolve'

const route = useRoute()
const router = useRouter()
const cableId = String(route.params.cableId)

const cable = ref<any>(null)
const objects = ref<any[]>([])
const cores = ref<any[]>([])
const allCores = ref<any[]>([])
const pairLabels = ref<Record<string, string>>({})

const showForm = ref(false)
const editingId = ref<string | null>(null)
const editingRowKey = ref<string | null>(null)
const formId = ref(0)
const coreFormEl = ref<HTMLElement | null>(null)
const form = ref({ core_number: 1, from_pair: '', to_pair: '' })
const saving = ref(false)
const selectedRowKeys = ref<Set<string>>(new Set())
const deletingRows = ref(false)

const fromPairLocation = ref('')
const toPairLocation = ref('')

async function resolvePairLocation(pairId: string): Promise<string> {
  if (!pairId) return ''
  try {
    const ctx = await resolvePairContext(pairId)
    if (!ctx) return ''
    const parts: string[] = []
    if (ctx.object?.name) parts.push(ctx.object.name)
    if (ctx.cabinet?.name) parts.push(ctx.cabinet.name)
    return parts.join(' / ')
  } catch {
    return ''
  }
}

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

const isAdmin = () => pb.authStore.model?.role === 'admin'
const canEdit = () => ['admin', 'editor'].includes(pb.authStore.model?.role || '')

async function resolvePairLabel(pairId: string): Promise<string> {
  if (!pairId) return ''
  const pair = await db.pairs.get(pairId)
  if (!pair) return `?${pairId.slice(-4)}`
  const plint = await db.plints.get(pair.plint)
  const box = plint ? await db.boxes.get(plint.box) : null
  const rack = box ? await db.racks.get(box.rack) : null
  const globalNum = Number(pair.pair_number || 0)
  return `${boxShortLabel(rack, box)}-${String(globalNum).padStart(2, '0')}`
}

async function load() {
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

onMounted(load)

function objectName(id: string): string {
  return objects.value.find((o) => o.id === id)?.name || id || '—'
}

const pairLoads = computed(() => countPairLoads(allCores.value, editingId.value))
const allPairLoads = computed(() => countPairLoads(allCores.value))
const legacyCompanions = computed(() =>
  cores.value.filter(
    (c) =>
      c.from_pair &&
      c.to_pair &&
      allPairLoads.value.get(c.from_pair) === 1 &&
      allPairLoads.value.get(c.to_pair) === 1
  )
)
const fullPairs = computed(() => {
  const set = new Set<string>()
  for (const [pairId, load] of pairLoads.value) {
    if (load >= MAX_CORES_PER_PAIR) set.add(pairId)
  }
  return set
})

// В режиме редактирования пикеры заблокированы: показывают жилу, которую
// редактируют, и не предлагают менять пару.
const isEditing = computed(() => editingId.value !== null)

function pairFreeSlots(pairId: string): number {
  return Math.max(0, MAX_CORES_PER_PAIR - (pairLoads.value.get(pairId) || 0))
}

function cancelForm() {
  showForm.value = false
  editingId.value = null
  editingRowKey.value = null
}
function openCreate() {
  const last = cores.value[cores.value.length - 1]
  formId.value++
  editingRowKey.value = null
  form.value = { core_number: (Number(last?.core_number) || 0) + 1, from_pair: '', to_pair: '' }
  editingId.value = null
  showBatchForm.value = false
  showForm.value = true
}
function openEdit(core: any) {
  formId.value++
  form.value = {
    core_number: Number(core.core_number),
    from_pair: core.from_pair || '',
    to_pair: core.to_pair || '',
  }
  editingId.value = core.id
  showBatchForm.value = false
  showForm.value = true
  // Форма может находиться далеко от таблицы: прокручиваем к ней.
  nextTick(() => {
    coreFormEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

const coreRows = computed<CoreGroupRow[]>(() => groupCoreRows(cores.value))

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

function toggleRow(row: CoreGroupRow) {
  const next = new Set(selectedRowKeys.value)
  if (next.has(row.key)) next.delete(row.key)
  else next.add(row.key)
  selectedRowKeys.value = next
}

function toggleAllRows() {
  selectedRowKeys.value = allRowsSelected.value
    ? new Set()
    : new Set(coreRows.value.map((row) => row.key))
}

/** Массовое удаление выбранных строк кабеля (только admin). Целая пара удаляет обе жилы. */
async function removeSelectedRows() {
  if (!isAdmin()) {
    alert('Удаление доступно только администратору')
    return
  }
  const ids = [...selectedCoreIds.value]
  if (!ids.length) {
    alert('Выберите жилы для удаления')
    return
  }
  const countPairs = selectedRowCount.value
  const message = `Удалить выбранные жилы: ${ids.length} шт. (${countPairs} строк(и))?`
  if (!confirm(message)) return
  deletingRows.value = true
  try {
    let deleted = 0
    let failedIds: string[] = []
    for (let i = 0; i < ids.length; i++) {
      try {
        await saveDelete('cores', ids[i])
        deleted++
        if (editingId.value === ids[i]) cancelForm()
      } catch (err) {
        failedIds.push(ids[i])
        console.error('Не удалось удалить жилу', ids[i], err)
      }
    }
    // Оставляем выбранными только строки, содержащие неудáлённые жилы.
    const remaining = new Set<string>()
    for (const row of coreRows.value) {
      if (row.coreIds.some((id) => failedIds.includes(id))) remaining.add(row.key)
    }
    selectedRowKeys.value = remaining
    await load()
    if (failedIds.length)
      alert(`Удалено: ${deleted} из ${ids.length}. Не удалось удалить жилы: ${failedIds.length}.`)
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    deletingRows.value = false
  }
}

function openEditRow(row: CoreGroupRow) {
  editingRowKey.value = row.key
  const core = cores.value.find((c) => c.id === row.coreIds[0])
  if (core) openEdit(core)
}

const editingPairLabel = computed(() => {
  if (!editingRowKey.value) return ''
  const row = coreRows.value.find((r) => r.key === editingRowKey.value)
  if (!row) return ''
  return row.fromPair
    ? `Пара ${pairLabels.value[row.fromPair] || row.fromPair} (${rowLetters(row)})`
    : ''
})

function rowSummary(row: CoreGroupRow): string {
  if (rowIsPair(row)) return `Пара ${pairLabels.value[row.fromPair] || row.fromPair}`
  return row.coreIds.length === 2
    ? `Пара ${pairLabels.value[row.fromPair] || row.fromPair} (разбитая)`
    : 'Разбитая пара'
}

function clearFromPair(): void {
  form.value.from_pair = ''
}

function clearToPair(): void {
  form.value.to_pair = ''
}

async function submit() {
  if (!form.value.core_number || form.value.core_number < 1) {
    alert('core_number должен быть положительным числом')
    return
  }

  const from = form.value.from_pair || ''
  const to = form.value.to_pair || ''
  if (from && fullPairs.value.has(from)) {
    alert(
      `Пара «От» (${pairLabels.value[from] || from}) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
    )
    return
  }
  if (to && fullPairs.value.has(to)) {
    alert(
      `Пара «К» (${pairLabels.value[to] || to}) уже заполнена: ${MAX_CORES_PER_PAIR} из ${MAX_CORES_PER_PAIR} жил.`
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
        cable: cableId,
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
          cable: cableId,
          core_number: record.core_number,
          from_pair: record.from_pair,
          to_pair: record.to_pair,
        },
        now
      )
    }
    cancelForm()
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    saving.value = false
  }
}

async function removeCore(row: CoreGroupRow) {
  if (!isAdmin()) {
    alert('Удаление доступно только администратору')
    return
  }
  const name = `Пара ${pairLabels.value[row.fromPair] || row.fromPair} (${rowLetters(row)})`
  if (!confirm(`Удалить ${name}${row.coreIds.length > 1 ? ' — обе жилы' : ''}?`)) return
  deletingRows.value = true
  try {
    let deleted = 0
    for (const id of row.coreIds) {
      try {
        await saveDelete('cores', id)
        deleted++
        if (editingId.value === id) cancelForm()
      } catch (err) {
        console.error('Не удалось удалить жилу', id, err)
      }
    }
    const next = new Set(selectedRowKeys.value)
    next.delete(row.key)
    selectedRowKeys.value = next
    if (deleted) await load()
    if (deleted < row.coreIds.length) alert('Не все жилы удалось удалить.')
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    deletingRows.value = false
  }
}

// === batch ===
async function reloadFromPlintPairs() {
  if (batch.value.from_plint) {
    const pairs = await db.pairs.where('plint').equals(batch.value.from_plint).toArray()
    pairs.sort((a, b) => Number(a.pair_number || 0) - Number(b.pair_number || 0))
    fromPlintPairs.value = pairs
  } else {
    fromPlintPairs.value = []
  }
}
async function reloadToPlintPairs() {
  if (batch.value.to_plint) {
    const pairs = await db.pairs.where('plint').equals(batch.value.to_plint).toArray()
    pairs.sort((a, b) => Number(a.pair_number || 0) - Number(b.pair_number || 0))
    toPlintPairs.value = pairs
  } else {
    toPlintPairs.value = []
  }
}
function openBatchCreate() {
  const last = cores.value[cores.value.length - 1]
  showForm.value = false
  editingId.value = null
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

async function fillLegacyPairs() {
  const targets = legacyCompanions.value.slice()
  if (!targets.length) return
  if (!confirm(`Добавить вторые жилы для ${targets.length} пар с одной подключённой жилой?`)) return

  legacyFilling.value = true
  try {
    const now = new Date().toISOString()
    let nextNumber = Math.max(0, ...cores.value.map((c) => Number(c.core_number) || 0)) + 1
    const entries = targets.map((core) => {
      const id = generatePbId()
      const coreNum = nextNumber++
      const record = {
        id,
        cable: cableId,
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
          cable: cableId,
          core_number: coreNum,
          from_pair: core.from_pair,
          to_pair: core.to_pair,
        },
      }
    })
    await saveBatchCreates(entries, now)
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    legacyFilling.value = false
  }
}

interface BatchPlanItem {
  fromPair: any
  toPairId: string
  count: number
}

function buildBatchPlan(): { items: BatchPlanItem[]; error: string } {
  if (!batch.value.from_plint || !fromPlintPairs.value.length) return { items: [], error: '' }
  const fromRange = fromPlintPairs.value.filter(
    (p) =>
      Number(p.pair_number) >= batch.value.from_start &&
      Number(p.pair_number) <= batch.value.from_end
  )
  if (!fromRange.length) return { items: [], error: 'В диапазоне «От» нет пар' }

  let toAssignments: string[] = fromRange.map(() => '')
  let toRange: any[] = []
  if (batch.value.to_plint) {
    const toRangeAll = toPlintPairs.value
    if (batch.value.to_start === batch.value.to_end) {
      const target = toRangeAll.find((p) => Number(p.pair_number) === batch.value.to_start)
      if (!target) return { items: [], error: 'Пара «К» не найдена' }
      toAssignments = fromRange.map(() => target.id)
      toRange = [target]
    } else {
      toRange = toRangeAll.filter(
        (p) =>
          Number(p.pair_number) >= batch.value.to_start &&
          Number(p.pair_number) <= batch.value.to_end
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
    const targetFree = pairFreeSlots(targetId)
    const fromPlans = fromRange
      .map((p) => ({ fromPair: p, free: pairFreeSlots(p.id) }))
      .filter((item) => item.free > 0)
    const requested = fromPlans.reduce((sum, item) => sum + item.free, 0)
    if (!requested)
      return {
        items: [],
        error: `Все выбранные пары «От» уже заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
      }
    if (!targetFree)
      return {
        items: [],
        error: `Пара «К» уже заполнена (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
      }
    if (requested > targetFree) {
      return {
        items: [],
        error: `На одну пару «К» можно подключить не более ${MAX_CORES_PER_PAIR} жил с учётом уже занятых. Укажите диапазон «К» по числу пар «От» или сократите диапазон «От».`,
      }
    }
    for (const item of fromPlans)
      items.push({ fromPair: item.fromPair, toPairId: targetId, count: item.free })
  } else if (batch.value.to_plint) {
    for (let i = 0; i < fromRange.length; i++) {
      const fromPair = fromRange[i]
      const toPairId = toAssignments[i]
      const count = Math.min(pairFreeSlots(fromPair.id), pairFreeSlots(toPairId))
      if (count > 0) items.push({ fromPair, toPairId, count })
    }
  } else {
    for (const fromPair of fromRange) {
      const count = pairFreeSlots(fromPair.id)
      if (count > 0) items.push({ fromPair, toPairId: '', count })
    }
  }

  if (!items.length)
    return {
      items: [],
      error: `Свободных контактов для добавления жил нет: выбранные пары заполнены (${MAX_CORES_PER_PAIR}/${MAX_CORES_PER_PAIR}).`,
    }
  return { items, error: '' }
}

const batchPlan = computed(() => buildBatchPlan())
const batchCount = computed(() => batchPlan.value.items.reduce((sum, item) => sum + item.count, 0))

async function submitBatch() {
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
          cable: cableId,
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
            cable: cableId,
            core_number: coreNum,
            from_pair: item.fromPair.id,
            to_pair: item.toPairId,
          },
        })
      }
    }
    await saveBatchCreates(entries, now)
    showBatchForm.value = false
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    batchSaving.value = false
  }
}

watch(
  () => batch.value.from_plint,
  async () => {
    // Не сбрасываем диапазон, если это первое восстановление из persist
    // (пользователь мог не менять — не хотим терять его прошлый выбор).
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

function pairOptionLabel(p: any): string {
  const num = String(p.pair_number).padStart(2, '0')
  const load = pairLoads.value.get(p.id) || 0
  if (load >= MAX_CORES_PER_PAIR) return `${num} — занята (${load}/${MAX_CORES_PER_PAIR})`
  return load > 0 ? `${num} — занято ${load}/${MAX_CORES_PER_PAIR}` : num
}
</script>

<template>
  <div class="cable-detail">
    <button class="back" @click="router.push({ name: 'cables' })">
      ← К списку кабельных линий
    </button>

    <section v-if="cable" class="cable-head">
      <h2>{{ cable.name || cable.id }}</h2>
      <p class="meta">{{ objectName(cable.from_object) }} → {{ objectName(cable.to_object) }}</p>
    </section>

    <div class="head">
      <h3>Подключения жил ({{ cores.length }}) · Пар: {{ coreRows.filter(rowIsPair).length }}</h3>
      <div class="head-actions">
        <button
          v-if="canEdit() && legacyCompanions.length"
          class="btn-ghost"
          :disabled="legacyFilling"
          title="Добавить вторые жилы на пары, где сейчас подключено только по одной"
          @click="fillLegacyPairs"
        >
          {{ legacyFilling ? 'Дозаполнение…' : `Дозаполнить пары (+${legacyCompanions.length})` }}
        </button>
        <button v-if="canEdit()" class="btn-primary" @click="openCreate">+ Жила</button>
        <button v-if="canEdit()" class="btn-primary" @click="openBatchCreate">
          + Несколько жил
        </button>
        <button
          v-if="isAdmin() && selectedRowCount > 0"
          class="btn-ghost danger-ghost"
          :disabled="deletingRows"
          @click="removeSelectedRows"
        >
          {{ deletingRows ? 'Удаление…' : `Удалить выбранные (${selectedCoreIds.length})` }}
        </button>
      </div>
    </div>
    <p v-if="legacyCompanions.length" class="hint-small">
      Найдены старые подключения по одной жиле на пару. Кнопка «Дозаполнить пары» добавит
      недостающие жилы с теми же парами.
    </p>

    <form v-if="showForm" ref="coreFormEl" class="core-form" @submit.prevent="submit">
      <div class="field">
        <span class="lbl">От пары{{ fromPairLocation ? ` (${fromPairLocation})` : '' }}</span>
        <PairPicker
          :key="`from-${formId}`"
          v-model="form.from_pair"
          :disabled="saving"
          :locked="isEditing"
          :show-load="false"
          :disabled-pairs="fullPairs"
          :pair-loads="pairLoads"
          persist-key="from"
          :restrict-to-cabinet="cable?.from_cabinet || undefined"
        />
        <button
          v-if="canEdit() && form.from_pair"
          type="button"
          class="btn-ghost btn-small"
          @click="clearFromPair"
        >
          Свободный конец (висящая жила)
        </button>
      </div>
      <div class="field">
        <span class="lbl">К паре{{ toPairLocation ? ` (${toPairLocation})` : '' }}</span>
        <PairPicker
          :key="`to-${formId}`"
          v-model="form.to_pair"
          :disabled="saving"
          :locked="isEditing"
          :show-load="false"
          :disabled-pairs="fullPairs"
          :pair-loads="pairLoads"
          persist-key="to"
          :restrict-to-cabinet="cable?.to_cabinet || undefined"
        />
        <button
          v-if="canEdit() && form.to_pair"
          type="button"
          class="btn-ghost btn-small"
          @click="clearToPair"
        >
          Свободный конец (висящая жила)
        </button>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn-primary" :disabled="saving">
          {{ saving ? 'Сохранение…' : editingId ? 'Сохранить' : 'Добавить' }}
        </button>
        <button type="button" class="btn-ghost" @click="cancelForm">Отмена</button>
      </div>
    </form>

    <form v-if="showBatchForm" class="batch-form" @submit.prevent="submitBatch">
      <h4>Создать несколько жил</h4>
      <p class="hint-small">
        По умолчанию на каждую свободную пару создаются две жилы — верхние контакты А и Б. Если на
        паре уже занят один контакт, добавляется недостающая жила.
      </p>

      <label
        >Начальный номер жилы
        <input type="number" min="1" v-model.number="batch.core_number_start" />
      </label>

      <fieldset>
        <legend>От (этот конец)</legend>
        <PlintPicker v-model="batch.from_plint" :disabled="batchSaving" persist-key="batch-from" />
        <div class="range-row" v-if="fromPlintPairs.length">
          <label
            >с пары
            <select v-model.number="batch.from_start">
              <option
                v-for="p in fromPlintPairs"
                :key="p.id"
                :value="Number(p.pair_number)"
                :disabled="fullPairs.has(p.id)"
              >
                {{ pairOptionLabel(p) }}
              </option>
            </select>
          </label>
          <label
            >по пару
            <select v-model.number="batch.from_end">
              <option
                v-for="p in fromPlintPairs"
                :key="p.id"
                :value="Number(p.pair_number)"
                :disabled="fullPairs.has(p.id)"
              >
                {{ pairOptionLabel(p) }}
              </option>
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>К (другой конец) — опционально</legend>
        <PlintPicker v-model="batch.to_plint" :disabled="batchSaving" persist-key="batch-to" />
        <div class="range-row" v-if="toPlintPairs.length">
          <label
            >с пары
            <select v-model.number="batch.to_start">
              <option
                v-for="p in toPlintPairs"
                :key="p.id"
                :value="Number(p.pair_number)"
                :disabled="fullPairs.has(p.id)"
              >
                {{ pairOptionLabel(p) }}
              </option>
            </select>
          </label>
          <label
            >по пару
            <select v-model.number="batch.to_end">
              <option
                v-for="p in toPlintPairs"
                :key="p.id"
                :value="Number(p.pair_number)"
                :disabled="fullPairs.has(p.id)"
              >
                {{ pairOptionLabel(p) }}
              </option>
            </select>
          </label>
          <span class="hint-small">
            Если «с» = «по» — жилы выбранных пар «От» идут на одну пару «К» в пределах двух
            свободных контактов. Иначе длина диапазона «К» должна совпадать с «От».
          </span>
        </div>
      </fieldset>

      <p v-if="batchPlan.error" class="batch-error">{{ batchPlan.error }}</p>

      <div class="form-actions">
        <button type="submit" class="btn-primary" :disabled="batchSaving || batchCount === 0">
          {{ batchSaving ? 'Сохранение…' : `Создать ${batchCount} жил` }}
        </button>
        <button type="button" class="btn-ghost" @click="showBatchForm = false">Отмена</button>
      </div>
    </form>

    <p v-if="!cores.length" class="empty">Жил пока нет.</p>

    <table v-else class="cores-table">
      <thead>
        <tr v-if="isAdmin()">
          <th class="col-select">
            <input
              type="checkbox"
              :checked="allRowsSelected"
              :indeterminate="someRowsSelected"
              :disabled="deletingRows"
              title="Выбрать все строки"
              @change="toggleAllRows"
            />
          </th>
          <th>№ жилы</th>
          <th>От пары</th>
          <th>К паре</th>
          <th></th>
        </tr>
        <tr v-if="!isAdmin()">
          <th>№ жилы</th>
          <th>От пары</th>
          <th>К паре</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in coreRows" :key="row.key" :class="{ 'broken-row': row.broken }">
          <td v-if="isAdmin()" class="col-select">
            <input
              type="checkbox"
              :checked="selectedRowKeys.has(row.key)"
              :disabled="deletingRows"
              @change="toggleRow(row)"
            />
          </td>
          <td>
            <template v-if="rowIsPair(row)">
              <span class="pair-chip">{{ rowSummary(row) }}</span>
              <span class="core-nums">&nbsp;{{ rowLetters(row) }}</span>
            </template>
            <template v-else>
              <span class="core-single">{{ rowLetters(row) }}</span>
              <span class="pair-chip broken">разбитая пара</span>
            </template>
          </td>
          <td>{{ pairLabels[row.fromPair] || '— свободно —' }}</td>
          <td>{{ pairLabels[row.toPair] || '— свободно —' }}</td>
          <td class="actions">
            <button v-if="canEdit()" type="button" class="btn-link" @click="openEditRow(row)">
              Изменить
            </button>
            <button
              v-if="isAdmin()"
              type="button"
              class="btn-link danger"
              :disabled="deletingRows"
              @click="removeCore(row)"
            >
              Удалить
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.cable-detail {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.back {
  background: none;
  border: none;
  color: #1e40af;
  cursor: pointer;
  font-size: 0.9rem;
  align-self: flex-start;
}
.cable-head h2 {
  margin-bottom: 0.25rem;
}
.meta {
  color: #64748b;
  font-size: 0.9rem;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.core-form,
.batch-form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.9rem;
  background: #f8fafc;
  border-radius: 8px;
}
.batch-form h4 {
  margin-bottom: 0.25rem;
}
.batch-form fieldset {
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.6rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.batch-form legend {
  font-size: 0.8rem;
  color: #334155;
  padding: 0 0.4rem;
}
.range-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: end;
}
.range-row label {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  font-size: 0.8rem;
  color: #334155;
}
.range-row select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
}
.hint-small {
  font-size: 0.78rem;
  color: #64748b;
}
.batch-error {
  font-size: 0.82rem;
  color: #b91c1c;
}
.core-form label,
.batch-form label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.85rem;
  color: #334155;
}
.core-form input[type='number'],
.batch-form input[type='number'] {
  padding: 0.4rem 0.6rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  max-width: 120px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.lbl {
  font-size: 0.85rem;
  color: #334155;
}
.form-actions {
  display: flex;
  gap: 0.5rem;
}
.btn-primary {
  padding: 0.45rem 0.9rem;
  background: #1e40af;
  color: #fff;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}
.btn-primary:disabled {
  opacity: 0.5;
  cursor: wait;
}
.btn-ghost {
  padding: 0.45rem 0.9rem;
  background: #fff;
  color: #334155;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  cursor: pointer;
}
.btn-small {
  padding: 0.25rem 0.55rem;
  font-size: 0.78rem;
  align-self: flex-start;
}
.btn-link {
  background: none;
  border: none;
  cursor: pointer;
  color: #1e40af;
  margin-left: 0.5rem;
}
.btn-link.danger {
  color: #b91c1c;
}
.cores-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}
.cores-table th,
.cores-table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
}
.cores-table th {
  background: #f1f5f9;
  font-weight: 600;
  font-size: 0.85rem;
}
.actions {
  text-align: right;
}
.empty {
  color: #64748b;
}
.pair-chip {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: #e0e7ff;
  color: #1e40af;
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
}
.pair-chip.broken {
  background: #fee2e2;
  color: #b91c1c;
}
.core-nums {
  color: #64748b;
  font-size: 0.8rem;
}
.core-single {
  font-weight: 600;
}
.broken-row td {
  background: #fffafa;
}
</style>
