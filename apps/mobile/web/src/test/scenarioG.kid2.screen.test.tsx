// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { KidShell } from '../screens/Kid'
import { makeCtx, renderWith } from './render'
import { settle } from './scenarioKit'

/** 시나리오 연결 2차(아이 폰 K1 · K4 · K5 · K6 · K7r · K8): 시험 제목에 시나리오 ID를 둔다 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const clickText = async (t: string) => {
  await act(async () => {
    fireEvent.click(screen.getByText(t))
    await settle(30)
  })
}

async function kidSetup(
  opts: {
    intro?: boolean
    due?: boolean
    doneToday?: boolean
    hurtMinAgo?: number
    guardian?: boolean
    cheer?: string
  } = {},
) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  if (!opts.intro) setFor('dana.kidIntro', kid, '1')
  if (opts.due || opts.doneToday) {
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: kid,
      bundle_id: b,
      slot: null,
      fixed_time: '00:00',
      starts_date: todayIso(),
      ends_date: null,
    })
  }
  if (opts.hurtMinAgo) {
    const t = new Date(Date.now() - opts.hurtMinAgo * 60_000).toISOString()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: kid,
      place_id: newId(),
      place_name: '배',
      severity: 3,
      severity_word: 'c_much',
      started_at: t,
      created_at: t,
      local_date: todayIso(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
  }
  renderWith(<KidShell />, ctx, kid)
  await act(async () => {
    await settle(40)
  })
  if (opts.doneToday) {
    await tap('K2-took')
    await waitFor(() => expect(at()).toBe('K3'))
    await tap('K3-ok')
  }
  return { ctx, kid }
}
const place = (name: string) =>
  Array.from(document.querySelectorAll('[data-testid^="K5-place-"]')).find((b) => b.textContent === name) as HTMLElement

describe('K1 시작 · K4 대화창', () => {
  it('UT-K1-02: 좋아요, 같이 해요 → K4로, 다음 번 열 때부터 K1이 안 보임', async () => {
    const { ctx, kid } = await kidSetup({ intro: true })
    expect(at()).toBe('K1')
    await tap('K1-start')
    await waitFor(() => expect(at()).toBe('K4'))
    cleanup()
    renderWith(<KidShell />, ctx, kid)
    await act(async () => {
      await settle(40)
    })
    expect(at()).toBe('K4')
  })
  it('UT-K4-02: 약 없음 → 다음 약 자리에 "아직 약이 없어요"', async () => {
    await kidSetup()
    expect(at()).toBe('K4')
    expect(screen.getByText(/아직 약이 없어요/)).toBeTruthy()
  })
  it('UT-K4-03: 오늘 약 다 함 → "오늘 약은 다 했어요"', async () => {
    await kidSetup({ doneToday: true })
    expect(await screen.findByText(/오늘 약은 다 했어요/)).toBeTruthy()
  })
  it('UT-K4-04: 적기 칸 빈칸 → 보내기 비활성', async () => {
    await kidSetup()
    const send = screen.getByTestId('K4-send') as HTMLButtonElement
    expect(send.disabled || send.getAttribute('aria-disabled') === 'true').toBe(true)
  })
  it('UT-K4-06·UT-K4-07: 같은 말 3초 안에 두 번 → 한 번만, 4초 뒤 다시 → 두 번 감', async () => {
    const { ctx, kid } = await kidSetup()
    const send = async (t: string) => {
      await act(async () => {
        fireEvent.change(screen.getByTestId('K4-write'), { target: { value: t } })
      })
      await tap('K4-send')
      await act(async () => {
        await settle(30)
      })
    }
    const count = async () =>
      (await ctx.store.select('chat_message', { person_id: kid })).filter((m) => m.body === '배고파').length
    await send('배고파')
    await send('배고파')
    expect(await count()).toBe(1)
    const real = Date.now
    Date.now = () => real() + 4000
    try {
      await send('배고파')
    } finally {
      Date.now = real
    }
    expect(await count()).toBe(2)
  })
  it('UT-K10-01: 설정 보이기 꺼짐이 아니면 톱니(내 설정)가 보이고 누르면 K10(내 설정)으로', async () => {
    await kidSetup()
    await tap('K4-settings')
    expect(at()).toBe('K10')
  })
})

describe('K5 어디가 · K6 얼마나', () => {
  async function toK5() {
    const r = await kidSetup()
    await tap('K4-hurt')
    expect(at()).toBe('K5')
    return r
  }
  it('UT-K5-03: 배 → K6으로', async () => {
    await toK5()
    await act(async () => {
      fireEvent.click(place('배'))
    })
    expect(at()).toBe('K6')
  })
  it('UT-K5-04: 괜찮아요 → 기록 없이 K4', async () => {
    const { ctx, kid } = await toK5()
    await clickText('괜찮아요')
    expect(at()).toBe('K4')
    expect((await ctx.store.select('symptom_record', { person_id: kid })).length).toBe(0)
  })
  it('UT-K6-03: 조금 → 확인 → 기록, K7', async () => {
    const { ctx, kid } = await toK5()
    await act(async () => {
      fireEvent.click(place('배'))
    })
    await tap('K6-level-c_little')
    await act(async () => {
      fireEvent.click(screen.getByTestId('K6-ok'))
      await settle(30)
    })
    expect(at()).toBe('K7')
    expect((await ctx.store.select('symptom_record', { person_id: kid }))[0].severity).toBeLessThanOrEqual(2)
  })
  it('UT-K6-04: ‹ 다시 고를게요 → K5로', async () => {
    await toK5()
    await act(async () => {
      fireEvent.click(place('배'))
    })
    await clickText('‹ 다시 고를게요')
    expect(at()).toBe('K5')
  })
})

describe('K7r 다시 묻기', () => {
  it('그대로예요 → 가족 방에 "그대로" 줄이 남음(K7r)', async () => {
    const { ctx, kid } = await kidSetup({ hurtMinAgo: 40 })
    expect(at()).toBe('K2r')
    await clickText('그대로예요')
    const lines = await ctx.store.select('chat_message', { person_id: kid })
    expect(lines.some((m) => String(m.body).includes('그대로'))).toBe(true)
  })
  it('UT-K7r-05: 기록 3시간 넘음 → 다시 묻지 않음', async () => {
    await kidSetup({ hurtMinAgo: 200 })
    expect(at()).toBe('K4')
  })
})
