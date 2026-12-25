import { useState, type ReactNode } from 'react'

// 목록 표 공통 부품(ADM-CMN-11): 제목줄을 누르면 오름차순 → 내림차순 → 원래 순서. 빈 값은 늘 맨 아래.
// 표 위에는 총 건수(상태 칸이 있으면 상태별 건수도), 맨 앞 칸은 지금 보이는 순서의 번호.
// 정렬 · 건수는 화면에 불러온 줄 안에서만 센다(서버에 다시 묻지 않음).

export type SortValue = string | number | boolean | null | undefined

export type Col<T> = {
  label: ReactNode
  /** 정렬에 쓰는 값. 없으면 누를 수 없는 칸 */
  by?: (row: T) => SortValue
  className?: string
}

type Sort = { col: number; desc: boolean } | null

/** 서버 시각(ISO)은 글이 아니라 때로 비교 */
export const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : null)

const blank = (v: SortValue) => v === null || v === undefined || v === '' || v === '—'

function compare(a: SortValue, b: SortValue, desc: boolean): number {
  if (blank(a) || blank(b)) return Number(blank(a)) - Number(blank(b))
  const c =
    typeof a === 'string' || typeof b === 'string'
      ? String(a).localeCompare(String(b), 'ko', { numeric: true })
      : Number(a) - Number(b)
  return desc ? -c : c
}

function order<T>(rows: readonly T[], cols: Col<T>[], sort: Sort): number[] {
  const idx = rows.map((_, i) => i)
  const by = sort && cols[sort.col]?.by
  if (!by) return idx
  return idx.sort((a, b) => compare(by(rows[a]), by(rows[b]), sort.desc))
}

/** 상태 값별 건수(처음 나온 순서) */
function tally<T>(rows: readonly T[], status: (row: T) => string): [string, number][] {
  const n = new Map<string, number>()
  for (const r of rows) n.set(status(r), (n.get(status(r)) ?? 0) + 1)
  return [...n]
}

const next = (s: Sort, col: number): Sort => {
  if (s?.col !== col) return { col, desc: false }
  return s.desc ? null : { col, desc: true }
}

export function SortTable<T>({
  rows,
  cols,
  empty,
  emptyClass,
  className = 'a-table',
  hold,
  status,
  children,
}: {
  /** 아직 못 받았으면 null · undefined(빈 몸통) */
  rows: readonly T[] | null | undefined
  cols: Col<T>[]
  empty?: ReactNode
  emptyClass?: string
  className?: string
  /** 칸을 고치는 표: 누른 때의 순서를 붙들어, 글자를 치는 동안 줄이 움직이지 않게 */
  hold?: boolean
  /** 진행 상태 같은 중요한 상태 값의 글. 주면 값별 건수를 함께 보인다 */
  status?: (row: T) => string
  /** 줄 하나. i는 원래 순서의 번호, no는 <tr> 맨 앞에 넣을 순번 칸 */
  children: (row: T, i: number, no: ReactNode) => ReactNode
}) {
  const [sort, setSort] = useState<Sort>(null)
  const [held, setHeld] = useState<number[]>([])
  const list = rows ?? []
  const shown = hold && sort && held.length === list.length ? held : order(list, cols, sort)

  const press = (col: number) => {
    const s = next(sort, col)
    setSort(s)
    setHeld(order(list, cols, s))
  }

  const no = (n: number) => <td className="a-seq">{n}</td>

  return (
    <>
      {rows && (
        <p className="a-count">
          <b>총 {rows.length.toLocaleString('ko-KR')}건</b>
          {status &&
            tally(rows, status).map(([word, n]) => (
              <span key={word}>
                {word} {n.toLocaleString('ko-KR')}
              </span>
            ))}
        </p>
      )}
      <table className={className}>
        <thead>
          <tr>
            <th className="a-seq">순번</th>
            {cols.map((c, col) => {
              const on = sort?.col === col ? sort : null
              return (
                <th
                  key={col}
                  className={c.className}
                  aria-sort={on ? (on.desc ? 'descending' : 'ascending') : undefined}
                >
                  {c.by ? (
                    <button type="button" className="a-th-sort" onClick={() => press(col)}>
                      {c.label}
                      <span className={on ? 'a-th-mark is-on' : 'a-th-mark'} aria-hidden="true">
                        {on ? (on.desc ? '▼' : '▲') : '↕'}
                      </span>
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows && rows.length === 0 && empty !== undefined && (
            <tr>
              <td colSpan={cols.length + 1} className={emptyClass}>
                {empty}
              </td>
            </tr>
          )}
          {shown.map((i, n) => children(list[i], i, no(n + 1)))}
        </tbody>
      </table>
    </>
  )
}
