// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteSwitches } from '../app/switches'
import { setCommunityApi } from '../data/community/api'
import { setConditionApi } from '../data/conditionList'
import { ChatList } from '../screens/ChatList'
import { all, at, click, flush, has, id, row, start, tap, type } from './community.kit'
import { renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** 모임 들어가기(COM-2 나, 명세 v4.109 C7c · CM1 · CM2 · CM3). 모임 서버는 메모리(data/community/demo.ts) */
const COND: [string, string][] = [['demo-11', '[병 이름 11]']]
const names = (scope: string) => all(`${scope}-group`).map((e) => e.querySelector('b')?.textContent)
afterEach(() => {
  setCommunityApi(null)
  setConditionApi(null)
  noteSwitches({})
})

describe('대화 목록 · 내 병 모임', () => {
  it('UT-C7c-01: 모두의 방이 맨 위, 내 묶음의 환우 모임과 환우 가족 모임', async () => {
    await start({ how: 'patient', conds: COND })
    expect(names('C7c')).toEqual(['다나 모두의 방', '암 · 혈액 환우 모임', '암 · 혈액 환우 가족 모임'])
    // 희성님 1/1 17:12: '다른 모임 찾기'는 모임 줄들 맨 아래
    expect(id('C7c-find').textContent).toContain('다른 모임 찾기')
    expect(id('C7c-find').nextElementSibling).toBeNull()
    expect(row('C7c-group', '환우 모임').textContent).toContain('[병 이름 11]')
  })
  it('UT-C7c-02: 보호자 폰에는 환우 가족 모임만', async () => {
    await start({ conds: COND, kids: 1 })
    expect(names('C7c')).toEqual(['다나 모두의 방', '암 · 혈액 환우 가족 모임'])
  })
  it('UT-C7c-03: 추천은 세 개까지, 같은 묶음은 한 번만', async () => {
    await start({
      how: 'patient',
      conds: [...COND, ['demo-12', '[병 이름 12]'], ['demo-23', '[병 이름 23]'], ['demo-43', '[병 이름 43]']],
    })
    const seen = names('C7c').slice(1)
    expect(seen).toHaveLength(3)
    expect(new Set(seen).size).toBe(3)
  })
  it('UT-C7c-04 · 05: 모임이 닫혀 있으면 모임이라는 말이 없다', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<ChatList tab={vi.fn()} open={vi.fn()} family={vi.fn()} />, ctx, me, me)
    await flush(60)
    expect(document.body.textContent).not.toMatch(/모임|모두의 방/)
  })
  it('UT-C7c-07: 안 열린 모임은 기다리는 수와 알림 받기', async () => {
    const { api } = await start({ how: 'patient', conds: [['demo-29', '[병 이름 29]']] })
    const line = () => row('C7c-group', '희귀 · 유전 환우 모임')
    expect(line().textContent).toContain('아직 열리지 않았어요 · 3명이 기다려요')
    await click(line())
    await flush()
    expect(line().textContent).toContain('4명')
    expect(line().getAttribute('aria-pressed')).toBe('true')
    await click(line())
    await flush()
    expect(line().textContent).toContain('3명')
    // 병 번호도 병 이름도 서버로 가지 않는다
    expect(JSON.stringify(api.calls)).not.toMatch(/demo-|병 이름/)
  })
  it('UT-C7n-01: 병을 안 골라도 모두의 방이 있고, 병 고르기로 갈 수 있다', async () => {
    await start({ how: 'patient' })
    expect(names('C7n')).toEqual(['다나 모두의 방'])
    await tap('C7n-pick')
    expect(at()).toBe('CMD1')
  })
  it('UT-C7ct-01: 14~19살에게는 또래 모임만', async () => {
    await start({ how: 'teen', conds: [['demo-60', '[병 이름 60]']], born: new Date().getFullYear() - 15 })
    expect(names('C7ct')).toEqual(['다나 또래 방', '소아암 · 혈액 또래 모임'])
    expect(has(/환우/)).toBe(false)
  })
  it('안 읽은 수는 줄과 아래 탭 숫자에 더한다. 연결이 없으면 다시 해 보기', async () => {
    const { api } = await start({ how: 'joined' })
    api.groups[0].mine!.unread = 2
    api.groups[1].mine!.unread = 5
    api.fail = 'offline'
    const { ctx, me } = await selfCtx()
    document.body.innerHTML = ''
    renderWith(<ChatList tab={vi.fn()} open={vi.fn()} family={vi.fn()} community={vi.fn()} />, ctx, me, me)
    await flush(60)
    expect(has('연결되면 모임이 보여요')).toBe(true)
    await tap('C7c-retry')
    await flush()
    expect(screen.getByLabelText('안 읽은 이야기 5개')).toBeTruthy()
    expect(id('tab-unread').textContent).toBe('7')
  })
})

