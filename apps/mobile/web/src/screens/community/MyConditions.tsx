import { useState } from 'react'
import { nowDate } from '../../app/clock'
import { useApp } from '../../app/context'
import type { Row } from '../../bridge/core'
import { parseConds, readNotes, saveNotes, type Cond } from '../../data/personConditions'
import { Screen } from '../../ui/kit'
import { YearSheet } from '../../ui/TimeSheet'
import { ConditionAdd } from './ConditionPick'

/** 처음 진단받은 해(명세 v4.109 X7h): 더한 뒤에 적고, 비워 두어도 된다 */
const diagnosed = (year: number) => `${year}년 진단 · ${Math.max(0, nowDate().getFullYear() - year)}년 됐어요`

/** X7h 병 이름 · 처음 진단받은 해(서버에 암호화해 저장, 12/5 팀장). 진료 한 장에 함께 적힌다. 더하기는 CMD1에서 고른다 */
export function MyConditions(props: {
  person: Row
  canEdit: boolean
  onBack: () => void
  /** 바로 고르기부터(C7n 병 고르기). 고르면 온 곳으로 */ pick?: boolean
}) {
  const app = useApp()
  const who = String(props.person.id)
  const list = parseConds(props.person.conditions)
  const [adding, setAdding] = useState(Boolean(props.pick))
  const [yearOf, setYearOf] = useState<number | null>(null)
  const THIS_YEAR = nowDate().getFullYear()
  async function save(next: Cond[], notes = readNotes(who)) {
    await app.store.write('person', { id: who, conditions: JSON.stringify(next) })
    saveNotes(who, next, notes)
    app.bump()
  }
  if (adding)
    return (
      <ConditionAdd
        birthYear={Number(props.person.birth_year) || null}
        conds={list}
        notes={readNotes(who)}
        onClose={props.pick ? props.onBack : () => setAdding(false)}
        onDone={async (next) => {
          await save(next.conds, next.notes)
          if (props.pick) props.onBack()
          else setAdding(false)
        }}
      />
    )
  return (
    <Screen id="X7h" title="병 이름" onBack={props.onBack}>
      <p className="section">병 이름 · 처음 진단받은 해</p>
      {list.length === 0 && <p className="sub pad">아직 적지 않았어요. 진료 받고 나서 적어도 돼요</p>}
      {list.map((c, i) => (
        <div key={`${c.name}-${i}`} className="card cond-card">
          <span className="grow">
            <strong>{c.name}</strong>
            <small className="sub">{c.year ? diagnosed(c.year) : '처음 진단받은 해를 아직 안 적었어요'}</small>
          </span>
          {props.canEdit && !c.year && (
            <button className="btn text" data-testid="X7h-year" onClick={() => setYearOf(i)}>
              적기
            </button>
          )}
          {props.canEdit && (
            <button className="btn text" data-testid="X7h-drop" onClick={() => save(list.filter((_, j) => j !== i))}>
              빼기
            </button>
          )}
        </div>
      ))}
      {props.canEdit && (
        <div className="card">
          <button className="btn" data-testid="X7h-add" onClick={() => setAdding(true)}>
            병 이름 더하기 ›
          </button>
          <p className="sub">이 정보는 암호화해 보관하고, 잠금 화면 알림에는 나오지 않아요</p>
        </div>
      )}
      {yearOf !== null && (
        <YearSheet
          title="처음 진단받은 해를 골라 주세요"
          label={diagnosed}
          value={THIS_YEAR}
          max={THIS_YEAR}
          onClose={() => setYearOf(null)}
          onPick={async (y) => {
            setYearOf(null)
            await save(list.map((c, j) => (j === yearOf ? { ...c, year: y } : c)))
          }}
        />
      )}
    </Screen>
  )
}
