import { describe, expect, it } from 'vitest'
import { parseEnvelope, slotsFor } from './envelope'

const L = (...t: string[]) => t.map((text) => ({ text }))
const TODAY = '2026-12-05'

describe('약봉투 읽기', () => {
  it('표 모양 봉투: 이름·양·며칠분·하루 횟수·받은 날·병원·약국', () => {
    const e = parseEnvelope(
      L(
        '복약안내문',
        '환자명 하늘이',
        '조제일자 2026.12.04',
        '하늘소아과의원',
        '약품명 1회 투약량 1일 횟수 총 투약일수',
        '약A정 10mg 1 3 5',
        '약B캡슐 0.5 3 5',
        '약C건조시럽 5mL 3 5',
        '1일 3회 식후 30분 5일분',
        '구름약국 02-000-0000',
      ),
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약A정 10mg', amount: 1, unit: '정' },
      { name: '약B캡슐', amount: 0.5, unit: '캡슐' },
      { name: '약C건조시럽', amount: 5, unit: 'mL' },
    ])
    expect(e.received).toBe('2026-12-04')
    expect(e.days).toBe(5)
    expect(e.timesPerDay).toBe(3)
    expect(e.hospital).toBe('하늘소아과의원')
    expect(e.pharmacy).toBe('구름약국 02-000-0000')
  })

  it('머리말·안내 줄은 약으로 잡지 않고, 같은 약은 한 번만', () => {
    const e = parseEnvelope(L('약품명', '복약 주의사항', '약A정 1/2', '약A정 1/2', '보관 방법 실온'), TODAY)
    expect(e.meds).toEqual([{ name: '약A정', amount: 0.5, unit: '정' }])
  })

  it('미래 날짜는 받은 날이 아니다, 조제일이 없으면 가장 최근 날짜', () => {
    const e = parseEnvelope(L('2026-11-30', '2027-01-01', '2026년 12월 2일'), TODAY)
    expect(e.received).toBe('2026-12-02')
  })

  it('읽은 게 없으면 빈 후보(직접 적기로)', () => {
    expect(parseEnvelope(L('', '흐릿함'), TODAY).meds).toEqual([])
  })

  it('표의 칸이 따로 읽혀도 같은 줄로 묶는다', () => {
    const e = parseEnvelope(
      [
        { text: '3', x: 300, y: 102, h: 20 },
        { text: '약A정', x: 10, y: 100, h: 22 },
        { text: '1', x: 200, y: 101, h: 20 },
        { text: '약B정', x: 10, y: 140, h: 22 },
        { text: '1/2', x: 200, y: 141, h: 20 },
      ],
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약A정', amount: 1, unit: '정' },
      { name: '약B정', amount: 0.5, unit: '정' },
    ])
  })

  it('약품 코드와 (약) 머리말은 이름에서 뺀다', () => {
    const e = parseEnvelope(L('D12345678 (약) 약A정 10mg 1 3 5', '(약)약B캡슐 1'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약A정 10mg', '약B캡슐'])
  })

  it('하루 횟수 → 처음 고를 때', () => {
    expect(slotsFor(2)).toEqual(['morning', 'dinner'])
    expect(slotsFor(null)).toEqual([])
  })
})
