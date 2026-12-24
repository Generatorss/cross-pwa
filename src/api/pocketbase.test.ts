import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// pocketbase.ts создаёт экземпляр PocketBase и при импорте:
//  - читает import.meta.env.VITE_PB_URL;
//  - вызывает pb.authStore.loadFromCookie(document.cookie);
//  - вызывает switchUserDatabase(model?.id || null);
//  - подписывается на pb.authStore.onChange.
// Мокаем 'pocketbase' (конструктор) и '@/db' (switchUserDatabase).
type AuthModel = { id?: string; email?: string } | null

type MockAuthStore = {
  model: AuthModel
  loadFromCookie: ReturnType<typeof vi.fn>
  exportToCookie: ReturnType<typeof vi.fn>
  onChange: ReturnType<typeof vi.fn>
}

type MockPocketBaseInstance = {
  baseURL: string
  autoCancellation: ReturnType<typeof vi.fn>
  authStore: MockAuthStore
}

const h = vi.hoisted(() => {
  const instances: MockPocketBaseInstance[] = []
  const state = {
    initialModel: null as AuthModel,
    throwOnConstruct: false,
  }

  class MockPocketBase implements MockPocketBaseInstance {
    baseURL: string
    autoCancellation = vi.fn()
    authStore: MockAuthStore

    constructor(baseURL: string) {
      if (state.throwOnConstruct) throw new Error('нет соединения')
      this.baseURL = baseURL
      this.authStore = {
        model: state.initialModel,
        loadFromCookie: vi.fn(),
        exportToCookie: vi.fn(() => 'pb_auth=new-token'),
        onChange: vi.fn(),
      }
      instances.push(this)
    }
  }

  const switchUserDatabase = vi.fn().mockResolvedValue(undefined)
  return { instances, state, MockPocketBase, switchUserDatabase }
})

vi.mock('pocketbase', () => ({ default: h.MockPocketBase }))
vi.mock('@/db', () => ({ switchUserDatabase: h.switchUserDatabase }))

function clearCookies() {
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0]?.trim()
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  }
}

function latestInstance(): MockPocketBaseInstance {
  const instance = h.instances[h.instances.length - 1]
  if (!instance) throw new Error('PocketBase не создан')
  return instance
}

function emitChange() {
  const instance = latestInstance()
  const handler = instance.authStore.onChange.mock.calls[0]?.[0] as (() => void) | undefined
  expect(handler).toBeTypeOf('function')
  if (handler) handler()
}

async function loadModule(
  options: { env?: string; initialModel?: AuthModel } = {}
): Promise<typeof import('./pocketbase')> {
  if (options.env !== undefined) vi.stubEnv('VITE_PB_URL', options.env)
  h.state.initialModel = options.initialModel ?? null
  vi.resetModules()
  return import('./pocketbase')
}

