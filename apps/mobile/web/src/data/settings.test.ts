// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { serverSupport } from './support'
import {
  PLACEHOLDERS,
  SETTING_DEFAULTS,
  fillText,
  noteSettings,
  pickSettings,
  resetSettings,
  setting,
  useSetting,
} from './settings'

describe('설정 키(P-6) — 앱 판 확인의 settings를 받아 둠', () => {
  beforeEach(() => resetSettings())

  it('받은 적이 없으면 기본값(= 지금 문구 숫자)', () => {
    expect(setting('invite_link_days')).toBe(7)
    expect(setting('invite_code_minutes')).toBe(10)
    expect(setting('snooze_choices')).toEqual([10, 20, 30, 60])
  })

  it('받으면 그 값, 다음 실행에도 마지막 값(폰에 저장)', () => {
    noteSettings({ invite_link_days: 14, snooze_choices: [15, 30] })
    expect(setting('invite_link_days')).toBe(14)
    expect(setting('snooze_choices')).toEqual([15, 30])
    expect(JSON.parse(localStorage.getItem('dana.settings') ?? '{}').invite_link_days).toBe(14)
  })

  it('옛 서버 · 실패(settings 없음 · 빈 덩어리)는 마지막 값을 지킨다', () => {
    noteSettings({ code_tries: 7 })
    noteSettings(undefined)
    noteSettings({})
    noteSettings('망가짐')
    expect(setting('code_tries')).toBe(7)
  })

  it('모양이 틀린 값 · 모르는 키는 버리고, 받은 덩어리에 없는 키는 기본값', () => {
    noteSettings({ invite_link_days: 14 })
    noteSettings({
      transfer_hours: '24',
      code_tries: 1.5,
      snooze_choices: ['a'],
      new_key_from_server: 3,
      erase_days: 45,
    })
    expect(setting('transfer_hours')).toBe(24)
    expect(setting('code_tries')).toBe(5)
    expect(setting('snooze_choices')).toEqual([10, 20, 30, 60])
    expect(setting('erase_days')).toBe(45)
    expect(setting('invite_link_days')).toBe(7)
    expect(pickSettings({ new_key_from_server: 3 })).toEqual({})
  })

  it('useSetting은 값이 바뀌면 다시 그린다', () => {
    const { result } = renderHook(() => useSetting('invite_code_minutes'))
    expect(result.current).toBe(10)
    act(() => noteSettings({ invite_code_minutes: 15 }))
    expect(result.current).toBe(15)
  })

  it('fillText: 자리표시자를 지금 값으로, 모르는 이름은 그대로', () => {
    const t = '초대 링크는 {invite_days}일 안에 한 번, 코드는 {code_minutes}분 동안 쓸 수 있어요'
    expect(fillText(t)).toBe('초대 링크는 7일 안에 한 번, 코드는 10분 동안 쓸 수 있어요')
    noteSettings({ invite_link_days: 3, invite_code_minutes: 20 })
    expect(fillText(t)).toBe('초대 링크는 3일 안에 한 번, 코드는 20분 동안 쓸 수 있어요')
    expect(fillText('{name}에게 {unknown_x}', { name: '하늘이' })).toBe('하늘이에게 {unknown_x}')
  })

  it('자리표시자는 모두 있는 정수 키를 가리킨다', () => {
    for (const key of Object.values(PLACEHOLDERS)) expect(typeof SETTING_DEFAULTS[key]).toBe('number')
  })

  it('앱이 켜질 때(도움 · 문의 스위치 확인) 같은 응답에서 settings를 받아 둔다', async () => {
    const call = async () => ({
      status: 200,
      data: { switches: { support: true }, settings: { transfer_hours: 48 } },
    })
    await serverSupport(call as never).enabled()
    expect(setting('transfer_hours')).toBe(48)
  })

  it('판 확인이 실패하면 값을 바꾸지 않는다', async () => {
    noteSettings({ transfer_hours: 12 })
    const call = async () => {
      throw new Error('offline')
    }
    await serverSupport(call as never).enabled()
    expect(setting('transfer_hours')).toBe(12)
  })
})
