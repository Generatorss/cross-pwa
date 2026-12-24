import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// templates.ts импортирует '@/api/pocketbase' и '@/db' — моки обязательны.
// Таблицы имитируют используемые модулем цепочки Dexie (toArray, get, put, clear,
// update, delete, where('type').equals(...).and(...).toArray()) и transaction.
type TemplateRow = {
  id: string
  name: string
  type: string
  file: string
  is_default: boolean
  updated?: string
  collectionId?: string
  collectionName?: string
  fileBuffer?: ArrayBuffer
}

const h = vi.hoisted(() => {
  const templates: TemplateRow[] = []

  const collectionApi = {
    getFullList: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  }

  const pb = {
    collection: vi.fn(() => collectionApi),
    files: { getUrl: vi.fn(), getToken: vi.fn() },
  }

  const db = {
    templates: {
      toArray: vi.fn(async () => templates.slice()),
      get: vi.fn(async (id: string) => templates.find((row) => row.id === id)),
      put: vi.fn(async (row: TemplateRow) => {
        const index = templates.findIndex((item) => item.id === row.id)
        if (index >= 0) templates[index] = row
        else templates.push(row)
        return row.id
      }),
      clear: vi.fn(async () => {
        templates.length = 0
      }),
      delete: vi.fn(async (id: string) => {
        const index = templates.findIndex((item) => item.id === id)
        if (index >= 0) templates.splice(index, 1)
      }),
      update: vi.fn(async (id: string, patch: Partial<TemplateRow>) => {
        const row = templates.find((item) => item.id === id)
        if (!row) return 0
        Object.assign(row, patch)
        return 1
      }),
      where: vi.fn((field: keyof TemplateRow) => ({
        equals: (value: unknown) => {
          const matches = () => templates.filter((row) => row[field] === value)
          return {
            first: async () => matches()[0] ?? null,
            toArray: async () => matches(),
            and: (predicate: (row: TemplateRow) => boolean) => ({
              toArray: async () => matches().filter(predicate),
            }),
          }
        },
      })),
    },
    transaction: vi.fn(
      async (_mode: string, _table: unknown, callback: () => Promise<unknown>) => callback()
    ),
  }

  // pbUrlMissing — живой флаг: геттер в vi.mock отдаёт актуальное значение.
  const flags = { pbUrlMissing: true }

  return { templates, collectionApi, pb, db, flags }
})

const fetchMock = vi.fn()
const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:mock-url')
const revokeObjectURL = vi.fn()

vi.mock('@/db', () => ({ db: h.db }))

vi.mock('@/api/pocketbase', () => ({
  pb: h.pb,
  get pbUrlMissing() {
    return h.flags.pbUrlMissing
  },
}))

import {
  listTemplates,
  getActiveTemplate,
  uploadTemplate,
  setActiveTemplate,
  deleteTemplate,
  readTemplateFileBuffer,
  downloadTemplateFile,
  downloadSampleTemplate,
  downloadSampleCover,
  refreshTemplates,
  type TemplateRecord,
} from './templates'
import { isXlsxBuffer } from './zipCheck'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const BASE_TIME = Date.UTC(2026, 2, 1, 12, 0, 0)

let clock = BASE_TIME
let nowIso = new Date(BASE_TIME).toISOString()
let clicked: { href: string | null; download: string }[] = []

