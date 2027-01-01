// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../App'
import { AppProvider, useApp } from '../app/context'
import { startUp } from '../app/startup'
import { offlineAccount, type Account } from '../data/account'
import { memoryPeople, NeedNetwork, ResetChanged, type People } from '../data/people'
import {
  resetCancel,
  resetDone,
  resetFresh,
  resetHolding,
  resetStarted,
  resetTried,
  resetTry,
  resetWiped,
} from '../data/resetMark'
import { isRevoked, markRevoked } from '../data/revoked'
import { memoryPhone, setSymptomMedia } from '../data/symptomMedia'
import { Onboarding } from '../screens/Onboarding'
import { Profile } from '../screens/Profile'
import { Reset } from '../screens/Reset'
import { makeCtx, OFF, type Ctx } from './render'

/** 앱/프로필 초기화(X7p · X7e · X7e2 · O00e · G5e, 명세 v4.81 · v4.82, FR-PLT-021 · 022) */
const finish = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../app/resetPhone', async (real) => {
  const m = await real<typeof import('../app/resetPhone')>()
  return { ...m, finishReset: finish }
})
const real = await vi.importActual<typeof import('../app/resetPhone')>('../app/resetPhone')

const flush = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)))
const click = async (el: HTMLElement) => {
  fireEvent.click(el)
  await flush()
}
const linked: Account = {
  ...offlineAccount,
  available: async () => true,
  status: async () => ({ linked: true, provider: 'google' }) as Awaited<ReturnType<Account['status']>>,
}

async function patient(ctx: Ctx = makeCtx()) {
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '하늘이', birth_year: 1990, relation: 'self', phone_kind: 'own' })
  return { ctx, people, me }
}
async function guardian(kind: 'none' | 'own' | 'child' = 'none') {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1985, relation: 'self', phone_kind: 'own' })
  const pid = await people.createOther({
    display_name: '하늘이',
    birth_year: 2016,
    relation: 'child',
    phone_kind: kind,
    guardian_name: '엄마',
  })
  return { ctx, people, me, pid }
}
function draw(ui: ReactNode, o: { ctx: Ctx; people: People; me: string }, account: Account = offlineAccount) {
  return render(
    <AppProvider store={o.ctx.store} people={o.people} invites={o.ctx.invites} account={account} me={o.me}>
      {ui}
    </AppProvider>,
  )
}
const list = () =>
  within(screen.getByTestId('X7e-list'))
    .getAllByRole('listitem')
    .map((n) => n.textContent)
const toSheet = async () => {
  await click(await screen.findByRole('button', { name: '다음' }))
  return screen.getByRole('dialog')
}
const go = () => screen.getByTestId('reset-now') as HTMLButtonElement

afterEach(() => {
  cleanup()
  finish.mockClear()
  setSymptomMedia(null)
  localStorage.clear()
})

