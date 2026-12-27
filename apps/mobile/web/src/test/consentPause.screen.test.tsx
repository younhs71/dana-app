// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { consentPause, pausedNames } from '../data/consentState'
import { newId, setHeld } from '../data/store'
import { ConsentPaused } from '../ui/ConsentPaused'
import { MoveOut } from '../screens/Transfer'
import { FamilyInvite } from '../screens/Family'
import { ConsentFlow } from '../screens/News'
import { AskNew } from '../screens/Help'
import { INVITE_ERRORS } from '../data/invites'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/**
 * 동의문구 v4.0 3장(D-1220-OVW, 희성님 12/20 '명세 보강 후 안내만 고침'): 동의를 거둔 상태의 안내.
 * 페르소나별 분기 — 환자 혼자 · 환자+보호자(환자 폰 / 보호자 폰) · 보호자만(가상 환자) · 아이(보호자가 관리) — 와
 * 동의가 살아 있는 단독 폰에는 아무것도 더 안 보이는지(회귀)를 함께 본다.
 */
const flush = (ms = 80) => act(async () => void (await settle(ms)))
afterEach(() => setHeld(0))

const consent = (ctx: Ctx, person: string, by: string, kind: string, granted: boolean, at: string) =>
  ctx.store.write('consent', {
    id: newId(),
    person_id: person,
    given_by: by,
    kind,
    granted,
    method: 'screen_check',
    text_version: 'dana-1.0-2026-12-06',
    at,
  })
const agreeAll = async (ctx: Ctx, person: string, by: string) => {
  for (const k of ['share', 'sensitive', 'overseas']) await consent(ctx, person, by, k, true, '2026-12-01T00:00:00Z')
}
/** 보호자 폰: 보호자 본인(me) + 환자 사람 줄 + 관계 */
async function guardianCtx(patientBy: 'patient' | 'guardian') {
  const { ctx, me } = await selfCtx(1975, '엄마')
  const kid = newId()
  await ctx.store.write('person', { id: kid, display_name: '하늘이', birth_year: 1990, phone_kind: 'own' })
  await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission: 'manage' })
  const by = patientBy === 'patient' ? kid : me
  await agreeAll(ctx, kid, by)
  return { ctx, me, kid, by }
}

describe('동의 거둠 상태 계산(서버 consent_ok와 같은 줄)', () => {
  it('UT-OVW-01: 거둔 줄이 있을 때만 멈춤 · 줄이 없거나 모두 동의면 안내 없음 · 마지막 줄만 봄', () => {
    expect(consentPause([]).stopped).toBe(false)
    const row = (kind: string, granted: boolean, at: string) => ({ id: newId(), kind, granted, at, given_by: 'p' })
    expect(consentPause([row('sensitive', true, '1'), row('overseas', true, '1')]).stopped).toBe(false)
    const p = consentPause([row('overseas', true, '1'), row('overseas', false, '2'), row('sensitive', true, '1')])
    expect(p).toMatchObject({ stopped: true, kinds: ['overseas'], at: '2', by: 'p' })
    expect(consentPause([row('overseas', false, '1'), row('overseas', true, '2')]).stopped).toBe(false)
    expect(pausedNames(['sensitive', 'overseas'])).toBe('① 건강 정보 · ② 국외 이전')
  })
})

