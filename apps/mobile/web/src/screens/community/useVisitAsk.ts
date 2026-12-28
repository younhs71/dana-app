import { useEffect, useState } from 'react'
import { useApp } from '../../app/context'
import { hasSheetItems } from '../../data/sheetItems'

/** 이 폰에서 '진료 때 물어보기'를 쓸 수 있나: 챙기는 환자가 있고 진료 한 장에 담는 칸이 있을 때 */
export function useVisitAsk(): boolean {
  const { store, persons } = useApp()
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    hasSheetItems(store).then(
      (ok) => live && setOn(ok),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [store])
  return on && persons.length > 0
}
