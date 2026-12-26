// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { SENSITIVE } from '../data/consentText'
import { CONSENT_TEXT_VERSION, consentTextVersion } from '../data/people'
import { noteSettings, resetSettings, fillText } from '../data/settings'
import { ConsentTable } from '../ui/ConsentTable'

/** 설정값 전환 S2(희성님 12/20): 동의서 속 기간 숫자가 바뀔 때만 동의 문구 판이 올라가 다시 동의를 받는다 */
afterEach(() => {
  cleanup()
  resetSettings()
  localStorage.clear()
})

describe('S2 동의 문구', () => {
  it('기본값이면 지금과 같은 문구 · 같은 판', () => {
    render(<ConsentTable rows={SENSITIVE.rows} />)
    expect(screen.getByText(/30일 동안 가려 두었다가 완전히 지워요\. 1년 동안 쓰지 않으면/)).toBeTruthy()
    expect(consentTextVersion()).toBe(CONSENT_TEXT_VERSION)
    expect(fillText('{push_min}분')).toBe('60분')
  })

  it('숫자가 바뀌면 문구가 따라가고 판 꼬리표가 붙는다(서버 knobs.consent_suffix와 같은 규칙)', () => {
    noteSettings({ erase_days: 14, push_ttl_min: 30, idle_days: 400 })
    render(<ConsentTable rows={SENSITIVE.rows} />)
    expect(screen.getByText(/14일 동안 가려 두었다가 완전히 지워요\. 400일 동안 쓰지 않으면/)).toBeTruthy()
    expect(consentTextVersion()).toBe(`${CONSENT_TEXT_VERSION}-e14-p30-i400`)
  })

  it('동의서에 없는 값(문의 보관 등)이 바뀌어도 판은 그대로', () => {
    noteSettings({ support_keep_days: 180, banner_hide_days: 3 })
    expect(consentTextVersion()).toBe(CONSENT_TEXT_VERSION)
  })
})
