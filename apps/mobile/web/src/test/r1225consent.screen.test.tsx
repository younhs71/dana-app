// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { OVERSEAS, SENSITIVE } from '../data/consentText'
import { newId } from '../data/store'
import { PlaceList } from '../screens/Body'
import { MyInfo } from '../screens/Settings'
import { makeCtx, renderWith } from './render'

/** 신고 R-1220-13(아픈 곳 지우기) · R-1220-14(처음 동의 버튼) */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

async function setup(birth_year = 1980) {
  const ctx = makeCtx()
  const id = await memoryPeople(ctx.store, ctx.me).createMe({
    display_name: '하늘이',
    birth_year,
    relation: 'self',
    phone_kind: 'own',
  })
  ctx.me.id = id
  return { ctx, id }
}

describe('R-1220-13 · 14', () => {
  it('아픈 곳 이름을 눌러 지우면 목록에서 없어지고 적은 기록은 남는다', async () => {
    const { ctx, id } = await setup()
    const place = newId()
    await ctx.store.write('symptom_place', { id: place, person_id: id, name: '무릎', sort_order: 99, visible: true })
    await ctx.store.write('symptom_record', { id: newId(), person_id: id, place_id: place, place_name: '무릎' })
    renderWith(<PlaceList onBack={vi.fn()} />, ctx, id)
    await settle()
    fireEvent.click(screen.getByText('무릎'))
    expect(screen.getByText('무릎을 지울까요?')).toBeTruthy()
    fireEvent.click(screen.getByTestId('S0-delete'))
    await settle()
    expect(screen.queryByText('무릎')).toBeNull()
    expect(await ctx.store.select('symptom_record', { place_id: place })).toHaveLength(1)
  })
  it('동의 줄이 없으면 가입 화면과 같은 한 줄: 체크해야 동의하기가 되고, 셋이 한 번에 남는다', async () => {
    const { ctx, id } = await setup()
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, id, id)
    await settle()
    // 체크 전에는 저장되지 않는다
    fireEvent.click(screen.getByTestId('X7-agree'))
    await settle()
    expect(await ctx.store.select('consent', { person_id: id })).toHaveLength(0)
    const box = screen.getByRole('button', { name: /건강 정보 수집 · 서버 보관 동의/ })
    fireEvent.click(screen.getByText('자세히'))
    expect(screen.getByText(SENSITIVE.lead)).toBeTruthy()
    expect(screen.getByText(OVERSEAS.lead)).toBeTruthy()
    fireEvent.click(box)
    fireEvent.click(screen.getByTestId('X7-agree'))
    await settle()
    const rows = await ctx.store.select('consent', { person_id: id })
    expect(rows.map((r) => r.kind).sort()).toEqual(['overseas', 'sensitive', 'share'])
    expect(rows.every((r) => r.granted)).toBe(true)
    expect(screen.queryByTestId('X7-agree')).toBeNull()
  })
  it('Google 가입 동의만 있는 사람에게도 동의하기가 보인다(IDN-3)', async () => {
    const { ctx, id } = await setup()
    await ctx.store.write('consent', { id: newId(), person_id: id, kind: 'account', granted: true, at: '1' })
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(screen.getByTestId('X7-agree')).toBeTruthy()
  })
  it('14세 이하는 여기서 동의하지 않는다(법정대리인 확인)', async () => {
    const { ctx, id } = await setup(new Date().getFullYear() - 10)
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(screen.queryByTestId('X7-agree')).toBeNull()
  })
  it('UT-X7s-G1: 보호자 본인에게는 건강 정보 동의를 묻지 않고, 한 가입 동의에 내 이름이 보인다(D-0102-06)', async () => {
    const { ctx, id } = await setup()
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '단풍',
      birth_year: 1995,
      relation: 'other',
      phone_kind: 'own',
      guardian_name: '엄마',
    })
    await ctx.store.write('consent', {
      id: newId(),
      person_id: id,
      given_by: id,
      kind: 'account',
      granted: true,
      at: '2026-12-28T03:00:00Z',
    })
    renderWith(<MyInfo focus="consent" who={id} onBack={vi.fn()} />, ctx, id, kid)
    await settle()
    expect(screen.queryByTestId('X7-agree')).toBeNull()
    expect(screen.getByText('건강 정보 동의는 환자가 해요. 보호자는 하지 않아도 돼요')).toBeTruthy()
    expect(screen.getByText(/동의함 · 12월 28일 · 하늘이/)).toBeTruthy()
    expect(screen.queryByText(/서버로 가지 않아요/)).toBeNull()
  })
})
