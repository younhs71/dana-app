import { act, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { vi } from 'vitest'
import { noteSwitches } from '../app/switches'
import { setCommunityApi } from '../data/community/api'
import { communityDemo, type Demo } from '../data/community/demo'
import { resetUnread } from '../data/community/unread'
import { conditionDemo } from '../data/conditionDemo'
import { setConditionApi } from '../data/conditionList'
import { newId } from '../data/store'
import { ChatList } from '../screens/ChatList'
import { CommunityPage } from '../screens/community/CommunityPage'
import type { CmPage } from '../screens/community/pages'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 모임 화면 시험 도우미: 메모리 모임 서버 + 대화 목록에서 시작하는 화면 쌓기 */
export const id = (x: string) => screen.getByTestId(x)
export const all = (x: string) => screen.queryAllByTestId(x)
export const has = (x: string | RegExp) => screen.queryAllByText(x).length > 0
export const flush = (ms = 20) => act(async () => void (await settle(ms)))
export const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el)
    await settle(5)
  })
}
export const tap = (x: string) => click(id(x))
export const type = async (x: string, value: string) => {
  await act(async () => {
    fireEvent.change(id(x), { target: { value } })
  })
}
export const row = (x: string, text: string) => all(x).find((e) => e.textContent?.includes(text))!
export const at = () => {
  const s = [...document.querySelectorAll('[data-testid^="screen-"]')]
  return s[s.length - 1]?.getAttribute('data-testid')?.slice(7)
}

function Stack(props: { from: CmPage[] }) {
  const [pages, set] = useState(props.from)
  const page = pages[pages.length - 1]
  const open = (p: CmPage) => set((s) => [...s, p])
  if (!page) return <ChatList tab={vi.fn()} open={vi.fn()} family={vi.fn()} community={open} />
  return (
    <CommunityPage
      key={`${pages.length}-${page.at}`}
      page={page}
      open={open}
      swap={(p) => set((s) => [...s.slice(0, -1), p])}
      onBack={() => set((s) => s.slice(0, -1))}
      toList={() => set([])}
    />
  )
}

type Who = { how?: string; from?: CmPage[]; conds?: [string, string][]; kids?: number; born?: number }
export async function start(w: Who = {}): Promise<{ api: Demo; ctx: Ctx; me: string; cared: string[] }> {
  noteSwitches({ cond_pick: true, community: true })
  // 새 웹뷰는 scrollIntoView가 Promise를 돌려준다. 이것이 effect의 치우기로 넘어가면 화면이 하얘진다
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as never
  resetUnread()
  localStorage.removeItem('dana.cmNames')
  localStorage.removeItem('dana.cmLightOff')
  const list = conditionDemo()
  setConditionApi((async () => ({ status: 204, data: null })) as never, list)
  const api = communityDemo(w.how ?? null)
  setCommunityApi(api)
  const { ctx, me } = await selfCtx(w.born ?? 1985, w.kids ? '서연' : '하늘이')
  const conditions = JSON.stringify((w.conds ?? []).map(([cid, name]) => ({ id: cid, name })))
  const cared: string[] = []
  for (let i = 0; i < (w.kids ?? 0); i++) {
    const kid = newId()
    cared.push(kid)
    await ctx.store.write('person', {
      id: kid,
      display_name: `하늘이${i || ''}`,
      birth_year: 1960,
      relation: 'parent',
      conditions,
    })
    await ctx.store.write('care_link', {
      id: newId(),
      guardian_id: me,
      person_id: kid,
      permission: 'manage',
      state: 'active',
    })
  }
  if (!w.kids) await ctx.store.write('person', { id: me, conditions })
  renderWith(<Stack from={w.from ?? []} />, ctx, me, cared[0] ?? me)
  await flush(60)
  return { api, ctx, me, cared }
}
