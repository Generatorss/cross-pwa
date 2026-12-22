<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '@/db'
import { useAuth } from '@/composables/useAuth'
import { useCross } from '@/composables/useCross'
import { resolvePairContext, ctxLabel, type PairContext } from '@/utils/resolve'

const route = useRoute()
const pairId = route.params.pairId as string
const { isAdmin, canEdit } = useAuth()

const pair = ref<any>(null)
const ctx = ref<PairContext | null>(null)
const plintNumber = ref('')
const lineName = ref('')
const cableConnected = ref(false)

const cross = useCross(pairId)
const rowLabels = ref<Record<string, string>>({})
const rowLineLabels = ref<Record<string, string>>({})

const sortedRows = computed(() =>
  [...cross.connections.value].sort((a, b) => (a.created || '').localeCompare(b.created || ''))
)

// Жилы этой пары, уже занятые исходящими кроссами (from_pair === pairId).
const usedWires = computed<Set<'A' | 'B'>>(() => {
  const used = new Set<'A' | 'B'>()
  for (const c of cross.connections.value) {
    if (c.from_pair === pairId && (c.wire === 'A' || c.wire === 'B')) {
      used.add(c.wire)
    }
  }
  return used
})

const lines = ref<any[]>([])
const faultTypes = ref<any[]>([])
const cables = ref<any[]>([])
const objectsAll = ref<any[]>([])
const cabinetsAll = ref<any[]>([])
const racksAll = ref<any[]>([])
const boxesAll = ref<any[]>([])

async function resolveRows() {
  const map: Record<string, string> = {}
  const lineMap: Record<string, string> = {}

  for (const c of cross.connections.value) {
    if (c.from_pair === pairId) {
      if (c.to_pair) {
        const otherCtx = await resolvePairContext(c.to_pair)
        map[c.id] = `→ ${ctxLabel(otherCtx)}`
      } else if (c.to_cable) {
        const cable = cables.value.find((x) => x.id === c.to_cable)
        map[c.id] = `→ Кабель «${cable?.name || c.to_cable}»`
      } else if (c.to_equipment) {
        const eq = await db.local_equipment.get(c.to_equipment)
        map[c.id] = `→ Оборудование «${(eq as any)?.name || c.to_equipment}»`
      } else {
        map[c.id] = '→ ?'
      }
    } else if (c.to_pair === pairId) {
      const otherCtx = await resolvePairContext(c.from_pair)
      map[c.id] = `← ${ctxLabel(otherCtx)} (жила ${c.wire})`
    } else {
      map[c.id] = '?'
    }

    if (c.fault) {
      const ft = faultTypes.value.find((x) => x.id === c.fault)
      lineMap[c.id] = ft ? `Неисправность: ${ft.name}` : c.fault
    } else if (c.line_name) {
      const l = lines.value.find((x) => x.id === c.line_name)
      lineMap[c.id] = l ? l.name : c.line_name
    } else {
      lineMap[c.id] = '—'
    }
  }
  rowLabels.value = map
  rowLineLabels.value = lineMap
}

// ---- форма ----
const showForm = ref(false)
const form = ref({
  wire: 'both' as 'A' | 'B' | 'both',
  mode: 'pair' as 'pair' | 'cable',
  tObjectId: '',
  tCabinetId: '',
  tRackId: '',
  tBoxId: '',
  tPlintId: '',
  tPairId: '',
  toCableId: '',
  lineId: '',
  faultId: '',
  note: '',
})

const cabinetsList = computed(() =>
  cabinetsAll.value
    .filter((c) => c.object === form.value.tObjectId)
    .sort((a, b) => a.name.localeCompare(b.name))
)
const racksList = computed(() =>
  racksAll.value
    .filter((r) => r.cabinet === form.value.tCabinetId)
    .sort((a, b) => a.name.localeCompare(b.name))
)
const boxesList = computed(() =>
  boxesAll.value
    .filter((b) => b.rack === form.value.tRackId)
    .sort((a, b) => String(a.number).localeCompare(String(b.number)))
)

