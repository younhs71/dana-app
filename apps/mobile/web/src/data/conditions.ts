/**
 * OP7 병 이름 고르기 칩(12/5 팀장: 일단 고정 목록, 나중에 관리자 화면에서 고침).
 * 흔한 오래 가는 병 이름만. 고르지 않고 직접 쓸 수도 있다. 고른 이름은 person.conditions(E 열)에만 저장
 */
export const COMMON_CONDITIONS: string[] = [
  '천식',
  '아토피피부염',
  '알레르기비염',
  '뇌전증',
  '1형 당뇨병',
  '2형 당뇨병',
  '고혈압',
  '갑상선 질환',
  '성장호르몬 결핍',
  'ADHD',
  '신장 질환',
  '심장 질환',
]

export const SEX_OPTIONS: { value: 'female' | 'male' | 'none'; label: string }[] = [
  { value: 'female', label: '여자' },
  { value: 'male', label: '남자' },
  { value: 'none', label: '말하지 않을래요' },
]
