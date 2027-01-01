import type { ApiResponse, ApiRequest } from '../api/client'
import type { Row } from '../bridge/core'
import type { DictFile } from './drugDict'
import type { DrugHit, DrugInfo, PillQuery } from './drugs'
import type { UsageHit } from './rxUsage'
import { pillQueryString } from './drugs'
import { newId, type Store } from './store'
import { now, nowDate } from '../app/clock'
import { setting, SETTING_DEFAULTS } from './settings'

/** 사람 만들기·동의(OGN·OP1~OP5a). 사람은 서버가 만들고(기본값 포함) 폰은 받아 온다(데이터모델 D1) */
export interface PersonInput {
  display_name: string
  birth_year: number | null
  relation: 'self' | 'child' | 'parent' | 'spouse' | 'other'
  phone_kind: 'own' | 'child' | 'none'
  /** 이 사람이 나(보호자)를 부르는 말(챙길 사람을 더할 때 필수 · B-5 희성님 12/13 재결정) */
  guardian_name?: string
}

export interface People {
  createMe(p: PersonInput): Promise<string>
  createOther(p: PersonInput): Promise<string>
  consent(personId: string, givenBy: string, kinds: string[], granted: boolean, textVersion?: string): Promise<void>
  /** 이 폰으로 시험 푸시 하나. 어느 단계에서 막혔는지(server·token·fcm)와 FCM 이유 */
  pushTest(): Promise<PushTest>
  /** X3 대신 적기 켬(manage) ↔ 끔(view) — 환자 본인(아이 폰 · 가상 환자면 대신 적기 켠 보호자) */
  setPermission(personId: string, guardianId: string, permission: 'manage' | 'view'): Promise<void>
  /** GM8 알림 방식(푸시 · 알람): 이 사람 알림을 내 폰에서 어떻게 받나. 서버에 닿지 않으면 null */
  alertStyle(personId: string): Promise<'push' | 'alarm' | null>
  /** GM8 알림 방식 바꾸기(받는 보호자 본인) */
  setAlertStyle(personId: string, style: 'push' | 'alarm'): Promise<void>
  /** X3 가족 빼기 · 그만 보기(guardianId가 나) */
  removeGuardian(personId: string, guardianId: string): Promise<void>
  /** 파일럿 지표(FR-PLT-002): 정해진 이름·값만, 실패해도 그만(화면을 막지 않음) */
  metric(name: 'person_added' | 'scenario_answered' | 'first_list_opened', props: Record<string, string>): void
  /** MD1 약 이름 자동완성(두 글자 이상). 서버에 닿지 않으면 null — 화면은 '적은 이름 그대로'로 */
  searchDrugs(q: string): Promise<DrugHit[] | null>
  /** MD1b 낱알식별(아는 것만) */
  identifyDrugs(q: PillQuery): Promise<DrugHit[] | null>
  /** 약 정보 보기(허가 · e약은요) */
  drugInfo(itemSeq: string): Promise<DrugInfo | null>
  /** OCR 이름 맞추기용 약 이름 사전 받기(서버 있을 때만). 사진에서 읽은 글은 보내지 않는다 */
  drugDict?(): Promise<DictFile | null>
  /** 처방 약 읽기 용법 보강(12/25): 함량 뗀 이름으로 시작하는 허가 품목 30건(용법용량 글 · 취소 상태). 서버에 닿지 않으면 null */
  drugUsage?(base: string): Promise<UsageHit[] | null>
  /** C11 '아이 폰 연결': 그 사람 폰이 이어졌는지(서버에 닿지 않으면 null — 안내를 띄우지 않음) */
  patientPhone(personId: string): Promise<boolean | null>
  /** F8 가족 화면: 그 사람의 폰이 이어졌는지 · 언제(없으면 null = 서버에 닿지 않음) */
  phoneInfo(personId: string): Promise<PhoneInfo | null>
  /** X7 기록 모두 지우기. 바로 아무도 못 보고, 돌려준 시각(30일 뒤)에 서버가 실제로 지운다 */
  erase(personId: string): Promise<string>
  /** X7e 앱/프로필 초기화: 지워질 것의 실제 값(읽기만) */
  resetPreview(): Promise<ResetPreview>
  /**
   * X7e2 모두 지우고 다시 시작. together: 화면에서 본 '같이 지워지는 사람' — 그새 달라졌으면 ResetChanged.
   * dropWords: 모임에 쓴 말과 글도 지우기(아이폰에서만 고름)
   */
  reset(together: string[], dropWords?: boolean): Promise<string>
  /** G5e: 챙기던 가족이 없어진 보호자 폰인가 · 기록을 지운 가족 이름(없으면 null). 서버에 닿지 않으면 null */
  left(): Promise<{ guardian: boolean; name: string | null } | null>
  /** 사람이 앱을 열었다(오래 안 쓴 기록 규칙, FR-PLT-022) */
  opened(): Promise<void>
}

