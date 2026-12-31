import type { ApiRequest, ApiResponse } from '../api/client'
import type { Provider } from './account'
import { failOf, NeedNetwork } from './people'
import { inviteError } from './inviteErrors'

/**
 * Google 주소로 가족 초대(묶음 IDN-4 · 전체 흐름 v4.1 B4 F4). 보낸 쪽이 상대 주소를 넣고 → 상대가 다나에서 수락(OGA)
 * → 보낸 쪽이 마지막으로 확인(ACK)해야 이어진다. 주소는 보낼 때 본문에만 싣고 폰에 남기지 않는다.
 * 상대가 다나에 가입했는지는 어디에도 나오지 않는다(있는 주소든 없는 주소든 같은 답).
 */
export type PhoneRole = 'guardian_phone' | 'patient_phone'
/** F2 '약 알림' 처음 값: 약을 안 먹었을 때만(기본) · 매번 · 받지 않음 */
export type AlertMode = 'missed' | 'every' | 'off'

/** 내게 온 초대(OGA) · 내가 수락하고 기다리는 초대. 연결 전이라 이름과 할 수 있는 일뿐 */
export interface Incoming {
  invite_id: string
  role: PhoneRole
  /** 보낸 사람: 환자가 불렀으면 환자 이름, 보호자가 불렀으면 '엄마(서연)' */
  from: string
  person_name: string
  relation: string
  alert_mode: AlertMode
  /** 링크 초대: 처음 값은 대신 적기(manage) */
  permission?: string
  expires_at: string
}

/** XM 칸: 먹는 약 수 · 기록한 날 수 · 마지막 기록 날 */
export interface RecordSum {
  meds: number
  days: number
  last: string | null
}

/** 내가 보낸 초대(X7L 줄). confirm이면 상대가 수락해 내 확인(ACK)을 기다린다 */
export interface Sent {
  invite_id: string
  person_id: string
  role: PhoneRole
  state: 'waiting' | 'confirm'
  /** 보낸 길: 링크 · QR · 코드(link)는 X7L에서 다시 보낼 수 있다 */
  via?: 'link' | 'account'
  relation: string
  person_name: string
  hint: string | null
  expires_at: string
  accepted_name?: string
  /** 받은 쪽이 가입한 계정(가입 없이 수락했으면 없음) */
  provider?: Provider | null
  /** XMC: 상대가 고른 기록(mine = 내가 초대한 쪽의 기록) */
  choice?: { pick: 'mine' | 'theirs'; mine: RecordSum; theirs: RecordSum; can_change: boolean }
}

export interface Inbox {
  incoming: Incoming[]
  waiting: Incoming[]
  sent: Sent[]
  /** 가입은 했지만 받은 초대를 찾으려면 Google 확인을 한 번 더 해야 함 */
  need_token: boolean
}

export type Accepted =
  | { state: 'waiting' }
  /** 등록해 둔 환자가 있음: 같은 사람인지 먼저 묻는다 */
  | { state: 'ask_same'; cared_name: string }
  /** 양쪽에 기록이 있음(XM) */
  | { state: 'choose'; mine: RecordSum; theirs: RecordSum }

export interface Linked {
  state: 'linked'
  person_id: string
  /** 이 폰의 사람(두 기록을 하나로 고르면 바뀔 수 있다) */
  me: string
  person_name: string
  role?: PhoneRole
  relation?: string
  /** 수락할 때 적은 내 이름(있으면 OGM을 건너뛴다) */
  my_name?: string
  /** 내가 고른 것과 다르게 환자가 정함 */
  changed?: boolean
  kept?: 'mine' | 'theirs' | null
}
export type Ended = Linked | { state: 'cancelled' | 'expired' }
export type Progress = { state: 'waiting' } | Ended

