// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Entry } from '../App'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import { askAnswered, isMoving, moveHelp, moveWait, noteAsk, noteMoving, setMoveWait, setMoving } from '../data/moving'
import { memoryPeople, NeedNetwork } from '../data/people'
import { clearRevoked, markRevoked, releasedWhy, watchMove } from '../data/revoked'
import { newId } from '../data/store'
import {
  MOVE_REFUSED,
  offlineMoves,
  offlineTransfers,
  TransferError,
  type MoveAsk,
  type Moves,
  type Transfers,
} from '../data/transfers'
import { MoveQuestion, useMoveAsk } from '../screens/MoveAsk'
import { MoveCheck } from '../screens/MoveCheck'
import { Onboarding } from '../screens/Onboarding'
import { FamilyList } from '../screens/Settings'
import { FamilyMove, MoveIn, MoveOut } from '../screens/Transfer'
import { TestScope } from '../ui/kit'
import { makeCtx, type Ctx } from './render'

/**
 * 새 폰으로 옮기기 두 단계와 이전 폰의 허락(WDR-2, 명세 v4.106 · v4.116, B4 v4.116).
 * 페르소나: 환자 혼자 · 환자+보호자 · 보호자 · 아이. 예시 사람: 하늘이(환자), 엄마(보호자).
 */
const phone = vi.hoisted(() => ({
  twoStep: true,
  at: '2099-01-01T11:00:00Z' as string | null,
  set: true,
  armed: [] as string[],
}))
vi.mock('../data/localPrefs', async (load) => ({
  ...(await load<typeof import('../data/localPrefs')>()),
  appFeatures: async () => (phone.twoStep ? { native: 1, web: 1, bridge: 5, twoStep: true } : null),
}))
vi.mock('../bridge/core', async (load) => ({
  ...(await load<typeof import('../bridge/core')>()),
  DanaCore: {
    moveArm: async ({ step }: { step: string }) => {
      phone.armed.push(step)
      return { at: phone.at, scheduled: step === 'arm' && phone.set }
    },
  },
}))

const TICKET = { transfer_id: 't1', qr: 'dana-transfer:x', code: '508317', expires_at: '2099-01-01T00:10:00Z' }
const settle = (ms = 30) => act(async () => new Promise((r) => setTimeout(r, ms)))

beforeEach(() => {
  Object.assign(phone, { twoStep: true, at: '2099-01-01T11:00:00Z', set: true, armed: [] })
  localStorage.clear()
  noteAsk(undefined)
  askAnswered('')
})
afterEach(() => vi.useRealTimers())

function draw(
  ui: React.ReactNode,
  o: { moves?: Partial<Moves>; transfers?: Partial<Transfers>; ctx?: Ctx; me?: string | null; person?: string | null },
) {
  const ctx = o.ctx ?? makeCtx()
  render(
    <AppProvider
      store={ctx.store}
      people={memoryPeople(ctx.store, ctx.me)}
      invites={offlineInvites}
      transfers={{ ...offlineTransfers, ...o.transfers, moves: { ...offlineMoves, ...o.moves } }}
      me={o.me ?? null}
      person={o.person ?? o.me ?? null}
    >
      {ui}
    </AppProvider>,
  )
  return ctx
}

/** 하늘이의 폰(약 2 · 복약 2 · 몸 상태 1). mom이면 보호자 1명과 이어짐 */
async function patient(mom = false) {
  const ctx = makeCtx()
  ctx.store.nextAlarm = async () => ({ at: phone.at, scheduled: false })
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '하늘이', birth_year: 1990, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const guardian = newId()
  const today = new Date().toISOString().slice(0, 10)
  for (const name of ['A약', 'B약']) await ctx.store.write('medication', { id: newId(), person_id: me, name })
  for (const status of ['taken', 'not_taken', 'postponed'])
    await ctx.store.write('dose_occurrence', { id: newId(), person_id: me, status, local_date: today })
  await ctx.store.write('dose_occurrence', { id: newId(), person_id: me, status: 'taken', local_date: '2020-01-01' })
  await ctx.store.write('symptom_record', { id: newId(), person_id: me, local_date: today })
  if (mom)
    await ctx.store.write('care_link', {
      id: newId(),
      person_id: me,
      guardian_id: guardian,
      permission: 'manage',
      guardian_name: '엄마',
    })
  return { ctx, me, guardian }
}

const SAME = { same: true, from_old: true }

