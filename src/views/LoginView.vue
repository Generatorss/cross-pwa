<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { pb, pbUrlMissing } from '@/api/pocketbase'
import { switchUserDatabase } from '@/db'
import { runSync } from '@/composables/useAutoSync'

const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
const router = useRouter()

async function submit() {
  error.value = ''
  busy.value = true
  try {
    await pb.collection('users').authWithPassword(email.value, password.value)
    await switchUserDatabase(pb.authStore.model?.id || null)
    router.push('/objects')
    await runSync()
  } catch (e: any) {
    error.value = e?.message || 'Ошибка входа'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="login">
    <h2>Вход</h2>
    <p v-if="pbUrlMissing" class="warn">
      Адрес PocketBase не задан. Создайте файл <code>.env</code> по образцу
      <code>.env.example</code> и укажите <code>VITE_PB_URL</code>.
    </p>
    <form @submit.prevent="submit">
      <label>
        Email
        <input v-model="email" type="email" required autocomplete="username" />
      </label>
      <label>
        Пароль
        <input v-model="password" type="password" required autocomplete="current-password" />
      </label>
      <button type="submit" :class="{ loading: busy }" :disabled="busy">
        {{ busy ? 'Вход…' : 'Войти' }}
      </button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </div>
</template>

<style scoped>
.login {
  max-width: 320px;
  margin: 2rem auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
input {
  padding: 0.5rem;
  border: 1px solid #ccc;
  border-radius: 6px;
}
button {
  margin-top: 0.75rem; /* зазор от поля пароля до кнопки */
  padding: 0.6rem;
  color: #fff;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  background: linear-gradient(90deg, #1e40af 0%, #3b82f6 50%, #1e40af 100%);
  background-size: 200% 100%;
  background-position: 0% 50%;
  transition:
    background-position 0.6s ease,
    box-shadow 0.2s ease;
}
button:hover:not(:disabled) {
  background-position: 100% 50%; /* лёгкий сдвиг градиента при наведении */
  box-shadow: 0 4px 12px rgba(30, 64, 175, 0.25);
}
button:disabled {
  opacity: 0.85;
  cursor: progress;
}
/* во время входа — бесконечная плавная «переливка» градиента */
button.loading {
  animation: gradientMove 1.6s linear infinite;
}
@keyframes gradientMove {
  0% {
    background-position: 0% 50%;
  }
  100% {
    background-position: 200% 50%;
  }
}
.error {
  color: #b91c1c;
  font-size: 0.9rem;
}
.warn {
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fcd34d;
  border-radius: 6px;
  padding: 0.6rem 0.8rem;
  font-size: 0.85rem;
}
.warn code {
  background: #fde68a;
  padding: 0 0.2rem;
  border-radius: 3px;
}
</style>
