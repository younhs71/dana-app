// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ampmLabel, shiftTime, start5, wheelOf } from '../app/timePick'
import { TimeSheet } from '../ui/TimeSheet'
import { makeCtx, renderWith } from './render'

/**
 * TP1 · TP1c 시각 고르기 시트(화면명세 v4.11 2.3a · 와이어프레임 B4 v4.8, 희성님 12/18 단순화):
 * 휠(오전/오후 · 시 · 5분) + ±10/30분 + 닫기/정하기만. 숫자로 적기 · 자주 쓰는 시각 칩 · 다른 약 시각 칩 없음
 */
describe('TP1 시각 계산(2.3a)', () => {
  it('UT-TP1-01 앱 표기: 오전/오후 h:mm, 정오는 오후 12:00 · 자정은 오전 12:00', () => {
    expect(ampmLabel('07:30')).toBe('오전 7:30')
    expect(ampmLabel('12:00')).toBe('오후 12:00')
    expect(ampmLabel('00:00')).toBe('오전 12:00')
    expect(ampmLabel('22:05')).toBe('오후 10:05')
  })
  it('UT-TP1-02 저장된 5분 단위 아닌 시각(8:33)은 가까운 5분 칸에서 시작 · TP1c는 지금을 넘지 않게 내림', () => {
    expect(wheelOf('08:33')).toEqual({ pm: false, h12: 8, m5: 35 })
    expect(start5('08:33')).toBe('08:35')
    expect(start5('08:41', '08:41')).toBe('08:40')
    expect(start5('23:58')).toBe('00:00')
    expect(start5(null)).toBe('08:00')
  })
  it('UT-TP1-03 ±분은 하루를 돈다', () => {
    expect(shiftTime('23:50', 30)).toBe('00:20')
    expect(shiftTime('00:10', -30)).toBe('23:40')
  })
})

afterEach(cleanup)

