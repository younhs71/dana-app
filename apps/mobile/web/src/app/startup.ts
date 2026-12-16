import type { Row } from '../bridge/core'
import type { Store } from '../data/store'

/** 이 폰의 사람: 나(self), 없으면 한 명뿐인 사람 */
export function pickMine(all: Row[]): Row | undefined {
  return all.find((p) => p.relation === 'self') ?? (all.length === 1 ? all[0] : undefined)
}

/**
 * F-01 첫 화면 먼저(APP-CMN-06, 아키텍처 v4.0 P-1, B0).
 * 폰 DB로 바로 첫 화면을 열고(show), 서버 받기(sync)는 뒤에서 한다 — 서버가 잠들어 있어도 첫 화면이 늦지 않게.
 *  - 이 폰의 사람이 있으면: 바로 대화 목록. 뒤 받기가 끝나면 synced(me)로 화면을 한 번 다시 읽는다(켤 때 1회 refresh).
 *  - 없으면: 바로 첫 실행(O00). 뒤 받기로 사람이 생기면(다시 깐 폰) synced(그 사람)로 대화 목록에 넘긴다.
 * 브라우저(개발 · 시험)는 받기가 없다(native=false).
 *
 * F-01 보강(12/16): 폰의 받기(syncNow)는 폰 DB 읽기·쓰기와 한 줄(네이티브 단일 실행기)에 선다.
 * 서버가 잠든 채로 받기를 먼저 걸면, 깨어날 때까지(수십 초~1분) 첫 화면이 열려도 DB 읽기가 줄 서서 빈 화면이 된다.
 * 그래서 받기 전에 wake(줄과 상관없는 화면 쪽 요청)로 서버가 깨어났는지 먼저 보고 받는다.
 */
export async function startUp(o: {
  store: Store
  native: boolean
  /** 사람이 없을 때 초대 링크로 처음 열었는지(OG2) */
  pendingLink: () => Promise<string | null>
  show: (s: { me: string | null; link: string | null }) => void
  synced: (me: string | null) => void
  /** F-03: 사람이 있던 폰인데 받기 뒤 사람이 없어짐(해제돼 네이티브가 사본을 비움) → O00r */
  revoked?: () => void
  /** 받기 전에 서버를 깨우고 깨어날 때까지 기다린다(실패해도 받기는 한다) */
  wake?: () => Promise<unknown>
}): Promise<void> {
  const mine = pickMine(await o.store.select('person').catch(() => []))
  const link = !mine ? await o.pendingLink().catch(() => null) : null
  o.show({ me: mine?.id ?? null, link })
  if (!o.native) return
  if (o.wake) await o.wake().catch(() => undefined)
  const ok = await o.store.sync().catch(() => false)
  if (!ok) return
  const now = pickMine(await o.store.select('person').catch(() => []))
  if (mine && !now && o.revoked) return o.revoked()
  const after = mine ?? now
  o.synced(after?.id ?? null)
}

/** 서버 깨우기: 공개 판 확인을 화면 쪽 fetch로(폰 DB 줄을 쓰지 않음). 응답이 오면(상태 무관) 깨어난 것 */
export async function wakeServer(
  base: string,
  timeoutMs = 90_000,
  // createApi는 토큰을 폰(DB와 같은 줄)에서 받아 와 여기선 쓰지 않는다. 토큰 없는 공개 경로 하나만 부른다
  // eslint-disable-next-line no-restricted-globals
  fetchImpl: (u: string, i: RequestInit) => Promise<unknown> = (u, i) => fetch(u, i),
): Promise<void> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    // no-cors: 응답 본문은 안 읽는다. 기다리는 것만 목적
    await fetchImpl(base.replace(/\/$/, '') + '/v1/app/version', { mode: 'no-cors', signal: ctl.signal })
  } catch {
    // 오프라인 · 시간 넘김: 받기가 스스로 실패하게 둔다
  } finally {
    clearTimeout(t)
  }
}
