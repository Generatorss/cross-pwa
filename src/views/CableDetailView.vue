<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { db } from '@/db'
import { saveCreate, saveUpdate, saveDelete, saveBatchCreates } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { pb } from '@/api/pocketbase'
import PairPicker from '@/components/PairPicker.vue'
import PlintPicker from '@/components/PlintPicker.vue'

const route = useRoute()
const router = useRouter()
const cableId = String(route.params.cableId)

const cable = ref<any>(null)
const objects = ref<any[]>([])
const cores = ref<any[]>([])
const pairLabels = ref<Record<string, string>>({})

// === одиночное создание/редактирование ===
const showForm = ref(false)
const editingId = ref<string | null>(null)
const form = ref({ core_number: 1, from_pair: '', to_pair: '' })
const saving = ref(false)

// === batch-создание ===
const showBatchForm = ref(false)
const batchSaving = ref(false)
const batch = ref({
  core_number_start: 1,
  from_plint: '', from_start: 0, from_end: 0,
  to_plint: '', to_start: 0, to_end: 0,
})
const fromPlintPairs = ref<any[]>([])
const toPlintPairs = ref<any[]>([])

const isAdmin = () => pb.authStore.model?.role === 'admin'
const canEdit = () => ['admin', 'editor'].includes(pb.authStore.model?.role || '')

function extractNumber(v: any): string {
  const s = String(v ?? '')
  const m = s.match(/(\d+)\s*$/)
  return m ? m[1] : (s || '?')
}
function firstFilled(...values: any[]): any {
  for (const v of values) { if (v !== null && v !== undefined && v !== '') return v }
  return null
}

async function resolvePairLabel(pairId: string): Promise<string> {
  if (!pairId) return ''
  const pair = await db.pairs.get(pairId)
  if (!pair) return `?${pairId.slice(-4)}`
  const plint = await db.plints.get(pair.plint)
  const box = plint ? await db.boxes.get(plint.box) : null
  const rack = box ? await db.racks.get(box.rack) : null
  const rackNum = extractNumber(firstFilled(rack?.number, rack?.name))
  const boxNum = extractNumber(firstFilled(box?.number, box?.name))
  const plintNum = parseInt(plint?.number, 10) || 0
  const globalNum = plintNum * 10 + Number(pair.pair_number || 0)
  return `${rackNum}.${boxNum}-${String(globalNum).padStart(2, '0')}`
}

