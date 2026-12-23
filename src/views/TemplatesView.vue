<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useAuth } from '@/composables/useAuth'
import {
  listTemplates,
  refreshTemplates,
  uploadTemplate,
  setActiveTemplate,
  deleteTemplate,
  downloadTemplateFile,
  downloadSampleTemplate,
  type TemplateRecord,
  type TemplateType,
} from '@/utils/templates'

const { isAdmin, canEdit } = useAuth()

const templates = ref<TemplateRecord[]>([])
const loading = ref(false)
const uploading = ref(false)
const refreshing = ref(false)
const workingId = ref<string | null>(null)
const newName = ref('')
const newType = ref<TemplateType>('journal_page')
const newFile = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const TYPE_LABELS: Record<TemplateType, string> = {
  journal_page: 'Страница журнала',
  cover: 'Обложка',
  schedule: 'Расписание',
}

async function load() {
  loading.value = true
  try {
    templates.value = await listTemplates()
  } catch (e: any) {
    alert(`Не удалось загрузить список шаблонов: ${e?.message || e}`)
  } finally {
    loading.value = false
  }
}

onMounted(load)

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  newFile.value = input.files?.[0] || null
}

async function doUpload() {
  if (!newName.value.trim()) {
    alert('Введите название шаблона')
    return
  }
  if (!newFile.value) {
    alert('Выберите .xlsx файл')
    return
  }
  uploading.value = true
  try {
    await uploadTemplate(newName.value.trim(), newType.value, newFile.value)
    newName.value = ''
    newType.value = 'journal_page'
    newFile.value = null
    if (fileInput.value) fileInput.value.value = ''
    await load()
  } catch (e: any) {
    alert(`Ошибка загрузки: ${e?.message || e}`)
    console.error(e)
  } finally {
    uploading.value = false
  }
}

async function doDownload(t: TemplateRecord) {
  workingId.value = t.id
  try {
    await downloadTemplateFile(t)
  } catch (e: any) {
    alert(`Ошибка скачивания: ${e?.message || e}`)
  } finally {
    workingId.value = null
  }
}

async function doSetActive(t: TemplateRecord) {
  workingId.value = t.id
  try {
    await setActiveTemplate(t.id, t.type)
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    workingId.value = null
  }
}

async function doDelete(t: TemplateRecord) {
  if (!isAdmin.value) {
    alert('Удаление доступно только администратору')
    return
  }
  const typeLabel = TYPE_LABELS[t.type] || t.type
  // Предупреждение при удалении активного шаблона.
  const message = t.is_default
    ? `Шаблон «${t.name}» сейчас АКТИВНЫЙ для типа «${typeLabel}».\n\n` +
      'После удаления журнал будет формироваться по встроенному шаблону, ' +
      'пока вы не активируете другой.\n\nУдалить активный шаблон?'
    : `Удалить шаблон «${t.name}»?`
  if (!confirm(message)) return
  workingId.value = t.id
  try {
    await deleteTemplate(t.id)
    await load()
    // Если запись вернулась в список — удаление не подтверждено сервером.
    if (templates.value.some((item) => item.id === t.id)) {
      alert(
        'Шаблон остался в списке: сервер не подтвердил удаление. ' +
          'Проверьте подключение и повторите.'
      )
    }
  } catch (e: any) {
    alert(`Ошибка удаления: ${e?.message || e}`)
  } finally {
    workingId.value = null
  }
}

async function doRefresh() {
  refreshing.value = true
  try {
    await refreshTemplates()
    await load()
  } catch (e: any) {
    alert(`Не удалось обновить список: ${e?.message || e}`)
  } finally {
    refreshing.value = false
  }
}

async function doSample() {
  try {
    await downloadSampleTemplate()
  } catch (e: any) {
    alert(`Ошибка генерации примера: ${e?.message || e}`)
  }
}
</script>

