import { useState } from 'react'
import { josa } from '../app/josa'
import { guardianShare } from '../data/consentText'
import { Check, useTestId } from './kit'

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
