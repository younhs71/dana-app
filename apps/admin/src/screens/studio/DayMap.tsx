import { useEffect, useState } from 'react'
import { getDay, getHouseholds, getScenarios, type Day, type DayItem, type StudioList } from '../../api/studio'
import { Link } from '../../shell/Link'
import { G, GRADES, gradeWord, stateWord, StudioHead, StudioTabs, today } from './StudioHead'

const LANES: { key: DayItem['lane']; name: string; sub: string }[] = [
  { key: 'patient', name: '환자 폰', sub: '본인 · 아이 방' },
  { key: 'guardian', name: '보호자 폰', sub: '같은 방 · 보호자 쪽' },
  { key: 'news', name: '다나 소식 방', sub: '운영 공지 · 캠페인' },
]
const HOURS = [6, 8, 10, 12, 14, 16, 18, 20, 22]

/** 시각 → 칸 class(6시 앞은 첫 칸, 21시 뒤는 끝 3칸에 붙임) */
export function hourClass(hm: string): string {
  const h = Number(hm.slice(0, 2))
  return `s-h${Math.min(21, Math.max(6, h))}`
}

/** ADM-S1 대화 지도(조회): 한 가구의 하루에 무엇이 언제 갔는지(시험 가구 기본) + 여정 + 지금 정책 */
export function DayMap({ go, household }: { go: (to: string) => void; household: string | null }) {
  const [list, setList] = useState<StudioList | null>(null)
  const [key, setKey] = useState<string | null>(household)
  const [day, setDay] = useState<Day | null>(null)
  const [date, setDate] = useState(today())
  const [err, setErr] = useState('')

  useEffect(() => {
    getScenarios()
      .then(setList)
      .catch(() => setErr('시나리오를 읽지 못했어요'))
    if (!household)
      getHouseholds()
        .then((r) => setKey((k) => k ?? r.items[0]?.label ?? ''))
        .catch(() => setKey(''))
  }, [household])

  useEffect(() => {
    if (!key) return
    let live = true
    getDay(key, date)
      .then((d) => live && (setDay(d), setErr('')))
      .catch(() => live && (setDay(null), setErr('그 가구를 찾지 못했어요')))
    return () => {
      live = false
    }
  }, [key, date])

  const byCode = new Map((list?.scenarios ?? []).map((s) => [s.code, s]))
  return (
    <>
      <StudioHead
        title="대화 스튜디오 · 대화 지도"
        sub={`한 사람의 하루에 어떤 말이 언제, 어떤 강도로 가는지 봐요 · ${
          day
            ? `${day.label ? `시험 가구 ${day.label} · ` : ''}가구 ${day.household} · ${day.date}`
            : '가구를 골라 주세요'
        } · 실제 기록(내용 없이)`}
        right={
          <Link className="a-btn-outline a-cta" to="/studio/sim" go={go}>
            이 하루를 시뮬레이터로 ›
          </Link>
        }
        go={go}
      />
      <StudioTabs on="map" go={go} />
      <section className="a-panel">
        <div className="s-bar">
          <form
            className="a-btns"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              setKey(String(f.get('hh') ?? '').trim())
            }}
          >
            <span className="s-seg">
              <span className="s-seg-item is-on">하루</span>
              <span className="s-seg-item" aria-disabled="true">
                주 <span className="s-tier">P1</span>
              </span>
            </span>
            <label className="a-field a-field-row">
              가구
              <input
                className="a-input a-input-short"
                name="hh"
                defaultValue={key ?? ''}
                key={key}
                placeholder="T-01 · H-xxx"
              />
            </label>
            <label className="a-field a-field-row">
              날짜
              <input className="a-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <button className="a-btn">보기</button>
          </form>
          <div className="s-legend" aria-label="등급">
            {GRADES.map((x) => (
              <span key={x.g}>
                <G g={x.g} />
              </span>
            ))}
          </div>
        </div>
        {err && <p className="a-error">{err}</p>}
        {key === '' && (
          <p className="a-sub">시험 가구가 아직 없어요. 시뮬레이터에서 지정하거나 가구 가명(H-xxx)을 넣어 주세요.</p>
        )}
        <div className="s-map">
          <span />
          <div className="s-hours">
            {HOURS.map((h) => (
              <span key={h}>{h}시</span>
            ))}
          </div>
          {LANES.map((l) => (
            <Lane key={l.key} lane={l} items={(day?.items ?? []).filter((i) => i.lane === l.key)} go={go} />
          ))}
        </div>
        <span className="a-note">
          회색 띠 = 조용한 시간(22~07시). 점선 상자 = 조용한 시간이라 쌓기만 한 말. 상자를 누르면 사건 따라가기(실행
          이력)로 가요.
        </span>
      </section>
      <div className="a-cols">
        <section className="a-panel a-col">
          <h2 className="a-h2-sm">여정</h2>
          <table className="a-table">
            <thead>
              <tr>
                <th>여정</th>
                <th>들어오는 조건</th>
                <th>목표 · 나가는 조건</th>
                <th>시나리오</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {(list?.journeys ?? []).map((j) => (
                <tr key={j.name}>
                  <td>{j.name}</td>
                  <td>{j.enter}</td>
                  <td>{j.goal}</td>
                  <td>
                    {j.codes.map((c, i) => (
                      <span key={c}>
                        {i > 0 && ', '}
                        {byCode.has(c) ? (
                          <Link className="a-link" to={`/studio/scenarios/${c}`} go={go}>
                            {j.names[c] ?? c}
                          </Link>
                        ) : (
                          (j.names[c] ?? c)
                        )}
                      </span>
                    ))}
                  </td>
                  <td className="a-warn-text">검증 중</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="a-panel a-side">
          <h2 className="a-h2-sm">지금 정책 · 앱 2.4 그대로</h2>
          {(list?.policy ?? []).map((p) => (
            <span key={p} className="a-p">
              {p}
            </span>
          ))}
          <span className="s-later">
            나중(P2): 같은 사람 2시간 간격 · 열린 물음 하나 · 아침 묶음 07:00 · 등급 F·G · 배지 · 방 무음 · 그만 받기
          </span>
          <span className="a-note a-warn-text">값 바꾸기는 파일럿 전(승인 필요)</span>
        </section>
      </div>
    </>
  )
}

function Lane({ lane, items, go }: { lane: (typeof LANES)[number]; items: DayItem[]; go: (to: string) => void }) {
  return (
    <>
      <div className="s-lane-name">
        {lane.name}
        <span className="a-note">{lane.sub}</span>
      </div>
      <div className="s-lane" aria-label={lane.name}>
        {items.map((i, n) => {
          const cls = `s-box s-g-${i.grade} ${hourClass(i.hm)}${i.quiet ? ' is-held' : ''}`
          const body = (
            <>
              <span className="s-box-time">
                {i.hm} {i.grade} {gradeWord(i.grade)}
              </span>
              <span>{i.title}</span>
              <span className="s-box-sub">{stateWord(i.state)}</span>
            </>
          )
          return i.event_id ? (
            <Link key={`${i.at}-${n}`} className={cls} to={`/history/events/${encodeURIComponent(i.event_id)}`} go={go}>
              {body}
            </Link>
          ) : (
            <span key={`${i.at}-${n}`} className={cls}>
              {body}
            </span>
          )
        })}
      </div>
    </>
  )
}
