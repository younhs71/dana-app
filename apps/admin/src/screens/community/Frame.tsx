import type { ReactNode } from 'react'
import { Head } from '../Head'
import { TABS } from './shared'

/** 모임 화면의 틀: 머리 · 탭 · 못 받았을 때 한 줄 */
export function Frame(props: {
  path: string
  note: string
  go: (to: string) => void
  failed: boolean
  children: ReactNode
}) {
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="모임"
        note={props.note}
        go={props.go}
        tabs={TABS(props.path)}
      />
      {props.failed && (
        <p className="a-error" role="alert">
          목록을 받지 못했어요
        </p>
      )}
      {props.children}
    </>
  )
}

/** 숫자 카드 줄. warn은 볼 것이 있을 때 */
export function Stats({ items }: { items: [label: string, value: string | number, warn?: boolean][] }) {
  return (
    <div className="a-grid4">
      {items.map(([label, value, warn]) => (
        <div key={label} className="a-stat">
          <span className="a-stat-label">{label}</span>
          <span className={warn ? 'a-stat-num is-warn' : 'a-stat-num'}>{value}</span>
        </div>
      ))}
    </div>
  )
}

/** 이름 · 작은 글 · 오른쪽 단추 */
export function Line({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <li className="a-line">
      <span className="a-grow">
        <b>{title}</b>
        {sub && <span className="a-note"> {sub}</span>}
      </span>
      {children}
    </li>
  )
}
