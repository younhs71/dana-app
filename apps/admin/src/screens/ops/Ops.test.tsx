// @vitest-environment jsdom
// AT-ADM-N10 · N11 · N12 · N13 · N14 · AUDIT(화면 쪽): 문서 판 · 크레딧 입력 · 메시지 · 중요 공지 확인 · 배너 저장
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fx from '../../../tests/fixtures/ops.json'
import { Shell } from '../../shell/Shell'

const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

type Call = { url: string; method: string; body: Record<string, unknown> | null }

function server(over: (c: Call) => Promise<Response> | undefined = () => undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input)
    const c = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null }
    calls.push(c)
    const o = over(c)
    if (o) return o
    if (url === '/admin/api/me') return reply({ alias: '운영자 A', role: 'ops', role_word: '기술운영' })
    if (url === '/admin/api/policy-docs') return reply(fx.docs)
    if (url.startsWith('/admin/api/audit')) return reply(fx.audit)
    if (url === '/admin/api/config') return reply(fx.config)
    if (url === '/admin/api/messages') return reply(fx.messages)
    if (url === '/admin/api/notices') return reply(fx.notices)
    if (url === '/admin/api/banners') return reply(fx.banners)
    return reply({})
  })
  return calls
}

const at = (path: string) => window.history.replaceState(null, '', path)

