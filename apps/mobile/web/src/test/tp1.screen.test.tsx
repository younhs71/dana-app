// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ampmLabel, readTyped, shiftTime, wheelOf } from '../app/timePick'
import { TimeSheet } from '../ui/TimeSheet'
import { makeCtx, renderWith } from './render'

/** TP1~TP1c 시각 고르기 시트(화면명세 v4.10 2.3a · 와이어프레임 B4 v4.7) — 시나리오 UT-TP1-01~ */
describe('TP1 시각 계산(2.3a)', () => {
  it('UT-TP1-01 앱 표기: 오전/오후 h:mm, 정오는 오후 12:00 · 자정은 오전 12:00', () => {
    expect(ampmLabel('07:30')).toBe('오전 7:30')
    expect(ampmLabel('12:00')).toBe('오후 12:00')
    expect(ampmLabel('00:00')).toBe('오전 12:00')
    expect(ampmLabel('22:05')).toBe('오후 10:05')
  })
  it('UT-TP1-02 숫자 4자리 = 24시간', () => {
    expect(readTyped('0830', false)).toBe('08:30')
    expect(readTyped('1230', false)).toBe('12:30')
    expect(readTyped('2030', false)).toBe('20:30')
    expect(readTyped('0000', true)).toBe('00:00')
  })
  it('UT-TP1-03 숫자 3자리(830) 오전/오후는 휠에 골라진 쪽(결정 12/17)', () => {
    expect(readTyped('830', false)).toBe('08:30')
    expect(readTyped('830', true)).toBe('20:30')
  })
  it('UT-TP1-04 5분 단위가 아닌 분(0833)도 그 분 그대로(결정 12/17) · 휠은 가까운 칸', () => {
    expect(readTyped('0833', false)).toBe('08:33')
    expect(wheelOf('08:33')).toEqual({ pm: false, h12: 8, m5: 35 })
    expect(wheelOf('08:58').m5).toBe(55)
  })
  it('UT-TP1-05 시 0~23 · 분 00~59 밖이면 다시 적기, 덜 적었으면 기다림', () => {
    expect(readTyped('2575', false)).toBe('bad')
    expect(readTyped('2400', false)).toBe('bad')
    expect(readTyped('960', false)).toBe('bad')
    expect(readTyped('08', false)).toBeNull()
  })
  it('UT-TP1-06 ±분은 하루를 돈다', () => {
    expect(shiftTime('23:50', 30)).toBe('00:20')
    expect(shiftTime('00:10', -30)).toBe('23:40')
  })
})

afterEach(cleanup)

const PRESETS = ['07:00', '07:30', '08:00', '12:30', '18:30', '22:00']

