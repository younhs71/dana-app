import { useEffect, useState } from 'react'
import type { ApiRequest, ApiResponse } from '../api/client'
import { nowDate } from '../app/clock'
import { COMMON_CONDITIONS } from './conditions'

/**
 * 병 이름 목록(APP-CMN-COM-2, 명세 v4.109 '병 이름 찾기', GET /v1/community/conditions).
 * 판 번호가 바뀌었을 때만 다시 받고 이 폰에 둔다. 고르기와 찾기는 모두 폰 안에서 하고, 고른 병은 여기로 보내지 않는다.
 * 모임이 닫혀 있어도, 가입 전이어도 받는다.
 */
export type Band = 'kid' | 'adult' | 'elder'
export type CondGroup = {
  id: string
  band: Band
  name: string
  /** 고르면 '지금 어떤 때인가요?'(OP7q)를 물을지 */
  ask: 'none' | 'care' | 'late'
  /** '고르는 이름'만. 찾기 전용 이름은 여기에 없다 */
  conditions: string[]
}
/** grade: 운영팀이 정한 차례(1~3). 추천 차례에만 쓰고 화면에 적지 않는다 */
export type CondItem = { id: string; name: string; aliases: string[]; broad: string[]; grade?: number | null }
export type ConditionList = {
  version: string
  /** 이 나이부터 어른 · 어르신 묶음 */
  ages: { adult: number; elder: number }
  groups: CondGroup[]
  conditions: CondItem[]
  /** 합쳐진 병: 옛 번호 → 남은 번호 */
  merged: Record<string, string>
}

const KEY = 'dana.conditions'

/** 목록을 한 번도 못 받은 폰: 묶음 없이 흔한 이름만. 번호가 없어(id 빈 글) 이름만 저장한다 */
export const COMMON_LIST: ConditionList = {
  version: '',
  ages: { adult: 20, elder: 65 },
  groups: [],
  conditions: COMMON_CONDITIONS.map((name) => ({ id: '', name, aliases: [], broad: [] })),
  merged: {},
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>
let api: Call | null = null
let mem: ConditionList | null = null
let loading: Promise<void> | null = null

function saved(): ConditionList | null {
  if (mem) return mem
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ConditionList | null
    return v?.conditions?.length ? (mem = v) : null
  } catch {
    return null
  }
}

/** list: 캡처(?demo)만 쓰는 고정 목록 */
export function setConditionApi(call: Call | null, list?: ConditionList): void {
  api = call
  mem = list ?? null
}

/** 판이 바뀌었으면 새로 받는다. 못 받으면 마지막으로 받은 목록 그대로 */
export function refreshConditions(): Promise<void> {
  const call = api
  if (!call) return Promise.resolve()
  loading ??= (async () => {
    const version = saved()?.version ?? ''
    const query = version ? `?version=${encodeURIComponent(version)}` : ''
    const r = await call<ConditionList & { same?: boolean }>({
      method: 'GET',
      path: `/v1/community/conditions${query}`,
    })
    const v = r.data
    // 아직 채우지 않은 목록은 못 받은 것과 같다
    if (r.status !== 200 || !v || v.same || !v.conditions?.length || !v.groups) return
    const { version: ver, groups, conditions, merged } = v
    mem = { version: ver, ages: v.ages ?? COMMON_LIST.ages, groups, conditions, merged: merged ?? {} }
    localStorage.setItem(KEY, JSON.stringify(mem))
  })()
    .catch(() => undefined)
    .finally(() => {
      loading = null
    })
  return loading
}

/** 받아 둔 목록을 바로 보이고, 뒤에서 새 판을 확인한다. ready: 서버에서 받은 목록인지 */
export function useConditionList(): { list: ConditionList; ready: boolean } {
  const [list, setList] = useState(saved)
  useEffect(() => {
    let live = true
    void refreshConditions().then(() => live && setList(saved()))
    return () => {
      live = false
    }
  }, [])
  return { list: list ?? COMMON_LIST, ready: list !== null }
}

/** 병 고르기 묶음의 나이대. 태어난 해를 모르면 어른 */
export function bandOf(list: ConditionList, birthYear: number | null | undefined): Band {
  if (!birthYear) return 'adult'
  const age = nowDate().getFullYear() - birthYear
  return age < list.ages.adult ? 'kid' : age < list.ages.elder ? 'adult' : 'elder'
}

export const groupsOf = (list: ConditionList, band: Band) =>
  list.groups.filter((g) => g.band === band && g.conditions.length > 0)

/** 이 병이 든 묶음(그 나이대에 없으면 다른 나이대) */
export function groupOf(list: ConditionList, band: Band, id: string): CondGroup | undefined {
  const all = list.groups.filter((g) => id && g.conditions.includes(id))
  return all.find((g) => g.band === band) ?? all[0]
}

/** 고른 뒤 치료 상황을 물을 병인지(묶음 가운데 하나라도 묻기로 정했으면) */
export const asksStage = (list: ConditionList, band: Band, id: string) =>
  list.groups.some((g) => g.band === band && g.ask !== 'none' && id && g.conditions.includes(id))

const ASKED = 'dana.condAsked'
/** OP7n '이 이름을 목록에 넣어 달라고 보내기'. 이름과 묶음만 가고 답을 기다리지 않는다. 같은 이름은 한 번만 */
export async function askForName(name: string, groupId: string | null): Promise<void> {
  if (!api) return
  try {
    const sent = JSON.parse(localStorage.getItem(ASKED) ?? '[]') as string[]
    if (sent.includes(name)) return
    const r = await api({ method: 'POST', path: '/v1/community/names', body: { name, cond_group_id: groupId } })
    if (r.status === 204) localStorage.setItem(ASKED, JSON.stringify([...sent, name]))
  } catch {
    // 못 보내도 적은 이름은 그대로 쓴다
  }
}