const plintsItems = ref<any[]>([])
const pairsItems = ref<any[]>([])

async function reloadPlints() {
  plintsItems.value = form.value.tBoxId
    ? (await db.plints.where('box').equals(form.value.tBoxId).toArray()).sort((a: any, b: any) =>
        String(a.number).localeCompare(String(b.number))
      )
    : []
}
async function reloadPairs() {
  pairsItems.value = form.value.tPlintId
    ? (await db.pairs.where('plint').equals(form.value.tPlintId).toArray())
        .filter((p: any) => p.id !== pairId)
        .sort((a: any, b: any) => a.pair_number - b.pair_number)
    : []
}

const targetLabel = computed(() => {
  if (form.value.mode !== 'pair' || !form.value.tPairId) return ''
  const pairRow = pairsItems.value.find((p) => p.id === form.value.tPairId)
  const plintRow = plintsItems.value.find((p) => p.id === form.value.tPlintId)
  const boxRow = boxesList.value.find((b) => b.id === form.value.tBoxId)
  const rackRow = racksList.value.find((r) => r.id === form.value.tRackId)
  const cabinetRow = cabinetsList.value.find((c) => c.id === form.value.tCabinetId)
  const objRow = objectsAll.value.find((o) => o.id === form.value.tObjectId)
  return [
    objRow?.name,
    cabinetRow?.name,
    rackRow?.name,
    boxRow ? `Бокс ${boxRow.number}` : '',
    plintRow ? `Плинт ${plintRow.number}` : '',
    pairRow ? `Пара ${pairRow.pair_number}` : '',
  ]
    .filter(Boolean)
    .join(' / ')
})

// XOR линия/неисправность
watch(
  () => form.value.lineId,
  (v) => {
    if (v) form.value.faultId = ''
  }
)
watch(
  () => form.value.faultId,
  (v) => {
    if (v) form.value.lineId = ''
  }
)

// Какие жилы можно выбрать в форме
const availableWires = computed(() => {
  const res: Array<{ value: 'A' | 'B' | 'both'; label: string; disabled: boolean }> = []
  const aBusy = usedWires.value.has('A')
  const bBusy = usedWires.value.has('B')
  res.push({ value: 'both', label: 'Обе (A и B)', disabled: aBusy || bBusy })
  res.push({ value: 'A', label: aBusy ? 'A — занята' : 'Только A', disabled: aBusy })
  res.push({ value: 'B', label: bBusy ? 'B — занята' : 'Только B', disabled: bBusy })
  return res
})

function resetCascade(level: 'object' | 'cabinet' | 'rack' | 'box' | 'plint') {
  if (level === 'object') form.value.tCabinetId = ''
  if (['object', 'cabinet'].includes(level)) form.value.tRackId = ''
  if (['object', 'cabinet', 'rack'].includes(level)) form.value.tBoxId = ''
  if (['object', 'cabinet', 'rack', 'box'].includes(level)) {
    form.value.tPlintId = ''
    plintsItems.value = []
  }
  form.value.tPairId = ''
  pairsItems.value = []
  if (level === 'box') reloadPlints()
  if (level === 'plint') {
    reloadPlints()
    reloadPairs()
  }
}

function resetForm() {
  form.value = {
    wire: 'both',
    mode: 'pair',
    tObjectId: '',
    tCabinetId: '',
    tRackId: '',
    tBoxId: '',
    tPlintId: '',
    tPairId: '',
    toCableId: '',
    lineId: '',
    faultId: '',
    note: '',
  }
  plintsItems.value = []
  pairsItems.value = []
  showForm.value = false
}

