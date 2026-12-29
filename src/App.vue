<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { pb } from '@/api/pocketbase'
import {
  startAutoSync,
  online,
  syncing,
  pendingCount,
  lastSyncAt,
  lastError,
  runSync,
  refreshPending,
} from '@/composables/useAutoSync'
import { isSyncRunning, listSyncIssues, resolveSyncIssue } from '@/sync/engine'
import { switchUserDatabase, type OutboxItem } from '@/db'

const sidebarOpen = ref(false)
const theme = ref<'light' | 'dark'>('light')
const user = ref<any>(pb.authStore.model)
const router = useRouter()
const showSyncIssues = ref(false)
const syncIssues = ref<OutboxItem[]>([])
const resolvingIssue = ref<number | null>(null)

pb.authStore.onChange(() => {
  user.value = pb.authStore.model
})

startAutoSync()

onMounted(() => {
  theme.value = (localStorage.getItem('theme') as 'light' | 'dark') || 'light'
  document.documentElement.setAttribute('data-theme', theme.value)
})

watch(theme, (val) => {
  document.documentElement.setAttribute('data-theme', val)
  localStorage.setItem('theme', val)
})

function toggleTheme() {
  theme.value = theme.value === 'light' ? 'dark' : 'light'
}

async function openSyncIssues() {
  syncIssues.value = await listSyncIssues()
  showSyncIssues.value = true
}

function collectionLabel(collection: string) {
  const labels: Record<string, string> = {
    objects: 'Объект',
    cabinets: 'Шкаф',
    racks: 'Стойка',
    boxes: 'Бокс',
    plints: 'Плинт',
    pairs: 'Пара',
    cables: 'Кабель',
    cores: 'Жила',
    cross_connections: 'Кроссировка',
    local_equipment: 'Оборудование',
    lines: 'Линия',
    faults: 'Неисправность',
    fault_types: 'Тип неисправности',
  }
  return labels[collection] || collection
}

async function resolveIssue(item: OutboxItem, choice: 'accept-server' | 'keep-local' | 'retry') {
  if (!item.id || resolvingIssue.value !== null) return
  if (
    choice === 'keep-local' &&
    !confirm(
      'Записать локальную версию поверх текущей версии на сервере? Это может перезаписать чужие изменения.'
    )
  )
    return
  resolvingIssue.value = item.id
  try {
    await resolveSyncIssue(item.id, choice)
    syncIssues.value = await listSyncIssues()
    await refreshPending()
    if (choice === 'retry') await runSync()
    else router.go(0)
  } catch (error: any) {
    alert(`Не удалось обработать конфликт: ${error?.message || error}`)
  } finally {
    resolvingIssue.value = null
  }
}

async function logout() {
  if (isSyncRunning()) {
    alert('Дождитесь завершения синхронизации, затем выйдите из системы.')
    return
  }
  pb.authStore.clear()
  await switchUserDatabase(null)
  router.push('/login')
}

function netTitle() {
  const parts: string[] = []
  if (lastSyncAt.value)
    parts.push(`Последняя синхронизация: ${new Date(lastSyncAt.value).toLocaleString('ru-RU')}`)
  if (lastError.value) parts.push(`Ошибка: ${lastError.value}`)
  parts.push('Нажмите на индикатор для ручной синхронизации')
  return parts.join(' · ')
}
</script>

<template>
  <div class="app-layout">
    <aside :class="{ open: sidebarOpen }">
      <h1>Кроссы</h1>
      <nav>
        <RouterLink to="/" @click="sidebarOpen = false">Главная</RouterLink>
        <RouterLink to="/objects" @click="sidebarOpen = false">Объекты</RouterLink>
        <RouterLink to="/cables" @click="sidebarOpen = false">Кабельные линии</RouterLink>
        <RouterLink to="/lines" @click="sidebarOpen = false">Линии</RouterLink>
        <RouterLink to="/fault-types" @click="sidebarOpen = false">Неисправности</RouterLink>
        <RouterLink to="/journal" @click="sidebarOpen = false">Журнал</RouterLink>
        <RouterLink to="/settings" @click="sidebarOpen = false">Настройки</RouterLink>
        <RouterLink to="/audit" @click="sidebarOpen = false">Журнал операций</RouterLink>
        <RouterLink to="/scheme" @click="sidebarOpen = false">Схема</RouterLink>
      </nav>
    </aside>
    <div v-if="sidebarOpen" class="sidebar-overlay" @click="sidebarOpen = false"></div>
    <main>
      <header class="topbar">
        <button class="menu-toggle" @click="sidebarOpen = !sidebarOpen">☰</button>
        <div class="topbar-spacer"></div>
        <button
          class="theme-toggle"
          @click="toggleTheme"
          :title="theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему'"
        >
          {{ theme === 'light' ? '🌙' : '☀️' }}
        </button>
        <button
          v-if="user"
          class="net-chip"
          :class="{ on: online, off: !online, busy: syncing }"
          :title="netTitle()"
          :disabled="syncing || !online"
          @click="runSync()"
        >
          <span class="dot"></span>{{ syncing ? 'Синхронизация…' : online ? 'Онлайн' : 'Офлайн' }}
        </button>
        <button
          v-if="pendingCount && user"
          class="pending-badge"
          :title="`Не отправлено на сервер: ${pendingCount}. Нажмите для просмотра ошибок и конфликтов.`"
          @click="openSyncIssues"
        >
          📤 {{ pendingCount }} · очередь
        </button>
        <div v-if="user" class="user-chip">
          <span class="user-email">{{ user.email }}</span>
          <span class="user-role" :class="`role-${user.role || 'none'}`">{{
            user.role || 'нет роли'
          }}</span>
          <button class="logout-btn" @click="logout">Выйти</button>
        </div>
        <RouterLink v-else to="/login" class="login-link">Войти</RouterLink>
      </header>
      <div class="content">
        <RouterView />
      </div>
      <div v-if="showSyncIssues" class="modal-backdrop" @click.self="showSyncIssues = false">
        <section class="sync-issues-modal">
          <div class="modal-heading">
            <h2>Проблемы синхронизации</h2>
            <button @click="showSyncIssues = false">Закрыть</button>
          </div>
          <p v-if="!syncIssues.length">
            Ошибок и конфликтов нет. Ожидающие операции будут отправлены автоматически.
          </p>
          <article v-for="item in syncIssues" :key="item.id" class="sync-issue">
            <strong>{{ collectionLabel(item.collection) }} · {{ item.recordId }}</strong>
            <span class="issue-status">{{
              item.status === 'conflicted'
                ? 'Конфликт данных'
                : item.status === 'failed'
                  ? 'Ошибка отправки'
                  : 'Ожидает повторной отправки'
            }}</span>
            <p>{{ item.lastError || 'Подробности отсутствуют.' }}</p>
            <div class="issue-actions">
              <button
                v-if="item.status === 'conflicted'"
                :disabled="resolvingIssue !== null"
                @click="resolveIssue(item, 'accept-server')"
              >
                Принять серверную версию
              </button>
              <button
                v-if="item.status === 'conflicted'"
                :disabled="resolvingIssue !== null"
                @click="resolveIssue(item, 'keep-local')"
              >
                Оставить локальную
              </button>
              <button
                v-if="item.status !== 'conflicted'"
                :disabled="resolvingIssue !== null"
                @click="resolveIssue(item, 'retry')"
              >
                Повторить отправку
              </button>
            </div>
          </article>
        </section>
      </div>
    </main>
  </div>