async function load() {
  cable.value = await db.cables.get(cableId)
  objects.value = await db.objects.toArray()
  cores.value = await db.cores.where('cable').equals(cableId).toArray()
  cores.value.sort((a, b) => Number(a.core_number) - Number(b.core_number))

  // Сбрасываем редактирование, если запись исчезла.
  if (editingId.value) {
    const still = await db.cores.get(editingId.value)
    if (!still) { editingId.value = null; showForm.value = false }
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
  return objects.value.find(o => o.id === id)?.name || id || '—'
}

// === одиночное ===
function cancelForm() { showForm.value = false; editingId.value = null }
function openCreate() {
  const last = cores.value[cores.value.length - 1]
  form.value = { core_number: (Number(last?.core_number) || 0) + 1, from_pair: '', to_pair: '' }
  editingId.value = null
  showForm.value = true
}
function openEdit(core: any) {
  form.value = {
    core_number: Number(core.core_number),
    from_pair: core.from_pair || '',
    to_pair: core.to_pair || '',
  }
  editingId.value = core.id
  showForm.value = true
}
async function submit() {
  if (!form.value.core_number || form.value.core_number < 1) {
    alert('core_number должен быть положительным числом'); return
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
      await saveUpdate('cores', effectiveEditingId, {
        core_number: form.value.core_number,
        from_pair: form.value.from_pair || '',
        to_pair: form.value.to_pair || '',
        updated: now,
      }, now)
    } else {
      const id = generatePbId()
      const record = {
        id, cable: cableId,
        core_number: form.value.core_number,
        from_pair: form.value.from_pair || '',
        to_pair: form.value.to_pair || '',
        created: now, updated: now,
      }
      await saveCreate('cores', record, {
        id, cable: cableId,
        core_number: record.core_number,
        from_pair: record.from_pair,
        to_pair: record.to_pair,
      }, now)
    }
    cancelForm()
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally { saving.value = false }
}
async function removeCore(core: any) {
  if (!isAdmin()) { alert('Удаление доступно только администратору'); return }
  if (!confirm(`Удалить жилу № ${core.core_number}?`)) return
  await saveDelete('cores', core.id)
  if (editingId.value === core.id) cancelForm()
  await load()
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
  batch.value = {
    core_number_start: (Number(last?.core_number) || 0) + 1,
    from_plint: '', from_start: 0, from_end: 0,
    to_plint: '', to_start: 0, to_end: 0,
  }
  fromPlintPairs.value = []
  toPlintPairs.value = []
  showBatchForm.value = true
}

const batchCount = computed(() => {
  if (!batch.value.from_plint || !fromPlintPairs.value.length) return 0
  const fromNums = fromPlintPairs.value
    .filter(p => Number(p.pair_number) >= batch.value.from_start && Number(p.pair_number) <= batch.value.from_end)
    .map(p => p.id)
  return fromNums.length
})

async function submitBatch() {
  if (!batch.value.from_plint) { alert('Выберите плинт «От»'); return }
  const fromRange = fromPlintPairs.value.filter(
    p => Number(p.pair_number) >= batch.value.from_start && Number(p.pair_number) <= batch.value.from_end
  )
  if (!fromRange.length) { alert('В диапазоне «От» нет пар'); return }

  let toAssignments: Array<string | ''> = fromRange.map(() => '')

  if (batch.value.to_plint) {
    const toRangeAll = toPlintPairs.value
    if (batch.value.to_start === batch.value.to_end) {
      // одна пара на все жилы
      const target = toRangeAll.find(p => Number(p.pair_number) === batch.value.to_start)
      if (!target) { alert('Пара «К» не найдена'); return }
      toAssignments = fromRange.map(() => target.id)
    } else {
      const toRange = toRangeAll.filter(
        p => Number(p.pair_number) >= batch.value.to_start && Number(p.pair_number) <= batch.value.to_end
      )
      if (toRange.length !== fromRange.length) {
        alert(`Длина диапазона «К» (${toRange.length}) должна совпадать с «От» (${fromRange.length})`)
        return
      }
      toAssignments = toRange.map(p => p.id)
    }
  }

  batchSaving.value = true
  try {
    const now = new Date().toISOString()
    const entries = fromRange.map((fromPair, i) => {
      const id = generatePbId()
      const coreNum = batch.value.core_number_start + i
      const toPairId = toAssignments[i] || ''
      const record = {
        id, cable: cableId,
        core_number: coreNum,
        from_pair: fromPair.id,
        to_pair: toPairId,
        created: now, updated: now,
      }
      return {
        collection: 'cores',
        record,
        payload: {
          id, cable: cableId,
          core_number: coreNum,
          from_pair: fromPair.id,
          to_pair: toPairId,
        },
      }
    })
    await saveBatchCreates(entries, now)
    showBatchForm.value = false
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    batchSaving.value = false
  }
}

// Авто-обновление пар при смене плинтов
import { watch } from 'vue'
watch(() => batch.value.from_plint, async () => {
  batch.value.from_start = 0
  batch.value.from_end = 0
  await reloadFromPlintPairs()
})
watch(() => batch.value.to_plint, async () => {
  batch.value.to_start = 0
  batch.value.to_end = 0
  await reloadToPlintPairs()
})
</script>

<template>
  <div class="cable-detail">
    <button class="back" @click="router.push({ name: 'cables' })">← К списку кабельных линий</button>

    <section v-if="cable" class="cable-head">
      <h2>{{ cable.name || cable.id }}</h2>
      <p class="meta">{{ objectName(cable.from_object) }} → {{ objectName(cable.to_object) }}</p>
    </section>

    <div class="head">
      <h3>Подключения жил ({{ cores.length }})</h3>
      <div class="head-actions">
        <button v-if="canEdit()" class="btn-primary" @click="openCreate">+ Жила</button>
        <button v-if="canEdit()" class="btn-primary" @click="openBatchCreate">+ Несколько жил</button>
      </div>
    </div>

    <!-- одиночная форма -->
    <form v-if="showForm" class="core-form" @submit.prevent="submit">
      <label>№ жилы
        <input type="number" min="1" v-model.number="form.core_number" />
      </label>
      <div class="field">
        <span class="lbl">От пары (этот конец)</span>
        <PairPicker v-model="form.from_pair" :disabled="saving" persist-key="from" />
      </div>
      <div class="field">
        <span class="lbl">К паре (другой конец)</span>
        <PairPicker v-model="form.to_pair" :disabled="saving" persist-key="to" />
      </div>
      <div class="form-actions">
        <button type="submit" class="btn-primary" :disabled="saving">
          {{ saving ? 'Сохранение…' : editingId ? 'Сохранить' : 'Добавить' }}
        </button>
        <button type="button" class="btn-ghost" @click="cancelForm">Отмена</button>
      </div>
    </form>

    <!-- batch форма -->
    <form v-if="showBatchForm" class="batch-form" @submit.prevent="submitBatch">
      <h4>Создать несколько жил</h4>

      <label>Начальный номер жилы
        <input type="number" min="1" v-model.number="batch.core_number_start" />
      </label>

      <fieldset>
        <legend>От (этот конец)</legend>
        <PlintPicker v-model="batch.from_plint" :disabled="batchSaving" persist-key="batch-from" />
        <div class="range-row" v-if="fromPlintPairs.length">
          <label>с пары
            <select v-model.number="batch.from_start">
              <option v-for="p in fromPlintPairs" :key="p.id" :value="Number(p.pair_number)">
                {{ String(p.pair_number).padStart(2, '0') }}
              </option>
            </select>
          </label>
          <label>по пару
            <select v-model.number="batch.from_end">
              <option v-for="p in fromPlintPairs" :key="p.id" :value="Number(p.pair_number)">
                {{ String(p.pair_number).padStart(2, '0') }}
              </option>
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>К (другой конец) — опционально</legend>
        <PlintPicker v-model="batch.to_plint" :disabled="batchSaving" persist-key="batch-to" />
        <div class="range-row" v-if="toPlintPairs.length">
          <label>с пары
            <select v-model.number="batch.to_start">
              <option v-for="p in toPlintPairs" :key="p.id" :value="Number(p.pair_number)">
                {{ String(p.pair_number).padStart(2, '0') }}
              </option>
            </select>
          </label>
          <label>по пару
            <select v-model.number="batch.to_end">
              <option v-for="p in toPlintPairs" :key="p.id" :value="Number(p.pair_number)">
                {{ String(p.pair_number).padStart(2, '0') }}
              </option>
            </select>
          </label>
          <span class="hint-small">
            Если с = по — все жилы идут на эту пару. Иначе длина диапазона должна совпадать с «От».
          </span>
        </div>
      </fieldset>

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
        <tr><th>№</th><th>От пары</th><th>К паре</th><th></th></tr>
      </thead>
      <tbody>
        <tr v-for="c in cores" :key="c.id">
          <td>{{ c.core_number }}</td>
          <td>{{ pairLabels[c.from_pair] || '— свободно —' }}</td>
          <td>{{ pairLabels[c.to_pair] || '— свободно —' }}</td>
          <td class="actions">
            <button v-if="canEdit()" class="btn-link" @click="openEdit(c)">Изменить</button>
            <button v-if="isAdmin()" class="btn-link danger" @click="removeCore(c)">Удалить</button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.cable-detail { display: flex; flex-direction: column; gap: 1rem; }
.back { background: none; border: none; color: #1e40af; cursor: pointer; font-size: 0.9rem; align-self: flex-start; }
.cable-head h2 { margin-bottom: 0.25rem; }
.meta { color: #64748b; font-size: 0.9rem; }
.head { display: flex; justify-content: space-between; align-items: center; }
.head-actions { display: flex; gap: 0.5rem; }
.core-form, .batch-form { display: flex; flex-direction: column; gap: 0.75rem; padding: 0.9rem; background: #f8fafc; border-radius: 8px; }
.batch-form h4 { margin-bottom: 0.25rem; }
.batch-form fieldset { border: 1px solid #e2e8f0; border-radius: 6px; padding: 0.6rem; display: flex; flex-direction: column; gap: 0.5rem; }
.batch-form legend { font-size: 0.8rem; color: #334155; padding: 0 0.4rem; }
.range-row { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
.range-row label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem; color: #334155; }
.range-row select { padding: 0.3rem 0.5rem; border: 1px solid #cbd5e1; border-radius: 6px; }
.hint-small { font-size: 0.78rem; color: #64748b; }
.core-form label, .batch-form label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.85rem; color: #334155; }
.core-form input[type=number], .batch-form input[type=number] { padding: 0.4rem 0.6rem; border: 1px solid #cbd5e1; border-radius: 6px; max-width: 120px; }
.field { display: flex; flex-direction: column; gap: 0.25rem; }
.lbl { font-size: 0.85rem; color: #334155; }
.form-actions { display: flex; gap: 0.5rem; }
.btn-primary { padding: 0.45rem 0.9rem; background: #1e40af; color: #fff; border: none; border-radius: 6px; cursor: pointer; }
.btn-primary:disabled { opacity: 0.5; cursor: wait; }
.btn-ghost { padding: 0.45rem 0.9rem; background: #fff; color: #334155; border: 1px solid #cbd5e1; border-radius: 6px; cursor: pointer; }
.btn-link { background: none; border: none; cursor: pointer; color: #1e40af; margin-left: 0.5rem; }
.btn-link.danger { color: #b91c1c; }
.cores-table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden; }
.cores-table th, .cores-table td { padding: 0.5rem 0.75rem; border-bottom: 1px solid #e2e8f0; text-align: left; }
.cores-table th { background: #f1f5f9; font-weight: 600; font-size: 0.85rem; }
.actions { text-align: right; }
.empty { color: #64748b; }
</style>