async function save() {
  const f = form.value

  // === Блокировка занятых жил ===
  const wiresToCheck: ('A' | 'B')[] = f.wire === 'both' ? ['A', 'B'] : [f.wire]
  for (const w of wiresToCheck) {
    if (usedWires.value.has(w)) {
      alert(`Жила ${w} этой пары уже подключена. Сначала удалите существующее соединение.`)
      return
    }
  }

  if (f.mode === 'pair') {
    if (!f.tPairId) {
      alert('Выберите пару для соединения (заполните каскад до конца).')
      return
    }
    if (f.tPairId === pairId) {
      alert('Нельзя соединить пару с самой собой.')
      return
    }
  }
  if (f.mode === 'cable' && !f.toCableId) {
    alert('Выберите кабельную линию.')
    return
  }
  if (f.lineId && f.faultId) {
    alert('Укажите либо линию, либо неисправность — не оба сразу.')
    return
  }

  const baseData = {
    from_pair: pairId,
    to_pair: f.mode === 'pair' ? f.tPairId : '',
    to_cable: f.mode === 'cable' ? f.toCableId : '',
    to_equipment: '',
    line_name: f.lineId || '',
    fault: f.faultId || '',
    note: f.note.trim(),
  }

  if (f.wire === 'both') {
    await cross.createBoth(baseData)
  } else {
    await cross.create({ ...baseData, wire: f.wire })
  }

  await resolveRows()
  resetForm()
}

async function removeConnection(c: any) {
  if (!isAdmin.value) {
    alert('Удаление доступно только администратору.')
    return
  }
  const label = rowLabels.value[c.id] || c.id
  if (!confirm(`Удалить соединение «${label}»?`)) return
  await cross.remove(c.id)
  await resolveRows()
}

onMounted(async () => {
  const p = await db.pairs.get(pairId)
  if (!p) return
  pair.value = p
  cableConnected.value = !!p.cable_connected
  if (p.line) {
    const l = await db.lines.get(p.line)
    lineName.value = l?.name || ''
  }

  ctx.value = await resolvePairContext(pairId)
  plintNumber.value = ctx.value?.plint?.number || ''

  lines.value = (await db.lines.toArray()).sort((a: any, b: any) =>
    (a.name || '').localeCompare(b.name || '')
  )
  faultTypes.value = (await db.fault_types.toArray()).sort((a: any, b: any) =>
    (a.name || '').localeCompare(b.name || '')
  )
  cables.value = (await db.cables.toArray()).sort((a: any, b: any) =>
    (a.name || '').localeCompare(b.name || '')
  )
  objectsAll.value = (await db.objects.toArray()).sort((a: any, b: any) =>
    (a.name || '').localeCompare(b.name || '')
  )
  cabinetsAll.value = await db.cabinets.toArray()
  racksAll.value = await db.racks.toArray()
  boxesAll.value = await db.boxes.toArray()

  await cross.load()
  await resolveRows()
})
</script>

