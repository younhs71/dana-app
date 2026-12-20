import type { ApiRequest, ApiResponse } from '../api/client'
import { failOf, NeedNetwork } from './people'
import { fillText } from './settings'

/** 초대(FR-SHR-008): 역할을 담은 링크(7일·1회)와 6자리 코드(10분). 토큰·코드는 화면 메모리에만 */
export interface Invite {
  invite_id: string
  link_token: string
  code: string
  link_expires_at: string
  code_expires_at: string
}

export interface Invites {
  /** relation: 초대에 담는 관계(엄마 등, 설계 v4.1 R-03 — 받은 폰 OGM의 처음 값) */
  create(
    personId: string,
    role: 'guardian_phone' | 'patient_phone',
    permission?: 'manage' | 'view',
    relation?: string,
  ): Promise<Invite>
  accept(input: {
    code?: string
    link_token?: string
    me?: { display_name: string }
    /** 정의 v4.2 1.1: 코드는 역할 안에서만 — 환자 길은 폰 잇기 초대만(patient_phone), 보호자 길은 보호자 초대만 */
    expect?: 'guardian_phone' | 'patient_phone'
  }): Promise<{ person_id: string; role: string; guardian_name?: string; relation?: string; me?: string }>
  /** 희성님 12/12 23:14: 코드({code_minutes}분)가 지나면 '새 코드 받기' — 같은 초대에 새 코드, 링크({invite_days}일)는 그대로 */
  renewCode(inviteId: string): Promise<Pick<Invite, 'code' | 'code_expires_at'>>
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const INVITE_ERRORS: Record<string, string> = {
  FAM0002: '이 폰은 이미 다나를 쓰고 있어요. 아이 · 환자 폰 초대는 그 사람 폰에서 열어 주세요',
  FAM0003: '없거나 이미 쓴 초대예요',
  FAM0004: '초대 기한이 지났어요. 새 코드를 받아 주세요',
  FAM0005: '코드를 너무 많이 틀렸어요. {code_minutes}분 뒤에 다시 해 주세요',
  FAM0006: '부르는 이름을 적어 주세요',
  // 설계 v4.1 R-08 · R-02
  FAM0010: '환자 폰에서 가족과 나누기(④)에 동의해야 이어져요',
  FAM0011: '이 폰은 이미 다른 역할로 쓰고 있어요',
}

/** FAM0011: '이 폰은 이미 ○○ 폰이에요'(R-02) */
function inviteError(data: { code?: string; role?: string } | undefined): string {
  if (data?.code === 'FAM0011' && data.role) return `이 폰은 이미 ${data.role} 폰이에요 · 이 초대로 잇지 않아요`
  return fillText(INVITE_ERRORS[data?.code ?? ''] ?? '연결하지 못했어요')
}

/** 문구의 {code_minutes} 같은 자리표시자는 만들 때 설정값으로 채운다(만든 쪽이 템플릿을 넘겨도 화면엔 숫자가 보임) */
export class InviteError extends Error {
  constructor(message: string) {
    super(fillText(message))
  }
}

export function serverInvites(call: Call): Invites {
  return {
    async create(personId, role, permission, relation) {
      const r = await call<Invite>({
        method: 'POST',
        path: '/v1/invites',
        body: { person_id: personId, role, permission, ...(relation ? { relation } : {}) },
      }).catch(() => null)
      if (!r || r.status !== 201 || !r.data) throw failOf(r)
      return r.data
    },
    async accept(input) {
      const r = await call<{
        person_id: string
        role: string
        code?: string
        guardian_name?: string
        relation?: string
        me?: string
      }>({
        method: 'POST',
        path: '/v1/invites/accept',
        body: input,
      }).catch(() => null)
      if (!r || r.status >= 500) throw failOf(r)
      if (r.status !== 200 || !r.data?.person_id)
        throw new InviteError(inviteError(r.data as { code?: string; role?: string } | undefined))
      return r.data
    },
    async renewCode(inviteId) {
      const r = await call<Invite>({ method: 'POST', path: `/v1/invites/${inviteId}/code`, body: {} }).catch(() => null)
      if (!r || r.status !== 200 || !r.data) throw failOf(r)
      return r.data
    },
  }
}

/** 브라우저(서버 없음): 초대는 서버가 있어야 해서 늘 '인터넷' 안내 */
export const offlineInvites: Invites = {
  create: () => Promise.reject(new NeedNetwork('서버 없음')),
  accept: () => Promise.reject(new NeedNetwork('서버 없음')),
  renewCode: () => Promise.reject(new NeedNetwork('서버 없음')),
}

/** 화면 캡처 · 시험용(브라우저 주소에 ?demo): 고정 코드로 화면만 그린다(서버에 아무것도 만들지 않음) */
export const demoInvites: Invites = {
  create: async () => ({
    invite_id: 'demo',
    link_token: 'demo-link',
    code: '482915',
    link_expires_at: '2026-12-14T00:30:00Z',
    code_expires_at: '2026-12-07T00:40:00Z',
  }),
  accept: () => Promise.reject(new NeedNetwork('서버 없음')),
  renewCode: async () => ({ code: '615203', code_expires_at: '2026-12-07T00:50:00Z' }),
}

/** 가족초대 링크(앱 링크, 정의 v4.2 1장: `/i/` 주소가 곧 가족초대 구분자 family). 받은 폰에서 열면 OGL/K1 */
export function inviteUrl(token: string): string {
  return `https://dana.yoonmaru.com/i/${encodeURIComponent(token)}`
}