function makeBuffer(bytes: number[] = [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]) {
  const buffer = new ArrayBuffer(bytes.length)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

const HTML_BUFFER = (): ArrayBuffer => makeBuffer([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e])

function makeRecord(overrides: Partial<TemplateRecord> = {}): TemplateRecord {
  return {
    id: 't1',
    name: 'Шаблон',
    type: 'journal_page',
    file: 't1.xlsx',
    is_default: false,
    ...overrides,
  }
}

function makeFile(buffer: ArrayBuffer): File {
  const file = new File(['содержимое'], 'template.xlsx', { type: XLSX_MIME })
  Object.defineProperty(file, 'arrayBuffer', { value: vi.fn(async () => buffer) })
  return file
}

function okResponse(buffer: ArrayBuffer) {
  return { ok: true, arrayBuffer: vi.fn(async () => buffer) }
}

function notFoundResponse() {
  return { ok: false, status: 404, arrayBuffer: vi.fn() }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.templates.length = 0
  h.flags.pbUrlMissing = true

  h.pb.collection.mockReset().mockImplementation(() => h.collectionApi)
  h.pb.files.getUrl.mockReset().mockReturnValue('https://files.test/template.xlsx')
  h.pb.files.getToken.mockReset().mockRejectedValue(new Error('токен недоступен'))
  h.collectionApi.getFullList.mockReset().mockResolvedValue([])
  h.collectionApi.create.mockReset().mockResolvedValue(makeRecord())
  h.collectionApi.update.mockReset().mockResolvedValue(undefined)
  h.collectionApi.delete.mockReset().mockResolvedValue(undefined)

  fetchMock.mockReset().mockRejectedValue(new Error('неожиданный сетевой запрос'))
  vi.stubGlobal('fetch', fetchMock)

  clock += 60_000
  nowIso = new Date(clock).toISOString()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(clock)

  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  })
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()

  clicked = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.getAttribute('href'), download: this.download })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('listTemplates: сортировка и фильтрация', () => {
  it('пустой локальный список возвращает []', async () => {
    expect(await listTemplates()).toEqual([])
    expect(h.collectionApi.getFullList).not.toHaveBeenCalled()
  })

  it('сортирует по updated от новых к старым', async () => {
    h.templates.push(
      makeRecord({ id: 'old', updated: '2025-01-01T00:00:00.000Z' }),
      makeRecord({ id: 'new', updated: '2025-03-01T00:00:00.000Z' }),
      makeRecord({ id: 'mid', updated: '2025-02-01T00:00:00.000Z' })
    )
    expect((await listTemplates()).map((t) => t.id)).toEqual(['new', 'mid', 'old'])
  })

  it('записи без updated оказываются в конце', async () => {
    h.templates.push(
      makeRecord({ id: 'no-date' }),
      makeRecord({ id: 'jan', updated: '2025-01-01T00:00:00.000Z' }),
      makeRecord({ id: 'mar', updated: '2025-03-01T00:00:00.000Z' })
    )
    expect((await listTemplates()).map((t) => t.id)).toEqual(['mar', 'jan', 'no-date'])
  })

  it('фильтрует по типу journal_page', async () => {
    h.templates.push(
      makeRecord({ id: 'j1', type: 'journal_page' }),
      makeRecord({ id: 'c1', type: 'cover' }),
      makeRecord({ id: 'j2', type: 'journal_page' })
    )
    expect((await listTemplates('journal_page')).map((t) => t.id).sort()).toEqual(['j1', 'j2'])
  })

  it('фильтрует по типу cover', async () => {
    h.templates.push(
      makeRecord({ id: 'j1', type: 'journal_page' }),
      makeRecord({ id: 'c1', type: 'cover' }),
      makeRecord({ id: 'c2', type: 'cover' })
    )
    expect((await listTemplates('cover')).map((t) => t.id).sort()).toEqual(['c1', 'c2'])
  })

  it('фильтр по типу schedule, которого нет, возвращает []', async () => {
    h.templates.push(makeRecord({ id: 'j1', type: 'journal_page' }))
    expect(await listTemplates('schedule')).toEqual([])
  })

  it('без type возвращает шаблоны всех типов', async () => {
    h.templates.push(
      makeRecord({ id: 'j1', type: 'journal_page' }),
      makeRecord({ id: 'c1', type: 'cover' }),
      makeRecord({ id: 's1', type: 'schedule' })
    )
    expect((await listTemplates()).map((t) => t.id).sort()).toEqual(['c1', 'j1', 's1'])
  })
})