<template>
  <section v-if="pair">
    <p class="breadcrumb">
      <RouterLink to="/objects">Объекты</RouterLink>
      /
      <RouterLink v-if="ctx?.object" :to="`/objects/${ctx.object.id}/cabinets`">{{
        ctx.object.name
      }}</RouterLink>
      /
      <RouterLink v-if="ctx?.cabinet" :to="`/cabinets/${ctx.cabinet.id}/racks`">{{
        ctx.cabinet.name
      }}</RouterLink>
      /
      <RouterLink v-if="ctx?.rack" :to="`/racks/${ctx.rack.id}/boxes`">{{
        ctx.rack.name
      }}</RouterLink>
      /
      <RouterLink v-if="ctx?.box" :to="`/boxes/${ctx.box.id}/plints`"
        >Бокс {{ ctx.box.number }}</RouterLink
      >
      /
      <RouterLink v-if="ctx?.plint" :to="`/plints/${ctx.plint.id}/pairs`"
        >Плинт {{ ctx.plint.number }}</RouterLink
      >
      / Пара {{ pair.pair_number }}
    </p>

    <div class="header">
      <h2>Пара {{ pair.pair_number }} плинта «{{ plintNumber }}»</h2>
      <div class="actions" v-if="canEdit">
        <button v-if="!showForm" @click="showForm = true">Добавить соединение</button>
      </div>
    </div>

    <p class="meta">
      Метка: <strong>{{ pair.label || '—' }}</strong>
    </p>
    <p class="meta">
      Линия: <strong>{{ lineName || '—' }}</strong>
    </p>
    <p class="meta">
      Подключение кабеля: <strong>{{ cableConnected ? 'да' : 'нет' }}</strong>
    </p>
    <p class="meta">
      ID пары: <code>{{ pair.id }}</code>
    </p>
    <p class="meta" v-if="usedWires.size">
      Занятые жилы: <strong>{{ Array.from(usedWires).sort().join(', ') }}</strong>
    </p>

    <div class="cross-block">
      <h3>Кроссовые соединения</h3>
      <p class="hint">
        Каждая жила пары (A и B) хранится отдельной записью. Одна жила — одно соединение. Если жила
        уже подключена — сначала удалите старое соединение.
      </p>

      <table v-if="sortedRows.length">
        <thead>
          <tr>
            <th>Жила</th>
            <th>Соединена с</th>
            <th>Линия / Неисправность</th>
            <th>Примечание</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in sortedRows" :key="c.id">
            <td class="wires">{{ c.wire }}</td>
            <td>{{ rowLabels[c.id] || '…' }}</td>
            <td>{{ rowLineLabels[c.id] || '—' }}</td>
            <td>{{ c.note || '—' }}</td>
            <td class="row-actions">
              <button
                v-if="isAdmin"
                class="delete-btn"
                title="Удалить соединение"
                @click="removeConnection(c)"
              >
                🗑️
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else-if="!cross.loading.value">Соединений нет.</p>
      <p v-else>Загрузка…</p>

      <!-- Форма создания -->
      <form v-if="showForm" class="cross-form" @submit.prevent="save">
        <h4>Новое соединение</h4>

        <div class="form-row">
          <label>
            Жила этой пары *
            <select v-model="form.wire">
              <option
                v-for="w in availableWires"
                :key="w.value"
                :value="w.value"
                :disabled="w.disabled"
              >
                {{ w.label }}
              </option>
            </select>
          </label>
          <label>
            Линия (если исправна)
            <select v-model="form.lineId">
              <option value="">— не указана —</option>
              <option v-for="l in lines" :key="l.id" :value="l.id">{{ l.name }}</option>
            </select>
          </label>
          <label>
            Неисправность (если неисправна)
            <select v-model="form.faultId">
              <option value="">— нет —</option>
              <option v-for="f in faultTypes" :key="f.id" :value="f.id">{{ f.name }}</option>
            </select>
          </label>
        </div>

        <div class="mode-row">
          <label class="radio">
            <input v-model="form.mode" type="radio" value="pair" @change="resetCascade('object')" />
            На другую пару (кросс)
          </label>
          <label class="radio">
            <input v-model="form.mode" type="radio" value="cable" />
            На кабельную линию
          </label>
        </div>

        <template v-if="form.mode === 'pair'">
          <div class="form-row">
            <label>
              Объект
              <select v-model="form.tObjectId" @change="resetCascade('object')">
                <option value="">— выберите —</option>
                <option v-for="o in objectsAll" :key="o.id" :value="o.id">{{ o.name }}</option>
              </select>
            </label>
            <label>
              Шкаф
              <select
                v-model="form.tCabinetId"
                :disabled="!form.tObjectId"
                @change="resetCascade('cabinet')"
              >
                <option value="">— выберите —</option>
                <option v-for="c in cabinetsList" :key="c.id" :value="c.id">{{ c.name }}</option>
              </select>
            </label>
            <label>
              Стойка
              <select
                v-model="form.tRackId"
                :disabled="!form.tCabinetId"
                @change="resetCascade('rack')"
              >
                <option value="">— выберите —</option>
                <option v-for="r in racksList" :key="r.id" :value="r.id">{{ r.name }}</option>
              </select>
            </label>
          </div>
          <div class="form-row">
            <label>
              Бокс
              <select v-model="form.tBoxId" :disabled="!form.tRackId" @change="resetCascade('box')">
                <option value="">— выберите —</option>
                <option v-for="b in boxesList" :key="b.id" :value="b.id">{{ b.number }}</option>
              </select>
            </label>
            <label>
              Плинт
              <select
                v-model="form.tPlintId"
                :disabled="!form.tBoxId"
                @change="resetCascade('plint')"
              >
                <option value="">— выберите —</option>
                <option v-for="p in plintsItems" :key="p.id" :value="p.id">{{ p.number }}</option>
              </select>
            </label>
            <label>
              Пара
              <select v-model="form.tPairId" :disabled="!form.tPlintId">
                <option value="">— выберите —</option>
                <option v-for="p in pairsItems" :key="p.id" :value="p.id">
                  №{{ p.pair_number }} ({{ p.label || 'без метки' }})
                </option>
              </select>
            </label>
          </div>
          <p v-if="targetLabel" class="target-preview">Назначение: {{ targetLabel }}</p>
        </template>

        <div v-else class="form-row">
          <label>
            Кабельная линия *
            <select v-model="form.toCableId">
              <option value="">— выберите —</option>
              <option v-for="c in cables" :key="c.id" :value="c.id">{{ c.name || c.id }}</option>
            </select>
          </label>
        </div>

        <div class="form-row">
          <label>
            Примечание
            <input v-model="form.note" placeholder="необязательно" size="60" />
          </label>
        </div>

        <div class="form-buttons">
          <button type="submit" class="primary">Создать соединение</button>
          <button type="button" @click="resetForm">Отмена</button>
        </div>
      </form>
    </div>
  </section>
  <section v-else>
    <p>Загрузка…</p>
  </section>
