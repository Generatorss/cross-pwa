import { db } from '@/db'
import { generatePbId } from '@/utils/id'
import { saveCreate, saveUpdate } from '@/utils/outbox'

export const SETTING_KEYS = {
  ORGANIZATION: 'organization',
  AUTO_SYNC_INTERVAL: 'auto_sync_interval',
} as const

/** Читает значение настройки из локальной БД (Dexie). */
export async function getSetting(key: string, defaultValue = ''): Promise<string> {
  const row = await db.settings.where('key').equals(key).first()
  return row?.value ?? defaultValue
}

/** Сохраняет значение: пишет в Dexie + ставит в outbox (через saveCreate/saveUpdate). */
export async function setSetting(key: string, value: string): Promise<void> {
  const now = new Date().toISOString()
  const existing = await db.settings.where('key').equals(key).first()

  if (existing) {
    await saveUpdate('settings', existing.id, { value, updated: now }, now)
  } else {
    const id = generatePbId()
    const record = { id, key, value, updated: now, created: now }
    await saveCreate('settings', record, { id, key, value, updated: now }, now)
  }
}