describe('A6 감사 · 공지 · 설정 · 배너 화면', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('⑩ 문서 판: 표 · 동의 문구 사람 수 · 감사 이력으로', async () => {
    server()
    at('/audit')
    render(<Shell />)
    expect(await screen.findByText('3 보관 · 지우기(문의 1년) · 5 국외 이전')).toBeTruthy()
    expect(screen.getByText('동의 41명')).toBeTruthy()
    fireEvent.click(screen.getByText('감사 이력 ›'))
    expect(await screen.findByText('관리자 조치 · 4건')).toBeTruthy()
    expect(screen.getByText('D-7KQ2').getAttribute('href')).toBe('/audit/devices/D-7KQ2')
  })

  it('지운 사람: 때 · 폰 · 방법만, 되살리기 없음', async () => {
    server((c) =>
      c.url === '/admin/api/erased'
        ? reply({
            items: [
              {
                person: 'P-7KQ',
                device: 'D-3MP8',
                method: 'self',
                method_word: '스스로',
                erased_at: '2026-12-27T01:00:00Z',
                purge_after: '2027-01-26T01:00:00Z',
                purged_at: null,
              },
              {
                person: 'P-2AB',
                device: null,
                method: 'idle',
                method_word: '오래 안 씀',
                erased_at: '2026-11-01T01:00:00Z',
                purge_after: '2026-12-01T01:00:00Z',
                purged_at: '2026-12-01T01:05:00Z',
              },
            ],
          })
        : undefined,
    )
    at('/audit')
    render(<Shell />)
    fireEvent.click(await screen.findByText('지운 사람 ›'))
    expect(await screen.findByText('지운 사람 · 2명')).toBeTruthy()
    const panel = within(screen.getByRole('region', { name: '지운 사람' }))
    expect(panel.getByText('스스로')).toBeTruthy()
    expect(panel.getByText('D-3MP8')).toBeTruthy()
    expect(panel.getByText('오래 안 씀')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /되살/ })).toBeNull()
  })

  it('감사 이력: 조치 거르기는 서버에 묻는다', async () => {
    const calls = server()
    at('/audit/log')
    render(<Shell />)
    await screen.findByText('관리자 조치 · 4건')
    fireEvent.change(screen.getByLabelText('조치'), { target: { value: 'device_revoke' } })
    await waitFor(() => expect(calls.some((c) => c.url.includes('action=device_revoke'))).toBe(true))
  })

  it('⑪ 크레딧 잔액 넣기 → 서버로 · 지금 값 바뀜', async () => {
    const calls = server((c) =>
      c.url === '/admin/api/config/credit'
        ? reply({ credit: { amount: 79.5, on: '2026-12-10', source: 'admin' }, credit_by: '운영자 A' })
        : undefined,
    )
    at('/config')
    render(<Shell />)
    fireEvent.change(await screen.findByLabelText('잔액(USD)'), { target: { value: '79.5' } })
    fireEvent.change(screen.getByLabelText('기준일'), { target: { value: '2026-12-10' } })
    fireEvent.click(screen.getByRole('button', { name: '넣기' }))
    expect(await screen.findByText(/크레딧 잔액을 넣었어요/)).toBeTruthy()
    const sent = calls.find((c) => c.url === '/admin/api/config/credit')!
    expect(sent.body).toMatchObject({ amount: 79.5, on: '2026-12-10' })
    expect(screen.getByText(/지금 \$79.5 · 기준일 2026-12-10/)).toBeTruthy()
  })

  it('⑪ 앱이 쓰는 코드: 한글 메타 고치기 → 저장 전 확인 → 확인하고 저장', async () => {
    let n = 0
    const calls = server((c) => {
      if (c.url === '/admin/api/config/codes/dose_occurrence.status/taken' && c.method === 'PUT') {
        n += 1
        return c.body?.confirm
          ? reply({ codes: fx.config.codes })
          : reply({ code: 'ADM0081', message: '확인', before: '먹었어요', after: '먹음' }, 409)
      }
      return undefined
    })
    at('/config')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: /복용 기록 · 상태/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'dose_occurrence.status taken 고치기' }))
    fireEvent.change(screen.getByLabelText('한글 이름'), { target: { value: '먹음' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/한글 이름 '먹었어요' → '먹음'/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '숨기기(사용 안 함)' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '확인하고 저장' }))
    expect(await screen.findByText('먹었어요(taken) 한글 메타를 고쳤어요.')).toBeTruthy()
    expect(n).toBe(2)
    expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toMatchObject({ name_ko: '먹음', confirm: true })
  })

  it('⑪ 새 값 예약 등록 · 예약 값 숨기기', async () => {
    const calls = server((c) =>
      c.url.startsWith('/admin/api/config/codes/health_log.kind') && c.method === 'POST'
        ? reply({ codes: fx.config.codes })
        : undefined,
    )
    at('/config')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: /건강 기록 · 종류/ }))
    fireEvent.click(screen.getByRole('button', { name: '+ 새 코드' }))
    fireEvent.change(screen.getByLabelText('값(영문 · 숫자 · _)'), { target: { value: 'pulse' } })
    fireEvent.change(screen.getByLabelText('한글 이름'), { target: { value: '맥박' } })
    fireEvent.click(screen.getByRole('button', { name: '예약으로 등록' }))
    expect(await screen.findByText(/pulse를 예약으로 등록했어요/)).toBeTruthy()
    expect(calls.find((c) => c.url === '/admin/api/config/codes/health_log.kind')!.body).toMatchObject({
      code: 'pulse',
      name_ko: '맥박',
    })
    fireEvent.click(screen.getByRole('button', { name: 'health_log.kind mood 고치기' }))
    fireEvent.click(screen.getByRole('button', { name: '숨기기(사용 안 함)' }))
    expect(await screen.findByText(/mood를 숨겼어요/)).toBeTruthy()
    expect(calls.some((c) => c.url === '/admin/api/config/codes/health_log.kind/mood/hide')).toBe(true)
  })

  it('⑪ 서버 설정값: 숫자 바꾸면 바뀌는 값 확인 뒤 저장', async () => {
    const calls = server((c) => {
      if (c.url === '/admin/api/config/settings/invite') {
        return c.body?.confirm
          ? reply({ settings: fx.config.settings })
          : reply(
              {
                code: 'ADM0081',
                message: '확인',
                changes: [{ key: 'invite_link_days', label: '초대 링크 유효', unit: '일', before: 7, after: 3 }],
              },
              409,
            )
      }
      return undefined
    })
    at('/config')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: '펴기' }))
    await screen.findByText('초대 링크 · 코드')
    fireEvent.click(screen.getAllByRole('button', { name: '고치기' })[0])
    fireEvent.change(screen.getByLabelText(/초대 링크 유효\(일\)/), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('초대 링크 유효: 7일 → 3일')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '확인하고 저장' }))
    expect(await screen.findByText(/서버 값은 다음 초대/)).toBeTruthy()
    expect(calls.filter((c) => c.url === '/admin/api/config/settings/invite').at(-1)!.body).toMatchObject({
      values: { invite_link_days: 3, invite_code_minutes: 10 },
      confirm: true,
    })
  })

  it('⑪ 목록 설정값(S3 미루기 선택지): 개수 · 겹침 검사, 작은 것부터 보냄', async () => {
    const calls = server((c) => {
      if (c.url === '/admin/api/config/settings/reask') {
        return c.body?.confirm
          ? reply({ settings: fx.config.settings })
          : reply(
              {
                code: 'ADM0081',
                message: '확인',
                changes: [
                  {
                    key: 'snooze_choices',
                    label: '미루기 선택지',
                    unit: '분 목록',
                    before: '10 · 20 · 30 · 60',
                    after: '15 · 30 · 45',
                  },
                ],
              },
              409,
            )
      }
      return undefined
    })
    at('/config')
    render(<Shell />)
    fireEvent.click(await screen.findByRole('button', { name: '펴기' }))
    await screen.findByText('미루기 · 다시 묻는 간격 선택지')
    expect(screen.getByText('앱이 받아 씀 · 여기서 바꿈')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: '고치기' })[2])
    const box = screen.getByLabelText(/미루기 선택지\(분 목록\)/) as HTMLInputElement
    expect(box.value).toBe('10, 20, 30, 60')
    fireEvent.change(box, { target: { value: '30, 30' } })
    expect(screen.getByRole('alert').textContent).toContain('겹치지 않게')
    fireEvent.change(box, { target: { value: '45, 15, 30' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/10 · 20 · 30 · 60.*15 · 30 · 45/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '확인하고 저장' }))
    expect(await screen.findByText(/앱은 다음 판 확인 때부터/)).toBeTruthy()
    expect(calls.filter((c) => c.url === '/admin/api/config/settings/reask').at(-1)!.body).toMatchObject({
      values: { snooze_choices: [15, 30, 45] },
      confirm: true,
    })
  })

  it('⑫ 메시지: 새 코드 꼬리표 · 7일 건수', async () => {
    server()
    at('/messages')
    render(<Shell />)
    expect(await screen.findByText('새로 · F-03')).toBeTruthy()
    expect(screen.getByText(/서버 오류\(5xx\)는 따로 7일 0건/)).toBeTruthy()
  })

  it('⑬ 중요 공지: 409 확인 → 알림 보내고 게시(confirm)', async () => {
    let first = true
    const calls = server((c) => {
      if (c.url === '/admin/api/notices' && c.method === 'POST') {
        if (first) {
          first = false
          return reply({ code: 'ADM0062', message: '확인', audience: 41, week_news: 1, week_limit: 1 }, 409)
        }
        return reply({ ...fx.notices.items[0], id: 'n-x', signal: { sent: 3, failed: 0 }, week_warn: true })
      }
      return undefined
    })
    at('/notices')
    render(<Shell />)
    await screen.findByText('12월 20일 새벽 점검 안내')
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '점검 안내' } })
    fireEvent.change(screen.getByLabelText('본문 (글과 링크만)'), { target: { value: '본문' } })
    fireEvent.click(screen.getByLabelText('중요(소식 방 한 줄 + 알림)'))
    fireEvent.click(screen.getByRole('button', { name: '게시' }))
    expect(await screen.findByText(/가족 폰 41명/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '알림 보내고 게시' }))
    expect(await screen.findByText(/알림 신호를 보냈어요/)).toBeTruthy()
    const posts = calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.body?.confirm)).toEqual([undefined, true])
    expect(screen.getByText(/주 1회\)을 넘었어요/)).toBeTruthy()
  })

  it('⑭ 배너: 첫 배너 고치기 → 저장(PATCH)', async () => {
    const calls = server((c) =>
      c.method === 'PATCH' ? reply({ ...fx.banners, saved: 'b-1', over: false }) : undefined,
    )
    at('/banners')
    render(<Shell />)
    expect(await screen.findByText('1 · 고치기')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/저장했어요/)).toBeTruthy()
    const p = calls.find((c) => c.method === 'PATCH')!
    expect(p.url).toBe('/admin/api/banners/b-1')
    expect(p.body).toMatchObject({ link: 'MN1', order: 1, on: true })
  })
})
