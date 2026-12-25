import { useState } from 'react'
import type { App } from '../app/context'
import { josa } from '../app/josa'
import { guardianShare } from '../data/consentText'
import { AgreeBox } from './AgreeBox'
import { ConsentTable } from './ConsentTable'
import { Check, useTestId } from './kit'

/** Google 주소로 초대하는 자리(F2 · OP11 · XM)의 ④ 한 줄(B4 v4.58): 문구는 아래 ShareConsent와 같다 */
export function ShareBox(props: { who: string; on: boolean; onToggle: () => void }) {
  const text = guardianShare('manage')
  return (
    <AgreeBox
      id="agree-share"
      testid="agree-share"
      title={`④ ${josa(props.who || '가족', '와')} 기록 나누기`}
      on={props.on}
      onToggle={props.onToggle}
    >
      <p>{text.lead}</p>
      <ConsentTable rows={text.rows} />
    </AgreeBox>
  )
}

/** I-024 ④ 가족과 기록 나누기 — 보호자 폰 초대를 만들기 전에 체크(초대마다) */
export function ShareConsent(props: { who: string; perm: 'manage' | 'view'; on: boolean; onToggle: () => void }) {
  const [open, setOpen] = useState(false)
  const id = useTestId('agree-share')
  const text = guardianShare(props.perm)
  return (
    <div className="agree-item">
      <div className="row">
        <button className="agree grow" data-testid={id} aria-pressed={props.on} onClick={props.onToggle}>
          <Check on={props.on} />
          <span className="grow">④ {josa(props.who || '가족', '와')} 기록 나누기 · 필수</span>
        </button>
        <button className="btn text" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? '접기' : '자세히'}
        </button>
      </div>
      {open && (
        <div className="consent-text">
          <p>{text.lead}</p>
          <dl>
            {text.rows.map((r) => (
              <div key={r.k}>
                <dt>{r.k}</dt>
                <dd>{r.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}

/** 인트로 OP5 · OP5a와 같은 '가족과 나누기' 동의 줄(설계 v4.1 R-08). 법정대리인은 ④로 대신하지 않는다 */
export const SHARE_KINDS = ['share', 'sensitive', 'overseas'] as const

/**
 * 설계 v4.1 R-08(희성님 12/19 '맞아'): 가족과 나누기 동의는 하나 — 초대 화면 ④ 체크가 곧 동의.
 * 인트로에서 '혼자만 볼게요'(거절)였으면 지금 '동의함'을 남기고(날짜 · 판), 초대마다 받는 ④(share_guardian)도 남긴다.
 * 동의가 서버에 닿으면 폰이 그동안 못 올린 기록을 다시 올린다(네이티브 SyncEngine).
 */
export async function agreeToShare(app: App, person: string, givenBy: string): Promise<void> {
  const rows = await app.store.select('consent', { person_id: person }, 'at').catch(() => [])
  const latest: Record<string, boolean> = {}
  for (const r of rows) latest[String(r.kind)] = r.granted === true || r.granted === 1
  const missing = SHARE_KINDS.filter((k) => !latest[k])
  if (missing.length) await app.people.consent(person, givenBy, [...missing], true)
  await app.people.consent(person, givenBy, ['share_guardian'], true)
}