describe('H1 · C7 · GM2 안내 한 줄(페르소나별)', () => {
  it('UT-OVW-02: 환자 혼자 — 동의가 살아 있으면 안내 없음(단독 회귀)', async () => {
    const { ctx, me } = await selfCtx()
    await agreeAll(ctx, me, me)
    renderWith(<ConsentPaused person={me} testid="H1-paused" />, ctx, me, me)
    await flush()
    expect(screen.queryByTestId('H1-paused')).toBeNull()
  })
  it("UT-OVW-03: 환자 혼자 — ② 거둠이면 '새 기록은 이 폰에만' + 다시 동의하는 곳(연결 없는 폰도)", async () => {
    const { ctx, me } = await selfCtx()
    await agreeAll(ctx, me, me)
    await consent(ctx, me, me, 'overseas', false, '2026-12-20T01:00:00Z')
    renderWith(<ConsentPaused person={me} testid="H1-paused" />, ctx, me, me)
    await flush()
    const t = screen.getByTestId('H1-paused').textContent ?? ''
    expect(t).toContain('동의를 취소해서 새 기록은 이 폰에만 남아요')
    expect(t).toContain('더보기 › 프로필 › 동의')
  })
  it("UT-OVW-04: '혼자만 볼게요'(거절 줄)에 보관한 줄이 있으면 개수", async () => {
    const { ctx, me } = await selfCtx()
    for (const k of ['share', 'sensitive', 'overseas']) await consent(ctx, me, me, k, false, '2026-12-20T00:00:00Z')
    setHeld(3)
    renderWith(<ConsentPaused person={me} testid="C7-held" />, ctx, me, me)
    await flush()
    expect(screen.getByTestId('C7-held').textContent).toContain('이 폰에만 있는 기록이 3개 있어요')
  })
  it("UT-OVW-05: 보호자 폰 — 환자가 거두면 '○○ 님이 기록 나눔을 멈췄어요(날짜)' · 새 기록 · 알림 안 옴", async () => {
    const { ctx, me, kid } = await guardianCtx('patient')
    await consent(ctx, kid, kid, 'overseas', false, '2026-12-20T03:00:00Z')
    renderWith(<ConsentPaused person={kid} testid="GM2-paused" />, ctx, me, kid)
    await flush()
    const t = screen.getByTestId('GM2-paused').textContent ?? ''
    expect(t).toMatch(/하늘이 님이 기록 나눔을 멈췄어요\(12월 20일\)/)
    expect(t).toContain('새 기록과 보호자 알림이 오지 않아요')
  })
  it('UT-OVW-06: 보호자 폰 — 환자 동의가 살아 있으면 안내 없음', async () => {
    const { ctx, me, kid } = await guardianCtx('patient')
    renderWith(<ConsentPaused person={kid} testid="GM2-paused" />, ctx, me, kid)
    await flush()
    expect(screen.queryByTestId('GM2-paused')).toBeNull()
  })
  it("UT-OVW-07: 보호자만 가입(가상 환자) · 아이 — 보호자가 거뒀으면 '이 폰에만' 안내(나눔 멈춤 아님)", async () => {
    const { ctx, me, kid } = await guardianCtx('guardian')
    await consent(ctx, kid, me, 'sensitive', false, '2026-12-20T03:00:00Z')
    renderWith(<ConsentPaused person={kid} testid="H1-paused" />, ctx, me, kid)
    await flush()
    const t = screen.getByTestId('H1-paused').textContent ?? ''
    expect(t).toContain('동의를 취소해서 새 기록은 이 폰에만 남아요')
    expect(t).not.toContain('멈췄어요')
  })
})

