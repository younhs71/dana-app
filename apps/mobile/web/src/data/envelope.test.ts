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
      { name: '약A정 10mg', amount: 1, unit: '정', times: 3, days: 5 },
      { name: '약B캡슐', amount: 0.5, unit: '캡슐', times: 3, days: 5 },
      { name: '약C건조시럽', amount: 5, unit: 'mL', times: 3, days: 5 },
    ])
    expect(e.received).toBe('2026-12-04')
    expect(e.days).toBe(5)
    expect(e.timesPerDay).toBe(3)
    expect(e.hospital).toBe('하늘소아과의원')
    expect(e.pharmacy).toBe('구름약국 02-000-0000')
  })

  it('복합제 함량(5/50mg)을 그대로, 같은 제품의 다른 함량은 다른 약으로', () => {
    const e = parseEnvelope(L('약품명', '1 약A정5/50mg', '2 약B정5mg', '3 약B정20mg'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약A정 5/50mg', '약B정 5mg', '약B정 20mg'])
  })

  it('잇달아 적힌 한 글자 다른 이름은 다른 약, 떨어져 다시 나오면 같은 약', () => {
    const e = parseEnvelope(L('약품명', '1 약가나다정', '2 약가나라정'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약가나다정', '약가나라정'])
    const f = parseEnvelope(L('약품명', '약가나다정 1 3 5', '약마바캡슐 1 3 5', '영수증', '약가나라정'), TODAY)
    expect(f.meds.map((m) => m.name)).toEqual(['약가나다정', '약마바캡슐'])
  })

  it("'캡슐' 오인식('캔슐')을 고쳐 읽는다", () => {
    const e = parseEnvelope(L('약품명', '1 약마바캔슐'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약마바캡슐'])
  })

  it("표시 기호(*·@·▶)가 붙거나 뒤에 '/1정'·'_(1정)'이 붙은 이름", () => {
    const e = parseEnvelope(
      L('약품명', '*약가정80mg(성분)_(80mg/1정) 1 1 60', '@약나수정 1 2 7', '▶약다정/1정 1 3 3', '약라연질캡슐 1 1 30'),
      TODAY,
    )
    expect(e.meds.map((m) => m.name)).toEqual(['약가정 80mg', '약나수정', '약다정', '약라연질캡슐'])
  })

  it('옆으로(90°) 찍혀 상자가 세로로 긴 줄도 한 줄씩 묶는다', () => {
    // 원래 가로줄(y=100, 200)이 90° 돌아 x가 줄 자리, y가 글 방향
    const v = (text: string, x: number, y: number, h: number) => ({ text, x, y, w: 40, h, a: 90 })
    const e = parseEnvelope(
      [
        v('약가정10mg/1정', 900, 100, 600),
        v('1 1 60', 900, 800, 200),
        v('약나캡슐', 800, 100, 400),
        v('1 2 7', 800, 800, 200),
        v('약품명', 1000, 100, 200),
      ],
      TODAY,
    )
    expect(e.meds.map((m) => [m.name, m.times, m.days])).toEqual([
      ['약가정 10mg', 1, 60],
      ['약나캡슐', 2, 7],
    ])
  })

  it('머리말·안내 줄은 약으로 잡지 않고, 같은 약은 한 번만', () => {
    const e = parseEnvelope(L('약품명', '복약 주의사항', '약A정 1/2', '약A정 1/2', '보관 방법 실온'), TODAY)
    expect(e.meds).toEqual([{ name: '약A정', amount: 0.5, unit: '정', times: null, days: null }])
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
      { name: '약A정', amount: 1, unit: '정', times: 3, days: null },
      { name: '약B정', amount: 0.5, unit: '정', times: null, days: null },
    ])
  })

  it('약품 코드와 (약) 머리말은 이름에서 뺀다', () => {
    const e = parseEnvelope(L('D12345678 (약) 약A정 10mg 1 3 5', '(약)약B캡슐 1'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약A정 10mg', '약B캡슐'])
  })

  it('약마다 1회 양·하루 횟수·일수(같은 줄 글)', () => {
    const e = parseEnvelope(
      L('약A정 5mg 1회 0.5 / 하루 2회 / 3일', '약B캡슐 1정씩2회7일분', '약C정 1회 2/ 해루 1회 / 14일'),
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약A정 5mg', amount: 0.5, unit: '정', times: 2, days: 3 },
      { name: '약B캡슐', amount: 1, unit: '정', times: 2, days: 7 },
      { name: '약C정', amount: 2, unit: '정', times: 1, days: 14 },
    ])
  })

  it('표 머리말 칸 자리로 숫자를 맞춘다(빈 칸은 비워 둔다)', () => {
    const P = (text: string, x: number, y: number) => ({ text, x, y, h: 20 })
    const e = parseEnvelope(
      [
        P('약품명', 10, 100),
        P('1회량', 300, 100),
        P('1일 횟수', 400, 100),
        P('일수', 500, 100),
        P('약A정 10mg', 10, 140),
        P('1', 300, 141),
        P('3', 405, 141),
        P('5', 500, 141),
        P('약B캡슐', 10, 180),
        P('0.5', 298, 181),
        P('14', 501, 181),
      ],
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약A정 10mg', amount: 1, unit: '정', times: 3, days: 5 },
      { name: '약B캡슐', amount: 0.5, unit: '캡슐', times: null, days: 14 },
    ])
  })

  it('거꾸로 찍힌 사진도 줄을 바로 묶는다', () => {
    // 180° 돌린 자리: x·y가 모두 뒤집힘
    const P = (text: string, x: number, y: number) => ({ text, x: 1000 - x, y: 1000 - y, h: 20 })
    const e = parseEnvelope(
      [
        P('약A정', 10, 100),
        P('1', 300, 101),
        P('2', 400, 101),
        P('7', 500, 101),
        P('약B정', 10, 140),
        P('0.5', 300, 141),
        P('3', 400, 141),
        P('3', 500, 141),
      ],
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약A정', amount: 1, unit: '정', times: 2, days: 7 },
      { name: '약B정', amount: 0.5, unit: '정', times: 3, days: 3 },
    ])
  })

  it('같은 약이 용량만 달리 여러 줄이면 따로 잡는다', () => {
    const e = parseEnvelope(L('약A정 0.1mg 0.5 1 206', '약A정 0.1mg 0.5 1 30', '약A정 0.1mg 0.5 2 206'), TODAY)
    expect(e.meds.map((m) => [m.times, m.days])).toEqual([
      [1, 206],
      [1, 30],
      [2, 206],
    ])
  })

  it('받은 날은 조제일·교부일 글자 바로 뒤 날짜(발행기관 줄의 다른 날짜가 아님)', () => {
    const e = parseEnvelope(L('발행기관 : 하늘의원 2026-02-05', '조제일자 : 2026-02-02 조제약사'), TODAY)
    expect(e.received).toBe('2026-02-02')
  })

  it('받은 날: 글자와 날짜가 따로 읽혀도 가장 가까운 날짜, 사용기간·완료일은 아님', () => {
    const P = (text: string, x: number, y: number) => ({ text, x, y, h: 50 })
    const e = parseEnvelope(
      [
        P('교부번호 2026년 08월 07일', 500, 600),
        P('사용기간 2026년 08월 18일까지', 500, 2500),
        P('조제년월 일', 600, 2900),
        P('복용완료일 : 2026-02-05', 300, 3200),
      ],
      TODAY,
    )
    expect(e.received).toBe('2026-08-07')
  })

  it('글자 인식이 흔히 틀리는 숫자·단위, 숫자 사이 빈칸 날짜', () => {
    const e = parseEnvelope(L('발행일: 2026-1 1-1 0', '약A캡슐 1Omog 1 3 5'), TODAY)
    expect(e.received).toBe('2026-11-10')
    expect(e.meds[0].name).toBe('약A캡슐 10mg')
  })

  it('다시 읽은 것은 원본에 없는 자리만 채운다', () => {
    const P = (text: string, x: number, y: number, p: number) => ({ text, x, y, h: 20, w: text.length * 12, p })
    const e = parseEnvelope(
      [
        P('약품명', 10, 100, 1),
        P('1회량', 300, 100, 1),
        P('1일 횟수', 400, 100, 1),
        P('일수', 500, 100, 1),
        P('약A정', 10, 140, 1),
        P('1', 300, 141, 1),
        P('5', 500, 141, 1),
        // 다시 읽기: 원본이 놓친 하루 횟수 칸, 원본과 겹치는 이름은 버림
        P('3', 405, 142, 2),
        P('약A정', 11, 139, 2),
      ],
      TODAY,
    )
    expect(e.meds).toEqual([{ name: '약A정', amount: 1, unit: '정', times: 3, days: 5 }])
  })

  it("붙어 읽힌 '1 3' → '13'은 양·횟수로 나눈다", () => {
    const e = parseEnvelope(L('약A정 13 3'), TODAY)
    expect(e.meds[0]).toMatchObject({ amount: 1, times: 3, days: 3 })
  })

  it('하루 횟수 → 처음 고를 때', () => {
    expect(slotsFor(2)).toEqual(['morning', 'dinner'])
    expect(slotsFor(null)).toEqual([])
  })
})