describe('O03v 약 알림 확인', () => {
  it('UT-WDR-O03v-01 · 환자 혼자: 폰에 있는 기간만 세어 보내고, 없는 항목(진료 · 보호자)은 줄을 뺀다', async () => {
    const { ctx, me } = await patient()
    const check = vi.fn(async () => SAME)
    draw(<MoveCheck />, { ctx, me, moves: { check } })
    expect(await screen.findByText('기록을 모두 가져왔어요')).toBeTruthy()
    expect(check).toHaveBeenLastCalledWith(
      expect.objectContaining({ person_id: me, meds: 2, doses: 2, symptoms: 1, visits: 0, family: 0 }),
    )
    const lines = [...screen.getByTestId('O03v-got').querySelectorAll('li')].map((l) => l.textContent)
    expect(lines).toEqual(['약 2개 · 복약 기록 2개', '몸 상태 기록 1개'])
    expect(screen.getByTestId('O03v-same').textContent).toBe('이전 폰의 개수와 같아요.')
    expect(screen.getByTestId('O03v-notify').textContent).toContain('켜져 있어요')
    expect(screen.getByTestId('O03v-exact').textContent).toContain('켜져 있어요')
    expect(screen.getByTestId('O03v-next-alarm').textContent).toMatch(/다음 약 알림1월 1일 /)
  })

  it('환자+보호자: 보호자 연결 줄이 있고, 견줄 이전 폰의 개수가 없으면 서버의 개수라고 말한다', async () => {
    const { ctx, me } = await patient(true)
    draw(<MoveCheck />, { ctx, me, moves: { check: async () => ({ same: true, from_old: false }) } })
    expect(await screen.findByText('보호자 연결 1명')).toBeTruthy()
    expect(screen.getByTestId('O03v-same').textContent).toBe('서버에 저장된 개수와 같아요.')
  })

  it('UT-WDR-O03v-03 · 보호자: 챙기는 환자의 개수를 세고 약 알림 대신 가족 알림의 허락만 본다', async () => {
    const { ctx, me, guardian } = await patient(true)
    await ctx.store.write('person', { id: guardian, display_name: '서연', relation: 'self', phone_kind: 'own' })
    ctx.me.id = guardian
    const check = vi.fn(async () => SAME)
    draw(<MoveCheck />, { ctx, me: guardian, moves: { check } })
    expect(await screen.findByText('가족 알림 확인')).toBeTruthy()
    await waitFor(() => expect(check).toHaveBeenLastCalledWith(expect.objectContaining({ person_id: me, meds: 2 })))
    expect(await screen.findByText('약 2개 · 복약 기록 2개')).toBeTruthy()
    expect(screen.getByTestId('O03v-notify')).toBeTruthy()
    expect(screen.queryByTestId('O03v-exact')).toBeNull()
    expect(screen.queryByTestId('O03v-next-alarm')).toBeNull()
  })

  it('약이 없으면 다음 약 알림 줄도 없다', async () => {
    phone.at = null
    const { ctx, me } = await patient()
    draw(<MoveCheck />, { ctx, me, moves: { check: async () => SAME } })
    await screen.findByTestId('O03v-exact')
    expect(screen.queryByTestId('O03v-next-alarm')).toBeNull()
  })

  it('IT-WDR-O03v-02(앱): 알람을 건 다음 서버에 마치고, 마친 뒤에야 옮기는 중 표시를 지운다', async () => {
    const { ctx, me } = await patient()
    setMoving(true)
    const finish = vi.fn(async () => {
      expect(phone.armed).toEqual(['arm'])
      expect(isMoving()).toBe(true)
    })
    const alarm = vi.fn(async () => undefined)
    draw(<MoveCheck />, { ctx, me, moves: { check: async () => SAME, finish, alarm } })
    fireEvent.click(await screen.findByText('옮기기 마치기'))
    await waitFor(() => expect(isMoving()).toBe(false))
    expect(finish).toHaveBeenCalledTimes(1)
    expect(alarm).toHaveBeenCalledWith({ notify: true, exact: true, next: true })
    expect(phone.armed).toEqual(['arm', 'done'])
  })

  it('IT-WDR-O03v-03(앱): 답이 끊기면 알람을 건 채로 다시 누르게 하고, 서버가 거절하면 거둔다', async () => {
    const { ctx, me } = await patient()
    setMoving(true)
    const finish = vi
      .fn()
      .mockRejectedValueOnce(new NeedNetwork(''))
      .mockRejectedValueOnce(new TransferError('x', 'DEV0009'))
    draw(<MoveCheck />, {
      ctx,
      me,
      moves: { check: async () => SAME, finish, alarm: async () => undefined },
    })
    fireEvent.click(await screen.findByText('옮기기 마치기'))
    expect((await screen.findByTestId('O03v-error')).textContent).toContain('인터넷')
    expect(phone.armed).toEqual(['arm'])
    expect(isMoving()).toBe(true)
    fireEvent.click(screen.getByText('옮기기 마치기'))
    // 개수가 달라졌다고 하면 마치기 대신 [다시 가져오기]
    expect(await screen.findByTestId('O03v-again')).toBeTruthy()
    expect(phone.armed).toEqual(['arm', 'arm', 'off'])
    expect(isMoving()).toBe(true)
  })

  it('IT-WDR-O03v-04(앱): 개수가 다르면 [다시 가져오기]만 있고, 누르면 처음부터 다시 받는다', async () => {
    const { ctx, me } = await patient()
    const sync = vi.fn(async () => true)
    ctx.store.sync = sync
    const check = vi.fn().mockResolvedValueOnce({ same: false, from_old: false }).mockResolvedValue(SAME)
    draw(<MoveCheck />, { ctx, me, moves: { check } })
    const again = await screen.findByTestId('O03v-again')
    expect(screen.queryByText('옮기기 마치기')).toBeNull()
    expect(screen.queryByText('기록을 모두 가져왔어요')).toBeNull()
    fireEvent.click(again)
    expect(await screen.findByText('옮기기 마치기')).toBeTruthy()
    expect(sync).toHaveBeenLastCalledWith(true)
  })

  it('기록을 못 받으면 까닭과 [다시 가져오기]', async () => {
    const { ctx, me } = await patient()
    ctx.store.sync = async () => false
    draw(<MoveCheck />, { ctx, me })
    expect((await screen.findByTestId('O03v-error')).textContent).toBe('인터넷에 연결되면 다시 눌러 주세요')
    expect(screen.getByTestId('O03v-again')).toBeTruthy()
  })
})

