import { useEffect, useState } from 'react'
import { useApp } from './context'

/**
 * 지금 보는 사람의 가족을 이 폰에서 초대할 수 있나(명세 v4.152, 희성님 1/1 14:48).
 * 환자 본인 폰이 연결돼 있으면 환자만 초대한다. 아이이거나 본인 폰이 없으면 챙기는 가족이 초대한다.
 * 아직 모르면 null(버튼을 보였다 숨기지 않게). 서버에 못 물으면 true — 만들 때 서버가 다시 막는다(FAM0019).
 */
export function useCanInvite(): boolean | null {
  const app = useApp()
  const { people, person, me } = app
  const subject = app.persons.find((p) => p.id === person)
  const free = !person || person === me || subject?.phone_kind === 'child'
  const [asked, setAsked] = useState<{ person: string; can: boolean } | null>(null)
  useEffect(() => {
    if (free || !person) return
    let live = true
    const done = (can: boolean) => live && setAsked({ person, can })
    people
      .patientPhone(person)
      .then((linked) => done(linked !== true))
      .catch(() => done(true))
    return () => {
      live = false
    }
  }, [people, person, free])
  if (free) return true
  return asked && asked.person === person ? asked.can : null
}
