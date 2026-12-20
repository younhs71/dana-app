// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import {
  deviceFromUa,
  hasPrivateWord,
  memorySupport,
  searchFaq,
  serverSupport,
  setSupport,
  type NewTicket,
} from '../data/support'
import { AskList, AskNew, AskView, BugDone, BugReport, FailNote, FaqList, FaqView, SERVER_FAIL } from '../screens/Help'
import { More } from '../screens/More'
import { OFF, makeCtx, renderWith } from './render'

/** 도움·문의(FR-COM-004~008, B4 v0.82 X1 · X10~X13a) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null

async function mom(opts: { kid?: boolean } = {}) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  if (opts.kid)
    await people.createOther({ display_name: '하늘', birth_year: 2016, relation: 'child', phone_kind: 'child' })
  return { ctx, me }
}

afterEach(() => setSupport(memorySupport()))

const more = () => ({
  tab: vi.fn(),
  lifeTime: vi.fn(),
  places: vi.fn(),
  records: vi.fn(),
  invite: vi.fn(),
  visit: vi.fn(),
  alarm: vi.fn(),
  info: vi.fn(),
  display: vi.fn(),
})

describe('X1 · 원격 스위치', () => {
  it('UT-X1-20 켜지면 더보기 맨 아래 도움·문의 + 답 온 수, 꺼지면(파일럿) 없음', async () => {
    const s = memorySupport()
    setSupport(s)
    const t = await s.create({ id: 't1', message_id: 'm1', kind: 'question', category: 'use', body: '소리 바꾸기' })
    s.answer(t.id, '더보기 › 알림에서 바꿔요')
    const { ctx, me } = await mom()
    const help = vi.fn()
    const r = renderWith(<More {...more()} help={help} />, ctx, me)
    await settle()
    expect(byId('X1-help-new')!.textContent).toContain('답 1')
    fireEvent.click(byId('X1-help')!)
    expect(help).toHaveBeenCalled()
    r.unmount()
    setSupport(memorySupport({ enabled: false }))
    renderWith(<More {...more()} help={help} />, ctx, me)
    await settle()
    expect(byId('X1-help')).toBeNull()
  })
})

describe('X11 · X11a 자주 묻는 질문', () => {
  it('UT-X11-01 UT-X11-05 분류 칩 · 낱말 찾기(폰 안) · 도움이 됐어요 · 오류 신고로(분류 미리)', async () => {
    const { ctx, me } = await mom()
    const open = vi.fn()
    const r = renderWith(<FaqList onBack={vi.fn()} open={open} ask={vi.fn()} />, ctx, me)
    await settle()
    expect(document.querySelectorAll('[data-testid^="X11-item-"]').length).toBe(6)
    fireEvent.click(byId('X11-cat-alarm')!)
    expect(byId('X11-cat-alarm')!.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('[data-testid^="X11-item-"]').length).toBe(1)
    fireEvent.click(byId('X11-cat-all')!)
    fireEvent.change(byId('X11-search')!, { target: { value: '의사' } })
    expect(byId('X11-item-show-doctor')).not.toBeNull()
    expect(document.querySelectorAll('[data-testid^="X11-item-"]').length).toBe(1)
    r.unmount()
    const bug = vi.fn()
    renderWith(<FaqView id="alarm-silent" onBack={vi.fn()} alarm={vi.fn()} ask={vi.fn()} bug={bug} />, ctx, me)
    await settle()
    expect(byId('X11a-answer')!.textContent).toContain('배터리 제한 풀기')
    fireEvent.click(byId('X11a-helpful')!)
    expect(byId('X11a-voted')).not.toBeNull()
    expect(byId('X11a-bug')!.textContent).toContain('설정해도 안 울려요')
    fireEvent.click(byId('X11a-bug')!)
    expect(bug).toHaveBeenCalledWith('alarm')
  })
})

describe('X12 · X12a · X12b 묻고 답하기', () => {
  it('UT-X12-06 UT-X12-07 UT-X12-08 분류 · 내용 없으면 보내기 꺼짐, 이름 낱말이면 한 줄, 보내면 목록 → 답 → 해결됐어요', async () => {
    const s = memorySupport()
    setSupport(s)
    const { ctx, me } = await mom()
    const sent = vi.fn()
    const r = renderWith(<AskNew onBack={vi.fn()} sent={sent} />, ctx, me)
    await settle()
    expect(byId('X12a-medical')!.textContent).toContain('의료진과 상담')
    expect(byId('X12a-send')!.matches(OFF)).toBe(true)
    fireEvent.click(byId('X12a-cat-alarm')!)
    fireEvent.change(byId('X12a-body')!, { target: { value: '엄마 폰 알림 소리를 줄이고 싶어요' } })
    expect(byId('X12a-private')!.textContent).toContain('꼭 필요할 때만 적어요')
    expect(byId('X12a-send')!.disabled).toBe(false)
    fireEvent.change(byId('X12a-title')!, { target: { value: '알림 소리' } })
    fireEvent.click(byId('X12a-send')!)
    await settle()
    const t = sent.mock.calls[0][0]
    expect(t.ref_no).toMatch(/^Q-\d{4}-01$/)
    r.unmount()

    const open = vi.fn()
    const l = renderWith(<AskList onBack={vi.fn()} open={open} newAsk={vi.fn()} newBug={vi.fn()} />, ctx, me)
    await settle()
    expect(byId('X12-tab-question')!.textContent).toBe('문의 1')
    expect(byId(`X12-item-${t.id}`)!.textContent).toContain('받음')
    l.unmount()

    s.answer(t.id, '더보기 › 알림 › 소리에서 조용한 알림을 골라요')
    const v = renderWith(<AskView id={t.id} onBack={vi.fn()} alarm={vi.fn()} />, ctx, me)
    await settle()
    expect(byId('X12b-msg-operator')!.textContent).toContain('다나 운영팀')
    expect(byId('X12b-status')!.textContent).toBe('답이 왔어요')
    fireEvent.click(byId('X12b-more')!)
    fireEvent.change(byId('X12b-body')!, { target: { value: '아이 폰도 같나요?' } })
    fireEvent.click(byId('X12b-more-send')!)
    await settle()
    expect(byId('X12b-status')!.textContent).toBe('받음')
    fireEvent.click(byId('X12b-resolve')!)
    await settle()
    v.unmount()
    expect((await s.list()).items[0].status).toBe('resolved')
  })
})

describe('X12b 처리 내용', () => {
  it('고친 내용 · 일시 · 판을 신고한 사람에게 보임(PR 번호 없음)', async () => {
    const s = memorySupport()
    setSupport(s)
    const { ctx, me } = await mom()
    const t = await s.create({ kind: 'bug', category: 'screen', title: '', body: '화면이 깨져요' } as never)
    const base = await s.get(t.id)
    vi.spyOn(s, 'get').mockResolvedValue({
      ...base!,
      status: 'fixed',
      fixes: [{ summary: '며칠분 칸 숫자만', fixed_at: '2026-12-20T03:10:00+09:00', deploy_ver: '712' }],
    })
    renderWith(<AskView id={t.id} onBack={vi.fn()} alarm={vi.fn()} />, ctx, me)
    await settle()
    expect(byId('X12b-fix-0')!.textContent).toContain('며칠분 칸 숫자만')
    expect(byId('X12b-fix-0')!.textContent).toContain('712판')
  })
})

describe('X13 · X13a 오류 신고', () => {
  it('UT-X13-02 UT-X13-03 UT-X13-05 어느 폰은 아이 폰이 있을 때만, 끈 정보는 비워 보냄, 접수 번호 · 상태 3단계', async () => {
    const s = memorySupport()
    const create = vi.spyOn(s, 'create')
    setSupport(s)
    const { ctx, me } = await mom({ kid: true })
    const sent = vi.fn()
    renderWith(<BugReport onBack={vi.fn()} category="alarm" sent={sent} />, ctx, me)
    await settle()
    expect(byId('X13-cat-alarm')!.getAttribute('aria-pressed')).toBe('true')
    expect(byId('X13-device-child')!.textContent).toBe('하늘 폰')
    expect(byId('X13-no-health')!.textContent).toContain('보내지 않아요')
    fireEvent.click(byId('X13-device-child')!)
    fireEvent.click(byId('X13-info-device')!)
    expect(byId('X13-info-device')!.getAttribute('aria-checked')).toBe('false')
    fireEvent.change(byId('X13-body')!, { target: { value: '아침 8:00 알림이 안 울렸어요' } })
    fireEvent.click(byId('X13-send')!)
    await settle()
    const arg = create.mock.calls[0][0] as NewTicket
    expect(arg.kind).toBe('bug')
    expect(arg.target_device).toBe('child')
    expect(arg.device_info!.model).toBeNull()
    expect(arg.device_info!.os).toBeNull()
    expect(Object.keys(arg.device_info!).sort()).toEqual(['app_ver', 'model', 'os', 'sent_at', 'web_ver'])
    const t = sent.mock.calls[0][0]
    renderWith(<BugDone ticket={t} onOk={vi.fn()} list={vi.fn()} />, ctx, me)
    await settle()
    expect(byId('X13a-ref')!.textContent).toMatch(/^R-\d{4}-01$/)
    expect(screen.getByText('약 알림 문제는 바로 확인해요')).toBeTruthy()
  })

  it('아이 폰이 없으면 어느 폰 칩이 없다', async () => {
    const { ctx, me } = await mom()
    renderWith(<BugReport onBack={vi.fn()} sent={vi.fn()} />, ctx, me)
    await settle()
    expect(byId('X13-device-this')).toBeNull()
    expect(byId('X13-send')!.matches(OFF)).toBe(true)
  })
})

describe('문제 알리기 진입점', () => {
  it('서버 오류 안내 아래에만 문제 알리기 › → dana:report(분류 그 밖)', async () => {
    const { ctx, me } = await mom()
    const got = vi.fn()
    window.addEventListener('dana:report', (e) => got((e as CustomEvent).detail))
    const r = renderWith(<FailNote text="인터넷에 연결되면 다시 눌러 주세요" />, ctx, me)
    await settle()
    expect(document.querySelector('[data-testid$="report"]')).toBeNull()
    r.unmount()
    renderWith(<FailNote text={SERVER_FAIL} />, ctx, me)
    await settle()
    const link = document.querySelector('[data-testid$="report"]') as HTMLButtonElement
    expect(link.textContent).toBe('문제 알리기 ›')
    fireEvent.click(link)
    expect(got.mock.calls[0][0].category).toBe('other')
  })
})

describe('data/support', () => {
  it('낱말 찾기 · 이름 낱말 · 기종', () => {
    const items = [
      { id: 'a', category: 'alarm', question: '약 알림이 안 울려요', answer: '배터리', order: 2 },
      { id: 'b', category: 'start', question: '처음', answer: '시작', order: 1, published: false },
    ]
    expect(searchFaq(items, '알림 배터리', null).map((f) => f.id)).toEqual(['a'])
    expect(searchFaq(items, '', 'start')).toEqual([])
    expect(hasPrivateWord('하늘이 알림', ['하늘'])).toBe(true)
    expect(hasPrivateWord('알림', ['하'])).toBe(false)
    expect(
      deviceFromUa('Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 Chrome/120 Mobile'),
    ).toEqual({ os: 'Android 14', model: 'Pixel 7' })
  })

  it('UT-X13-08 IT-Q-004E 연결이 없으면 폰에 두고(연결되면 보낼게요) 다음에 보낸다 · 스위치는 받은 값', async () => {
    let online = false
    const sentBodies: unknown[] = []
    const call = vi.fn(async (req: { method: string; path: string; body?: unknown }) => {
      if (req.path === '/v1/app/version') return { status: 200, data: { switches: { support: false } } }
      if (!online) throw new Error('연결 없음')
      if (req.method === 'POST' && req.path === '/v1/support/tickets') {
        sentBodies.push(req.body)
        return { status: 201, data: { ...(req.body as object), status: 'received', ref_no: 'Q-1207-01' } }
      }
      if (req.path === '/v1/support/tickets') return { status: 200, data: { items: [], new_answers: 0 } }
      return { status: 404, data: null }
    })
    const s = serverSupport(call as never)
    expect(await s.enabled()).toBe(false)
    const t = await s.create({ id: 'q1', message_id: 'm1', kind: 'question', category: 'use', body: '소리' })
    expect(t.pending).toBe(true)
    expect((await s.list()).items.map((x) => x.id)).toEqual(['q1'])
    online = true
    await s.flush()
    expect(sentBodies.length).toBe(1)
    expect(localStorage.getItem('dana.supportQueue')).toBeNull()
  })
})
