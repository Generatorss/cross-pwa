<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { db, type ChangeLogEntry } from '@/db'
import { pb } from '@/api/pocketbase'
import { resolveEntityName, entityLabel, ALL_ENTITIES } from '@/utils/auditResolve'
import {
  archiveEntries,
  clearAuditPeriod,
  type PeriodFilter,
  type ClearProgress,
} from '@/utils/auditAdmin'
import { pullChangeLog } from '@/sync/engine'

const MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
]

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

const isAdmin = computed(() => pb.authStore.model?.role === 'admin')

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

  return entries.value.filter((e: ChangeLogEntry) => {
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

watch([filterFrom, filterTo, filterUser, filterOp, filterEntity, filterSearch], () => {
  limit.value = 100
})

function fmtDate(s?: string): string {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleString('ru-RU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id
}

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

function csvEscape(v: any): string {
  const s = v === null || v === undefined ? '' : String(v)
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function downloadCsv() {
  const rows = filtered.value
  if (!rows.length) {
    alert('Нет записей для экспорта.')
    return
  }

  const header = [
    'Дата',
    'Пользователь',
    'Email',
    'Операция',
    'Сущность',
    'Имя',
    'ID',
    'Было',
    'Стало',
  ]
  const lines: string[] = [header.join(';')]
  for (const e of rows) {
    lines.push(
      [
        fmtDate(e.created),
        e.user_id || '',
        e.user_email || '',
        e.op,
        entityLabel(e.entity),
        entityDisplay(e),
        e.entity_id,
        e.before ? JSON.stringify(e.before) : '',
        e.after ? JSON.stringify(e.after) : '',
      ]
        .map(csvEscape)
        .join(';')
    )
  }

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

// === Админ-панель: очистка журнала ===
const showAdminPanel = ref(false)
const periodMode = ref<'all' | 'year' | 'month' | 'custom'>('all')
const selYear = ref<number>(new Date().getFullYear())
const selMonth = ref<number>(new Date().getMonth() + 1)
const customFrom = ref('')
const customTo = ref('')

const archiveJson = ref(true)
const archiveCsv = ref(true)

const pullingFromServer = ref(false)
const clearing = ref(false)
const clearProgress = ref<ClearProgress | null>(null)
const clearError = ref('')

const availableYears = computed(() => {
  const ys = new Set<number>()
  for (const e of entries.value) {
    if (e.created) {
      const y = new Date(e.created).getFullYear()
      if (!isNaN(y)) ys.add(y)
    }
  }
  if (!ys.size) ys.add(new Date().getFullYear())
  return Array.from(ys).sort((a, b) => b - a)
})

const periodFilter = computed<PeriodFilter>(() => {
  if (periodMode.value === 'all') return { from: null, to: null }
  if (periodMode.value === 'year') {
    const y = selYear.value
    return { from: new Date(y, 0, 1, 0, 0, 0, 0), to: new Date(y, 11, 31, 23, 59, 59, 999) }
  }
  if (periodMode.value === 'month') {
    const y = selYear.value
    const m = selMonth.value - 1
    return { from: new Date(y, m, 1, 0, 0, 0, 0), to: new Date(y, m + 1, 0, 23, 59, 59, 999) }
  }
  const from = customFrom.value ? new Date(customFrom.value + 'T00:00:00') : null
  const to = customTo.value ? new Date(customTo.value + 'T23:59:59.999') : null
  return { from, to }
})

const affectedEntries = computed<ChangeLogEntry[]>(() => {
  const p = periodFilter.value
  return entries.value.filter((e: ChangeLogEntry) => {
    if (!e.created) return true
    const t = new Date(e.created).getTime()
    if (p.from && t < p.from.getTime()) return false
    if (p.to && t > p.to.getTime()) return false
    return true
  })
})

async function openAdminPanel() {
  if (!isAdmin.value) return
  showAdminPanel.value = true
  clearError.value = ''
  clearProgress.value = null
  periodMode.value = 'all'
  selYear.value = new Date().getFullYear()
  selMonth.value = new Date().getMonth() + 1
  customFrom.value = ''
  customTo.value = ''

  if (navigator.onLine && pb.authStore.isValid) {
    pullingFromServer.value = true
    try {
      await pullChangeLog()
      await load()
    } catch (e: any) {
      console.warn('pull failed', e)
    } finally {
      pullingFromServer.value = false
    }
  }
}

function closeAdminPanel() {
  if (clearing.value) return
  showAdminPanel.value = false
  clearProgress.value = null
  clearError.value = ''
}

async function doArchiveAndClear() {
  if (!isAdmin.value || clearing.value) return
  const list = affectedEntries.value
  if (!list.length) {
    alert('Нет записей в выбранном периоде.')
    return
  }
  if (!archiveJson.value && !archiveCsv.value) {
    alert('Выберите хотя бы один формат архива (JSON или CSV).')
    return
  }

  const formats = [archiveJson.value && 'JSON', archiveCsv.value && 'CSV']
    .filter(Boolean)
    .join(' + ')
  const ok = confirm(
    `Архивировать ${list.length} записей (${formats}) и удалить их безвозвратно?\n\n` +
      `Файлы архива будут скачаны в папку «Загрузки». Если браузер попросит разрешение на скачивание — нажмите «Разрешить».`
  )
  if (!ok) return

  clearing.value = true
  clearError.value = ''
  clearProgress.value = { total: list.length, deleted: 0, failed: 0, phase: 'server' }

  try {
    // 1. Архив
    await archiveEntries(list, { json: archiveJson.value, csv: archiveCsv.value })

    // 2. Небольшая пауза — дать браузеру обработать скачивание
    await new Promise((r) => setTimeout(r, 500))

    // 3. Удаление
    const result = await clearAuditPeriod(list, (p) => {
      clearProgress.value = { ...p }
    })

    // 4. Перезагрузка
    expandedId.value = null
    limit.value = 100
    await load()

    if (result.failed > 0) {
      alert(`Удалено: ${result.deleted}. Ошибок: ${result.failed}. Подробности — в консоли.`)
    } else {
      alert(`Удалено ${result.deleted} записей. Архив: ${formats}.`)
    }
    showAdminPanel.value = false
    clearProgress.value = null
  } catch (e: any) {
    clearError.value = e?.message || String(e)
    console.error(e)
  } finally {
    clearing.value = false
  }
}

async function doClearWithoutArchive() {
  if (!isAdmin.value || clearing.value) return
  const list = affectedEntries.value
  if (!list.length) {
    alert('Нет записей в выбранном периоде.')
    return
  }

  const ok = confirm(`Удалить ${list.length} записей БЕЗ архива?\n\nЭто действие необратимо.`)
  if (!ok) return

  clearing.value = true
  clearError.value = ''
  clearProgress.value = { total: list.length, deleted: 0, failed: 0, phase: 'server' }

  try {
    const result = await clearAuditPeriod(list, (p) => {
      clearProgress.value = { ...p }
    })
    expandedId.value = null
    limit.value = 100
    await load()

    if (result.failed > 0) {
      alert(`Удалено: ${result.deleted}. Ошибок: ${result.failed}.`)
    } else {
      alert(`Удалено ${result.deleted} записей.`)
    }
    showAdminPanel.value = false
    clearProgress.value = null
  } catch (e: any) {
    clearError.value = e?.message || String(e)
    console.error(e)
  } finally {
    clearing.value = false
  }
}

function progressPercent(p: ClearProgress): number {
  if (!p.total) return 0
  return Math.round(((p.deleted + p.failed) / p.total) * 100)
}
</script>

<template>
  <div class="audit-view">
    <div class="head">
      <h2>Журнал операций</h2>
      <div class="head-actions">
        <button class="btn-primary" @click="downloadCsv">Скачать CSV</button>
        <button v-if="isAdmin" class="btn-danger" @click="openAdminPanel">
          Управление журналом
        </button>
      </div>
    </div>

    <p class="hint">
      История изменений: кто, когда и что менял. Показано {{ visible.length }} из
      {{ filtered.length }} (всего {{ entries.length }}).
    </p>

    <div class="filters">
      <label>С даты<input type="date" v-model="filterFrom" /></label>
      <label>По дату<input type="date" v-model="filterTo" /></label>
      <label
        >Пользователь
        <select v-model="filterUser">
          <option value="">Все</option>
          <option v-for="u in users" :key="u" :value="u">{{ u }}</option>
        </select>
      </label>
      <label
        >Операция
        <select v-model="filterOp">
          <option v-for="o in OPS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <label
        >Сущность
        <select v-model="filterEntity">
          <option value="">Все</option>
          <option v-for="e in ALL_ENTITIES" :key="e" :value="e">{{ entityLabel(e) }}</option>
        </select>
      </label>
      <label class="search-label"
        >Поиск
        <input type="text" v-model="filterSearch" placeholder="имя, ID, операция…" />
      </label>
    </div>

    <div v-if="loading" class="status">Загрузка…</div>
    <div v-else-if="!entries.length" class="status">
      Журнал пуст. Создайте или измените любой объект — запись появится здесь.
    </div>
    <div v-else-if="!filtered.length" class="status">По текущим фильтрам ничего не найдено.</div>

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
                  {{
                    e.op === 'create' ? 'Создание' : e.op === 'update' ? 'Изменение' : 'Удаление'
                  }}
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

    <!-- Модалка управления журналом -->
    <div v-if="showAdminPanel" class="modal-backdrop" @click.self="closeAdminPanel">
      <section class="admin-modal">
        <div class="modal-heading">
          <h3>Управление журналом операций</h3>
          <button class="close-btn" :disabled="clearing" @click="closeAdminPanel">Закрыть</button>
        </div>

        <p v-if="pullingFromServer" class="info">Подтягиваем актуальные записи с сервера…</p>

        <div class="section">
          <div class="section-title">Период очистки</div>
          <div class="period-modes">
            <label
              ><input type="radio" v-model="periodMode" value="all" :disabled="clearing" /> Весь
              журнал</label
            >
            <label
              ><input type="radio" v-model="periodMode" value="year" :disabled="clearing" /> За
              год</label
            >
            <label
              ><input type="radio" v-model="periodMode" value="month" :disabled="clearing" /> За
              месяц</label
            >
            <label
              ><input type="radio" v-model="periodMode" value="custom" :disabled="clearing" />
              Произвольный период</label
            >
          </div>

          <div v-if="periodMode === 'year'" class="period-detail">
            Год:&nbsp;
            <select v-model.number="selYear" :disabled="clearing">
              <option v-for="y in availableYears" :key="y" :value="y">{{ y }}</option>
            </select>
          </div>

          <div v-if="periodMode === 'month'" class="period-detail">
            Год:&nbsp;
            <select v-model.number="selYear" :disabled="clearing">
              <option v-for="y in availableYears" :key="y" :value="y">{{ y }}</option>
            </select>
            &nbsp;Месяц:&nbsp;
            <select v-model.number="selMonth" :disabled="clearing">
              <option v-for="(m, i) in MONTHS" :key="i" :value="i + 1">{{ m }}</option>
            </select>
          </div>

          <div v-if="periodMode === 'custom'" class="period-detail">
            С:&nbsp;<input type="date" v-model="customFrom" :disabled="clearing" />
            &nbsp;По:&nbsp;<input type="date" v-model="customTo" :disabled="clearing" />
          </div>
        </div>

        <div class="section">
          <div class="section-title">Архив перед удалением</div>
          <div class="archive-opts">
            <label
              ><input type="checkbox" v-model="archiveJson" :disabled="clearing" /> JSON (полный
              бэкап)</label
            >
            <label
              ><input type="checkbox" v-model="archiveCsv" :disabled="clearing" /> CSV (для
              Excel)</label
            >
          </div>
          <p class="hint-small">
            Файлы скачаются в папку «Загрузки». При первом скачивании браузер может спросить
            разрешение — нажмите «Разрешить».
          </p>
        </div>

        <div class="summary">
          Будет затронуто записей: <strong>{{ affectedEntries.length }}</strong>
        </div>

        <div v-if="clearProgress" class="progress-box">
          <div class="progress-label">
            {{ clearProgress.phase === 'server' ? 'Удаление на сервере' : 'Удаление локально' }}…
            {{ clearProgress.deleted }} / {{ clearProgress.total }}
            <span v-if="clearProgress.failed" class="fail-note">
              (ошибок: {{ clearProgress.failed }})</span
            >
          </div>
          <progress
            :value="progressPercent(clearProgress)"
            :max="100"
            class="progress-bar"
          ></progress>
        </div>

        <p v-if="clearError" class="error">{{ clearError }}</p>

        <div class="modal-actions">
          <button class="btn-ghost" :disabled="clearing" @click="closeAdminPanel">Отмена</button>
          <button
            class="btn-danger"
            :disabled="
              clearing ||
              pullingFromServer ||
              affectedEntries.length === 0 ||
              (!archiveJson && !archiveCsv)
            "
            @click="doArchiveAndClear"
          >
            {{ clearing ? 'Выполняется…' : 'Архивировать и очистить' }}
          </button>
          <button
            class="btn-danger-outline"
            :disabled="clearing || pullingFromServer || affectedEntries.length === 0"
            @click="doClearWithoutArchive"
          >
            Очистить без архива
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.audit-view {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.head-actions {
  display: flex;
  gap: 0.5rem;
}
.hint {
  color: #64748b;
  font-size: 0.85rem;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  padding: 0.75rem;
  background: #f8fafc;
  border-radius: 8px;
}
.filters label {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  font-size: 0.8rem;
  color: #334155;
}
.filters input,
.filters select {
  padding: 0.35rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
  min-width: 140px;
}
.search-label input {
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
.btn-danger {
  padding: 0.45rem 0.9rem;
  background: #b91c1c;
  color: #fff;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}
.btn-danger:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-danger-outline {
  padding: 0.45rem 0.9rem;
  background: #fff;
  color: #b91c1c;
  border: 1px solid #b91c1c;
  border-radius: 6px;
  cursor: pointer;
}
.btn-danger-outline:disabled {
  opacity: 0.5;
  cursor: not-allowed;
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
  cursor: not-allowed;
}
.status {
  color: #334155;
  font-size: 0.9rem;
}

.audit-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}
.audit-table th,
.audit-table td {
  padding: 0.45rem 0.7rem;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
  font-size: 0.85rem;
}
.audit-table th {
  background: #f1f5f9;
  font-weight: 600;
}
.main-row {
  cursor: pointer;
}
.main-row:hover {
  background: #f8fafc;
}
.expand-cell {
  text-align: center;
  color: #64748b;
  width: 24px;
}
.op-badge {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 10px;
  font-size: 0.75rem;
  font-weight: 500;
}
.op-create {
  background: #dcfce7;
  color: #166534;
}
.op-update {
  background: #dbeafe;
  color: #1e40af;
}
.op-delete {
  background: #fee2e2;
  color: #991b1b;
}
.diff-row td {
  background: #f8fafc;
  padding: 0.75rem;
}
.diff-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}
.diff-table th,
.diff-table td {
  padding: 0.3rem 0.5rem;
  border: 1px solid #e2e8f0;
  text-align: left;
  vertical-align: top;
}
.diff-table th {
  background: #fff;
  font-weight: 600;
}
.diff-table tr.changed {
  background: #fffbeb;
}
.diff-table td.field {
  font-family: monospace;
  color: #475569;
  width: 160px;
}
.more-btn {
  align-self: flex-start;
  padding: 0.45rem 0.9rem;
  background: #fff;
  color: #1e40af;
  border: 1px solid #1e40af;
  border-radius: 6px;
  cursor: pointer;
}

/* Модалка */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(15, 23, 42, 0.55);
  display: grid;
  place-items: center;
  padding: 1rem;
}
.admin-modal {
  width: min(560px, 100%);
  max-height: 90vh;
  overflow: auto;
  background: #fff;
  border-radius: 12px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
}
.modal-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.modal-heading h3 {
  margin: 0;
  font-size: 1.05rem;
}
.close-btn {
  background: none;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 0.3rem 0.6rem;
  cursor: pointer;
  font-size: 0.85rem;
}
.close-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.section-title {
  font-size: 0.9rem;
  font-weight: 600;
  color: #334155;
}
.period-modes,
.archive-opts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}
.period-modes label,
.archive-opts label {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.9rem;
  cursor: pointer;
}
.period-detail {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-wrap: wrap;
  font-size: 0.9rem;
}
.period-detail select,
.period-detail input {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
}
.hint-small {
  font-size: 0.78rem;
  color: #64748b;
}
.summary {
  padding: 0.5rem 0.75rem;
  background: #f1f5f9;
  border-radius: 6px;
  font-size: 0.9rem;
}
.info {
  padding: 0.5rem 0.75rem;
  background: #dbeafe;
  color: #1e40af;
  border-radius: 6px;
  font-size: 0.85rem;
}
.progress-box {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.progress-label {
  font-size: 0.85rem;
  color: #334155;
}
.fail-note {
  color: #b91c1c;
}
.progress-bar {
  width: 100%;
  height: 10px;
}
.error {
  color: #b91c1c;
  font-size: 0.85rem;
  padding: 0.5rem 0.75rem;
  background: #fee2e2;
  border-radius: 6px;
}
.modal-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  justify-content: flex-end;
}
</style>
