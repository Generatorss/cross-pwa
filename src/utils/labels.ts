export function firstFilled(...values: any[]): any {
  for (const v of values) {
    if (v === null || v === undefined) continue
    const normalized = typeof v === 'string' ? v.trim() : v
    if (String(normalized).trim() !== '') return normalized
  }
  return null
}

/**
 * Краткий номер бокса для адресов пар, заголовков и имён листов Excel.
 *
 * В актуальных данных boxes.number уже содержит полный номер («0.0», «1.0»).
 * Для старых записей с простым номером («0») собираем <номер стойки>.<номер бокса>.
 */
export function boxShortLabel(rack: any, box: any): string {
  const boxRaw = String(firstFilled(box?.number, box?.name) ?? '').trim()
  if (!boxRaw) return '?'
  if (boxRaw.includes('.')) return boxRaw

  const rackRaw = String(firstFilled(rack?.number, rack?.position, rack?.name) ?? '').trim()
  const rackNum = rackRaw.match(/\d+/)?.[0]
  const boxNum = boxRaw
  return rackNum ? `${rackNum}.${boxNum}` : boxNum
}