describe('TP1 시트', () => {
  it('UT-TP1-07 제목 · 부제는 부른 화면이 정하고, 칩 6칸 · 휠 · 숫자 칸 · ±분 · 닫기 · 정하기가 있다', () => {
    const onPick = vi.fn()
    render(
      <TimeSheet
        title="아침은 몇 시에 먹나요?"
        sub="적은 시각에 그대로 알림이 울려요"
        value="07:30"
        presets={PRESETS}
        onPick={onPick}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByTestId('screen-TP1')).toBeTruthy()
    expect(screen.getByRole('heading').textContent).toBe('아침은 몇 시에 먹나요?')
    expect(screen.getAllByTestId(/^TP1-chip-/)).toHaveLength(6)
    expect(screen.getByTestId('TP1-chip-0730').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('TP1-시-7').className).toContain('on')
    expect(screen.getByTestId('TP1-분-30').className).toContain('on')
    expect(screen.queryByText('다른 약이 쓰는 시각')).toBeNull()
    // 원형 시계 · 브라우저 시각 입력은 쓰지 않는다
    expect(document.querySelector('input[type="time"]')).toBeNull()
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenCalledWith('07:30')
  })
  it('UT-TP1-08 칩 → 그 시각 · ±분 → 옮김 · 휠 행을 누르면 그 값', () => {
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="07:30" presets={PRESETS} onPick={onPick} onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('TP1-chip-1230'))
    expect(screen.getByTestId('TP1-시-12').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1-step--10'))
    fireEvent.click(screen.getByTestId('TP1-step-30'))
    fireEvent.click(screen.getByTestId('TP1-분-45'))
    fireEvent.click(screen.getByTestId('TP1-오전 오후-am'))
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('00:45')
  })
  it('UT-TP1-09 TP1a 숫자로 적기: 1230 → 노란 결과 태그 · 휠이 따라감, 칩을 누르면 숫자 칸이 지워짐', () => {
    const onPick = vi.fn()
    render(
      <TimeSheet title="점심은 몇 시에 먹나요?" value="12:00" presets={PRESETS} onPick={onPick} onClose={vi.fn()} />,
    )
    fireEvent.change(screen.getByTestId('TP1-num'), { target: { value: '0833' } })
    expect(screen.getByTestId('TP1-num-result').textContent).toBe('→ 오전 8:33')
    expect(screen.getByTestId('TP1-분-35').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('08:33')
    fireEvent.change(screen.getByTestId('TP1-num'), { target: { value: '2575' } })
    expect(screen.getByTestId('TP1-num-bad').textContent).toBe('시각을 다시 적어 주세요')
    expect((screen.getByTestId('TP1-ok') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('TP1-chip-1830'))
    expect((screen.getByTestId('TP1-num') as HTMLInputElement).value).toBe('')
    expect((screen.getByTestId('TP1-ok') as HTMLButtonElement).disabled).toBe(false)
  })
  it('UT-TP1-10 TP1a 3자리는 휠의 오전/오후를 따름', () => {
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="18:30" presets={PRESETS} onPick={onPick} onClose={vi.fn()} />)
    fireEvent.change(screen.getByTestId('TP1-num'), { target: { value: '830' } })
    expect(screen.getByTestId('TP1-num-result').textContent).toBe('→ 오후 8:30')
  })
  it('UT-TP1-11 TP1b 다른 약 시각 칩: 최대 3칩 · 누르면 그 시각, 없으면 줄 숨김', () => {
    const onPick = vi.fn()
    render(
      <TimeSheet
        title="알림 시각 더하기"
        value="12:30"
        presets={PRESETS}
        others={[
          { time: '08:00', name: '하얀 약' },
          { time: '13:00', name: '노란 약' },
        ]}
        onPick={onPick}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByTestId('screen-TP1b')).toBeTruthy()
    expect(screen.getByText('오후 1:00 · 노란 약')).toBeTruthy()
    fireEvent.click(screen.getByTestId('TP1b-chip-other-1300'))
    fireEvent.click(screen.getByTestId('TP1b-ok'))
    expect(onPick).toHaveBeenCalledWith('13:00')
  })
  it('UT-TP1-12 TP1c 지난 시각만: 지금보다 뒤 칩 · 시 · +30분 회색, 숫자로 적어도 안 넘어감', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    render(
      <TimeSheet
        title="언제 먹었어요?"
        sub="지금(오전 8:41)보다 뒤 시각은 못 골라요"
        value="08:30"
        max="08:41"
        presets={['07:30', '08:00', '08:30', '09:00']}
        onPick={onPick}
        onClose={onClose}
      />,
    )
    expect(screen.getByTestId('screen-TP1c')).toBeTruthy()
    expect((screen.getByTestId('TP1c-chip-0900') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('TP1c-chip-0900').className).toContain('dis')
    expect(screen.getByTestId('TP1c-시-9').className).toContain('off')
    expect(screen.getByTestId('TP1c-시-8').className).not.toContain('off')
    expect((screen.getByTestId('TP1c-step-30') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('TP1c-step-10') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByTestId('TP1c-시-9'))
    fireEvent.change(screen.getByTestId('TP1c-num'), { target: { value: '0900' } })
    expect(screen.getByTestId('TP1c-num-bad').textContent).toBe('지금보다 뒤 시각은 못 골라요')
    expect((screen.getByTestId('TP1c-ok') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByTestId('TP1c-num'), { target: { value: '0812' } })
    fireEvent.click(screen.getByTestId('TP1c-ok'))
    expect(onPick).toHaveBeenCalledWith('08:12')
    fireEvent.click(screen.getByTestId('TP1c-close'))
    expect(onClose).toHaveBeenCalled()
  })
  it('UT-TP1-13 휠을 굴려 멈추면 가운데 행 값', async () => {
    vi.useFakeTimers()
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="07:30" presets={PRESETS} onPick={onPick} onClose={vi.fn()} />)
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

/** 부르는 화면(명세 v4.10 0-5: MN7 · MN321a · C10 · M8c · M7 · S1 · X8 · X5 · F3b · R3) */
describe('TP1을 부르는 화면', () => {
  const tapId = async (id: string) => {
    await act(async () => {
      fireEvent.click(screen.getByTestId(id))
    })
  }
  it('UT-TP1-14 원형 시계 · 브라우저 시각 입력(input type=time)은 앱 화면 코드에 0개', () => {
    const src = import.meta.glob('../screens/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
      string,
      string
    >
    const found = Object.entries(src)
      .filter(([, s]) => /type="time"/.test(s))
      .map(([f]) => f)
    expect(found).toEqual([])
  })
  it('UT-TP1-15 MN7 칸 → TP1(제목 "아침은 몇 시에 먹나요?") → 숫자 0833 → 칸이 오전 8:33', async () => {
    const { MedNew } = await import('../screens/MedNew')
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tapId('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tapId('MNA1-slot-morning')
    await tapId('MNA1-done')
    await tapId('MN31-save')
    await tapId('MN7-slot-morning')
    expect(screen.getByRole('dialog', { name: '아침은 몇 시에 먹나요?' })).toBeTruthy()
    fireEvent.change(screen.getByTestId('TP1-num'), { target: { value: '0833' } })
    await tapId('TP1-ok')
    expect(screen.getByTestId('MN7-slot-morning').textContent).toContain('오전 8:33')
  })
  it('UT-TP1-16 MN321a ＋ 시각 → TP1b(앞 약 시각 칩) → 칩이 하나 늘어남', async () => {
    const { MedNew } = await import('../screens/MedNew')
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tapId('MN1-manual')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    await tapId('MNA1-slot-morning')
    await tapId('MNA1-next-med')
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'B약' } })
    await tapId('MNA1-direct')
    await tapId('MN321a-add-time')
    expect(screen.getByTestId('screen-TP1b')).toBeTruthy()
    expect(screen.getByText(/· A약$/)).toBeTruthy()
    fireEvent.change(screen.getByTestId('TP1b-num'), { target: { value: '2115' } })
    await tapId('TP1b-ok')
    expect(screen.getByText('오후 9:15')).toBeTruthy()
  })
  it('UT-TP1-17 C10 직접 › → TP1c(지금보다 뒤 못 고름) → 줄이 바뀜', async () => {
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
    await tapId('TP1c-chip-0800')
    await tapId('TP1c-ok')
    expect(screen.getByTestId('C10-line').textContent).toContain('8:00 먹었어요로')
  })
})
