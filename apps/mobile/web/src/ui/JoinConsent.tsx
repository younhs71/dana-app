import { useState } from 'react'
import googleG from '../assets/google_g.svg'
import { ACCOUNT, OVERSEAS, SENSITIVE } from '../data/consentText'
import { ConsentTable } from './ConsentTable'
import { LineIcon } from './icons'
import { Next, useTestId } from './kit'

/**
 * Google로 가입하는 자리의 동의 한 줄(B4 v4.42~ · 동의문구 v4.2 ⓪). 미리 체크하지 않는다.
 * health: 환자 회원 가입(OP5a)은 ⓪ · ① 건강 정보 · ② 국외 보관을 한 줄로 받는다.
 */
export function JoinConsent(props: { on: boolean; onToggle: () => void; health?: boolean }) {
  const [open, setOpen] = useState(false)
  const id = useTestId('agree')
  return (
    <div className="agree-box join">
      <div className="agree-line">
        <button id="join-agree" className="agree-tap" data-testid={id} aria-pressed={props.on} onClick={props.onToggle}>
          <span className={props.on ? 'tick square on' : 'tick square'} aria-hidden>
            {props.on && (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M5 12l5 5 9-10" />
              </svg>
            )}
          </span>
          <span className="grow">
            {props.health ? '건강 정보 수집 · 서버 보관 동의' : '개인정보 수집 · 서버 보관 동의'}{' '}
            <span className="need">필수</span>
          </span>
        </button>
        <button className="more" data-testid={`${id}-more`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? '접기' : '자세히'}
        </button>
      </div>
      {open && (
        <div className="consent-text">
          <p>{ACCOUNT.lead}</p>
          <ConsentTable rows={ACCOUNT.rows} />
          {props.health && (
            <>
              <p>{SENSITIVE.lead}</p>
              <ConsentTable rows={SENSITIVE.rows} />
              <p>{SENSITIVE.note}</p>
              <p>{OVERSEAS.lead}</p>
              <ConsentTable rows={OVERSEAS.rows} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** 동의 줄 아래 안심 글 한 줄(워딩 기준: 이것 하나만) */
export function OnceNote(props: { text?: string }) {
  return (
    <p className="why once">
      <LineIcon name="lock" />
      {props.text ?? 'Google 계정으로 한 번만 확인해요'}
    </p>
  )
}

/** Google 버튼(B4 v4.36: 흰 바탕 · 먹색 테두리 · 64 · G 로고). agreed가 거짓이면 꺼져 있고, 누르면 동의 줄로 데려간다 */
export function GoogleButton(props: {
  label: string
  agreed?: boolean
  onClick: () => Promise<unknown>
  testid?: string
}) {
  const off = props.agreed === false
  return (
    <Next
      testid={props.testid ?? 'google'}
      className="btn google"
      icon={<img src={googleG} alt="" aria-hidden />}
      label={props.label}
      disabled={off}
      why={off ? '동의를 눌러 주세요' : undefined}
      focus="join-agree"
      onClick={props.onClick}
    />
  )
}
