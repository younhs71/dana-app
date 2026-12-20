// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { unreadIn } from '../data/reads'
import { newId, todayIso } from '../data/store'
import { KidShell, FamilyRoom } from '../screens/Kid'
import { KidPhoneSettings, PhraseEdit } from '../screens/KidSettings'
import { makeCtx, renderWith, type Ctx } from './render'
import { settle } from './scenarioKit'

/** 시나리오 연결 4차(아이 폰 K · 보호자 쪽 가족 방 C8 · 아이 폰 설정 F5 · 응원 문구 F6): 시험 제목에 시나리오 ID를 둔다 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
    await settle(20)
  })
}
const clickText = async (t: string) => {
  await act(async () => {
    fireEvent.click(screen.getByText(t))
    await settle(30)
  })
}
const clickRole = async (name: string | RegExp, role = 'button') => {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }))
    await settle(30)
  })
}
const flush = () => act(async () => void (await settle(50)))

/** 엄마(본인) + 아이 폰 사람 하나. 화면은 호출한 쪽이 그린다 */
async function family() {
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
  setFor('dana.kidIntro', kid, '1')
  return { ctx, mom, kid }
}
async function kidDose(ctx: Ctx, kid: string, startsAgo = 0, slot: string | null = null) {
  const b = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: kid,
    bundle_id: b,
    slot,
    fixed_time: '00:00',
    starts_date: new Date(Date.now() - startsAgo * 86_400_000).toLocaleDateString('sv-SE'),
    ends_date: null,
  })
}
async function kidHurt(ctx: Ctx, kid: string, minAgo: number, place = '배') {
  const t = new Date(Date.now() - minAgo * 60_000).toISOString()
  const id = newId()
  await ctx.store.write('symptom_record', {
    id,
    person_id: kid,
    place_id: newId(),
    place_name: place,
    severity: 3,
    severity_word: 'c_much',
    started_at: t,
    created_at: t,
    local_date: todayIso(),
    entered_by: kid,
    entered_via: 'child_phone',
  })
  return id
}
async function setting(ctx: Ctx, kid: string, change: Record<string, unknown>) {
  const old = (await ctx.store.select('person_setting', { person_id: kid }))[0]
  await ctx.store.write('person_setting', old ? { id: old.id, ...change } : { id: newId(), person_id: kid, ...change })
}
async function kidFamilyRoom(ctx: Ctx, kid: string) {
  return (await ctx.store.select('chat_room', { person_id: kid, kind: 'family' }))[0]
}
async function cheerMsg(ctx: Ctx, kid: string, mom: string, minAgo = 1) {
  const room = await kidFamilyRoom(ctx, kid)
  await ctx.store.write('chat_message', {
    id: newId(),
    person_id: kid,
    room_id: room.id,
    sender_kind: 'guardian',
    sender_id: mom,
    kind: 'cheer',
    body: '잘했어요!',
    quiet: false,
    created_at: new Date(Date.now() - minAgo * 60_000).toISOString(),
  })
}
const kidView = async (ctx: Ctx, kid: string) => {
  renderWith(<KidShell />, ctx, kid)
  await flush()
}

