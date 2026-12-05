/** 약 목록 찾기(서버 DB, 하루 한 번 배치). 검색어는 서버가 로그에 남기지 않는다 */
export interface DrugHit {
  item_seq: string
  item_name: string
  entp_name: string | null
  image_url: string | null
  etc_otc?: string | null
  print_front?: string | null
  print_back?: string | null
  shape?: string | null
  color?: string
  form?: string | null
}

export interface DrugInfo {
  item_seq: string
  item_name: string
  entp_name: string | null
  etc_otc: string | null
  image_url: string | null
  easy: Record<'efcy' | 'use_method' | 'atpn_warn' | 'atpn' | 'intrc' | 'se' | 'deposit', string | null> | null
}

export interface PillQuery {
  mark?: string
  shape?: string
  colors?: string[]
  form?: string
  line?: '' | '-' | '+' | 'none'
}

/**
 * 낱알식별 자료의 값 그대로(식약처 DRUG_SHAPE · COLOR_CLASS). 화면 말은 오른쪽.
 * '기타'는 서버가 칩에 없는 모든 모양(팔각형·육각형·오각형·반원형 등)으로 찾는다(표본 2차, 12/5).
 */
export const PILL_SHAPES: [string, string][] = [
  ['원형', '둥근'],
  ['타원형', '타원'],
  ['장방형', '길쭉한'],
  ['사각형', '네모'],
  ['삼각형', '세모'],
  ['마름모형', '마름모'],
  ['기타', '그 밖'],
]
export const PILL_COLORS: [string, string][] = [
  ['하양', '하얀'],
  ['노랑', '노란'],
  ['주황', '주황'],
  ['분홍', '분홍'],
  ['빨강', '빨간'],
  ['갈색', '갈색'],
  ['연두', '연두'],
  ['초록', '초록'],
  ['파랑', '파란'],
  ['보라', '보라'],
  ['회색', '회색'],
  ['청록', '청록'],
  ['남색', '남색'],
  ['자주', '자주'],
  ['검정', '검은'],
  ['투명', '투명'],
]

export function pillQueryString(q: PillQuery): string {
  const p = new URLSearchParams()
  if (q.mark?.trim()) p.set('mark', q.mark.trim())
  if (q.shape) p.set('shape', q.shape)
  for (const c of q.colors ?? []) p.append('color', c)
  if (q.form) p.set('form', q.form)
  if (q.line) p.set('line', q.line)
  return p.toString()
}