</template>

<style scoped>
.breadcrumb {
  color: #64748b;
  font-size: 0.9rem;
  margin-bottom: 0.5rem;
}
.breadcrumb a {
  color: #1e40af;
  text-decoration: none;
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 0.5rem 0 1rem;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.actions button {
  padding: 0.4rem 0.8rem;
  border: 1px solid #1e40af;
  background: #1e40af;
  color: #fff;
  border-radius: 6px;
  cursor: pointer;
}
.actions button:hover {
  background: #1e3a8a;
}
.meta {
  color: #475569;
  font-size: 0.9rem;
  margin-bottom: 0.3rem;
}
.meta code {
  background: #f1f5f9;
  padding: 0.1rem 0.3rem;
  border-radius: 3px;
}
.cross-block {
  margin-top: 1.5rem;
}
.cross-block h3 {
  margin-bottom: 0.5rem;
  color: #334155;
}
.hint {
  color: #64748b;
  font-size: 0.85rem;
  margin-bottom: 0.75rem;
  max-width: 800px;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  border-bottom: 1px solid #e5e7eb;
  padding: 0.5rem;
  text-align: left;
}
th {
  background: #f8fafc;
  font-weight: 600;
}
.wires {
  font-family: monospace;
  white-space: nowrap;
}
.row-actions {
  white-space: nowrap;
}
.delete-btn {
  border: none;
  background: none;
  cursor: pointer;
  font-size: 1.1rem;
  padding: 0.2rem;
  border-radius: 4px;
}
.delete-btn:hover {
  background: #fee2e2;
}
.cross-form {
  margin-top: 1rem;
  padding: 1rem;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
  max-width: 900px;
}
.cross-form h4 {
  margin-bottom: 0.75rem;
  color: #334155;
}
.form-row {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-bottom: 0.75rem;
}
.form-row label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.85rem;
  color: #475569;
}
.form-row input,
.form-row select {
  padding: 0.4rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  font-size: 0.9rem;
  min-width: 140px;
}
.mode-row {
  display: flex;
  gap: 1.25rem;
  margin-bottom: 0.75rem;
}
.mode-row .radio {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.9rem;
  color: #334155;
}
.target-preview {
  color: #1e40af;
  font-size: 0.85rem;
  margin: 0 0 0.75rem;
}
.form-buttons {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}
.form-buttons button {
  padding: 0.45rem 0.9rem;
  border: 1px solid #ccc;
  background: #fff;
  border-radius: 6px;
  cursor: pointer;
}
.form-buttons .primary {
  background: #1e40af;
  color: #fff;
  border-color: #1e40af;
}
.form-buttons .primary:hover {
  background: #1e3a8a;
}
</style>