describe('O03vx 꺼진 것이 있을 때', () => {
  it('UT-WDR-O03vx-01 · UT-WDR-O03vx-02: 꺼진 줄에 켜기, 켜지 않고 마치면 묻고, [알림 켜기] · [그래도 마치기]', async () => {
    const { ctx, me } = await patient()
    setMoving(true)
    let on = false
    ctx.store.alarmStatus = async () => ({ notifications: on, exactAlarm: true })
    const request = vi.fn(async () => {
      on = true
    })
    ctx.store.requestPermission = request
    const finish = vi.fn(async () => undefined)
    draw(<MoveCheck />, {
      ctx,
      me,
      moves: { check: async () => SAME, finish, alarm: async () => undefined },
    })
    expect((await screen.findByTestId('O03v-notify')).textContent).toBe('알림 허락꺼져 있어요켜기')
    expect(screen.getByTestId('O03v-next-alarm').textContent).toBe('다음 약 알림알림을 켜면 예약돼요')
    fireEvent.click(screen.getByText('옮기기 마치기'))
    expect(await screen.findByText('약 알림이 울리지 않아요. 그래도 마칠까요?')).toBeTruthy()
    expect(finish).not.toHaveBeenCalled()
    expect(phone.armed).toEqual([])
    fireEvent.click(screen.getByText('알림 켜기'))
    await waitFor(() => expect(screen.getByTestId('O03v-notify').textContent).toContain('켜져 있어요'))
    expect(request).toHaveBeenCalledWith('notifications', { settings: true })
    on = false
    fireEvent.click(screen.getByText('옮기기 마치기'))
    fireEvent.click(await screen.findByText('그래도 마치기'))
    await waitFor(() => expect(finish).toHaveBeenCalledTimes(1))
  })

  it('허락은 켜져 있는데 알람이 실제로 안 걸리면 마치지 않고 묻는다', async () => {
    phone.set = false
    const { ctx, me } = await patient()
    const finish = vi.fn(async () => undefined)
    draw(<MoveCheck />, { ctx, me, moves: { check: async () => SAME, finish } })
    fireEvent.click(await screen.findByText('옮기기 마치기'))
    expect(await screen.findByText('약 알림이 울리지 않아요. 그래도 마칠까요?')).toBeTruthy()
    expect(finish).not.toHaveBeenCalled()
    expect(phone.armed).toEqual(['arm', 'off'])
  })
})

