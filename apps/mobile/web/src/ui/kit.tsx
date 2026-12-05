import type { ReactNode } from 'react'

/** 화면 틀(B5 2.1): 위 제목줄 · 본문 · 아래 '다음' */
export function Screen(props: {
  title?: string
  lead?: ReactNode
  onBack?: () => void
  right?: ReactNode
  tabs?: boolean
  progress?: [number, number]
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className={props.tabs ? 'screen' : 'screen no-tabs'}>
      {(props.title !== undefined || props.onBack) && (
        <header className="top">
          {props.onBack && (
            <button className="back" aria-label="뒤로" onClick={props.onBack}>
              ‹
            </button>
          )}
          <h1>
            {props.lead}
            {props.title}
          </h1>
          {props.right}
        </header>
      )}
      {props.progress && (
        <div
          className="progress"
          role="progressbar"
          aria-label={`${props.progress[1]}단계 중 ${props.progress[0]}단계`}
          aria-valuemin={1}
          aria-valuemax={props.progress[1]}
          aria-valuenow={props.progress[0]}
        >
          {Array.from({ length: props.progress[1] }, (_, i) => (
            <i key={i} className={i < props.progress![0] ? 'on' : ''} />
          ))}
        </div>
      )}
      <main className="body">{props.children}</main>
      {props.footer && <div className="next">{props.footer}</div>}
    </div>
  )
}

/** 물음 하나에 화면 하나: 질문 27 · 이유 17 */
export function Question(props: { q: string; why?: string }) {
  return (
    <>
      <p className="q">{props.q}</p>
      {props.why && <p className="why">{props.why}</p>}
    </>
  )
}

export function Next(props: { label?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className="btn primary" disabled={props.disabled} onClick={props.onClick}>
      {props.label ?? '다음'}
    </button>
  )
}

export function Choice(props: { on?: boolean; title: string; sub?: string; onClick: () => void }) {
  return (
    <button className={props.on ? 'choice on' : 'choice'} aria-pressed={props.on} onClick={props.onClick}>
      {props.title}
      {props.sub && <small>{props.sub}</small>}
    </button>
  )
}

export function Chips<T extends string | number>(props: {
  options: { value: T; label: string }[]
  value: T | T[] | null
  onChange: (v: T) => void
}) {
  const on = (v: T) => (Array.isArray(props.value) ? props.value.includes(v) : props.value === v)
  return (
    <div className="chips">
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          className={on(o.value) ? 'chip on' : 'chip'}
          aria-pressed={on(o.value)}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Sheet(props: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-bg" onClick={props.onClose}>
      <div className="sheet" role="dialog" aria-label={props.title} onClick={(e) => e.stopPropagation()}>
        <h2>{props.title}</h2>
        {props.children}
      </div>
    </div>
  )
}

export type Tab = 'C7' | 'H1' | 'M6' | 'X1'

/** B2 아이콘(24 격자, 선 1.75, 단색): 대화·홈·내 약·더보기 */
const ICON: Record<Tab, ReactNode> = {
  C7: <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />,
  H1: <path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z" />,
  M6: (
    <>
      <rect x="4" y="9" width="16" height="7" rx="3.5" transform="rotate(-35 12 12.5)" />
      <path d="M9.6 9.1l4.8 6.8" />
    </>
  ),
  X1: (
    <>
      <circle cx="6" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18" cy="12" r="1.4" />
    </>
  ),
}

export function Tabs(props: { on: Tab; go: (t: Tab) => void }) {
  const items: [Tab, string][] = [
    ['C7', '대화'],
    ['H1', '홈'],
    ['M6', '내 약'],
    ['X1', '더보기'],
  ]
  return (
    <nav className="tabs">
      {items.map(([t, label]) => (
        <button
          key={t}
          className={props.on === t ? 'on' : ''}
          aria-current={props.on === t}
          onClick={() => props.go(t)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
            aria-hidden
          >
            {ICON[t]}
          </svg>
          {label}
        </button>
      ))}
    </nav>
  )
}