describe('listTemplates: withCollection', () => {
  it('добавляет collectionName = templates, если коллекция не задана', async () => {
    h.templates.push(makeRecord({ id: 'bare' }))
    const [row] = await listTemplates()
    expect(row.collectionName).toBe('templates')
    expect(row.collectionId).toBeUndefined()
  })

  it('не перезаписывает готовые collectionName и collectionId', async () => {
    h.templates.push(
      makeRecord({ id: 'a', collectionName: 'my-collection' }),
      makeRecord({ id: 'b', collectionId: 'cid' })
    )
    const byId = new Map((await listTemplates()).map((t) => [t.id, t]))
    expect(byId.get('a')?.collectionName).toBe('my-collection')
    expect(byId.get('b')?.collectionId).toBe('cid')
    expect(byId.get('b')?.collectionName).toBeUndefined()
  })
})

describe('listTemplates: синхронизация с сервером', () => {
  it('при online и устаревшем кеше загружает шаблоны с сервера в базу', async () => {
    h.flags.pbUrlMissing = false
    h.collectionApi.getFullList.mockResolvedValue([
      makeRecord({
        id: 's1',
        name: 'Старый',
        type: 'journal_page',
        file: 's1.xlsx',
        updated: '2025-01-01T00:00:00.000Z',
      }),
      makeRecord({
        id: 's2',
        name: 'Новый',
        type: 'cover',
        file: 's2.xlsx',
        is_default: true,
        updated: '2025-03-01T00:00:00.000Z',
      }),
    ])
    const list = await listTemplates()
    expect(h.collectionApi.getFullList).toHaveBeenCalledWith({ sort: '-updated' })
    expect(list.map((t) => t.id)).toEqual(['s2', 's1'])
    expect(h.templates).toHaveLength(2)
    expect(h.templates.every((t) => t.collectionName === 'templates')).toBe(true)
  })

  it('при ошибке сервера возвращает локальный кеш и пишет warning', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 'local', updated: '2025-01-01T00:00:00.000Z' }))
    h.collectionApi.getFullList.mockRejectedValue(new Error('сеть недоступна'))
    const list = await listTemplates()
    expect(list.map((t) => t.id)).toEqual(['local'])
    expect(console.warn).toHaveBeenCalled()
  })

  it('без сети (navigator.onLine === false) сервер не вызывается', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 'local' }))
    const list = await listTemplates()
    expect(list.map((t) => t.id)).toEqual(['local'])
    expect(h.collectionApi.getFullList).not.toHaveBeenCalled()
    online.mockRestore()
  })

  it('в пределах 30 секунд повторно не синхронизирует, а после — синхронизирует', async () => {
    h.flags.pbUrlMissing = false
    await listTemplates()
    expect(h.collectionApi.getFullList).toHaveBeenCalledTimes(1)
    vi.setSystemTime(clock + 29_999)
    await listTemplates()
    expect(h.collectionApi.getFullList).toHaveBeenCalledTimes(1)
    vi.setSystemTime(clock + 30_000)
    await listTemplates()
    expect(h.collectionApi.getFullList).toHaveBeenCalledTimes(2)
  })

  it('при синхронизации сохраняет fileBuffer, если file и updated не изменились', async () => {
    h.flags.pbUrlMissing = false
    const buffer = makeBuffer()
    const rec = makeRecord({ id: 't1', file: 'same.xlsx', updated: '2025-01-01T00:00:00.000Z' })
    h.templates.push({ ...rec, fileBuffer: buffer })
    h.collectionApi.getFullList.mockResolvedValue([rec])
    await listTemplates()
    expect(h.templates[0].fileBuffer).toBe(buffer)
  })

  it('при синхронизации сбрасывает fileBuffer, если файл изменился', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push({
      ...makeRecord({ id: 't1', file: 'old.xlsx', updated: '2025-01-01T00:00:00.000Z' }),
      fileBuffer: makeBuffer(),
    })
    h.collectionApi.getFullList.mockResolvedValue([
      makeRecord({ id: 't1', file: 'new.xlsx', updated: '2025-02-01T00:00:00.000Z' }),
    ])
    await listTemplates()
    expect(h.templates[0].file).toBe('new.xlsx')
    expect(h.templates[0].fileBuffer).toBeUndefined()
  })

  it('для шаблона без updated при синхронизации ставится текущее время', async () => {
    h.flags.pbUrlMissing = false
    h.collectionApi.getFullList.mockResolvedValue([makeRecord({ id: 'fresh', updated: undefined })])
    await listTemplates()
    expect(h.templates[0].updated).toBe(nowIso)
  })
})