describe('O03w 새 폰: 이전 폰의 허락을 기다릴 때', () => {
  const claim = async () => ({ ask: 't9' })
  const enter = async (moves: Partial<Moves>, onDone = vi.fn()) => {
    draw(
      <TestScope id="O03a">
        <MoveIn onBack={vi.fn()} noOld={vi.fn()} onDone={onDone} />
      </TestScope>,
      { moves, transfers: { claim } },
    )
    fireEvent.change(screen.getByTestId('O03a-code'), { target: { value: '508317' } })
    fireEvent.click(screen.getByTestId('O03a-next'))
    return onDone
  }

  it('UT-WDR-O03w-01: 이름 없이 기다리고, 앱을 다시 켜도 이어서 기다린다', async () => {
    await enter({ wait: async () => 'waiting' })
    expect(await screen.findByText('이전 폰에서 [옮기기]를 눌러 주세요')).toBeTruthy()
    expect(screen.getByText('이전 폰의 다나에 물어봤어요. 누르면 바로 연결돼요.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('하늘이')
    expect(moveWait()).toBe('t9')
  })

  it('IT-WDR-ASK-01(앱): 허락하면 받고 옮기는 중으로 넘어간다', async () => {
    const take = vi.fn(async () => ({ person_id: 'p1', role: 'patient_phone', moving: true }))
    const onDone = await enter({ wait: async () => 'allowed', take })
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(take).toHaveBeenCalledWith('t9')
    expect(isMoving()).toBe(true)
    expect(moveWait()).toBeNull()
  })

  it('IT-WDR-ASK-02(앱): 거절하면 번호 넣는 화면으로 돌아가 한 줄로 알린다', async () => {
    await enter({ wait: async () => 'refused' })
    expect((await screen.findByTestId('O03a-error')).textContent).toBe(MOVE_REFUSED)
    expect(screen.getByTestId('O03a-code')).toBeTruthy()
    expect(moveWait()).toBeNull()
  })

  it('그만두기는 서버에 알리고 번호 넣는 화면으로', async () => {
    const quit = vi.fn(async () => undefined)
    await enter({ wait: async () => 'waiting', quit })
    fireEvent.click(await screen.findByTestId('O03w-stop'))
    expect(await screen.findByTestId('O03a-code')).toBeTruthy()
    expect(screen.queryByTestId('O03a-error')).toBeNull()
    expect(quit).toHaveBeenCalledWith('t9')
  })
})

describe('O00q 이전 폰: 새 폰으로 옮길까요', () => {
  const ASK: MoveAsk = { id: 'a1', by: '엄마', phone: '갤럭시 S26 Ultra', at: new Date().toISOString() }

  it('UT-WDR-O00q-01: 누가 · 어느 폰 · 언제를 보이고 [옮기기]와 아니요를 답한다', async () => {
    const answer = vi.fn(async () => undefined)
    const onDone = vi.fn()
    draw(<MoveQuestion ask={ASK} onDone={onDone} />, { moves: { answer } })
    expect(screen.getByTestId('O00q-by').textContent).toBe('엄마가 새 폰을 연결하고 있어요.')
    expect(screen.getByText(/^갤럭시 S26 Ultra · 오늘 /)).toBeTruthy()
    expect(
      screen.getByText('내가 새 폰을 쓰는 것이 아니면 옮기지 마세요. 새 폰에서 내 기록이 모두 보여요.'),
    ).toBeTruthy()
    fireEvent.click(screen.getByText('옮기기'))
    await waitFor(() => expect(answer).toHaveBeenCalledWith('a1', true))
    fireEvent.click(screen.getByTestId('O00q-no'))
    await waitFor(() => expect(answer).toHaveBeenCalledWith('a1', false))
    expect(onDone).toHaveBeenCalledTimes(2)
  })

  it('답이 서버에 닿지 않으면 화면을 닫지 않는다', async () => {
    const onDone = vi.fn()
    draw(<MoveQuestion ask={ASK} onDone={onDone} />, {
      moves: { answer: () => Promise.reject(new NeedNetwork('')) },
    })
    fireEvent.click(screen.getByTestId('O00q-no'))
    expect((await screen.findByRole('alert')).textContent).toContain('인터넷')
    expect(onDone).not.toHaveBeenCalled()
  })

  function Probe() {
    const [ask, close] = useMoveAsk()
    return ask ? <button onClick={close}>{ask.by}</button> : <p>없음</p>
  }
  it('새 앱은 폰이 알려 줄 때만 서버에 묻고, 답한 물음은 다시 띄우지 않는다', async () => {
    const ask = vi.fn(async () => ASK)
    noteMoving({ ok: true, moving: false, moveAsk: null })
    draw(<Probe />, { moves: { ask } })
    await settle()
    expect(ask).not.toHaveBeenCalled()
    act(() => noteMoving({ ok: true, moving: false, moveAsk: 'a1' }))
    fireEvent.click(await screen.findByText('엄마'))
    act(() => noteMoving({ ok: true, moving: false, moveAsk: 'a1' }))
    await settle()
    expect(screen.getByText('없음')).toBeTruthy()
  })
  it('옛 앱(폰이 안 알려 줌)은 열 때 서버에 묻는다', async () => {
    draw(<Probe />, { moves: { ask: async () => ASK } })
    expect(await screen.findByText('엄마')).toBeTruthy()
  })
})

describe('X3w · X3x 번호를 만든 가족', () => {
  const forFamily = vi.fn(async () => TICKET)

  it('UT-WDR-X3w-01 · UT-WDR-X3x-01 · IT-WDR-ASK-03(앱): 기다림 → 10분 뒤에만 이전 폰 없이 옮기기', async () => {
    let force = false
    const onForce = vi.fn(async () => undefined)
    const help = vi.fn(async () => ({ state: 'waiting' as const, can_force: force }))
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, {
      moves: { help, force: onForce },
      transfers: { forFamily },
    })
    expect(await screen.findByText('하늘이의 이전 폰에 물어봤어요')).toBeTruthy()
    expect(screen.getByText('하늘이가 이전 폰에서 [옮기기]를 누르면 새 폰이 연결돼요.')).toBeTruthy()
    expect(screen.queryByTestId('X3w-lost')).toBeNull()
    expect(moveHelp('p1')).toBe('t1')
    force = true
    document.dispatchEvent(new Event('visibilitychange')) // 다시 물을 때
    fireEvent.click(await screen.findByTestId('X3w-lost'))
    expect(screen.getByText(/잃어버렸거나 고장 났나요\?/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('X3x-wait'))
    fireEvent.click(await screen.findByTestId('X3w-lost'))
    fireEvent.click(screen.getByText('허락 없이 옮기기'))
    await waitFor(() => expect(onForce).toHaveBeenCalledWith('t1'))
    expect(await screen.findByText('하늘이의 이전 폰에 물어봤어요')).toBeTruthy()
  })

  it('확인을 누르고 다시 들어오면 새 번호를 만들지 않고 이어서 기다린다', async () => {
    localStorage.setItem('dana.moveHelp', 'p1 t0')
    const make = vi.fn(async () => TICKET)
    const help = vi.fn(async () => ({ state: 'waiting' as const, can_force: false }))
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, { moves: { help }, transfers: { forFamily: make } })
    expect(await screen.findByTestId('X3w-ok')).toBeTruthy()
    expect(help).toHaveBeenCalledWith('t0')
    expect(make).not.toHaveBeenCalled()
  })

  it('전에 만든 번호가 끝났으면 새 번호를 만든다', async () => {
    localStorage.setItem('dana.moveHelp', 'p1 t0')
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, {
      moves: { help: async (id) => ({ state: id === 't0' ? 'expired' : 'open', can_force: false }) },
      transfers: { forFamily },
    })
    expect(await screen.findByText('508 317')).toBeTruthy()
  })

  it('아이 폰은 묻지 않으니 번호 화면 그대로', async () => {
    draw(<FamilyMove person="p1" name="하늘이" onBack={vi.fn()} />, {
      moves: { help: async () => ({ state: 'received', can_force: false }) },
      transfers: { forFamily },
    })
    await settle()
    expect(screen.getByText('508 317')).toBeTruthy()
    expect(screen.queryByTestId('X3w-ok')).toBeNull()
  })

  it('IT-WDR-ASK-05(앱): 보기만 보호자에게는 환자의 새 폰 연결 줄이 없다', async () => {
    for (const permission of ['view', 'manage']) {
      const { ctx, me, guardian } = await patient(true)
      const link = (await ctx.store.select('care_link', { person_id: me, guardian_id: guardian }))[0]
      await ctx.store.write('care_link', { ...link, permission })
      await ctx.store.write('person', { id: guardian, display_name: '서연', relation: 'self', phone_kind: 'own' })
      ctx.me.id = guardian
      draw(<FamilyList patient onBack={vi.fn()} invite={vi.fn()} move={vi.fn()} />, { ctx, me: guardian, person: me })
      await settle(60)
      expect(screen.queryAllByTestId('X7L-move').length, permission).toBe(permission === 'manage' ? 1 : 0)
    }
  })
})

