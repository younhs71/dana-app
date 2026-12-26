// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONSENT_TEXT_VERSION, memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { AppProvider } from '../app/context'
import { offlineInvites } from '../data/invites'
import type { Transfers } from '../data/transfers'
import type { InfoFocus } from '../screens/Profile'
import { FamilyList, MyInfo } from '../screens/Settings'
import { MoveOut } from '../screens/Transfer'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

const bridge = vi.hoisted(() => ({
  appInfo: vi.fn(),
  shareFile: vi.fn(),
  native: { on: false },
}))
vi.mock('@capacitor/core', async (orig) => {
  const m = (await orig()) as Record<string, unknown>
  return { ...m, Capacitor: { ...(m.Capacitor as object), isNativePlatform: () => bridge.native.on } }
})
vi.mock('../bridge/core', async (orig) => ({
  ...((await orig()) as object),
  DanaCore: { appInfo: bridge.appInfo, shareFile: bridge.shareFile },
}))

/** 시나리오 연결 4차(가족 X3 오류·연타 · 내 정보 X7 내보내기·동의·지우기 · 새 폰 옮기기 X7t): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
}
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const text = () => document.body.textContent ?? ''
afterEach(() => {
  vi.restoreAllMocks()
  bridge.native.on = false
})

describe('X3 가족 · 권한 바꾸기 실패·연타', () => {
  async function setup() {
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const dad = newId()
    await ctx.store.write('person', {
      id: dad,
      display_name: '아빠',
      birth_year: 1960,
      relation: 'parent',
      phone_kind: 'own',
    })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: dad, permission: 'manage' })
    renderWith(<FamilyList onBack={vi.fn()} invite={vi.fn()} />, ctx, me, kid)
    await flush()
    const row = screen.getAllByText(/아빠/)[0].closest('.place-row') as HTMLElement
    await click(within(row).getByRole('button', { name: '바꾸기' }))
    return { ctx, kid }
  }
  it('UT-X3-09: 서버가 꺼져 권한을 못 바꾸면 "바꾸지 못했어요. 다시 눌러 주세요"', async () => {
    const { ctx } = await setup()
    vi.spyOn(ctx.store, 'write').mockRejectedValue(new Error('서버 꺼짐'))
    await click(screen.getByRole('button', { name: '대신 적기 끄기' }))
    expect(await screen.findByText('바꾸지 못했어요. 다시 눌러 주세요')).toBeTruthy()
  })
  it('UT-X3-10: 바꾸는 동안 연타해도 한 번만 · 버튼은 "바꾸는 중…"으로 꺼짐', async () => {
    const { ctx } = await setup()
    let calls = 0
    vi.spyOn(ctx.store, 'write').mockImplementation(() => {
      calls += 1
      return new Promise(() => undefined) // 끝나지 않는 요청
    })
    await click(screen.getByRole('button', { name: '대신 적기 끄기' }))
    const busy = screen.getByRole('button', { name: '바꾸는 중…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    await click(busy)
    await click(busy)
    expect(calls).toBe(1)
  })
})

describe('X7 내 정보 · 내보내기 · 동의 · 지우기', () => {
  const open = async (focus: InfoFocus) => {
    const { ctx, me } = await selfCtx(1985, '하늘이')
    renderWith(<MyInfo focus={focus} onBack={vi.fn()} />, ctx, me, me)
    await flush(100)
    return { ctx, me }
  }
  const nativeShare = (share: boolean) => {
    bridge.native.on = true
    bridge.appInfo.mockReset().mockResolvedValue({ share })
    bridge.shareFile.mockReset().mockResolvedValue(undefined)
    return { info: bridge.appInfo, shareFile: bridge.shareFile }
  }
  it('UT-X7x-01: 표(CSV) → 파일을 만들고 폰 공유 창으로 넘김', async () => {
    const { shareFile } = nativeShare(true)
    await open('export')
    await click(screen.getByRole('button', { name: '표(CSV)' }))
    await waitFor(() => expect(shareFile).toHaveBeenCalled())
    const arg = shareFile.mock.calls[0][0] as { name: string; mime: string; text: string }
    expect(arg.mime).toBe('application/vnd.ms-excel') // R-1220-10
    expect(arg.name).toMatch(/^dana_records_\d{8}\.csv$/)
    expect(await screen.findByText('파일을 만들었어요. 받는 곳은 직접 골라 주세요')).toBeTruthy()
  })
  it('UT-X7x-02: 전체(JSON) → application/json 파일', async () => {
    const { shareFile } = nativeShare(true)
    await open('export')
    await click(screen.getByRole('button', { name: '전체(JSON)' }))
    await waitFor(() => expect(shareFile).toHaveBeenCalled())
    const arg = shareFile.mock.calls[0][0] as { name: string; mime: string; text: string }
    expect(arg.mime).toBe('application/json')
    expect(arg.name).toMatch(/\.json$/)
    expect(() => JSON.parse(arg.text)).not.toThrow()
  })
  it('UT-X7x-03: 옛 앱(공유 기능 없음)이면 "이 앱 판에서는 아직 내보낼 수 없어요" 안내', async () => {
    const { shareFile } = nativeShare(true)
    shareFile.mockRejectedValue(new Error('not implemented'))
    await open('export')
    await click(screen.getByRole('button', { name: '표(CSV)' }))
    expect(await screen.findByText('이 앱 판에서는 아직 내보낼 수 없어요. 앱을 새로 받으면 돼요')).toBeTruthy()
  })
  it('UT-X7x-04: 아래에 "파일에는 건강 기록이 들어 있어요…" 안내', async () => {
    await open('export')
    expect(screen.getByText('파일에는 건강 기록이 들어 있어요. 믿을 수 있는 곳에만 보내 주세요')).toBeTruthy()
  })
  it('UT-X7c-01: 받은 동의가 없으면(혼자만 쓰는 중) 안내 — 가입 화면과 같은 동의 한 줄', async () => {
    await open('consent')
    expect(screen.getByRole('button', { name: /건강 정보 수집 · 서버 보관 동의/ })).toBeTruthy()
    expect(screen.getByText('동의하면 이 폰에 적은 기록도 서버에 올라가요')).toBeTruthy()
  })
  const withConsent = async (version = CONSENT_TEXT_VERSION, granted = true) => {
    const { ctx, me } = await selfCtx(1985, '하늘이')
    await ctx.store.write('consent', {
      id: newId(),
      person_id: me,
      kind: 'sensitive',
      granted,
      at: new Date().toISOString(),
      given_by: me,
      text_version: version,
    })
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await flush(100)
    return { ctx, me }
  }
  it('UT-X7c-02: 동의 줄 = 동의함/거둠 · 날짜, 예전 문구면 "예전 문구", 문구 펼치기', async () => {
    await withConsent('v0-old')
    expect(text()).toMatch(/동의함 · \d+월 \d+일/)
    expect(text()).toContain('예전 문구')
    await click(screen.getAllByRole('button', { name: '문구' })[0])
    expect(document.querySelector('.consent-text')).toBeTruthy()
    expect(screen.getByRole('button', { name: '접기' })).toBeTruthy()
  })
  it('UT-X7c-05: 거두기 시트에서 "그대로 둘게요" → 변화 없음', async () => {
    const { ctx, me } = await withConsent()
    await click(screen.getByRole('button', { name: '거두기' }))
    expect(screen.getByText('동의를 거둘까요?')).toBeTruthy()
    await click(screen.getByRole('button', { name: '그대로 둘게요' }))
    expect(screen.queryByText('동의를 거둘까요?')).toBeNull()
    const rows = await ctx.store.select('consent', { person_id: me })
    expect(rows).toHaveLength(1)
    expect(rows[0].granted).toBe(true)
  })
  it('X7s: 동의한 날짜와 상관없이 건강 정보 → 서버 → 가족 순서로 세 줄, 초대마다 받은 ④는 따로 보이지 않고 셋 다 [문구]가 있음', async () => {
    const { ctx, me } = await selfCtx(1985, '하늘이')
    for (const [i, kind] of ['overseas', 'sensitive', 'share', 'share_guardian'].entries())
      await ctx.store.write('consent', {
        id: newId(),
        person_id: me,
        kind,
        granted: true,
        at: new Date(Date.UTC(2026, 11, 26, 1, i)).toISOString(),
        given_by: me,
        text_version: CONSENT_TEXT_VERSION,
      })
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, me)
    await flush(100)
    const rows = [...document.querySelectorAll('.place-row')]
    expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual([
      '건강 정보 수집·이용',
      '기록 보관 서버(국외)',
      '가족과 같이 보기',
    ])
    const texts = screen.getAllByRole('button', { name: '문구' })
    expect(texts).toHaveLength(3)
    await click(texts[2])
    // 누른 줄 바로 아래에서 펼쳐진다
    expect(rows[2].nextElementSibling?.className).toBe('consent-text')
    expect(rows[2].nextElementSibling?.textContent).toContain('나누는 것')
  })
  it('X7s: 일부만 동의했으면 빠진 동의도 "동의 안 함 · 동의하기"로 보이고, 거기서 동의하면 저장된다', async () => {
    const { ctx, me } = await withConsent()
    const rows = () => [...document.querySelectorAll('.consent-row')].map((r) => r.textContent)
    expect(rows()).toHaveLength(3)
    expect(rows()[0]).toMatch(/^건강 정보 수집·이용동의함/)
    expect(rows()[1]).toBe('기록 보관 서버(국외)동의 안 함문구동의하기')
    expect(rows()[2]).toBe('가족과 같이 보기동의 안 함문구동의하기')
    expect(text()).toContain('동의하지 않아 새 기록이 서버로 가지 않아요')
    await click(screen.getAllByRole('button', { name: '동의하기' })[1])
    await click(screen.getByRole('button', { name: '동의해요' }))
    await flush(100)
    expect((await ctx.store.select('consent', { person_id: me, kind: 'share' }))[0].granted).toBe(true)
    expect(rows()[2]).toMatch(/^가족과 같이 보기동의함/)
    // 국외 이전 줄이 아예 없는 옛 가입자는 서버가 막지 않으므로 '서버로 가지 않아요'를 띄우지 않는다
    expect(text()).not.toContain('서버로 가지 않아요')
  })
  it('UT-X7e-05: 지우기가 서버 문제로 안 되면 실패 문구', async () => {
    const { ctx } = await open('erase')
    vi.spyOn(ctx.store, 'write').mockRejectedValue(new Error('서버 꺼짐'))
    await click(screen.getByRole('button', { name: /기록 모두 지우기/ }))
    await click(document.getElementById('erase-sure') as HTMLElement)
    await click(screen.getByTestId('erase-now'))
    expect(await screen.findByText('바꾸지 못했어요. 다시 눌러 주세요')).toBeTruthy()
  })
  it('UT-X7e-06: 지우는 동안 연타해도 한 번만 · 버튼은 "지우는 중…"으로 꺼짐', async () => {
    const { ctx } = await open('erase')
    let calls = 0
    vi.spyOn(ctx.store, 'write').mockImplementation(() => {
      calls += 1
      return new Promise(() => undefined)
    })
    await click(screen.getByRole('button', { name: /기록 모두 지우기/ }))
    await click(document.getElementById('erase-sure') as HTMLElement)
    await click(screen.getByTestId('erase-now'))
    const busy = screen.getByRole('button', { name: '지우는 중…' }) as HTMLButtonElement
    expect(busy.disabled || busy.getAttribute('aria-disabled') === 'true').toBe(true)
    await click(busy)
    await click(busy)
    expect(calls).toBeLessThanOrEqual(1)
  })
})

describe('X7t 새 폰으로 옮기기(예전 폰)', () => {
  const draw = (ui: React.ReactNode, create: () => Promise<unknown>, ctx: Ctx, me: string) => {
    render(
      <AppProvider
        store={ctx.store}
        people={memoryPeople(ctx.store, ctx.me)}
        invites={offlineInvites}
        transfers={{ create, forFamily: create, claim: vi.fn() } as unknown as Transfers}
        me={me}
        person={me}
      >
        {ui}
      </AppProvider>,
    )
  }
  it('UT-X7t-V02: 새 번호 받기 → 새 번호가 나오고 이전 번호는 바뀜', async () => {
    const { ctx, me } = await selfCtx()
    let n = 0
    const create = vi.fn(async () => ({
      transfer_id: `t${n}`,
      qr: `dana-transfer:${n}`,
      code: n++ === 0 ? '508317' : '246810',
      expires_at: '2099-01-01T00:00:00Z',
    }))
    draw(<MoveOut onBack={vi.fn()} />, create, ctx, me)
    await flush(100)
    expect(document.querySelector('.code-plain')?.textContent).toBe('508 317')
    await click(screen.getByTestId('X7t-renew'))
    await flush(100)
    expect(document.querySelector('.code-plain')?.textContent).toBe('246 810')
    expect(create).toHaveBeenCalledTimes(2)
  })
  it('UT-X7t-V03: ‹ → 내 정보(X7)로 돌아감(뒤로 콜백)', async () => {
    const { ctx, me } = await selfCtx()
    const back = vi.fn()
    draw(
      <MoveOut onBack={back} />,
      async () => ({ transfer_id: 't', qr: 'q', code: '508317', expires_at: 'x' }),
      ctx,
      me,
    )
    await flush(80)
    await click(document.querySelector('[aria-label="뒤로"]') as HTMLElement)
    expect(back).toHaveBeenCalled()
  })
})
