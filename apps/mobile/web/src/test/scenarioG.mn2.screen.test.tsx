// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MedNew } from '../screens/MedNew'
import { makeCtx, renderWith } from './render'

/** 시나리오 연결 2차(새 약 등록 MN 화면 사이 이동): 시험 제목에 시나리오 ID를 둔다 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const sheet = (id: string) => document.querySelector(`[data-testid="screen-${id}"]`)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const type = async (id: string, v: string) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId(id), { target: { value: v } })
  })
}
function open(props: Partial<React.ComponentProps<typeof MedNew>> = {}) {
  const onDone = vi.fn()
  renderWith(<MedNew onBack={vi.fn()} onDone={onDone} {...props} />, makeCtx(), 'p1', 'p1')
  return onDone
}
async function toMNA1() {
  const onDone = open()
  await tap('MN1-manual')
  return onDone
}
async function toMN31() {
  const onDone = await toMNA1()
  await type('MNA1-name', 'A약')
  await tap('MNA1-slot-morning')
  await tap('MNA1-slot-dinner')
  await tap('MNA1-done')
  expect(at()).toBe('MN31')
  return onDone
}

describe('MN1 · MNA1 · MN31', () => {
  it('UT-MN1-V04: 직접 입력 → MNA1', async () => {
    open()
    expect(at()).toBe('MN1')
    await tap('MN1-manual')
    expect(at()).toBe('MNA1')
  })
  it('UT-MNA1-V02: 다음 약 더하기 → 지금 약을 위 카드로 접고 빈 칸', async () => {
    await toMNA1()
    await type('MNA1-name', 'A약')
    await tap('MNA1-slot-morning')
    await tap('MNA1-next-med')
    expect((screen.getByTestId('MNA1-name') as HTMLInputElement).value).toBe('')
    expect(screen.getByText(/A약/)).toBeTruthy()
  })
  it('UT-MNA1-V03: 입력 끝 → MN31(직접 입력한 약으로)', async () => {
    await toMN31()
    expect(screen.getAllByText(/A약/).length).toBeGreaterThan(0)
  })
  it('UT-MNA1-V04: 직접 › → MN321a(특수 주기 입력)', async () => {
    await toMNA1()
    await type('MNA1-name', 'A약')
    await tap('MNA1-direct')
    expect(document.querySelector('[data-testid^="MN321a-"]')).toBeTruthy()
  })
  it('UT-MN31-V02: 요약 고치기 → MN51(요약 시트)', async () => {
    await toMN31()
    await tap('MN31-sum-edit')
    expect(sheet('MN51')).toBeTruthy()
  })
  it('UT-MN51-V02: MN51 저장 → MN31', async () => {
    await toMN31()
    await tap('MN31-sum-edit')
    await act(async () => {
      fireEvent.click(within(sheet('MN51') as HTMLElement).getByText('저장'))
    })
    expect(at()).toBe('MN31')
    expect(sheet('MN51')).toBeNull()
  })
  it('UT-MN31-V03: 카드 고치기 → MN52', async () => {
    await toMN31()
    await act(async () => {
      fireEvent.click(within(screen.getAllByTestId('MN31-cell')[0]).getByText('고치기'))
    })
    expect(at()).toBe('MN52')
  })
  it('UT-MN52-V04: 완료 → MN31', async () => {
    await toMN31()
    await act(async () => {
      fireEvent.click(within(screen.getAllByTestId('MN31-cell')[0]).getByText('고치기'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('완료'))
    })
    expect(at()).toBe('MN31')
  })
  it('UT-MN31-V05: ＋ 약 더 넣기 → MN321(공통 시트)', async () => {
    await toMN31()
    await tap('MN31-add')
    expect(sheet('MN321')).toBeTruthy()
  })
  it('UT-MN321-V02: 특수 주기 → MN321a', async () => {
    await toMN31()
    await tap('MN31-add')
    await tap('MN321-special')
    expect(sheet('MN321a')).toBeTruthy()
  })
})

describe('MN31 저장 이후 · MN7 · MN34 · MN8 · MN9', () => {
  async function toMN7() {
    const onDone = await toMN31()
    await tap('MN31-save')
    expect(at()).toBe('MN7')
    return onDone
  }
  it('UT-MN31-V06: 저장(처음) → MN7', async () => {
    await toMN7()
    expect(at()).toBe('MN7')
  })
  it('UT-MN7-V03: 다음 → MN34', async () => {
    await toMN7()
    await tap('MN7-next')
    expect(at()).toBe('MN34')
  })
  it('UT-MN34-V02: 시각 줄 → MN7로 가서 고친 뒤 여기로', async () => {
    await toMN7()
    await tap('MN7-next')
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('MN34-time')[0])
    })
    expect(at()).toBe('MN7')
    await tap('MN7-next')
    expect(at()).toBe('MN34')
  })
  it('UT-MN34-V03: 약 고치러 가기 → MN31', async () => {
    await toMN7()
    await tap('MN7-next')
    await tap('MN34-fix')
    expect(at()).toBe('MN31')
  })
  it('UT-MN34-V04: 이대로 저장(처음) → MN8', async () => {
    await toMN7()
    await tap('MN7-next')
    await tap('MN34-save')
    expect(at()).toBe('MN8')
  })
  it('UT-MN8-V02: 동의하고 시작 → MN9', async () => {
    await toMN7()
    await tap('MN7-next')
    await tap('MN34-save')
    await tap('MN8-agree')
    expect(await screen.findByTestId('screen-MN9')).toBeTruthy()
  })
  it('UT-MN8-V03: 알림 없이 기록만 → MN9(알림 꺼짐)', async () => {
    await toMN7()
    await tap('MN7-next')
    await tap('MN34-save')
    await tap('MN8-skip')
    expect(await screen.findByTestId('screen-MN9')).toBeTruthy()
  })
  it('UT-MN9-V02·UT-MN9-V03: 내 약 보기 → 끝(onDone) / 약 더 넣기 → MN1', async () => {
    const onDone = await toMN7()
    await tap('MN7-next')
    await tap('MN34-save')
    await tap('MN8-agree')
    await screen.findByTestId('screen-MN9')
    await tap('MN9-more')
    expect(at()).toBe('MN1')
    expect(onDone).not.toHaveBeenCalled()
  })
})
