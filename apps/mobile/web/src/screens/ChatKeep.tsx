import { useState } from 'react'
import { KEEP_CHOICES, KEEP_DEFAULT, keepChoice, keepDaysNow, setKeepDays } from '../app/rooms'
import { Screen } from '../ui/kit'

/** X1 '대화' 줄 아래 글: 고른 보관 기간 이름 */
export function keepLabel(): string {
  return KEEP_CHOICES.find((c) => c.days === keepChoice())?.label ?? '일주일'
}

/**
 * X16 대화 보관 기간(B4 v4.5 · 화면명세 v4.8, 희성님 12/12 10:23 · AQ-03 폰만 정리).
 * 하루 · 3일 · 일주일(기본) · 한 달 · 3개월. 대화창에서만 정리하고 기록은 그대로. 줄이면 다음 날 새벽부터.
 */
export function ChatKeep(props: { onBack: () => void }) {
  const [days, setDays] = useState(keepChoice)
  const [note, setNote] = useState('')
  const pick = (d: number) => {
    const shorter = d < keepDaysNow()
    setKeepDays(d)
    setDays(d)
    setNote(shorter ? '내일 새벽부터 이 기간보다 오래된 대화를 대화창에서 정리해요' : '')
  }
  return (
    <Screen id="X16" title="대화" onBack={props.onBack}>
      <p className="q">대화를 얼마 동안 남겨 둘까요?</p>
      <p className="why">대화방에서 위로 올리면 이 기간까지 지난 대화가 보여요. 지나면 대화창에서만 정리돼요.</p>
      <div className="group pick-list" role="radiogroup" aria-label="대화 보관 기간">
        {KEEP_CHOICES.map((c) => (
          <button
            key={c.days}
            className="list-row"
            role="radio"
            aria-checked={days === c.days}
            data-testid={`X16-${c.days}`}
            onClick={() => pick(c.days)}
          >
            <span className="grow">
              <strong>
                {c.label}
                {c.days === KEEP_DEFAULT && <span className="tag">기본</span>}
              </strong>
              {c.hint && <small>{c.hint}</small>}
            </span>
            <span className={days === c.days ? 'pick-dot on' : 'pick-dot'} aria-hidden>
              {days === c.days ? '✓' : ''}
            </span>
          </button>
        ))}
      </div>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      <div className="notice-box">
        <b>기록은 지워지지 않아요</b>약 먹은 기록 · 아픈 곳 · 메모는 지난 기록과 진료 한 장에 그대로 남아요.
      </div>
      <p className="sub">이 폰의 대화방 모두에 같이 적용돼요 · 가족 방은 각자 폰 설정을 따라요</p>
    </Screen>
  )
}
