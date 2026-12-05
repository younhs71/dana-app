import type { ApiResponse, ApiRequest } from '../api/client'
import type { Row } from '../bridge/core'
import { newId, type Store } from './store'

/** 사람 만들기·동의(OGN·OP1~OP5a). 사람은 서버가 만들고(기본값 포함) 폰은 받아 온다(데이터모델 D1) */
export interface PersonInput {
  display_name: string
  birth_year: number | null
  relation: 'self' | 'child' | 'parent' | 'spouse' | 'other'
  phone_kind: 'own' | 'child' | 'none'
}

export interface People {
  createMe(p: PersonInput): Promise<string>
  createOther(p: PersonInput): Promise<string>
  consent(personId: string, givenBy: string, kinds: string[], granted: boolean): Promise<void>
  /** 이 폰으로 시험 푸시 하나. 어느 단계에서 막혔는지(server·token·fcm)와 FCM 이유 */
  pushTest(): Promise<PushTest>
}

export interface PushTest {
  ok: boolean
  step: 'server' | 'token' | 'fcm' | 'network'
  reason?: string
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export class NeedNetwork extends Error {}

export function serverPeople(call: Call, store: Store): People {
  async function post(path: string, p: PersonInput) {
    const r = await call<{ person_id?: string }>({ method: 'POST', path, body: p }).catch(() => null)
    let id = r?.status === 201 ? r.data?.person_id : undefined
    if (!id && r?.status === 409 && path === '/v1/me/person') {
      // 앞 시도에서 서버에는 이미 만들어졌는데 그 뒤 단계가 실패한 경우: 이어서 진행(FAM0002)
      const me = await call<{ person_id?: string | null }>({ method: 'GET', path: '/v1/me' }).catch(() => null)
      id = me?.data?.person_id ?? undefined
    }
    if (!id) throw new NeedNetwork('서버에 닿지 않음')
    await syncStep(store)
    return id
  }
  return {
    createMe: (p) => post('/v1/me/person', p),
    createOther: (p) => post('/v1/people', p),
    pushTest: async () => {
      const r = await call<PushTest>({ method: 'POST', path: '/v1/devices/push/test', body: {} }).catch(() => null)
      return r?.status === 200 && r.data ? r.data : { ok: false, step: 'network' }
    },
    consent: (personId, givenBy, kinds, granted) => writeConsent(store, personId, givenBy, kinds, granted),
  }
}

/** 화면에 붙일 짧은 실패 이유(진단용). 네이티브 오류 메시지의 앞부분만, 개인 정보는 들어가지 않는다 */
export function why(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/[\r\n]+/g, ' ').slice(0, 120) || '알 수 없음'
}

/** 어느 단계에서 실패했는지 화면에 짧게 보이게(진단용, 개인 정보 없음) */
export class StepError extends Error {
  constructor(
    readonly step: string,
    cause: unknown,
  ) {
    super(`${step}: ${cause instanceof Error ? cause.message : String(cause)}`.slice(0, 160))
  }
}

async function syncStep(store: Store) {
  try {
    await store.sync()
  } catch (e) {
    throw new StepError('동기화', e)
  }
}

/** 동의 문구 판(data/consentText.ts). 문구가 바뀌면 올린다 */
export const CONSENT_TEXT_VERSION = 'dana-0.9-2026-12-05'

async function writeConsent(store: Store, personId: string, givenBy: string, kinds: string[], granted: boolean) {
  const at = new Date().toISOString()
  for (const kind of kinds) {
    await store.write('consent', {
      id: newId(),
      person_id: personId,
      given_by: givenBy,
      kind,
      granted,
      method: 'screen_check',
      text_version: CONSENT_TEXT_VERSION,
      at,
    })
  }
}

/** 시험·브라우저: 서버가 하던 기본값을 그대로 만든다(생활 시간 4칸, 방 2개, 챙김 관계) */
export function memoryPeople(store: Store, me: { id: string | null }): People {
  async function make(p: PersonInput, guardian: string | null): Promise<string> {
    const id = newId()
    const g = guardian ?? id
    await store.write('person', { id, ...p, severity_scale: scale(p.birth_year), created_by: g } as Partial<Row>)
    await store.write('care_link', { id: newId(), person_id: id, guardian_id: g, permission: 'manage' })
    const life: [string, string][] = [
      ['morning', '08:00'],
      ['lunch', '12:30'],
      ['dinner', '19:00'],
      ['bedtime', '22:00'],
    ]
    for (const [slot, at] of life) await store.write('life_time', { id: newId(), person_id: id, slot, at_time: at })
    for (const kind of ['yeonami', 'family']) await store.write('chat_room', { id: newId(), person_id: id, kind })
    const places: [string, number | null][] = [
      ['머리', 30],
      ['배', 30],
      ['어지러움', 10],
      ['목', 30],
      ['피곤함', null],
      ['열', null],
    ]
    for (const [i, [name, min]] of places.entries())
      await store.write('symptom_place', {
        id: newId(),
        person_id: id,
        name,
        sort_order: i,
        visible: true,
        important: false,
        default_duration_min: min,
      })
    return id
  }
  return {
    async createMe(p) {
      me.id = await make(p, null)
      return me.id
    },
    createOther: (p) => make(p, me.id),
    pushTest: async () => ({ ok: false, step: 'server' }),
    consent: (personId, givenBy, kinds, granted) => writeConsent(store, personId, givenBy, kinds, granted),
  }
}

export function scale(birthYear: number | null, year = new Date().getFullYear()): 'adult5' | 'child3' | 'elder3' {
  if (birthYear === null) return 'adult5'
  const age = year - birthYear
  return age <= 13 ? 'child3' : age >= 65 ? 'elder3' : 'adult5'
}