describe('모임 찾기 · 요청', () => {
  it('UT-CM1-01: 내 묶음이 위, 나머지가 아래. 찾는 말은 서버로 안 간다', async () => {
    const { api } = await start({ how: 'patient', conds: COND, from: [{ at: 'find' }] })
    const all1 = names('CM1')
    expect(all1.slice(0, 2)).toEqual(['암 · 혈액 환우 모임', '암 · 혈액 환우 가족 모임'])
    expect(all1.length).toBeGreaterThan(5)
    await type('CM1-search', '[병 이름 23]')
    expect(names('CM1').every((n) => n!.startsWith('이식'))).toBe(true)
    expect(JSON.stringify(api.calls)).not.toMatch(/병 이름/)
  })
  it('UT-CM1f-01: 꽉 찬 모임은 기다리는 수를 알리고 들어가서 기다릴 수 있다', async () => {
    await start({ how: 'patient', conds: COND, from: [{ at: 'find' }] })
    await click(row('CM1-group', '이식 · 투석 환우 모임'))
    expect(at()).toBe('CM1f')
    expect(id('screen-CM1f').textContent).toContain('기다리는 사람 6명 · 10명이 되면 열려요')
    await click(within(id('screen-CM1f')).getByRole('button', { name: '들어가서 기다리기' }))
    expect(at()).toBe('CM2')
  })
  it('UT-CM1r-01: 요청을 보내고 거둔다. 같은 병 두 번은 이미 보냈다고 알린다', async () => {
    const { api } = await start({ how: 'named', from: [{ at: 'ask' }] })
    await tap('CM1r-next')
    expect(api.requests).toHaveLength(0) // 빈칸이면 보내지 않고 알려 준다
    await type('CM1r-name', '[적은 병 이름]')
    await tap('CM1r-next')
    await flush()
    expect(at()).toBe('CM1w')
    expect(id('screen-CM1w').textContent).toContain('4명이 기다리고')
    api.fail = { status: 409, data: { code: 'CMU0020' } }
    await tap('CM1w-drop')
    await flush()
    expect(has('이미 보냈어요')).toBe(true)
    await tap('CM1w-drop')
    await flush()
    expect(api.requests).toHaveLength(0)
  })
})

