import { useState } from 'react'
import { useApp } from '../app/context'
import type { Row } from '../bridge/core'
import { Sheet } from '../ui/kit'
import { telHref, telShow } from '../data/tel'
import { FamilyCallButton } from './Phones'

/**
 * S10 아플 때 카드(FR-SYE-008): 아픈 곳에 이어진 보호자 안내 · 병원에 알릴 것 · 119 · 가족 부르기.
 * 글은 보호자(관리 권한)가 S9에서 적는다. 병원 번호는 X7a, 가족 번호(3명까지, 이 폰에만)는 X7a에서 적은 것으로 바로 건다(12/5 결정).
 */
const TEL = { display: 'grid', placeItems: 'center', textDecoration: 'none' } as const

export function SickCard(props: { place: Row; person: string; onClose: () => void }) {
  const app = useApp()
  const [called, setCalled] = useState('')
  const self = props.person === app.me
  const who = app.persons.find((p) => p.id === props.person)
  const hospital = telHref(who?.hospital_phone)
  async function call() {
    try {
      const n = await app.people.callFamily(props.person)
      setCalled(n ? '가족 폰에 알렸어요' : '같이 보는 가족이 없어요')
    } catch {
      setCalled('부르지 못했어요. 바로 전화해 주세요')
    }
  }
  return (
    <Sheet title={`아플 때 카드 · ${String(props.place.name)}`} onClose={props.onClose}>
      {props.place.sick_card ? (
        <div className="card">
          <p className="sub">병원에서 알려 준 안내</p>
          <div style={{ whiteSpace: 'pre-wrap' }}>{String(props.place.sick_card)}</div>
        </div>
      ) : (
        <p className="sub">아직 적은 안내가 없어요. 아픈 곳 목록에서 적을 수 있어요</p>
      )}
      {props.place.guide ? (
        <div className="card">
          <p className="sub">병원에 갈 때 알릴 것</p>
          <div style={{ whiteSpace: 'pre-wrap' }}>{String(props.place.guide)}</div>
        </div>
      ) : null}
      <a
        className="btn primary"
        href="tel:119"
        style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}
      >
        119
      </a>
      {hospital && (
        <a className="btn" href={hospital} style={TEL}>
          병원에 전화 · {telShow(who?.hospital_phone)}
        </a>
      )}
      {/* FR-SHR-011: 가족 1명이면 바로 전화, 2~3명이면 고르는 시트(번호는 이 폰에만) */}
      <FamilyCallButton person={props.person} testId="S10-call-family" />
      {self && (
        <button className="btn" onClick={call}>
          가족 부르기
        </button>
      )}
      {called && <p className="notice">{called}</p>}
      <button className="btn text" onClick={props.onClose}>
        닫기
      </button>
    </Sheet>
  )
}

/** S9에서 카드 글 고치기(관리 권한만 저장됨: 서버가 막음) */
export function SickCardEdit(props: { place: Row; onClose: () => void }) {
  const app = useApp()
  const [card, setCard] = useState(String(props.place.sick_card ?? ''))
  const [guide, setGuide] = useState(String(props.place.guide ?? ''))
  async function save() {
    await app.store.write('symptom_place', {
      id: props.place.id,
      sick_card: card.trim() || null,
      guide: guide.trim() || null,
    })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title={`아플 때 카드 · ${String(props.place.name)}`} onClose={props.onClose}>
      <label className="sub" htmlFor="sick-card">
        병원에서 알려 준 안내(병원 번호도 여기에)
      </label>
      <textarea
        id="sick-card"
        className="field"
        rows={4}
        maxLength={500}
        value={card}
        onChange={(e) => setCard(e.target.value)}
      />
      <label className="sub" htmlFor="sick-guide">
        병원에 갈 때 알릴 것
      </label>
      <textarea
        id="sick-guide"
        className="field"
        rows={3}
        maxLength={500}
        value={guide}
        onChange={(e) => setGuide(e.target.value)}
      />
      <p className="sub">이 곳을 적으면 카드가 바로 보여요. 알림·잠금 화면에는 나오지 않아요</p>
      <button className="btn primary" onClick={save}>
        저장
      </button>
    </Sheet>
  )
}
