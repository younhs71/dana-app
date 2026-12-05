/** 전화번호: 숫자만 남겨 저장(9~11자리가 아니면 버림). tel: 링크도 여기서 만든다 */
export function telOnly(v: unknown): string {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length >= 9 && d.length <= 11 ? d : ''
}

export function telHref(v: unknown): string | null {
  const d = telOnly(v)
  return d ? `tel:${d}` : null
}

/** 보기용 010-1234-5678 */
export function telShow(v: unknown): string {
  const d = telOnly(v)
  if (!d) return ''
  if (d.startsWith('02')) return d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3')
  return d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3')
}
