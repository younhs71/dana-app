// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { DoseCard } from '../screens/Dose'
import { ChatRoom } from '../screens/ChatRoom'
import { VisitHome } from '../screens/Visit'
import { cleanup as cleanupAll } from '@testing-library/react'
import { makeCtx, renderWith } from './render'

/** R13 회신: D-094 · I-048 · I-049 · I-050 · I-051 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function mom() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  return { ctx, me, people }
}

async function bundleAt(ctx: ReturnType<typeof makeCtx>, person: string, name: string, med: string, time = '08:00') {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: person, kind: 'bundle', name, status: 'active' })
  const m = newId()
  await ctx.store.write('medication', { id: m, person_id: person, bundle_id: b, name: med, amount: 1, unit: '정' })
  const sc = newId()
  await ctx.store.write('dose_schedule', {
    id: sc,
    person_id: person,
    bundle_id: b,
    slot: null,
    fixed_time: time,
    starts_date: todayIso(),
    ends_date: null,
  })
  await ctx.store.write('schedule_item', { id: newId(), person_id: person, schedule_id: sc, medication_id: m })
  return b
}

describe('R13 회신', () => {
  it('D-094: 다가올 진료가 셋이면 다음 진료 + 그 뒤 진료 둘, 눌러서 고치기', async () => {
    const { ctx, me } = await mom()
    const ids: string[] = []
    for (const d of [3, 22, 24]) {
      const id = newId()
      ids.push(id)
      await ctx.store.write('visit', {
        id,
        person_id: me,
        starts_at: new Date(`${addDays(todayIso(), d)}T10:00:00`).toISOString(),
        hospital: `병원${d}`,
      })
    }
    const edit = vi.fn()
    renderWith(<VisitHome onBack={vi.fn()} edit={edit} sheet={vi.fn()} />, ctx, me, me)
    await settle()
    expect(screen.getByText('그 뒤 진료')).toBeTruthy()
    expect(byId(`X2-up-${ids[0]}`)).toBeNull()
    fireEvent.click(byId(`X2-up-${ids[2]}`)!)
    expect(edit).toHaveBeenCalledWith(ids[2])
    expect(byId(`X2-up-${ids[1]}`)!.textContent).toContain('병원22')
  })

  it('I-048 · I-051: R3 그대로 둘게요 · 대신 적은 늦은 기록은 둘 다', async () => {
    const { ctx, me, people } = await mom()
    const kid = await people.createOther({
      display_name: '단',
      birth_year: 2014,
      relation: 'child',
      phone_kind: 'none',
    })
    await bundleAt(ctx, kid, '아침 묶음', 'Meca')
    const dose = (await ctx.store.doses(todayIso(), kid))[0]
    await ctx.store.write('dose_occurrence', {
      id: dose.id,
      person_id: kid,
      schedule_id: dose.scheduleId,
      local_date: todayIso(),
      status: 'taken',
      taken_at: new Date(`${todayIso()}T11:00:00`).toISOString(),
      entered_by: me,
      entered_via: 'guardian',
      late_entry: true,
    })
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: kid,
      local_date: todayIso(),
      place_name: '머리',
      severity: 2,
      started_at: new Date(`${todayIso()}T00:10:00`).toISOString(),
      entered_by: me,
    })
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, kid)
    await settle()
    expect(document.body.textContent).toContain('엄마가 대신 · 나중에 적음')
    fireEvent.click(screen.getByText('고치기'))
    await settle()
    fireEvent.click(screen.getByText('지우기'))
    expect(byId('R3-remove-no')).toBeTruthy()
    fireEvent.click(byId('R3-remove-no')!)
    expect(byId('R3-remove-yes')).toBeNull()
    expect(screen.getByText('지우기')).toBeTruthy()
  })

  it('I-049: 몸 상태 적으면 방에 한 줄 확인, 다시 열면 오늘 값', async () => {
    const { ctx, me } = await mom()
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    fireEvent.click(screen.getByLabelText('더 하기'))
    fireEvent.click(screen.getByText('몸 상태'))
    fireEvent.click(byId('S4-soso')!)
    await settle()
    expect(byId('C5-done')!.textContent).toBe('오늘 몸 · 그저 그래요 · 적었어요')
    fireEvent.click(screen.getByLabelText('더 하기'))
    fireEvent.click(screen.getByText('몸 상태'))
    await settle()
    expect(byId('S4-today')!.textContent).toContain('그저 그래요')
    expect(byId('S4-soso')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('D-695-04: 가족 응원 말풍선 옆에 보낸 시각(B4 C1)', async () => {
    const { ctx, me } = await mom()
    const at = new Date()
    at.setHours(9, 5, 0, 0)
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      sender_kind: 'guardian',
      sender_id: 'dad',
      kind: 'cheer',
      body: '오늘도 힘내',
      created_at: at.toISOString(),
    })
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />, ctx, me)
    await settle()
    const row = screen.getByText('오늘도 힘내').closest('.msg-row')
    expect(row?.querySelector('.stamp')?.textContent).toBe('9:05')
  })
  // D-1231-03(12/31)부터 같은 시각은 한 회차로 묻는다 → 이름은 한쪽만 답해 둘로 보일 때 붙는다
  it('I-050: 같은 때 묶음 둘 중 하나만 답했으면 제목 뒤에 묶음 이름, 아니면 그대로', async () => {
    const { ctx, me } = await mom()
    await bundleAt(ctx, me, '비타민', 'Vita')
    await bundleAt(ctx, me, '감기약', 'Cold')
    await bundleAt(ctx, me, '저녁 묶음', 'Eve', '19:00')
    const now = () => new Date(`${todayIso()}T08:05:00`)
    const titles = async () => {
      const out: string[] = []
      for (const d of await ctx.store.doses(todayIso(), me)) {
        const r = renderWith(<DoseCard dose={d} now={now} bar />, ctx, me, me)
        await settle()
        out.push(byId('C1-title')?.textContent ?? '')
        r.unmount()
      }
      return out.filter((t) => t.startsWith('아침 약'))
    }
    expect(await titles()).toEqual(['아침 약 · 8:00', '아침 약 · 8:00'])
    const [first] = await ctx.store.doses(todayIso(), me)
    await ctx.store.answer(first.id, 'taken', { personId: me })
    expect(await titles()).toEqual(['아침 약 · 8:00 · 감기약'])
  })
})

describe('D-096 준비 안내 머리글 숫자', () => {
  async function room(openBundle?: () => void) {
    const { ctx, me } = await mom()
    // 이름만 넣은 약(기간 없음) — '약 기간·남은 양 채우기' 대상
    await bundleAt(ctx, me, '아침 묶음', 'Meca')
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} openBundle={openBundle} />, ctx, me)
    await settle()
    fireEvent.click(byId('C1-prep')!)
    const band = byId('C1-prep')!
    const n = band.querySelectorAll('button.todo-row').length
    return { n, title: byId('C1-prep-title')!.textContent ?? '' }
  }
  it('보이는 줄 수와 머리글 숫자가 같음(기간 채우기 길이 있을 때 · 없을 때)', async () => {
    const a = await room(vi.fn())
    expect(a.title).toBe(`할 일 ${a.n}`)
    cleanupAll()
    const b = await room(undefined)
    expect(b.title).toBe(`할 일 ${b.n}`)
    expect(b.n).toBe(a.n - 1)
  })
})
