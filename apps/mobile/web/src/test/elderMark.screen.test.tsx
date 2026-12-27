// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Shell } from '../App'
import { AppProvider } from '../app/context'
import { applyLarge } from '../app/elder'
import { noteSwitches } from '../app/switches'
import { memoryPeople } from '../data/people'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { setTextSize } from '../ui/textSize'
import { selfCtx, settle } from './scenarioKit'

/** D-1226-61: 폰 알람이 읽는 'elder' 표시가 화면을 따라가는지. 폰처럼 읽고 쓰는 데 시간이 걸리게 한다 */
const phone = vi.hoisted(() => ({ value: null as string | null, writes: [] as string[] }))
vi.mock('../data/localPrefs', async (real) => {
  const m = await real<typeof import('../data/localPrefs')>()
  return {
    ...m,
    localGet: async (key: Parameters<typeof m.localGet>[0]) => {
      if (key !== 'elder') return m.localGet(key)
      await settle(20)
      return phone.value
    },
    localSet: async (key: Parameters<typeof m.localSet>[0], v: string) => {
      if (key !== 'elder') return m.localSet(key, v)
      await settle(40) // 적고 나서 알람을 다시 거는 동안
      phone.value = v
      phone.writes.push(v)
    },
  }
})

const wait = (ms: number) => act(async () => void (await settle(ms)))
async function open() {
  const { ctx, me } = await selfCtx(1945)
  render(
    <AppProvider store={ctx.store} people={memoryPeople(ctx.store, ctx.me)} invites={ctx.invites} me={me} person={me}>
      <Shell firstTime={false} />
    </AppProvider>,
  )
  await wait(300)
}

beforeEach(() => {
  localStorage.clear()
  phone.value = null
  phone.writes = []
  setLook({ ...DEFAULT_LOOK })
  noteSwitches({ elder_ui: true })
})
afterEach(() => {
  cleanup()
  setLook({ ...DEFAULT_LOOK })
  setTextSize('normal')
})

it('D-1226-61: 어르신 화면 폰은 앱을 다시 켜도 표시를 지웠다 쓰지 않는다', async () => {
  applyLarge(true)
  phone.value = '1'
  await open()
  expect([phone.value, phone.writes]).toEqual(['1', []])
})

it('D-1226-61: 크게 보기를 잇달아 바꿔도 표시는 마지막 화면과 같다', async () => {
  await open()
  // 켠 것을 다 적은 뒤 끄고, 끈 것을 적는 사이에 다시 켠다
  for (const [on, ms] of [
    [true, 70],
    [false, 10],
    [true, 0],
  ] as const) {
    act(() => void applyLarge(on))
    await wait(ms)
  }
  await wait(300)
  expect(phone.value).toBe('1')
  act(() => void applyLarge(false))
  await wait(150)
  expect(phone.value).toBe('0')
})
