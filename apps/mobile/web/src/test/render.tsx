import { cleanup, render, type RenderResult } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineAccount, type Account } from '../data/account'
import { offlineInvites, type Invites } from '../data/invites'
import { memoryPeople } from '../data/people'
import { memoryStore, type Store } from '../data/store'
import { resetBackClock } from '../ui/back'

/**
 * I-001 화면 단위 시험 도우미: 브라우저 개발 모드와 같은 메모리 저장소로 화면을 그린다(서버·폰 없음).
 * 시험 파일 맨 위에 `// @vitest-environment jsdom`을 둔다.
 */
export type Ctx = { store: Store; me: { id: string | null }; invites: Invites; account?: Account }

export function makeCtx(invites: Invites = offlineInvites, account: Account = offlineAccount): Ctx {
  return { store: memoryStore('local'), me: { id: null }, invites, account }
}

export function renderWith(
  ui: ReactNode,
  ctx: Ctx = makeCtx(),
  me: string | null = null,
  person: string | null = null,
): RenderResult & Ctx {
  const people = memoryPeople(ctx.store, ctx.me)
  const r = render(
    <AppProvider store={ctx.store} people={people} invites={ctx.invites} account={ctx.account} me={me} person={person}>
      {ui}
    </AppProvider>,
  )
  return { ...r, ...ctx }
}

/** 폰 뒤로 버튼(MainActivity가 부르는 것과 같음). 처리했으면 true */
export function phoneBack(): boolean {
  resetBackClock()
  return (window as unknown as { __danaBack: () => boolean }).__danaBack()
}

// jsdom에는 스크롤이 없다(D-033 맨 위로)
window.scrollTo = (() => undefined) as typeof window.scrollTo

afterEach(() => {
  cleanup()
  localStorage.clear()
})

/** 명세 2.6: 꺼진 진행 버튼(disabled 또는 이유 글이 있는 aria-disabled) */
export const OFF = ':disabled, [aria-disabled="true"]'