export interface ResetPreview {
  meds: number
  family: string[]
  together: { person_id: string; name: string; phone: boolean }[]
  erase_after: string
  /** 모임에 들어간 사람인가 */
  community?: boolean
  /** 모임 이름 그대로 남는 말이나 글이 있나 */
  community_stays?: boolean
}

/** 가족 권한·지우기 실패를 화면 문구로(서버 코드 → 말) */
export const FAMILY_ERRORS: Record<string, string> = {
  FAM0007: '대신 적는 가족(보호자)가 한 명은 있어야 해요. 다른 가족(보호자)의 대신 적기를 먼저 켜 주세요',
  FAM0008: '혼자 챙기는 사람이 있어요. 그 사람을 먼저 지우거나 다른 가족이 같이 기록하게 해 주세요',
  FAM0017: '그새 같이 지워질 가족이 바뀌었어요. 지워질 것을 다시 확인해 주세요',
  FAM0009: '이미 연결이 끊긴 가족(보호자)예요',
  COM0002: '이 일은 본인이나 같이 기록하는 가족만 할 수 있어요',
}

export class FamilyError extends Error {}
/** 앱/프로필 초기화: 확인 화면을 본 뒤 같이 지워질 사람이 바뀜(FAM0017) */
export class ResetChanged extends FamilyError {}

