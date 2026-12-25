// A5 관리자 API(SRV-ADM-09 · 10): 약 사전 · OCR 교정표 · 채점 결과 · 배포 정책 · 묶음 거둬들이기.
// 약 사전은 공개 자료(허가 목록)라 이름이 있고, 사람 기록은 없다. 채점 결과는 숫자만.
import type { DictFile } from '../../../mobile/web/src/data/drugDict'
import { call } from './client'

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type FixKind = 'misread' | 'check'
export type FixItem = {
  kind: FixKind
  read_text: string | null
  item_seq: string
  item_name?: string | null
  memo: string | null
}
export type FixSet = {
  version: number
  status: 'draft' | 'test' | 'live' | 'old'
  ref_ticket: string | null
  count: number
  misread: number
  check: number
  created_at: string | null
  test_at: string | null
  live_at: string | null
  retest: { result: 'pass' | 'fail'; note: string | null; at: string | null } | null
  items?: FixItem[]
}
export type EvalRun = {
  fix_version: number
  dataset: string
  photos: number
  ref_meds: number
  name_exact: number
  wrong_match: number
  needs_check: number
  sure_ok: number | null
  fake_matched: number
  at: string | null
}
export type Compare = {
  base: EvalRun | null
  new: EvalRun | null
  ok: boolean
  why: 'no_new' | 'no_base' | 'worse' | null
}
export type FixState = {
  live: FixSet | null
  test: FixSet | null
  draft: FixSet | null
  history: FixSet[]
  compare: Compare | null
  live_version: number
  exact_drop_max: number
}
export type DrugOverview = {
  dict: { items: number; live_items: number; etag: string }
  sources: { source: string; source_word: string; finished_at: string | null; rows: number; error: boolean }[]
  fix: { live: FixSet | null; test: FixSet | null; draft: FixSet | null }
}

export const getOverview = () => call<DrugOverview>('/drugs/overview')
/** 폰과 같은 모양의 사전(+ 교정표 판). fix = live · test · draft · none · 판 번호 */
export const getDict = (fix: string) => call<DictFile>(`/drugs/dict?fix=${encodeURIComponent(fix)}`)
export const dictUrl = (fix: string) => `/admin/api/drugs/dict?fix=${encodeURIComponent(fix)}`
export const getFix = () => call<FixState>('/ocr-fix')
export const newDraft = (reason: string) => call<FixSet>('/ocr-fix/draft', { init: send('POST', { reason }) })
export const saveDraft = (items: FixItem[], ref_ticket: string | null) =>
  call<FixSet>('/ocr-fix/draft', { init: send('PUT', { items, ref_ticket }) })
export const publishTest = (reason: string) => call<FixSet>('/ocr-fix/draft/test', { init: send('POST', { reason }) })
export const cancelTest = (reason: string) => call<FixSet>('/ocr-fix/test/cancel', { init: send('POST', { reason }) })
/** 시험 판 → 전체, 지난 판 → 복원. version 0 = 교정표 없음으로 */
export const makeLive = (version: number, reason: string) =>
  call<FixSet>(`/ocr-fix/${version || 'none'}/live`, { init: send('POST', { reason }) })
export const saveRetest = (version: number, result: 'pass' | 'fail', note: string, reason: string) =>
  call<FixSet>(`/ocr-fix/${version}/retest`, { init: send('POST', { result, note, reason }) })
export const uploadEval = (fix_version: number, dataset: string, summary: unknown) =>
  call<EvalRun>('/ocr-eval', { init: send('POST', { fix_version, dataset, summary }) })

export type DeployState = {
  policy: { min_native: number; web_mode: 'AUTO' | 'BUILTIN'; web_mode_word: string; switches: Record<string, boolean> }
  serving: number | null
  bundles: {
    version: number
    min_bridge: number
    size: number
    created_at: string | null
    withdrawn_at: string | null
    devices: number
  }[]
  devices: {
    active: number
    active_days: number
    unknown: number
    by_web: { version: number; devices: number }[]
    by_native: { version: number; devices: number }[]
  }
  dict: { live_etag: string; test_etag: string | null; by_etag: { etag: string; devices: number }[] }
  fix: { live: number; test: number | null }
}
export type Preview = {
  min_native: number
  devices: number
  households: number
  items: { device: string; household: string | null; native: number; web: number; seen_at: string | null }[]
}
export type PolicyChange = {
  min_native?: number
  web_mode?: 'AUTO' | 'BUILTIN'
  switches?: Record<string, boolean>
  reason: string
}

export const getDeploy = () => call<DeployState>('/deploy')
export const getPreview = (minNative: number) => call<Preview>(`/deploy/preview?min_native=${minNative}`)
export const changePolicy = (c: PolicyChange) =>
  call<Omit<DeployState['policy'], 'web_mode_word'> & { changed: string[] }>('/deploy/policy', {
    init: send('PATCH', c),
  })
export const withdrawBundle = (version: number, reason: string) =>
  call<{ serving: number | null }>(`/deploy/bundles/${version}/withdraw`, { init: send('POST', { reason }) })
export const restoreBundle = (version: number, reason: string) =>
  call<{ serving: number | null }>(`/deploy/bundles/${version}/restore`, { init: send('POST', { reason }) })

/** 자체 배포 APK 판(F2-4 'APK 판' 카드, 자체배포 설계서 v4.1 DST-07) */
export type AppRelease = {
  version_code: number
  version_name: string
  size: number
  sha256: string
  cert_sha256: string
  git_sha: string
  notes: string | null
  status: 'pending' | 'live' | 'withdrawn'
  download_count: number
  created_at: string | null
  published_at: string | null
  withdrawn_at: string | null
}
export type ReleaseState = {
  serving: number | null
  min_native: number
  suggest_min_native: number | null
  items: AppRelease[]
}
export const getReleases = () => call<ReleaseState>('/deploy/releases')
export const publishRelease = (code: number, reason: string, notes?: string) =>
  call<ReleaseState>(`/deploy/releases/${code}/publish`, {
    init: send('POST', notes === undefined ? { reason } : { reason, notes }),
  })
export const withdrawRelease = (code: number, reason: string) =>
  call<ReleaseState>(`/deploy/releases/${code}/withdraw`, { init: send('POST', { reason }) })
