import { describe, it, expect, vi, beforeEach } from 'vitest'

// useAuth.ts импортирует '@/api/pocketbase' — мок обязателен.
// authStore подменён контролируемым объектом: onChange сохраняет колбэк,
// а чтение роли идёт из model.role.
type AuthModel = { role?: string } | null

const h = vi.hoisted(() => {
  const handlers: Array<() => void> = []
  const authStore = {
    model: null as AuthModel,
    onChange: vi.fn((callback: () => void) => {
      handlers.push(callback)
      return () => {}
    }),
  }
  const pb = { authStore }
  return { handlers, authStore, pb }
})

vi.mock('@/api/pocketbase', () => ({ pb: h.pb }))

type UseAuthModule = typeof import('./useAuth')

/** Свежий импорт модуля: module-level `role` читается из model заново. */
async function loadAuth(model: AuthModel = null): Promise<ReturnType<UseAuthModule['useAuth']>> {
  h.handlers.length = 0
  h.authStore.model = model
  vi.resetModules()
  const { useAuth } = await import('./useAuth')
  return useAuth()
}

/** Вызывает последний зарегистрированный модулем обработчик onChange. */
function emitChange() {
  const handler = h.handlers[h.handlers.length - 1]
  expect(handler).toBeTypeOf('function')
  handler()
}

beforeEach(() => {
  vi.clearAllMocks()
  h.handlers.length = 0
  h.authStore.model = null
})

describe('useAuth: состав результата', () => {
  it('возвращает role, флаги и алиасы прав', async () => {
    const auth = await loadAuth({ role: 'admin' })
    expect(Object.keys(auth).sort()).toEqual([
      'canDelete',
      'canEdit',
      'canEditOperational',
      'canManageDictionaries',
      'canManageStructure',
      'isAdmin',
      'isEditor',
      'isViewer',
      'role',
    ])
  })
})

describe('useAuth: инициализация роли из pb.authStore.model', () => {
  it('admin: isAdmin, canEdit и canDelete — true', async () => {
    const auth = await loadAuth({ role: 'admin' })
    expect(auth.role.value).toBe('admin')
    expect(auth.isAdmin.value).toBe(true)
    expect(auth.isEditor.value).toBe(false)
    expect(auth.isViewer.value).toBe(false)
    expect(auth.canEdit.value).toBe(true)
    expect(auth.canDelete.value).toBe(true)
  })

  it('editor: isEditor и canEdit — true, canDelete — false', async () => {
    const auth = await loadAuth({ role: 'editor' })
    expect(auth.role.value).toBe('editor')
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.isEditor.value).toBe(true)
    expect(auth.isViewer.value).toBe(false)
    expect(auth.canEdit.value).toBe(true)
    expect(auth.canDelete.value).toBe(false)
  })

  it('viewer: isViewer — true, canEdit и canDelete — false', async () => {
    const auth = await loadAuth({ role: 'viewer' })
    expect(auth.role.value).toBe('viewer')
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.isEditor.value).toBe(false)
    expect(auth.isViewer.value).toBe(true)
    expect(auth.canEdit.value).toBe(false)
    expect(auth.canDelete.value).toBe(false)
  })

  it('model = null: role undefined, isViewer — true', async () => {
    const auth = await loadAuth(null)
    expect(auth.role.value).toBeUndefined()
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.isEditor.value).toBe(false)
    expect(auth.isViewer.value).toBe(true)
    expect(auth.canEdit.value).toBe(false)
    expect(auth.canDelete.value).toBe(false)
  })

  it('model без role: role undefined, isViewer — true', async () => {
    const auth = await loadAuth({})
    expect(auth.role.value).toBeUndefined()
    expect(auth.isViewer.value).toBe(true)
  })

  it('неизвестная роль: все флаги false, isViewer тоже false', async () => {
    const auth = await loadAuth({ role: 'moderator' })
    expect(auth.role.value).toBe('moderator')
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.isEditor.value).toBe(false)
    expect(auth.isViewer.value).toBe(false)
    expect(auth.canEdit.value).toBe(false)
    expect(auth.canDelete.value).toBe(false)
  })
})

