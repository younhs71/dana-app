// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noteSwitches } from '../app/switches'
import { attach } from '../data/attach'
import { memoryPeople } from '../data/people'
import { joinTarget, resetReports, statusWord, untestedAndroid } from '../data/reportRoom'
import { memorySupport, serverSupport, setSupport, type NewTicket, type TicketDetail } from '../data/support'
import { noteNewNative, noteWebReady, resetUpdateNotice } from '../data/updateNotice'
import { ChatBadge } from '../screens/ChatBadge'
import { ChatList } from '../screens/ChatList'
import { ReportRoom } from '../screens/ReportRoom'
import { makeCtx, renderWith } from './render'

/** 오류 접수 방(명세 v4.122, B4 v4.119 C7 · C13 묶음, FR-COM-033 · 034) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 40)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null
const click = async (id: string) => {
  await act(async () => void fireEvent.click(byId(id)!))
  await settle()
}
const write = (text: string) => fireEvent.change(byId('C13-composer-text')!, { target: { value: text } })
const noop = () => undefined
const bug = (id: string, body: string): NewTicket => ({
  id,
  message_id: `m-${id}`,
  kind: 'bug',
  category: 'alarm',
  body,
})

async function open(s = memorySupport()) {
  setSupport(s)
  const ctx = makeCtx()
  const p = memoryPeople(ctx.store, ctx.me)
  ctx.me.id = await p.createMe({ display_name: '하늘이', birth_year: 1985, relation: 'self', phone_kind: 'own' })
  const r = renderWith(<ReportRoom onBack={noop} />, ctx, ctx.me.id)
  await settle()
  return { s, ctx, r }
}
async function pick(id: 'C13p-photo-input' | 'C13p-doc-input', files: File[]) {
  await act(async () => void fireEvent.change(byId(id)!, { target: { files } }))
  await settle()
}
const png = (name = 'a.png') => new File(['x'], name, { type: 'image/png' })

beforeEach(() => {
  localStorage.clear()
  resetReports()
  resetUpdateNotice()
})
afterEach(() => {
  cleanup()
  setSupport(memorySupport())
})

describe('C7 오류 접수 줄', () => {
  const list = <ChatList tab={noop} open={noop} family={noop} news={noop} report={noop} />
  it('UT-C13-01 스위치가 켜진 사람만 다나 소식 아래에, 최근 상태 · 번호와 안 읽은 수(탭 배지에도 더함)', async () => {
    const s = memorySupport()
    setSupport(s)
    await s.create(bug('t1', '두 번 울려요'))
    s.fix('t1', '한 번만 울리게 했어요')
    const { ctx, r } = await open(s)
    r.unmount()
    s.fix('t1', '한 번만 울리게 했어요')
    const off = renderWith(list, ctx, ctx.me.id)
    await settle()
    expect(byId('C7-report')).toBeNull()
    off.unmount()
    noteSwitches({ support: true, report_room: true })
    resetReports()
    renderWith(
      <>
        {list}
        <ChatBadge />
      </>,
      ctx,
      ctx.me.id,
    )
    await settle()
    expect(byId('C7-report')!.textContent).toMatch(/오류 접수고쳤어요 · R-\d{4}-01\d+:\d\d1$/)
    expect(byId('C7-news')!.compareDocumentPosition(byId('C7-report')!) & 4).toBe(4)
    expect(byId('tab-unread')!.textContent).toBe('1')
  })
})

describe('C13 방', () => {
  it('UT-C13-02 접수가 없으면 첫 말과 폰 정보 안내, 보내면 카드와 분류 칩, 골라도 안 골라도 됨', async () => {
    const { s } = await open()
    const create = vi.spyOn(s, 'create')
    expect(screen.getByText('폰 기종과 앱 버전이 함께 전해져요')).toBeTruthy()
    expect(byId('C13-composer-send')!.disabled).toBe(true)
    write('아침 약 알림이 두 번 울렸어요')
    await click('C13-composer-send')
    const sent = create.mock.calls[0][0]
    expect(sent).toMatchObject({ kind: 'bug', category: 'other', target_device: 'this' })
    expect(sent.device_info).toHaveProperty('app_ver')
    expect(screen.queryByText('폰 기종과 앱 버전이 함께 전해져요')).toBeNull()
    expect(byId(`C13-card-${sent.id}`)!.textContent).toContain('어디가 이상했나요? 안 골라도 돼요')
    await click('C13b-cat-alarm')
    expect((await s.room()).items[0].category).toBe('alarm')
    expect(byId('C13b-cat-alarm')).toBeNull()
  })

  it('UT-C13-03 보낸 지 10분 안이면 저절로 이어 적기, ×면 새 접수, 카드를 누르면 다시 이어 적기', async () => {
    const { s } = await open()
    write('첫 글')
    await click('C13-composer-send')
    expect(byId('C13-join')!.textContent).toMatch(/^R-\d{4}-01에 이어 적기/)
    write('저녁에도 그래요')
    await click('C13-composer-send')
    expect((await s.room()).items).toHaveLength(1)
    await click('C13-join-x')
    expect(byId('C13-join')).toBeNull()
    write('다른 일이에요')
    await click('C13-composer-send')
    const items = (await s.room()).items
    expect(items.map((t) => t.messages.length)).toEqual([2, 1])
    await act(async () => void fireEvent.click(byId(`C13-card-${items[0].id}`)!.querySelector('button')!))
    expect(byId('C13-join')!.textContent).toContain(items[0].ref_no!)
  })

  it('UT-C13-04 운영팀 말 · 고친 내용과 적용된 때, 잘 돼요는 닫고 아직 이상해요는 다시 접수', async () => {
    const s = memorySupport()
    await s.create(bug('t1', '두 번 울려요'))
    s.answer('t1', '저녁 약도 두 번 울렸나요?')
    s.fix('t1', '한 번만 울리게 했어요')
    await open(s)
    expect(byId('C13-team')!.textContent).toContain('다나 운영팀')
    expect(byId('C13c-fix')!.textContent).toMatch(/고쳤어요한 번만 울리게 했어요.*부터 적용/)
    await click('C13c-still')
    expect((await s.room()).items[0]).toMatchObject({ status: 'received' })
    expect(byId('C13c-good')).toBeNull()
    await act(async () => s.fix('t1', '소리도 고쳤어요'))
    cleanup()
    await open(s)
    await click('C13c-good')
    expect((await s.room()).items[0].status).toBe('resolved')
    expect(byId('C13c-good')).toBeNull()
  })

  it('UT-C13-05 사진과 문서를 붙이고 하나씩 빼고, 글 없이도 보냄. 못 붙이는 것은 까닭을 보임', async () => {
    const { s } = await open()
    await click('C13-composer-plus')
    expect(byId('screen-C13p')!.textContent).toContain('PDF · 한글 · 워드 · 엑셀 · 글 파일')
    await pick('C13p-photo-input', [png(), png('b.png')])
    await pick('C13p-doc-input', [new File(['%PDF-1'], '알림 기록.pdf')])
    expect(byId('C13a-tray')!.textContent).toContain('알림 기록.pdf')
    expect(byId('C13a-tray')!.textContent).toContain('3/5')
    await click('C13a-photo-0')
    expect(byId('photo-view')).toBeTruthy()
    await click('photo-view-close')
    await click('C13a-drop-0')
    await pick('C13p-doc-input', [new File(['x'], '설치.apk')])
    expect(byId('C13-note')!.textContent).toContain('파일만 붙일 수 있어요')
    await click('C13-composer-send')
    expect(byId('C13a-tray')).toBeNull()
    expect((await s.room()).items[0].files!.map((f) => f.name)).toEqual([null, '알림 기록.pdf'])
    expect(byId('C13-mine')!.querySelectorAll('img:not(.cic)')).toHaveLength(1)
  })

  it('UT-C13-06 보내지 못하면 적은 글과 붙인 것이 남고, 적던 글은 다시 열어도 남음', async () => {
    const { s, r, ctx } = await open()
    vi.spyOn(s, 'create').mockRejectedValue(new Error('413'))
    await pick('C13p-photo-input', [png()])
    write('안 보내져요')
    await click('C13-composer-send')
    expect(byId('C13-note')!.textContent).toContain('보내지 못했어요')
    expect(byId('C13a-tray')).toBeTruthy()
    r.unmount()
    renderWith(<ReportRoom onBack={noop} />, ctx, ctx.me.id)
    await settle()
    expect((byId('C13-composer-text') as unknown as HTMLTextAreaElement).value).toBe('안 보내져요')
  })

  it('UT-C13-07 보관 기간이 지난 붙인 것은 지웠다고 보임, 옛 사진(말 번호 없음)은 첫 말에', async () => {
    const s = memorySupport()
    await s.create(bug('t1', '두 번 울려요'))
    const [t] = (await s.room()).items
    const f = { id: 'f', message_id: null, name: null, mime: 'image/png', size: 1 }
    vi.spyOn(s, 'room').mockResolvedValue({
      items: [
        {
          ...t,
          files: [
            { ...f, purged: true },
            { ...f, id: 'g', purged: false, data: 'eA==' },
          ],
        },
      ],
      ok: true,
    })
    await open(s)
    expect(byId('C13-mine')!.textContent).toContain('보관 기간이 지나 지웠어요')
    expect(byId('C13-mine')!.querySelectorAll('img')).toHaveLength(1)
  })
})

describe('C13u · C13v 옛 앱 · 안드로이드 안내', () => {
  const ua = (v: number) =>
    vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(`Mozilla/5.0 (Linux; Android ${v}; SM-S906N Build/X) Chrome`)
  afterEach(() => vi.restoreAllMocks())

  it('UT-C13-08 새 앱이 있으면 최신 앱이 아니라고, 안드로이드 안내와 겹치면 옛 앱 안내만. 접수는 막지 않음', async () => {
    ua(18)
    noteNewNative({ version: 9999, name: '0.1.9999' })
    noteWebReady(true)
    await open()
    expect(byId('C13u')!.textContent).toContain('최신 앱이 아니에요')
    expect(byId('C13v')).toBeNull()
    write('그래도 적어요')
    expect(byId('C13-composer-send')!.disabled).toBe(false)
    act(() => noteNewNative(null))
    expect(byId('C13u-web')!.textContent).toContain('최신 화면이 아니에요')
    act(() => noteWebReady(false))
    expect(byId('C13v')!.textContent).toContain('안드로이드 18 · 접수는 그대로 돼요')
  })

  it('UT-C13-09 시험한 판 안이거나 판을 모르면 안내 없음', () => {
    expect(untestedAndroid({ os: 'Android 16', model: 'SM-S938N' })).toBeNull()
    expect(untestedAndroid({ os: null, model: null })).toBeNull()
    expect(untestedAndroid({ os: 'Android 10', model: 'K' })).toBeNull()
    expect(untestedAndroid({ os: 'Android 18', model: 'SM-S938N' })).toBe(18)
  })
})

describe('규칙', () => {
  const at = (min: number) => new Date(Date.UTC(2027, 0, 2, 0, min)).toISOString()
  const ticket = (id: string, status: string, ...says: ['user' | 'operator', number][]) =>
    ({
      id,
      status,
      messages: says.map(([author, m], i) => ({ id: `${id}${i}`, author, body: '', created_at: at(m) })),
    }) as unknown as TicketDetail
  it('UT-C13-10 이어 적을 접수: 운영팀이 물은 것 먼저, 그다음 10분 안, 끝난 접수는 아님', () => {
    const now = Date.parse(at(60))
    const asked = ticket('a', 'answered', ['user', 1], ['operator', 5])
    const fresh = ticket('b', 'received', ['user', 55])
    expect(joinTarget([asked, fresh], now)).toBe('a')
    expect(joinTarget([fresh], now)).toBe('b')
    expect(joinTarget([ticket('c', 'received', ['user', 40])], now)).toBeNull()
    expect(joinTarget([ticket('d', 'fixed', ['user', 58])], now)).toBeNull()
  })
  it('UT-C13-11 상태 말: 고친 기록 없이 닫히면 끝났어요', () => {
    expect(statusWord({ status: 'answered' } as never)).toBe('확인 중')
    expect(statusWord({ status: 'resolved', fixed: true } as never)).toBe('고쳤어요')
    expect(statusWord({ status: 'resolved' } as never)).toBe('끝났어요')
    expect(statusWord({ status: 'received', pending: true } as never)).toBe('연결되면 보낼게요')
  })
  it('UT-C13-12 붙이기 한도: 5개, 문서 5MB, 합계 10MB', async () => {
    const doc = (mb: number) => new File([new Uint8Array(mb * 1024 * 1024)], 'a.txt')
    expect(
      (
        await attach(
          [],
          Array.from({ length: 6 }, () => png()),
        )
      ).note,
    ).toContain('5개까지')
    expect((await attach([], [doc(6)])).note).toBe('문서는 5MB까지 붙일 수 있어요')
    const r = await attach([], [doc(4), doc(4), doc(4)])
    expect(r.list).toHaveLength(2)
    expect(r.note).toBe('모두 합쳐 10MB까지 보낼 수 있어요')
  })
})

describe('연결이 없을 때', () => {
  it('UT-C13-13 새 접수와 이어 적은 글을 폰에 두고, 연결되면 적은 차례대로 보냄', async () => {
    let online = false
    const paths: string[] = []
    const s = serverSupport((async (req: { method: string; path: string }) => {
      if (!online) throw new Error('offline')
      if (req.method === 'POST') paths.push(req.path)
      return { status: req.method === 'GET' ? 200 : 201, data: { items: [] } }
    }) as never)
    await s.create(bug('t1', '하나'))
    await s.say('t1', { id: 'm2', body: '둘' })
    const wait = await s.room()
    expect(wait.ok).toBe(false)
    expect(wait.items[0]).toMatchObject({ pending: true, ref_no: null })
    expect(wait.items[0].messages.map((m) => m.body)).toEqual(['하나', '둘'])
    online = true
    await s.flush()
    expect(paths).toEqual(['/v1/support/tickets', '/v1/support/tickets/t1/messages'])
    expect(localStorage.getItem('dana.supportQueue')).toBeNull()
  })
  it('UT-C13-14 폰에 둘 자리가 없으면 보내지 못했다고 알림(조용히 잃지 않음)', async () => {
    const s = serverSupport(async () => {
      throw new Error('offline')
    })
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    await expect(s.create(bug('t1', '하나'))).rejects.toThrow()
    full.mockRestore()
  })
})
