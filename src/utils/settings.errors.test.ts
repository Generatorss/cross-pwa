import { describe, it, expect, vi, beforeEach } from 'vitest'

// Дополнительные тесты B3: поведение getSetting/setSetting при сбоях.
// settings.ts импортирует '@/db' и outbox — мокаем их по образцу journalLegend.test.ts.
const fakes = vi.hoisted(() => ({
  first: vi.fn(),
  saveCreate: vi.fn(),
  saveUpdate: vi.fn(),
  generatePbId: vi.fn(() => 'generated-id'),
}))

vi.mock('@/db', () => ({
  db: {
    settings: {
      where: () => ({ equals: () => ({ first: () => fakes.first() }) }),
    },
  },
}))

vi.mock('@/utils/id', () => ({ generatePbId: fakes.generatePbId }))
vi.mock('@/utils/outbox', () => ({
  saveCreate: fakes.saveCreate,
  saveUpdate: fakes.saveUpdate,
}))

import { getSetting, setSetting } from './settings'

beforeEach(() => {
  vi.clearAllMocks()
  fakes.generatePbId.mockReturnValue('generated-id')
  fakes.saveCreate.mockResolvedValue(undefined)
  fakes.saveUpdate.mockResolvedValue(undefined)
})

describe('getSetting: ошибки чтения', () => {
  it('пробрасывает ошибку запроса к локальной базе', async () => {
    fakes.first.mockRejectedValue(new Error('база недоступна'))
    await expect(getSetting('organization', 'fallback')).rejects.toThrow('база недоступна')
  })

  it('не подменяет ошибку значением по умолчанию', async () => {
    fakes.first.mockRejectedValue(new Error('сбой чтения'))
    await expect(getSetting('organization', 'ООО Ромашка')).rejects.toThrow('сбой чтения')
  })
})

describe('setSetting: ошибки чтения и записи', () => {
  it('ошибка чтения существующей записи пробрасывается, запись не создаётся', async () => {
    fakes.first.mockRejectedValue(new Error('сбой чтения'))
    await expect(setSetting('organization', 'ООО Ромашка')).rejects.toThrow('сбой чтения')
    expect(fakes.saveCreate).not.toHaveBeenCalled()
    expect(fakes.saveUpdate).not.toHaveBeenCalled()
  })

  it('ошибка saveCreate пробрасывается наружу', async () => {
    fakes.first.mockResolvedValue(undefined)
    fakes.saveCreate.mockRejectedValue(new Error('ошибка очереди'))
    await expect(setSetting('organization', 'ООО Ромашка')).rejects.toThrow('ошибка очереди')
    expect(fakes.saveUpdate).not.toHaveBeenCalled()
    expect(fakes.saveCreate).toHaveBeenCalledTimes(1)
  })

  it('ошибка saveUpdate пробрасывается и не приводит к созданию дубля', async () => {
    fakes.first.mockResolvedValue({ id: 'row-1', key: 'organization', value: 'Старое' })
    fakes.saveUpdate.mockRejectedValue(new Error('ошибка очереди'))
    await expect(setSetting('organization', 'Новое')).rejects.toThrow('ошибка очереди')
    expect(fakes.saveCreate).not.toHaveBeenCalled()
    expect(fakes.saveUpdate).toHaveBeenCalledTimes(1)
  })

  it('ошибка generatePbId пробрасывается, saveCreate не вызывается', async () => {
    fakes.first.mockResolvedValue(undefined)
    fakes.generatePbId.mockImplementation(() => {
      throw new Error('нет id')
    })
    await expect(setSetting('organization', 'ООО Ромашка')).rejects.toThrow('нет id')
    expect(fakes.saveCreate).not.toHaveBeenCalled()
  })
})
