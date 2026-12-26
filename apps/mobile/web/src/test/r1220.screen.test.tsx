// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hourPm } from '../app/timePick'
import { TimeSheet } from '../ui/TimeSheet'
import { MedNew } from '../screens/MedNew'
import { clearChanges, enterScreen, logChange, readChanges, withChangeLog } from '../data/changeLog'
import { saveLifeTimes } from '../data/lifeTimes'
import { memoryStore } from '../data/store'
import { makeCtx, renderWith } from './render'

/**
 * 12/20 하늘이 폰 오류 신고 묶음(R-1220-01 · 02 · 04 · 생활 시간 기본값 돌아감)
 */
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

beforeEach(() => clearChanges())
afterEach(cleanup)

describe('R-1220-04 시각 휠: 굴려서 11시 ↔ 12시를 넘으면 오전/오후도 같이', () => {
  it('UT-TP1-09 경계를 넘을 때만 바뀐다(짧은 쪽으로 돈 것으로 봄)', () => {
    expect(hourPm(false, 11, 12)).toBe(true) // 오전 11 → 12 = 낮 12시
    expect(hourPm(true, 12, 11)).toBe(false) // 낮 12 → 11 = 오전 11
    expect(hourPm(true, 11, 12)).toBe(false) // 밤 11 → 12 = 자정
    expect(hourPm(false, 10, 1)).toBe(true) // 오전 10 → 1(12를 지남) = 오후 1
    expect(hourPm(false, 8, 9)).toBe(false)
    expect(hourPm(false, 1, 11)).toBe(true) // 오전 1 → 11(뒤로 12를 지남) = 전날 밤 11
    expect(hourPm(true, 7, 7)).toBe(true)
  })
  it('UT-TP1-10 오전 11시에서 휠을 굴려 12시에 멈추면 오후 12:00(자정 아님) · 행을 누르면 누른 그대로', async () => {
    vi.useFakeTimers()
    const onPick = vi.fn()
    render(<TimeSheet title="t" value="11:00" onPick={onPick} onClose={vi.fn()} />)
    const col = screen.getByRole('group', { name: '시' })
    fireEvent.pointerDown(col)
    col.scrollTop = (12 + 12 - 1 - 2) * 32 // 가운데 복사본의 12시
    fireEvent.scroll(col)
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    vi.useRealTimers()
    expect(screen.getByTestId('TP1-오전 오후-pm').className).toContain('on')
    fireEvent.click(screen.getByTestId('TP1-ok'))
    expect(onPick).toHaveBeenLastCalledWith('12:00')
    // 진단 기록: 연 값 · 휠 차례 · 정한 값
    const last = readChanges().at(-1)!
    expect(last.what).toBe('time.pick')
    expect(last.from).toBe('11:00')
    expect(last.to).toBe('12:00')
    expect(last.via).toContain('hour 12 scroll 12:00')
    expect(last.via).toContain('ok 12:00')
  })
})

describe('진단 기록(R-1220-04 · 희성님 12/20 09:25)', () => {
  it('UT-DIAG-01 약 일정 · 생활 시간이 바뀌면 화면 · 이전 → 새 값을 남기고, 글(이름 · 메모)은 남기지 않는다', async () => {
    const store = withChangeLog(
      memoryStore(() => 'p1'),
      '702',
    )
    const leave = enterScreen('M7')
    await store.write('dose_schedule', { id: 'sch-0001-aaaa', person_id: 'p1', slot: 'lunch', fixed_time: null })
    await store.write('dose_schedule', { id: 'sch-0001-aaaa', slot: null, fixed_time: '00:00' })
    await store.write('medication', { id: 'med-1', person_id: 'p1', name: 'A약', memo: '메모' })
    leave()
    const list = readChanges()
    expect(list.map((e) => e.what)).toEqual(['dose_schedule.new', 'dose_schedule.slot', 'dose_schedule.fixed_time'])
    expect(list[2]).toMatchObject({ screen: 'M7', row: 'sch-0001', from: null, to: '00:00', web: '702' })
    expect(JSON.stringify(list)).not.toContain('A약')
    // 한글 글자는 '?'로 바뀌어 들어가지 않는다
    logChange({ screen: 'X', what: 'w', from: '홍길동', to: '1' })
    expect(readChanges().at(-1)!.from).toBe('?')
  })
})

describe('생활 시간이 기본값으로 돌아감(12/20 하늘이 폰)', () => {
  it('UT-LIFE-01 같은 칸 줄이 있으면 새 줄을 만들지 않고 그 줄(옛 판이 폰에만 만든 줄 포함)을 모두 고친다', async () => {
    const store = memoryStore(() => 'p1')
    await store.write('life_time', { id: 'server-lunch', person_id: 'p1', slot: 'lunch', at_time: '12:30' })
    await store.write('life_time', { id: 'ghost-lunch', person_id: 'p1', slot: 'lunch', at_time: '12:00' })
    await saveLifeTimes(store, 'p1', { lunch: { at: '11:30', weekend: null } }, true)
    const rows = await store.select('life_time', { person_id: 'p1' })
    const lunch = rows.filter((r) => r.slot === 'lunch')
    expect(lunch.map((r) => r.at_time)).toEqual(['11:30', '11:30'])
    // fill: 없는 칸은 기본 시각으로 하나씩
    expect(rows.filter((r) => r.slot === 'morning').length).toBe(1)
    expect(rows.length).toBe(6)
  })
})

describe('R-1220-01 · 02 새 약 직접 입력(MNA1)', () => {
  it("UT-MNA1-05 며칠분 칸: 숫자만 고치고 '일'은 칸 안 단위 글자(지워도 다시 생기지 않음)", async () => {
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tap('MN1-manual')
    const days = screen.getByTestId('MNA1-days') as HTMLInputElement
    expect(days.value).toBe('3')
    expect(days.closest('label')!.textContent).toContain('일')
    fireEvent.change(days, { target: { value: '' } })
    expect((screen.getByTestId('MNA1-days') as HTMLInputElement).value).toBe('')
    fireEvent.change(screen.getByTestId('MNA1-days'), { target: { value: '14' } })
    expect((screen.getByTestId('MNA1-days') as HTMLInputElement).value).toBe('14')
  })
  it('UT-MNA1-06 · IT-R-012E 꺼진 다음 약 더하기 · 입력 끝: 이유 한 줄 + 누르면 그 칸에 포커스', async () => {
    renderWith(<MedNew onBack={vi.fn()} onDone={vi.fn()} />, makeCtx(), 'p1', 'p1')
    await tap('MN1-manual')
    expect(screen.getByText('약 이름을 적어 주세요')).toBeTruthy()
    const done = screen.getByTestId('MNA1-done')
    expect(done.getAttribute('aria-disabled')).toBe('true')
    await tap('MNA1-done')
    expect(document.activeElement).toBe(screen.getByTestId('MNA1-name'))
    fireEvent.change(screen.getByTestId('MNA1-name'), { target: { value: 'A약' } })
    expect(screen.getByText('언제 먹는지 골라 주세요')).toBeTruthy()
    await tap('MNA1-next-med')
    expect(document.activeElement).toBe(screen.getByTestId('MNA1-slot-before_breakfast'))
    await tap('MNA1-slot-morning')
    expect(screen.queryByText('언제 먹는지 골라 주세요')).toBeNull()
    expect(screen.getByTestId('MNA1-done').getAttribute('aria-disabled')).toBeNull()
  })
})
