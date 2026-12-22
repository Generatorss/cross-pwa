import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  test: {
    globals: true, // Позволяет использовать describe, it, expect без импорта
    environment: 'jsdom', // Эмулируем браузер
  },
})