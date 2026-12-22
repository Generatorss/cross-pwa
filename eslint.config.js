import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import eslintConfigPrettier from 'eslint-config-prettier'

export default [
  {
    // Игнорируем служебные папки
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.github/**', 'pb_data/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/essential'],
  {
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      'no-console': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
      'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
      '@typescript-eslint/no-explicit-any': 'warn', // Просто предупреждать об any, не ломая сборку
    },
  },
  eslintConfigPrettier, // Отключаем правила ESLint, которые конфликтуют с Prettier
]