import { describe, expect, it } from 'vitest'
import { measureSkew, parseEnvelope, slotsFor, type OcrLine } from './envelope'

const L = (...t: string[]) => t.map((text) => ({ text }))
const TODAY = '2026-12-05'

describe('UT-COM-11 약봉투 읽기', () => {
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
    expect(e.pharmacy).toBe('구름약국')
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
    expect(e.meds).toEqual([{ name: '약A정', amount: 0.5, unit: '정', times: null, days: null, readTwice: true }])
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
      { name: '약A정', amount: 1, unit: '정', times: 3, days: null, amountUnsure: true },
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

  it("제형 끝말·함량의 흔한 오인식('캡슬'·'크립'·'서 방정'·'정BOmg')", () => {
    const e = parseEnvelope(
      L('약가나캡슬100mg [효능 설명]', '약다라크립(20G)', '약마바이알서 방정', '*약자차정BOmg(성분)(80mg/1정)'),
      TODAY,
    )
    expect(e.meds.map((m) => m.name)).toEqual([
      '약가나캡슐 100mg',
      '약다라크림 20G',
      '약마바이알서방정',
      '약자차정 80mg',
    ])
  })

  it("설명 글의 두 글자 조각('노액'·'나정')과 '필름…정' 오인식은 약으로 보지 않는다", () => {
    const e = parseEnvelope(L('약가나정 1 3 5', '흰색 필름코당정 노액 나정'), TODAY)
    expect(e.meds.map((m) => m.name)).toEqual(['약가나정'])
  })

  it('처방전 표: 숫자 칸이 약 이름보다 아래로 찍혀 따로 한 줄이면 그 약에 붙인다', () => {
    const P = (text: string, x: number, y: number) => ({ text, x, y, h: 20, w: text.length * 12 })
    const e = parseEnvelope(
      [
        P('처방 의약품의 명칭', 10, 100),
        P('1회 투여량', 300, 100),
        P('1일 투여횟수', 400, 100),
        P('총 투약일수', 500, 100),
        P('약가정/1정', 10, 140),
        P('1', 300, 168),
        P('2', 400, 168),
        P('3', 500, 168),
        P('약나정/1정', 10, 240),
        P('0.5', 300, 268),
        P('3', 400, 268),
        P('7', 500, 268),
      ],
      TODAY,
    )
    expect(e.meds).toEqual([
      { name: '약가정', amount: 1, unit: '정', times: 2, days: 3 },
      { name: '약나정', amount: 0.5, unit: '정', times: 3, days: 7 },
    ])
  })

  it("약봉투: 이름 칸과 복용법 칸('1정 3회 5일')이 다른 줄이면 바로 앞 약 값으로", () => {
    const e = parseEnvelope(
      L('약가나정 [해열진통제]', '흰색의 원형 정제', '1정3회5일분', '약다라캡슐 [위장약]', '2정 2회 3일'),
      TODAY,
    )
    expect(e.meds.map((m) => [m.name, m.times, m.days])).toEqual([
      ['약가나정', 3, 5],
      ['약다라캡슐', 2, 3],
    ])
  })

  it("처방전 머리말이 두 줄로 나뉘고 '투약일 수'처럼 띄어 읽혀도 일수 칸을 찾는다", () => {
    const P = (text: string, x: number, y: number) => ({ text, x, y, h: 20, w: text.length * 12 })
    const e = parseEnvelope(
      [
        P('처방의약품의 명칭', 10, 100),
        P('1회', 300, 100),
        P('1일', 400, 100),
        P('투약량', 300, 125),
        P('투여횟수', 400, 125),
        P('투약일 수', 500, 125),
        P('약가정', 10, 170),
        P('1', 310, 170),
        P('2', 420, 170),
        P('7', 520, 170),
      ],
      TODAY,
    )
    expect(e.meds).toEqual([{ name: '약가정', amount: 1, unit: '정', times: 2, days: 7 }])
  })

  it('옆으로 찍힌 처방전: 세로로 긴 글줄 상자의 약 이름을 숫자 칸으로 잘못 나누지 않는다', () => {
    // 사진을 옆으로 찍어 글줄이 모두 90°, 상자는 세로로 길다(줄마다 x가 다름)
    const V = (text: string, x: number) => ({ text, x, y: 100, w: 40, h: 600, a: 90 })
    const e = parseEnvelope(
      [
        V('처방 의약품의 명칭 안내문', 100),
        V('123456789 (약) 약가 정 [50mg] 1 2 30', 200),
        V('조제기관 이름 확인', 300),
        // 한두 글자 조각은 상자가 짧다(보통 줄 높이를 낮춤)
        ...['1', '2', '3', '4', '5'].map((t, i) => ({ text: t, x: 400, y: 100 + i * 40, w: 30, h: 20, a: 90 })),
      ],
      TODAY,
    )
    expect(e.meds.map((m) => m.name)).toEqual(['약가정 50mg'])
  })

  it("약국·병원은 줄 전체가 아니라 이름만('상 호 …약국', 낱글자로 띄어 읽힌 '하 늘 병 원')", () => {
    const e = parseEnvelope(
      L(
        '본인부담금 6,100 원 병원정보 : 구름소아과의원 우',
        '상 호 별빛약국 흰색 장방형 필름코팅정',
        '사용기한 내에 병원 외부 약국에 제출하셔야 합니다.',
        '약가나정 1 3 5',
      ),
      TODAY,
    )
    expect(e.pharmacy).toBe('별빛약국')
    expect(e.hospital).toBe('구름소아과의원')
    expect(parseEnvelope(L('발행기관 하 늘 병 원', '약가나정 1 3 5'), TODAY).hospital).toBe('하늘병원')
    expect(parseEnvelope(L('달빛 약국 02-000-0000', '약가나정 1 3 5'), TODAY).pharmacy).toBe('달빛약국')
  })

  it("약봉투 영수증 표('약품명 투약량 회수 일수')를 먼저 읽고, 복약안내 칸에 다시 나온 약은 같은 약으로", () => {
    const e = parseEnvelope(
      L(
        '약가나정 [해열진통제] 흰색 정제',
        '약다라캡슐 (알러지질환약)',
        '약품명 투약량 회수 일수',
        '약가나정 1 3 5',
        '약다라캡슐 1 2 5',
        '약가나정3mg 흰색 장방형',
      ),
      TODAY,
    )
    expect(e.meds.map((m) => [m.name, m.amount, m.times, m.days])).toEqual([
      ['약가나정', 1, 3, 5],
      ['약다라캡슐', 1, 2, 5],
    ])
  })

  describe('D-617-11 넓은 처방전 표가 조금 기울면 줄이 섞이던 것', () => {
    // 약품명 · 1회량 · 1일 횟수 · 일수 · 복용법 표(합성 처방전 모양). 한 줄 높이 44, 표 너비 약 900
    const cells: [string, number, number, number, number][] = [
      ['문서번호: 시험-01', 66, 212, 248, 27],
      ['환자: 하늘이', 66, 252, 180, 26],
      ['발행일: 2026-11-01', 66, 292, 241, 26],
      ['발행기관: 가상의원', 66, 332, 230, 26],
      ['약품명', 66, 395, 63, 24],
      ['1회량', 520, 395, 54, 22],
      ['1일 횟수', 651, 395, 96, 28],
      ['일수', 829, 395, 42, 22],
      ['복용법', 949, 395, 63, 22],
      ['약가나정 5mg', 66, 446, 170, 28],
      ['0.5', 518, 447, 33, 18],
      ['2', 661, 447, 11, 18],
      ['3', 830, 447, 10, 17],
      ['식후', 949, 447, 41, 22],
      ['약다라캡슐 10mg', 66, 490, 204, 27],
      ['1', 520, 491, 5, 16],
      ['3', 663, 491, 10, 18],
      ['5', 829, 491, 11, 18],
      ['식전', 949, 491, 42, 22],
      ['약마바정 25mg', 66, 535, 180, 24],
      ['2', 517, 535, 11, 18],
      ['1', 663, 535, 6, 17],
      ['7', 829, 535, 11, 18],
      ['취침 전', 949, 535, 71, 22],
    ]
    /** deg만큼 기운 사진(글자 인식은 기운 각도를 0으로 줄 때가 있음 → a 없이) */
    const tilted = (deg: number, drop: string[] = []): OcrLine[] => {
      const r = (deg * Math.PI) / 180
      return cells
        .filter(([t, x]) => !drop.includes(`${t}@${x}`))
        .map(([text, x, cy, w, h]) => {
          const cx = x + w / 2
          const nx = cx * Math.cos(r) - cy * Math.sin(r)
          const ny = cx * Math.sin(r) + cy * Math.cos(r)
          return { text, x: nx - w / 2, y: ny - h / 2, w, h, a: 0 }
        })
    }
    const rowsOf = (lines: OcrLine[]) =>
      parseEnvelope(lines, TODAY).meds.map((m) => [m.name, m.times, m.days, m.when?.slots ?? []])
    const right = [
      ['약가나정 5mg', 2, 3, []],
      ['약다라캡슐 10mg', 3, 5, []],
      ['약마바정 25mg', 1, 7, ['bedtime']],
    ]

    it('2~3° 기울어도 줄마다 제 값(다른 줄의 자기 전·일수가 붙지 않음)', () => {
      for (const deg of [-3, -2.5, -2, 0, 2, 2.5, 3]) expect(rowsOf(tilted(deg)), `${deg}°`).toEqual(right)
    })

    it('숫자 한 자를 못 읽어도 그 칸만 비고 옆 줄 값을 가져오지 않는다', () => {
      const got = rowsOf(tilted(3, ['2@661']))
      expect(got[0]).toEqual(['약가나정 5mg', null, 3, []])
      expect(got.slice(1)).toEqual(right.slice(1))
      const got2 = rowsOf(tilted(-3, ['7@829']))
      expect(got2[2]).toEqual(['약마바정 25mg', 1, null, ['bedtime']])
      expect(got2.slice(0, 2)).toEqual(right.slice(0, 2))
    })

    it('조각 자리로 기울기를 잰다', () => {
      // 짝마다 글자 높이 1/4 안이면 맞다고 보는 어림값(같은 방향, 1° 안 · 같은 표면 0°에 가까운 쪽)
      expect(measureSkew(tilted(3))).toBeGreaterThanOrEqual(2)
      expect(measureSkew(tilted(-2))).toBeLessThanOrEqual(-1)
      expect(measureSkew(tilted(0))).toBe(0)
    })

    it('재발(0.1.634): 바로 찍은 표에 폰이 줄 각도 1~1.5°를 줘도 표를 돌리지 않고 줄마다 제 값', () => {
      // 폰 글자 인식이 준 모양(원본 읽기 1 + 잘라 키워 다시 읽기 2, 약 이름 둘은 원본에서 빠짐, 줄 각도 0~1.5°).
      // 고치기 전: 1° 돌려 묶어 둘째 약에 셋째 약의 '자기 전'·1회·7일이, 첫째 약에 둘째 약 값이 붙었다
      const raw: [string, number, number, number, number, number, number][] = [
        ['OCR TEST -실제 처방 및 복약 지시 아닙님', 67, 119, 491, 31, 0.96, 1],
        ['문서번호: RX_01_01', 66, 199, 248, 29, 1.21, 1],
        ['환자: 시험환자-0101', 66, 239, 244, 24, 1.05, 1],
        ['발행일: 2026-11-01', 68, 281, 241, 28, 1.08, 1],
        ['발행기관: 가상의원 01', 68, 319, 259, 28, 0, 1],
        ['야포명', 58, 379, 77, 19, 1.33, 1],
        ['약마바정 25mg', 67, 521, 204, 27, 0, 1],
        ['1회량', 520, 381, 54, 24, 1.03, 1],
        ['0.5', 518, 441, 33, 16, 0.58, 1],
        ['1', 520, 479, 5, 15, 1.27, 1],
        ['2', 517, 529, 11, 20, 0, 1],
        ['가상 데이터 조제 및 투약 금지 DANA QA', 54, 1399, 537, 31, 0, 1],
        ['1일 횟수', 651, 381, 96, 25, 0, 1],
        ['2', 661, 436, 11, 15, 0.72, 1],
        ['3', 663, 479, 10, 19, 0, 1],
        ['1', 663, 526, 6, 17, 0, 1],
        ['일수', 829, 385, 42, 21, 0, 1],
        ['3', 830, 439, 10, 14, 1.04, 1],
        ['5', 829, 484, 11, 19, 0.73, 1],
        ['7', 829, 525, 11, 18, 1.36, 1],
        ['복용법', 949, 386, 63, 19, 0, 1],
        ['식후', 949, 440, 41, 24, 0.64, 1],
        ['식전', 949, 480, 42, 19, 0, 1],
        ['취침 전', 949, 527, 71, 21, 0, 1],
        ['약품명', 66, 384, 63, 22, 1.47, 2],
        ['약가나정 5mg', 66, 440, 167, 21, 0, 2],
        ['약다라캡슐 10mg', 66, 480, 204, 27, 0.71, 2],
        ['약마바정 25mg', 66, 519, 205, 26, 0.71, 2],
        ['1회량', 519, 385, 55, 24, 0.93, 2],
        ['1', 519, 480, 5, 14, 0, 2],
        ['1일 횟수', 653, 385, 95, 28, 0, 2],
        ['2', 661, 437, 10, 20, 0, 2],
        ['3', 661, 485, 11, 19, 0.98, 2],
        ['1', 662, 522, 6, 18, 0, 2],
        ['3', 828, 441, 10, 16, 1.3, 2],
        ['5', 829, 483, 10, 15, 0, 2],
        ['7', 828, 525, 11, 16, 0.65, 2],
        ['복용법', 948, 380, 63, 22, 1.41, 2],
        ['식후', 949, 437, 42, 25, 1.18, 2],
        ['식전', 949, 476, 42, 21, 0.79, 2],
        ['취침 전', 940, 521, 79, 24, 0.89, 2],
      ]
      const lines: OcrLine[] = raw.map(([text, x, y, w, h, a, p]) => ({ text, x, y, w, h, a, p }))
      expect(rowsOf(lines)).toEqual(right)
    })

    it('재발 2(0.1.643): 위아래 두 약 줄이 한 줄로 묶여도 아래 약이 빠지지 않고 며칠분이 위 약에 붙지 않음', () => {
      // 둘째 약 줄 조각이 첫째 줄 쪽으로 25px 올라와 읽힌 모양(줄 사이 44px). 고치기 전: 첫째·둘째 줄이 한 줄로 묶여
      // 둘째 약이 통째로 빠지고 첫째 약이 0.5 · 2회 · 5일(둘째 약 며칠분)이 됐다(실기기 재시험 그대로)
      const rows: [string, number, number, number, number][] = [
        ['약품명', 66, 384, 63, 22],
        ['1회량', 519, 385, 55, 24],
        ['1일 횟수', 653, 385, 95, 28],
        ['일수', 829, 385, 42, 21],
        ['복용법', 948, 380, 63, 22],
        ['약가나정 5mg', 66, 440, 167, 21],
        ['0.5', 518, 441, 33, 16],
        ['2', 661, 436, 11, 15],
        ['3', 830, 439, 10, 14],
        ['식후', 949, 440, 41, 24],
        ['약다라캡슐 10mg', 66, 455, 204, 27],
        ['1', 520, 454, 5, 15],
        ['3', 663, 454, 10, 19],
        ['5', 829, 459, 11, 19],
        ['식전', 949, 455, 42, 19],
        ['약마바정 25mg', 66, 519, 205, 26],
        ['2', 517, 529, 11, 20],
        ['1', 663, 526, 6, 17],
        ['7', 829, 525, 11, 18],
        ['취침 전', 949, 527, 71, 21],
      ]
      const lines: OcrLine[] = rows.map(([text, x, y, w, h]) => ({ text, x, y, w, h, a: 0 }))
      expect(rowsOf(lines)).toEqual(right)
    })
  })

  it('하루 횟수 → 처음 고를 때', () => {
    expect(slotsFor(2)).toEqual(['morning', 'dinner'])
    expect(slotsFor(null)).toEqual([])
  })
})
