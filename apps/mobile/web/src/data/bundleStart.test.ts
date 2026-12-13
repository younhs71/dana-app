import { describe, expect, it } from 'vitest'
import { memoryStore } from './store'
import { hasOtherActiveBundle, startBundleOn } from './bundleStart'

/** SC04(희성님 12/13 결정): 먹는 약봉투가 있을 때만 · 고른 날로 시작일과 끝나는 날을 같이 옮김 */
describe('SC04 새 약은 언제부터', () => {
  async function setup() {
    const s = memoryStore(() => 'me')
    await s.write('med_bundle', {
      id: 'old',
      person_id: 'p',
      kind: 'bundle',
      name: '11/24 소아과 약',
      status: 'active',
    })
    await s.write('dose_schedule', {
      id: 'so',
      person_id: 'p',
      bundle_id: 'old',
      starts_date: '2026-11-24',
      ends_date: null,
    })
    // MN33 '새 처방으로 바꾸기'로 어제(12/6)까지 끝낸 지난 약
    await s.write('schedule_item', {
      id: 'io',
      person_id: 'p',
      schedule_id: 'so',
      medication_id: 'mo',
      ends_date: '2026-12-06',
    })
    await s.write('med_bundle', { id: 'new', person_id: 'p', kind: 'bundle', name: '12/7 소아과 약', status: 'active' })
    await s.write('medication', { id: 'm1', person_id: 'p', bundle_id: 'new', days_supply: 5, ends_date: '2026-12-11' })
    await s.write('medication', { id: 'm2', person_id: 'p', bundle_id: 'new', days_supply: 3, ends_date: '2026-12-09' })
    await s.write('dose_schedule', {
      id: 'sn',
      person_id: 'p',
      bundle_id: 'new',
      starts_date: '2026-12-07',
      ends_date: '2026-12-11',
    })
    await s.write('schedule_item', { id: 'i1', person_id: 'p', schedule_id: 'sn', medication_id: 'm1' })
    await s.write('schedule_item', { id: 'i2', person_id: 'p', schedule_id: 'sn', medication_id: 'm2' })
    return s
  }

  it('다른 약봉투를 먹는 중일 때만', async () => {
    const s = await setup()
    expect(await hasOtherActiveBundle(s, 'p', 'new')).toBe(true)
    await s.write('med_bundle', { id: 'old', status: 'ended' })
    expect(await hasOtherActiveBundle(s, 'p', 'new')).toBe(false)
  })

  it('내일 아침부터: 새 약 시작 · 끝나는 날을 하루 옮기고, 지난 약은 오늘까지', async () => {
    const s = await setup()
    await startBundleOn(s, 'p', 'new', '2026-12-08', '2026-12-07')
    const med = async (id: string) => (await s.select('medication', { id }))[0]
    expect((await med('m1')).ends_date).toBe('2026-12-12')
    expect((await med('m2')).ends_date).toBe('2026-12-10')
    const sn = (await s.select('dose_schedule', { id: 'sn' }))[0]
    expect([sn.starts_date, sn.ends_date]).toEqual(['2026-12-08', '2026-12-12'])
    expect((await s.select('schedule_item', { id: 'i1' }))[0].starts_date).toBe('2026-12-08')
    expect((await s.select('schedule_item', { id: 'io' }))[0].ends_date).toBe('2026-12-07')
  })

  it('오늘 저녁부터: 지난 약은 어제 끝 그대로', async () => {
    const s = await setup()
    await startBundleOn(s, 'p', 'new', '2026-12-07', '2026-12-07')
    expect((await s.select('schedule_item', { id: 'io' }))[0].ends_date).toBe('2026-12-06')
    expect((await s.select('dose_schedule', { id: 'sn' }))[0].ends_date).toBe('2026-12-11')
  })
})
