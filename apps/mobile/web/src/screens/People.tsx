import { nameOf, useApp, useRows } from '../app/context'
import { Screen } from '../ui/kit'
import { personCaption } from './PersonChips'
import { writeLabel } from '../app/guardianRoles'

/**
 * GM4 더보기 › 챙기는 사람(와이어프레임 B4 v4.5): 사람마다 한 줄. 누르면 그 사람 설정으로.
 * 한 줄 = 이름 · 사람 종류 · 약 개수 · 함께 보는 보호자 · 대신 적기 켬/끔(B4 v4.11).
 */
export function PeopleList(props: { onBack: () => void; open: (person: string) => void; add?: () => void }) {
  const app = useApp()
  const links = useRows('care_link', {})
  const meds = useRows('medication', {})
  const sorted = [...app.persons].sort((a, b) => Number(a.id === app.me) - Number(b.id === app.me))
  const other = String(sorted.find((p) => p.id !== app.me)?.display_name ?? '')
  return (
    <Screen id="GM4" title="챙기는 사람" onBack={props.onBack}>
      <div className="group">
        {sorted.map((p) => {
          const id = String(p.id)
          const name = id === app.me ? '나' : String(p.display_name)
          const mine = links.filter((l) => l.person_id === id && !l.deleted_at && l.guardian_id !== id)
          const guardians = mine
            .map((l) => String(l.guardian_name ?? '') || nameOf(app.persons, String(l.guardian_id)))
            .filter(Boolean)
          const count = meds.filter((m) => m.person_id === id && !m.deleted_at && !m.is_prn && !m.ended_at).length
          const sub = [
            personCaption(p, app.me),
            p.phone_kind === 'child' ? '아이 폰 이어짐' : '',
            p.large_text === true || p.large_text === 1 ? '크게 보기' : '',
            count ? `약 ${count}개` : '',
            guardians.length ? `보호자 ${guardians.join('·')}` : '',
            // B4 v4.11 GM4: 옛 '관리 · 보기' 대신 '대신 적기 켬/끔'(설계 v4.0 2장)
            mine.length ? writeLabel(mine.some((l) => l.permission === 'manage') ? 'manage' : 'view') : '',
          ].filter(Boolean)
          return (
            <button key={id} className="list-row" data-testid={`GM4-${id}`} onClick={() => props.open(id)}>
              <span className="ico" aria-hidden>
                {name.slice(0, 1)}
              </span>
              <span className="title">
                {name}
                <small>{sub.join(' · ')}</small>
              </span>
              <span className="chev" aria-hidden>
                ›
              </span>
            </button>
          )
        })}
      </div>
      {/* D-B6-06: ＋ 챙길 사람 더하기 → OGN(관리 보호자만 — 새 사람의 약 · 병을 적는 사람) */}
      {props.add && (
        <button className="btn gm4-add" data-testid="GM4-add" onClick={props.add}>
          ＋ 챙길 사람 더하기
        </button>
      )}
      <div className="card">
        <b className="title">사람을 누르면</b>
        <p className="sub">
          그 사람의 약 · 알림 시각 · 밤 정리 · 응원 문구 · 함께 보는 보호자를 따로 정해요. 내 알림(나)은 더보기 › 알림과
          같아요.
        </p>
      </div>
      {/* D-670-01: 견본 이름 대신 실제로 챙기는 다른 사람 이름(없으면 안내 줄 숨김) */}
      {other && (
        <p className="field-hint">
          알림은 누구 것인지 이름을 앞에 붙여 와요: &ldquo;{other}의 점심 약 기록이 아직 없어요&rdquo;
        </p>
      )}
    </Screen>
  )
}
