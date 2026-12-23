import { describe, it, expect } from 'vitest'
import { isXlsxBuffer } from './zipCheck'

const bytes = (...values: number[]) => new Uint8Array(values).buffer
const text = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer

describe('isXlsxBuffer', () => {
  it('null — не xlsx', () => {
    expect(isXlsxBuffer(null)).toBe(false)
  })

  it('undefined — не xlsx', () => {
    expect(isXlsxBuffer(undefined)).toBe(false)
  })

  it('пустой буфер — не xlsx', () => {
    expect(isXlsxBuffer(bytes())).toBe(false)
  })

  it('буфер короче 4 байт — не xlsx', () => {
    expect(isXlsxBuffer(bytes(0x50, 0x4b))).toBe(false)
  })

  it('HTML вместо файла — не xlsx', () => {
    expect(isXlsxBuffer(text('<!DOCTYPE html><html></html>'))).toBe(false)
  })

  it('JSON с ошибкой — не xlsx', () => {
    expect(isXlsxBuffer(text('{"code":404,"message":"missing"}'))).toBe(false)
  })

  it('сигнатура обычного ZIP', () => {
    expect(isXlsxBuffer(bytes(0x50, 0x4b, 0x03, 0x04))).toBe(true)
  })

  it('сигнатура пустого ZIP', () => {
    expect(isXlsxBuffer(bytes(0x50, 0x4b, 0x05, 0x06))).toBe(true)
  })

  it('сигнатура spanned ZIP', () => {
    expect(isXlsxBuffer(bytes(0x50, 0x4b, 0x07, 0x08))).toBe(true)
  })

  it('произвольные байты — не xlsx', () => {
    expect(isXlsxBuffer(bytes(0x00, 0x01, 0x02, 0x03))).toBe(false)
  })

  it('длинный буфер с сигнатурой в начале', () => {
    expect(isXlsxBuffer(bytes(0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4))).toBe(true)
  })
})