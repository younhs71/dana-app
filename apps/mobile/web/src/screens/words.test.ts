import { describe, expect, it } from 'vitest'

/**
 * 문구 점검(B5 6.3 · 테스트계획 3장): 화면 글에 쓰지 않는 말.
 * '안 먹었어요'는 사람이 직접 고르는 답 버튼(S8 밤 정리, Body.tsx)에서만 허용.
 * 어제 약 묻기의 답 버튼(YesterdayAsk.tsx, 희성님 2027-01-01 07:01 카드의 문구)도 같다.
 * '안 먹었어요로 바꾸기'는 E9 약 기록 고치기의 확정 버튼(희성님 12/26 22:57, B4 v4.91, ElderHome.tsx)에서만 허용.
 * '약을 안 먹었을 때'는 보호자가 고르는 약 알림 이름(희성님 12/26 04:55 · 08:40, B4 v4.61)에서만 허용.
 * '직접 입력' · '입력 끝'은 와이어프레임 B4 v4.5 MN1 · MNA1 · MN2e 원본 문구(MedNew.tsx)에서만 허용.
 */
const BANNED = ['놓친', '연속', '좋아졌', '나빠졌', '때문에', '효과', '달성', '안 먹었', '환자분', '입력']
const files = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('화면 문구', () => {
  for (const [f, raw] of Object.entries(files)) {
    it(`${f}에 쓰지 않는 말이 없다`, () => {
      const text = raw
        .split('\n')
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
        .join('\n')
      const allowed = f.endsWith('Body.tsx')
        ? text.replaceAll('안 먹었어요', '').replaceAll('기간 입력', '') // '기간 입력': 12/24 희성님이 정한 기간 버튼 이름
        : /(Family|Invited|KidSettings|Onboarding|RoleGuide|Settings)\.tsx$/.test(f)
          ? text.replaceAll('약을 안 먹었을 때', '')
          : f.endsWith('MedNew.tsx')
            ? text.replaceAll('직접 입력', '').replaceAll('입력 끝', '')
            : f.endsWith('ElderHome.tsx')
              ? text.replaceAll('안 먹었어요로 바꾸기', '')
              : f.endsWith('YesterdayAsk.tsx')
                ? text.replaceAll('안 먹었어요', '')
                : text
      for (const w of BANNED) expect(allowed.includes(w), `${f}: '${w}'`).toBe(false)
    })
  }
  it('화면 파일을 찾았다', () => expect(Object.keys(files).length).toBeGreaterThan(4))
})
