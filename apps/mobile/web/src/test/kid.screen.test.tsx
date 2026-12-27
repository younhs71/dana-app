// @vitest-environment jsdom
import { setFor } from '../app/personKeys'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { KidShell } from '../screens/Kid'
import { addBack } from '../ui/back'
import { makeCtx, phoneBack, renderWith } from './render'

/** I-001: 아이 폰(Kid) '상' 시나리오 화면 단위 시험 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

async function kidPhone(intro = false) {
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
  if (!intro) setFor('dana.kidIntro', kid, '1')
  renderWith(<KidShell />, ctx, kid)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })
  return { ctx, kid }
}

describe('아이 폰', () => {
  it('K1: 처음 켜면 인사(K1), 시작하면 대화창(K4)', async () => {
    await kidPhone(true)
    expect(at()).toBe('K1')
    await tap('K1-start')
    expect(at()).toBe('K4')
  })

  it('D-082: 이은 순간 약 시각이어도 K1 소개를 먼저, 시작하면 K2', async () => {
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
    localStorage.removeItem('dana.kidIntro')
    renderWith(<KidShell />, ctx, kid)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(at()).toBe('K1')
    await tap('K1-start')
    expect(at()).toBe('K2')
  })

  it('K4: 첫 화면은 K4, 아파요 버튼이 있다', async () => {
    await kidPhone()
    expect(at()).toBe('K4')
    expect(screen.getByTestId('K4-hurt')).toBeTruthy()
  })

  it('K5: 아파요 → 어디가 아파요(K5)에 곳 버튼', async () => {
    await kidPhone()
    await tap('K4-hurt')
    expect(at()).toBe('K5')
    expect(document.querySelectorAll('[data-testid^="K5-place-"]').length).toBeGreaterThan(0)
  })

  it('UT-K5-05(D-098): K5에서 폰 뒤로는 K4(다른 틀의 처리기가 뒤에 붙어도)', async () => {
    await kidPhone()
    const stray = addBack(0, () => true)
    await tap('K4-hurt')
    expect(at()).toBe('K5')
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('K4')
    stray()
  })

  it('UT-K6-05: 곳을 고르면 세기(K6), 폰 뒤로는 K5로', async () => {
    await kidPhone()
    await tap('K4-hurt')
    const first = document.querySelector('[data-testid^="K5-place-"]') as HTMLElement
    await act(async () => {
      fireEvent.click(first)
    })
    expect(at()).toBe('K6')
    expect(document.querySelectorAll('[data-testid^="K6-level-"]').length).toBe(3)
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('K5')
  })

  it('UT-K7-02: 세기(기본 조금)를 고르고 확인하면 기록되고 알렸어요(K7) → 확인이면 K4', async () => {
    const { ctx, kid } = await kidPhone()
    await tap('K4-hurt')
    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid^="K5-place-"]') as HTMLElement)
    })
    // v0.85: '조금'을 골라 둔 채 열리고, 고르기만으로는 보내지 않는다
    expect(screen.getByTestId('K6-level-c_little').getAttribute('aria-pressed')).toBe('true')
    await act(async () => {
      fireEvent.click(screen.getByTestId('K6-level-c_very'))
    })
    expect(at()).toBe('K6')
    expect((await ctx.store.select('symptom_record', { person_id: kid })).length).toBe(0)
    await act(async () => {
      fireEvent.click(screen.getByTestId('K6-ok'))
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(at()).toBe('K7')
    const recs = await ctx.store.select('symptom_record', { person_id: kid })
    expect(recs.length).toBe(1)
    expect(recs[0].severity_word).toBe('c_very')
    // D-048 · v0.85 무엇을 언제 보냈는지: '배가 아주 많이 아팠어요' · '14:20 · 엄마에게 보냄'
    expect(screen.getByTestId('K7-sent').textContent).toMatch(/아주 많이 (아팠|났)어요\d{1,2}:\d{2} · .+에게 보냄$/)
    await tap('K7-ok')
    expect(at()).toBe('K4')
  })

  it('UT-K4-09 BACK-09: K4에서 폰 뒤로는 앱 기본(뒤로 보냄)', async () => {
    await kidPhone()
    let handled = true
    await act(async () => {
      handled = phoneBack()
    })
    expect(handled).toBe(false)
  })

  it('K4p: ＋ → 보낼 말(K4p), 폰 뒤로는 K4', async () => {
    await kidPhone()
    await tap('K4-plus')
    expect(at()).toBe('K4p')
    await act(async () => {
      phoneBack()
    })
    expect(at()).toBe('K4')
  })

  it('UT-K4-11(I-007): 적기 칸에서 나온 직후 아파요 누름은 무시', async () => {
    await kidPhone()
    const write = screen.getByTestId('K4-write')
    await act(async () => {
      fireEvent.focus(write)
      fireEvent.blur(write)
    })
    await tap('K4-hurt')
    expect(at()).toBe('K4')
  })
  it('관찰 R11: 앞 설치 · 지운 기록의 K1 값(다른 사람 · 옛 꼴)이 남아 있어도 새로 이은 아이 폰은 K1 먼저', async () => {
    localStorage.setItem('dana.kidIntro', '1') // 옛 꼴
    const a = await kidPhone(true)
    expect(at()).toBe('K1')
    setFor('dana.kidIntro', 'someone-else', '1') // 앞 설치의 다른 사람
    cleanup()
    renderWith(<KidShell />, a.ctx, a.kid)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(at()).toBe('K1')
  })

  it('F-05 K10: 톱니는 늘 보이고, 여남이 목소리를 바꾸면 설정에 쓰고 보호자 방에 한 줄', async () => {
    const { ctx, kid } = await kidPhone()
    await ctx.store.write('chat_room', { id: newId(), person_id: kid, kind: 'family' })
    await tap('K4-settings')
    expect(at()).toBe('K10')
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: '진동만' }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const ps = await ctx.store.select('person_setting', { person_id: kid })
    expect(ps[0]?.child_voice).toBe('vibrate')
    const lines = await ctx.store.select('chat_message', { person_id: kid })
    expect(lines.some((m) => String(m.body).includes('여남이 목소리'))).toBe(true)
    // D-1226-46: '진동만'로 → '진동만'으로
    expect(lines.some((m) => String(m.body).includes("'진동만'으로 바꿨어요"))).toBe(true)
  })

  it('K10: 보낼 말은 묶음마다 4개까지 — 다 차면 말 더하기가 꺼진다', async () => {
    await kidPhone()
    await tap('K4-settings')
    expect(screen.getByRole('tab', { name: '마음 4' })).toBeTruthy()
    expect((screen.getByText(/말 더하기/).closest('button') as HTMLButtonElement).disabled).toBe(true)
  })
})