</template>

<style>
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
body {
  font-family: system-ui, sans-serif;
  background: #f5f5f5;
  color: #222;
}
.app-layout {
  display: flex;
  min-height: 100vh;
}
aside {
  width: 220px;
  background: #1e293b;
  color: #fff;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
aside h1 {
  font-size: 1.1rem;
}
aside nav {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
aside a {
  color: #cbd5e1;
  text-decoration: none;
  padding: 0.4rem 0.6rem;
  border-radius: 6px;
}
aside a.router-link-active {
  background: #334155;
  color: #fff;
}
main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 1rem;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  min-height: 48px;
}
.topbar-spacer {
  flex: 1;
}
.user-chip {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
}
.user-email {
  color: #334155;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-role {
  padding: 0.15rem 0.5rem;
  border-radius: 10px;
  font-size: 0.75rem;
  font-weight: 500;
}
.role-admin {
  background: #fee2e2;
  color: #991b1b;
}
.role-editor {
  background: #dbeafe;
  color: #1e40af;
}
.role-viewer {
  background: #e5e7eb;
  color: #374151;
}
.role-none {
  background: #fef3c7;
  color: #92400e;
}
.net-chip {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.2rem 0.6rem;
  border-radius: 12px;
  font-size: 0.75rem;
  font-weight: 500;
  border: none;
  cursor: pointer;
}
.net-chip.on {
  background: #dcfce7;
  color: #166534;
}
.net-chip.off {
  background: #fee2e2;
  color: #991b1b;
}
.net-chip.busy {
  opacity: 0.7;
  cursor: wait;
}
.net-chip .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}
.pending-badge {
  background: #fbbf24;
  color: #78350f;
  padding: 0.2rem 0.6rem;
  border-radius: 12px;
  font-size: 0.75rem;
  font-weight: 500;
  border: 0;
  cursor: pointer;
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: rgba(15, 23, 42, 0.55);
  display: grid;
  place-items: center;
  padding: 1rem;
}
.sync-issues-modal {
  width: min(760px, 100%);
  max-height: 85vh;
  overflow: auto;
  background: #fff;
  border-radius: 12px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
}
.modal-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.modal-heading button,
.issue-actions button {
  padding: 0.4rem 0.65rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}
.sync-issue {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 0.8rem;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}
.issue-status {
  color: #b45309;
  font-size: 0.85rem;
}
.sync-issue p {
  color: #475569;
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}
.issue-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.logout-btn {
  padding: 0.25rem 0.6rem;
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.logout-btn:hover {
  background: #f1f5f9;
}
.login-link {
  padding: 0.25rem 0.6rem;
  border: 1px solid #1e40af;
  background: #1e40af;
  color: #fff;
  border-radius: 6px;
  text-decoration: none;
  font-size: 0.85rem;
}
.content {
  padding: 1.5rem;
  flex: 1;
}
.menu-toggle {
  display: none;
  background: none;
  border: none;
  font-size: 1.5rem;
  cursor: pointer;
}
@media (max-width: 768px) {
  aside {
    position: fixed;
    inset: 0 auto 0 0;
    width: 240px;
    transform: translateX(-100%);
    transition: transform 0.2s;
    z-index: 10;
  }
  aside.open {
    transform: translateX(0);
  }
  .menu-toggle {
    display: block;
  }
  .user-email {
    max-width: 120px;
  }
  .content {
    padding: 1rem;
  }
}
</style>

<style scoped>
.theme-toggle {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
  padding: 0.25rem 0.5rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 1rem;
  display: flex;
  align-items: center;
  justify-content: center;
}
.theme-toggle:hover {
  background: var(--border-color);
}
.sidebar-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 5;
}
@media (min-width: 769px) {
  .sidebar-overlay {
    display: none;
  }
}
</style>
