<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { pb } from '@/api/pocketbase'

interface UserRecord {
  id: string
  email?: string
  name?: string
  role: string
  created?: string
}

interface CreateUserForm {
  email: string
  name: string
  password: string
  passwordConfirm: string
  role: string
}

function emptyForm(): CreateUserForm {
  return { email: '', name: '', password: '', passwordConfirm: '', role: 'viewer' }
}

const users = ref<UserRecord[]>([])
const loading = ref(false)
const saving = ref(false)
const workingId = ref<string | null>(null)
const showForm = ref(false)
const form = ref<CreateUserForm>(emptyForm())
const error = ref('')

const currentUserId = computed(() => pb.authStore.model?.id)
const isAdmin = computed(() => pb.authStore.model?.role === 'admin')

const ROLES = [
  { value: 'admin', label: 'Администратор' },
  { value: 'editor', label: 'Редактор' },
  { value: 'viewer', label: 'Просмотрщик' },
]

async function load() {
  if (!isAdmin.value) return
  loading.value = true
  error.value = ''
  try {
    await fetchUsers()
    await ensureEmailsVisible()
  } catch (e: any) {
    console.error(e)
    error.value = e?.message || 'Не удалось загрузить пользователей'
  } finally {
    loading.value = false
  }
}

async function fetchUsers() {
  const list = await pb.collection('users').getFullList({ sort: '-created' })
  users.value = list as unknown as UserRecord[]
}

/**
 * PocketBase скрывает email чужих записей при emailVisibility = false.
 * Список доступен только администратору, поэтому для старых записей,
 * созданных до исправления формы, включаем видимость автоматически.
 */
async function ensureEmailsVisible() {
  const hidden = users.value.filter((u) => !u.email)
  if (!hidden.length) return

  for (const user of hidden) {
    try {
      await pb.collection('users').update(user.id, { emailVisibility: true })
    } catch (e) {
      console.error(`Не удалось открыть email пользователя ${user.id}`, e)
    }
  }
  await fetchUsers()
}

onMounted(load)

function openCreate() {
  form.value = emptyForm()
  error.value = ''
  showForm.value = true
}

async function submitCreate() {
  if (!form.value.email.trim()) {
    alert('Введите email')
    return
  }
  if (form.value.password.length < 8) {
    alert('Пароль не менее 8 символов')
    return
  }
  if (form.value.password !== form.value.passwordConfirm) {
    alert('Пароли не совпадают')
    return
  }

  saving.value = true
  try {
    // verified — системное поле PocketBase: администратор через API его не меняет.
    // emailVisibility и name доступны администратору и нужны для списка пользователей.
    await pb.collection('users').create({
      email: form.value.email.trim(),
      name: form.value.name.trim(),
      password: form.value.password,
      passwordConfirm: form.value.passwordConfirm,
      role: form.value.role,
      emailVisibility: true,
    })

    showForm.value = false
    await load()
  } catch (e: any) {
    const data = e?.response?.data
    if (data?.email?.code === 'validation_not_unique') {
      alert(`Пользователь с email «${form.value.email}» уже существует. Укажите другой.`)
    } else if (data?.password?.code) {
      alert(`Пароль не соответствует требованиям: ${data.password.message || 'слишком простой'}`)
    } else if (data?.passwordConfirm?.code) {
      alert('Пароли не совпадают.')
    } else if (data?.role?.code) {
      alert(`Недопустимая роль: ${data.role.message || ''}`)
    } else if (data && typeof data === 'object') {
      const details = Object.entries(data)
        .map(([field, err]: any) => `${field}: ${err?.message || err?.code || 'ошибка'}`)
        .join('; ')
      alert(`Ошибка создания: ${details}`)
    } else {
      alert(`Ошибка создания: ${e?.message || e}`)
    }
  } finally {
    saving.value = false
  }
}

