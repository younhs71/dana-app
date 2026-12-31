// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { setSupport, memorySupport } from '../data/support'
import { HelpHome } from '../screens/Help'
import { PhraseEdit } from '../screens/KidSettings'
import { More } from '../screens/More'
import { VisitEdit } from '../screens/Visit'
import { makeCtx, renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 시나리오 연결 7차(설정 · 진료 · 도움 화면): 시험 제목에 시나리오 ID를 둔다 */
const flush = () => act(async () => void (await settle(60)))
const text = () => document.body.textContent ?? ''
const has = (...w: string[]) => {
  for (const x of w) expect(text()).toContain(x)
}
const noop = () => vi.fn()

describe('F6 · X8 · X10 · X1', () => {
  it('UT-F6-01: 응원 문구 → 목록 · 위로 · 빼기 · 더할 말 · 더하기 · 다 됐어요', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    ctx.me.id = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    const kid = await people.createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(<PhraseEdit kind="cheer" person={kid} onDone={noop()} />, ctx, ctx.me.id, kid)
    await flush()
    for (const name of ['위로', '빼기']) expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0)
    expect(screen.getByLabelText('더할 말')).toBeTruthy()
    expect(screen.getByRole('button', { name: '더하기' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '다 됐어요' })).toBeTruthy()
  })
  it('UT-X8-01: 진료 일정 → 날짜 · 시각 · 병원 · 알림 세 칸 · 진료 뒤 메모 · 저장, 고칠 때는 지우기', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('visit', { id: 'v1', person_id: me, starts_at: '2027-01-05T10:00:00+09:00' })
    renderWith(<VisitEdit visitId="v1" onDone={noop()} />, ctx, me, me)
    await flush()
    has('날짜', '시각', '병원', '알림', '일주일 전', '하루 전', '당일 아침', '진료 뒤 메모')
    expect(screen.getByRole('button', { name: '저장' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '지우기' })).toBeTruthy()
  })
  it('UT-X10-01: 도움·문의 → 찾기 칸 · 자주 묻는 질문 · 묻고 답하기 · 오류 신고 세 줄', async () => {
    setSupport(memorySupport())
    const { ctx, me } = await selfCtx()
    renderWith(<HelpHome onBack={noop()} search={noop()} faq={noop()} ask={noop()} bug={noop()} />, ctx, me, me)
    await flush()
    has('도움·문의', '자주 묻는 질문', '묻고 답하기', '오류 신고')
    expect(text() + (document.querySelector('input')?.getAttribute('placeholder') ?? '')).toContain(
      '궁금한 것을 찾아요',
    )
  })
  it('UT-X1-23: 더보기 묶음 순서 — 연결 · 기록과 진료 · 알림과 기록 설정 · 앱 설정 · 도움과 정보', async () => {
    setSupport(memorySupport())
    const { ctx, me } = await selfCtx()
    const props = Object.fromEntries(
      'family visit records places life alarm display profile keep news help recommend appinfo info'
        .split(' ')
        .map((k) => [k, vi.fn()]),
    ) as unknown as React.ComponentProps<typeof More>
    renderWith(<More {...props} />, ctx, me, me)
    await flush()
    const groups = Array.from(document.querySelectorAll('p.section, h2.section')).map((e) => e.textContent)
    expect(groups).toEqual(['연결', '기록과 진료', '알림과 기록 설정', '앱 설정', '도움과 정보'])
  })
})