<template>
  <div class="templates-view">
    <p class="hint">
      Шаблоны Excel для генерации журнала. Один шаблон каждого типа может быть активным
      (используется в «Журнале» при включённой галочке «Применить шаблон»).
    </p>

        <div class="toolbar">
      <button class="btn-secondary" @click="doSample">Скачать пример шаблона</button>
      <button class="btn-secondary" :disabled="refreshing" @click="doRefresh">
        {{ refreshing ? 'Обновление…' : 'Обновить список' }}
      </button>
    </div>

    <section v-if="canEdit" class="upload-card">
      <h3>Загрузить новый шаблон</h3>
      <div class="upload-row">
        <label>
          Название
          <input v-model="newName" placeholder="например, Кроссовый журнал" />
        </label>
        <label>
          Тип
          <select v-model="newType">
            <option value="journal_page">Страница журнала</option>
            <option value="cover">Обложка</option>
            <option value="schedule">Расписание</option>
          </select>
        </label>
        <label>
          Файл .xlsx
          <input
            ref="fileInput"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            @change="onFileChange"
          />
        </label>
        <button class="btn-primary" :disabled="uploading" @click="doUpload">
          {{ uploading ? 'Загрузка…' : 'Загрузить' }}
        </button>
      </div>
    </section>

    <div v-if="loading" class="status">Загрузка…</div>
    <div v-else-if="!templates.length" class="status">Шаблонов пока нет.</div>

    <table v-else class="templates-table">
      <thead>
        <tr>
          <th>Название</th>
          <th>Тип</th>
          <th>Активный</th>
          <th>Файл</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in templates" :key="t.id">
          <td>{{ t.name }}</td>
          <td>{{ TYPE_LABELS[t.type] || t.type }}</td>
          <td>
            <span v-if="t.is_default" class="badge badge-active">активный</span>
            <span
              v-else-if="canEdit"
              class="badge badge-clickable"
              :class="{ disabled: workingId === t.id }"
              title="Нажмите, чтобы активировать"
              @click="doSetActive(t)"
              >активировать</span
            >
            <span v-else class="badge">—</span>
          </td>
          <td class="file-cell">{{ t.file }}</td>
          <td class="actions">
            <button class="btn-link" :disabled="workingId === t.id" @click="doDownload(t)">
              Скачать
            </button>
            <button
              v-if="!t.is_default && canEdit"
              class="btn-link"
              :disabled="workingId === t.id"
              @click="doSetActive(t)"
            >
              Активировать
            </button>
            <button
              v-if="isAdmin"
              class="btn-link danger"
              :disabled="workingId === t.id"
              @click="doDelete(t)"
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
.templates-view {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.hint {
  color: #64748b;
  font-size: 0.9rem;
}
.toolbar {
  display: flex;
  gap: 0.5rem;
}
.upload-card {
  padding: 0.9rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.upload-card h3 {
  font-size: 0.95rem;
  color: #334155;
}
.upload-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: end;
}
.upload-row label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.85rem;
  color: #334155;
}
.upload-row input,
.upload-row select {
  padding: 0.4rem 0.6rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
}
.upload-row input[type='file'] {
  padding: 0.2rem;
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
.btn-secondary {
  padding: 0.45rem 0.9rem;
  background: #fff;
  color: #1e40af;
  border: 1px solid #1e40af;
  border-radius: 6px;
  cursor: pointer;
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
  opacity: 0.4;
  cursor: wait;
}
.status {
  color: #334155;
  font-size: 0.9rem;
}
.templates-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}
.templates-table th,
.templates-table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
  font-size: 0.9rem;
}
.templates-table th {
  background: #f1f5f9;
  font-weight: 600;
}
.file-cell {
  font-family: monospace;
  color: #475569;
  font-size: 0.85rem;
}
.actions {
  text-align: right;
  white-space: nowrap;
}
.badge {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 10px;
  font-size: 0.75rem;
  background: #e5e7eb;
  color: #374151;
}
.badge-active {
  background: #dcfce7;
  color: #166534;
}
.badge-clickable {
  background: #e0e7ff;
  color: #1e40af;
  cursor: pointer;
}
.badge-clickable:hover {
  background: #c7d2fe;
}
.badge-clickable.disabled {
  opacity: 0.5;
  cursor: wait;
}
</style>
