import type { Row } from '../bridge/core'
import type { Store } from '../data/store'
import { rememberedMe } from './myself'

/**
 * 이 폰의 사람: 기억해 둔 나(D-695-02) → 나(self) → 한 명뿐인 사람.
 * 환자 폰은 이어진 보호자의 사람 줄(relation self)도 받는다(설계 v4.1 R-03). 그 보호자 줄은 '남을 챙기는데
 * 자기 자신을 챙기는 관계(X→X)는 안 보이는' 줄이다 — 그 관계는 보호자 폰만 받는다. 그런 줄은 나로 고르지 않고,
 * 그 보호자가 챙기는 사람(이 폰의 환자)을 고른다.
 */
export function pickMine(all: Row[], known?: string | null, links: Row[] = []): Row | undefined {
  const k = known ? all.find((p) => p.id === known) : undefined
  if (k) return k
  const live = links.filter((l) => !l.deleted_at)
  const caresFor = (id: unknown) => live.find((l) => l.guardian_id === id && l.person_id !== id)
  const selfLink = (id: unknown) => live.some((l) => l.guardian_id === id && l.person_id === id)
  const foreign = (p: Row) => !!caresFor(p.id) && !selfLink(p.id)
  // 보호자 폰: 자기 관계(X→X)와 챙기는 관계가 함께 보이는 사람이 나(환자 쪽 X→X도 보이므로 먼저 본다)
  const carer = all.find((p) => p.relation === 'self' && !!caresFor(p.id) && selfLink(p.id))
  const mine = carer ?? all.find((p) => p.relation === 'self' && !foreign(p))
  if (mine) return mine
  const guardian = all.find((p) => p.relation === 'self' && foreign(p))
  const cared = guardian ? all.find((p) => p.id === caresFor(guardian.id)?.person_id) : undefined
  return cared ?? (all.length === 1 ? all[0] : undefined)
}

/**
 * F-01 첫 화면 먼저(APP-CMN-06, 아키텍처 v4.0 P-1, B0).
 * 폰 DB로 바로 첫 화면을 열고(show), 서버 받기(sync)는 뒤에서 한다 — 서버가 잠들어 있어도 첫 화면이 늦지 않게.
 *  - 이 폰의 사람이 있으면: 바로 대화 목록. 뒤 받기가 끝나면 synced(me)로 화면을 한 번 다시 읽는다(켤 때 1회 refresh).
 *  - 없으면: 바로 첫 실행(O00). 뒤 받기로 사람이 생기면(다시 깐 폰) synced(그 사람)로 대화 목록에 넘긴다.
 * 브라우저(개발 · 시험)는 받기가 없다(native=false).
 *
 * F-01 보강(12/16): 옛 앱은 폰의 받기(syncNow)가 폰 DB 읽기·쓰기와 한 줄(네이티브 단일 실행기)에 선다(12/28 뒤 앱은 따로).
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
  /** IDN-3: 기기 열쇠를 잃은 폰(받기가 멈춤, 사본은 그대로) → 쓰던 기록 불러오기(O03g) */
  lost?: () => boolean
  /** 앱/프로필 초기화 뒤 폰 사본을 아직 못 비운 폰: 남은 사본의 사람을 보여 주지 않는다(받기가 비움) */
  reset?: () => boolean
  /**
   * D-1226-05: 이 폰을 이미 그 사람으로 이었는데(불러오기 · 옮기기) 기록을 아직 못 받은 폰이면 그 사람 id.
   * 폰 DB에 사람 줄이 없어도 첫 화면(O00) 대신 대화 목록 '받아 오는 중'으로 열고 거기서 다시 받는다
   */
  moving?: () => string | null
  /** 받기 전에 서버를 깨우고 깨어날 때까지 기다린다(실패해도 받기는 한다) */
  wake?: () => Promise<unknown>
}): Promise<void> {
  // D-695-02: 기억해 둔 나(네이티브가 알려 준 이 기기의 사람 · 화면이 정한 사람)와 관계 줄로 고른다
  const read = async () =>
    pickMine(
      await o.store.select('person').catch(() => []),
      rememberedMe(),
      await o.store.select('care_link').catch(() => []),
    )
  // 열쇠를 잃은 폰은 사본이 남아 있어도 이 폰의 사람이 아직 없다(불러오기부터)
  const lost = o.lost?.() || o.reset?.()
  const mine = lost ? undefined : await read()
  const waiting = lost || mine ? null : (o.moving?.() ?? null)
  const link = !mine && !waiting ? await o.pendingLink().catch(() => null) : null
  o.show({ me: mine?.id ?? waiting, link })
  if (!o.native) return
  if (o.wake) await o.wake().catch(() => undefined)
  const ok = await o.store.sync().catch(() => false)
  if (!ok) {
    if (mine && o.lost?.()) o.show({ me: null, link: null })
    return
  }
  const now = await read()
  // 받기가 됐는데도 사람이 없으면 서버가 이 폰을 푼 것(기다리던 폰도 같음).
  // 화면을 켜기 전에 뒤에서 이미 비워진 폰(D-1226-58)은 기억해 둔 나만 남아 있다 → 첫 화면이 아니라 까닭 화면
  if ((mine || waiting || (!lost && !link && rememberedMe())) && !now && o.revoked) return o.revoked()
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