describe('아이 폰 K1 · K2 · K4 · K6', () => {
  it('UT-K1-03: 보호자 부르는 말이 없으면 K1에 "가족이 바로 알아요"', async () => {
    // 보호자 사람 행이 없는 아이 폰(서버는 아이 폰에 보호자 행을 주지 않음)
    const ctx = makeCtx()
    const kid = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    ctx.me.id = kid
    await ctx.store.write('person', { id: kid, created_by: null })
    await kidView(ctx, kid)
    expect(at()).toBe('K1')
    expect(document.body.textContent).toContain('가족이 바로 알아요')
  })
  it('UT-K4-08: 직접 적기를 끄면(F5) 첫 화면에 적기 칸이 없고 고른 말(＋)만 있음', async () => {
    const { ctx, kid } = await family()
    await setting(ctx, kid, { child_free_text: false })
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
    expect(screen.queryByTestId('K4-write')).toBeNull()
    expect(screen.getByTestId('K4-plus')).toBeTruthy()
  })
  it('UT-K4-10: 방을 열면 아이 폰 자기 읽음만 남고(목록 동그라미 사라짐), 보호자 화면에 "읽음" 표시는 없음', async () => {
    const { ctx, mom, kid } = await family()
    const room = await kidFamilyRoom(ctx, kid)
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: kid,
      room_id: room.id,
      sender_kind: 'guardian',
      sender_id: mom,
      kind: 'memo',
      body: '학교 잘 다녀와',
      quiet: false,
      created_at: new Date(Date.now() - 60_000).toISOString(),
    })
    expect(await unreadIn(ctx.store, room.id, kid)).toBe(1)
    await kidView(ctx, kid)
    await waitFor(async () => expect(await unreadIn(ctx.store, room.id, kid)).toBe(0))
    cleanup()
    // 보호자 화면에는 '읽음' 표시가 없다
    renderWith(<FamilyRoom onBack={() => undefined} />, ctx, mom, kid)
    await flush()
    expect(document.body.textContent).toContain('학교 잘 다녀와')
    expect(document.body.textContent).not.toMatch(/읽음/)
  })
  it('UT-K2-02: 어제 먹었으면 K2 어제 줄에 "먹었어 ✓" 표시', async () => {
    const { ctx, kid } = await family()
    await kidDose(ctx, kid, 3, 'morning')
    const y = new Date(Date.now() - 86_400_000)
    const ymd = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`
    const days = await ctx.store.doses(ymd, kid)
    expect(days.length).toBeGreaterThan(0)
    await ctx.store.write('dose_occurrence', {
      id: days[0].id,
      person_id: kid,
      schedule_id: days[0].scheduleId,
      bundle_id: days[0].bundleId,
      local_date: ymd,
      planned_at: days[0].plannedAt,
      status: 'taken',
      taken_at: days[0].plannedAt,
      entered_by: kid,
      entered_via: 'self',
    })
    await kidView(ctx, kid)
    expect(at()).toBe('K2')
    await waitFor(() => expect(document.body.textContent).toContain('먹었어 ✓'))
  })
  it('UT-K2-06: 미룬 시각(조금 뒤에)이 지나고 열면 다시 K2', async () => {
    const { ctx, kid } = await family()
    await kidDose(ctx, kid)
    await kidView(ctx, kid)
    expect(at()).toBe('K2')
    await tap('K2-later')
    expect(at()).toBe('K4')
    cleanup()
    const real = Date.now
    Date.now = () => real() + 31 * 60_000
    try {
      await kidView(ctx, kid)
      expect(at()).toBe('K2')
    } finally {
      Date.now = real
    }
  })
  it('UT-K6-06: 곳 "목"(받침 있음) → 질문이 "목이 얼마나 아파요?"', async () => {
    const { ctx, kid } = await family()
    await ctx.store.write('symptom_place', {
      id: newId(),
      person_id: kid,
      name: '목',
      sort_order: 0,
      important: false,
      visible: true,
    })
    await kidView(ctx, kid)
    await tap('K4-hurt')
    const mok = Array.from(document.querySelectorAll('[data-testid^="K5-place-"]')).find(
      (b) => b.textContent === '목',
    ) as HTMLElement
    expect(mok).toBeTruthy()
    await act(async () => void fireEvent.click(mok))
    expect(at()).toBe('K6')
    expect(document.body.textContent).toContain('목이 얼마나 아파요?')
  })
})

describe('아이 폰 K7r 다시 묻기 · K8 응원 · K4p', () => {
  it('UT-K7r-03: 그대로예요 → 지금은 다시 안 묻고, 다음 차례 시각이 되면 다시 물음', async () => {
    const { ctx, kid } = await family()
    await kidHurt(ctx, kid, 40)
    await kidView(ctx, kid)
    expect(at()).toBe('K2r')
    await clickText('그대로예요')
    expect(at()).toBe('K4')
    cleanup()
    const real = Date.now
    Date.now = () => real() + 25 * 60_000 // 처음 기록 65분 뒤 = 두 번째 차례(간격 30분 × 2)
    try {
      await kidView(ctx, kid)
      expect(at()).toBe('K2r')
    } finally {
      Date.now = real
    }
  })
  it('UT-K7r-06: 두 번째 차례에 답했으면 첫 번째는 다시 묻지 않음', async () => {
    const { ctx, kid } = await family()
    const rec = await kidHurt(ctx, kid, 70)
    const room = await kidFamilyRoom(ctx, kid)
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: kid,
      room_id: room.id,
      sender_kind: 'person',
      sender_id: kid,
      kind: 'send_phrase',
      subject_key: `recheck:${rec}:2`,
      body: '배 · 지금은 그대로예요',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
  })
  it('UT-K8-02: 응원이 오면 K8, 고마워요 답 → 가족 방에 답이 남고 응원 화면이 다시 안 뜸', async () => {
    const { ctx, mom, kid } = await family()
    await cheerMsg(ctx, kid, mom)
    await kidView(ctx, kid)
    expect(at()).toBe('K8')
    await clickText('고마워요')
    expect(at()).toBe('K4')
    const sent = (await ctx.store.select('chat_message', { person_id: kid })).filter((m) => m.body === '고마워요')
    expect(sent).toHaveLength(1)
    cleanup()
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
  })
  it('UT-K8-03: 직접 적기를 끈 아이 폰은 "다음에 답할게요" → 닫히고 본 것으로 표시', async () => {
    const { ctx, mom, kid } = await family()
    await setting(ctx, kid, { child_free_text: false })
    await cheerMsg(ctx, kid, mom)
    await kidView(ctx, kid)
    expect(at()).toBe('K8')
    await clickText('다음에 답할게요')
    expect(at()).toBe('K4')
    cleanup()
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
  })
  it('UT-K8-04: 하루 지난 응원은 열어도 K8이 안 뜸', async () => {
    const { ctx, mom, kid } = await family()
    await cheerMsg(ctx, kid, mom, 25 * 60)
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
  })
  it('UT-K4p-02: ＋ → 보낼 말 "사랑해요" → 바로 보내고 K4', async () => {
    const { ctx, kid } = await family()
    await kidView(ctx, kid)
    await tap('K4-plus')
    expect(at()).toBe('K4p')
    await clickRole('사랑해요')
    expect(at()).toBe('K4')
    await waitFor(async () =>
      expect((await ctx.store.select('chat_message', { person_id: kid })).some((m) => m.body === '사랑해요')).toBe(
        true,
      ),
    )
  })
})

describe('가족 방 C8 · 아이 폰 설정 F5 · 응원 문구 F6', () => {
  const guardianView = async (ui: React.ReactNode, ctx: Ctx, mom: string, kid: string) => {
    renderWith(ui, ctx, mom, kid)
    await flush()
  }
  it('UT-C8-02: 주고받은 말이 없으면 빈 상태 안내', async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<FamilyRoom onBack={() => undefined} />, ctx, mom, kid)
    expect(screen.getByText('아직 주고받은 말이 없어요. 아래에서 하늘에게 응원을 보내 보세요.')).toBeTruthy()
  })
  it('UT-C8-03 · UT-C8-04: 응원 칩을 누르면 내 쪽 말풍선으로 남고, 직접 쓰기가 비면 보내기가 꺼짐', async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<FamilyRoom onBack={() => undefined} />, ctx, mom, kid)
    expect((screen.getByTestId('F3-send') as HTMLButtonElement).disabled).toBe(true)
    await tap('F3-cheer-0')
    const room = await kidFamilyRoom(ctx, kid)
    const rows = (await ctx.store.select('chat_message', { room_id: room.id })).filter((m) => m.kind === 'cheer')
    expect(rows).toHaveLength(1) // 아이 폰은 같은 방(chat_room family)을 읽어 응원을 받는다
    expect(rows[0].sender_id).toBe(mom)
    await waitFor(() => expect(document.querySelector('.bubble.me')?.textContent).toContain(String(rows[0].body)))
  })
  it('UT-C8-05: 가족 방의 "폰 설정"이 아이 폰 설정(F5)으로 연결됨', async () => {
    const { ctx, mom, kid } = await family()
    let opened = 0
    await guardianView(<FamilyRoom onBack={() => undefined} settings={() => (opened += 1)} />, ctx, mom, kid)
    await clickRole('폰 설정')
    expect(opened).toBe(1)
  })
  it('UT-F5-02: 조금 뒤 간격 20분 → 아이 폰 K2에서 20분 간격으로 다시 묻기', async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<KidPhoneSettings onBack={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
    await tap('F5-recheck-20')
    await waitFor(async () =>
      expect((await ctx.store.select('person_setting', { person_id: kid }))[0].recheck_interval_min).toBe(20),
    )
    cleanup()
    await kidHurt(ctx, kid, 15) // 20분이 안 됨 → 아직 안 물음
    await kidView(ctx, kid)
    expect(at()).toBe('K4')
    cleanup()
    const real = Date.now
    Date.now = () => real() + 6 * 60_000 // 21분 → 물음
    try {
      await kidView(ctx, kid)
      expect(at()).toBe('K2r')
    } finally {
      Date.now = real
    }
  })
  it('UT-F5-04: "많이 아파요 바로 알리기"를 끄면 위험 소식 알림 설정이 꺼짐으로 저장', async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<KidPhoneSettings onBack={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
    expect(screen.getByTestId('F5-risk').getAttribute('aria-checked')).toBe('true')
    await tap('F5-risk')
    await waitFor(async () => {
      const p = (await ctx.store.select('alert_pref', { person_id: kid, receiver_id: mom, kind: 'risk_card' }))[0]
      expect(p.enabled).toBe(false)
    })
  })
  it('UT-F5-06: 직접 적어 보내기를 끄면 아이 폰 적기 칸이 사라짐', async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<KidPhoneSettings onBack={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
    expect(screen.getByText('끄면 고른 말만 보낼 수 있어요')).toBeTruthy()
    await tap('F5-free')
    await waitFor(async () =>
      expect((await ctx.store.select('person_setting', { person_id: kid }))[0].child_free_text).toBe(false),
    )
    cleanup()
    await kidView(ctx, kid)
    expect(screen.queryByTestId('K4-write')).toBeNull()
  })

  const phraseView = async () => {
    const { ctx, mom, kid } = await family()
    await guardianView(<PhraseEdit kind="cheer" person={kid} onDone={() => undefined} />, ctx, mom, kid)
    return { ctx, mom, kid }
  }
  const cheerRows = async (ctx: Ctx, kid: string) =>
    (await ctx.store.select('phrase', { person_id: kid, kind: 'cheer' }, 'sort_order')).filter((r) => !r.deleted_at)
  it('UT-F6-02 · UT-F6-03: 첫 줄 위로는 꺼져 있고, 빈칸은 더하기가 꺼짐', async () => {
    await phraseView()
    const ups = screen.getAllByRole('button', { name: '위로' }) as HTMLButtonElement[]
    expect(ups[0].disabled).toBe(true)
    expect(ups[1].disabled).toBe(false)
    expect((screen.getByRole('button', { name: '더하기' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('더할 말'), { target: { value: '   ' } })
    expect((screen.getByRole('button', { name: '더하기' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('UT-F6-04: 기본 문구뿐일 때 처음 고치면 기본 문구를 줄로 옮긴 뒤 고침', async () => {
    const { ctx, kid } = await phraseView()
    expect(await cheerRows(ctx, kid)).toHaveLength(0)
    await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: '고치기' })[0])) // 첫 줄
    fireEvent.change(screen.getByLabelText('고칠 말'), { target: { value: '최고예요!' } })
    const save = screen.getAllByRole('button', { name: '고치기' }).find((b) => b.className.includes('primary'))!
    await act(async () => void fireEvent.click(save))
    const rows = await waitFor(async () => {
      const r = await cheerRows(ctx, kid)
      expect(r.length).toBe(4)
      return r
    })
    expect(rows.map((r) => String(r.text))).toContain('최고예요!')
  })
  it('UT-F6-05: 고치기 → 저장하면 그 줄이 바뀌고(아이 폰 응원 문구) 다른 줄은 그대로', async () => {
    const { ctx, kid } = await phraseView()
    const edit = screen.getAllByRole('button', { name: '고치기' })[0]
    await act(async () => void fireEvent.click(edit))
    const input = screen.getByLabelText('고칠 말')
    fireEvent.change(input, { target: { value: '대단해요!' } })
    const save = screen.getAllByRole('button', { name: '고치기' }).find((b) => b.className.includes('primary'))!
    expect(save).toBeTruthy()
    await act(async () => {
      fireEvent.click(save)
      await settle(40)
    })
    const rows = await cheerRows(ctx, kid)
    expect(rows.map((r) => String(r.text))[0]).toBe('대단해요!')
    expect(rows.length).toBe(4)
  })
  it('UT-F6-06: 빼기 → 목록에서 빠짐', async () => {
    const { ctx, kid } = await phraseView()
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: '빼기' })[0])
      await settle(40)
    })
    expect(await cheerRows(ctx, kid)).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: '빼기' })).toHaveLength(3)
  })
})