describe('들어가기 전에 · 내 소개', () => {
  const enter = (how: string) =>
    start({ how, conds: COND, from: [{ at: 'entry', id: how.includes('teen') ? 'teen' : 'f-0' }] })
  it('UT-CM2-01: 조건이 맞으면 동의한 뒤에 소개를 쓴다', async () => {
    await enter('')
    expect(id('screen-CM2').textContent).toContain('들어갈 수 있어요')
    expect(has(/가입한 지/)).toBe(false)
    expect(has('내 소개와 말은 이 모임 사람들이, 경험 나눔 글은 모든 모임 사람들이 봐요')).toBe(true)
    expect(id('CM2-next')).toHaveProperty('disabled', true)
    await tap('CM2-agree')
    await tap('CM2-next')
    expect(at()).toBe('CM3')
  })
  it('UT-CM2x-01 · 02: 가입 전이면 그 줄에만 할 일이 있고 다음으로 못 간다', async () => {
    await enter('new,days')
    expect(all('CM2-check-action')).toHaveLength(1)
    expect(has('가입한 지 3일이 지나야 해요')).toBe(true)
    expect(all('CM2-agree')).toHaveLength(0)
    expect(id('CM2-next')).toHaveProperty('disabled', true)
  })
  it('UT-CM2b-01: 태어난 해가 없으면 적고 이어 간다', async () => {
    const { ctx, me } = await enter('year')
    expect(has('하나만 더 하면 들어가요')).toBe(true)
    await tap('CM2-check-action')
    await tap('TPY-ok')
    await flush()
    const mine = (await ctx.store.select('person', { id: me }))[0]
    expect(Number(mine.birth_year)).toBeGreaterThan(1900)
  })
  it('UT-CMT1-01: 또래 방은 보호자에게 알리는 것을 먼저 말한다', async () => {
    await enter('teen')
    expect(at()).toBe('CMT1')
    expect(has('보호자에게는 들어왔다는 것만 알려요 · 대화는 안 보여요')).toBe(true)
  })
  it("UT-CM3-01 · UT-CMG1-01 · UT-CM3p-01: 이름만으로 들어가고, '보여요'로 켠 칸만 보낸다", async () => {
    const { api } = await start({ conds: COND, from: [{ at: 'entry', id: 'all' }] })
    expect(at()).toBe('CMG1')
    expect(has('내 소개와 글을 다나 가입자가 봐요')).toBe(true)
    await tap('CMG1-agree')
    await tap('CMG1-next')
    await tap('CM3-next')
    expect(at()).toBe('CM3') // 이름이 비면 그 자리에서 알려 준다
    expect(document.activeElement).toBe(document.querySelector('[data-testid="CM3-name"]')) // 화면명세 2.6: 열리면 바로 커서
    await type('CM3-name', '봄날')
    await tap('CM3-since-on')
    await type('CM3-since', '2년쯤')
    await tap('CM3-stage-on')
    await type('CM3-stage', '입원 준비')
    await tap('CM3-stage-off')
    await tap('CM3-next')
    expect(at()).toBe('CM3p')
    expect(id('screen-CM3p').textContent).toContain('2년쯤')
    expect(id('screen-CM3p').textContent).not.toContain('입원 준비')
    // UT-CM3-02: 이미 있는 이름이면 쓰던 것을 두고 돌아온다
    await tap('CM3p-next')
    await flush()
    expect(at()).toBe('CM3')
    expect(has('다른 분이 쓰고 있는 이름이에요')).toBe(true)
    expect(id('CM3-since')).toHaveProperty('value', '2년쯤')
    await type('CM3-name', '햇살')
    await tap('CM3-next')
    await tap('CM3p-next')
    await flush(40)
    expect(api.profile).toMatchObject({ nickname: '햇살', shown: { since: '2년쯤' } })
    expect(JSON.stringify(api.calls)).not.toContain('입원 준비')
    expect(at()).toBe('CMG2')
    expect(has(/님이 들어왔어요/)).toBe(true)
  })
  it('UT-CM3c-01: 고른 캐릭터가 소개에 그대로 보인다', async () => {
    const { api } = await enter('named')
    await tap('CM2-agree')
    await tap('CM2-next') // 소개가 있으면 바로 미리 보기
    expect(at()).toBe('CM3p')
    await tap('CM3p-side')
    await tap('CM3-face')
    await tap('CM3c-person')
    await tap('CM3c-hair-beanie')
    await tap('CM3c-next')
    await tap('CM3-next')
    await tap('CM3p-next')
    await flush(40)
    expect(api.profile?.avatar).toMatchObject({ kind: 'person', hair: 'beanie' })
  })
  it('UT-CM3-04: 1단계에는 겪어 본 일 칸이 없고 2단계에는 있다', async () => {
    await enter('named')
    await tap('CM2-agree')
    await tap('CM2-next')
    await tap('CM3p-side')
    expect(all('CM3-chip-lived-admit')).toHaveLength(0)
    document.body.innerHTML = ''
    const { api } = await enter('named,two')
    await tap('CM2-agree')
    await tap('CM2-next')
    await tap('CM3p-side')
    await tap('CM3-chip-lived-admit')
    await tap('CM3-chip-lived-back')
    await tap('CM3-chip-lived-admit')
    await tap('CM3-next')
    await act(async () => id('CM3p-next').click())
    await flush(40)
    expect(api.profile?.lived).toEqual(['back'])
  })
})