describe('R-1226-01: 안내 줄을 누르면 그 사람의 동의 다시 보기로(페르소나별)', () => {
  const draw = async (ctx: Ctx, me: string, person: string) => {
    const open = vi.fn()
    renderWith(<ConsentPaused person={person} testid="C7-held" open={open} />, ctx, me, person)
    await flush()
    return open
  }
  it('환자 혼자(동의한 적 없음 · 거둠): 줄 전체가 버튼 → 내 동의', async () => {
    const { ctx, me } = await selfCtx()
    for (const k of ['share', 'sensitive', 'overseas']) await consent(ctx, me, me, k, false, '2026-12-20T00:00:00Z')
    const open = await draw(ctx, me, me)
    fireEvent.click(screen.getByRole('button', { name: /새 기록은 이 폰에만 남아요.*동의하면 서버에 올라가요/ }))
    expect(open).toHaveBeenCalledWith(me)
  })
  it('보호자만(가상 환자) · 아이: 보호자가 거뒀으면 그 사람의 동의로', async () => {
    const { ctx, me, kid } = await guardianCtx('guardian')
    await consent(ctx, kid, me, 'sensitive', false, '2026-12-20T03:00:00Z')
    const open = await draw(ctx, me, kid)
    fireEvent.click(screen.getByRole('button', { name: /이 폰에만 남아요/ }))
    expect(open).toHaveBeenCalledWith(kid)
  })
  it("환자가 직접 거둔 보호자 폰: '멈췄어요' 줄은 누르지 않는 글", async () => {
    const { ctx, me, kid } = await guardianCtx('patient')
    await consent(ctx, kid, kid, 'overseas', false, '2026-12-20T03:00:00Z')
    await draw(ctx, me, kid)
    expect(screen.getByTestId('C7-held').textContent).toContain('멈췄어요')
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('동의를 바꿀 수 없는 보호자(보기만): 글만', async () => {
    const { ctx, me } = await selfCtx(1975, '엄마')
    const kid = newId()
    await ctx.store.write('person', { id: kid, display_name: '하늘이', birth_year: 1990, phone_kind: 'own' })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission: 'view' })
    await consent(ctx, kid, me, 'sensitive', false, '2026-12-20T03:00:00Z')
    await draw(ctx, me, kid)
    expect(screen.getByTestId('C7-held').textContent).toContain('이 폰에만 남아요')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('서버가 필요한 곳의 안내', () => {
  const draw = async (ctx: Ctx, me: string) => {
    ctx.store.sync = async () => true
    const r = renderWith(<MoveOut onBack={vi.fn()} />, ctx, me, me)
    await flush(120)
    return r
  }
  it('UT-OVW-08: X7t 새 폰 옮기기 — 거둔 상태면 폰에만 있는 기록은 옮겨지지 않는다는 경고, 동의 중이면 없음', async () => {
    const a = await selfCtx()
    await agreeAll(a.ctx, a.me, a.me)
    const r = await draw(a.ctx, a.me)
    expect(screen.queryByTestId('X7t-held')).toBeNull()
    r.unmount()
    const b = await selfCtx()
    await agreeAll(b.ctx, b.me, b.me)
    await consent(b.ctx, b.me, b.me, 'overseas', false, '2026-12-20T01:00:00Z')
    setHeld(2)
    await draw(b.ctx, b.me)
    const t = screen.getByTestId('X7t-held').textContent ?? ''
    expect(t).toContain('이 폰에만 있는 기록 2개는 서버에 없어 새 폰으로 옮겨지지 않아요')
  })
  it('UT-OVW-09: F2 — 다시 필요한 동의는 ④와 함께 목록으로, [모두 동의]를 눌러야 초대가 나감', async () => {
    const { ctx, me } = await selfCtx()
    await agreeAll(ctx, me, me)
    await consent(ctx, me, me, 'sensitive', false, '2026-12-20T01:00:00Z')
    await consent(ctx, me, me, 'overseas', false, '2026-12-20T01:00:00Z')
    renderWith(<FamilyInvite onBack={vi.fn()} />, ctx, me, me)
    await flush()
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '엄마' })))
    // 목록: 필요한 항목 + '엄마와 기록 나누기', 따로 있던 ④ 칸은 없고 '거둔'이라는 말도 없다
    expect(screen.getByTestId('F2-agree-row-sensitive').textContent).toContain('민감정보')
    expect(screen.getByTestId('F2-agree-row-overseas').textContent).toContain('기록 보관 서버(국외)')
    expect(screen.getByTestId('F2-agree-row-guardian').textContent).toContain('엄마와 기록 나누기')
    expect(screen.queryByTestId('F2-agree-row-share')).toBeNull()
    expect(screen.queryByTestId('F2-agree-share')).toBeNull()
    expect(document.body.textContent).not.toMatch(/거[두둔뒀둠]/)
    expect(screen.getByTestId('F2-agree-all').getAttribute('aria-pressed')).toBe('false')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '건강 정보 수집·이용 전문 보기' })))
    expect(screen.getByRole('button', { name: '건강 정보 수집·이용 전문 보기' }).textContent).toBe('접기')
    const other = () => screen.getByTestId('F2-other')
    await act(async () => void fireEvent.click(other()))
    await flush()
    expect(screen.getAllByText('모두 동의하면 켜져요', { exact: false }).length).toBeGreaterThan(0)
    const last = async (kind: string) => (await ctx.store.select('consent', { person_id: me, kind }, 'at')).at(-1)
    expect(Boolean((await last('overseas'))!.granted)).toBe(false)
    await act(async () => void fireEvent.click(screen.getByTestId('F2-agree-all')))
    await act(async () => void fireEvent.click(other()))
    await flush()
    for (const k of ['sensitive', 'overseas', 'share_guardian']) expect(Boolean((await last(k))!.granted)).toBe(true)
  })
  it('UT-OVW-09b: 거둔 적 없으면 목록 없이 ④ 한 칸', async () => {
    const { ctx, me } = await selfCtx()
    await agreeAll(ctx, me, me)
    renderWith(<FamilyInvite onBack={vi.fn()} />, ctx, me, me)
    await flush()
    expect(screen.queryByTestId('F2-agree-all')).toBeNull()
    expect(screen.getByTestId('F2-agree-share')).toBeTruthy()
  })
  it('UT-OVW-10: X12a 문의 — 거둔 상태면 문의는 서버에 보관된다는 한 줄, 동의 중이면 없음', async () => {
    const a = await selfCtx()
    await agreeAll(a.ctx, a.me, a.me)
    const r = renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, a.ctx, a.me, a.me)
    await flush()
    expect(screen.queryByTestId('X12a-server')).toBeNull()
    r.unmount()
    const b = await selfCtx()
    await consent(b.ctx, b.me, b.me, 'overseas', false, '2026-12-20T01:00:00Z')
    renderWith(<AskNew onBack={vi.fn()} sent={vi.fn()} />, b.ctx, b.me, b.me)
    await flush()
    expect(screen.getByTestId('X12a-server')).toBeTruthy()
  })
  it("UT-OVW-11: 보호자 쪽 FAM0010 문구는 '④'가 아니라 기록 나눔 동의 + 다시 동의하는 곳", () => {
    expect(INVITE_ERRORS.FAM0010).toContain('환자 동의가 필요해서')
    expect(INVITE_ERRORS.FAM0010).not.toContain('④')
  })
})

describe('X14c 새 문구 동의가 거둔 동의를 되살리지 않음(G-4)', () => {
  const doc = { kind: 'privacy' as const, title: '개인정보 처리방침', version: '1.3', effective: '', changes: 'a — b' }
  it('UT-OVW-12: ② 거둔 사람이 새 문구에 동의해도 ①만 새 판으로, ②는 거둔 채', async () => {
    const { ctx, me } = await selfCtx()
    await agreeAll(ctx, me, me)
    await consent(ctx, me, me, 'overseas', false, '2026-12-20T01:00:00Z')
    renderWith(<ConsentFlow doc={doc} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    fireEvent.click(screen.getByTestId('X14c-check'))
    fireEvent.click(screen.getByTestId('X14c-agree'))
    await flush(120)
    const rows = await ctx.store.select('consent', { person_id: me })
    expect(rows.some((r) => r.kind === 'sensitive' && r.text_version === '1.3' && r.granted)).toBe(true)
    expect(rows.some((r) => r.kind === 'overseas' && r.text_version === '1.3')).toBe(false)
    expect(consentPause(rows).kinds).toEqual(['overseas'])
  })
})
