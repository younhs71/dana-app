// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { DayRecords, NightClose, SymptomRecord } from '../screens/Body'
import { ChatRoom } from '../screens/ChatRoom'
import { GuardianHome, WhoRecord } from '../screens/GuardianHome'
import { KidRoom } from '../screens/KidRoom'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** D-1226-28: 환자가 '대신 적기'를 끄면 보호자 폰에서 적는 길이 사라지고, 보기 · 응원은 남는다 */
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))))
const none = () => undefined

async function pair(permission: 'manage' | 'view', phone_kind: 'own' | 'child' = 'own') {
  const { ctx, me } = await selfCtx(1985, '엄마')
  const pid = await memoryPeople(ctx.store, ctx.me).createOther({
    display_name: '하늘이',
    birth_year: phone_kind === 'child' ? 2016 : 1990,
    relation: phone_kind === 'child' ? 'child' : 'other',
    phone_kind,
    guardian_name: '엄마',
  })
  const link = (await ctx.store.select('care_link', { person_id: pid }))[0]
  await ctx.store.write('care_link', { id: link.id, permission })
  const bundle = newId()
  await ctx.store.write('med_bundle', { id: bundle, person_id: pid, kind: 'bundle', name: '묶음', status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: newId(),
    person_id: pid,
    bundle_id: bundle,
    slot: null,
    fixed_time: '00:00',
    starts_date: todayIso(),
    ends_date: null,
  })
  return { ctx, me, pid, link }
}
const room = () => <ChatRoom onBack={none} addMed={none} go={none} />

describe('D-1226-28 대신 적기를 끈 뒤 보호자 폰', () => {
  it('UT-C1-28: 끄면 대화방에 답 줄 · 대신 적기 · 적는 칸이 없고 응원만, 켜면 그대로', async () => {
    const off = await pair('view')
    const r = renderWith(room(), off.ctx, off.me, off.pid)
    await flush()
    expect(screen.queryByTestId('C1-answer-bar')).toBeNull()
    expect(screen.queryByTestId('C1-record')).toBeNull()
    expect(screen.queryByText(/답 안 한 물음/)).toBeNull()
    expect(screen.getByTestId('C1-cheer')).toBeTruthy()
    fireEvent.click(screen.getByTestId('C1-plus'))
    expect([...document.querySelectorAll('.plus-item')].map((x) => x.textContent)).toEqual(['진료 한 장', '달력'])
    r.unmount()
    const on = await pair('manage')
    renderWith(room(), on.ctx, on.me, on.pid)
    await flush()
    expect(screen.getByTestId('C1-answer-bar')).toBeTruthy()
  })
  it('UT-C1-28b: 보고 있는 동안 꺼지면(받아 오면) 바로 사라진다', async () => {
    const { ctx, me, pid, link } = await pair('manage')
    renderWith(room(), ctx, me, pid)
    await flush()
    expect(screen.getByTestId('C1-answer-bar')).toBeTruthy()
    await ctx.store.write('care_link', { id: link.id, permission: 'view' })
    ctx.store.sync = async () => true
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6000)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await flush()
    vi.restoreAllMocks()
    expect(screen.queryByTestId('C1-answer-bar')).toBeNull()
  })
  it('UT-S1-28: 적는 화면(S1 · 오늘 정리 · 누구 기록)으로 들어와도 적기 전에 이유를 알려 준다', async () => {
    const { ctx, me, pid } = await pair('view')
    for (const ui of [
      <SymptomRecord onBack={none} onImportant={none} editList={none} />,
      <NightClose onBack={none} onDone={none} />,
    ]) {
      const r = renderWith(ui, ctx, me, pid)
      await flush()
      expect(screen.getByTestId('proxy-off').textContent).toBe('하늘이가 대신 적기를 켜면 적을 수 있어요')
      r.unmount()
    }
    renderWith(<WhoRecord onClose={none} symptom={none} />, ctx, me, pid)
    await flush()
    fireEvent.click(screen.getByTestId(`GR1-${pid}`))
    await flush()
    expect(screen.getByTestId('proxy-off')).toBeTruthy()
  })
  it('UT-F3-28: 아이 방 · 보호자 홈도 상태기록 · 대신 적기가 없고 대화하기는 남는다', async () => {
    const { ctx, me, pid } = await pair('view', 'child')
    const r = renderWith(<KidRoom onBack={none} settings={none} phrases={none} />, ctx, me, pid)
    await flush()
    expect(screen.queryByTestId('F3-record')).toBeNull()
    fireEvent.click(screen.getByTestId('F3-talk'))
    await flush()
    expect(screen.getByTestId('screen-F4')).toBeTruthy()
    expect(screen.queryByText('응원 문구 고치기 ›')).toBeNull()
    r.unmount()
    renderWith(<GuardianHome openRoom={none} records={none} meds={none} phone={none} />, ctx, me, pid)
    await flush()
    expect(screen.getByText(/기록이 아직 없어요/)).toBeTruthy()
    expect(screen.queryByTestId('GM2-proxy')).toBeNull()
  })
  it('UT-R1-28: 지난 기록은 보이고 고치기는 없다', async () => {
    const { ctx, me, pid } = await pair('view')
    renderWith(<DayRecords onBack={none} />, ctx, me, pid)
    await flush()
    expect(screen.queryByText('약 기록 고치기 · 더하기 ›')).toBeNull()
  })
})