describe('getActiveTemplate', () => {
  it('по умолчанию возвращает активный journal_page', async () => {
    h.templates.push(
      makeRecord({ id: 'j1', type: 'journal_page', is_default: false }),
      makeRecord({ id: 'j2', type: 'journal_page', is_default: true }),
      makeRecord({ id: 'c1', type: 'cover', is_default: true })
    )
    expect((await getActiveTemplate())?.id).toBe('j2')
  })

  it('возвращает null, если активного шаблона нет', async () => {
    h.templates.push(makeRecord({ id: 'j1', is_default: false }))
    expect(await getActiveTemplate()).toBeNull()
  })

  it('учитывает переданный тип cover', async () => {
    h.templates.push(
      makeRecord({ id: 'c1', type: 'cover', is_default: true }),
      makeRecord({ id: 'j1', type: 'journal_page', is_default: true })
    )
    expect((await getActiveTemplate('cover'))?.id).toBe('c1')
    expect((await getActiveTemplate('journal_page'))?.id).toBe('j1')
  })

  it('активный шаблон другого типа не подставляется вместо journal_page', async () => {
    h.templates.push(makeRecord({ id: 'c1', type: 'cover', is_default: true }))
    expect(await getActiveTemplate()).toBeNull()
  })

  it('добавляет collectionName = templates активному шаблону без коллекции', async () => {
    h.templates.push(makeRecord({ id: 'j1', is_default: true }))
    expect((await getActiveTemplate())?.collectionName).toBe('templates')
  })

  it('синхронизируется с сервером, если онлайн и кеш устарел', async () => {
    h.flags.pbUrlMissing = false
    h.collectionApi.getFullList.mockResolvedValue([
      makeRecord({ id: 'from-server', type: 'journal_page', is_default: true }),
    ])
    expect((await getActiveTemplate())?.id).toBe('from-server')
    expect(h.collectionApi.getFullList).toHaveBeenCalledTimes(1)
  })
})

