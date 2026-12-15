<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { db } from '@/db'
import { saveCreate, saveUpdate, saveDelete } from '@/utils/outbox'
import { generatePbId } from '@/utils/id'
import { pb } from '@/api/pocketbase'

const router = useRouter()
const cables = ref<any[]>([])
const objects = ref<any[]>([])
const showForm = ref(false)
const editingId = ref<string | null>(null)
const form = ref({ name: '', from_object: '', to_object: '' })
const saving = ref(false)

const isAdmin = () => pb.authStore.model?.role === 'admin'
const canEdit = () => ['admin', 'editor'].includes(pb.authStore.model?.role || '')

async function load() {
  cables.value = await db.cables.toArray()
  cables.value.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  objects.value = await db.objects.toArray()

  // Если редактируемый кабель исчез (удалён или синхронизация удалила) — сбрасываем форму.
  if (editingId.value) {
    const stillExists = await db.cables.get(editingId.value)
    if (!stillExists) {
      editingId.value = null
      showForm.value = false
    }
  }
}

onMounted(load)

function objectName(id: string): string {
  return objects.value.find(o => o.id === id)?.name || id || '—'
}

function cancelForm() {
  showForm.value = false
  editingId.value = null
}

function openCreate() {
  editingId.value = null
  form.value = { name: '', from_object: '', to_object: '' }
  showForm.value = true
}

function openEdit(cable: any) {
  editingId.value = cable.id
  form.value = {
    name: cable.name || '',
    from_object: cable.from_object || '',
    to_object: cable.to_object || '',
  }
  showForm.value = true
}

async function submit() {
  if (!form.value.name.trim()) { alert('Введите название кабеля'); return }
  saving.value = true
  try {
    const now = new Date().toISOString()

    // Защита: если editingId указывает на несуществующую запись — сохраняем как новую.
    let effectiveEditingId: string | null = editingId.value
    if (effectiveEditingId) {
      const exists = await db.cables.get(effectiveEditingId)
      if (!exists) effectiveEditingId = null
    }

    if (effectiveEditingId) {
      const patch = {
        name: form.value.name.trim(),
        from_object: form.value.from_object || '',
        to_object: form.value.to_object || '',
        updated: now,
      }
      await saveUpdate('cables', effectiveEditingId, patch, now)
    } else {
      const id = generatePbId()
      const record = {
        id,
        name: form.value.name.trim(),
        from_object: form.value.from_object || '',
        to_object: form.value.to_object || '',
        created: now,
        updated: now,
      }
      await saveCreate('cables', record, {
        id,
        name: record.name,
        from_object: record.from_object,
        to_object: record.to_object,
      }, now)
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
  if (!isAdmin()) { alert('Удаление доступно только администратору'); return }
  if (!confirm(`Удалить кабель «${cable.name}»?`)) return
  await saveDelete('cables', cable.id)
  // Если удалили тот кабель, что сейчас редактируется — закрываем форму.
  if (editingId.value === cable.id) cancelForm()
  await load()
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
      <select v-model="form.from_object">
        <option value="">От объекта…</option>
        <option v-for="o in objects" :key="o.id" :value="o.id">{{ o.name || o.id }}</option>
      </select>
      <select v-model="form.to_object">
        <option value="">До объекта…</option>
        <option v-for="o in objects" :key="o.id" :value="o.id">{{ o.name || o.id }}</option>
      </select>
      <button type="submit" class="btn-primary" :disabled="saving">
        {{ saving ? 'Сохранение…' : editingId ? 'Сохранить' : 'Создать' }}
      </button>
    </form>

    <p v-if="!cables.length" class="empty">Кабельных линий пока нет.</p>

    <table v-else class="cables-table">
      <thead>
        <tr><th>Название</th><th>От объекта</th><th>До объекта</th><th></th></tr>
      </thead>
      <tbody>
        <tr v-for="c in cables" :key="c.id">
          <td><a @click.prevent="openCable(c.id)" href="#">{{ c.name || c.id }}</a></td>
          <td>{{ objectName(c.from_object) }}</td>
          <td>{{ objectName(c.to_object) }}</td>
          <td class="actions">
            <button v-if="canEdit()" class="btn-link" @click="openEdit(c)">Изменить</button>
            <button v-if="isAdmin()" class="btn-link danger" @click="remove(c)">Удалить</button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.cables-view { display: flex; flex-direction: column; gap: 1rem; }
.head { display: flex; justify-content: space-between; align-items: center; }
.create-form { display: flex; flex-wrap: wrap; gap: 0.5rem; padding: 0.75rem; background: #f8fafc; border-radius: 8px; }
.create-form input, .create-form select { padding: 0.4rem 0.6rem; border: 1px solid #cbd5e1; border-radius: 6px; }
.btn-primary { padding: 0.45rem 0.9rem; background: #1e40af; color: #fff; border: none; border-radius: 6px; cursor: pointer; }
.btn-primary:disabled { opacity: 0.5; cursor: wait; }
.btn-link { background: none; border: none; cursor: pointer; color: #1e40af; margin-left: 0.5rem; }
.btn-link.danger { color: #b91c1c; }
.cables-table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden; }
.cables-table th, .cables-table td { padding: 0.5rem 0.75rem; border-bottom: 1px solid #e2e8f0; text-align: left; }
.cables-table th { background: #f1f5f9; font-weight: 600; font-size: 0.85rem; }
.cables-table a { color: #1e40af; text-decoration: none; }
.cables-table a:hover { text-decoration: underline; }
.actions { text-align: right; }
.empty { color: #64748b; }
</style>