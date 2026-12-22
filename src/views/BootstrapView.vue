<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { pb } from '@/api/pocketbase'
import { switchUserDatabase } from '@/db'
import { runSync } from '@/composables/useAutoSync'

const router = useRouter()
const email = ref('')
const password = ref('')
const passwordConfirm = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  error.value = ''
  if (!email.value.trim()) {
    error.value = 'Введите email'
    return
  }
  if (password.value.length < 8) {
    error.value = 'Пароль не менее 8 символов'
    return
  }
  if (password.value !== passwordConfirm.value) {
    error.value = 'Пароли не совпадают'
    return
  }

  busy.value = true
  try {
    await pb.send('/bootstrap/admin', {
      method: 'POST',
      body: {
        email: email.value.trim(),
        password: password.value,
        passwordConfirm: passwordConfirm.value,
      },
    })
    await pb.collection('users').authWithPassword(email.value.trim(), password.value)
    await switchUserDatabase(pb.authStore.model?.id || null)
    router.push('/objects')
    await runSync()
  } catch (e: any) {
    error.value = e?.message || 'Ошибка создания администратора'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="bootstrap">
    <h2>Первичная настройка</h2>
    <p class="hint">
      Создайте администратора системы. Это можно сделать только один раз — при первом запуске.
    </p>
    <form @submit.prevent="submit">
      <label
        >Email
        <input v-model="email" type="email" required autocomplete="username" />
      </label>
      <label
        >Пароль
        <input v-model="password" type="password" required autocomplete="new-password" />
      </label>
      <label
        >Подтверждение пароля
        <input v-model="passwordConfirm" type="password" required autocomplete="new-password" />
      </label>
      <button type="submit" :disabled="busy">
        {{ busy ? 'Создание…' : 'Создать администратора' }}
      </button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </div>
</template>

<style scoped>
.bootstrap {
  max-width: 360px;
  margin: 2rem auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.hint {
  color: #64748b;
  font-size: 0.9rem;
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
  margin-top: 0.75rem;
  padding: 0.6rem;
  background: #1e40af;
  color: #fff;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.error {
  color: #b91c1c;
  font-size: 0.9rem;
}
</style>