describe('uploadTemplate', () => {
  const created = makeRecord({
    id: 'new1',
    name: 'Новый',
    file: 'new1.xlsx',
    is_default: false,
    updated: '2025-12-01T00:00:00.000Z',
    collectionId: 'col1',
  })

  it('успешная загрузка: шлёт FormData, возвращает созданный шаблон и кеширует его', async () => {
    h.collectionApi.create.mockResolvedValue(created)
    const buffer = makeBuffer()
    const file = makeFile(buffer)
    const result = await uploadTemplate('Новый', 'journal_page', file)
    expect(result).toBe(created)
    expect(h.collectionApi.create).toHaveBeenCalledTimes(1)
    const form = h.collectionApi.create.mock.calls[0][0] as FormData
    expect(form).toBeInstanceOf(FormData)
    expect(form.get('name')).toBe('Новый')
    expect(form.get('type')).toBe('journal_page')
    expect(form.get('file')).toBe(file)
    expect(form.get('is_default')).toBe('false')
    expect(form.get('updated')).toBe(nowIso)
    expect(h.templates).toHaveLength(1)
    expect(h.templates[0]).toMatchObject({
      id: 'new1',
      name: 'Новый',
      type: 'journal_page',
      file: 'new1.xlsx',
      is_default: false,
      updated: '2025-12-01T00:00:00.000Z',
      collectionId: 'col1',
      collectionName: 'templates',
    })
    expect(h.templates[0].fileBuffer).toBe(buffer)
  })

  it('если сервер не вернул updated, ставит текущее время', async () => {
    h.collectionApi.create.mockResolvedValue({ ...created, updated: undefined })
    await uploadTemplate('Новый', 'journal_page', makeFile(makeBuffer()))
    expect(h.templates[0].updated).toBe(nowIso)
    expect(h.templates[0].collectionName).toBe('templates')
  })

  it('сохраняет collectionName и collectionId от сервера', async () => {
    h.collectionApi.create.mockResolvedValue({
      ...created,
      collectionName: 'custom',
      collectionId: 'cid2',
    })
    await uploadTemplate('Новый', 'journal_page', makeFile(makeBuffer()))
    expect(h.templates[0].collectionName).toBe('custom')
    expect(h.templates[0].collectionId).toBe('cid2')
  })

  it('невалидный файл: шаблон сохраняется, но без fileBuffer', async () => {
    h.collectionApi.create.mockResolvedValue(created)
    const result = await uploadTemplate('Новый', 'journal_page', makeFile(HTML_BUFFER()))
    expect(result).toBe(created)
    expect(h.templates[0].fileBuffer).toBeUndefined()
  })

  it('дубликат имени: uploadTemplate отклоняется с ошибкой «уже существует»', async () => {
    h.templates.push(makeRecord({ id: 'existing', name: 'Новый' }))
    await expect(
      uploadTemplate('Новый', 'journal_page', makeFile(makeBuffer()))
    ).rejects.toThrow('уже существует')
    expect(h.collectionApi.create).not.toHaveBeenCalled()
    expect(h.templates).toHaveLength(1)
    expect(h.templates[0].id).toBe('existing')
  })

  it('ошибка create пробрасывается, локальная запись не делается', async () => {
    h.collectionApi.create.mockRejectedValue(new Error('сервер отклонил'))
    await expect(uploadTemplate('Новый', 'journal_page', makeFile(makeBuffer()))).rejects.toThrow(
      'сервер отклонил'
    )
    expect(h.templates).toHaveLength(0)
  })

  it('ошибка чтения файла пробрасывается после create', async () => {
    h.collectionApi.create.mockResolvedValue(created)
    const file = new File(['x'], 'bad.xlsx')
    Object.defineProperty(file, 'arrayBuffer', {
      value: vi.fn().mockRejectedValue(new Error('файл недоступен')),
    })
    await expect(uploadTemplate('Новый', 'journal_page', file)).rejects.toThrow('файл недоступен')
    expect(h.templates).toHaveLength(0)
  })
})

