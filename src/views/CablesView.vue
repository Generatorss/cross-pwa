<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { db } from '@/db'
import { saveCreate, saveUpdate, saveDelete } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { pb } from '@/api/pocketbase'
import {
  buildCableStatsByCable,
  emptyCableStats,
  type CableCoreStats,
} from '@/utils/cableAccounting'

const router = useRouter()
const cables = ref<any[]>([])
const cabinets = ref<any[]>([])
const objects = ref<any[]>([])
const cableStatsByCable = ref<Record<string, CableCoreStats>>({})
const showForm = ref(false)
const editingId = ref<string | null>(null)
const form = ref({ name: '', from_cabinet: '', to_cabinet: '' })
const saving = ref(false)

const isAdmin = () => pb.authStore.model?.role === 'admin'
const canEdit = () => ['admin', 'editor'].includes(pb.authStore.model?.role || '')

const cabinetOptions = computed(() => {
  const objById = new Map(objects.value.map((o: any) => [o.id, o]))
  return [...cabinets.value]
    .map((c: any) => ({
      id: c.id,
      label: `${objById.get(c.object)?.name || '?'} / ${c.name || c.id}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
})

async function load() {
  cables.value = await db.cables.toArray()
  cables.value.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  cabinets.value = await db.cabinets.toArray()
  objects.value = await db.objects.toArray()

  const allCores = await db.cores.toArray()
  cableStatsByCable.value = buildCableStatsByCable(allCores)

  if (editingId.value) {
    const stillExists = await db.cables.get(editingId.value)
    if (!stillExists) {
      editingId.value = null
      showForm.value = false
    }
  }
}

onMounted(load)

function cabinetLabel(id: string): string {
  if (!id) return '—'
  const cab = cabinets.value.find((c: any) => c.id === id)
  if (!cab) return '—'
  const obj = objects.value.find((o: any) => o.id === cab.object)
  return `${obj?.name || '?'} / ${cab.name || cab.id}`
}

function statsFor(cableId: string): CableCoreStats {
  return cableStatsByCable.value[cableId] || emptyCableStats()
}

function cancelForm() {
  showForm.value = false
  editingId.value = null
}

function openCreate() {
  editingId.value = null
  form.value = { name: '', from_cabinet: '', to_cabinet: '' }
  showForm.value = true
}

function openEdit(cable: any) {
  editingId.value = cable.id
  form.value = {
    name: cable.name || '',
    from_cabinet: cable.from_cabinet || '',
    to_cabinet: cable.to_cabinet || '',
  }
  showForm.value = true
}

async function resolveObjectsFromCabinets(): Promise<{ from_object: string; to_object: string }> {
  let from_object = ''
  let to_object = ''
  if (form.value.from_cabinet) {
    const c = await db.cabinets.get(form.value.from_cabinet)
    from_object = c?.object || ''
  }
  if (form.value.to_cabinet) {
    const c = await db.cabinets.get(form.value.to_cabinet)
    to_object = c?.object || ''
  }
  return { from_object, to_object }
}

async function submit() {
  if (!form.value.name.trim()) {
    alert('Введите название кабеля')
    return
  }
  if (
    form.value.from_cabinet &&
    form.value.to_cabinet &&
    form.value.from_cabinet === form.value.to_cabinet
  ) {
    alert('Начальный и конечный шкаф не могут совпадать.')
    return
  }

  saving.value = true
  try {
    const now = new Date().toISOString()
    const { from_object, to_object } = await resolveObjectsFromCabinets()

    let effectiveEditingId: string | null = editingId.value
    if (effectiveEditingId) {
      const exists = await db.cables.get(effectiveEditingId)
      if (!exists) effectiveEditingId = null
    }

    if (effectiveEditingId) {
      const patch = {
        name: form.value.name.trim(),
        from_cabinet: form.value.from_cabinet || '',
        to_cabinet: form.value.to_cabinet || '',
        from_object,
        to_object,
        updated: now,
      }
      await saveUpdate('cables', effectiveEditingId, patch, now)
    } else {
      const id = generatePbId()
      const record = {
        id,
        name: form.value.name.trim(),
        from_cabinet: form.value.from_cabinet || '',
        to_cabinet: form.value.to_cabinet || '',
        from_object,
        to_object,
        created: now,
        updated: now,
      }
      await saveCreate(
        'cables',
        record,
        {
          id,
          name: record.name,
          from_cabinet: record.from_cabinet,
          to_cabinet: record.to_cabinet,
          from_object: record.from_object,
          to_object: record.to_object,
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

async function remove(cable: any) {
  if (!isAdmin()) {
    alert('Удаление доступно только администратору')
    return
  }
  const stats = statsFor(cable.id)
  const msg = stats.total
    ? `Удалить кабель «${cable.name}»?\nЖил: ${stats.total} (подключено ${stats.connected}, свободно ${stats.free}) — они тоже будут удалены.`
    : `Удалить кабель «${cable.name}»?`
  if (!confirm(msg)) return
  try {
    // Каскадное удаление в одной транзакции: либо удаляется всё, либо ничего.
    await db.transaction('rw', db.cores, db.cables, db.outbox, db.meta, db.changeLog, async () => {
      if (stats.total > 0) {
        const cores = await db.cores.where('cable').equals(cable.id).toArray()
        for (const c of cores) {
          await saveDelete('cores', c.id)
        }
      }
      await saveDelete('cables', cable.id)
    })
    if (editingId.value === cable.id) cancelForm()
    await load()
  } catch (e: any) {
    alert(`Ошибка удаления: ${e?.message || e}`)
    console.error(e)
  }
}

function openCable(id: string) {
  router.push({ name: 'cable-detail', params: { cableId: id } })
}
</script>

<template>
  <div class="cables-view">
    <div class="head">
      <h2>Кабельные линии</h2>
      <button v-if="canEdit()" class="btn-primary" @click="showForm ? cancelForm() : openCreate()">
        {{ showForm ? 'Отмена' : '+ Кабельная линия' }}
      </button>
    </div>

    <form v-if="showForm" class="create-form" @submit.prevent="submit">
      <input v-model="form.name" placeholder="Название кабельной линии" />
      <select v-model="form.from_cabinet">
        <option value="">От шкафа…</option>
        <option v-for="c in cabinetOptions" :key="c.id" :value="c.id">{{ c.label }}</option>
      </select>
      <select v-model="form.to_cabinet">
        <option value="">До шкафа…</option>
        <option v-for="c in cabinetOptions" :key="c.id" :value="c.id">{{ c.label }}</option>
      </select>
      <button type="submit" class="btn-primary" :disabled="saving">
        <span v-if="saving" class="spinner"></span>{{ saving ? 'Сохранение…' : editingId ? 'Сохранить' : 'Добавить' }}
      </button>
    </form>

    <p v-if="!cables.length" class="empty">Кабельных линий пока нет.</p>

    <table v-else class="cables-table">
      <thead>
        <tr>
          <th>Название</th>
          <th>От шкафа</th>
          <th>До шкафа</th>
          <th title="Уникальных пар, занятых жилами кабеля на конце «От»">Пар от</th>
          <th title="Уникальных пар, занятых жилами кабеля на конце «До»">Пар до</th>
          <th title="Всего жил в кабеле">Жил</th>
          <th title="Жилы, подключённые хотя бы одним концом к паре">Подключено</th>
          <th title="Жилы без подключения к парам (висящие)">Свободно</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in cables" :key="c.id">
          <td>
            <a @click.prevent="openCable(c.id)" href="#">{{ c.name || c.id }}</a>
          </td>
          <td>{{ cabinetLabel(c.from_cabinet) }}</td>
          <td>{{ cabinetLabel(c.to_cabinet) }}</td>
          <td class="num-col">{{ statsFor(c.id).pairsFrom }}</td>
          <td class="num-col">{{ statsFor(c.id).pairsTo }}</td>
          <td class="num-col">{{ statsFor(c.id).total }}</td>
          <td class="num-col">{{ statsFor(c.id).connected }}</td>
          <td class="num-col">{{ statsFor(c.id).free }}</td>
          <td class="actions">
            <button v-if="canEdit()" class="btn-link" @click="openEdit(c)">Изменить</button>
            <button v-if="isAdmin()" class="btn-link danger" @click="remove(c)">Удалить</button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="cables.length" class="hint">
      Пара вмещает до двух жил. «Пар от» и «Пар до» — число уникальных пар, занятых жилами кабеля на
      каждом конце. «Подключено» — жилы, подключённые хотя бы с одного конца; «Свободно» — висящие
      жилы без пары.
    </p>
  </div>
</template>

<style scoped>
.cables-view {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.create-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.75rem;
  background: #f8fafc;
  border-radius: 8px;
}
.create-form input,
.create-form select {
  padding: 0.4rem 0.6rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  min-width: 200px;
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
.cables-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}
.cables-table th,
.cables-table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
}
.cables-table th {
  background: #f1f5f9;
  font-weight: 600;
  font-size: 0.85rem;
}
.cables-table a {
  color: #1e40af;
  text-decoration: none;
}
.cables-table a:hover {
  text-decoration: underline;
}
.num-col {
  text-align: center;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}
.actions {
  text-align: right;
}
.empty {
  color: #64748b;
}
.hint {
  color: #64748b;
  font-size: 0.82rem;
}
</style>
