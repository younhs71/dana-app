// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { botTimeOn, noteSwitches } from './switches'

describe('원격 스위치 bot_time', () => {
  beforeEach(() => localStorage.clear())
  it('받은 적이 없으면 켬', () => expect(botTimeOn()).toBe(true))
  it('서버가 끄면 끔, 다시 켜면 켬', () => {
    noteSwitches({ support: true, bot_time: false })
    expect(botTimeOn()).toBe(false)
    noteSwitches({ support: true, bot_time: true })
    expect(botTimeOn()).toBe(true)
  })
  it('값에 bot_time이 없으면(옛 서버) 켬', () => {
    noteSwitches({ support: true })
    expect(botTimeOn()).toBe(true)
  })
})
