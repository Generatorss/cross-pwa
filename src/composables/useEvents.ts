import { db } from '@/db'
import type { EventRecord } from '@/db'
import { generatePbId } from '@/utils/id'

/** Создаёт запись журнала событий. Журнал append-only. */
export async function createEvent(event: Omit<EventRecord, 'id'>): Promise<EventRecord> {
  const record: EventRecord = { ...event, id: generatePbId() }
  await db.events.add(record)
  return record
}

/** События сущности, сначала самые свежие. */
export async function listEventsByEntity(
  entityType: EventRecord['entityType'],
  entityId: string
): Promise<EventRecord[]> {
  const events = await db.events
    .where('[entityType+entityId]')
    .equals([entityType, entityId])
    .toArray()
  return events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}

/** События заданного типа, сначала самые свежие. */
export async function listEventsByType(
  eventType: EventRecord['eventType']
): Promise<EventRecord[]> {
  const events = await db.events.where('eventType').equals(eventType).toArray()
  return events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}

export function useEvents() {
  return { createEvent, listEventsByEntity, listEventsByType }
}
