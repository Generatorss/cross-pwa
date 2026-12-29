<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { pb } from '@/api/pocketbase'
import { MAX_CORES_PER_PAIR } from '@/utils/cableAccounting'
import PairPicker from '@/components/PairPicker.vue'
import PlintPicker from '@/components/PlintPicker.vue'
import { useCableData } from '@/composables/useCableData'
import { useCableCoreForm } from '@/composables/useCableCoreForm'
import { useCableBatch } from '@/composables/useCableBatch'
import { useCableRows } from '@/composables/useCableRows'

const route = useRoute()
const router = useRouter()
const cableId = String(route.params.cableId)

const isAdmin = () => pb.authStore.model?.role === 'admin'
const canEdit = () => ['admin', 'editor'].includes(pb.authStore.model?.role || '')

// Мосты к данным: объявления подняты (hoisting), вызываются только
// после mounted или по действию пользователя — циклов инициализации нет.
function reload(): Promise<void> {
  return cableData.load()
}
function getCores(): any[] {
  return cableData.cores.value
}
function getFullPairs(): Set<string> {
  return cableData.fullPairs.value
}
function getPairLabels(): Record<string, string> {
  return cableData.pairLabels.value
}
function getLegacyCompanions(): any[] {
  return cableData.legacyCompanions.value
}
function pairFreeSlots(pairId: string): number {
  return cableData.pairFreeSlots(pairId)
}
function closeBatchForm(): void {
  cableBatch.showBatchForm.value = false
}

const coreForm = useCableCoreForm({
  cableId,
  getCores,
  getFullPairs,
  getPairLabels,
  reload,
  closeBatchForm,
})

const cableData = useCableData(cableId, coreForm.editingId, coreForm.showForm)

const cableBatch = useCableBatch({
  cableId,
  getCores,
  getLegacyCompanions,
  pairFreeSlots,
  reload,
  closeCoreForm: coreForm.cancelForm,
})

const cableRows = useCableRows({
  getCores,
  getPairLabels,
  isAdmin,
  reload,
  editingId: coreForm.editingId,
  editingRowKey: coreForm.editingRowKey,
  cancelForm: coreForm.cancelForm,
  openEdit: coreForm.openEdit,
})

const { cable, cores, pairLabels, load, objectName, pairLoads, legacyCompanions, fullPairs } =
  cableData

const {
  showForm,
  editingId,
  formId,
  coreFormEl,
  form,
  saving,
  fromPairLocation,
  toPairLocation,
  cancelForm,
  openCreate,
  submit,
  clearFromPair,
  clearToPair,
} = coreForm

const {
  showBatchForm,
  batchSaving,
  legacyFilling,
  batch,
  fromPlintPairs,
  toPlintPairs,
  batchPlan,
  batchCount,
  openBatchCreate,
  fillLegacyPairs,
  submitBatch,
} = cableBatch

const {
  deletingRows,
  selectedRowKeys,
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
} = cableRows

// В режиме редактирования пикеры заблокированы: показывают жилу,
// которую редактируют, и не предлагают менять пару.
const isEditing = computed(() => editingId.value !== null)

function pairOptionLabel(p: any): string {
  const num = String(p.pair_number).padStart(2, '0')
  const count = pairLoads.value.get(p.id) || 0
  if (count >= MAX_CORES_PER_PAIR) return `${num} — занята (${count}/${MAX_CORES_PER_PAIR})`
  return count > 0 ? `${num} — занято ${count}/${MAX_CORES_PER_PAIR}` : num
}

onMounted(load)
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
          <span v-if="legacyFilling" class="spinner"></span>{{ legacyFilling ? 'Дозаполнение…' : `Дозаполнить пары (+${legacyCompanions.length})` }}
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
          <span v-if="deletingRows" class="spinner"></span>{{ deletingRows ? 'Удаление…' : `Удалить выбранные (${selectedCoreIds.length})` }}
        </button>
      </div>
    </div>
    <p v-if="legacyCompanions.length" class="hint-small">
      Найдены старые подключения по одной жиле на пару. Кнопка «Дозаполнить пары» добавит
      недостающие жилы с теми же парами.
    </p>
    <form v-if="showForm" ref="coreFormEl" class="core-form" @submit.prevent="submit">
      <p v-if="editingId && editingPairLabel" class="form-title">
        Изменить: {{ editingPairLabel }}
      </p>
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
          <span v-if="saving" class="spinner"></span>{{ saving ? 'Сохранение…' : editingId ? 'Сохранить' : 'Добавить' }}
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
          <span v-if="batchSaving" class="spinner"></span>{{ batchSaving ? 'Сохранение…' : `Создать ${batchCount} жил` }}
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
          <td>{{ pairLabels[row.fromPair || ''] || '— свободно —' }}</td>
          <td>{{ pairLabels[row.toPair || ''] || '— свободно —' }}</td>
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
  gap: 0.75rem;
  flex-wrap: wrap;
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
.form-title {
  font-size: 0.85rem;
  font-weight: 600;
  color: #1e40af;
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
.btn-ghost:disabled {
  opacity: 0.5;
  cursor: wait;
}
.danger-ghost {
  color: #b91c1c;
  border-color: #fecaca;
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
.btn-link:disabled {
  opacity: 0.5;
  cursor: wait;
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
.col-select {
  width: 2.5rem;
  text-align: center;
}
.actions {
  text-align: right;
  white-space: nowrap;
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
