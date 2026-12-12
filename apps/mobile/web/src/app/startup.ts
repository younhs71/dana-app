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
}): Promise<void> {
  const mine = pickMine(await o.store.select('person').catch(() => []))
  const link = !mine ? await o.pendingLink().catch(() => null) : null
  o.show({ me: mine?.id ?? null, link })
  if (!o.native) return
  const ok = await o.store.sync().catch(() => false)
  if (!ok) return
  const now = pickMine(await o.store.select('person').catch(() => []))
  if (mine && !now && o.revoked) return o.revoked()
  const after = mine ?? now
  o.synced(after?.id ?? null)
}