describe('앱을 다시 켬', () => {
  it('UT-WDR-O03v-02 · UT-WDR-O03v-04: 옮기는 중이면 역할과 상관없이 홈이 아니라 O03v가 열린다', async () => {
    setMoving(true)
    const { ctx, me } = await patient()
    draw(<Entry firstTime={false} />, { ctx, me })
    expect(await screen.findByTestId('screen-O03v')).toBeTruthy()
    expect(document.querySelector('nav')).toBeNull()
    act(() => setMoving(false))
    await waitFor(() => expect(screen.queryByTestId('screen-O03v')).toBeNull())
  })
})

describe('이전 폰 X7t · O00t, 마치지 않은 새 폰 O00x', () => {
  const start = (revoked: ReturnType<typeof releasedWhy>, onRestart = vi.fn()) =>
    draw(<Onboarding link={null} revoked={revoked} onRestart={onRestart} onDone={vi.fn()} />, {})

  it('UT-WDR-X7t-01 · X7t는 이 폰의 개수를 함께 보내고, 끝날 때까지 그대로라고 말한다', async () => {
    const { ctx, me } = await patient()
    const create = vi.fn(async () => TICKET)
    draw(<MoveOut onBack={vi.fn()} />, { ctx, me, transfers: { create } })
    expect(await screen.findByText('508 317')).toBeTruthy()
    expect(create).toHaveBeenCalledWith({ meds: 2, doses: 2, symptoms: 1, visits: 0, family: 0 })
    expect(screen.getByText('옮기기가 끝날 때까지 이 폰은 그대로예요. 끝나면 약 알람은 새 폰에서 울려요.')).toBeTruthy()
  })

  it('UT-WDR-O00t-01 · UT-WDR-O00t-02: X7t를 켜 둔 채 끝나면 O00t, 아니면 전처럼 O00r', async () => {
    watchMove(true)
    markRevoked({ code: 'DEV0003', reason: 'transfer', revoked_at: new Date().toISOString() })
    watchMove(false)
    expect(releasedWhy().watching).toBe(true)
    start(releasedWhy())
    expect(screen.getByText('옮기기가 끝났어요')).toBeTruthy()
    expect(screen.getByText('약 알림은 이제 새 폰에서 울려요. 이 폰의 다나 정보는 모두 지웠어요.')).toBeTruthy()
    clearRevoked()
  })

  it('UT-WDR-O00x-01 · IT-WDR-ASK-09(앱): 기한이 지난 새 폰은 까닭을 보이고 다시 옮길 수 있다', async () => {
    const onRestart = vi.fn()
    start({ reason: 'expired' }, onRestart)
    expect(screen.getByText('옮기기를 마치지 않아 이 폰의 기록을 지웠어요')).toBeTruthy()
    expect(screen.getByText('이전 폰은 그대로예요. 약 알람도 이전 폰에서 울려요.')).toBeTruthy()
    fireEvent.click(screen.getByText('다시 옮기기'))
    await settle()
    expect(onRestart).toHaveBeenCalled()
    expect(screen.getByTestId('screen-O03g')).toBeTruthy()
  })

  it('IT-WDR-ASK-04(앱): 이전 폰에서 멈추면 새 폰은 번호 넣는 화면에 한 줄', async () => {
    start({ reason: 'refused' })
    expect((await screen.findByTestId('O03a-error')).textContent).toBe(MOVE_REFUSED)
  })

  it('허락을 기다리던 새 폰은 앱을 다시 켜도 O03w부터', async () => {
    setMoveWait('t9')
    draw(<Onboarding link={null} onDone={vi.fn()} />, { moves: { wait: async () => 'waiting' } })
    expect(await screen.findByTestId('screen-O03w')).toBeTruthy()
  })
})
