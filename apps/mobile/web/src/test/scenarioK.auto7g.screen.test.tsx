// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setNoticesApi } from '../data/notices'
import { ConsentFlow, usePendingDoc } from '../screens/News'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { newId } from '../data/store'

const doc = {
  kind: 'privacy' as const,
  title: '개인정보 처리방침',
  version: '2.0',
  effective: '2026-12-27',
  changes: '2. 모으는 정보 — 사진이 늘어요\n3. 보관 · 지우기 — 1년 둬요',
}
afterEach(() => {
  cleanup()
  setNoticesApi(null)
  localStorage.clear()
})

function Next() {
  const [pending] = usePendingDoc(true)
  return pending ? <ConsentFlow doc={pending} onDone={vi.fn()} /> : <p>홈</p>
}

describe('다시 동의(X14c)', () => {
  it('IT-V4-006N: 새 판이 게시되면 다음 실행에 X14c, 바뀐 부분만 보이고 동의 기록의 text_version이 새 판', async () => {
    setNoticesApi((async () => ({ status: 200, data: { items: [doc] } })) as never)
    const { ctx, me } = await selfCtx()
    for (const kind of ['share', 'sensitive', 'overseas'])
      await ctx.store.write('consent', {
        id: newId(),
        person_id: me,
        given_by: me,
        kind,
        granted: true,
        method: 'screen_check',
        text_version: 'dana-1.0-2026-12-06',
        at: '2026-12-01T00:00:00Z',
      })
    renderWith(<Next />, ctx, me, me)
    await waitFor(() => expect(screen.getByTestId('X14c-agree')).toBeTruthy())
    expect(screen.getAllByTestId('X14c-change').map((c) => c.textContent)).toEqual([
      '2. 모으는 정보사진이 늘어요',
      '3. 보관 · 지우기1년 둬요',
    ])
    fireEvent.click(screen.getByTestId('X14c-check'))
    await act(async () => {
      fireEvent.click(screen.getByTestId('X14c-agree'))
    })
    await settle(120)
    const rows = await ctx.store.select('consent', { person_id: me })
    for (const kind of ['sensitive', 'overseas'])
      expect(rows.some((r) => r.kind === kind && r.text_version === '2.0' && r.granted)).toBe(true)
  })
})
