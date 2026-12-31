// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { noteSwitches } from '../app/switches'
import { setCommunityApi } from '../data/community/api'
import { setConditionApi } from '../data/conditionList'
import { all, at, click, flush, has, start, tap, type } from './community.kit'

/** 모임 알림을 누른 뒤(COM-6, 명세 v4.109 '모임 알림' · CMG5a · CMT3) */
const push = (id: string, how = '') => start({ how: `joined,two,${how}`, from: [{ at: 'push', id }] })
const calls = (api: { calls: { method: string; path: string; body?: unknown }[] }, method: string, end: string) =>
  api.calls.filter((c) => c.method === method && c.path.endsWith(end))

afterEach(() => {
  setCommunityApi(null)
  setConditionApi(null)
  noteSwitches({})
})

describe('알림이 가리키는 곳', () => {
  it('FR-COM-023: 새 이야기와 답글은 그 대화방, 댓글은 그 글, 열린 모임은 들어가기 전에', async () => {
    await push('p-room')
    await flush()
    expect(at()).toBe('CMG2')
    await push('p-post')
    await flush()
    expect(at()).toBe('CM7')
    await push('p-entry')
    await flush()
    expect(['CMG1', 'CMG2']).toContain(at())
  })
  it('FR-COM-023: 지워졌거나 남의 알림이면 한 줄만 보이고 뒤로 갈 수 있다', async () => {
    await push('p-none')
    await flush()
    expect(has('지워진 글이에요')).toBe(true)
  })
})

describe('부탁을 받은 사람', () => {
  it('UT-CMG5a-01: 비우면 안내하고, 답은 그 방으로 가며, 넘어가기와 그만 받기가 따로 있다', async () => {
    const { api } = await push('p-lived')
    await flush()
    expect(at()).toBe('CMG5a')
    expect(has(/첫 입원을 앞둔 분/) && has('무엇을 챙겨 가면 좋을까요?')).toBe(true)
    await tap('CMG5a-next')
    expect(has('겪은 이야기를 적어 주세요')).toBe(true)
    expect(calls(api, 'POST', '/answer')).toEqual([])
    expect(document.activeElement).toBe(document.querySelector('[data-testid="CMG5a-text"]')) // 화면명세 2.6: 열리면 바로 커서
    await type('CMG5a-text', '슬리퍼와 긴 충전선이요')
    await tap('CMG5a-next')
    await flush()
    expect(calls(api, 'POST', '/answer').map((c) => (c.body as { text: string }).text)).toEqual([
      '슬리퍼와 긴 충전선이요',
    ])
    expect(at()).toBe('CMG2')
  })
  it('UT-CMG5a-01: 이번에는 넘어가기 · 부탁 그만 받기', async () => {
    let { api } = await push('p-lived')
    await flush()
    await tap('CMG5a-skip')
    await flush()
    expect(calls(api, 'POST', '/skip').length).toBe(1)
    ;({ api } = await push('p-lived'))
    await flush()
    await tap('CMG5a-stop')
    await flush()
    expect(calls(api, 'DELETE', '/lived').length).toBe(1)
  })
})

describe('보호자 폰', () => {
  it('UT-CMT3-01: 모임 이름과 들어간 날만 보이고, 막는 단추는 없다. 약속과 운영팀으로 이어진다', async () => {
    await push('p-peer')
    await flush()
    expect(at()).toBe('CMT3')
    expect(has('12월 7일에 들어갔어요') && has(/또래 방에 들어갔어요/)).toBe(true)
    expect(has(/내보내|나가기/)).toBe(false)
    await tap('CMT3-rule')
    expect(all('sheet').length + document.querySelectorAll('.cm-promises li').length).toBeGreaterThan(3)
    expect(has(/추천하면/)).toBe(false)
    await click(document.querySelector('.sheet .close')!)
    await tap('CMT3-ask')
    await flush()
    expect(at()).toBe('CM8q')
    expect(all('CMT3-ask').length).toBe(0)
  })
})
