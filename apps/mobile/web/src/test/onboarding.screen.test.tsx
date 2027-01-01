// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { clearRevoked, isRevoked, markRevoked, releasedWhy, type Released } from '../data/revoked'
import { Onboarding } from '../screens/Onboarding'
import { SENSITIVE } from '../data/consentText'
import { OFF, phoneBack, renderWith } from './render'

/** I-001: 인트로(Onboarding) '상' 시나리오 화면 단위 시험. 문구가 아니라 data-testid(I-003)로 찾는다 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const type = async (id: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value } })
  })
}
async function toO03() {
  renderWith(<Onboarding onDone={vi.fn()} />)
  await tap('O00-next')
  await tap('O01-next')
  await tap('O02-next')
  expect(at()).toBe('O03')
}

describe('인트로 첫 화면들', () => {
  it('UT-O00-02: 첫 화면에서 시작하기 → 다나가 하는 일', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    expect(at()).toBe('O00')
    await tap('O00-next')
    expect(at()).toBe('O01')
  })

  it('UT-O01-04 UT-O00-05 BACK-02: O01에서 폰 뒤로 → O00, O00에서는 폰 기본(앱을 뒤로)', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    await tap('O00-next')
    let handled = false
    await act(async () => {
      handled = phoneBack()
    })
    expect(handled).toBe(true)
    expect(at()).toBe('O00')
    await act(async () => {
      handled = phoneBack()
    })
    expect(handled).toBe(false)
  })

  it('O02: 직접 해보기는 곳·세기 칩을 고를 수 있다', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    await tap('O00-next')
    await tap('O01-next')
    const chip = screen.getByTestId('O02-chip-3')
    await tap('O02-chip-3')
    expect(chip.getAttribute('aria-pressed')).toBe('true')
  })

  it('UT-O03-02: 환자 → 나에 대해(OP1)', async () => {
    await toO03()
    await tap('O03-patient')
    expect(screen.getByTestId('O03-patient').getAttribute('aria-pressed')).toBe('true')
    await tap('O03-next')
    expect(at()).toBe('OP1s')
  })

  it('UT-O03-04: 보호자예요 › OG1 환자가 이미 다나를 써요 → 코드(가입 필수 스위치가 꺼진 동안 옛 초대 길 그대로)', async () => {
    await toO03()
    await tap('O03-guardian')
    await tap('O03-next')
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGC')
  })

  it('UT-O03-03: 보호자 → OG1', async () => {
    await toO03()
    await tap('O03-guardian')
    await tap('O03-next')
    expect(at()).toBe('OG1')
  })

  it('UT-O03-06 BACK-01: O03의 ‹는 O02로', async () => {
    await toO03()
    await tap('O03-back')
    expect(at()).toBe('O02')
  })
})

describe('OP1 · OP2 나에 대해', () => {
  async function toOP1() {
    await toO03()
    await tap('O03-patient')
    await tap('O03-next')
  }

  it('UT-OP1-00: 처음 열면 빈칸에 커서가 있고 칩은 정한 순서(화면명세 v4.146 · v4.147)', async () => {
    await toOP1()
    expect((screen.getByTestId('OP1s-name') as HTMLInputElement).value).toBe('')
    expect(document.activeElement?.id).toBe('op1-name')
    const order = ['첫째', '둘째', '아빠', '엄마', '할머니', '할아버지']
    const shown = [...document.querySelectorAll('button')]
      .map((b) => b.textContent ?? '')
      .filter((t) => order.includes(t))
    expect(shown).toEqual(order)
    for (const n of order) expect(screen.getByTestId(`OP1s-chip-${n}`).getAttribute('aria-pressed')).toBe('false')
    expect((screen.getByTestId('OP1s-next') as HTMLButtonElement).matches(OFF)).toBe(true)
    await tap('OP1s-chip-첫째')
    expect((screen.getByTestId('OP1s-name') as HTMLInputElement).value).toBe('첫째')
    expect((screen.getByTestId('OP1s-next') as HTMLButtonElement).matches(OFF)).toBe(false)
  })

  it('UT-OP1-03: 이름을 지우면 다음을 못 누른다', async () => {
    await toOP1()
    await type('OP1s-name', '')
    expect((screen.getByTestId('OP1s-next') as HTMLButtonElement).matches(OFF)).toBe(true)
  })

  it('UT-OP1-04: 빈칸만 적어도 다음을 못 누른다', async () => {
    await toOP1()
    await type('OP1s-name', '   ')
    expect((screen.getByTestId('OP1s-next') as HTMLButtonElement).matches(OFF)).toBe(true)
  })

  it('UT-OP1-06: 명세 2.6 — 꺼진 [다음]을 누르면 이유 한 줄 + 이름 칸 포커스', async () => {
    await toOP1()
    await type('OP1s-name', '')
    expect(screen.queryByText('이름을 적어 주세요')).toBeNull()
    fireEvent.click(screen.getByTestId('OP1s-next'))
    expect(screen.getByText('이름을 적어 주세요')).toBeTruthy()
    expect(document.activeElement?.id).toBe('op1-name')
    expect(screen.getByTestId('OP1s-name')).toBeTruthy()
  })

  it('UT-OP1-05: 이름을 적으면 다음 → OP2', async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    expect((screen.getByTestId('OP1s-next') as HTMLButtonElement).disabled).toBe(false)
    await tap('OP1s-next')
    expect(at()).toBe('OP2')
  })

  it('UT-OP1-10 BACK-02: OP2에서 폰 뒤로 → OP1, 적은 이름은 그대로', async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    await tap('OP1s-next')
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('OP1s')
    expect((screen.getByTestId('OP1s-name') as HTMLInputElement).value).toBe('하늘')
    expect(document.activeElement?.id).not.toBe('op1-name')
  })

  it('OP2: 성별은 하나만 눌린다', async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    await tap('OP1s-next')
    await tap('OP2-chip-female')
    await tap('OP2-chip-male')
    expect(screen.getByTestId('OP2-chip-female').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('OP2-chip-male').getAttribute('aria-pressed')).toBe('true')
  })

  it('UT-OP2-16 · UT-OP2-12: 성별을 고르기 전에는 다음을 눌러도 넘어가지 않고 알려 준다(필수 12/19 · 버튼은 켬 12/27)', async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    await tap('OP1s-next')
    expect((screen.getByTestId('OP2-next') as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByText('성별을 골라 주세요')).toBeNull()
    await tap('OP2-next')
    expect(at()).toBe('OP2')
    expect(screen.getByText('성별을 골라 주세요')).toBeTruthy()
    await tap('OP2-chip-male')
    expect(screen.queryByText('성별을 골라 주세요')).toBeNull()
    await tap('OP2-chip-male') // 다시 눌러도 풀리지 않음
    expect(screen.getByTestId('OP2-chip-male').getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByTestId('OP2-next') as HTMLButtonElement).disabled).toBe(false)
  })

  it("UT-OP2-15: OP2에 개인정보 안내 글과 '말하지 않을래요' 칩이 없다(B4 v4.9)", async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    await tap('OP1s-next')
    expect(screen.queryByText('태어난 해와 성별은 이 폰에만 두어요')).toBeNull()
    expect(screen.queryByTestId('OP2-chip-none')).toBeNull()
  })

  it('UT-OP7-10: ＋는 빈 칸이면 꺼져 있고, 누르면 병이 칩으로 올라가고 칸이 비워진다', async () => {
    await toOP1()
    await type('OP1s-name', '하늘')
    await tap('OP1s-next')
    await tap('OP2-chip-female') // 성별 필수(12/19)
    await tap('OP2-next')
    expect(at()).toBe('OP7')
    expect((screen.getByTestId('OP7-add') as HTMLButtonElement).disabled).toBe(true)
    await type('OP7-condition', '[병 이름 9]')
    await tap('OP7-add')
    expect((screen.getByTestId('OP7-condition') as HTMLInputElement).value).toBe('')
    expect(screen.getByText('[병 이름 9]')).toBeTruthy()
  })

  it('UT-OP1s-V01: (B4 v4.33) OP1s 아래 작은 글 없음 — 초대받은 사람은 O03 "초대를 받았어요"로', async () => {
    await toOP1()
    expect(screen.queryByText('가족이 먼저 나를 등록했어요')).toBeNull()
  })
})

describe('초대 코드(OGC)', () => {
  async function toOGC() {
    await toO03()
    await tap('O03-guardian')
    await tap('O03-next')
    await tap('OG1-agree')
    await tap('OG1-next')
  }

  it('UT-OGC-06: 숫자만 들어간다', async () => {
    await toOGC()
    await type('OGC-code', '12a3-4')
    expect((screen.getByTestId('OGC-code') as HTMLInputElement).value).toBe('1234')
  })

  it('UT-OGC-04: 여섯 자리 전에는 잇기를 못 누른다', async () => {
    await toOGC()
    await type('OGC-code', '123')
    // 버튼은 켜 두고 누르면 이유가 보인다(희성님 12/27)
    expect(screen.getByTestId('OGC-next').matches(OFF)).toBe(true)
    await tap('OGC-next')
    expect(screen.getByText('6자리를 모두 넣어 주세요')).toBeTruthy()
    await type('OGC-code', '123456')
    expect((screen.getByTestId('OGC-next') as HTMLButtonElement).disabled).toBe(false)
  })

  it('UT-O03a-V05 · UT-WDR-O03a-02: O03 "기존 사용자이신가요?" → O03g → "이전 폰 연결하기" O03a, "이전 폰이 없어요" → O03b', async () => {
    await toO03()
    await tap('O03-move')
    await tap('O03-next')
    expect(at()).toBe('O03g')
    await tap('O03g-move')
    await tap('O03g-next')
    expect(at()).toBe('O03a')
    expect((screen.getByTestId('O03a-next') as HTMLButtonElement).disabled).toBe(false) // 늘 켜 두고, 누르면 알려 준다
    await tap('O03a-next')
    expect(screen.getByTestId('O03a-short').textContent).toBe('6자리를 모두 넣어 주세요')
    expect(document.activeElement).toBe(screen.getByTestId('O03a-code'))
    await type('O03a-code', '73a1-204')
    expect((screen.getByTestId('O03a-code') as HTMLInputElement).value).toBe('731204')
    expect((screen.getByTestId('O03a-next') as HTMLButtonElement).disabled).toBe(false)
    await tap('O03a-no-old')
    expect(at()).toBe('O03b')
  })

  it('UT-O00r-V02 F-03 O00r: 까닭을 모르는 풀린 폰은 로그아웃 안내, [확인]을 누르면 표시를 지우고 첫 화면', async () => {
    const restart = vi.fn()
    renderWith(<Onboarding onDone={vi.fn()} revoked onRestart={restart} />)
    expect(at()).toBe('O00r')
    expect(screen.getByText('이 폰은 로그아웃됐어요')).toBeTruthy()
    expect(screen.getByTestId('O00r-note').textContent).toBe('약 알람도 꺼졌어요.')
    expect(screen.queryByTestId('O00r-password')).toBeNull()
    await tap('O00r-next')
    expect(restart).toHaveBeenCalled()
    expect(at()).toBe('O00')
  })

  it('IT-WDR-O00r-02: 까닭마다 글이 다르고, 계정으로 이어받았을 때만 비밀번호 줄', () => {
    const show = (why: Released) => {
      document.body.innerHTML = ''
      renderWith(<Onboarding onDone={vi.fn()} revoked={why} />)
      return document.body.textContent ?? ''
    }
    const at_ = '2026-12-01T09:30:00Z'
    const moved = show({ reason: 'account', at: at_, new_phone: 'Galaxy S26 Ultra', provider: 'kakao' })
    expect(moved).toContain('다른 폰에서 이어 쓰고 있어요')
    expect(screen.getByTestId('O00r-when').textContent).toMatch(/· Galaxy S26 Ultra$/)
    expect(screen.getByTestId('O00r-password').textContent).toBe('내가 한 일이 아니면 카카오 비밀번호를 바꿔 주세요.')
    expect(show({ reason: 'transfer', at: at_ })).not.toContain('비밀번호')
    expect(show({ reason: 'guardian', at: at_ })).toContain('보호자가 기록을 지웠어요')
    expect(show({ reason: 'idle', at: at_ })).toContain('오랫동안 쓰지 않아 기록이 지워졌어요')
    expect(show({ reason: 'admin', at: at_ })).toContain('운영팀이 이 폰의 연결을 풀었어요')
    expect(show({ reason: 'erase', at: at_ })).toContain('모두 지웠어요')
    expect(at()).toBe('O00e')
  })

  it('UT-WDR-O00r-02: 서버 답의 까닭을 적어 두고, 까닭 없는 답이 나중에 와도 지우지 않는다', () => {
    localStorage.clear()
    markRevoked({ code: 'DEV0003' })
    expect([isRevoked(), releasedWhy().reason]).toEqual([true, undefined])
    markRevoked({ code: 'DEV0003', reason: 'transfer', revoked_at: '2026-12-01T09:30:00Z', new_phone: 'Galaxy S22' })
    markRevoked()
    expect(releasedWhy()).toMatchObject({ reason: 'transfer', new_phone: 'Galaxy S22' })
    clearRevoked()
    expect(isRevoked()).toBe(false)
  })
})

describe('D-029 동의 문구 ①', () => {
  const row = (k: string) => SENSITIVE.rows.find((r) => r.k === k)!.v
  it('전화번호는 받지 않는 것에서 빠지고 저장하는 것(선택·암호화)에 있다', () => {
    expect(row('받지 않는 것')).not.toContain('전화번호')
    expect(row('저장하는 것')).toContain('전화번호')
    expect(row('저장하는 것')).toContain('암호화')
  })
})
