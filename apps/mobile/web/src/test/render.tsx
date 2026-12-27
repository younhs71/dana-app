import { cleanup, render, type RenderResult } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, vi } from 'vitest'
import { AppProvider } from '../app/context'
import { offlineAccount, type Account } from '../data/account'
import { offlineInvites, type InvitePreview, type Invites } from '../data/invites'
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

/** OGL 초대 내용(서버 /v1/invites/preview 답): 하늘이가 엄마를 부른 링크 */
export const PREVIEW: InvitePreview = {
  invite_id: 'i1',
  state: 'open',
  role: 'guardian_phone',
  from: '하늘이',
  person_name: '하늘이',
  relation: '엄마',
  alert_mode: 'missed',
  expires_at: '2099-01-01T00:00:00Z',
}
/** 아이 폰 연결 초대: 확인 없이 바로 이어진다 */
export const KID_PREVIEW: InvitePreview = { ...PREVIEW, role: 'patient_phone', from: '엄마', at_once: true }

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
// data-off: 켜 보이지만 눌러도 안 넘어가는 입력 화면 버튼(희성님 12/27)
export const OFF = ':disabled, [aria-disabled="true"], [data-off="true"]'

/** 저절로 뜬 창(AckSheet popped)이 눌림을 받기 시작한 뒤에 누른다: 그 한 번만 시계를 1초 넘게 앞으로 */
export async function settled(work: () => Promise<unknown>) {
  const at = Date.now() + 1100
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at)
  try {
    await work()
  } finally {
    clock.mockRestore()
  }
}