async function changeRole(user: UserRecord, role: string) {
  if (user.id === currentUserId.value) {
    alert('Нельзя изменить роль самому себе')
    return
  }
  workingId.value = user.id
  try {
    await pb.collection('users').update(user.id, { role })
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    workingId.value = null
  }
}

async function removeUser(user: UserRecord) {
  if (user.id === currentUserId.value) {
    alert('Нельзя удалить самого себя')
    return
  }
  if (!confirm(`Удалить пользователя ${user.email}?`)) return
  workingId.value = user.id
  try {
    await pb.collection('users').delete(user.id)
    await load()
  } catch (e: any) {
    alert(`Ошибка: ${e?.message || e}`)
  } finally {
    workingId.value = null
  }
}
</script>

<template>
  <div class="users-view">
    <p class="hint">Управление пользователями системы. Доступно только администраторам.</p>

    <div v-if="!isAdmin" class="status">Только администратор может управлять пользователями.</div>

    <template v-else>
      <div class="head">
        <button class="btn-primary" @click="showForm = !showForm">
          {{ showForm ? 'Отмена' : '+ Пользователь' }}
        </button>
      </div>

      <form v-if="showForm" class="create-form" @submit.prevent="submitCreate">
        <label
          >Email
          <input v-model="form.email" type="email" required />
        </label>
        <label
          >Имя сотрудника
          <input
            v-model="form.name"
            type="text"
            maxlength="100"
            autocomplete="off"
            placeholder="Необязательно"
          />
        </label>
        <label
          >Пароль
          <input v-model="form.password" type="password" required minlength="8" />
        </label>
        <label
          >Подтверждение пароля
          <input v-model="form.passwordConfirm" type="password" required />
        </label>
        <label
          >Роль
          <select v-model="form.role">
            <option v-for="r in ROLES" :key="r.value" :value="r.value">{{ r.label }}</option>
          </select>
        </label>

        <button type="submit" class="btn-primary" :disabled="saving">
          <span v-if="saving" class="spinner"></span>{{ saving ? 'Сохранение…' : 'Добавить' }}
        </button>
      </form>

      <p v-if="error" class="error">{{ error }}</p>
      <div v-if="loading" class="status">Загрузка…</div>
      <div v-else-if="!users.length" class="status">Пользователей нет.</div>

      <table v-else class="users-table">
        <thead>
          <tr>
            <th>Имя</th>
            <th>Email</th>
            <th>Роль</th>
            <th>Создан</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>{{ u.name || '—' }}</td>
            <td>{{ u.email || '—' }}</td>
            <td>
              <select
                :value="u.role"
                :disabled="workingId === u.id || u.id === currentUserId"
                @change="changeRole(u, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="r in ROLES" :key="r.value" :value="r.value">{{ r.label }}</option>
              </select>
            </td>
            <td>{{ u.created ? new Date(u.created).toLocaleString('ru-RU') : '—' }}</td>
            <td class="actions">
              <button
                v-if="u.id !== currentUserId"
                class="btn-link danger"
                :disabled="workingId === u.id"
                @click="removeUser(u)"
              >
                Удалить
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </template>
  </div>
</template>

<style scoped>
.users-view {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.hint {
  color: #64748b;
  font-size: 0.9rem;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.create-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: end;
  padding: 0.9rem;
  background: #f8fafc;
  border-radius: 8px;
}
.create-form label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.85rem;
  color: #334155;
}
.create-form input,
.create-form select {
  padding: 0.4rem 0.6rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.9rem;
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
}
.btn-link.danger {
  color: #b91c1c;
}
.btn-link:disabled {
  opacity: 0.4;
  cursor: wait;
}
.status {
  color: #64748b;
  font-size: 0.9rem;
}
.error {
  color: #b91c1c;
  font-size: 0.85rem;
}
.users-table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}
.users-table th,
.users-table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
  font-size: 0.9rem;
}
.users-table th {
  background: #f1f5f9;
  font-weight: 600;
}
.users-table select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 0.85rem;
}
.actions {
  text-align: right;
}
</style>
