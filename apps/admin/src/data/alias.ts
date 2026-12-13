// 가명 표시 규칙(ADM-CMN-04, 설계 원칙): 운영 화면에는 가명 ID만 — 가구 H- · 기기 D- · 사람 P-. 이름 칸은 없다.
// 서버가 주는 ID 앞부분을 짧게 잘라 보여 준다(같은 ID는 늘 같은 가명).

const PREFIX = { household: 'H', device: 'D', person: 'P' } as const
export type AliasKind = keyof typeof PREFIX

export function alias(kind: AliasKind, id: string): string {
  const clean = id.replace(/[^0-9a-zA-Z]/g, '').toUpperCase()
  if (!clean) throw new Error('빈 ID')
  return `${PREFIX[kind]}-${clean.slice(0, kind === 'device' ? 2 : 3)}`
}