export interface PushTest {
  ok: boolean
  step: 'server' | 'token' | 'fcm' | 'network'
  reason?: string
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export interface PhoneInfo {
  linked: boolean
  linkedAt: string | null
  lastSeenAt: string | null
}

export class NeedNetwork extends Error {}
/** 서버에는 닿았지만 서버가 실패함(5xx) — 연결 문제와 나눠 안내(F3) */
export class ServerError extends Error {}

/** 서버를 부르다 실패했을 때 안내 한 줄(F3): 연결 안 됨 · 서버 오류 · 그 밖 */
export function failMessage(e: unknown, other = '하지 못했어요. 다시 눌러 주세요'): string {
  if (e instanceof NeedNetwork) return '인터넷에 연결되면 다시 눌러 주세요'
  if (e instanceof ServerError) return '잠시 뒤 다시 해 주세요 · 계속되면 알려 주세요'
  return other
}

/** 응답이 없으면 연결 문제, 5xx면 서버 오류 */
export function failOf(r: { status: number } | null): Error {
  if (!r) return new NeedNetwork('서버에 닿지 않음')
  if (r.status >= 500) return new ServerError(`서버 오류 ${r.status}`)
  return new Error(`서버 응답 ${r.status}`)
}

export function serverPeople(call: Call, store: Store): People {
  async function post(path: string, p: PersonInput) {
    const r = await call<{ person_id?: string }>({ method: 'POST', path, body: p }).catch(() => null)
    let id = r?.status === 201 ? r.data?.person_id : undefined
    if (!id && r?.status === 409 && path === '/v1/me/person') {
      // 앞 시도에서 서버에는 이미 만들어졌는데 그 뒤 단계가 실패한 경우: 이어서 진행(FAM0002)
      const me = await call<{ person_id?: string | null }>({ method: 'GET', path: '/v1/me' }).catch(() => null)
      id = me?.data?.person_id ?? undefined
    }
    if (!id) throw failOf(r)
    await syncStep(store)
    return id
  }
  return {
    createMe: (p) => post('/v1/me/person', p),
    createOther: async (p) => {
      const id = await post('/v1/people', p)
      void call({
        method: 'POST',
        path: '/v1/metrics',
        body: { name: 'person_added', props: { relation: p.relation } },
      }).catch(() => null)
      return id
    },
    metric: (name, props) => {
      void call({ method: 'POST', path: '/v1/metrics', body: { name, props } }).catch(() => null)
    },
    pushTest: async () => {
      const r = await call<PushTest>({ method: 'POST', path: '/v1/devices/push/test', body: {} }).catch(() => null)
      return r?.status === 200 && r.data ? r.data : { ok: false, step: 'network' }
    },
    consent: (personId, givenBy, kinds, granted, textVersion) =>
      writeConsent(store, personId, givenBy, kinds, granted, textVersion),
    async setPermission(personId, guardianId, permission) {
      await family(call, store, 'PUT', `/v1/people/${personId}/guardians/${guardianId}`, { permission })
    },
    async removeGuardian(personId, guardianId) {
      await family(call, store, 'DELETE', `/v1/people/${personId}/guardians/${guardianId}`)
    },
    async resetPreview() {
      const r = await call<ResetPreview>({ method: 'GET', path: '/v1/me/reset' }).catch(() => null)
      if (r?.status !== 200 || !r.data) throw failOf(r)
      return r.data
    },
    async reset(together, dropWords) {
      const r = await call<{ erase_after?: string; code?: string }>({
        method: 'POST',
        path: '/v1/me/reset',
        body: { confirm: true, together, ...(dropWords ? { drop_words: true } : {}) },
      }).catch(() => null)
      if (r?.data?.code === 'FAM0017') throw new ResetChanged(FAMILY_ERRORS.FAM0017)
      if (r?.status !== 200) throw failOf(r)
      return String(r.data?.erase_after ?? '')
    },
    async left() {
      const r = await call<{ guardian: boolean; name: string | null }>({ method: 'GET', path: '/v1/me/left' }).catch(
        () => null,
      )
      return r?.status === 200 ? r.data : null
    },
    async opened() {
      const r = await call({ method: 'POST', path: '/v1/me/opened' }).catch(() => null)
      if (r?.status !== 204) throw failOf(r)
    },
    async alertStyle(personId) {
      const r = await call<{ style?: string }>({ method: 'GET', path: `/v1/people/${personId}/alert-style` }).catch(
        () => null,
      )
      if (r?.status !== 200) return null
      return r.data?.style === 'alarm' ? 'alarm' : 'push'
    },
    async setAlertStyle(personId, style) {
      const r = await call({ method: 'PUT', path: `/v1/people/${personId}/alert-style`, body: { style } }).catch(
        () => null,
      )
      if (!r || r.status >= 300) throw failOf(r)
    },

    async searchDrugs(q) {
      const r = await call<{ items: DrugHit[] }>({
        method: 'GET',
        path: `/v1/drugs/search?${new URLSearchParams({ q }).toString()}`,
      }).catch(() => null)
      return r && r.status === 200 ? (r.data?.items ?? []) : null
    },
    async identifyDrugs(q) {
      const r = await call<{ items: DrugHit[] }>({
        method: 'GET',
        path: `/v1/drugs/identify?${pillQueryString(q)}`,
      }).catch(() => null)
      return r && r.status === 200 ? (r.data?.items ?? []) : null
    },
    async drugDict() {
      const r = await call<DictFile>({ method: 'GET', path: '/v1/drugs/dict', timeoutMs: 120_000 }).catch(() => null)
      return r && r.status === 200 ? r.data : null
    },
    async drugUsage(base) {
      const r = await call<{ items: UsageHit[] }>({
        method: 'GET',
        path: `/v1/drugs/usage?${new URLSearchParams({ base }).toString()}`,
      }).catch(() => null)
      return r && r.status === 200 ? (r.data?.items ?? []) : null
    },
    async drugInfo(itemSeq) {
      const r = await call<DrugInfo>({ method: 'GET', path: `/v1/drugs/${encodeURIComponent(itemSeq)}` }).catch(
        () => null,
      )
      return r && r.status === 200 ? r.data : null
    },
    async phoneInfo(personId) {
      const r = await call<{ patient_phone?: boolean; linked_at?: string | null; last_seen_at?: string | null }>({
        method: 'GET',
        path: `/v1/people/${personId}/phones`,
      }).catch(() => null)
      if (!r || r.status !== 200) return null
      return {
        linked: Boolean(r.data?.patient_phone),
        linkedAt: r.data?.linked_at ?? null,
        lastSeenAt: r.data?.last_seen_at ?? null,
      }
    },
    async patientPhone(personId) {
      const r = await call<{ patient_phone?: boolean }>({ method: 'GET', path: `/v1/people/${personId}/phones` }).catch(
        () => null,
      )
      return r && r.status === 200 ? Boolean(r.data?.patient_phone) : null
    },
    async erase(personId) {
      const r = await family<{ erase_after: string }>(call, store, 'POST', `/v1/people/${personId}/erase`, {
        confirm: true,
      })
      return r?.erase_after ?? ''
    },
  }
}

/** 가족 권한·지우기: 서버가 바로 바꾸고, 폰은 동기화로 받아 온다(빠진 사람 사본은 폰이 지운다) */
async function family<T = unknown>(
  call: Call,
  store: Store,
  method: 'PUT' | 'DELETE' | 'POST',
  path: string,
  body?: unknown,
): Promise<T | null> {
  const r = await call<T & { code?: string }>({ method, path, body }).catch(() => null)
  if (!r || r.status >= 500) throw failOf(r)
  if (r.status >= 400) throw new FamilyError(FAMILY_ERRORS[r.data?.code ?? ''] ?? '바꾸지 못했어요. 다시 눌러 주세요')
  await store.sync().catch(() => false)
  return r.data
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
export const CONSENT_TEXT_VERSION = 'dana-1.4-2026-12-26'

/** D-029: 전화번호가 들어간 첫 문구 판(dana-1.0) 이후 판이면 번호를 적을 수 있다(1.1은 '안 해도 돼요'만 바뀜, 1.2는 사진 · 동영상을 받지 않는다는 줄만, 1.3은 프로필 사진 한 줄만 더함, 1.4는 보관 기간 설명만 바뀜) */
export function phoneTextOk(textVersion: unknown): boolean {
  return /^dana-1\./.test(String(textVersion ?? ''))
}

/**
 * 지금 동의 문구 판. 문구 속 기간 숫자(지우기 erase_days · 알림 보관 push_ttl_min · 오래 안 쓴 기록 idle_days)가 기본값이면 위 판 그대로(이미 동의한 사람은
 * 다시 묻지 않는다), 하나라도 바뀌면 '-e60-p30'처럼 꼬리표가 붙어 판이 올라가고 다시 동의를 받는다. 서버 knobs.consent_suffix와 같은 규칙.
 */
export function consentTextVersion(): string {
  let tail = ''
  if (setting('erase_days') !== SETTING_DEFAULTS.erase_days) tail += `-e${setting('erase_days')}`
  if (setting('push_ttl_min') !== SETTING_DEFAULTS.push_ttl_min) tail += `-p${setting('push_ttl_min')}`
  if (setting('idle_days') !== SETTING_DEFAULTS.idle_days) tail += `-i${setting('idle_days')}`
  return CONSENT_TEXT_VERSION + tail
}

async function writeConsent(
  store: Store,
  personId: string,
  givenBy: string,
  kinds: string[],
  granted: boolean,
  textVersion = consentTextVersion(),
) {
  const at = nowDate().toISOString()
  for (const kind of kinds) {
    await store.write('consent', {
      id: newId(),
      person_id: personId,
      given_by: givenBy,
      kind,
      granted,
      method: 'screen_check',
      text_version: textVersion,
      at,
    })
  }
}

/** 시험·브라우저: 서버가 하던 기본값을 그대로 만든다(생활 시간 4칸, 방 2개, 챙김 관계) */
export function memoryPeople(store: Store, me: { id: string | null }): People {
  async function make(p: PersonInput, guardian: string | null): Promise<string> {
    const id = newId()
    const g = guardian ?? id
    const { guardian_name, ...person } = p
    await store.write('person', { id, ...person, severity_scale: scale(p.birth_year), created_by: g } as Partial<Row>)
    await store.write('care_link', {
      id: newId(),
      person_id: id,
      guardian_id: g,
      permission: 'manage',
      ...(guardian_name ? { guardian_name } : {}),
    })
    const life: [string, string][] = [
      ['before_breakfast', '07:30'],
      ['morning', '08:00'],
      ['lunch', '12:30'],
      ['dinner', '19:00'],
      ['bedtime', '22:00'],
    ]
    for (const [slot, at] of life) await store.write('life_time', { id: newId(), person_id: id, slot, at_time: at })
    for (const kind of ['yeonami', 'family']) await store.write('chat_room', { id: newId(), person_id: id, kind })
    // 보호자 알림 처음 값(서버 ALERT_DEFAULTS와 같게, 설계 v4.0 2.1): 매번 끔 · 약을 안 먹었을 때만 켬({late_min}분 = 설정값 late_notice_min) · 많이 아플 때 켬
    if (g !== id)
      for (const [kind, enabled] of [
        ['on_time', false],
        ['no_record', true],
        ['risk_card', true],
        ['daily_summary', false],
        ['visit', true],
        ['end_soon', true],
      ] as const)
        await store.write('alert_pref', {
          id: newId(),
          person_id: id,
          receiver_id: g,
          kind,
          enabled,
          ...(kind === 'no_record' ? { delay_min: setting('late_notice_min') } : {}),
        })
    const places: [string, number | null][] = [
      ['머리', 30],
      ['배', 30],
      ['어지러움', 10],
      ['목', 30],
      ['피곤함', null],
      ['열', null],
      // B4 v4.9 S1 8개(D-B4-03): 서버 PLACE_DEFAULTS와 같게
      ['팔·다리', 30],
      ['그 밖', null],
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
    async resetPreview() {
      const mine = me.id ?? ''
      const links = (await store.select('care_link', {})).filter((l) => !l.deleted_at && l.person_id !== l.guardian_id)
      const people = await store.select('person', {})
      const nameOf = (id: unknown) => String(people.find((p) => p.id === id)?.display_name ?? '')
      const cared = links.filter((l) => l.guardian_id === mine).map((l) => String(l.person_id))
      // 서버 reset_plan과 같은 규칙: 나 혼자 챙기는 폰 없는 환자 · 아이는 같이
      const alone = cared.filter(
        (id) =>
          people.find((p) => p.id === id)?.phone_kind !== 'own' &&
          !links.some((l) => l.person_id === id && l.guardian_id !== mine),
      )
      const gone = [mine, ...alone]
      const meds = (await store.select('medication', {})).filter(
        (m) => !m.deleted_at && gone.includes(String(m.person_id)),
      )
      return {
        meds: meds.length,
        family: [
          ...links.filter((l) => l.person_id === mine).map((l) => String(l.guardian_name || nameOf(l.guardian_id))),
          ...cared.filter((id) => !alone.includes(id)).map(nameOf),
        ],
        together: alone.map((id) => ({
          person_id: id,
          name: nameOf(id),
          phone: people.find((p) => p.id === id)?.phone_kind === 'child',
        })),
        erase_after: new Date(now() + setting('erase_days') * 86_400_000).toISOString(),
      }
    },
    reset: async () => new Date(now() + setting('erase_days') * 86_400_000).toISOString(),
    left: async () => null,
    opened: async () => undefined,
    async createMe(p) {
      me.id = await make(p, null)
      return me.id
    },
    createOther: (p) => make(p, me.id),
    pushTest: async () => ({ ok: false, step: 'server' }),
    consent: (personId, givenBy, kinds, granted, textVersion) =>
      writeConsent(store, personId, givenBy, kinds, granted, textVersion),
    // 브라우저(서버 없음): 폰 안 줄만 바꾼다
    async setPermission(personId, guardianId, permission) {
      const link = (await store.select('care_link', { person_id: personId, guardian_id: guardianId }))[0]
      if (link) await store.write('care_link', { id: link.id, permission })
    },
    async removeGuardian(personId, guardianId) {
      const all = (await store.select('care_link', { person_id: personId })).filter((l) => !l.deleted_at)
      const link = all.find((l) => l.guardian_id === guardianId)
      // 서버와 같은 규칙: 마지막 같이 기록 가족은 빠질 수 없다(FAM0007)
      if (link?.permission === 'manage' && !all.some((l) => l.id !== link.id && l.permission === 'manage'))
        throw new FamilyError(FAMILY_ERRORS.FAM0007)
      if (link) await store.write('care_link', { id: link.id }, { delete: true })
    },
    // 브라우저(서버 없음): 알림 방식은 이 폰에만
    alertStyle: async () => null,
    setAlertStyle: async () => undefined,
    patientPhone: async () => false,
    phoneInfo: async () => null,
    // 브라우저(개발): 서버가 없으니 시험용 몇 줄(지어낸 이름)
    searchDrugs: async (q) =>
      q.replace(/\s/g, '').length < 2
        ? []
        : SAMPLE_DRUGS.filter((d) => d.item_name.replace(/\s/g, '').includes(q.replace(/\s/g, ''))),
    identifyDrugs: async (q) =>
      SAMPLE_DRUGS.filter(
        (d) => (!q.shape || d.shape === q.shape) && (!q.colors?.length || q.colors.some((c) => d.color?.includes(c))),
      ),
    drugInfo: async (seq) => {
      const d = SAMPLE_DRUGS.find((x) => x.item_seq === seq)
      return d ? { ...d, etc_otc: null, easy: null } : null
    },
    metric: () => undefined,
    async erase(personId) {
      for (const link of await store.select('care_link', { person_id: personId }))
        await store.write('care_link', { id: link.id }, { delete: true })
      await store.write('person', { id: personId }, { delete: true })
      return new Date(now() + 30 * 86_400_000).toISOString()
    },
  }
}

/** 세기 말 세트(서버 people.severity_scale과 같은 규칙). 어르신도 어른과 같은 5단계(명세 v4.84 ②) */
export function scale(birthYear: number | null, year = nowDate().getFullYear()): 'adult5' | 'child3' {
  return birthYear !== null && year - birthYear <= 13 ? 'child3' : 'adult5'
}

const SAMPLE_DRUGS: DrugHit[] = [
  {
    item_seq: 's1',
    item_name: '약에이정 500밀리그램',
    entp_name: '가제약',
    image_url: null,
    shape: '원형',
    color: '하양',
  },
  {
    item_seq: 's2',
    item_name: '약에이정 250밀리그램',
    entp_name: '가제약',
    image_url: null,
    shape: '원형',
    color: '하양',
  },
  { item_seq: 's3', item_name: '약비캡슐', entp_name: '나제약', image_url: null, shape: '장방형', color: '노랑' },
]
