<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getSetting, setSetting, SETTING_KEYS } from '@/utils/settings'
import { applyAutoSyncInterval } from '@/composables/useAutoSync'
import { pb } from '@/api/pocketbase'
import TemplatesView from './TemplatesView.vue'
import UsersView from './UsersView.vue'

const route = useRoute()
const router = useRouter()

type Tab = 'general' | 'templates' | 'users'

const activeTab = ref<Tab>(
  route.query.tab === 'templates' ? 'templates' : route.query.tab === 'users' ? 'users' : 'general'
)

const organization = ref('')
const autoSyncInterval = ref<number>(60)
const saving = ref(false)
const saved = ref(false)
const canEdit = computed(() => ['admin', 'editor'].includes(pb.authStore.model?.role || ''))
const isAdmin = computed(() => pb.authStore.model?.role === 'admin')

function setTab(tab: Tab) {
  activeTab.value = tab
  const q: Record<string, any> = { ...route.query }
  if (tab === 'general') delete q.tab
  else q.tab = tab
  router.replace({ query: q })
}

watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'templates') activeTab.value = 'templates'
    else if (tab === 'users') activeTab.value = 'users'
    else activeTab.value = 'general'
  }
)

onMounted(async () => {
  organization.value = await getSetting(SETTING_KEYS.ORGANIZATION, '')
  const rawInterval = await getSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL, '60')
  const parsed = parseInt(rawInterval, 10)
  autoSyncInterval.value = Number.isFinite(parsed) && parsed > 0 ? parsed : 60
})

async function saveGeneral() {
  if (!canEdit.value) {
    alert('Недостаточно прав для изменения настроек')
    return
  }
  const interval = Math.max(5, Math.min(3600, Math.floor(Number(autoSyncInterval.value) || 60)))
  autoSyncInterval.value = interval

  saving.value = true
  saved.value = false
  try {
    await setSetting(SETTING_KEYS.ORGANIZATION, organization.value.trim())
    await setSetting(SETTING_KEYS.AUTO_SYNC_INTERVAL, String(interval))
    await applyAutoSyncInterval()
    saved.value = true
    setTimeout(() => {
      saved.value = false
    }, 2500)
  } catch (e: any) {
    alert(`Ошибка сохранения: ${e?.message || e}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="settings-view">
    <h2>Настройки</h2>

    <div class="tabs">
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'general' }"
        @click="setTab('general')"
      >
        Общие
      </button>
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'templates' }"
        @click="setTab('templates')"
      >
        Шаблоны
      </button>
      <button
        v-if="isAdmin"
        class="tab-btn"
        :class="{ active: activeTab === 'users' }"
        @click="setTab('users')"
      >
        Пользователи
      </button>
    </div>

    <div v-if="activeTab === 'general'" class="tab-panel">
      <section class="setting-group">
        <h3>Организация</h3>
        <p class="hint">Название организации для обложки журнала (тег &lt;Организация&gt;).</p>
        <label>
          Название организации
          <input
            v-model="organization"
            placeholder="например, ООО «Связь-Сервис»"
            :disabled="!canEdit || saving"
          />
        </label>
      </section>

      <section class="setting-group">
        <h3>Автосинхронизация</h3>
        <p class="hint">
          Интервал автоматической синхронизации при наличии неотправленных изменений. Минимум — 5
          секунд, максимум — 3600 (1 час). По умолчанию — 60 секунд.
        </p>
        <label>
          Интервал (в секундах)
          <input
            type="number"
            min="5"
            max="3600"
            v-model.number="autoSyncInterval"
            :disabled="!canEdit || saving"
          />
        </label>
      </section>

      <div class="actions">
        <button class="btn-primary" :disabled="!canEdit || saving" @click="saveGeneral">
          {{ saving ? 'Сохранение…' : 'Сохранить' }}
        </button>
        <span v-if="saved" class="saved-flag">Сохранено</span>
      </div>
    </div>

    <div v-else-if="activeTab === 'templates'" class="tab-panel">
      <TemplatesView />
    </div>

    <div v-else-if="activeTab === 'users'" class="tab-panel">
      <UsersView />
    </div>
  </div>
</template>

<style scoped>
.settings-view {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.tabs {
  display: flex;
  gap: 0.25rem;
  border-bottom: 1px solid #e2e8f0;
}
.tab-btn {
  padding: 0.5rem 1rem;
  background: none;
  border: none;
  cursor: pointer;
  font-size: 0.9rem;
  color: #64748b;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.tab-btn:hover {
  color: #1e40af;
}
.tab-btn.active {
  color: #1e40af;
  border-bottom-color: #1e40af;
  font-weight: 600;
}
.tab-panel {
  padding: 0.5rem 0;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}
.setting-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-width: 600px;
}
.setting-group h3 {
  font-size: 1rem;
  color: #334155;
}
.hint {
  color: #64748b;
  font-size: 0.85rem;
}
label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  font-size: 0.9rem;
  color: #334155;
}
label input {
  padding: 0.45rem 0.6rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.9rem;
}
label input[type='number'] {
  max-width: 160px;
}
.actions {
  display: flex;
  gap: 0.75rem;
  align-items: center;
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
.saved-flag {
  color: #16a34a;
  font-size: 0.85rem;
}
</style>
