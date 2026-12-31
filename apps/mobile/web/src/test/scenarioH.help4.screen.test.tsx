// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { memorySupport, setSupport } from '../data/support'
import { BugReport, FailNote, SERVER_FAIL } from '../screens/Help'
import { AskNew } from '../screens/Help'
import { KidShell } from '../screens/Kid'
import { makeCtx, renderWith } from './render'
import { settle } from './scenarioKit'
import { ask, click, room } from './scenarioH.kit'

/** 시나리오 연결 4차(도움·문의 사진 X12·X13 · 오류 안내 '문제 알리기' · 아이 폰 도움 진입점): 시험 제목에 시나리오 ID를 둔다 */
const flush = () => act(async () => void (await settle(40)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
async function mom() {
  const ctx = makeCtx()
  const me = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '엄마',
    birth_year: 1980,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = me
  return { ctx, me }
}
const png = (n: string) => new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], n, { type: 'image/png' })
const pick = async (screenId: string, names: string[]) => {
  const input = byId(`${screenId}-photo`)!.querySelector('input[type=file]') as HTMLInputElement
  await act(async () => {
    fireEvent.change(input, { target: { files: names.map(png) } })
    await settle(80)
  })
  return input
}
afterEach(() => setSupport(memorySupport()))

describe('X12 · X13 사진 붙이기', () => {
  it('UT-X12-04: 사진을 4장 고르면 3장까지만 붙고 더는 못 붙임(고르기 칸이 잠김)', async () => {
    const { ctx, me } = await mom()
    renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await flush()
    await pick('X12a', ['a.png', 'b.png', 'c.png', 'd.png'])
    expect(byId('X12a-photo')!.parentElement!.textContent).toContain('3/3')
    expect(byId('X12a-photo')!.querySelector('input')!.disabled).toBe(true)
  })
  it('UT-X13-04: 사진 고르기 → 사진이 붙고 누르면 크게 보고 ×로 하나씩 뺌(R-1228-04)', async () => {
    const { ctx, me } = await mom()
    renderWith(<BugReport onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await flush()
    await pick('X13', ['a.png'])
    expect(byId('X13-photo')!.parentElement!.textContent).toContain('1/3')
    await click(byId('X13-photo-0')!)
    expect(byId('photo-view')).toBeTruthy()
    await click(byId('photo-view-close')!)
    expect(byId('photo-view')).toBeNull()
    await click(byId('X13-drop-0')!)
    expect(byId('X13-photo')!.textContent).toContain('0/3')
  })
  it('UT-X13-07: 보내는 자동 정보는 앱·화면 판 · 폰 · 시각뿐이고 건강 기록 · 약 이름 · 병 이름은 안 보냄', async () => {
    const { ctx, me } = await mom()
    renderWith(<BugReport onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await flush()
    expect(byId('X13-no-health')!.textContent).toBe('건강 기록 · 약 이름 · 병 이름은 보내지 않아요.')
    const t = document.body.textContent ?? ''
    for (const w of ['앱 · 화면 판', '폰', '보낸 시각']) expect(t).toContain(w)
    expect(t).not.toMatch(/복용|처방|진단/)
  })
})

describe('공통 "문제 알리기 ›"', () => {
  const listen = () => {
    const got: { category: string; note?: string }[] = []
    const fn = (e: Event) => got.push((e as CustomEvent).detail)
    window.addEventListener('dana:report', fn)
    return { got, off: () => window.removeEventListener('dana:report', fn) }
  }
  it('UT-ERR-01: 서버 오류 안내 아래 "문제 알리기 ›" → X13, 분류 "그 밖", 화면 ID가 내용 첫 줄', async () => {
    const { ctx, me } = await mom()
    const l = listen()
    renderWith(
      <div data-testid="screen-X3">
        <FailNote text={SERVER_FAIL} />
      </div>,
      ctx,
      me,
    )
    await flush()
    await click(await screen.findByRole('button', { name: '문제 알리기 ›' }))
    l.off()
    expect(l.got).toHaveLength(1)
    expect(l.got[0].category).toBe('other')
    expect(l.got[0].note).toBe('화면 X3에서 생긴 일:')
    cleanup()
    // X13이 그 분류를 미리 골라 열린다
    renderWith(<BugReport onBack={vi.fn()} category="other" note={l.got[0].note} sent={vi.fn()} />, ctx, me)
    await flush()
    expect(byId('X13-cat-other')!.getAttribute('aria-pressed')).toBe('true')
    expect((byId('X13-body') as HTMLTextAreaElement).value).toContain('화면 X3에서 생긴 일:')
  })
  it('UT-ERR-02: 알림 늦음 안내(SC12) 아래 "문제 알리기 ›" → X13, 분류 "약 알림" 미리 고름', async () => {
    const { selfCtx } = await import('./scenarioKit')
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC12', '알림이 늦게 올 수 있어요', 'SC12:2026-12')
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: false })
    const l = listen()
    renderWith(room(), ctx, me, me)
    await flush()
    await click(await screen.findByRole('button', { name: '문제 알리기 ›' }))
    l.off()
    expect(l.got[0].category).toBe('alarm')
    cleanup()
    renderWith(<BugReport onBack={vi.fn()} category="alarm" sent={vi.fn()} />, ctx, me)
    await flush()
    expect(byId('X13-cat-alarm')!.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('아이 폰 도움 진입점', () => {
  it('UT-X10-04: 아이 폰 화면(K4 · K10)에는 도움·문의 진입점이 없음', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom0 = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom0
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    setFor('dana.kidIntro', kid, '1')
    renderWith(<KidShell />, ctx, kid)
    await flush()
    expect(document.body.textContent).not.toMatch(/도움|문의|문제 알리기/)
    await act(async () => void fireEvent.click(screen.getByTestId('K4-settings')))
    await flush()
    expect(document.body.textContent).not.toMatch(/도움|문의|문제 알리기/)
  })
})
