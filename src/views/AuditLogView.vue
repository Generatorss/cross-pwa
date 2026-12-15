<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { db, type ChangeLogEntry } from '@/db'
import { resolveEntityName, entityLabel, ALL_ENTITIES } from '@/utils/auditResolve'

const entries = ref<ChangeLogEntry[]>([])
const entityNames = ref<Record<string, string>>({})
const loading = ref(false)
const limit = ref(100)
const expandedId = ref<string | null>(null)

// === фильтры ===
const filterFrom = ref('')
const filterTo = ref('')
const filterUser = ref('')
const filterOp = ref('')
const filterEntity = ref('')
const filterSearch = ref('')

const OPS = [
  { value: '', label: 'Все операции' },
  { value: 'create', label: 'Создание' },
  { value: 'update', label: 'Изменение' },
  { value: 'delete', label: 'Удаление' },
]

const users = computed(() => {
  const set = new Set<string>()
  for (const e of entries.value) {
    const u = e.user_email || e.user_id
    if (u) set.add(u)
  }
  return Array.from(set).sort()
})

const filtered = computed(() => {
  const from = filterFrom.value ? new Date(filterFrom.value).getTime() : null
  const to = filterTo.value ? new Date(filterTo.value).getTime() + 86400000 : null
  const q = filterSearch.value.trim().toLowerCase()

  return entries.value.filter(e => {
    if (filterOp.value && e.op !== filterOp.value) return false
    if (filterEntity.value && e.entity !== filterEntity.value) return false
    if (filterUser.value) {
      const u = e.user_email || e.user_id
      if (u !== filterUser.value) return false
    }
    if (from !== null || to !== null) {
      const t = e.created ? new Date(e.created).getTime() : 0
      if (from !== null && t < from) return false
      if (to !== null && t > to) return false
    }
    if (q) {
      const name = entityNames.value[`${e.entity}:${e.entity_id}`] || ''
      const hay = `${e.entity} ${e.entity_id} ${name} ${e.op}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const visible = computed(() => filtered.value.slice(0, limit.value))

async function load() {
  loading.value = true
  try {
    const all = await db.changeLog.toArray()
    all.sort((a, b) => (b.created || '').localeCompare(a.created || ''))
    entries.value = all

    // Резолвим имена асинхронно (после отрисовки)
    setTimeout(() => resolveAllNames(), 0)
  } finally {
    loading.value = false
  }
}

async function resolveAllNames() {
  const names = { ...entityNames.value }
  let changed = false
  for (const e of entries.value) {
    const key = `${e.entity}:${e.entity_id}`
    if (names[key]) continue
    const snap = e.op === 'delete' ? e.before : e.after
    try {
      names[key] = await resolveEntityName(e.entity, e.entity_id, snap)
      changed = true
    } catch {
      names[key] = e.entity_id
    }
  }
  if (changed) entityNames.value = names
}

onMounted(load)

// сброс limit при смене фильтров
watch([filterFrom, filterTo, filterUser, filterOp, filterEntity, filterSearch], () => {
  limit.value = 100
})

function fmtDate(s?: string): string {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleString('ru-RU', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id
}

// === diff ===
interface DiffRow {
  field: string
  before: string
  after: string
  changed: boolean
}

function diffRows(entry: ChangeLogEntry): DiffRow[] {
  const b = (entry.before || {}) as Record<string, any>
  const a = (entry.after || {}) as Record<string, any>
  const keys = new Set<string>([...Object.keys(b), ...Object.keys(a)])
  const rows: DiffRow[] = []
  for (const k of keys) {
    if (k === '_serverUpdated' || k === 'created' || k === 'updated') continue
    const bv = b[k]
    const av = a[k]
    const same = JSON.stringify(bv) === JSON.stringify(av)
    rows.push({
      field: k,
      before: bv === undefined ? '—' : formatValue(bv),
      after: av === undefined ? '—' : formatValue(av),
      changed: !same,
    })
  }
  rows.sort((x, y) => Number(y.changed) - Number(x.changed) || x.field.localeCompare(y.field))
  return rows
}

function formatValue(v: any): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string') return v === '' ? '(пусто)' : v
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function entityDisplay(e: ChangeLogEntry): string {
  const key = `${e.entity}:${e.entity_id}`
  return entityNames.value[key] || e.entity_id
}

// === CSV ===
function csvEscape(v: any): string {
  const s = v === null || v === undefined ? '' : String(v)
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function downloadCsv() {
  const rows = filtered.value
  if (!rows.length) { alert('Нет записей для экспорта.'); return }

  const header = ['Дата', 'Пользователь', 'Email', 'Операция', 'Сущность', 'Имя', 'ID', 'Было', 'Стало']
  const lines: string[] = [header.join(';')]

  for (const e of rows) {
    lines.push([
      fmtDate(e.created),
      e.user_id || '',
      e.user_email || '',
      e.op,
      entityLabel(e.entity),
      entityDisplay(e),
      e.entity_id,
      e.before ? JSON.stringify(e.before) : '',
      e.after ? JSON.stringify(e.after) : '',
    ].map(csvEscape).join(';'))
  }

  // BOM для Excel + кириллица
  const csv = '\uFEFF' + lines.join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `Журнал_операций_${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="audit-view">
    <div class="head">
      <h2>Журнал операций</h2>
      <button class="btn-primary" @click="downloadCsv">Скачать CSV</button>
    </div>

    <p class="hint">
      История изменений: кто, когда и что менял. Показано {{ visible.length }} из {{ filtered.length }}
      (всего {{ entries.length }}).
    </p>

    <div class="filters">
      <label>С даты
        <input type="date" v-model="filterFrom" />
      </label>
      <label>По дату
        <input type="date" v-model="filterTo" />
      </label>
      <label>Пользователь
        <select v-model="filterUser">
          <option value="">Все</option>
          <option v-for="u in users" :key="u" :value="u">{{ u }}</option>
        </select>
      </label>
      <label>Операция
        <select v-model="filterOp">
          <option v-for="o in OPS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <label>Сущность
        <select v-model="filterEntity">
          <option value="">Все</option>
          <option v-for="e in ALL_ENTITIES" :key="e" :value="e">{{ entityLabel(e) }}</option>
        </select>
      </label>
      <label class="search-label">Поиск
        <input type="text" v-model="filterSearch" placeholder="имя, ID, операция…" />
      </label>
    </div>

    <div v-if="loading" class="status">Загрузка…</div>

    <div v-else-if="!entries.length" class="status">
      Журнал пуст. Создайте или измените любой объект — запись появится здесь.
    </div>

    <div v-else-if="!filtered.length" class="status">
      По текущим фильтрам ничего не найдено.
    </div>

    <template v-else>
      <table class="audit-table">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Пользователь</th>
            <th>Операция</th>
            <th>Сущность</th>
            <th>Объект</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="e in visible" :key="e.id">
            <tr class="main-row" @click="toggleExpand(e.id)">
              <td>{{ fmtDate(e.created) }}</td>
              <td>{{ e.user_email || e.user_id || '—' }}</td>
              <td>
                <span class="op-badge" :class="`op-${e.op}`">
                  {{ e.op === 'create' ? 'Создание' : e.op === 'update' ? 'Изменение' : 'Удаление' }}
                </span>
              </td>
              <td>{{ entityLabel(e.entity) }}</td>
              <td>{{ entityDisplay(e) }}</td>
              <td class="expand-cell">{{ expandedId === e.id ? '▲' : '▼' }}</td>
            </tr>
            <tr v-if="expandedId === e.id" class="diff-row">
              <td colspan="6">
                <table class="diff-table">
                  <thead>
                    <tr>
                      <th>Поле</th>
                      <th>Было</th>
                      <th>Стало</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="r in diffRows(e)" :key="r.field" :class="{ changed: r.changed }">
                      <td class="field">{{ r.field }}</td>
                      <td>{{ r.before }}</td>
                      <td>{{ r.after }}</td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </template>
        </tbody>
      </table>

      <button v-if="filtered.length > visible.length" class="more-btn" @click="limit += 100">
        Показать ещё 100 (осталось {{ filtered.length - visible.length }})
      </button>
    </template>
  </div>
</template>

<style scoped>
.audit-view { display: flex; flex-direction: column; gap: 1rem; }
.head { display: flex; justify-content: space-between; align-items: center; }
.hint { color: #64748b; font-size: 0.85rem; }
.filters { display: flex; flex-wrap: wrap; gap: 0.6rem; padding: 0.75rem; background: #f8fafc; border-radius: 8px; }
.filters label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem; color: #334155; }
.filters input, .filters select {
  padding: 0.35rem 0.5rem; border: 1px solid #cbd5e1; border-radius: 6px;
  font-size: 0.85rem; min-width: 140px;
}
.search-label input { min-width: 200px; }
.btn-primary { padding: 0.45rem 0.9rem; background: #1e40af; color: #fff; border: none; border-radius: 6px; cursor: pointer; }
.status { color: #334155; font-size: 0.9rem; }
.audit-table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden; }
.audit-table th, .audit-table td { padding: 0.45rem 0.7rem; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 0.85rem; }
.audit-table th { background: #f1f5f9; font-weight: 600; }
.main-row { cursor: pointer; }
.main-row:hover { background: #f8fafc; }
.expand-cell { text-align: center; color: #64748b; width: 24px; }
.op-badge {
  display: inline-block; padding: 0.1rem 0.45rem; border-radius: 10px;
  font-size: 0.75rem; font-weight: 500;
}
.op-create { background: #dcfce7; color: #166534; }
.op-update { background: #dbeafe; color: #1e40af; }
.op-delete { background: #fee2e2; color: #991b1b; }
.diff-row td { background: #f8fafc; padding: 0.75rem; }
.diff-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.diff-table th, .diff-table td { padding: 0.3rem 0.5rem; border: 1px solid #e2e8f0; text-align: left; vertical-align: top; }
.diff-table th { background: #fff; font-weight: 600; }
.diff-table tr.changed { background: #fffbeb; }
.diff-table td.field { font-family: monospace; color: #475569; width: 160px; }
.more-btn {
  align-self: flex-start; padding: 0.45rem 0.9rem; background: #fff;
  color: #1e40af; border: 1px solid #1e40af; border-radius: 6px; cursor: pointer;
}
</style>