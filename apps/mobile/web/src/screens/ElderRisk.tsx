import { useState } from 'react'
import { nameOf, useApp, useRelationName, useRows } from '../app/context'
import { elderUiOn } from '../app/switches'
import { josa } from '../app/josa'
import { hhmm } from '../app/time'
import { ampmLabel } from '../app/timePick'
import { saysPain } from '../app/placeWords'
import { now } from '../app/clock'
import type { Row } from '../bridge/core'
import { ownPhoneOf, saveOwnPhone, useLocalPref } from '../data/localPrefs'
import { isMyAlert } from '../data/reads'
import { isRiskNews } from '../data/riskNews'
import { telHref, telOnly } from '../data/tel'
import { Sheet } from '../ui/kit'
import { painWord } from './KidRoom'
import { CIcon } from '../ui/colorIcons'

const DAY_MS = 86_400_000

/** 이 소식을 S5e 카드로 보일지: 어르신 화면을 쓰는 사람이 직접 적었고, 나에게 왔고, 하루 안이고, 아직 확인 전 */
export function elderRisk(m: Row, me: string | null, person: Row | undefined): boolean {
  return (
    elderUiOn() &&
    isRiskNews(m) &&
    isMyAlert(m, me) &&
    m.state !== 'answered' &&
    now() - Date.parse(String(m.created_at)) < DAY_MS &&
    person?.phone_kind === 'own' &&
    Boolean(person.large_text)
  )
}

/** S5e 보호자 폰 · 어르신이 많이 아플 때 알림 카드(명세 S5e). 아이 방의 위험 카드(S5 · S6)는 그대로 KidRoom */
export function ElderRisk(props: { news: Row; onCard: () => void; onSeen: () => void }) {
  const app = useApp()
  const person = String(props.news.person_id)
  const who = nameOf(app.persons, person)
  const call = useRelationName(person)(String(app.me))
  const rec = useRows('symptom_record', { id: String(props.news.subject_key).split(':')[2] })[0]
  const place = String(rec?.place_name ?? '')
  const self = rec?.entered_via === 'self'
  const [raw, , ready] = useLocalPref('family_phones')
  // 이 폰에 적은 번호가 먼저, 없으면 '기본 정보'의 이 사람 전화번호. 다른 가족 번호로는 걸지 않는다
  const tel = telHref(ownPhoneOf(raw, person)) ?? telHref(app.persons.find((p) => p.id === person)?.phone)
  const [ask, setAsk] = useState(false)
  return (
    <div className="elder-risk" role="alert" data-testid="screen-S5e">
      <span className="er-tag">
        <CIcon name="bell" className="cic-36" />몸 상태 알림
      </span>
      <b>
        {saysPain(who, place)}
        {rec && <span>{painWord(rec)}</span>}
      </b>
      <small>
        {ampmLabel(hhmm(String(rec?.started_at ?? props.news.created_at)))}
        {self && ` · ${josa(who, '가')} 직접 기록`}
      </small>
      {tel ? (
        <a className="btn primary" data-testid="S5e-call" href={tel}>
          {who}에게 전화
        </a>
      ) : (
        <button className="btn primary" data-testid="S5e-call" disabled={!ready} onClick={() => setAsk(true)}>
          {who}에게 전화
        </button>
      )}
      <button className="btn" data-testid="S5e-card" onClick={props.onCard}>
        아플 때 카드 · 병원 · 119 ›
      </button>
      <button className="btn" data-testid="S5e-seen" onClick={props.onSeen}>
        확인했어요
      </button>
      <small className="center">
        누르면 {who} 폰에 &lsquo;{josa(call, '가')} 확인했어요&rsquo;가 보여요
      </small>
      {ask && <OwnPhone person={person} who={who} onClose={() => setAsk(false)} />}
    </div>
  )
}

/** 이 사람 번호 적기(이 폰에만). 저장하면 카드의 [전화]가 바로 걸린다 */
function OwnPhone(props: { person: string; who: string; onClose: () => void }) {
  const [tel, setTel] = useState('')
  const ok = Boolean(telOnly(tel))
  return (
    <Sheet title={`${props.who} 번호 적기`} onClose={props.onClose}>
      <label className="sub" htmlFor="s5e-tel">
        {props.who} 번호
      </label>
      <input
        id="s5e-tel"
        className="field"
        autoFocus
        inputMode="tel"
        data-testid="S5e-tel"
        value={tel}
        onChange={(e) => setTel(e.target.value)}
      />
      <p className="sub">{tel && !ok ? '번호를 9~11자리로 적어 주세요' : '번호는 이 폰에만 둬요'}</p>
      <button
        className="btn primary"
        data-testid="S5e-tel-save"
        disabled={!ok}
        onClick={() => void saveOwnPhone(props.person, props.who, telOnly(tel)).then(props.onClose)}
      >
        저장
      </button>
      <button className="btn text" onClick={props.onClose}>
        그대로 둘게요
      </button>
    </Sheet>
  )
}
