import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app/context'
import { bandOf, useConditionList } from '../conditionList'
import { parseConds, readNotes } from '../personConditions'
import type { MyConds } from './groupPick'
import { noteUnread } from './unread'
import { loadGroups, type GroupList } from './groups'

/** 이 폰이 고른 병: 환자 폰은 내 병, 보호자 폰은 챙기는 환자의 병 */
export function useMyConds(): MyConds {
  const app = useApp()
  const { list } = useConditionList()
  return useMemo(
    () => ({
      list,
      band: bandOf(list, Number(app.persons[0]?.birth_year) || null),
      conds: app.persons.flatMap((p) => parseConds(p.conditions)),
      notes: Object.assign({}, ...app.persons.map((p) => readNotes(String(p.id)))) as MyConds['notes'],
    }),
    [list, app.persons],
  )
}

/** 화면이 열릴 때마다 서버에서 받는다. failed: 못 받은 까닭(다시 해 보기 → reload) */
export function useGroups(on = true): {
  list: GroupList | null
  failed: unknown
  reload: () => Promise<void>
  set: (next: GroupList) => void
} {
  const { tick } = useApp()
  const [list, set] = useState<GroupList | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const reload = useCallback(async () => {
    try {
      const got = await loadGroups()
      set(got)
      noteUnread(got)
      setFailed(null)
    } catch (e) {
      setFailed(e)
    }
  }, [])
  useEffect(() => {
    if (on) void reload()
  }, [on, reload, tick])
  return { list, failed, reload, set }
}
