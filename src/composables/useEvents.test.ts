import 'fake-indexeddb/auto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventRecord } from '@/db/types'

// useEvents импортирует '@/db': подменяем его настоящей Dexie-БД на fake-indexeddb.
vi.mock('@/db', async () => {
  const Dexie = (await import('dexie')).default
  const db = new Dexie('useEvents-test')
  db.version(1).stores({
    events: 'id, entityType, entityId, eventType, occurredAt, userId, [entityType+entityId]',
  })
  return { db }
})

import { db } from '@/db'
import { createEvent, listEventsByEntity, listEventsByType, useEvents } from './useEvents'

type NewEvent = Omit<EventRecord, 'id'>

const baseEvent = (overrides: Partial<NewEvent> = {}): NewEvent => ({
  entityType: 'pair',
  entityId: 'pair-1',
  eventType: 'measure',
  occurredAt: '2026-01-01T10:00:00.000Z',
  title: 'Измерение',
  ...overrides,
})

const withId = (id: string, overrides: Partial<NewEvent> = {}): EventRecord => ({
  ...baseEvent(overrides),
  id,
})

async function seed(events: EventRecord[]): Promise<void> {
  await db.events.bulkAdd(events)
}

beforeEach(async () => {
  await db.events.clear()
})

afterAll(() => {
  db.close()
})

describe('useEvents: createEvent', () => {
  it('создаёт запись, возвращает её с id и сохраняет в БД', async () => {
    const payload = baseEvent({
      userId: 'user-1',
      details: 'Проверка контактов',
      attachments: ['report.pdf'],
    })

    const created = await createEvent(payload)

    expect(typeof created.id).toBe('string')
    expect(created.id.length).toBeGreaterThan(0)
    expect(created).toEqual({ ...payload, id: created.id })
    expect(await db.events.get(created.id)).toEqual(created)
  })

  it('useEvents возвращает методы composable', () => {
    expect(useEvents()).toEqual({ createEvent, listEventsByEntity, listEventsByType })
  })
})

describe('useEvents: listEventsByEntity', () => {
  it('фильтрует по entityType и entityId', async () => {
    await seed([
      withId('e1', {
        entityType: 'pair',
        entityId: 'pair-1',
        occurredAt: '2026-01-01T10:00:00.000Z',
      }),
      withId('e2', {
        entityType: 'pair',
        entityId: 'pair-2',
        occurredAt: '2026-01-02T10:00:00.000Z',
      }),
      withId('e3', {
        entityType: 'plint',
        entityId: 'pair-1',
        occurredAt: '2026-01-03T10:00:00.000Z',
      }),
      withId('e4', {
        entityType: 'pair',
        entityId: 'pair-1',
        occurredAt: '2026-02-01T10:00:00.000Z',
      }),
    ])

    const result = await listEventsByEntity('pair', 'pair-1')

    expect(result.map((event) => event.id)).toEqual(['e4', 'e1'])
  })
})

describe('useEvents: listEventsByType', () => {
  it('фильтрует по eventType', async () => {
    await seed([
      withId('e1', { eventType: 'cross', occurredAt: '2026-01-01T10:00:00.000Z' }),
      withId('e2', { eventType: 'repair', occurredAt: '2026-01-02T10:00:00.000Z' }),
      withId('e3', { eventType: 'cross', occurredAt: '2026-02-01T10:00:00.000Z' }),
      withId('e4', { eventType: 'maintenance', occurredAt: '2026-03-01T10:00:00.000Z' }),
    ])

    const result = await listEventsByType('cross')

    expect(result.map((event) => event.id)).toEqual(['e3', 'e1'])
  })
})

describe('useEvents: сортировка событий', () => {
  it('возвращает события по occurredAt DESC независимо от порядка добавления', async () => {
    await seed([
      withId('old', {
        entityType: 'box',
        entityId: 'box-1',
        eventType: 'maintenance',
        occurredAt: '2026-01-01T10:00:00.000Z',
      }),
      withId('new', {
        entityType: 'box',
        entityId: 'box-1',
        eventType: 'maintenance',
        occurredAt: '2026-03-01T10:00:00.000Z',
      }),
      withId('mid', {
        entityType: 'box',
        entityId: 'box-1',
        eventType: 'maintenance',
        occurredAt: '2026-02-01T10:00:00.000Z',
      }),
    ])

    expect((await listEventsByEntity('box', 'box-1')).map((event) => event.id)).toEqual([
      'new',
      'mid',
      'old',
    ])
    expect((await listEventsByType('maintenance')).map((event) => event.id)).toEqual([
      'new',
      'mid',
      'old',
    ])
  })
})