describe('TP1 시트', () => {
  it('UT-TP1-04 제목 · 부제는 부른 화면이 정하고, 휠 · ±분 · 닫기 · 정하기만 있다', () => {
    const onPick = vi.fn()
    render(
      <TimeSheet
        title="아침은 몇 시에 먹나요?"
        sub="적은 시각에 그대로 알림이 울려요"
        value="07:30"
        onPick={onPick}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByTestId('screen-TP1')).toBeTruthy()
    expect(screen.getByRole('heading').textContent).toBe('아침은 몇 시에 먹나요?')
    expect(screen.getByTestId('TP1-시-7').className).toContain('on')
    expect(screen.getByTestId('TP1-분-30').className).toContain('on')
    // 숫자로 적기 · 자주 쓰는 시각 칩 · 원형 시계(input)는 없다
    expect(document.querySelector('input')).toBeNull()
    expect(document.querySelector('.chip')).toBeNull()
    expect(screen.queryByText('자주 쓰는 시각')).toBeNull()
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenCalledWith('07:30')
  })
  it('UT-TP1-05 ±분 → 옮김 · 휠 행을 누르면 그 값', () => {
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="07:30" onPick={onPick} onClose={vi.fn()} />)
    for (const t of ['−1시간', '−30분', '+30분', '+1시간']) expect(screen.getByRole('button', { name: t })).toBeTruthy()
    fireEvent.click(screen.getByTestId('TP1-step--30'))
    fireEvent.click(screen.getByTestId('TP1-step-60'))
    fireEvent.click(screen.getByTestId('TP1-step-30'))
    expect(screen.getByTestId('TP1-분-30').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1-분-45'))
    fireEvent.click(screen.getByTestId('TP1-오전 오후-pm'))
    fireEvent.click(screen.getByTestId('TP1-시-12'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('12:45')
  })
  it('UT-TP1-06 5분 단위 아닌 값으로 열어도 정한 값은 5분 단위', () => {
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="08:33" onPick={onPick} onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('TP1-step-30'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenCalledWith('09:05')
  })
  it('UT-TP1-13 옮기기가 자정을 넘기면 시 · 분만 돌아감', () => {
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="23:30" onPick={onPick} onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('TP1-step-60'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('00:30')
    fireEvent.click(screen.getByTestId('TP1-step--60'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('23:30')
  })
  it('UT-TP1-07 TP1c 지난 시각만: 지금보다 뒤 시 · 오후 · +30분/+1시간 회색, 눌러도 안 바뀜', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    render(
      <TimeSheet
        title="언제 먹었어요?"
        sub="지금(오전 8:41)보다 뒤 시각은 못 골라요"
        value="08:41"
        max="08:41"
        onPick={onPick}
        onClose={onClose}
      />,
    )
    expect(screen.getByTestId('screen-TP1c')).toBeTruthy()
    expect(screen.getByTestId('TP1c-분-40').className).toContain('on')
    expect(screen.getByTestId('TP1c-시-9').className).toContain('off')
    expect(screen.getByTestId('TP1c-오전 오후-pm').className).toContain('off')
    expect(screen.getByTestId('TP1c-분-45').className).toContain('off')
    expect(screen.getByTestId('TP1c-시-8').className).not.toContain('off')
    expect((screen.getByTestId('TP1c-step-30') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('TP1c-step-60') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('TP1c-시-9'))
    expect(screen.getByTestId('TP1c-시-8').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1c-step--30'))
    fireEvent.click(screen.getByTestId('TP1c-ok'))
    expect(onPick).toHaveBeenCalledWith('08:10')
    fireEvent.click(screen.getByTestId('TP1c-close'))
    expect(onClose).toHaveBeenCalled()
  })
  it('UT-TP1-08 휠을 굴려 멈추면 가운데 행 값', async () => {
    vi.useFakeTimers()
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="07:30" onPick={onPick} onClose={vi.fn()} />)
    const col = screen.getByRole('group', { name: '시' })
    // 행 높이 32(jsdom은 0이라 32로 셈) · 가운데(3번째) 행 = scrollTop/32 + 2
    fireEvent.pointerDown(col)
    col.scrollTop = (12 + 9 - 1 - 2) * 32 // 가운데 복사본의 9시
    fireEvent.scroll(col)
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    vi.useRealTimers()
    expect(screen.getByTestId('TP1-시-9').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenCalledWith('09:30')
  })
})

/** 부르는 화면(명세 v4.11: MN7 · MN321a · C10 · M8c · M7 · S1 · X8 · X5 · F3b · R3) */
describe('TP1을 부르는 화면', () => {
  const tapId = async (id: string) => {
    await act(async () => {
      fireEvent.click(screen.getByTestId(id))
    })
  }
  it('UT-TP1-09 원형 시계 · 브라우저 시각 입력(input type=time)은 앱 화면 코드에 0개', () => {
    const src = import.meta.glob('../screens/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
      string,
      string
    >
    const found = Object.entries(src)
      .filter(([, s]) => /type="time"/.test(s))
      .map(([f]) => f)
    expect(found).toEqual([])
  })
  it('UT-TP1-10 MN7 칸 → TP1(제목 "아침은 몇 시에 먹나요?") → +30분 → 칸이 바뀜', async () => {
    const { MedNew } = await import('../screens/MedNew')
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tapId('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tapId('MNA1-slot-morning')
    await tapId('MNA1-done')
    await tapId('MN31-save')
    await tapId('MN7-slot-morning')
    expect(screen.getByRole('dialog', { name: '아침은 몇 시에 먹나요?' })).toBeTruthy()
    await tapId('TP1-step-30')
    await tapId('TP1-ok')
    expect(screen.getByTestId('MN7-slot-morning').textContent).toContain('오전 8:30')
  })
  it('UT-TP1-11 MN321a ＋ 시각 → TP1 → 칩이 하나 늘어남', async () => {
    const { MedNew } = await import('../screens/MedNew')
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tapId('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'B약' } })
    await tapId('MNA1-direct')
    await tapId('MN321a-add-time')
    expect(screen.getByRole('dialog', { name: '알림 시각 더하기' })).toBeTruthy()
    expect(screen.queryByText('다른 약이 쓰는 시각')).toBeNull()
    await tapId('TP1-step-30')
    await tapId('TP1-ok')
    expect(screen.getByText('오후 9:30')).toBeTruthy()
  })
  it('UT-TP1-12 C10 직접 › → TP1c(지금보다 뒤 못 고름) → 줄이 바뀜', async () => {
    const { TakenTimeSheet } = await import('../screens/Dose')
    const now = new Date(2026, 11, 7, 8, 41)
    const dose = {
      id: 'd',
      scheduleId: 's',
      bundleId: 'b',
      slot: 'morning',
      plannedAt: '2026-12-07T08:30:00',
      quiet: false,
      status: null,
      movedAt: null,
    }
    const onPick = vi.fn()
    renderWith(<TakenTimeSheet dose={dose as never} now={() => now} onPick={onPick} onClose={vi.fn()} />)
    await tapId('C10-direct')
    expect(screen.getByTestId('screen-TP1c')).toBeTruthy()
    expect(screen.getByText('지금(오전 8:41)보다 뒤 시각은 못 골라요')).toBeTruthy()
    expect((screen.getByTestId('TP1c-step-30') as HTMLButtonElement).disabled).toBe(true)
    await tapId('TP1c-step--30')
    await tapId('TP1c-ok')
    expect(screen.getByTestId('C10-line').textContent).toContain('8:10 먹었어요로')
  })
})