describe('useAuth: подписка onChange', () => {
  it('регистрирует ровно один обработчик при импорте модуля', async () => {
    await loadAuth(null)
    expect(h.authStore.onChange).toHaveBeenCalledTimes(1)
    expect(h.handlers).toHaveLength(1)
  })

  it('смена роли viewer → admin обновляет role и все флаги', async () => {
    const auth = await loadAuth({ role: 'viewer' })
    expect(auth.isViewer.value).toBe(true)
    h.authStore.model = { role: 'admin' }
    emitChange()
    expect(auth.role.value).toBe('admin')
    expect(auth.isAdmin.value).toBe(true)
    expect(auth.isEditor.value).toBe(false)
    expect(auth.isViewer.value).toBe(false)
    expect(auth.canEdit.value).toBe(true)
    expect(auth.canDelete.value).toBe(true)
  })

  it('смена роли admin → editor отключает canDelete', async () => {
    const auth = await loadAuth({ role: 'admin' })
    h.authStore.model = { role: 'editor' }
    emitChange()
    expect(auth.role.value).toBe('editor')
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.isEditor.value).toBe(true)
    expect(auth.isViewer.value).toBe(false)
    expect(auth.canEdit.value).toBe(true)
    expect(auth.canDelete.value).toBe(false)
  })

  it('логаут (model = null) обнуляет роль и включает isViewer', async () => {
    const auth = await loadAuth({ role: 'admin' })
    h.authStore.model = null
    emitChange()
    expect(auth.role.value).toBeUndefined()
    expect(auth.isAdmin.value).toBe(false)
    expect(auth.canEdit.value).toBe(false)
    expect(auth.canDelete.value).toBe(false)
    expect(auth.isViewer.value).toBe(true)
  })

  it('логин из состояния без модели: viewer появляется после onChange', async () => {
    const auth = await loadAuth(null)
    expect(auth.role.value).toBeUndefined()
    h.authStore.model = { role: 'viewer' }
    emitChange()
    expect(auth.role.value).toBe('viewer')
    expect(auth.isViewer.value).toBe(true)
    expect(auth.canEdit.value).toBe(false)
  })

  it('до вызова onChange роль не меняется, даже если model уже обновили', async () => {
    const auth = await loadAuth({ role: 'viewer' })
    h.authStore.model = { role: 'admin' }
    expect(auth.role.value).toBe('viewer')
    expect(auth.isAdmin.value).toBe(false)
    emitChange()
    expect(auth.role.value).toBe('admin')
    expect(auth.isAdmin.value).toBe(true)
  })
})

describe('useAuth: матрица прав', () => {
  it('canEdit: true только для admin и editor, false для viewer и undefined', async () => {
    expect((await loadAuth({ role: 'admin' })).canEdit.value).toBe(true)
    expect((await loadAuth({ role: 'editor' })).canEdit.value).toBe(true)
    expect((await loadAuth({ role: 'viewer' })).canEdit.value).toBe(false)
    expect((await loadAuth(null)).canEdit.value).toBe(false)
  })

  it('canDelete: true только для admin', async () => {
    expect((await loadAuth({ role: 'admin' })).canDelete.value).toBe(true)
    expect((await loadAuth({ role: 'editor' })).canDelete.value).toBe(false)
    expect((await loadAuth({ role: 'viewer' })).canDelete.value).toBe(false)
    expect((await loadAuth(null)).canDelete.value).toBe(false)
  })

  it('isViewer: true для viewer и undefined, false для admin и editor', async () => {
    expect((await loadAuth({ role: 'viewer' })).isViewer.value).toBe(true)
    expect((await loadAuth(null)).isViewer.value).toBe(true)
    expect((await loadAuth({ role: 'admin' })).isViewer.value).toBe(false)
    expect((await loadAuth({ role: 'editor' })).isViewer.value).toBe(false)
  })
})

describe('useAuth: алиасы прав', () => {
  it('canEditOperational — тот же computed, что canEdit', async () => {
    const auth = await loadAuth({ role: 'editor' })
    expect(auth.canEditOperational).toBe(auth.canEdit)
    expect(auth.canEditOperational.value).toBe(true)
  })

  it('canManageStructure и canManageDictionaries — тот же computed, что isAdmin', async () => {
    const auth = await loadAuth({ role: 'admin' })
    expect(auth.canManageStructure).toBe(auth.isAdmin)
    expect(auth.canManageDictionaries).toBe(auth.isAdmin)
    expect(auth.canManageStructure.value).toBe(true)
    expect(auth.canManageDictionaries.value).toBe(true)
  })

  it('canDelete — тот же computed, что isAdmin; для editor он false', async () => {
    const admin = await loadAuth({ role: 'admin' })
    expect(admin.canDelete).toBe(admin.isAdmin)
    const editor = await loadAuth({ role: 'editor' })
    expect(editor.canDelete).toBe(editor.isAdmin)
    expect(editor.canDelete.value).toBe(false)
  })
})

describe('useAuth: общий module-level стейт', () => {
  it('два вызова useAuth() возвращают одни и те же ref/computed', async () => {
    h.handlers.length = 0
    h.authStore.model = { role: 'viewer' }
    vi.resetModules()
    const { useAuth } = await import('./useAuth')
    const first = useAuth()
    const second = useAuth()
    expect(first.role).toBe(second.role)
    expect(first.isAdmin).toBe(second.isAdmin)
    expect(first.canEdit).toBe(second.canEdit)
    h.authStore.model = { role: 'admin' }
    emitChange()
    expect(first.isAdmin.value).toBe(true)
    expect(second.isAdmin.value).toBe(true)
  })
})
