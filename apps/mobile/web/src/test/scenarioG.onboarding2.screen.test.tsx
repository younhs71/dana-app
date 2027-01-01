// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Onboarding } from '../screens/Onboarding'
import { makeCtx, renderWith, OFF } from './render'

/** 시나리오 연결 2차(인트로·보호자 길·나이·병·동의): 시험 제목에 시나리오 ID를 둔다 */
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
const off = (id: string) => {
  const b = screen.getByTestId(id) as HTMLButtonElement
  return b.matches(OFF)
}
const THIS_YEAR = new Date().getFullYear()
const text = (re: RegExp | string) => screen.getByText(re)

async function start(props: Partial<React.ComponentProps<typeof Onboarding>> = {}, ctx = makeCtx()) {
  const r = renderWith(<Onboarding onDone={vi.fn()} {...props} />, ctx)
  await tap('O00-next')
  return r
}
async function toO02() {
  await start()
  await tap('O01-next')
}
async function toO03() {
  await toO02()
  await tap('O02-next')
}
async function toOP1s() {
  await toO03()
  await tap('O03-patient')
  await tap('O03-next')
}
async function toOP2(year?: number) {
  await toOP1s()
  await tap('OP1s-chip-첫째')
  await tap('OP1s-next')
  if (year) await type('OP2-year', String(year))
}
/** 명세 v4.21: OP5 삭제 — OP2(성별) 다음은 OP7(병 이름) */
async function toOP7(year = THIS_YEAR - 40) {
  await toOP2(year)
  await tap('OP2-chip-female')
  await tap('OP2-next')
  expect(at()).toBe('OP7')
}
async function toOGN(who: '아이' | '어르신' | '다른 가족') {
  await toO03()
  await tap('O03-guardian')
  await tap('O03-next')
  fireEvent.click(screen.getByText('제가 먼저 시작할게요'))
  await tap('OG1-agree')
  await tap('OG1-next')
  fireEvent.click(screen.getByText(who))
  await tap('OGN-next')
}

