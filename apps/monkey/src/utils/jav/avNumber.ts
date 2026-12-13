/** 去掉 HEYZO 番号中的清晰度/版本中缀：HEYZO-HD-2556 → HEYZO-2556；其它番号原样返回。 */
export function canonicalizeAvNumber(avNumber: string): string {
  const match = avNumber.normalize('NFKC').trim().match(
    /^heyzo[\s._-]*(?:fhd|uhd|hd|sd|bd|lt)[\s._-]*(\d{4})$/i,
  )
  return match ? `HEYZO-${match[1]}` : avNumber
}

/** 把番号统一为只含大写字母和数字的比较键，并将字母前缀后数字规范为至少三位。 */
export function normalizeAvNumber(avNumber?: string | null): string {
  const compact = (avNumber ? canonicalizeAvNumber(avNumber) : avNumber)
    ?.normalize('NFKC')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '') ?? ''
  const normalizedPrefix = compact.replace(/^TOKYOHOT(?=[A-Z]\d{3,4}$)/, '')
  return normalizedPrefix.replace(/^([A-Z0-9]*[A-Z])(\d+)$/, (_match, prefix: string, digits: string) => {
    const stripped = digits.replace(/^0+/, '') || '0'
    return `${prefix}${stripped.padStart(3, '0')}`
  })
}
