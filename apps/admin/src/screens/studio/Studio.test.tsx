// @vitest-environment jsdom
// AT-ADM-S1 · S2 · S3 · F1-4 화면 단위 시험(A2): 지도 칸 · 시나리오 한 장 · 시험 가구 없을 때 · 재시험 단계
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScenarioTest } from '../ScenarioTest'
import { Builder } from './Builder'
import { hourClass } from './DayMap'
import { Simulator } from './Simulator'

const st = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/studio.json'), 'utf8'))

function serve(map: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = String(url).replace('/admin/api', '').split('?')[0]
      const body = map[path]
      return new Response(JSON.stringify(body ?? {}), { status: body === undefined ? 404 : 200 })
    }),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('A2 대화 스튜디오', () => {
  it('지도 칸: 6시 앞은 첫 칸, 21시 뒤는 끝 3칸', () => {
    expect(hourClass('05:30')).toBe('s-h6')
    expect(hourClass('08:41')).toBe('s-h8')
    expect(hourClass('23:10')).toBe('s-h21')
  })

  it('S2 시나리오 한 장: 버튼 글자와 동작 이름(F-02)을 같이 보여 주고 발행 단계는 꺼짐', async () => {
    serve({ '/studio/scenarios/SC03': st.sheet })
    render(<Builder code="SC03" go={() => {}} />)
    expect(await screen.findByText('(proxy_record)')).toBeTruthy()
    expect(screen.getByText('대신 적기')).toBeTruthy()
    expect((screen.getByRole('button', { name: '3 승인 요청' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('S3: 시험 가구가 없으면 실제로 돌리기 버튼이 꺼져 있다', async () => {
    serve({ '/studio/households': { items: [] }, '/studio/scenarios': st.scenarios })
    render(<Simulator code={null} go={() => {}} />)
    const b = await screen.findByRole('button', { name: '시험 가구를 먼저 지정' })
    expect((b as HTMLButtonElement).disabled).toBe(true)
  })

  it('①-4: 이유를 적어야 물음을 열 수 있다', async () => {
    serve({ '/studio/households': st.households })
    render(<ScenarioTest go={() => {}} />)
    const b = await screen.findByRole('button', { name: '1 환자 폰에 시험 물음 열기' })
    await waitFor(() => expect(screen.getByRole('option', { name: 'T-01 · H-7KQ' })).toBeTruthy())
    expect((b as HTMLButtonElement).disabled).toBe(true)
  })
})
