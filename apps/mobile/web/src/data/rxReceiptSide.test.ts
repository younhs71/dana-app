import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import fx from './__fixtures__/rx_receipt_side_795.json'

// D-1220-OCR1·2: 실기기(화면 판 795)가 옆으로 찍은 약봉투에서 준 글자 줄 그대로(약 이름은 가상, 개인정보 줄은 뺌).
// 왼쪽 영수증 표(투약량·횟수·일수) 옆 같은 높이에 복약안내 칸(약 이름·설명)이 있는 모양
const lines = fx.lines as OcrLine[]
const meds = (ls: OcrLine[]) =>
  parseEnvelope(ls, '2026-02-10').meds.map((m) => [m.name, m.amount, m.times, m.days] as const)

describe('옆으로 찍은 영수증 표 + 복약안내 칸 약봉투(D-1220-OCR1·2)', () => {
  it('일곱 약 모두 영수증 표 값(양·횟수·일수) 그대로', () => {
    expect(meds(lines)).toEqual([
      ['가나다정 100mg', 1, 3, 3],
      ['라마바정', 1, 3, 3],
      ['사아자정 10mg', 1, 2, 3],
      ['차카타정', 0.5, 3, 3],
      ['파하가캡슐', 1, 3, 3],
      ['나다라마시럽', 0, 3, 3],
      ['가상나라다마바사아자하하정', 1, 3, 3],
    ])
  })

  it('두 번 읽은 숫자 한 자(1)를 두 번 세지 않는다: 옆 사진에선 그 조각 h가 3~6뿐', () => {
    const tabs = lines.filter((l) => l.text === '1' && l.x! >= 700 && l.x! <= 730)
    expect(tabs.length).toBe(2) // 원본·다시 읽기 둘 다 있음
    expect(meds(lines).find((m) => m[0].startsWith('사아자'))).toEqual(['사아자정 10mg', 1, 2, 3])
  })

  it('표 이름 칸에서 잘린 이름(…하하: 1 3 3)은 복약안내 칸의 같은 이름 약에 값을 준다', () => {
    const noCut = lines.filter(
      (l) => !l.text.startsWith('가상나라다마바사아자 하하:') && !l.text.startsWith('가상나라다마바사아자하하:'),
    )
    const last = parseEnvelope(noCut, '2026-02-10').meds.find((m) => m.name.startsWith('가상'))!
    expect([last.times, last.days]).toEqual([null, null])
  })

  it('물약은 mL로 적힌 양만 믿는다(D-1220-OCR3): 단위 없는 표 숫자면 0(추정)으로 묻는다', () => {
    const one = (t: string) => parseEnvelope([{ text: t }], '2026-02-10').meds[0]
    expect(one('가나시럽 10mL 3 5').amount).toBe(10)
    expect(one('가나시럽 1회 15mL 1일 3회 5일분').amount).toBe(15)
    expect(one('가나시럽 1 3 5').amount).toBe(0)
    expect(one('가나정 1 3 5').amount).toBe(1)
  })
})
