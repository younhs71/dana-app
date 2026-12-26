import { useState, type ReactNode } from 'react'
import { useTestId } from './kit'

/** 동의 한 줄 칸(B4 v4.42~): 네모 체크 · 제목 · 필수 · 자세히(펼치면 문구). 미리 체크하지 않는다 */
export function AgreeBox(props: {
  id?: string
  testid: string
  title: string
  on: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useTestId(props.testid)
  return (
    <div className="agree-box join">
      <div className="agree-line">
        <button id={props.id} className="agree-tap" data-testid={id} aria-pressed={props.on} onClick={props.onToggle}>
          <span className={props.on ? 'tick square on' : 'tick square'} aria-hidden>
            {props.on && (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M5 12l5 5 9-10" />
              </svg>
            )}
          </span>
          <span className="grow">
            {props.title} <span className="need">필수</span>
          </span>
        </button>
        <button className="more" data-testid={`${id}-more`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? '접기' : '자세히'}
        </button>
      </div>
      {open && <div className="consent-text">{props.children}</div>}
    </div>
  )
}