describe('X7e 앱/프로필 초기화 · 첫 번째 확인', () => {
  it('UT-X7p-R01: X7p 맨 아래 줄 → X7e', async () => {
    const p = await patient()
    const reset = vi.fn()
    const noop = () => undefined
    draw(
      <Profile onBack={noop} info={noop} face={noop} phones={noop} connections={noop} thisPhone={noop} reset={reset} />,
      p,
    )
    const row = await screen.findByTestId('X7p-erase')
    expect(row.textContent).toContain('앱/프로필 초기화모든 데이터를 지우고 새로 가입해요')
    expect(row.className).toContain('danger')
    await click(row)
    expect(reset).toHaveBeenCalledOnce()
  })

  it('UT-X7e-R01: 환자 혼자: 약 개수 · 해당 없는 줄(가족 · 급할 때 번호 · 갤러리)은 뺀다', async () => {
    const p = await patient()
    await p.ctx.store.write('medication', { person_id: p.me, name: 'A약' })
    draw(<Reset onBack={vi.fn()} />, p)
    await screen.findByTestId('X7e-list')
    expect(list()).toEqual(['약 1개 · 몸 기록 · 대화', '내 이름', '이 폰의 알람 · 설정'])
    expect(screen.queryByText(/갤러리/)).toBeNull()
    const sheet = await toSheet()
    expect(sheet.textContent).toMatch(/지우면 바로 이 폰에서 사라지고 되살릴 수 없어요/)
    expect(sheet.textContent).toMatch(/서버에서는 \d+월 \d+일에 완전히 지워져요/)
  })

  it('UT-X7e-R02: 환자 + 가족 + 가입 + 급할 때 번호 + 앨범: 실제 이름과 개수', async () => {
    const p = await patient()
    localStorage.setItem('dana.local.family_phones', JSON.stringify({ [p.me]: [{ name: '엄마', tel: '000' }] }))
    const look = await p.people.resetPreview()
    p.people.resetPreview = async () => ({ ...look, meds: 2, family: ['엄마'] })
    const phone = memoryPhone(() => ({}))
    phone.albumStats = async () => ({ photos: 3, videos: 2, bytes: 1 })
    setSymptomMedia(phone)
    draw(<Reset onBack={vi.fn()} />, p, linked)
    await waitFor(() =>
      expect(list()).toEqual([
        '약 2개 · 몸 기록 · 대화',
        '가족 연결(엄마 1명)',
        '가입(Google 계정 연결)과 내 이름',
        '이 폰의 알람 · 설정 · 급할 때 걸 번호',
      ]),
    )
    const album = await screen.findByTestId('X7e-album')
    expect(album.textContent).toContain('사진 · 영상 5개도 지우기')
    expect(album.getAttribute('aria-pressed')).toBe('false')
    await click(album)
    expect((await toSheet()).textContent).toContain('이 폰과 엄마 폰에서 사라지고')
    await click(screen.getByTestId('X7e-sure'))
    await click(go())
    expect(finish).toHaveBeenCalledWith(p.ctx.store, true)
  })

  it('IT-COM-14: 모임에 쓴 말과 글이 남으면 지워지는 목록에서 빼고 한 줄로 알린다', async () => {
    const p = await patient()
    const look = await p.people.resetPreview()
    p.people.resetPreview = async () => ({ ...look, community: true, community_stays: true })
    draw(<Reset onBack={vi.fn()} />, p)
    await screen.findByTestId('X7e-list')
    expect(list()).toContain('모임 한 줄 소개 · 보여 주던 정보')
    expect(list().join()).not.toContain('쓴 말과 글')
    expect(screen.getByTestId('X7e-stays').textContent).toBe('모임에 쓴 말과 글은 모임 이름 그대로 남아요')
  })

  it('UT-X7e-R03: 보호자 혼자 챙기는 폰 없는 환자: 같이 지워진다는 줄 · 서버에 그 사람을 알림', async () => {
    const g = await guardian('none')
    const reset = vi.spyOn(g.people, 'reset')
    draw(<Reset onBack={vi.fn()} />, g)
    await screen.findByTestId('X7e-list')
    expect(list()[1]).toBe('하늘이 기록도 같이 지워져요')
    expect((await toSheet()).textContent).toContain('이 폰에서 사라지고')
    await click(screen.getByTestId('X7e-sure'))
    await click(go())
    expect(reset).toHaveBeenCalledWith([g.pid])
  })

  it('UT-X7e-R04: 보호자 + 자기 폰 쓰는 환자: 환자 기록은 그대로라 기록 줄이 없고 연결만', async () => {
    const g = await guardian('own')
    draw(<Reset onBack={vi.fn()} />, g)
    await screen.findByTestId('X7e-list')
    expect(list()).toEqual(['가족 연결(하늘이 1명)', '내 이름', '이 폰의 알람 · 설정'])
    expect((await toSheet()).textContent).toContain('이 폰에서 사라지고')
  })

  it('UT-X7e-R05: 인터넷이 없으면 시작하지 않는다 → 다시 확인하기', async () => {
    const p = await patient()
    const preview = p.people.resetPreview
    p.people.resetPreview = vi.fn().mockRejectedValueOnce(new NeedNetwork()).mockImplementation(preview)
    draw(<Reset onBack={vi.fn()} />, p)
    await flush()
    expect(screen.getByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다음' })).toBeNull()
    await click(screen.getByRole('button', { name: '다시 확인하기' }))
    expect(await screen.findByRole('button', { name: '다음' })).toBeTruthy()
  })
})

describe('X7e2 두 번째 확인', () => {
  it('UT-X7e-02: 확인 체크 없이 → 버튼 꺼짐 · [그대로 둘게요] → X7e', async () => {
    const p = await patient()
    const reset = vi.spyOn(p.people, 'reset')
    draw(<Reset onBack={vi.fn()} />, p)
    await toSheet()
    expect(go().matches(OFF)).toBe(true)
    await click(go())
    expect(reset).not.toHaveBeenCalled()
    await click(screen.getByText('그대로 둘게요'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(finish).not.toHaveBeenCalled()
  })

  it('UT-X7e-05: 답을 못 받으면 이 폰은 그대로 · 서버가 거절하면 시도 표시도 지움', async () => {
    const p = await patient()
    const reset = vi.spyOn(p.people, 'reset').mockRejectedValueOnce(new NeedNetwork())
    draw(<Reset onBack={vi.fn()} />, p)
    await toSheet()
    await click(screen.getByTestId('X7e-sure'))
    await click(go())
    expect(screen.getByText('인터넷에 연결되면 다시 눌러 주세요')).toBeTruthy()
    expect(finish).not.toHaveBeenCalled()
    expect(resetTried()).toEqual({ album: false }) // 서버에서는 끝났을 수 있다
    reset.mockRejectedValueOnce(new Error('403'))
    await click(go())
    expect(screen.getByText('지우지 못했어요. 다시 눌러 주세요')).toBeTruthy()
    expect(resetTried()).toBeNull()
  })

  it('UT-X7e-06: 지우는 동안 연타해도 한 번만', async () => {
    const p = await patient()
    const reset = vi.spyOn(p.people, 'reset').mockReturnValue(new Promise(() => undefined))
    draw(<Reset onBack={vi.fn()} />, p)
    await toSheet()
    await click(screen.getByTestId('X7e-sure'))
    await click(go())
    await click(go())
    await click(go())
    expect(reset).toHaveBeenCalledOnce()
    expect(go().matches(OFF)).toBe(true)
  })

  it('UT-X7e2-R01: 그새 같이 지워질 사람이 바뀌면 지우지 않고 다시 보여 준다', async () => {
    const g = await guardian('none')
    vi.spyOn(g.people, 'reset').mockRejectedValueOnce(new ResetChanged('그새 바뀌었어요'))
    const look = vi.spyOn(g.people, 'resetPreview')
    draw(<Reset onBack={vi.fn()} />, g)
    await toSheet()
    await click(screen.getByTestId('X7e-sure'))
    await click(go())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('그새 바뀌었어요')).toBeTruthy()
    expect(look).toHaveBeenCalledTimes(2)
    expect(finish).not.toHaveBeenCalled()
  })
})

describe('이 폰 비우기 · O00e', () => {
  it('UT-O00e-R01: 화면 저장소를 모두 지우고 표시만 남긴다 · 골랐을 때만 앨범 삭제', async () => {
    const phone = memoryPhone(() => ({}))
    const album = vi.spyOn(phone, 'albumDeleteAll')
    setSymptomMedia(phone)
    const p = await patient()
    for (const k of ['dana.look', 'dana.me', 'dana.supportQueue', 'dana.local.family_phones', 'dana.photo.x'])
      localStorage.setItem(k, '1')
    const reload = vi.fn()
    await real.finishReset(p.ctx.store, false, reload)
    expect(Object.keys(localStorage)).toEqual(['dana.reset'])
    expect(album).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledOnce()
    expect(resetFresh()).toBe(true)
    await real.finishReset(p.ctx.store, true, reload)
    expect(album).toHaveBeenCalledOnce()
  })

  it('UT-O00e-R02: O00e: 모두 지웠어요 → 시작하기 → O01', async () => {
    const p = await patient()
    const restart = vi.fn()
    draw(<Onboarding fresh onDone={vi.fn()} onRestart={restart} />, { ...p, me: '' })
    expect(screen.getByText('모두 지웠어요')).toBeTruthy()
    expect(screen.getByText('처음부터 다시 시작해요')).toBeTruthy()
    expect(screen.queryByText(/로그아웃됐어요/)).toBeNull()
    await click(screen.getByRole('button', { name: '시작하기' }))
    expect(restart).toHaveBeenCalledOnce()
    expect(screen.getByText('다나가 곁에서 이렇게 도와요')).toBeTruthy()
  })

  it('UT-O00e-R03: 표시: 비우는 중에는 O00r로 가지 않고, 다 비우고 시작하면 사라진다', () => {
    resetTry(true)
    expect(resetTried()).toEqual({ album: true })
    resetDone()
    resetCancel() // 끝난 뒤에는 되돌리지 않는다
    expect(resetHolding() && resetFresh()).toBe(true)
    markRevoked()
    expect(isRevoked()).toBe(false)
    resetStarted()
    expect(resetFresh()).toBe(false)
    expect(resetHolding()).toBe(true) // 폰 사본이 남아 있다
    resetWiped()
    expect(localStorage.getItem('dana.reset')).toBeNull()
  })

  it('UT-O00e-R04: 폰 사본을 아직 못 비웠으면 다시 켜도 지운 사람을 보여 주지 않는다', async () => {
    const p = await patient()
    resetDone()
    const show = vi.fn()
    await startUp({
      store: { ...p.ctx.store, sync: async () => false },
      native: true,
      pendingLink: async () => null,
      show,
      synced: vi.fn(),
      reset: resetHolding,
    })
    expect(show).toHaveBeenCalledExactlyOnceWith({ me: null, link: null })
  })
})

describe('G5e 챙기는 가족이 없어진 보호자 폰', () => {
  /** 보호자만 남은 폰: 환자 줄 · 연결 줄이 폰에서 사라짐 */
  async function alone(name: string | null, guardianBefore = true) {
    const p = await patient()
    const ask = vi.spyOn(p.people, 'left').mockResolvedValue({ guardian: guardianBefore, name })
    return { ...p, ask }
  }

  it('UT-G5e-R01: 대화: 누가 지웠는지 + 카드 · 홈 · 약 · 기록에도 같은 카드', async () => {
    const a = await alone('민지')
    draw(<Shell firstTime={false} />, a)
    // 첫 화면은 홈 — 누가 지웠는지 안내는 홈과 대화 목록 두 곳
    expect(await screen.findByText('민지 님이 기록을 모두 지웠어요')).toBeTruthy()
    await click(screen.getByTestId('tab-C7'))
    expect(screen.getByText('민지 님이 기록을 모두 지웠어요')).toBeTruthy()
    expect(screen.getByText('가족을 새로 등록하거나 초대를 기다려 주세요')).toBeTruthy()
    expect(screen.queryByText('다나 소식')).toBeNull()
    expect(screen.queryByTestId('C7-settings')).toBeNull()
    for (const [tab, title] of [
      ['약', '약'],
      ['기록', '지난 기록'],
    ]) {
      const bar = screen.queryByRole('navigation') ?? document.body
      await click(within(bar).getAllByText(tab).at(-1)!)
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
      expect(screen.getByText('챙기는 가족이 없어요')).toBeTruthy()
      expect(screen.queryByText(/님이 기록을 모두 지웠어요/)).toBeNull()
    }
    await click(screen.getByRole('button', { name: '가족 등록하기' }))
    expect(screen.queryByText('챙기는 가족이 없어요')).toBeNull()
    expect(document.querySelector('[data-testid="screen-OGN"]')).toBeTruthy()
  })

  it('UT-G5e-R02: 연결만 끊겼으면 카드만 · 인터넷 없이 다시 켜도 그대로', async () => {
    const a = await alone(null)
    draw(<Shell firstTime={false} />, a)
    expect(await screen.findByText('챙기는 가족이 없어요')).toBeTruthy()
    expect(screen.queryByText(/님이 기록을/)).toBeNull()
    cleanup()
    a.ask.mockResolvedValue(null)
    draw(<Shell firstTime={false} />, a)
    expect(await screen.findByText('챙기는 가족이 없어요')).toBeTruthy()
  })

  it('UT-G5e-R03: 환자 혼자 쓰는 폰은 그대로(보호자였던 적 없음)', async () => {
    const a = await alone(null, false)
    draw(<Shell firstTime={false} />, a)
    await flush(80)
    expect(screen.queryByText('챙기는 가족이 없어요')).toBeNull()
    await click(screen.getByTestId('tab-C7'))
    expect(document.querySelectorAll('.room-list .list-row')).toHaveLength(1) // 내 방만(다나 소식 방은 v4.143에서 뺌)
  })

  it('UT-G5e-R04: 새 가족과 이어지면 저절로 돌아온다', async () => {
    const a = await alone('민지')
    let bump = () => undefined as void
    const Grab = () => {
      bump = useApp().bump
      return null
    }
    draw(
      <>
        <Grab />
        <Shell firstTime={false} />
      </>,
      a,
    )
    await screen.findByText('챙기는 가족이 없어요')
    a.ctx.me.id = a.me
    await a.people.createOther({ display_name: '별이', birth_year: 2016, relation: 'child', phone_kind: 'none' })
    act(() => bump())
    await flush(60)
    expect(screen.queryByText('챙기는 가족이 없어요')).toBeNull()
  })
})

describe('앱을 연 날 알리기(오래 안 쓴 기록)', () => {
  it('UT-N4i-R01: 하루 한 번 · 못 알렸으면 다음에 다시', async () => {
    const p = await patient()
    const opened = vi.spyOn(p.people, 'opened').mockRejectedValueOnce(new NeedNetwork())
    draw(<p />, p)
    await flush()
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(opened).toHaveBeenCalledTimes(2)
  })
})