describe('setActiveTemplate', () => {
  it('локально деактивирует старый шаблон того же типа и активирует новый', async () => {
    h.templates.push(
      makeRecord({ id: 'old', type: 'journal_page', is_default: true }),
      makeRecord({ id: 'new', type: 'journal_page', is_default: false }),
      makeRecord({ id: 'cover', type: 'cover', is_default: true }),
      makeRecord({ id: 'idle', type: 'journal_page', is_default: false })
    )
    await setActiveTemplate('new', 'journal_page')
    const byId = new Map(h.templates.map((t) => [t.id, t]))
    expect(byId.get('old')?.is_default).toBe(false)
    expect(byId.get('new')?.is_default).toBe(true)
    expect(byId.get('new')?.updated).toBe(nowIso)
    expect(byId.get('cover')?.is_default).toBe(true)
    expect(byId.get('idle')?.is_default).toBe(false)
    expect(h.collectionApi.getFullList).not.toHaveBeenCalled()
  })

  it('активирует шаблон, когда активного ещё нет', async () => {
    h.templates.push(makeRecord({ id: 'new', is_default: false }))
    await setActiveTemplate('new', 'journal_page')
    expect(h.templates[0].is_default).toBe(true)
    expect(h.templates[0].updated).toBe(nowIso)
  })

  it('несуществующий id: ошибка «не найден», прежний активный остаётся активным', async () => {
    h.templates.push(makeRecord({ id: 'old', is_default: true }))
    await expect(setActiveTemplate('ghost', 'journal_page')).rejects.toThrow('не найден')
    expect(h.templates).toHaveLength(1)
    expect(h.templates[0].is_default).toBe(true)
    expect(h.db.templates.update).not.toHaveBeenCalled()
    expect(h.collectionApi.update).not.toHaveBeenCalled()
  })

  it('несовпадение типа: ошибка «не совпадает», прежний активный остаётся активным', async () => {
    h.templates.push(
      makeRecord({ id: 'old', type: 'journal_page', is_default: true }),
      makeRecord({ id: 'cover1', type: 'cover', is_default: false })
    )
    await expect(setActiveTemplate('cover1', 'journal_page')).rejects.toThrow('не совпадает')
    expect(h.templates.find((t) => t.id === 'cover1')?.is_default).toBe(false)
    expect(h.templates.find((t) => t.id === 'old')?.is_default).toBe(true)
    expect(h.db.templates.update).not.toHaveBeenCalled()
  })

  it('при подключении снимает is_default со старых на сервере и ставит новому', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(
      makeRecord({ id: 'local-old', is_default: true }),
      makeRecord({ id: 'target', is_default: false })
    )
    h.collectionApi.getFullList.mockResolvedValue([
      makeRecord({ id: 'srv-old', type: 'journal_page', is_default: true }),
      makeRecord({ id: 'srv-idle', type: 'journal_page', is_default: false }),
    ])
    await setActiveTemplate('target', 'journal_page')
    expect(h.collectionApi.getFullList).toHaveBeenCalledWith({
      filter: 'type = "journal_page"',
    })
    expect(h.collectionApi.update).toHaveBeenCalledWith('srv-old', { is_default: false })
    expect(h.collectionApi.update).not.toHaveBeenCalledWith('srv-idle', expect.anything())
    expect(h.collectionApi.update).toHaveBeenCalledWith('target', {
      is_default: true,
      updated: nowIso,
    })
    expect(h.collectionApi.update).toHaveBeenCalledTimes(2)
  })

  it('ошибка сервера проглатывается после локального выбора', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(
      makeRecord({ id: 'old', is_default: true }),
      makeRecord({ id: 'new', is_default: false })
    )
    h.collectionApi.getFullList.mockRejectedValue(new Error('сеть'))
    await expect(setActiveTemplate('new', 'journal_page')).resolves.toBeUndefined()
    expect(console.warn).toHaveBeenCalled()
    expect(h.templates.find((t) => t.id === 'new')?.is_default).toBe(true)
  })
})

describe('deleteTemplate', () => {
  it('без сервера (pbUrlMissing) бросает ошибку и не трогает базу', async () => {
    h.templates.push(makeRecord({ id: 't1' }))
    await expect(deleteTemplate('t1')).rejects.toThrow(
      'Удаление шаблона требует подключения к серверу.'
    )
    expect(h.collectionApi.delete).not.toHaveBeenCalled()
    expect(h.templates).toHaveLength(1)
  })

  it('успешно удаляет на сервере и локально', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 't1' }), makeRecord({ id: 't2' }))
    await deleteTemplate('t1')
    expect(h.pb.collection).toHaveBeenCalledWith('templates')
    expect(h.collectionApi.delete).toHaveBeenCalledWith('t1')
    expect(h.templates.map((t) => t.id)).toEqual(['t2'])
  })

  it('404 на сервере — не ошибка, локальная запись удаляется', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 't1' }))
    h.collectionApi.delete.mockRejectedValue({ status: 404, message: 'Not found' })
    await expect(deleteTemplate('t1')).resolves.toBeUndefined()
    expect(h.templates).toHaveLength(0)
  })

  it('ошибка сервера (не 404) бросается и локально запись не удаляется', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 't1' }))
    h.collectionApi.delete.mockRejectedValue(
      Object.assign(new Error('сбой сервера'), { status: 500 })
    )
    await expect(deleteTemplate('t1')).rejects.toThrow('Сервер не удалил шаблон: сбой сервера')
    expect(h.templates.map((t) => t.id)).toEqual(['t1'])
  })

  it('активный шаблон удалить нельзя: ошибка, запись и сервер не тронуты', async () => {
    h.flags.pbUrlMissing = false
    h.templates.push(makeRecord({ id: 'active', is_default: true }))
    await expect(deleteTemplate('active')).rejects.toThrow('Нельзя удалить активный шаблон')
    expect(h.templates).toHaveLength(1)
    expect(h.templates[0].is_default).toBe(true)
    expect(h.collectionApi.delete).not.toHaveBeenCalled()
    expect(console.warn).not.toHaveBeenCalled()
  })
})