export interface AddressInvites {
  create(input: {
    person_id: string
    role: PhoneRole
    target_email: string
    relation?: string
    alert_mode?: AlertMode
  }): Promise<void>
  /** token: 사람 없는 폰(인트로)은 Google 확인으로, 가입한 폰은 그 계정으로 */
  inbox(token?: string | null): Promise<Inbox>
  accept(id: string, input: { id_token?: string; same_person?: boolean; pick?: 'mine' | 'theirs' }): Promise<Accepted>
  decline(id: string, token?: string | null): Promise<void>
  /** unaccepted: 아직 수락 전일 때만(연결 관리 '취소'). 그새 수락됐으면 서버가 거절한다 */
  cancel(id: string, unaccepted?: boolean): Promise<void>
  confirm(id: string, pick?: 'mine' | 'theirs'): Promise<Linked>
  state(id: string): Promise<Progress>
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export function serverAddressInvites(call: Call): AddressInvites {
  async function send<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<T> {
    const r = await call<T & { code?: string }>({ method, path: `/v1/invites${path}`, body }).catch(() => null)
    if (r && r.status < 300) return r.data as T
    const known = r && inviteError(r.data)
    if (known) throw known
    throw failOf(r)
  }
  const proof = (token?: string | null) => (token ? { id_token: token } : {})
  return {
    create: (input) => send('POST', '', input).then(() => undefined),
    inbox: (token) => send('POST', '/inbox', proof(token)),
    accept: (id, input) => send('POST', `/${id}/accept`, input),
    decline: (id, token) => send('POST', `/${id}/decline`, proof(token)).then(() => undefined),
    cancel: (id, unaccepted) => send('POST', `/${id}/cancel`, unaccepted ? { unaccepted } : {}).then(() => undefined),
    confirm: (id, pick) => send('POST', `/${id}/confirm`, pick ? { pick } : {}),
    state: (id) => send('GET', `/${id}/state`),
  }
}

const noServer = () => Promise.reject(new NeedNetwork('서버 없음'))

export const offlineAddressInvites: AddressInvites = {
  create: noServer,
  inbox: noServer,
  accept: noServer,
  decline: noServer,
  cancel: noServer,
  confirm: noServer,
  state: noServer,
}

/** 캡처 중 보고 있는 사람(메모리 저장소라 열 때마다 번호가 다르다) */
const demoPerson = () =>
  (window as unknown as { __danaDemo?: { app?: { person: string | null } } }).__danaDemo?.app?.person ?? 'demo'

/**
 * 화면 캡처 · 시험용(?demo): ?invite=in 받은 초대(OGA) · two 두 건 · choose 두 기록(XM) · wait 내가 보낸 초대(X7L)
 * · ack 마지막 확인(ACK) · ackk 카카오로 가입한 가족의 확인 · pick 상대가 고른 기록(XMC). 없으면 빈 목록
 */
export function demoAddressInvites(kind: string | null): AddressInvites {
  const WEEK = 7 * 24 * 60 * 60 * 1000
  const until = new Date(Date.now() + WEEK).toISOString()
  const day = (ago: number) => new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const theirs: RecordSum = { meds: 3, days: 92, last: day(0) }
  const mine: RecordSum = { meds: 2, days: 14, last: day(1) }
  const from = (id: string, name: string): Incoming => ({
    invite_id: id,
    role: 'guardian_phone',
    from: name,
    person_name: name,
    relation: '엄마',
    alert_mode: 'missed',
    expires_at: until,
  })
  const sent: Sent = {
    invite_id: 'demo',
    person_id: 'demo',
    role: 'guardian_phone',
    state: kind === 'wait' ? 'waiting' : 'confirm',
    relation: '엄마',
    person_name: '하늘이',
    via: 'link',
    hint: kind === 'wait' ? null : 'se***@gmail.com',
    expires_at: until,
    ...(kind === 'wait' ? {} : { accepted_name: '서연' }),
    ...(kind === 'ackk' ? { provider: 'kakao' as const, hint: '카카오' } : {}),
    ...(kind === 'pick' ? { choice: { pick: 'mine', mine: theirs, theirs: mine, can_change: true } } : {}),
  }
  return {
    create: async () => undefined,
    inbox: async () => ({
      incoming:
        kind === 'two'
          ? [from('demo', '하늘이'), from('demo2', '별이')]
          : kind === 'in' || kind === 'choose'
            ? [from('demo', '하늘이')]
            : [],
      waiting: [],
      sent: kind === 'wait' || kind === 'pick' || kind?.startsWith('ack') ? [{ ...sent, person_id: demoPerson() }] : [],
      need_token: false,
    }),
    accept: async (_id, input) =>
      kind === 'choose' && !input.pick ? { state: 'choose', mine, theirs } : { state: 'waiting' },
    decline: async () => undefined,
    cancel: async () => undefined,
    confirm: noServer,
    state: async () => ({ state: 'waiting' }),
  }
}

/** 보낼 수 있는 주소 모양인지(서버와 같은 기준). 주소가 실제로 있는지는 묻지 않는다 */
export const isEmail = (v: string) => /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(v.trim())
