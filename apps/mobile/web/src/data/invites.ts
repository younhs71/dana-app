import type { ApiRequest, ApiResponse } from '../api/client'
import { failOf, NeedNetwork } from './people'
import {
  demoAddressInvites,
  offlineAddressInvites,
  serverAddressInvites,
  type Accepted,
  type AddressInvites,
  type AlertMode,
  type Incoming,
  type PhoneRole,
} from './addressInvites'
import { InviteError, inviteError } from './inviteErrors'

export { INVITE_ERRORS, InviteError } from './inviteErrors'

/** 초대(FR-SHR-008): 역할을 담은 링크(7일·1회)와 6자리 코드(10분). 토큰·코드는 화면 메모리에만 */
export interface Invite {
  invite_id: string
  link_token: string
  code: string
  link_expires_at: string
  code_expires_at: string
}

/** 받은 초대를 여는 열쇠: 카카오톡 링크 · QR의 토큰 또는 6자리 코드 */
export interface InviteKey {
  link_token?: string
  code?: string
  /** 정의 v4.2 1.1: 코드는 역할 안에서만 — 보호자 길(OG1)은 보호자 초대만. 없으면 누구 초대든 */
  expect?: PhoneRole
}

/** OGL: 받아들이기 전 초대 내용 */
export interface InvitePreview extends Incoming {
  /** waiting: 이 폰이 이미 수락해 보낸 쪽 확인을 기다리는 링크 */
  state: 'open' | 'waiting'
  /** 아이 폰: 확인 없이 바로 연결된다 */
  at_once?: boolean
}

/** 아이 폰은 수락하면 바로 이어진다 */
export interface Joined {
  person_id: string
  role: string
  guardian_name?: string
  me?: string
  person_name?: string
}

export interface Invites {
  /** relation: 초대에 담는 관계(엄마 등, 설계 v4.1 R-03) · alert: F2 약 알림 처음 값 */
  create(
    personId: string,
    role: PhoneRole,
    permission?: 'manage' | 'view',
    relation?: string,
    alert?: AlertMode,
  ): Promise<Invite>
  /** OGL [수락]: 아이 폰만 바로 이어지고, 나머지는 보낸 쪽 확인을 기다린다(또는 같은 사람 · 기록 고르기를 먼저 묻는다) */
  accept(
    input: InviteKey & { name?: string; id_token?: string; same_person?: boolean; pick?: 'mine' | 'theirs' },
  ): Promise<Joined | Accepted>
  /** OGL: 받아들이기 전 초대 내용(읽기만, 초대는 그대로) */
  preview(key: InviteKey): Promise<InvitePreview>
  /** OGL [모르는 사람이에요]: 초대가 닫힌다 */
  decline(key: InviteKey): Promise<void>
  /** X7L [다시 보내기]: 같은 초대에 새 링크, 기한도 새로. 앞에 보낸 링크 · 코드는 못 쓴다 */
  renewLink(inviteId: string): Promise<Pick<Invite, 'link_token' | 'link_expires_at'>>
  /** 희성님 12/12 23:14: 코드({code_minutes}분)가 지나면 '새 코드 받기' — 같은 초대에 새 코드, 링크({invite_days}일)는 그대로 */
  renewCode(inviteId: string): Promise<Pick<Invite, 'code' | 'code_expires_at'>>
  /** Google 주소로 초대(IDN-4) · 받은 초대 · 마지막 확인(링크 초대도 함께 쓴다) */
  address: AddressInvites
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

/** 가입이 먼저인 초대(스위치 켬)만 따로 안내하고, 그 밖은 지금 문구 그대로 */
const needsAccount = (data: unknown) =>
  (data as { code?: string } | null)?.code === 'FAM0012' ? inviteError(data) : null

export function serverInvites(call: Call): Invites {
  /** 초대 오류 코드가 있으면 그 안내로, 인터넷 · 서버 탓이면 그 까닭으로 */
  async function open<T>(path: string, body: unknown): Promise<T> {
    const r = await call<T & { code?: string }>({ method: 'POST', path: `/v1/invites${path}`, body }).catch(() => null)
    if (!r || r.status >= 500) throw failOf(r)
    if (r.status >= 300) throw inviteError(r.data) ?? new InviteError('연결하지 못했어요')
    return r.data as T
  }
  return {
    async create(personId, role, permission, relation, alert) {
      const r = await call<Invite>({
        method: 'POST',
        path: '/v1/invites',
        body: {
          person_id: personId,
          role,
          permission,
          ...(relation ? { relation } : {}),
          ...(alert ? { alert_mode: alert } : {}),
        },
      }).catch(() => null)
      if (!r || r.status !== 201 || !r.data) throw needsAccount(r?.data) ?? failOf(r)
      return r.data
    },
    // confirm_step: 보낸 쪽 마지막 확인을 아는 화면이라는 표시(없으면 서버가 옛 화면으로 보고 받지 않는다)
    accept: (input) => open('/accept', { ...input, confirm_step: true }),
    preview: (key) => open('/preview', key),
    decline: (key) => open('/decline', key).then(() => undefined),
    renewLink: (inviteId) => open(`/${inviteId}/link`, {}),
    async renewCode(inviteId) {
      const r = await call<Invite>({ method: 'POST', path: `/v1/invites/${inviteId}/code`, body: {} }).catch(() => null)
      if (!r || r.status !== 200 || !r.data) throw failOf(r)
      return r.data
    },
    address: serverAddressInvites(call),
  }
}

/** 브라우저(서버 없음): 초대는 서버가 있어야 해서 늘 '인터넷' 안내 */
export const offlineInvites: Invites = {
  create: () => Promise.reject(new NeedNetwork('서버 없음')),
  accept: () => Promise.reject(new NeedNetwork('서버 없음')),
  preview: () => Promise.reject(new NeedNetwork('서버 없음')),
  decline: () => Promise.reject(new NeedNetwork('서버 없음')),
  renewLink: () => Promise.reject(new NeedNetwork('서버 없음')),
  renewCode: () => Promise.reject(new NeedNetwork('서버 없음')),
  address: offlineAddressInvites,
}

/** 화면 캡처 · 시험용(브라우저 주소에 ?demo): 고정 코드로 화면만 그린다(서버에 아무것도 만들지 않음) */
export const demoInvites = (kind: string | null = null): Invites => ({
  create: async () => ({
    invite_id: 'demo',
    link_token: 'demo-link',
    code: '482915',
    link_expires_at: '2026-12-14T00:30:00Z',
    code_expires_at: '2026-12-07T00:40:00Z',
  }),
  accept: () => Promise.reject(new NeedNetwork('서버 없음')),
  preview: async () => ({
    invite_id: 'demo',
    state: 'open',
    role: 'guardian_phone',
    from: '민지',
    person_name: '민지',
    relation: '엄마',
    alert_mode: 'missed',
    expires_at: '2026-12-14T00:30:00Z',
  }),
  decline: async () => undefined,
  renewLink: async () => ({ link_token: 'demo-link', link_expires_at: '2026-12-14T00:30:00Z' }),
  renewCode: async () => ({ code: '615203', code_expires_at: '2026-12-07T00:50:00Z' }),
  address: demoAddressInvites(kind),
})

/** 가족초대 링크(앱 링크, 정의 v4.2 1장: `/i/` 주소가 곧 가족초대 구분자 family). 받은 폰에서 열면 OGL/K1 */
export function inviteUrl(token: string): string {
  return `https://dana.yoonmaru.com/i/${encodeURIComponent(token)}`
}