describe('readTemplateFileBuffer', () => {
  it('возвращает валидный fileBuffer из локального кеша без запросов к серверу', async () => {
    const buffer = makeBuffer()
    h.templates.push({ ...makeRecord({ id: 't1' }), fileBuffer: buffer })
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1' }))
    expect(result).toBe(buffer)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(h.pb.files.getUrl).not.toHaveBeenCalled()
  })

  it('невалидный fileBuffer удаляется из кеша; без сервера возвращается null', async () => {
    h.templates.push({ ...makeRecord({ id: 't1' }), fileBuffer: HTML_BUFFER() })
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1' }))
    expect(result).toBeNull()
    expect(h.templates[0].fileBuffer).toBeUndefined()
  })

  it('без локальной копии и без сервера возвращает null', async () => {
    expect(await readTemplateFileBuffer(makeRecord({ id: 'missing' }))).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('скачивает .xlsx с сервера и кеширует его', async () => {
    h.flags.pbUrlMissing = false
    const buffer = makeBuffer()
    h.pb.files.getUrl.mockReturnValue('https://files.test/t1.xlsx')
    fetchMock.mockResolvedValue(okResponse(buffer))
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1', file: 't1.xlsx' }))
    expect(result).toBe(buffer)
    expect(h.pb.files.getUrl).toHaveBeenCalledWith(
      expect.objectContaining({ collectionName: 'templates', id: 't1' }),
      't1.xlsx'
    )
    expect(fetchMock).toHaveBeenCalledWith('https://files.test/t1.xlsx')
    expect(h.templates[0].fileBuffer).toBe(buffer)
    expect(h.templates[0].collectionName).toBe('templates')
  })

  it('не .xlsx от сервера отклоняется: warning и возврат null', async () => {
    h.flags.pbUrlMissing = false
    fetchMock.mockResolvedValue(okResponse(HTML_BUFFER()))
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1' }))
    expect(result).toBeNull()
    expect(console.warn).toHaveBeenCalled()
    expect(h.templates).toHaveLength(0)
  })

  it('после неудачи без токена пробует getToken и скачивает защищённый файл', async () => {
    h.flags.pbUrlMissing = false
    const buffer = makeBuffer()
    h.pb.files.getUrl
      .mockReset()
      .mockReturnValueOnce('https://files.test/no-token')
      .mockReturnValueOnce('https://files.test/with-token')
    fetchMock
      .mockResolvedValueOnce(notFoundResponse())
      .mockResolvedValueOnce(okResponse(buffer))
    h.pb.files.getToken.mockResolvedValue('token-123')
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1', file: 't1.xlsx' }))
    expect(result).toBe(buffer)
    expect(h.pb.files.getToken).toHaveBeenCalledTimes(1)
    expect(h.pb.files.getUrl).toHaveBeenLastCalledWith(expect.anything(), 't1.xlsx', {
      token: 'token-123',
    })
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://files.test/no-token')
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://files.test/with-token')
  })

  it('сетевая ошибка fetch не бросается наружу — возвращается null', async () => {
    h.flags.pbUrlMissing = false
    fetchMock.mockRejectedValue(new Error('сеть недоступна'))
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1' }))
    expect(result).toBeNull()
  })

  it('пустой URL не вызывает fetch', async () => {
    h.flags.pbUrlMissing = false
    h.pb.files.getUrl.mockReturnValue('')
    const result = await readTemplateFileBuffer(makeRecord({ id: 't1' }))
    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('downloadTemplateFile', () => {
  it('успешно скачивает файл из локального кеша через ссылку', async () => {
    const buffer = makeBuffer()
    h.templates.push({ ...makeRecord({ id: 't1', file: 't1.xlsx' }), fileBuffer: buffer })
    await downloadTemplateFile(makeRecord({ id: 't1', file: 't1.xlsx' }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob.type).toBe(XLSX_MIME)
    expect(blob.size).toBe(buffer.byteLength)
    expect(clicked).toEqual([{ href: 'blob:mock-url', download: 't1.xlsx' }])
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url')
  })

  it('если record.file пуст, имя файла — template_<id>.xlsx', async () => {
    h.templates.push({ ...makeRecord({ id: 't1', file: '' }), fileBuffer: makeBuffer() })
    await downloadTemplateFile(makeRecord({ id: 't1', file: '' }))
    expect(clicked[0].download).toBe('template_t1.xlsx')
  })

  it('без локального файла и без сервера бросает понятную ошибку', async () => {
    await expect(downloadTemplateFile(makeRecord({ id: 't1' }))).rejects.toThrow(
      'Файл шаблона недоступен: нет локальной копии и сервер не отдал .xlsx'
    )
    expect(clicked).toHaveLength(0)
  })

  it('404 от сервера — понятная ошибка, ссылка не создаётся', async () => {
    h.flags.pbUrlMissing = false
    fetchMock.mockResolvedValue(notFoundResponse())
    await expect(downloadTemplateFile(makeRecord({ id: 't1' }))).rejects.toThrow(
      'Файл шаблона недоступен'
    )
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(clicked).toHaveLength(0)
  })

  it('сетевая ошибка при скачивании — понятная ошибка', async () => {
    h.flags.pbUrlMissing = false
    fetchMock.mockRejectedValue(new Error('сеть недоступна'))
    await expect(downloadTemplateFile(makeRecord({ id: 't1' }))).rejects.toThrow(
      'Файл шаблона недоступен'
    )
    expect(clicked).toHaveLength(0)
  })
})

describe('refreshTemplates', () => {
  it('без pbUrlMissing бросает ошибку и не обращается к серверу', async () => {
    await expect(refreshTemplates()).rejects.toThrow(
      'VITE_PB_URL не задан — обновление с сервера недоступно.'
    )
    expect(h.collectionApi.getFullList).not.toHaveBeenCalled()
  })

  it('при navigator.onLine === false бросает ошибку', async () => {
    h.flags.pbUrlMissing = false
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(refreshTemplates()).rejects.toThrow('Нет сети: показан локальный список шаблонов.')
    expect(h.collectionApi.getFullList).not.toHaveBeenCalled()
  })

  it('успешно обновляет список с сервера', async () => {
    h.flags.pbUrlMissing = false
    h.collectionApi.getFullList.mockResolvedValue([
      makeRecord({ id: 's1', updated: '2025-01-01T00:00:00.000Z' }),
    ])
    await refreshTemplates()
    expect(h.collectionApi.getFullList).toHaveBeenCalledWith({ sort: '-updated' })
    expect(h.templates.map((t) => t.id)).toEqual(['s1'])
  })

  it('ошибка сервера при явном обновлении пробрасывается', async () => {
    h.flags.pbUrlMissing = false
    h.collectionApi.getFullList.mockRejectedValue(new Error('сервер упал'))
    await expect(refreshTemplates()).rejects.toThrow('сервер упал')
    expect(console.warn).toHaveBeenCalled()
  })
})

describe('downloadSampleTemplate и downloadSampleCover', () => {
  it('downloadSampleTemplate генерирует .xlsx и отдаёт его на скачивание', async () => {
    await downloadSampleTemplate()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob.type).toBe(XLSX_MIME)
    expect(clicked).toEqual([{ href: 'blob:mock-url', download: 'sample_template.xlsx' }])
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url')
    const bytes = await blob.arrayBuffer()
    expect(isXlsxBuffer(bytes)).toBe(true)
  }, 30_000)

  it('downloadSampleCover генерирует обложку sample_cover.xlsx', async () => {
    await downloadSampleCover()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob.type).toBe(XLSX_MIME)
    expect(clicked).toEqual([{ href: 'blob:mock-url', download: 'sample_cover.xlsx' }])
    const bytes = await blob.arrayBuffer()
    expect(isXlsxBuffer(bytes)).toBe(true)
  }, 30_000)
})
