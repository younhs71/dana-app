// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { memoryStore, newId, todayIso } from '../data/store'
import { KidRoom } from '../screens/KidRoom'
import { KidShell } from '../screens/Kid'
import { setFor } from '../app/personKeys'
import { PhraseEdit } from '../screens/KidSettings'
import { MyFace } from '../screens/MyFace'
import { faceOf, FACES } from '../ui/faces'
import { makeCtx, renderWith } from './render'

/** 희성님 재결정(12/13 07:37): C-1 X7c 내 캐릭터 · C-2 보호자마다 응원 문구 · B-5 부르는 말 */
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })

async function family() {
  const ctx = makeCtx()
  // 대신 적은 사람(entered_by)이 이 폰 사람(엄마)이 되게
  ctx.store = memoryStore(() => ctx.me.id ?? 'local')
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '민지', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({
    display_name: '하늘이',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
    guardian_name: '엄마',
  })
  return { ctx, mom, kid }
}

afterEach(cleanup)

describe('C-1 X7c 내 캐릭터', () => {
  it('기본 얼굴은 처음 이은 순서대로, 고르면 그 얼굴', () => {
    const links = [
      { id: '1', person_id: 'k', guardian_id: 'mom', created_at: '2026-01-01' },
      { id: '2', person_id: 'k', guardian_id: 'dad', created_at: '2026-01-02' },
      { id: '3', person_id: 'k', guardian_id: 'k', created_at: '2026-01-00' },
    ]
    expect(faceOf(links, 'k', 'mom')).toBe(FACES[0].id)
    expect(faceOf(links, 'k', 'dad')).toBe(FACES[1].id)
    expect(faceOf([{ ...links[1], face: 'frog' }, links[0]], 'k', 'dad')).toBe('frog')
  })

  it('6종에서 고르고 이걸로 할게요 → 내 관계 줄에 저장, F3 대신 적은 줄에 그 얼굴', async () => {
    const { ctx, mom, kid } = await family()
    renderWith(<MyFace onBack={() => undefined} />, ctx, mom, mom)
    await settle()
    expect(screen.getByText(/엄마가 대신.{1,2}적은 기록 옆/)).toBeTruthy()
    for (const f of FACES) expect(screen.getByTestId(`X7c-${f.id}`)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByTestId('X7c-cat'))
    })
    expect(screen.getByTestId('X7c-cat').getAttribute('aria-checked')).toBe('true')
    // 진짜 응원처럼 보이던 예시 칸은 없다(R-0101-03)
    expect(screen.queryByTestId('X7c-preview')).toBeNull()
    expect(screen.queryByText(/응원 · 잘했어/)).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByTestId('X7c-save'))
    })
    await settle()
    const link = (await ctx.store.select('care_link', { person_id: kid, guardian_id: mom }))[0]
    expect(link.face).toBe('cat')
    cleanup()

    // 엄마가 대신 먹였어요 → F3 줄에 고양이 얼굴
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    const sched = newId()
    await ctx.store.write('dose_schedule', {
      id: sched,
      person_id: kid,
      bundle_id: b,
      slot: null,
      fixed_time: '00:00',
      starts_date: todayIso(),
      ends_date: null,
    })
    renderWith(<KidRoom onBack={() => undefined} settings={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByTestId('F3-record'))
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('F3b-taken'))
    })
    await settle()
    expect(screen.getByText('✓ 먹였어요')).toBeTruthy()
    expect(document.querySelector('.kid-answer [data-face="cat"]')).toBeTruthy()
    expect(screen.getByText(/엄마가 대신 ·/)).toBeTruthy()
    cleanup()

    // 아이 폰(K4)에서도 같은 얼굴: 물음 '먹었어요?' 다음에 고양이 얼굴 + '먹였어요' + '엄마가 대신 · 시각'
    setFor('dana.kidIntro', kid, '1')
    renderWith(<KidShell />, ctx, kid)
    await settle()
    const proxy = screen.getByTestId('K4-proxy')
    expect(proxy.querySelector('[data-face="cat"]')).toBeTruthy()
    expect(proxy.textContent).toContain('먹였어요')
    expect(proxy.textContent).toMatch(/엄마가 대신 · \d{1,2}:\d{2}/)
    expect(screen.getByText(/먹었어요\?$/)).toBeTruthy()
  })
})

describe('C-2 응원 문구는 보호자마다', () => {
  it('F6: 아빠가 고친 응원 문구는 엄마 화면에 안 보이고, 안내에 아빠 폰은 따로', async () => {
    const { ctx, mom, kid } = await family()
    const dad = newId()
    await ctx.store.write('person', { id: dad, display_name: '준호', relation: 'self', phone_kind: 'own' })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: dad, guardian_name: '아빠' })
    await ctx.store.write('phrase', {
      id: newId(),
      person_id: kid,
      kind: 'cheer',
      text: '아빠 문구',
      sort_order: 0,
      guardian_id: dad,
    })
    renderWith(<PhraseEdit kind="cheer" person={kid} onDone={() => undefined} />, ctx, mom, kid)
    await settle()
    expect(screen.queryByText('아빠 문구')).toBeNull()
    expect(screen.getByText('엄마가 금방 갈게')).toBeTruthy()
    // 아래 '○○ 폰의 문구는 따로예요' 줄은 뺌(희성님 12/26 F6 '문구 삭제')
    expect(screen.queryByText(/폰의 문구는 따로예요/)).toBeNull()
    // 엄마가 더한 문구는 엄마 것(guardian_id)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('더할 말'), { target: { value: '엄마 새 문구' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByText('더하기'))
    })
    await settle()
    const mine = (await ctx.store.select('phrase', { person_id: kid, kind: 'cheer' })).filter(
      (r) => r.guardian_id === mom,
    )
    expect(mine.map((r) => r.text)).toContain('엄마 새 문구')
    expect(mine.length).toBe(5)
  })
})

describe('B-5 부르는 말 필수', () => {
  it('챙길 사람을 더할 때 적은 부르는 말이 관계 줄에 남는다', async () => {
    const { ctx, mom, kid } = await family()
    const link = (await ctx.store.select('care_link', { person_id: kid, guardian_id: mom }))[0]
    expect(link.guardian_name).toBe('엄마')
  })
})
