import type { ConsentRow } from '../data/consentText'
import { useFill } from '../data/settings'

/** 동의 문구 표(OP5a · OG1 · AC1 · X7 · ④ 나누기) */
export function ConsentTable(props: { rows: ConsentRow[] }) {
  const fill = useFill()
  return (
    <dl>
      {props.rows.map((r) => (
        <div key={r.k}>
          <dt>{r.k}</dt>
          <dd>{fill(r.v)}</dd>
        </div>
      ))}
    </dl>
  )
}
