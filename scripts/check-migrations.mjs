import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('../pb_migrations/', import.meta.url))
const files = readdirSync(directory).filter((file) => file.endsWith('.js')).sort()
if (files.length === 0) {
  console.error('Не найдены миграции PocketBase.')
  process.exit(1)
}

let failed = false
for (const file of files) {
  const path = join(directory, file)
  const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' })
  if (result.status !== 0) failed = true
}

if (failed) process.exit(1)
console.log(`Проверен синтаксис миграций: ${files.length}`)
