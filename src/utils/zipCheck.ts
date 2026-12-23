/**
 * .xlsx — это ZIP-архив. Если сервер вместо файла вернул HTML или JSON,
 * первые байты не будут сигнатурой ZIP. Suchую проверку дешевле сделать here,
 * чем ловить невнятную ошибку внутри ExcelJS.
 */
const ZIP_SIGNATURES = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
  [0x50, 0x4b, 0x07, 0x08],
]

export function isXlsxBuffer(buffer: ArrayBuffer | null | undefined): boolean {
  if (!buffer || buffer.byteLength < 4) return false
  const head = new Uint8Array(buffer, 0, 4)
  return ZIP_SIGNATURES.some((sig) => sig.every((byte, i) => head[i] === byte))
}