describe('인트로(O00~O03)', () => {
  it('UT-O00-03 · UT-O03-V06: 칸 3개(환자 · 보호자 · 기존 사용자), 초대를 받았어요는 작은 글 → 기존 사용자이신가요? → O03g', async () => {
    await toO03()
    expect(screen.getAllByRole('button', { pressed: false }).length + 1).toBeGreaterThanOrEqual(3)
    expect(screen.getByTestId('O03-invited').className).toBe('link')
    expect(screen.getByText('쓰던 기록을 불러와요')).toBeTruthy()
    await tap('O03-move')
    await tap('O03-next')
    expect(at()).toBe('O03g')
  })
  it('UT-O01-02: 다음 → O02로', async () => {
    await start()
    await tap('O01-next')
    expect(at()).toBe('O02')
  })
  it('UT-O02-02: 아무것도 안 고름 → 저장하기 비활성', async () => {
    await toO02()
    expect((text('저장하기') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-O02-03: 곳만 고름 → 저장하기 비활성', async () => {
    await toO02()
    fireEvent.click(screen.getByText('머리가 아파요'))
    expect((text('저장하기') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-O02-04: 정도만 고름 → 저장하기 비활성', async () => {
    await toO02()
    await tap('O02-chip-3')
    expect((text('저장하기') as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-O02-06: 건너뛰기(다음) → O03으로', async () => {
    await toO02()
    await tap('O02-next')
    expect(at()).toBe('O03')
  })
  it('UT-O02-07: 설명 문구 → 안내와 실제 고르는 수가 같음(곳 하나·정도 하나, 연습이라 기록 안 남김)', async () => {
    await toO02()
    expect(text('아픈 곳과 정도를 골라 보세요 · 연습이에요')).toBeTruthy()
    fireEvent.click(screen.getByText('머리가 아파요'))
    fireEvent.click(screen.getByText('어지러워요'))
    const places = ['머리가 아파요', '어지러워요', '속이 메스꺼워요', '피곤해요']
    expect(
      places.filter((p) => screen.getByText(p).closest('button')?.getAttribute('aria-pressed') === 'true'),
    ).toEqual(['어지러워요'])
    await tap('O02-chip-4')
    expect(screen.getByTestId('O02-chip-4').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('보호자 · 시작(OG1) · 누구를 챙기나요(OGN)', () => {
  it('UT-OG1-03: 환자가 이미 다나를 써요가 처음 골라져 있고, 동의 전에는 가입이 꺼짐', async () => {
    await toO03()
    await tap('O03-guardian')
    await tap('O03-next')
    expect(screen.getByTestId('OG1-join').getAttribute('aria-pressed')).toBe('true')
    await tap('OG1-next')
    expect(at()).toBe('OG1')
    await tap('OG1-agree')
    await tap('OG1-next')
    expect(at()).toBe('OGC')
  })
  it('UT-OG1-05: 링크로 열면 OGL부터, ‹ → OG1(명세 OGL ‹ → OG1) · OG1은 뒤로 버튼이 없다(trail 비었음)', async () => {
    renderWith(<Onboarding onDone={vi.fn()} link="tok-1" />)
    expect(at()).toBe('OGC')
    await tap('OGC-back')
    expect(at()).toBe('OG1')
    expect(screen.queryByTestId('OG1-back')).toBeNull()
  })
  it('UT-OGN-02: 아이 → 다음 → OP1 제목 "환자를 뭐라고", 이름 칩 여섯 호칭, 빈칸에 커서(명세 v4.147)', async () => {
    await toOGN('아이')
    expect(at()).toBe('OP1')
    expect(screen.getByText(/환자를 뭐라고 부를까요/)).toBeTruthy()
    for (const n of ['할아버지', '할머니', '아빠', '엄마', '첫째', '둘째']) expect(screen.getByText(n)).toBeTruthy()
    expect(screen.queryByText('막내')).toBeNull()
    expect((screen.getByTestId('OP1-name') as HTMLInputElement).value).toBe('')
    expect(document.activeElement?.id).toBe('op1-name')
  })
  it('UT-OGN-03: 어르신 → 다음 → OP1(빈칸으로 열림, 명세 v4.147)', async () => {
    await toOGN('어르신')
    expect(at()).toBe('OP1')
    expect(screen.getByText(/환자를 뭐라고 부를까요/)).toBeTruthy()
    expect((screen.getByTestId('OP1-name') as HTMLInputElement).value).toBe('')
  })
  it('UT-OGN-04: 다른 가족 → 다음 → OP1로, 기본 태어난 해 30세', async () => {
    await toOGN('다른 가족')
    expect(at()).toBe('OP1')
    await type('OP1-name', '첫째')
    await tap('OP1-next')
    expect(at()).toBe('OP2')
    expect(screen.getByText('30세')).toBeTruthy()
  })
})

describe('이름(OP1) · 태어난 해(OP2)', () => {
  it('UT-OP1-06: 칩 "엄마" 누름 → 이름 칸이 칩 값으로 채워짐', async () => {
    await toOGN('아이')
    fireEvent.click(screen.getByText('엄마'))
    expect((screen.getByTestId('OP1-name') as HTMLInputElement).value).toBe('엄마')
  })
  it('UT-OP1-07: 앞뒤 공백 이름 → 저장 이름은 앞뒤 공백 제거', async () => {
    const ctx = makeCtx()
    await toOP5Share(ctx, '  하늘이  ')
    const people = await ctx.store.select('person', {})
    expect(people.length).toBeGreaterThanOrEqual(1)
    expect(String((people[0] as unknown as { display_name: string }).display_name)).toBe('하늘이')
  })
  it('UT-OP1-09: 아래 안내 → 안내 표시', async () => {
    await toOP1s()
    expect(text('잠금 화면 알림에는 이름이 안 나와요')).toBeTruthy()
  })
  it('UT-OP2-02: 열기(아이 폰 길) → 기본 아이 10세', async () => {
    await toOGN('아이')
    await tap('OP1-chip-첫째')
    await tap('OP1-next')
    expect(screen.getByText('10세')).toBeTruthy()
  })
  it('UT-OP2-03: 열기(어르신) → 기본 75세', async () => {
    await toOGN('어르신')
    await tap('OP1-chip-첫째')
    await tap('OP1-next')
    expect(screen.getByText('75세')).toBeTruthy()
  })
  it('UT-OP2-04: 열기(환자 본인) → 기본 30세', async () => {
    await toOP2()
    expect(screen.getByText('30세')).toBeTruthy()
  })
  it('UT-OP2-05: +10을 올해 넘게 → 올해에서 멈춤', async () => {
    await toOP2(THIS_YEAR - 3)
    fireEvent.click(screen.getByText('+10'))
    expect((screen.getByTestId('OP2-year') as HTMLInputElement).value).toBe(String(THIS_YEAR))
  })
  it('UT-OP2-06: −10을 1900 밑으로 → 1900에서 멈춤', async () => {
    await toOP2(1905)
    fireEvent.click(screen.getByText(/^[−-]10$/))
    expect((screen.getByTestId('OP2-year') as HTMLInputElement).value).toBe('1900')
  })
  it('UT-OP2-07: 해 고름(75세) → "한 단계씩" 안내', async () => {
    await toOP2(THIS_YEAR - 75)
    expect(screen.getByText('한 단계씩 천천히 보여 드릴게요')).toBeTruthy()
  })
  it('UT-OP2-08: 해 고름(30세) → 안내 없음', async () => {
    await toOP2(THIS_YEAR - 30)
    expect(screen.queryByText('한 단계씩 천천히 보여 드릴게요')).toBeNull()
  })
})

async function toOP5Share(ctx = makeCtx(), name = '하늘이') {
  await start({}, ctx)
  await tap('O01-next')
  await tap('O02-next')
  await tap('O03-patient')
  await tap('O03-next')
  await type('OP1s-name', name)
  await tap('OP1s-next')
  await type('OP2-year', String(THIS_YEAR - 40))
  await tap('OP2-chip-female')
  await tap('OP2-next')
  await tap('OP7-unknown')
  await tap('MN1-later')
  await waitFor(() => expect(at()).toBe('OP5a'))
  await tap('OP5a-agree')
  await tap('OP5a-next')
  await waitFor(() => expect(at()).toBe('OP11'))
}

describe('병(OP7·OP8) · OP5 삭제(명세 v4.21)', () => {
  it('UT-OP5a-V02: OP5 삭제 — OP2 → OP7 직행, OP5a가 늘 나옴(제목 "회원 가입할까요?", 미리 체크 없음)', async () => {
    await toOP7()
    expect(screen.queryByText('가족과 같이 봐요 · 권해요')).toBeNull()
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
    expect(screen.getByText('회원 가입할까요?')).toBeTruthy()
    expect(screen.queryByText('동의가 필요해요')).toBeNull()
    expect(screen.getByTestId('OP5a-agree').getAttribute('aria-pressed')).toBe('false')
  })
  it('UT-OP7-02: 제목 → 질문(OP7)', async () => {
    await toOP7()
    expect(screen.getByText(/어디가 아파요\?/)).toBeTruthy()
  })
  it('UT-OP7-03: 병 0개 → 다음 비활성', async () => {
    await toOP7()
    expect(off('OP7-next')).toBe(true)
  })
  it('UT-OP7-04: 병 2개 고름 → 버튼 "2개 골랐어요 · 다음", OP8로', async () => {
    await toOP7()
    const chips = document.querySelectorAll('#op7-conds button, #op7-conds [role="button"]')
    expect(chips.length).toBeGreaterThan(2)
    fireEvent.click(chips[0])
    fireEvent.click(chips[1])
    expect(screen.getByTestId('OP7-next').textContent).toMatch(/2개 골랐어요 · 다음/)
    await tap('OP7-next')
    expect(at()).toBe('OP8')
  })
  it('UT-OP7-05: 아직 몰라요 · 나중에 적을게요 → 병 없이 MN1로', async () => {
    await toOP7()
    await tap('OP7-unknown')
    expect(at()).toBe('MN1')
  })
  it('UT-OP7-06: 빈 직접 쓰기로 더하기 → 더하기 비활성', async () => {
    await toOP7()
    expect(off('OP7-add')).toBe(true)
  })
  it('UT-OP7-07: "가" 다시 더하기 → 더하기 비활성(중복) / UT-OP7-08 공백 포함도 같은 이름', async () => {
    await toOP7()
    await type('OP7-condition', '가')
    await tap('OP7-add')
    await type('OP7-condition', ' 가 ')
    await tap('OP7-add')
    const made = Array.from(document.querySelectorAll('#op7-conds button, #op7-conds [role="button"]')).filter(
      (b) => b.textContent === '가',
    )
    expect(made.length).toBe(1)
  })
  it('UT-OP7-09: 아래 안내 → 표시', async () => {
    await toOP7()
    expect(screen.getByText('병 이름은 잠금 화면 알림에 안 나와요')).toBeTruthy()
  })
  it('UT-OP8-02·UT-OP8-04: 병 2개 → 병마다 한 번씩, 뒤로 → 첫째 병 화면으로', async () => {
    await toOP7()
    const chips = document.querySelectorAll('#op7-conds button, #op7-conds [role="button"]')
    const a = chips[0].textContent
    const b = chips[1].textContent
    fireEvent.click(chips[0])
    fireEvent.click(chips[1])
    await tap('OP7-next')
    expect(at()).toBe('OP8')
    expect(screen.getByText(new RegExp(a as string))).toBeTruthy()
    await tap('OP8-next')
    expect(at()).toBe('OP8')
    expect(screen.getByText(new RegExp(b as string))).toBeTruthy()
    await tap('OP8-back')
    expect(screen.getByText(new RegExp(a as string))).toBeTruthy()
    await tap('OP8-next')
    await tap('OP8-next')
    expect(at()).toBe('MN1')
  })
  it('UT-OP8-03·UT-OP8-05: 몰라요 · 건너뛸게요 → 그 병 해 비움·다음으로 / 올해보다 뒤로 가도 "0년 됐어요"', async () => {
    await toOP7()
    const chips = document.querySelectorAll('#op7-conds button, #op7-conds [role="button"]')
    fireEvent.click(chips[0])
    await tap('OP7-next')
    fireEvent.click(screen.getByText('+5'))
    expect(screen.getByText('0년 됐어요')).toBeTruthy()
    fireEvent.click(screen.getByText('몰라요 · 건너뛸게요'))
    await waitFor(() => expect(at()).toBe('MN1'))
  })
})

describe('동의(OP5a)', () => {
  async function toOP5a() {
    await toOP7()
    await tap('OP7-unknown')
    await tap('MN1-later')
    await waitFor(() => expect(at()).toBe('OP5a'))
  }
  it('UT-OP5a-06: 동의 다시 누름 → 풀림', async () => {
    await toOP5a()
    await tap('OP5a-agree')
    await tap('OP5a-agree')
    expect(screen.getByTestId('OP5a-agree').getAttribute('aria-pressed')).toBe('false')
  })
  it('UT-OP5a-10: 가입 없이 혼자 쓸게요 → 동의 없이 저장 → O10', async () => {
    await toOP5a()
    fireEvent.click(screen.getByText('가입 없이 혼자 쓸게요'))
    await waitFor(() => expect(at()).toBe('O10'))
  })
  it('UT-OP5a-20: 안심 글 한 줄 → 표시', async () => {
    await toOP5a()
    expect(screen.getByText('Google 계정으로 한 번만 확인해요')).toBeTruthy()
  })
})
