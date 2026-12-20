import { nameOf, useApp, useRows } from '../app/context'
import { localDay, monthDay } from '../app/time'
import { consentPause } from '../data/consentState'
import { syncHeld } from '../data/store'

/** 동의를 다시 하는 곳(X7 기본 정보의 '동의') */
export const CONSENT_PATH = '더보기 › 내 정보 › 동의'

/** 지금 고른 사람(app.person)의 동의 거둠 상태 + 이 폰에 보관한 줄 수 */
export function usePause(person: string | null | undefined) {
  const app = useApp()
  const rows = useRows('consent', person ? { person_id: person } : null)
  const p = consentPause(rows)
  const held = app.tick >= 0 ? syncHeld() : 0
  // 거둔 사람이 이 폰 주인(본인 · 내가 대신 관리하는 아이 · 가상 환자)이면 '이 폰' 안내, 다른 사람이 거뒀으면 보호자 안내
  const mine = !p.by || p.by === app.me || person === app.me
  return { ...p, held, mine }
}

/**
 * 동의문구 v4.0 3장 H1 · GM2 · C7 안내 한 줄. 거둔 줄이 있거나 보관한 기록이 있을 때만 보인다.
 * - 이 폰에서 거둠: '새 기록은 이 폰에만 · n개 · 다시 동의하는 곳'
 * - 환자가 거둠(보호자 폰): '○○ 님이 기록 나눔을 멈췄어요(날짜) · 새 기록 · 알림이 오지 않아요'
 */
export function ConsentPaused(props: { person: string | null | undefined; testid: string }) {
  const app = useApp()
  const s = usePause(props.person)
  if (!s.stopped && s.held <= 0) return null
  if (s.stopped && !s.mine) {
    const name = nameOf(app.persons, props.person) || nameOf(app.everybody, props.person)
    return (
      <p className="notice" role="status" data-testid={props.testid}>
        {name} 님이 기록 나눔을 멈췄어요{s.at ? `(${monthDay(localDay(s.at))})` : ''} · 그 뒤 새 기록과 보호자 알림이
        오지 않아요
      </p>
    )
  }
  return (
    <p className="notice" role="status" data-testid={props.testid}>
      {s.held > 0 ? `동의를 거둬 이 폰에만 있는 기록이 ${s.held}개 있어요` : '동의를 거둬 새 기록은 이 폰에만 남아요'} ·{' '}
      {CONSENT_PATH}에서 다시 동의하면 서버에 올라가요
    </p>
  )
}
