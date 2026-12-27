import { localGet, localSet } from '../data/localPrefs'
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import { saveMyLook } from '../data/personLook'
import { setLook, useLook } from '../ui/look'
import { useApp } from './context'
import {
  applyLarge,
  elderAge,
  elderAnswer,
  elderAskPending,
  elderScreen,
  markElderAsk,
  onElderAnswer,
  patientPhone,
} from './elder'
import { elderUiOn } from './switches'

/** 이 폰이 지금 어르신 화면을 쓰는지. can: 크게 보기를 켜면 어르신 화면이 되는 폰(환자 본인 폰 + 스위치 켬) */
export function useElder(): { elder: boolean; can: boolean } {
  const app = useApp()
  const { large } = useLook()
  const answer = useSyncExternalStore(onElderAnswer, elderAnswer)
  const patient = patientPhone(
    app.everybody.find((p) => p.id === app.me),
    app.guardianPhone,
  )
  return { elder: elderScreen({ large, patient, answer }), can: patient && elderUiOn() }
}

/** 어르신 화면이면 <html data-elder> — 진한 테두리 · 글자 단계(ui/elder.css) */
export function useElderRoot(elder: boolean): void {
  useLayoutEffect(() => {
    if (!elder) return
    document.documentElement.dataset.elder = ''
    return () => void delete document.documentElement.dataset.elder
  }, [elder])
  // 폰 알람이 읽는 표시. 바뀔 때만 적는다(적으면 폰이 알람을 다시 건다). 옛 APK는 이 열쇠를 몰라 그대로 지나간다
  useEffect(() => {
    void (async () => {
      const v = elder ? '1' : '0'
      if (((await localGet('elder')) ?? '0') !== v) await localSet('elder', v)
    })().catch(() => undefined)
  }, [elder])
}

/** 이 폰의 크게 보기를 켜고 끈다(E0 · X6). 어르신 화면을 쓰지 않는 폰은 전과 같이 크게 보기만 */
export function useSetLarge(): (on: boolean) => Promise<void> {
  const app = useApp()
  const { can } = useElder()
  return async (on) => {
    if (!can) setLook({ large: on })
    const patch = can ? applyLarge(on) : { large: on }
    if (app.me) await saveMyLook(app.store, app.me, patch)
    app.bump()
  }
}

/** E0 화면 크기 물음을 지금 보일지: 전부터 크게 보기를 켠 폰, 어르신으로 등록돼 처음 연 폰. 고르면 다시 묻지 않는다 */
export function useElderAsk(firstTime: boolean): boolean {
  const app = useApp()
  const { large } = useLook()
  const { can } = useElder()
  const answer = useSyncExternalStore(onElderAnswer, elderAnswer)
  const pending = useSyncExternalStore(onElderAnswer, elderAskPending)
  const mine = app.everybody.find((p) => p.id === app.me)
  const born = typeof mine?.birth_year === 'number' ? mine.birth_year : null
  const setByFamily = mine?.large_text === true || mine?.large_text === 1
  useEffect(() => {
    if (firstTime && can && (elderAge(born) || setByFamily)) markElderAsk()
  }, [firstTime, can, born, setByFamily])
  return can && answer === null && (large || pending)
}
