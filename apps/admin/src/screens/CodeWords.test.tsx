// @vitest-environment jsdom
// 코드만 보이는 자리 없음(희성님 12/25 23:25 "코드만 보이는 경우 반드시 한글 매핑"):
// 저장된 코드와 서버가 붙인 한글이 같이 와도 화면에는 한글이 나오는지 실제 화면으로 본다.
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import drugs from '../../tests/fixtures/drugs.json'
import ops from '../../tests/fixtures/ops.json'
import support from '../../tests/fixtures/support.json'
// @ts-expect-error 화면 캡처와 같은 시험 데이터(mjs, 형 없음)
import * as fx from '../../tests/visual/fixtures.mjs'
import { nameOf, wordOf } from '../data/format'
import { statusWord } from '../data/support'
import { Deploy } from './Deploy'
import { DeviceAction } from './DeviceAction'
import { EventTrace } from './EventTrace'
import { History } from './History'
import { Household } from './Household'
import { Audit } from './ops/Audit'
import { Status } from './Status'
import { stateWord } from './studio/StudioHead'
import { TicketDetail } from './TicketDetail'

const go = () => {}
/** 코드 낱말: 데이터 · 라벨에서는 한글 뒤 괄호 안에만, 목록에서는 코드 칸(a-mono)에만 있어야 한다 */
const RAW =
  /\b(tick|seq|dose:|chat_message|closed_silent|after_write|entered_via|push_log|job_run|event_trace|admin_audit|care_link|last_pull_seq|resync|device_revoke|credit_set|event_view|notice_create|scenario_reset|improve_register|AUTO|BUILTIN)\b/

function answer(map: [string, unknown][]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const path = decodeURIComponent(String(input))
    const hit = map.find(([k]) => path.includes(k))
    return Promise.resolve(new Response(JSON.stringify(hit?.[1] ?? {}), { status: hit ? 200 : 404 }))
  })
}
async function shown(el: ReactElement, wait: string | RegExp) {
  const { container } = render(el)
  await screen.findAllByText(wait)
  const rows = [...container.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '))
  const text = `${container.textContent ?? ''}\n${rows.join('\n')}`
  container.querySelectorAll('td.a-mono').forEach((c) => c.remove())
  const bare = (container.textContent ?? '').replace(/\([^()]*\)/g, '')
  return { text, bare }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('코드는 한글로', () => {
  it('상태판: 정기 점검 · 멈춘 이유가 한글', async () => {
    answer([['/status', fx.status]])
    const { text, bare } = await shown(<Status go={go} />, /지금 볼 것/)
    expect(text).toContain('서버가 잠시 멈춤(HTTP 503)')
    expect(bare).not.toMatch(RAW)
  })
  it('실행 이력: 작업 · 출처 · 푸시 사유 · 오류 · 사건 이름', async () => {
    answer([['/history', fx.history]])
    const { text, bare } = await shown(<History go={go} />, /작업 실행/)
    for (const w of [
      'tick | 정기 점검',
      'drugs · easy | 약 배치 · e약은요',
      'sync | 동기화 신호 | HTTP 404 UNREGISTERED | 앱이 지워졌거나 푸시 주소가 바뀜',
      '500 | 서버 안 오류 | /v1/sync | 동기화',
      '약 물음(dose) O-5521',
      '일부 실패(partial)',
    ])
      expect(text).toContain(w)
    expect(bare).not.toMatch(RAW)
  })
  it('사건 한 건: 제목 · 시나리오', async () => {
    answer([['/events/', fx.event]])
    const { text, bare } = await shown(<EventTrace id={fx.EVENT} from="status" go={go} />, /판단/)
    expect(text).toContain('사건 약 물음(dose) O-5521')
    expect(text).toContain('가족이 대신 적어서 닫힘(SC10)')
    expect(bare).not.toMatch(RAW)
  })
  it('기기 조치 · 가구: 감사 줄 · 앱 판', async () => {
    answer([
      ['/devices/', fx.device],
      ['/events/', fx.event],
      ['/households', fx.household],
    ])
    const { text: act, bare: actBare } = await shown(
      <DeviceAction id={fx.DEVICE} eventId={fx.EVENT} go={go} />,
      /감사 이력/,
    )
    expect(act).toContain('배터리 안내 다시 허용(scenario_reset)')
    expect(actBare).not.toMatch(RAW)
    cleanup()
    const { text: home, bare: homeBare } = await shown(<Household alias={fx.HOUSEHOLD} go={go} />, /사람과 권한/)
    expect(home).toContain('child | 아이')
    expect(home).toContain('n3.w41.b3 | 앱 3판 · 화면 41판')
    expect(home).toContain('동기화 신호 다시 보내기(resync)')
    expect(homeBare).not.toMatch(RAW)
  })
  it('감사 이력: 대상 · 이유', async () => {
    answer([['/audit', ops.audit]])
    const { text, bare } = await shown(<Audit go={go} />, /관리자 조치/)
    expect(text).toContain('87달러 · 2026-12-01 기준')
    expect(bare).not.toMatch(RAW)
  })
  it('배포: 비상 스위치', async () => {
    answer([
      ['/preview', drugs.preview],
      ['/releases', drugs.releases],
      ['/ocr-fix', drugs.fixTest],
      ['/deploy', drugs.deploy],
    ])
    const { text, bare } = await shown(<Deploy go={go} />, /이번 배포/)
    expect(text).toContain('비상 스위치 자동(AUTO)')
    expect(bare).not.toMatch(RAW)
  })
  it('문의 상세: 진단 기록', async () => {
    const row = support.tickets.items[0]
    answer([['/tickets', { ...row, ...support.detail['t-r1207'] }]])
    const { text, bare } = await shown(<TicketDetail id="t-r1207" go={go} onChanged={go} />, /진단 기록/)
    expect(text).toContain('약 먹는 시간 정하기(MN7) · 복용 일정(dose_schedule) · 정한 시각(fixed_time)')
    expect(bare).not.toMatch(/dose_schedule|med_pause|\bopen\b/)
  })
  it('이름표에 없는 값도 코드만 보이지 않음', () => {
    expect(wordOf({ a: '가' }, 'a')).toBe('가(a)')
    expect(nameOf('허가 상세(용법 · usage)', 'usage')).toBe('허가 상세(용법)')
    expect(wordOf({}, 'zz')).toBe('이름 없는 값(zz)')
    expect(statusWord('zz', 'question')).toBe('이름 없는 값(zz)')
    expect(stateWord('taken · 대신')).toBe('대신 먹였어요(taken)')
    expect(stateWord('postponed · 대신')).toMatch(/^대신 [가-힣 ]+\(postponed\)$/)
  })
})
