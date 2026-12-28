// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { movePending, offlineMoves, TRANSFER_ERRORS, TransferError, type Transfers } from '../data/transfers'
import { ChatList } from '../screens/ChatList'
import { FamilyList } from '../screens/Settings'
import { FamilyMove, MoveIn, MoveOut } from '../screens/Transfer'
import { TestScope } from '../ui/kit'
import { makeCtx, OFF } from './render'

/**
 * 초대 분리 · 새 폰 옮기기(정의 v4.2 · 명세 v4.21 · B4 v4.17, 묶음 INV): O03a 오류 · 잠금 · 도착, X7t 경고 한 줄,
 * X3 '새 폰 연결해 주기'(M2). 예시 사람: 하늘이(환자), 엄마(보호자).
 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const TICKET = { transfer_id: 't', qr: 'dana-transfer:x', code: '508317', expires_at: '2026-12-20T00:10:00Z' }
const base: Transfers = {
  moves: offlineMoves,
  create: vi.fn(async () => TICKET),
  forFamily: vi.fn(async () => TICKET),
  claim: vi.fn(async () => ({ person_id: 'p1', role: 'guardian_phone' })),
}

function draw(ui: React.ReactNode, transfers: Partial<Transfers>, ctx = makeCtx(), me: string | null = null) {
  const people = memoryPeople(ctx.store, ctx.me)
  render(
    <AppProvider
      store={ctx.store}
      people={people}
      invites={offlineInvites}
      transfers={{ ...base, ...transfers }}
      me={me}
      person={me}
    >
      {ui}
    </AppProvider>,
  )
  return ctx
}

const code = (v: string) => fireEvent.change(screen.getByTestId('O03a-code'), { target: { value: v } })

describe('O03a 새 폰으로 옮겨오기(명세 v4.21)', () => {
  it('UT-O03a-V07: 안내 글이 이전 폰과 (아이 폰은) 보호자 폰을 모두 말하고, 번호를 넣으면 옮겨짐', async () => {
    const claim = vi.fn(async () => ({ person_id: 'p1', role: 'guardian_phone' }))
    const onDone = vi.fn()
    draw(
      <TestScope id="O03a">
        <MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={onDone} />
      </TestScope>,
      { claim },
    )
    expect(screen.getByText(/아이 폰은 보호자 폰 › 연결 관리에서 받아요/)).toBeTruthy()
    expect(screen.getByText('옮기기를 마칠 때까지 이전 폰은 그대로예요')).toBeTruthy()
    code('508317')
    fireEvent.click(screen.getByTestId('O03a-next'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(claim).toHaveBeenCalledWith({ code: '508317' })
  })

  it('UT-O03a-V08: 오류 문구 — 틀림 · 지남 · 이미 씀은 한 문구, 이미 쓰는 폰, 5번 틀림이면 버튼 꺼짐', async () => {
    expect(TRANSFER_ERRORS.DEV0004).toBe('번호가 맞지 않거나 시간이 지났어요')
    expect(TRANSFER_ERRORS.FAM0002).toBe(
      '이 폰은 이미 쓰고 있어요. 더보기 › 프로필 › 앱/프로필 초기화를 한 뒤 옮겨 주세요',
    )
    const claim = vi
      .fn()
      .mockRejectedValueOnce(new TransferError(TRANSFER_ERRORS.DEV0004, 'DEV0004'))
      .mockRejectedValueOnce(new TransferError(TRANSFER_ERRORS.DEV0005, 'DEV0005'))
    draw(
      <TestScope id="O03a">
        <MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={vi.fn()} />
      </TestScope>,
      { claim },
    )
    code('111111')
    fireEvent.click(screen.getByTestId('O03a-next'))
    expect(await screen.findByText('번호가 맞지 않거나 시간이 지났어요')).toBeTruthy()
    fireEvent.click(screen.getByTestId('O03a-next'))
    expect(await screen.findByText('너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요')).toBeTruthy()
    // 잠금 중에는 맞는 번호를 넣어도 [옮겨오기]가 꺼져 있다(서버도 거절)
    code('508317')
    expect(screen.getByTestId('O03a-next').matches(OFF)).toBe(true)
  })

  it('UT-O03a-V04 · UT-O03a-V09 · IT-V4-056E: 옮긴 뒤 허락 3종을 다시 묻고, 기록 받기 실패면 도착 화면에 "받아 오는 중" 줄', async () => {
    const ctx = makeCtx()
    const asked: string[] = []
    ctx.store.requestPermission = async (k) => {
      asked.push(k)
    }
    // D-1226-47: 켜진 허락은 건너뛰고 꺼진 것만 묻는다
    ctx.store.alarmStatus = async () => ({ notifications: false, exactAlarm: false, fullScreen: false })
    ctx.store.sync = async () => false
    const onDone = vi.fn()
    draw(
      <TestScope id="O03a">
        <MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={onDone} />
      </TestScope>,
      {},
      ctx,
    )
    code('508317')
    fireEvent.click(screen.getByTestId('O03a-next'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(asked).toEqual(['notifications', 'exactAlarm', 'fullScreen'])
    expect(movePending()).toBe(true)
  })
})

describe('도착 화면(C7 · G5) 받아 오는 중 줄', () => {
  it('IT-V4-056E: 표시가 있으면 줄이 보이고, 받기가 되면 사라진다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    localStorage.setItem('dana.movePending', '1')
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '하늘이', birth_year: 1990, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    ctx.store.sync = async () => true
    draw(<ChatList tab={vi.fn()} open={vi.fn()} family={vi.fn()} />, {}, ctx, me)
    await settle()
    expect(screen.getByTestId('C7-moving').textContent).toMatch(/기록을 받아 오는 중이에요/)
    await act(async () => {
      vi.advanceTimersByTime(16000)
    })
    await waitFor(() => expect(screen.queryByTestId('C7-moving')).toBeNull())
    expect(movePending()).toBe(false)
    vi.useRealTimers()
  })
})

describe('X7t · X3 새 폰 연결해 주기', () => {
  it('UT-X7t-V05: 번호 아래 "이 번호는 나만 써요…" 한 줄(일반 글), 새 폰 입구 문구는 "기존 사용자이신가요?"', async () => {
    draw(<MoveOut onBack={vi.fn()} />, {})
    await settle()
    expect(screen.getByTestId('X7t-keep').textContent).toBe('이 번호는 나만 써요. 다른 사람에게 알려 주지 마세요.')
    expect(screen.getByTestId('X7t-keep').className).not.toContain('notice-box')
    expect(screen.getByText('기존 사용자이신가요?')).toBeTruthy()
  })

  it('IT-V4-059N(앱): 환자 폰 X3에 "새 폰 연결해 주기" — 이어진 보호자를 골라 10분 번호 화면으로', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '하늘이', birth_year: 1990, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const mom = newId()
    await ctx.store.write('care_link', {
      id: newId(),
      person_id: me,
      guardian_id: mom,
      permission: 'manage',
      guardian_name: '엄마',
    })
    const move = vi.fn()
    draw(<FamilyList onBack={vi.fn()} invite={vi.fn()} move={move} />, {}, ctx, me)
    await settle()
    expect(screen.getByText('폰을 바꾸는 가족에게 10분짜리 번호를 만들어 줘요')).toBeTruthy()
    fireEvent.click(screen.getByTestId('X7L-move-make'))
    expect(move).toHaveBeenCalledWith(mom, expect.stringContaining('엄마'))
  })

  it('IT-V4-059N(앱): 가족 폰 번호 화면 — 그 사람 번호(10분)를 만들어 보여 줌, 폰 없는 가족이면 안내', async () => {
    const forFamily = vi.fn(async () => TICKET)
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, { forFamily })
    await settle()
    expect(forFamily).toHaveBeenCalledWith('p1')
    expect(screen.getByText('508 317')).toBeTruthy()
    expect(screen.getByText('10분 동안 한 번 쓸 수 있어요')).toBeTruthy()
    expect(screen.getByText(/기존 사용자이신가요\?/)).toBeTruthy()
  })

  it('폰 없는 가족(가상 환자)이면 번호 대신 안내(DEV0006)', async () => {
    const forFamily = vi.fn(async () => Promise.reject(new TransferError(TRANSFER_ERRORS.DEV0006, 'DEV0006')))
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, { forFamily })
    expect(await screen.findByText(TRANSFER_ERRORS.DEV0006)).toBeTruthy()
  })
})