beforeEach(() => {
  vi.clearAllMocks()
  h.switchUserDatabase.mockReset().mockResolvedValue(undefined)
  h.instances.length = 0
  h.state.initialModel = null
  h.state.throwOnConstruct = false
  clearCookies()
  vi.stubEnv('VITE_PB_URL', '')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('pocketbase: инициализация клиента', () => {
  it('с заданным VITE_PB_URL создаёт клиент с этим адресом, pbUrlMissing = false', async () => {
    const mod = await loadModule({ env: 'https://pb.example.test' })
    expect(mod.pbUrlMissing).toBe(false)
    expect(h.instances).toHaveLength(1)
    expect(latestInstance().baseURL).toBe('https://pb.example.test')
    expect(mod.pb).toBe(latestInstance())
  })

  it('обрезает пробелы вокруг VITE_PB_URL', async () => {
    const mod = await loadModule({ env: '  https://pb.example.test  ' })
    expect(mod.pbUrlMissing).toBe(false)
    expect(latestInstance().baseURL).toBe('https://pb.example.test')
  })

  it('пустой VITE_PB_URL: pbUrlMissing = true и адрес по умолчанию localhost:8090', async () => {
    const mod = await loadModule({ env: '' })
    expect(mod.pbUrlMissing).toBe(true)
    expect(latestInstance().baseURL).toBe('http://localhost:8090')
  })

  it('VITE_PB_URL из одних пробелов трактуется как отсутствующий', async () => {
    const mod = await loadModule({ env: '   ' })
    expect(mod.pbUrlMissing).toBe(true)
    expect(latestInstance().baseURL).toBe('http://localhost:8090')
  })

  it('вызывает autoCancellation(false) при создании клиента', async () => {
    await loadModule({ env: 'https://pb.example.test' })
    expect(latestInstance().autoCancellation).toHaveBeenCalledWith(false)
  })

  it('вызывает authStore.loadFromCookie с текущим document.cookie', async () => {
    document.cookie = 'pb_auth=seed-cookie'
    const cookieBefore = document.cookie
    expect(cookieBefore).toContain('pb_auth=seed-cookie')
    await loadModule({ env: 'https://pb.example.test' })
    expect(latestInstance().authStore.loadFromCookie).toHaveBeenCalledWith(cookieBefore)
    expect(latestInstance().authStore.loadFromCookie).toHaveBeenCalledTimes(2)
  })

  it('при импорте вызывает switchUserDatabase(null), если модели нет', async () => {
    await loadModule({ env: 'https://pb.example.test', initialModel: null })
    expect(h.switchUserDatabase).toHaveBeenCalledTimes(2)
    expect(h.switchUserDatabase).toHaveBeenCalledWith(null)
  })

  it('при импорте вызывает switchUserDatabase с id из authStore.model', async () => {
    await loadModule({
      env: 'https://pb.example.test',
      initialModel: { id: 'user-1', email: 'user@example.test' },
    })
    expect(h.switchUserDatabase).toHaveBeenCalledTimes(2)
    expect(h.switchUserDatabase).toHaveBeenCalledWith('user-1')
  })

  it('пустой id модели трактуется как отсутствие пользователя (null)', async () => {
    await loadModule({ env: 'https://pb.example.test', initialModel: { id: '' } })
    expect(h.switchUserDatabase).toHaveBeenCalledTimes(2)
    expect(h.switchUserDatabase).toHaveBeenCalledWith(null)
  })
})

describe('pocketbase: подписка authStore.onChange', () => {
  async function loadAuthorized(initialModel: AuthModel = null) {
    return loadModule({ env: 'https://pb.example.test', initialModel })
  }

  it('регистрирует ровно один обработчик onChange', async () => {
    await loadAuthorized()
    const instance = latestInstance()
    expect(instance.authStore.onChange).toHaveBeenCalledTimes(1)
    const handler = instance.authStore.onChange.mock.calls[0]?.[0]
    expect(handler).toBeTypeOf('function')
  })

  it('onChange с новым id: switchUserDatabase(id) и запись cookie', async () => {
    await loadAuthorized()
    const instance = latestInstance()
    h.switchUserDatabase.mockClear()
    instance.authStore.model = { id: 'user-2' }
    emitChange()
    expect(h.switchUserDatabase).toHaveBeenCalledWith('user-2')
    expect(instance.authStore.exportToCookie).toHaveBeenCalledWith({
      httpOnly: false,
      secure: false,
      sameSite: 'strict',
    })
    expect(document.cookie).toContain('pb_auth=new-token')
  })

  it('onChange после логаута вызывает switchUserDatabase(null)', async () => {
    await loadAuthorized({ id: 'user-1' })
    const instance = latestInstance()
    h.switchUserDatabase.mockClear()
    instance.authStore.model = null
    emitChange()
    expect(h.switchUserDatabase).toHaveBeenCalledWith(null)
    expect(instance.authStore.exportToCookie).toHaveBeenCalledTimes(1)
  })

  it('несколько onChange подряд передают актуальный id и null', async () => {
    await loadAuthorized(null)
    const instance = latestInstance()
    instance.authStore.model = { id: 'u1' }
    emitChange()
    instance.authStore.model = { id: 'u2' }
    emitChange()
    instance.authStore.model = null
    emitChange()
    expect(h.switchUserDatabase.mock.calls).toEqual([[null], [null], ['u1'], ['u2'], [null]])
  })

  it('результат exportToCookie записывается в document.cookie', async () => {
    await loadAuthorized(null)
    const instance = latestInstance()
    instance.authStore.exportToCookie.mockReturnValue('pb_auth=updated-cookie')
    document.cookie = 'pb_auth=old-cookie'
    instance.authStore.model = { id: 'u1' }
    emitChange()
    expect(document.cookie).toContain('pb_auth=updated-cookie')
    expect(document.cookie).not.toContain('old-cookie')
  })
})

describe('pocketbase: обработка ошибок switchUserDatabase', () => {
  it('ошибка при импорте не роняет модуль, а логируется через console.error', async () => {
    h.switchUserDatabase.mockRejectedValue(new Error('база не переключилась'))
    const mod = await loadModule({
      env: 'https://pb.example.test',
      initialModel: { id: 'u1' },
    })
    expect(mod.pb).toBe(latestInstance())
    await vi.waitFor(() => {
      expect(console.error).toHaveBeenCalledWith(
        'Ошибка переключения базы данных пользователя:',
        expect.objectContaining({ message: 'база не переключилась' })
      )
    })
    expect(console.error).toHaveBeenCalledTimes(2)
  })

  it('ошибка в onChange логируется и не мешает записи cookie', async () => {
    await loadModule({ env: 'https://pb.example.test', initialModel: null })
    const instance = latestInstance()
    h.switchUserDatabase.mockRejectedValue(new Error('ошибка смены'))
    instance.authStore.model = { id: 'user-2' }
    emitChange()
    expect(instance.authStore.exportToCookie).toHaveBeenCalledTimes(1)
    expect(document.cookie).toContain('pb_auth=new-token')
    await vi.waitFor(() => {
      expect(console.error).toHaveBeenCalledWith(
        'Ошибка переключения базы данных при смене авторизации:',
        expect.objectContaining({ message: 'ошибка смены' })
      )
    })
  })
})

describe('pocketbase: ошибка конструктора PocketBase', () => {
  it('не перехватывается — импорт модуля отклоняется с той же ошибкой', async () => {
    h.state.throwOnConstruct = true
    await expect(loadModule({ env: 'https://pb.example.test' })).rejects.toThrow('нет соединения')
    expect(h.instances).toHaveLength(0)
  })
})
