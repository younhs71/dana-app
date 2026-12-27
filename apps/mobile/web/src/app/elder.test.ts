// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import type { Row } from '../bridge/core'
import { scale } from '../data/people'
import { noteSettings, resetSettings } from '../data/settings'
import { elderAge, elderAnswer, elderScreen, patientPhone, saveElderAnswer } from './elder'
import { noteSwitches } from './switches'

const all = { large: true, patient: true, answer: 'large' as const }

describe('어르신 화면 판단(명세 v4.97)', () => {
  beforeEach(() => {
    localStorage.clear()
    resetSettings()
  })

  it('UT-ELD-CMN-01 · 05: 스위치가 꺼졌거나 받은 적이 없으면 크게 보기를 켜도 지금 화면', () => {
    expect(elderScreen(all)).toBe(false)
    noteSwitches({ elder_ui: false })
    expect(elderScreen(all)).toBe(false)
  })

  it('스위치가 켜지고 넷 다 맞으면 어르신 화면', () => {
    noteSwitches({ elder_ui: true })
    expect(elderScreen(all)).toBe(true)
  })

  it('UT-ELD-CMN-02 · 03 · 04: 보호자 폰 · 아이 폰 · 크게 보기 끔은 지금 화면', () => {
    noteSwitches({ elder_ui: true })
    const own = { id: 'p1', phone_kind: 'own' } as unknown as Row
    const kid = { id: 'p2', phone_kind: 'child' } as unknown as Row
    expect(patientPhone(own, false)).toBe(true)
    expect(patientPhone(own, true)).toBe(false)
    expect(patientPhone(kid, false)).toBe(false)
    expect(patientPhone(undefined, false)).toBe(false)
    expect(elderScreen({ ...all, patient: false })).toBe(false)
    expect(elderScreen({ ...all, large: false })).toBe(false)
  })

  it('전부터 크게 보기를 쓰던 폰: 화면 크기 물음에 답하기 전에는 그대로, 보통을 고르면 그대로', () => {
    noteSwitches({ elder_ui: true })
    expect(elderAnswer()).toBeNull()
    expect(elderScreen({ ...all, answer: elderAnswer() })).toBe(false)
    saveElderAnswer('normal')
    expect(elderScreen({ ...all, answer: elderAnswer() })).toBe(false)
    saveElderAnswer('large')
    expect(elderScreen({ ...all, answer: elderAnswer() })).toBe(true)
  })

  it('UT-ELD-CMN-06 · 07: 74세는 아니고 75세부터 권한다. 관리자 웹에서 바꾼 나이를 따른다', () => {
    expect([elderAge(1952, 2026), elderAge(1951, 2026), elderAge(null, 2026)]).toEqual([false, true, false])
    noteSettings({ elder_from_age: 70 })
    expect([elderAge(1957, 2026), elderAge(1956, 2026)]).toEqual([false, true])
  })

  it('UT-ELD-CMN-08: 새로 만드는 사람은 나이와 상관없이 어른 5단계, 13세 이하만 아이 3단계', () => {
    expect([scale(1950, 2026), scale(1990, 2026), scale(null, 2026), scale(2013, 2026)]).toEqual([
      'adult5',
      'adult5',
      'adult5',
      'child3',
    ])
  })
})
