import { useState } from 'react'
import { useRows, type App } from '../app/context'
import type { Row } from '../bridge/core'
import { josa } from '../app/josa'
import { FAMILY_SHARE, guardianShare, OVERSEAS, SENSITIVE, type ConsentRow } from '../data/consentText'
import { everAgreed, SHARE_CONSENT_KINDS } from '../data/consentState'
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

const REVOKE_TEXT: Record<string, { lead: string; rows: ConsentRow[] }> = {
  sensitive: SENSITIVE,
  overseas: OVERSEAS,
  share: FAMILY_SHARE,
}

/** 동의했다가 거둔 나누기 동의(share · sensitive · overseas). 처음부터 안 한 것은 아니다 — 그건 ④가 곧 동의(R-08) */
export function useRevoked(person: string | null | undefined): string[] {
  const rows = useRows('consent', person ? { person_id: person } : null, 'at')
  return SHARE_CONSENT_KINDS.filter((k) => isRevoked(rows, k))
}

function isRevoked(rows: Row[], kind: string): boolean {
  const mine = rows.filter((r) => r.kind === kind)
  const last = mine[mine.length - 1]
  return Boolean(last) && !(last.granted === true || last.granted === 1) && everAgreed(mine, kind)
}

const CONSENT_NAME: Record<string, string> = {
  sensitive: '건강 정보 수집·이용',
  overseas: '기록 보관 서버(국외)',
  share: '가족과 같이 보기',
}
const LIST_ORDER = ['sensitive', 'overseas', 'share']

/**
 * 다시 필요한 동의가 있을 때의 목록(B4 v4.101, 희성님 12/27 '일괄 동의'): 필요한 항목과 '○○와 기록 나누기'를 모아
 * [모두 동의] 한 번에 켠다. 줄은 하나씩 켜지 않고 '전문 보기'만 누른다. 미리 체크하지 않는다.
 */
export function ConsentList(props: { who: string; kinds: string[]; on: boolean; onToggle: () => void }) {
  const [open, setOpen] = useState('')
  const testId = useTestId('agree-all')
  const rowId = useTestId('agree-row')
  const share = guardianShare('manage')
  const items = [
    ...LIST_ORDER.filter((k) => props.kinds.includes(k)).map((k) => ({
      key: k,
      name: CONSENT_NAME[k],
      text: REVOKE_TEXT[k],
    })),
    { key: 'guardian', name: `${josa(props.who || '가족', '와')} 기록 나누기`, text: share },
  ]
  return (
    <>
      <div className="consent-list">
        <p className="consent-list-title">
          동의가 필요해요 <span className="need">필수</span>
        </p>
        {items.map((it) => (
          <div key={it.key} className={it.key === 'sensitive' ? 'consent-row sensitive' : 'consent-row'}>
            <div className="consent-row-line" data-testid={`${rowId}-${it.key}`}>
              <span className={props.on ? 'tick square on' : 'tick square'} aria-hidden>
                {props.on && '✓'}
              </span>
              <span className="grow">
                {it.name}
                {it.key === 'sensitive' && <span className="consent-tag">민감정보</span>}
              </span>
              <button
                className="more"
                aria-label={`${it.name} 전문 보기`}
                aria-expanded={open === it.key}
                onClick={() => setOpen((o) => (o === it.key ? '' : it.key))}
              >
                {open === it.key ? '접기' : '전문 보기'}
              </button>
            </div>
            {open === it.key && (
              <div className="consent-text">
                <p>{it.text.lead}</p>
                <ConsentTable rows={it.text.rows} />
              </div>
            )}
          </div>
        ))}
        <button id="agree-all" className="btn" data-testid={testId} aria-pressed={props.on} onClick={props.onToggle}>
          모두 동의
        </button>
      </div>
      <p className="field-hint" data-testid="consent-list-hint">
        동의하지 않으면 초대할 수 없어요
      </p>
    </>
  )
}

/** 인트로 OP5 · OP5a와 같은 '가족과 나누기' 동의 줄(설계 v4.1 R-08). 법정대리인은 ④로 대신하지 않는다 */
export const SHARE_KINDS = ['share', 'sensitive', 'overseas'] as const

/**
 * 설계 v4.1 R-08(희성님 12/19 '맞아'): 가족과 나누기 동의는 하나 — 초대 화면 ④ 체크가 곧 동의.
 * 인트로에서 '혼자만 볼게요'(거절)였으면 지금 '동의함'을 남기고(날짜 · 판), 초대마다 받는 ④(share_guardian)도 남긴다.
 * 동의가 서버에 닿으면 폰이 그동안 못 올린 기록을 다시 올린다(네이티브 SyncEngine).
 */
export async function agreeToShare(
  app: App,
  person: string,
  givenBy: string,
  revive: readonly string[] = [],
): Promise<void> {
  const rows = await app.store.select('consent', { person_id: person }, 'at').catch(() => [])
  const latest: Record<string, boolean> = {}
  for (const r of rows) latest[String(r.kind)] = r.granted === true || r.granted === 1
  const missing = SHARE_KINDS.filter((k) => !latest[k])
  // 거둔 동의는 그 화면에서 직접 다시 동의한 것만 되살린다(D-1220-OVW-G4)
  if (missing.some((k) => isRevoked(rows, k) && !revive.includes(k))) throw new Error('동의가 필요해요')
  if (missing.length) await app.people.consent(person, givenBy, [...missing], true)
  await app.people.consent(person, givenBy, ['share_guardian'], true)
}
